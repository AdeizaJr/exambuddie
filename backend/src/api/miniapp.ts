import { Router, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import * as db from '../db';
import * as redis from '../services/redis';
import * as referrals from '../services/referrals';
import { jambEstimate, mockGrade } from '../services/shareCard';
import { formatExplanation, MAX_SUBJECTS, SUBJECT_MAP, SUBJECT_Q_LIMIT } from '../bot/formatter';
import { catchAsyncErrors } from './asyncErrors';

const router = catchAsyncErrors(Router());

// Runs for every route with :questionId. Ids are Postgres INTs, so anything that isn't a
// whole number in that range can't be a real question.
const MAX_PG_INT = 2_147_483_647;
router.param('questionId', (_req: Request, res: Response, next: NextFunction, value: string) => {
  if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > MAX_PG_INT) {
    return res.status(400).json({ error: 'Invalid question id' });
  }
  next();
});

// Run the bot's explanation formatter server-side so the mini app shows the exact same
// step-split, bolded, LaTeX-converted text bot users see, instead of the raw DB string.
function withExplanationHtml<T extends { explanation?: string | null; subject?: string }>(q: T): T & { explanation_html: string | null } {
  return { ...q, explanation_html: q.explanation ? formatExplanation(q.explanation, q.subject) : null };
}

// A question as handed to the mini app before it's answered: no correct option and no
// explanation. Those only come back from POST /answer, after the server has graded it —
// otherwise any client can read the answer key straight out of the response.
function toUnansweredQuestion<T extends { correct_option?: unknown; explanation?: unknown }>(q: T): Omit<T, 'correct_option' | 'explanation'> {
  const rest: Partial<T> = { ...q };
  delete rest.correct_option;
  delete rest.explanation;
  return rest as Omit<T, 'correct_option' | 'explanation'>;
}

const VALID_OPTIONS = new Set(['A', 'B', 'C', 'D', 'E']);
const VALID_EXAM_TYPES = new Set<unknown>(['WAEC', 'JAMB', 'NECO', 'ALL']);
const MAX_EXCLUDE_IDS = 500;
const MAX_PENDING_SERVED = 60;

// Only return the fields the mini app actually uses — never expose internal columns
// (phone_number, referred_by, referral_code, consent timestamps, etc.).
function toMiniappUser(u: any) {
  return {
    telegram_id: u.telegram_id,
    first_name: u.first_name,
    username: u.username ?? undefined,
    exam_type: u.exam_type,
    subjects: u.subjects,
    plan: u.plan,
    plan_expires_at: u.plan_expires_at ?? undefined,
    streak: u.streak,
    daily_count: u.daily_count,
  };
}

// ── Auth middleware ────────────────────────────────────────────────────────────
// Telegram re-signs initData every time the mini app opens, so a day is plenty — this
// just stops a copied initData string from working forever.
const INIT_DATA_MAX_AGE_SECS = 24 * 60 * 60;

function validateInitData(initData: string): { id: number } | null {
  const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || '';
  if (!BOT_TOKEN) return null; // fail closed: an empty key is a value anyone could reproduce
  try {
    const params = new URLSearchParams(initData);
    const hash = params.get('hash');
    if (!hash) return null;
    params.delete('hash');

    const checkString = Array.from(params.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => `${k}=${v}`)
      .join('\n');

    const secret = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
    const expected = crypto.createHmac('sha256', secret).update(checkString).digest();
    const given = Buffer.from(hash, 'hex');
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;

    const authDate = Number(params.get('auth_date'));
    if (!Number.isFinite(authDate) || Date.now() / 1000 - authDate > INIT_DATA_MAX_AGE_SECS) return null;

    const user = JSON.parse(params.get('user') || 'null');
    return user?.id ? { id: user.id } : null;
  } catch {
    return null;
  }
}

