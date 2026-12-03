// src/services/redis.ts — Redis-backed session/state store
import { createClient, RedisClientType } from 'redis';

const client: RedisClientType = createClient({ url: process.env.REDIS_URL });
client.on('error', (err) => console.error('[redis] client error:', err.message));
client.connect().catch((err) => console.error('[redis] failed to connect:', err.message));

// For health checks. While disconnected, the client saves commands to send later, so this
// fails straight away instead of adding to them.
export const ping = async (): Promise<void> => {
  if (!client.isReady) throw new Error('Redis is not connected');
  await client.ping();
};

const SUBJECT_WINDOW_SECS = 6 * 60 * 60; // 6 hours
const SESSION_TTL_SECS = 6 * 60 * 60; // abandoned sessions/quizzes expire after 6 hours
const BURST_WINDOW_SECS = 3;
const BURST_MAX_ACTIONS = 8;

interface SubjectUsage {
  count: number;
  expiresAt: number;
}

async function getJson<T>(key: string): Promise<T | null> {
  const raw = await client.get(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function setJson(key: string, value: unknown, ttlSecs: number): Promise<void> {
  await client.set(key, JSON.stringify(value), { EX: ttlSecs });
}

export const getSubjectUsage = async (
  telegramId: number | string,
  subject: string
): Promise<SubjectUsage> => {
  const key = `sublimit:${telegramId}:${subject}`;
  const entry = await getJson<SubjectUsage>(key);
  if (!entry) {
    return { count: 0, expiresAt: Date.now() + SUBJECT_WINDOW_SECS * 1000 };
  }
  return entry;
};

// Checks the limit and counts the answer in one step inside Redis. Doing it as a separate
// read and write let answers sent at the same moment all read the same old count: 20 at
// once were counted as 1. ARGV: now (ms), window (ms), limit (0 = count without a limit).
const COUNT_SUBJECT_USAGE = `
local now, window, limit = tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3])
local entry = nil
local raw = redis.call('GET', KEYS[1])
if raw then
  local ok, value = pcall(cjson.decode, raw)
  if ok and type(value) == 'table' and tonumber(value.expiresAt) and value.expiresAt > now then entry = value end
end
if not entry then entry = { count = 0, expiresAt = now + window } end
local allowed = limit == 0 or entry.count < limit
if allowed then
  entry.count = entry.count + 1
  redis.call('SET', KEYS[1], cjson.encode(entry), 'PX', string.format('%d', math.max(1, entry.expiresAt - now)))
end
return { allowed and 1 or 0, entry.count, string.format('%d', entry.expiresAt) }
`;

async function countSubjectUsage(
  telegramId: number | string,
  subject: string,
  limit: number
): Promise<SubjectUsage & { allowed: boolean }> {
  const [allowed, count, expiresAt] = (await client.eval(COUNT_SUBJECT_USAGE, {
    keys: [`sublimit:${telegramId}:${subject}`],
    arguments: [String(Date.now()), String(SUBJECT_WINDOW_SECS * 1000), String(limit)],
  })) as [number, number, string];
  return { allowed: allowed === 1, count, expiresAt: Number(expiresAt) };
}

export const incrementSubjectUsage = async (
  telegramId: number | string,
  subject: string
): Promise<SubjectUsage> => {
  const { count, expiresAt } = await countSubjectUsage(telegramId, subject, 0);
  return { count, expiresAt };
};

// Uses up one of the student's free answers for this subject. `allowed` is false, and
// nothing is counted, if they have none left.
export const claimSubjectUsage = (telegramId: number | string, subject: string, limit: number) =>
  countSubjectUsage(telegramId, subject, limit);

export const getSession = async (telegramId: number | string): Promise<any> => {
  return getJson(`session:${telegramId}`);
};

export const setSession = async (telegramId: number | string, data: any): Promise<void> => {
  await setJson(`session:${telegramId}`, data, SESSION_TTL_SECS);
};

// Saves a lobby session, unless this room's game has already started for them. Joining and
// starting can happen at the same moment, and replacing the game's session would leave the
// player unable to answer. Done in one step inside Redis so the two can't overlap.
const SET_LOBBY_SESSION = `
local raw = redis.call('GET', KEYS[1])
if raw then
  local ok, s = pcall(cjson.decode, raw)
  if ok and type(s) == 'table' and s.mode == 'challenge' and tostring(s.roomId) == ARGV[3] then return 0 end
end
redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[2])
return 1
`;
export const setLobbySession = async (
  telegramId: number | string,
  data: { step: string; roomCode: string; roomId: number }
): Promise<void> => {
  await client.eval(SET_LOBBY_SESSION, {
    keys: [`session:${telegramId}`],
    arguments: [JSON.stringify(data), String(SESSION_TTL_SECS), String(data.roomId)],
  });
};

export const clearSession = async (telegramId: number | string): Promise<void> => {
  await client.del(`session:${telegramId}`);
};

export const updateSession = async (telegramId: number | string, updates: any): Promise<any> => {
  const current = (await getJson<any>(`session:${telegramId}`)) || {};
  const updated = { ...current, ...updates };
  await setJson(`session:${telegramId}`, updated, SESSION_TTL_SECS);
  return updated;
};

// Short-lived per-user lock — guards against a double-tap on a button (e.g. "Next
// Question") firing the handler twice before the first invocation's session write lands.
// Returns true if the lock was acquired (caller should proceed), false if another
// invocation already holds it (caller should back off). BURST_MAX_ACTIONS (8 actions /
// 3s) is tuned for spam, not a same-button double-tap a few hundred ms apart, so it
// doesn't catch this case.
export const acquireActionLock = async (telegramId: number | string, action: string, ttlSecs = 2): Promise<boolean> => {
  const key = `lock:${action}:${telegramId}`;
  const result = await client.set(key, '1', { NX: true, EX: ttlSecs });
  return result === 'OK';
};

// 'ok' while the user is under BURST_MAX_ACTIONS within BURST_WINDOW_SECS. The first
// action over the limit returns 'first_over' (so the caller can warn them once), and
// anything after that in the same window returns 'over'.
export const checkBurst = async (telegramId: number | string): Promise<'ok' | 'first_over' | 'over'> => {
  const key = `burst:${telegramId}`;
  const count = await client.incr(key);
  if (count === 1) await client.expire(key, BURST_WINDOW_SECS);
  if (count <= BURST_MAX_ACTIONS) return 'ok';
  return count === BURST_MAX_ACTIONS + 1 ? 'first_over' : 'over';
};

// ── Daily cap on unprompted bot messages (see services/outreach.ts) ──────────
// Reserve one of today's slots. Returns false when the user is already at `cap`.
export const claimOutreachSlot = async (telegramId: number | string, watDate: string, cap: number): Promise<boolean> => {
  const key = `outreach:${telegramId}:${watDate}`;
  const count = await client.incr(key);
  if (count === 1) await client.expire(key, 26 * 3600);
  if (count > cap) {
    await client.decr(key);
    return false;
  }
  return true;
};

export const releaseOutreachSlot = async (telegramId: number | string, watDate: string): Promise<void> => {
  await client.decr(`outreach:${telegramId}:${watDate}`);
};

export const saveQuizState = async (telegramId: number | string, quizData: any): Promise<void> => {
  await setJson(`quiz:${telegramId}`, quizData, SESSION_TTL_SECS);
};

export const getQuizState = async (telegramId: number | string): Promise<any> => {
  return getJson(`quiz:${telegramId}`);
};

export const clearQuizState = async (telegramId: number | string): Promise<void> => {
  await client.del(`quiz:${telegramId}`);
};

const PHONE_NUDGE_TTL_SKIP  = 60 * 60 * 24 * 7;  // 7 days — re-show after a week if skipped
const PHONE_NUDGE_TTL_SHOWN = 60 * 60 * 24 * 30; // 30 days — suppress while nudge is pending action

export const hasSeenPhoneNudge = async (telegramId: number | string): Promise<boolean> => {
  const val = await client.get(`phone_nudge:${telegramId}`);
  return val !== null;
};

export const markPhoneNudgeSent = async (telegramId: number | string): Promise<void> => {
  await client.set(`phone_nudge:${telegramId}`, '1', { EX: PHONE_NUDGE_TTL_SHOWN });
};

export const snoozePhoneNudge = async (telegramId: number | string): Promise<void> => {
  await client.set(`phone_nudge:${telegramId}`, '1', { EX: PHONE_NUDGE_TTL_SKIP });
};

// Tracks that the phone keyboard is currently shown (separate from session so it doesn't clash with practice/quiz)
export const setPhonePending = async (telegramId: number | string): Promise<void> => {
  await client.set(`phone_pending:${telegramId}`, '1', { EX: 3600 });
};

export const getPhonePending = async (telegramId: number | string): Promise<boolean> => {
  return (await client.get(`phone_pending:${telegramId}`)) !== null;
};

export const clearPhonePending = async (telegramId: number | string): Promise<void> => {
  await client.del(`phone_pending:${telegramId}`);
};

export const setSupportStep = async (telegramId: number | string, step: string): Promise<void> => {
  await client.set(`support_step:${telegramId}`, step, { EX: 1800 });
};
export const getSupportStep = async (telegramId: number | string): Promise<string | null> => {
  return client.get(`support_step:${telegramId}`);
};
export const clearSupportStep = async (telegramId: number | string): Promise<void> => {
  await client.del(`support_step:${telegramId}`);
};
// A student who flagged a question as "Other" gets one chance to type what's wrong. The
// value is the flagged_explanations row id their next text message is saved against.
export const setFlagNotePending = async (telegramId: number | string, flagId: number): Promise<void> => {
  await client.set(`flag_note:${telegramId}`, String(flagId), { EX: 600 });
};
export const getFlagNotePending = async (telegramId: number | string): Promise<number | null> => {
  const v = await client.get(`flag_note:${telegramId}`);
  return v ? Number(v) : null;
};
export const clearFlagNotePending = async (telegramId: number | string): Promise<void> => {
  await client.del(`flag_note:${telegramId}`);
};
// True only for the first caller per key within ttl — e.g. reply once per photo album.
export const claimOnce = async (key: string, ttlSeconds: number): Promise<boolean> => {
  return (await client.set(key, '1', { NX: true, EX: ttlSeconds })) === 'OK';
};

// ── Admin login lockout ─────────────────────────────────────────────────────────
// Keyed by (username, ip) so an external IP hammering guesses can't lock out the real
// admin from their own IP, while still stopping repeated guessing per username+source.
// Counter resets on a successful login.
const ADMIN_LOGIN_MAX_FAILS = 10;
const ADMIN_LOGIN_LOCK_SECS = 15 * 60;
const adminLoginKey = (username: string, ip = 'unknown') =>
  `admin_login_fails:${username.toLowerCase()}:${ip}`;

export const isAdminLoginLocked = async (username: string, ip?: string): Promise<boolean> => {
  return Number(await client.get(adminLoginKey(username, ip))) >= ADMIN_LOGIN_MAX_FAILS;
};

export const noteAdminLoginFailure = async (username: string, ip?: string): Promise<void> => {
  const key = adminLoginKey(username, ip);
  const n = await client.incr(key);
  if (n === 1) await client.expire(key, ADMIN_LOGIN_LOCK_SECS);
};

export const clearAdminLoginFailures = async (username: string, ip?: string): Promise<void> => {
  await client.del(adminLoginKey(username, ip));
};

// ── Admin JWT revocation (logout) ───────────────────────────────────────────────
const adminRevokedKey = (jti: string) => `admin_jwt_revoked:${jti}`;

export const revokeAdminToken = async (jti: string, ttlSecs: number): Promise<void> => {
  if (!jti || ttlSecs <= 0) return;
  await client.set(adminRevokedKey(jti), '1', { EX: Math.ceil(ttlSecs) });
};

export const isAdminTokenRevoked = async (jti: string): Promise<boolean> => {
  if (!jti) return false;
  return (await client.get(adminRevokedKey(jti))) !== null;
};

// ── Duel username lookup throttle ───────────────────────────────────────────────
// Stops a user from probing arbitrary Telegram usernames or spamming duel invites.
const DUEL_LOOKUP_MAX = 5;
const DUEL_LOOKUP_WINDOW_SECS = 10 * 60;

export const checkDuelLookupLimit = async (telegramId: number | string): Promise<boolean> => {
  const key = `duel_lookup:${telegramId}`;
  const n = await client.incr(key);
  if (n === 1) await client.expire(key, DUEL_LOOKUP_WINDOW_SECS);
  return n <= DUEL_LOOKUP_MAX;
};

// ── Mini app answer tracking ────────────────────────────────────────────────────
// The mini app never receives a question's correct option up front. Each question the
// server hands out is recorded here, and an answer is only accepted (and graded
// server-side) for a question that is still on this list. Claiming removes it, so each
// served question can be answered exactly once — no replays, no double-taps, no
// attempts on questions the user was never shown.
const MINIAPP_SERVED_TTL = 24 * 60 * 60;
const miniappServedKey = (telegramId: number | string) => `miniapp:served:${telegramId}`;

export const markMiniappServed = async (telegramId: number | string, questionIds: number[]): Promise<void> => {
  if (!questionIds.length) return;
  const key = miniappServedKey(telegramId);
  await client.sAdd(key, questionIds.map(String));
  await client.expire(key, MINIAPP_SERVED_TTL);
};

export const claimMiniappServed = async (telegramId: number | string, questionId: number): Promise<boolean> => {
  return (await client.sRem(miniappServedKey(telegramId), String(questionId))) === 1;
};

// Whether this question is waiting for an answer. Unlike claiming, doesn't use it up.
export const isMiniappServed = async (telegramId: number | string, questionId: number): Promise<boolean> => {
  return Boolean(await client.sIsMember(miniappServedKey(telegramId), String(questionId)));
};

export const getMiniappServedCount = async (telegramId: number | string): Promise<number> => {
  return client.sCard(miniappServedKey(telegramId));
};

// Rate-limits how many unanswered practice questions a free user can fetch in a window,
// stopping question-bank scraping via GET /api/miniapp/question without answering.
const FREE_QUESTION_FETCH_MAX = 15;
const FREE_QUESTION_FETCH_WINDOW_SECS = 10 * 60;

export const checkFreeMiniappQuestionFetch = async (telegramId: number | string): Promise<boolean> => {
  const key = `miniapp:qfetch:${telegramId}`;
  const n = await client.incr(key);
  if (n === 1) await client.expire(key, FREE_QUESTION_FETCH_WINDOW_SECS);
  return n <= FREE_QUESTION_FETCH_MAX;
};

// Drops any of these ids from the served list (e.g. once the bookmarks view has shown
// their answers, they can no longer be answered for credit).
export const forfeitMiniappServed = async (telegramId: number | string, questionIds: number[]): Promise<void> => {
  if (!questionIds.length) return;
  await client.sRem(miniappServedKey(telegramId), questionIds.map(String));
};

// Quiz sessions: which questions belong to the quiz (JSON), plus the server-graded
// result of each one answered so far (a hash, so concurrent answers can't overwrite
// each other). /quiz/complete scores from these, never from anything the client sends.
export interface MiniappQuizSession {
  userId: number;
  subject?: string;
  startTime?: number;
  questionIds: number[];
}
const miniappQuizKey = (sessionId: string) => `miniapp:quiz:${sessionId}`;
const miniappQuizResultsKey = (sessionId: string) => `miniapp:quiz:${sessionId}:results`;

export const saveMiniappQuiz = async (sessionId: string, data: MiniappQuizSession): Promise<void> => {
  await setJson(miniappQuizKey(sessionId), data, SESSION_TTL_SECS);
};

export const getMiniappQuiz = async (sessionId: string): Promise<MiniappQuizSession | null> => {
  return getJson<MiniappQuizSession>(miniappQuizKey(sessionId));
};

export const recordMiniappQuizResult = async (sessionId: string, questionId: number, isCorrect: boolean): Promise<void> => {
  const key = miniappQuizResultsKey(sessionId);
  await client.hSet(key, String(questionId), isCorrect ? '1' : '0');
  await client.expire(key, SESSION_TTL_SECS);
};

export const getMiniappQuizResults = async (sessionId: string): Promise<Record<string, boolean>> => {
  const raw = await client.hGetAll(miniappQuizResultsKey(sessionId));
  const out: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(raw)) out[k] = v === '1';
  return out;
};

// JAMB CBT Simulator sessions: holds the 4-subject question IDs and timing server-side
// so answers can be changed freely during the exam and graded all at once on submit.
const MINIAPP_JAMB_TTL = 4 * 60 * 60; // 4 hours (> 2h full exam)

export interface MiniappJambSession {
  userId: number;
  telegramId: number;
  mode: 'full' | 'mini';
  subjects: string[];
  questionIdsBySubject: Record<string, number[]>;
  questionIds: number[];
  startTime: number;
  timeLimitSecs: number;
}

const miniappJambKey = (sessionId: string) => `miniapp:jamb:${sessionId}`;
const miniappJambSubmittedKey = (sessionId: string) => `miniapp:jamb:${sessionId}:submitted`;

export const saveMiniappJamb = async (sessionId: string, data: MiniappJambSession): Promise<void> => {
  await setJson(miniappJambKey(sessionId), data, MINIAPP_JAMB_TTL);
};

export const getMiniappJamb = async (sessionId: string): Promise<MiniappJambSession | null> => {
  return getJson<MiniappJambSession>(miniappJambKey(sessionId));
};

// Atomic one-time submission guard — prevents double-submitting the same JAMB mock
// (even under concurrent retries) without letting another user mutate the session key.
export const claimMiniappJambSubmission = async (sessionId: string): Promise<boolean> => {
  const result = await client.set(miniappJambSubmittedKey(sessionId), '1', {
    NX: true,
    EX: MINIAPP_JAMB_TTL,
  });
  return result === 'OK';
};

const QUIZ_RESULT_TTL = 60 * 60; // 1 hour

export interface QuizResultSummary {
  subject: string;
  correct: number;
  total: number;
  accuracy: number;
  durationSecs: number;
}

export const saveQuizResult = async (telegramId: number | string, result: QuizResultSummary): Promise<void> => {
  await setJson(`quiz_result:${telegramId}`, result, QUIZ_RESULT_TTL);
};

export const getQuizResult = async (telegramId: number | string): Promise<QuizResultSummary | null> => {
  return getJson<QuizResultSummary>(`quiz_result:${telegramId}`);
};

export interface ChallengeResultSummary {
  subject: string;
  numQuestions: number;
  rank: number;
  totalPlayers: number;
  correct: number;
  topPlayer: { firstName: string; correct: number } | null;
}

export const saveChallengeResult = async (telegramId: number | string, result: ChallengeResultSummary): Promise<void> => {
  await setJson(`challenge_result:${telegramId}`, result, QUIZ_RESULT_TTL);
};

export const getChallengeResult = async (telegramId: number | string): Promise<ChallengeResultSummary | null> => {
  return getJson<ChallengeResultSummary>(`challenge_result:${telegramId}`);
};

export const getCachedAdminStats = async (): Promise<Record<string, unknown> | null> => {
  return getJson<Record<string, unknown>>('cache:admin_stats');
};

export const setCachedAdminStats = async (data: Record<string, unknown>): Promise<void> => {
  await setJson('cache:admin_stats', data, 30); // 30-second TTL
};

export const getCachedUser = async (telegramId: number | string): Promise<Record<string, unknown> | null> => {
  return getJson<Record<string, unknown>>(`user_cache:${telegramId}`);
};

export const setCachedUser = async (telegramId: number | string, user: unknown): Promise<void> => {
  await setJson(`user_cache:${telegramId}`, user, 60); // 60-second TTL
};

export const clearCachedUser = async (telegramId: number | string): Promise<void> => {
  await client.del(`user_cache:${telegramId}`);
};

const QUIZ_REVIEW_TTL = 30 * 60; // 30 minutes

export interface QuizReviewItem {
  question: any;
  selected: string;
  correct: string;
}

export const setQuizReview = async (telegramId: number | string, items: QuizReviewItem[]): Promise<void> => {
  await setJson(`quiz_review:${telegramId}`, items, QUIZ_REVIEW_TTL);
};

export const getQuizReview = async (telegramId: number | string): Promise<QuizReviewItem[] | null> => {
  return getJson<QuizReviewItem[]>(`quiz_review:${telegramId}`);
};

export const clearQuizReview = async (telegramId: number | string): Promise<void> => {
  await client.del(`quiz_review:${telegramId}`);
};

// ── QOTD helpers ─────────────────────────────────────────────────────────────
const QOTD_TTL = 26 * 3600; // 26h — survives the day

export const setQOTDQuestion = async (date: string, examType: string, questionId: number): Promise<void> => {
  await client.set(`qotd:${date}:${examType}`, String(questionId), { EX: QOTD_TTL });
};

export const getQOTDQuestion = async (date: string, examType: string): Promise<number | null> => {
  const val = await client.get(`qotd:${date}:${examType}`);
  return val ? parseInt(val, 10) : null;
};

// Atomic SET NX — returns true if this call actually marked it (first answer), false if
// already marked. The caller previously did a separate getQOTDAnswered read followed by
// this write later on, which left a TOCTOU window for two near-simultaneous taps to both
// pass the read check before either write landed.
export const markQOTDAnswered = async (telegramId: number | string, date: string): Promise<boolean> => {
  const result = await client.set(`qotd:answered:${telegramId}:${date}`, '1', { EX: QOTD_TTL, NX: true });
  return result === 'OK';
};

export const getQOTDAnswered = async (telegramId: number | string, date: string): Promise<boolean> => {
  return !!(await client.get(`qotd:answered:${telegramId}:${date}`));
};

// Rolling history of recently-served QOTD question ids per bucket (a shared exam-type
// key, or a per-user key for personalized picks) — lets the picker exclude repeats
// instead of relying on RANDOM() to avoid them. `qotd:${date}:*` above expires in 26h,
// too short to look back across the multi-day window this needs.
const QOTD_HISTORY_LEN = 10; // how many past sends to avoid repeating
const QOTD_HISTORY_TTL = 30 * 24 * 3600; // 30 days

export const getQOTDHistory = async (bucketKey: string): Promise<number[]> => {
  const vals = await client.lRange(`qotd:history:${bucketKey}`, 0, QOTD_HISTORY_LEN - 1);
  return vals.map((v) => parseInt(v, 10));
};

export const addQOTDHistory = async (bucketKey: string, questionId: number): Promise<void> => {
  const key = `qotd:history:${bucketKey}`;
  await client.lPush(key, String(questionId));
  await client.lTrim(key, 0, QOTD_HISTORY_LEN - 1);
  await client.expire(key, QOTD_HISTORY_TTL);
};

// "Download my data" runs ~17 queries, so one export per student per hour is plenty.
// Returns true when this call claimed the slot (SET NX), false when one ran recently.
export const claimDataExport = async (telegramId: number | string): Promise<boolean> => {
  return (await client.set(`data_export:${telegramId}`, '1', { NX: true, EX: 3600 })) === 'OK';
};
export const releaseDataExport = async (telegramId: number | string): Promise<void> => {
  await client.del(`data_export:${telegramId}`);
};

// Deletes the student's Redis state on account deletion. Exact key names, plus a SCAN
// for the per-subject limit counters. This used to be KEYS *<id>*, which walks (and
// blocks) the whole keyspace on every deletion. Short-lived counters keyed by date
// (outreach caps, QOTD answered) are left to expire on their own.
export const deleteUserData = async (telegramId: number | string): Promise<void> => {
  const toDelete = [
    `session:${telegramId}`,
    `quiz:${telegramId}`,
    `burst:${telegramId}`,
    `phone_nudge:${telegramId}`,
    `phone_pending:${telegramId}`,
    `support_step:${telegramId}`,
    `user_cache:${telegramId}`,
    `quiz_review:${telegramId}`,
    `quiz_result:${telegramId}`,
    `challenge_result:${telegramId}`,
    `flag_note:${telegramId}`,
    `data_export:${telegramId}`,
    `duel_lookup:${telegramId}`,
    `miniapp:qfetch:${telegramId}`,
    miniappServedKey(telegramId),
  ];
  for await (const key of client.scanIterator({ MATCH: `sublimit:${telegramId}:*`, COUNT: 500 })) {
    toDelete.push(key);
  }
  await client.del(toDelete);
};