// Local-dev login shortcut. Needs BOTH a non-production NODE_ENV AND an explicit opt-in,
// so a missing or mistyped NODE_ENV on a deployed server can't turn it on by itself
// (it would let anyone act as any user just by sending a header).
const DEV_AUTH_ENABLED = process.env.NODE_ENV !== 'production' && process.env.MINIAPP_DEV_AUTH === '1';

async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const auth = req.headers['authorization'] || '';
  const initData = auth.startsWith('tma ') ? auth.slice(4) : '';

  if (DEV_AUTH_ENABLED && req.headers['x-dev-user-id']) {
    (req as any).telegramId = parseInt(req.headers['x-dev-user-id'] as string);
  } else {
    const parsed = validateInitData(initData);
    if (!parsed) return res.status(401).json({ error: 'Unauthorized' });
    (req as any).telegramId = parsed.id;
  }

  // Eager-fetch and cache user on req — eliminates duplicate getUser() calls per request
  const user = await db.getUser((req as any).telegramId);
  if (!user) return res.status(404).json({ error: 'User not found' });
  (req as any).user = user;
  next();
}

// ── GET /api/miniapp/me ────────────────────────────────────────────────────────
router.get('/me', requireAuth, async (req: Request, res: Response) => {
  res.json(toMiniappUser((req as any).user));
});

// ── PUT /api/miniapp/me ────────────────────────────────────────────────────────
// Checks everything before saving anything. Uses db.updateUser, which refreshes the cached
// profile. Writing straight to the table left the old one showing for up to a minute.
router.put('/me', requireAuth, async (req: Request, res: Response) => {
  const { exam_type, subjects } = req.body ?? {};
  const user = (req as any).user;
  const changes: Record<string, unknown> = {};

  if (exam_type !== undefined) {
    if (!VALID_EXAM_TYPES.has(exam_type)) return res.status(400).json({ error: 'Invalid exam type' });
    changes.exam_type = exam_type;
  }

  if (subjects !== undefined) {
    const current: string[] = user.subjects || [];
    const known = (s: unknown) => typeof s === 'string' && (Object.hasOwn(SUBJECT_MAP, s) || current.includes(s));
    if (!Array.isArray(subjects) || !subjects.length || !subjects.every(known)) {
      return res.status(400).json({ error: 'Invalid subjects' });
    }
    // English is compulsory, same as in the bot
    const next = [...new Set<string>(['english', ...subjects])];
    // A student whose trial has ended can have more than the free limit. They can keep or
    // remove subjects, but not add any until they're back within it.
    const adding = next.some((s) => s !== 'english' && !current.includes(s));
    if (user.plan !== 'premium' && next.length > MAX_SUBJECTS && adding) {
      return res.status(403).json({
        error: `The free plan allows ${MAX_SUBJECTS} subjects, including English. Get Premium in the bot with /subscribe for more.`,
      });
    }
    changes.subjects = next;
  }

  if (!Object.keys(changes).length) return res.json(toMiniappUser(user));
  res.json(toMiniappUser(await db.updateUser((req as any).telegramId, changes)));
});

// ── Free plan limit ────────────────────────────────────────────────────────────
// Same rule and same counter as the bot: SUBJECT_Q_LIMIT answers per subject every
// SUBJECT_WINDOW_HRS hours, across both.
function limitReached(res: Response, subject: string, expiresAt: number) {
  const mins = Math.max(1, Math.ceil((expiresAt - Date.now()) / 60_000));
  const wait = mins >= 60 ? `${Math.floor(mins / 60)}h ${mins % 60}m` : `${mins}m`;
  const name = Object.hasOwn(SUBJECT_MAP, subject) ? SUBJECT_MAP[subject] : 'this subject';
  return res.status(429).json({
    error: `You've used your ${SUBJECT_Q_LIMIT} free ${name} questions. You can answer more in ${wait}, or try another subject. For unlimited questions, use /subscribe in the bot.`,
    limit: SUBJECT_Q_LIMIT,
    expiresAt,
  });
}

// ── GET /api/miniapp/question ──────────────────────────────────────────────────
router.get('/question', requireAuth, async (req: Request, res: Response) => {
  const { subject, examType, year, excludeIds, topic } = req.query;
  if (!subject || !examType) return res.status(400).json({ error: 'subject and examType required' });

  const user = (req as any).user;
  const telegramId = (req as any).telegramId;
  if (user.plan !== 'premium') {
    const usage = await redis.getSubjectUsage(telegramId, String(subject));
    if (usage.count >= SUBJECT_Q_LIMIT) return limitReached(res, String(subject), usage.expiresAt);
    if (!(await redis.checkFreeMiniappQuestionFetch(telegramId))) {
      return res.status(429).json({
        error: 'Too many unanswered questions requested. Answer your current questions or try again in a few minutes.',
      });
    }
  }

  // Cap unanswered served IDs so a client can't grow the Redis set unboundedly or
  // harvest questions without ever answering them.
  if ((await redis.getMiniappServedCount(telegramId)) >= MAX_PENDING_SERVED) {
    return res.status(429).json({
      error: 'You have too many unanswered questions open. Please answer or finish your current session first.',
    });
  }

  // Capped so a huge list can't push the query past Postgres's bind-parameter limit.
  // A real session never gets near this; the most recent ids matter most anyway.
  const excludeArr = excludeIds
    ? String(excludeIds).split(',').map(Number).filter((n) => Number.isSafeInteger(n) && n > 0).slice(-MAX_EXCLUDE_IDS)
    : [];

  const q = await db.getRandomQuestion(
    String(examType),
    String(subject),
    excludeArr,
    year ? parseInt(String(year)) : null,
    topic && topic !== '__all__' ? String(topic) : null,
  );

  if (!q) return res.json(null);
  await redis.markMiniappServed(telegramId, [q.id]);
  res.json(toUnansweredQuestion(q));
});

// ── POST /api/miniapp/answer ───────────────────────────────────────────────────
// Body: { questionId, selectedOption ('A'-'E', or null/'' when the timer ran out),
//         sessionId?, timeTakenMs? }
// Grades server-side and only then reveals the correct option and explanation.
router.post('/answer', requireAuth, async (req: Request, res: Response) => {
  const { questionId, selectedOption, sessionId, timeTakenMs } = req.body ?? {};
  const user = (req as any).user;
  const telegramId = (req as any).telegramId;

  const qid = Number(questionId);
  if (!Number.isSafeInteger(qid) || qid <= 0) return res.status(400).json({ error: 'questionId required' });
  const selected = selectedOption == null || selectedOption === '' ? '' : String(selectedOption).toUpperCase();
  if (selected && !VALID_OPTIONS.has(selected)) return res.status(400).json({ error: 'selectedOption must be A-E' });

  const { rows } = await db.query(
    `SELECT correct_option, explanation, subject FROM questions WHERE id = $1`,
    [qid]
  );
  if (!rows.length) return res.status(404).json({ error: 'Question not found' });
  const q = rows[0];

  // Only questions this user was actually served, and each one only once
  if (!(await redis.claimMiniappServed(telegramId, qid))) {
    return res.status(409).json({ error: 'This question has already been answered' });
  }

  // Claimed after the question, so sending the same answer twice uses one free answer, not
  // two. If none are left, the question goes back so it can be answered later.
  if (user.plan !== 'premium') {
    const usage = await redis.claimSubjectUsage(telegramId, q.subject, SUBJECT_Q_LIMIT);
    if (!usage.allowed) {
      await redis.markMiniappServed(telegramId, [qid]);
      return limitReached(res, q.subject, usage.expiresAt);
    }
  }
  const isCorrect = selected !== '' && selected === q.correct_option;

  const quizSessionId = typeof sessionId === 'string' ? sessionId.slice(0, 50) : '';
  const ms = Number(timeTakenMs);

  await db.logAttempt({
    userId: user.id,
    questionId: qid,
    selectedOption: selected,
    isCorrect,
    sessionId: quizSessionId || uuidv4(),
    timeTakenMs: Number.isFinite(ms) ? Math.min(Math.max(0, Math.round(ms)), 3_600_000) : 0,
  });
  // Pays the inviter (if any) a Premium day once this user has practised. Fire-and-forget.
  const telegram = req.app.locals.telegram;
  if (telegram) referrals.rewardReferrer(user, telegram);

  if (quizSessionId) {
    const quiz = await redis.getMiniappQuiz(quizSessionId);
    if (quiz && quiz.userId === user.id && quiz.questionIds.includes(qid)) {
      await redis.recordMiniappQuizResult(quizSessionId, qid, isCorrect);
    }
  }

  // Only a statistic for the admin dashboard: the limit is claimSubjectUsage above
  if (user.plan !== 'premium') await db.incrementDailyCount(telegramId);

  res.json({
    ok: true,
    isCorrect,
    correct: q.correct_option,
    explanation: q.explanation,
    explanation_html: q.explanation ? formatExplanation(q.explanation, q.subject) : null,
  });
});

// ── GET /api/miniapp/stats ─────────────────────────────────────────────────────
router.get('/stats', requireAuth, async (req: Request, res: Response) => {
  const user = (req as any).user;
  const examType = req.query.examType ? String(req.query.examType) : undefined;

  const [statsRaw, subjectStatsRaw, weakTopicsRaw] = await Promise.all([
    db.getUserStats(user.id, examType),
    db.getSubjectStats(user.id, examType),
    db.getWeakTopics(user.id, user.subjects?.[0] || '', examType),
  ]);

  res.json({
    total: Number(statsRaw.total_attempts),
    correct: Number(statsRaw.correct),
    accuracy: Number(statsRaw.accuracy),
    streak: user.streak,
    subjectStats: subjectStatsRaw.map((s: any) => ({
      subject: s.subject,
      total: Number(s.attempts ?? s.total ?? 0),
      attempts: Number(s.attempts ?? s.total ?? 0),
      correct: Number(s.correct ?? 0),
      accuracy: Number(s.accuracy ?? 0),
    })),
    weakTopics: weakTopicsRaw.map((w: any) => ({
      topic: w.topic,
      attempts: Number(w.attempts ?? 0),
      correct: Number(w.correct ?? 0),
      accuracy: Number(w.accuracy ?? 0),
    })),
  });
});

// ── POST /api/miniapp/quiz/start ───────────────────────────────────────────────
router.post('/quiz/start', requireAuth, async (req: Request, res: Response) => {
  const { subject, examType } = req.body;
  if (!subject || !examType) return res.status(400).json({ error: 'subject and examType required' });

  const user = (req as any).user;
  if (user.plan !== 'premium') return res.status(403).json({ error: 'Premium required' });

  const questions = await db.getQuizQuestions(examType, subject, 40);
  if (questions.length < 5) return res.status(404).json({ error: 'Not enough questions available' });

  const sessionId = uuidv4();
  const questionIds = questions.map((q) => q.id);
  await redis.saveMiniappQuiz(sessionId, {
    userId: user.id,
    subject: String(subject),
    startTime: Date.now(),
    questionIds,
  });
  await redis.markMiniappServed((req as any).telegramId, questionIds);
  await db.updateStreak((req as any).telegramId);

  res.json({ questions: questions.map(toUnansweredQuestion), sessionId });
});

// ── POST /api/miniapp/quiz/complete ───────────────────────────────────────────
// Each answer was already graded and logged by POST /answer; this only totals the
// server-side results. Anything the client sends about scores is ignored.
router.post('/quiz/complete', requireAuth, async (req: Request, res: Response) => {
  const { sessionId, durationSecs } = req.body ?? {};
  const user = (req as any).user;
  if (typeof sessionId !== 'string' || !sessionId) return res.status(400).json({ error: 'sessionId required' });

  const quiz = await redis.getMiniappQuiz(sessionId);
  if (!quiz || quiz.userId !== user.id) return res.status(404).json({ error: 'Quiz session not found' });

  const results = await redis.getMiniappQuizResults(sessionId);
  // Unanswered quiz questions can't be answered for credit after the quiz ends
  await redis.forfeitMiniappServed((req as any).telegramId, quiz.questionIds.filter((id) => !(String(id) in results)));

  const values = Object.values(results);
  const correct = values.filter(Boolean).length;
  const total = values.length;
  const accuracy = total > 0 ? Math.round((correct / total) * 100) : 0;
  const secs = Number(durationSecs);
  const safeDurationSecs = Number.isFinite(secs) ? Math.max(0, Math.round(secs)) : 0;
  const endTime = Date.now();
  const startTime = quiz.startTime ?? endTime - safeDurationSecs * 1000;

  if (total > 0 && quiz.subject) {
    await db
      .saveQuizSession({
        sessionId,
        userId: user.id,
        subject: quiz.subject,
        totalQuestions: total,
        correctCount: correct,
        startTime,
        endTime,
      })
      .catch((err) => console.error('[miniapp] saveQuizSession failed:', err.message));
  }

  res.json({ sessionId, correct, total, accuracy, durationSecs: safeDurationSecs });
});

// ── JAMB CBT Simulator ─────────────────────────────────────────────────────────
// Authentic 4-subject UTME mock: English (60q full / 30q mini) + 3 electives
// (40q full / 20q mini), 2h / 1h timer, free navigation/editing during the exam,
// and single server-side grading on final submit.
const JAMB_MODES = {
  full: { englishLimit: 60, electiveLimit: 40, timeLimitSecs: 120 * 60 },
  mini: { englishLimit: 30, electiveLimit: 20, timeLimitSecs: 60 * 60 },
} as const;

const MIN_JAMB_SUBJECT_QS = 5;

// ── GET /api/miniapp/jamb/subjects ─────────────────────────────────────────────
router.get('/jamb/subjects', requireAuth, async (_req: Request, res: Response) => {
  const counts = await db.getJambSubjectCounts();
  const known = counts
    .filter((row) => Object.hasOwn(SUBJECT_MAP, row.subject) && row.count >= MIN_JAMB_SUBJECT_QS)
    .map((row) => ({
      subject: row.subject,
      label: SUBJECT_MAP[row.subject],
      count: Number(row.count),
    }));
  known.sort((a, b) => {
    if (a.subject === 'english') return -1;
    if (b.subject === 'english') return 1;
    return b.count - a.count || a.label.localeCompare(b.label);
  });
  res.json({ subjects: known });
});

// ── POST /api/miniapp/jamb/start ───────────────────────────────────────────────
router.post('/jamb/start', requireAuth, async (req: Request, res: Response) => {
  const user = (req as any).user;
  if (user.plan !== 'premium') return res.status(403).json({ error: 'Premium required' });

  const { subjects, mode: rawMode } = req.body ?? {};
  const mode: 'full' | 'mini' = rawMode === undefined ? 'full' : rawMode;
  if (mode !== 'full' && mode !== 'mini') {
    return res.status(400).json({ error: 'mode must be "full" or "mini"' });
  }

  if (!Array.isArray(subjects) || !subjects.every((s) => typeof s === 'string' && Object.hasOwn(SUBJECT_MAP, s))) {
    return res.status(400).json({ error: 'Please select 4 valid JAMB subjects (English + 3 electives)' });
  }

  // English is always compulsory and listed first in UTME
  const ordered = ['english', ...new Set<string>(subjects.filter((s) => s !== 'english'))];
  if (ordered.length !== 4) {
    return res.status(400).json({ error: 'JAMB CBT requires Use of English plus 3 other subjects (4 total)' });
  }

  const cfg = JAMB_MODES[mode];
  const fetched = await Promise.all(
    ordered.map((subj) =>
      db.getQuizQuestions('JAMB', subj, subj === 'english' ? cfg.englishLimit : cfg.electiveLimit)
    )
  );

  for (let i = 0; i < ordered.length; i++) {
    if (fetched[i].length < MIN_JAMB_SUBJECT_QS) {
      return res.status(404).json({
        error: `Not enough JAMB questions available for ${SUBJECT_MAP[ordered[i]]}. Please pick another subject.`,
      });
    }
  }

  const sessionId = uuidv4();
  const questionIdsBySubject: Record<string, number[]> = {};
  const questionIds: number[] = [];
  const sections = ordered.map((subj, idx) => {
    const qs = fetched[idx];
    const ids = qs.map((q) => q.id);
    questionIdsBySubject[subj] = ids;
    questionIds.push(...ids);
    return {
      subject: subj,
      label: SUBJECT_MAP[subj],
      questions: qs.map(toUnansweredQuestion),
    };
  });

  await redis.saveMiniappJamb(sessionId, {
    userId: user.id,
    telegramId: (req as any).telegramId,
    mode,
    subjects: ordered,
    questionIdsBySubject,
    questionIds,
    startTime: Date.now(),
    timeLimitSecs: cfg.timeLimitSecs,
  });
  await db.updateStreak((req as any).telegramId);

  res.json({
    sessionId,
    mode,
    timeLimitSecs: cfg.timeLimitSecs,
    totalQuestions: questionIds.length,
    sections,
  });
});

// ── POST /api/miniapp/jamb/submit ──────────────────────────────────────────────
router.post('/jamb/submit', requireAuth, async (req: Request, res: Response) => {
  const user = (req as any).user;
  if (user.plan !== 'premium') return res.status(403).json({ error: 'Premium required' });

  const { sessionId, answers, durationSecs } = req.body ?? {};
  if (typeof sessionId !== 'string' || !sessionId) {
    return res.status(400).json({ error: 'sessionId required' });
  }
  if (answers !== undefined && (typeof answers !== 'object' || answers === null || Array.isArray(answers))) {
    return res.status(400).json({ error: 'answers must be an object mapping questionId to option' });
  }

  const session = await redis.getMiniappJamb(sessionId);
  if (!session || session.userId !== user.id) {
    return res.status(404).json({ error: 'JAMB mock session not found or expired' });
  }

  // Atomic one-time claim so double-taps or retries cannot log duplicate attempts
  if (!(await redis.claimMiniappJambSubmission(sessionId))) {
    return res.status(409).json({ error: 'This JAMB mock exam has already been submitted' });
  }

  const rows = await db.getQuestionsByIds(session.questionIds);
  const byId = new Map(rows.map((q) => [q.id, q]));
  const answerMap: Record<string, unknown> = answers ?? {};

  const attemptLogs: Array<{
    userId: number;
    questionId: number;
    selectedOption: string;
    isCorrect: boolean;
    sessionId: string;
    timeTakenMs: number;
  }> = [];

  const review: Record<
    string,
    {
      selected: string;
      correct: string;
      isCorrect: boolean;
      explanation: string | null;
      explanation_html: string | null;
    }
  > = {};

  const topicBuckets = new Map<string, { subject: string; topic: string; wrong: number; total: number }>();

  let totalCorrect = 0;
  let totalAnswered = 0;
  let totalQuestions = 0;

  const subjectResults = session.subjects.map((subj) => {
    const ids = session.questionIdsBySubject[subj] || [];
    let correct = 0;
    let answered = 0;
    let total = 0;

    for (const qid of ids) {
      const q = byId.get(qid);
      if (!q) continue;
      total++;
      totalQuestions++;

      const raw = answerMap[String(qid)];
      const normalized = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
      const selected = VALID_OPTIONS.has(normalized) ? normalized : '';
      if (selected) {
        answered++;
        totalAnswered++;
      }

      const isCorrect = selected !== '' && selected === q.correct_option;
      if (isCorrect) {
        correct++;
        totalCorrect++;
      }

      const cleanTopic = (q.topic || '').trim();
      if (cleanTopic && cleanTopic.toLowerCase() !== 'general') {
        const tKey = `${subj}::${cleanTopic.toLowerCase()}`;
        const bucket = topicBuckets.get(tKey) ?? { subject: subj, topic: cleanTopic, wrong: 0, total: 0 };
        bucket.total++;
        if (!isCorrect) bucket.wrong++;
        topicBuckets.set(tKey, bucket);
      }

      attemptLogs.push({
        userId: user.id,
        questionId: q.id,
        selectedOption: selected,
        isCorrect,
        sessionId,
        timeTakenMs: 0,
      });

      review[String(q.id)] = {
        selected,
        correct: q.correct_option,
        isCorrect,
        explanation: q.explanation ?? null,
        explanation_html: q.explanation ? formatExplanation(q.explanation, q.subject) : null,
      };
    }

    const accuracy = total > 0 ? Math.round((correct / total) * 100) : 0;
    return {
      subject: subj,
      label: SUBJECT_MAP[subj] || subj,
      correct,
      answered,
      total,
      accuracy,
      jambScore: accuracy,
    };
  });

  const est = jambEstimate(subjectResults.map((s) => ({ name: s.label, correct: s.correct, total: s.total })));
  const overallAccuracy = totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : 0;
  const scorePct = est.max > 0 ? Math.round((est.score / est.max) * 100) : overallAccuracy;
  const grade = mockGrade(scorePct);

  const endTime = Date.now();
  const elapsedSecs = Math.max(0, Math.round((endTime - session.startTime) / 1000));
  const rawDur = Number(durationSecs);
  const safeDurationSecs = Number.isFinite(rawDur)
    ? Math.min(session.timeLimitSecs + 300, Math.max(0, Math.round(rawDur)))
    : Math.min(session.timeLimitSecs, elapsedSecs);

  const weakTopics = [...topicBuckets.values()]
    .filter((b) => b.wrong > 0)
    .sort((a, b) => b.wrong / b.total - a.wrong / a.total || b.wrong - a.wrong)
    .slice(0, 5);

  await db.logAttemptsBatch(attemptLogs);
  if (totalQuestions > 0) {
    await db
      .saveQuizSession({
        sessionId,
        userId: user.id,
        subject: '__jamb_mock__',
        totalQuestions,
        correctCount: totalCorrect,
        startTime: session.startTime,
        endTime,
        timeLimitSecs: session.timeLimitSecs,
      })
      .catch((err) => console.error('[miniapp] saveQuizSession(jamb) failed:', err.message));
  }

  const telegram = req.app.locals.telegram;
  if (telegram) referrals.rewardReferrer(user, telegram);

  res.json({
    sessionId,
    mode: session.mode,
    jambScore: est.score,
    maxScore: est.max,
    grade,
    correct: totalCorrect,
    answered: totalAnswered,
    total: totalQuestions,
    accuracy: overallAccuracy,
    durationSecs: safeDurationSecs,
    subjects: subjectResults,
    weakTopics,
    review,
  });
});

// ── GET /api/miniapp/topics ────────────────────────────────────────────────────
router.get('/topics', requireAuth, async (req: Request, res: Response) => {
  const { subject, examType } = req.query;
  if (!subject) return res.status(400).json({ error: 'subject required' });
  const user = (req as any).user;
  const et = examType ? String(examType) : (user.exam_type || 'ALL');
  const topics = await db.getTopicsForSubject(et, String(subject));
  res.json(topics);
});

// ── GET /api/miniapp/weak-topics ───────────────────────────────────────────────
router.get('/weak-topics', requireAuth, async (req: Request, res: Response) => {
  const user = (req as any).user;
  const subject = String(req.query.subject || user.subjects?.[0] || '');
  const topics = await db.getWeakTopics(user.id, subject);
  res.json(topics);
});

// ── GET /api/miniapp/drill ─────────────────────────────────────────────────────
router.get('/drill', requireAuth, async (req: Request, res: Response) => {
  const { subject, topic } = req.query;
  if (!subject || !topic) return res.status(400).json({ error: 'subject and topic required' });

  const user = (req as any).user;
  if (user.plan !== 'premium') return res.status(403).json({ error: 'Premium required' }); // same as /drill in the bot
  const questions = await db.getQuestionsByTopic(user.exam_type || '', String(subject), String(topic), 10);
  await redis.markMiniappServed((req as any).telegramId, questions.map((q) => q.id));
  res.json(questions.map(toUnansweredQuestion));
});

// ── GET /api/miniapp/bookmarks ────────────────────────────────────────────────
// Shows answers only for questions they've already tried. A question they skipped is
// listed without its answer. Otherwise, bookmarking would reveal answers without using the
// free limit. If a tried question is waiting to be answered again, it's forfeited first so
// they can't look up the answer and then get credit for it.
router.get('/bookmarks', requireAuth, async (req: Request, res: Response) => {
  const user = (req as any).user;
  const questions = await db.getUserBookmarks(user.id);
  const answered = await db.getAnsweredQuestionIds(user.id, questions.map((q) => q.id));
  await redis.forfeitMiniappServed((req as any).telegramId, [...answered]);
  res.json(
    questions.map((q) =>
      answered.has(q.id)
        ? { ...withExplanationHtml(q), answered: true }
        : { ...toUnansweredQuestion(q), answered: false }
    )
  );
});

// ── POST /api/miniapp/bookmarks/:questionId ───────────────────────────────────
router.post('/bookmarks/:questionId', requireAuth, async (req: Request, res: Response) => {
  const user = (req as any).user;
  const questionId = Number(req.params.questionId);
  // Only questions they've been shown: waiting to be answered, or already tried
  const shown =
    (await redis.isMiniappServed((req as any).telegramId, questionId)) ||
    (await db.getAnsweredQuestionIds(user.id, [questionId])).has(questionId);
  if (!shown) return res.status(403).json({ error: "You can only save questions you've been shown" });
  await db.addBookmark(user.id, questionId);
  res.json({ ok: true });
});

// ── DELETE /api/miniapp/bookmarks/:questionId ─────────────────────────────────
router.delete('/bookmarks/:questionId', requireAuth, async (req: Request, res: Response) => {
  const user = (req as any).user;
  await db.removeBookmark(user.id, parseInt(String(req.params.questionId)));
  res.json({ ok: true });
});

// ── POST /api/miniapp/explanation-feedback/:questionId ────────────────────────
router.post('/explanation-feedback/:questionId', requireAuth, async (req: Request, res: Response) => {
  const user = (req as any).user;
  const questionId = parseInt(String(req.params.questionId), 10);
  const { rating } = req.body;
  if (!questionId || (rating !== 1 && rating !== -1)) return res.status(400).json({ error: 'questionId and rating (1 or -1) required' });
  await db.saveExplanationFeedback(user.id, questionId, rating);
  res.json({ ok: true });
});

// ── GET /api/miniapp/bookmarks/:questionId/check ──────────────────────────────
router.get('/bookmarks/:questionId/check', requireAuth, async (req: Request, res: Response) => {
  const user = (req as any).user;
  const bookmarked = await db.isBookmarked(user.id, parseInt(String(req.params.questionId)));
  res.json({ bookmarked });
});

// ── GET /api/miniapp/leaderboard ──────────────────────────────────────────────
router.get('/leaderboard', requireAuth, async (req: Request, res: Response) => {
  const [entries, myRank] = await Promise.all([
    db.getLeaderboard(),
    db.getLeaderboardRank((req as any).telegramId),
  ]);
  // Other students' Telegram ids aren't needed to show a leaderboard, so don't hand them out
  res.json({ entries: entries.map(({ telegram_id: _t, ...e }: any) => e), myRank });
});

export default router;
