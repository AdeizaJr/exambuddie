// src/db/index.ts
import crypto from 'crypto';
import { Pool, PoolClient, types } from 'pg';
import { User, Question, AttemptLog, UserStats, WeakTopic, SubjectStat } from '../types';
import { getCachedUser, setCachedUser, clearCachedUser } from '../services/redis';
import { TRIAL_DAYS } from '../services/trial';

// Return DATE columns as plain strings (not JS Date objects) to avoid timezone shifts
types.setTypeParser(1082, (val: string) => val);

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 50,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
});

pool.on('error', (err) => {
  console.error('Unexpected DB pool error:', err);
});

// Helper for raw queries
export async function query(text: string, params?: any[]) {
  return pool.query(text, params);
}

// Helpers
export async function getUser(telegramId: number | string): Promise<User | null> {
  const cached = await getCachedUser(telegramId);
  if (cached) return cached as unknown as User;
  const { rows } = await pool.query<User>('SELECT * FROM users WHERE telegram_id = $1', [telegramId]);
  const user = rows[0] || null;
  if (user) setCachedUser(telegramId, user).catch(() => {});
  return user;
}

// Set when Telegram tells us the user blocked the bot (or deleted their account).
// Proactive sends skip these users; any fresh /start or unblock clears it again.
export async function markUserBlocked(telegramId: number | string): Promise<void> {
  await pool.query(
    'UPDATE users SET blocked_at = NOW() WHERE telegram_id = $1 AND blocked_at IS NULL',
    [telegramId]
  );
  clearCachedUser(telegramId).catch(() => {});
}

export async function clearUserBlocked(telegramId: number | string): Promise<void> {
  await pool.query(
    'UPDATE users SET blocked_at = NULL WHERE telegram_id = $1 AND blocked_at IS NOT NULL',
    [telegramId]
  );
  clearCachedUser(telegramId).catch(() => {});
}

export async function getUserById(id: number): Promise<User | null> {
  const { rows } = await pool.query<User>('SELECT * FROM users WHERE id = $1', [id]);
  return rows[0] || null;
}

function generateReferralCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 8; i++) code += chars[crypto.randomInt(chars.length)];
  return code;
}

export async function upsertUser(ctx: any): Promise<User> {
  const { id, username, first_name } = ctx.from;
  const code = generateReferralCode();
  const { rows } = await pool.query<User>(
    `INSERT INTO users (telegram_id, username, first_name, referral_code)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (telegram_id) DO UPDATE
       SET username = $2, first_name = $3, updated_at = NOW(),
           blocked_at = NULL,
           referral_code = COALESCE(users.referral_code, EXCLUDED.referral_code)
     RETURNING *`,
    [id, username || null, first_name || 'Student', code]
  );
  const user = rows[0];
  setCachedUser(id, user).catch(() => {});
  return user;
}

const USER_UPDATABLE_COLUMNS = new Set<string>([
  'username', 'first_name', 'exam_type', 'subjects', 'target_year', 'plan',
  'plan_expires_at', 'daily_count', 'daily_reset_at', 'streak',
  'last_active_date', 'phone_number', 'notifications_enabled',
  'streak_freeze_used_at', 'trial_used', 'daily_reminder_hour', 'source',
  'consent_given_at', 'age_group', 'guardian_consent_at',
  'focus_subject', 'focus_topic',
]);

export async function updateUser(
  telegramId: number | string,
  fields: Partial<User>
): Promise<User> {
  const keys = Object.keys(fields);
  for (const k of keys) {
    if (!USER_UPDATABLE_COLUMNS.has(k)) throw new Error(`updateUser: column "${k}" is not updatable`);
  }
  const values = Object.values(fields);
  const setClause = keys.map((k, i) => `${k} = $${i + 2}`).join(', ');
  const { rows } = await pool.query<User>(
    `UPDATE users SET ${setClause}, updated_at = NOW()
     WHERE telegram_id = $1 RETURNING *`,
    [telegramId, ...values]
  );
  const user = rows[0];
  if (user) setCachedUser(telegramId, user).catch(() => {});
  return user;
}

// True once this telegram_id has ever been given the welcome trial (survives account
// deletion, same as grantTrial's guard), so copy never promises a trial they can't get.
export async function hasHadTrial(telegramId: number | string): Promise<boolean> {
  const { rowCount } = await pool.query(`SELECT 1 FROM trial_grants WHERE telegram_id = $1`, [telegramId]);
  return !!rowCount;
}

export async function grantTrial(telegramId: number | string): Promise<User | null> {
  // trial_grants is checked instead of relying on users.trial_used alone — that column
  // lives on the users row, which deleteUser() hard-deletes, so a delete-and-rejoin would
  // otherwise reset it to FALSE and hand out a second free trial. This table is never
  // touched by deleteUser(), so it's the durable record of "has this telegram_id ever
  // had a trial." The INSERT ... ON CONFLICT DO NOTHING doubles as the race guard: only
  // one of two concurrent grantTrial() calls for the same telegramId can win the insert.
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rowCount } = await client.query(
      `INSERT INTO trial_grants (telegram_id, trial_days) VALUES ($1, $2) ON CONFLICT (telegram_id) DO NOTHING`,
      [telegramId, TRIAL_DAYS]
    );
    if (!rowCount) {
      await client.query('ROLLBACK');
      return null;
    }
    const { rows } = await client.query<User>(
      `UPDATE users SET
         plan = 'premium',
         plan_expires_at = NOW() + make_interval(days => $2),
         trial_used = TRUE
       WHERE telegram_id = $1 AND trial_used = FALSE
       RETURNING *`,
      [telegramId, TRIAL_DAYS]
    );
    await client.query('COMMIT');
    const user = rows[0];
    if (user) setCachedUser(telegramId, user).catch(() => {});
    return user || null;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

function isAllExams(examType: string): boolean {
  return examType === 'ALL' || examType === 'BOTH';
}

export async function getSubjectAvailability(subject: string): Promise<{ examType: string; years: number[] }[]> {
  const { rows } = await pool.query(
    `SELECT exam_type, ARRAY_AGG(DISTINCT year ORDER BY year) AS years
     FROM questions
     WHERE subject = $1 AND year IS NOT NULL AND is_active = TRUE
     GROUP BY exam_type
     ORDER BY exam_type`,
    [subject]
  );
  return rows.map((r: any) => ({ examType: r.exam_type as string, years: r.years as number[] }));
}

export async function getSubjectsWithQuestions(examType: string): Promise<string[]> {
  const all = isAllExams(examType);
  const params: any[] = all ? [] : [examType];
  const examFilter = all ? '' : 'AND exam_type = $1';
  const { rows } = await pool.query(
    `SELECT DISTINCT subject FROM questions WHERE is_active = TRUE ${examFilter}`,
    params
  );
  return rows.map((r: any) => r.subject as string);
}

export async function getTopicsForSubject(
  examType: string,
  subject: string,
  year?: number | null
): Promise<string[]> {
  const all = isAllExams(examType);
  const params: any[] = all ? [subject] : [examType, subject];
  const subjectIdx = all ? 1 : 2;
  const examFilter = all ? '' : 'AND exam_type = $1';
  let yearFilter = '';
  if (year) { params.push(year); yearFilter = `AND year = $${params.length}`; }
  const { rows } = await pool.query(
    `SELECT DISTINCT topic FROM questions
     WHERE subject = $${subjectIdx} ${examFilter} ${yearFilter}
       AND topic IS NOT NULL AND topic != '' AND is_active = TRUE
     ORDER BY topic`,
    params
  );
  return rows.map((r: any) => r.topic as string);
}

// Whether a subject has any diagram question at all — drives whether the
// "🖼 Questions with Diagram" topic-picker button shows up for that subject.
export async function subjectHasDiagrams(
  examType: string,
  subject: string,
  year?: number | null
): Promise<boolean> {
  const all = isAllExams(examType);
  const params: any[] = all ? [subject] : [examType, subject];
  const subjectIdx = all ? 1 : 2;
  const examFilter = all ? '' : 'AND exam_type = $1';
  let yearFilter = '';
  if (year) { params.push(year); yearFilter = `AND year = $${params.length}`; }
  const { rows } = await pool.query(
    `SELECT EXISTS (
       SELECT 1 FROM questions
       WHERE subject = $${subjectIdx} ${examFilter} ${yearFilter}
         AND image_url IS NOT NULL AND image_url != '' AND is_active = TRUE
     ) AS exists`,
    params
  );
  return !!rows[0]?.exists;
}

async function getSpacedQuestion(
  examType: string,
  subject: string,
  excludeIds: number[],
  year: number | null | undefined,
  topic: string | null | undefined,
  userId: number,
  diagramOnly = false
): Promise<Question | null> {
  const all = isAllExams(examType);
  const params: any[] = [];
  if (!all) params.push(examType);
  params.push(subject);
  params.push(userId);
  const subjectIdx = all ? 1 : 2;
  const userIdx = all ? 2 : 3;
  const examFilter = all ? '' : 'AND q.exam_type = $1';

  let yearFilter = '';
  if (year) { yearFilter = `AND q.year = $${params.length + 1}`; params.push(year); }
  let topicFilter = '';
  if (topic) { topicFilter = `AND q.topic ILIKE $${params.length + 1}`; params.push(`%${topic}%`); }
  const diagramFilter = diagramOnly ? `AND q.image_url IS NOT NULL AND q.image_url != ''` : '';
  const excStart = params.length + 1;
  const excFilter = excludeIds.length > 0
    ? `AND q.id NOT IN (${excludeIds.map((_, i) => `$${excStart + i}`).join(',')})`
    : '';
  params.push(...excludeIds);

  const { rows } = await pool.query<Question>(
    `SELECT DISTINCT ON (q.id) q.* FROM questions q
     JOIN attempts a ON a.question_id = q.id
     WHERE q.subject = $${subjectIdx} ${examFilter} ${yearFilter} ${topicFilter} ${diagramFilter} ${excFilter}
       AND q.is_active = TRUE
       AND a.user_id = $${userIdx}
       AND a.is_correct = FALSE
       AND a.attempted_at > NOW() - INTERVAL '30 days'
     ORDER BY q.id, RANDOM() LIMIT 1`,
    params
  );
  return rows[0] || null;
}

export async function getRandomQuestion(
  examType: string,
  subject: string,
  excludeIds: number[] = [],
  year?: number | null,
  topic?: string | null,
  userId?: number,
  diagramOnly = false
): Promise<Question | null> {
  // 40% chance: serve a previously wrong question (spaced repetition)
  if (userId && Math.random() < 0.4) {
    const wrong = await getSpacedQuestion(examType, subject, excludeIds, year, topic, userId, diagramOnly);
    if (wrong) return wrong;
  }

  const all = isAllExams(examType);
  const params: any[] = all ? [subject] : [examType, subject];
  const subjectIdx = all ? 1 : 2;
  const examFilter = all ? '' : 'AND exam_type = $1';

  let yearFilter = '';
  if (year) {
    yearFilter = `AND year = $${params.length + 1}`;
    params.push(year);
  }

  let topicFilter = '';
  if (topic) {
    topicFilter = `AND topic ILIKE $${params.length + 1}`;
    params.push(`%${topic}%`);
  }

  const diagramFilter = diagramOnly ? `AND image_url IS NOT NULL AND image_url != ''` : '';

  const excludeStart = params.length + 1;
  const excludeFilter =
    excludeIds.length > 0
      ? `AND id NOT IN (${excludeIds.map((_, i) => `$${excludeStart + i}`).join(',')})`
      : '';
  params.push(...excludeIds);

  const { rows } = await pool.query<Question>(
    `SELECT * FROM questions
     WHERE subject = $${subjectIdx} ${examFilter} ${yearFilter} ${topicFilter} ${diagramFilter} ${excludeFilter}
       AND is_active = TRUE
     ORDER BY RANDOM() LIMIT 1`,
    params
  );
  return rows[0] || null;
}

export async function getQuestionsByTopic(
  examType: string,
  subject: string,
  topic: string,
  limit = 10
): Promise<Question[]> {
  const all = isAllExams(examType);
  const params: any[] = all
    ? [subject, `%${topic}%`, limit]
    : [examType, subject, `%${topic}%`, limit];
  const subjectIdx = all ? 1 : 2;
  const topicIdx = subjectIdx + 1;
  const limitIdx = topicIdx + 1;
  const examFilter = all ? '' : 'AND exam_type = $1';

  const { rows } = await pool.query<Question>(
    `SELECT * FROM questions
     WHERE subject = $${subjectIdx} ${examFilter} AND topic ILIKE $${topicIdx}
       AND is_active = TRUE
     ORDER BY RANDOM() LIMIT $${limitIdx}`,
    params
  );
  return rows;
}

export async function getQuizQuestions(
  examType: string,
  subject: string,
  limit = 40,
  year?: number | null
): Promise<Question[]> {
  const all = isAllExams(examType);
  const params: any[] = all ? [subject] : [examType, subject];
  const subjectIdx = all ? 1 : 2;
  const examFilter = all ? '' : 'AND exam_type = $1';

  let yearFilter = '';
  if (year) {
    params.push(year);
    yearFilter = `AND year = $${params.length}`;
  }

  params.push(limit);
  const limitIdx = params.length;

  const { rows } = await pool.query<Question>(
    `SELECT * FROM questions
     WHERE subject = $${subjectIdx} ${examFilter} ${yearFilter}
       AND is_active = TRUE
     ORDER BY RANDOM() LIMIT $${limitIdx}`,
    params
  );
  return rows;
}

// Questions for the first-session check-up: one per topic where possible, so the result
// can say which topics a new student already knows. Named topics come before the
// catch-all "General" buckets; if a subject has fewer topics than `limit`, the rest are
// filled with random questions.
export async function getDiagnosticQuestions(
  examType: string,
  subject: string,
  limit = 10
): Promise<Question[]> {
  const all = isAllExams(examType);
  const params: any[] = all ? [subject, limit] : [subject, limit, examType];
  const examFilter = all ? '' : 'AND exam_type = $3';
  const { rows } = await pool.query<Question>(
    `WITH ranked AS (
       SELECT id,
              (topic IS NULL OR topic = '' OR topic ILIKE 'general%') AS generic,
              ROW_NUMBER() OVER (PARTITION BY COALESCE(NULLIF(topic, ''), 'General') ORDER BY RANDOM()) AS rn
       FROM questions
       WHERE subject = $1 ${examFilter} AND is_active = TRUE
     ), picked AS (
       SELECT id FROM ranked ORDER BY (rn = 1) DESC, generic ASC, RANDOM() LIMIT $2
     )
     SELECT q.* FROM questions q JOIN picked p ON p.id = q.id ORDER BY RANDOM()`,
    params
  );
  return rows;
}

export async function getQuizQuestionsMulti(
  examType: string,
  subjects: string[],
  limit = 40,
  year?: number | null
): Promise<Question[]> {
  const perSubject = Math.ceil(limit / subjects.length);
  const all = isAllExams(examType);
  const combined: Question[] = [];

  for (const subject of subjects) {
    const params: any[] = all ? [subject] : [examType, subject];
    const subjectIdx = all ? 1 : 2;
    const examFilter = all ? '' : 'AND exam_type = $1';

    let yearFilter = '';
    if (year) {
      params.push(year);
      yearFilter = `AND year = $${params.length}`;
    }
    params.push(perSubject);
    const limitIdx = params.length;

    const { rows } = await pool.query<Question>(
      `SELECT * FROM questions
       WHERE subject = $${subjectIdx} ${examFilter} ${yearFilter}
         AND is_active = TRUE
       ORDER BY RANDOM() LIMIT $${limitIdx}`,
      params
    );
    combined.push(...rows);
  }

  // Shuffle the combined pool
  for (let i = combined.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [combined[i], combined[j]] = [combined[j], combined[i]];
  }
  return combined.slice(0, limit);
}

export async function getJambSubjectCounts(): Promise<{ subject: string; count: number }[]> {
  const { rows } = await pool.query<{ subject: string; count: number }>(
    `SELECT subject, COUNT(*)::int AS count
     FROM questions
     WHERE exam_type = 'JAMB' AND is_active = TRUE
     GROUP BY subject
     HAVING COUNT(*) > 0
     ORDER BY count DESC, subject ASC`
  );
  return rows;
}

export async function getQuestionsByIds(ids: number[]): Promise<Question[]> {
  if (!ids.length) return [];
  const { rows } = await pool.query<Question>(
    `SELECT * FROM questions WHERE id = ANY($1::int[])`,
    [ids]
  );
  return rows;
}

export async function logAttempt({
  userId,
  questionId,
  selectedOption,
  isCorrect,
  sessionId,
  timeTakenMs,
}: AttemptLog): Promise<void> {
  await pool.query(
    `INSERT INTO attempts (user_id, question_id, selected_option, is_correct, session_id, time_taken_ms)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [userId, questionId, selectedOption, isCorrect, sessionId, timeTakenMs || 0]
  );
}

export async function logAttemptsBatch(entries: AttemptLog[]): Promise<void> {
  if (!entries.length) return;
  const values: unknown[] = [];
  const placeholders: string[] = [];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const base = i * 6;
    placeholders.push(`($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5}, $${base + 6})`);
    values.push(e.userId, e.questionId, e.selectedOption, e.isCorrect, e.sessionId, e.timeTakenMs || 0);
  }
  await pool.query(
    `INSERT INTO attempts (user_id, question_id, selected_option, is_correct, session_id, time_taken_ms)
     VALUES ${placeholders.join(', ')}`,
    values
  );
}

export async function saveQuizSession({
  sessionId,
  userId,
  subject,
  totalQuestions,
  correctCount,
  startTime,
  endTime,
  mode = 'quiz',
  timeLimitSecs = 3000,
}: {
  sessionId: string;
  userId: number;
  subject: string;
  totalQuestions: number;
  correctCount: number;
  startTime: number;
  endTime: number;
  // 'diagnostic' for the first-session check-up, so it stays out of quiz history
  mode?: 'quiz' | 'diagnostic';
  timeLimitSecs?: number;
}): Promise<void> {
  await pool.query(
    `INSERT INTO sessions (id, user_id, mode, subject, total_questions, correct_count, started_at, ended_at, time_limit_secs)
     VALUES ($1, $2, $8, $3, $4, $5, to_timestamp($6 / 1000.0), to_timestamp($7 / 1000.0), $9)
     ON CONFLICT (id) DO NOTHING`,
    [sessionId, userId, subject, totalQuestions, correctCount, startTime, endTime, mode, timeLimitSecs]
  );
}

export async function getQuizHistory(userId: number, limit = 10): Promise<any[]> {
  const { rows } = await pool.query(
    `SELECT id, subject, total_questions, correct_count, started_at, ended_at
     FROM sessions
     WHERE user_id = $1 AND mode = 'quiz' AND ended_at IS NOT NULL
     ORDER BY started_at DESC
     LIMIT $2`,
    [userId, limit]
  );
  return rows;
}

export async function getUserStats(userId: number, examType?: string): Promise<UserStats> {
  if (examType && examType !== 'all') {
    const { rows } = await pool.query<UserStats>(
      `SELECT
         COUNT(*) as total_attempts,
         SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) as correct,
         ROUND(100.0 * SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0), 1) as accuracy
       FROM attempts a
       JOIN questions q ON a.question_id = q.id
       WHERE a.user_id = $1 AND q.exam_type = $2`,
      [userId, examType]
    );
    return rows[0];
  }
  const { rows } = await pool.query<UserStats>(
    `SELECT
       COUNT(*) as total_attempts,
       SUM(CASE WHEN is_correct THEN 1 ELSE 0 END) as correct,
       ROUND(100.0 * SUM(CASE WHEN is_correct THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0), 1) as accuracy
     FROM attempts WHERE user_id = $1`,
    [userId]
  );
  return rows[0];
}

export async function getWeakTopics(
  userId: number,
  subject: string,
  examType?: string
): Promise<WeakTopic[]> {
  const filtered = examType && examType !== 'all';
  const params: any[] = filtered ? [userId, subject, examType] : [userId, subject];
  const { rows } = await pool.query<WeakTopic>(
    `SELECT q.topic,
            COUNT(*) as attempts,
            SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) as correct,
            ROUND(100.0 * SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) / COUNT(*), 1) as accuracy
     FROM attempts a
     JOIN questions q ON a.question_id = q.id
     WHERE a.user_id = $1 AND q.subject = $2 AND q.topic IS NOT NULL
     ${filtered ? 'AND q.exam_type = $3' : ''}
     GROUP BY q.topic HAVING COUNT(*) >= 2 AND ROUND(100.0 * SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) / COUNT(*), 1) < 100
     ORDER BY accuracy ASC LIMIT 3`,
    params
  );
  return rows;
}

// Surfaces a behavioral mistake pattern (not just "weak in topic X") from a user's most
// recent wrong attempts — a guessing habit, adjacent-option confusion, or rushing. This is
// a different, complementary signal to per-topic accuracy: two students can have identical
// topic weaknesses for completely different underlying reasons.
export async function getMistakePattern(userId: number): Promise<string | null> {
  const { rows } = await pool.query<{
    selected_option: string | null;
    correct_option: string;
    is_correct: boolean;
    time_taken_ms: number | null;
  }>(
    `SELECT a.selected_option, q.correct_option, a.is_correct, a.time_taken_ms
     FROM attempts a
     JOIN questions q ON a.question_id = q.id
     WHERE a.user_id = $1
     ORDER BY a.attempted_at DESC
     LIMIT 80`,
    [userId]
  );

  // selected_option is a single space (not NULL) when a question timed out with no
  // answer — truthy in JS, but not a real "picked the wrong option" data point. A timeout
  // is a different signal (ran out of time) than a guessing/confusion pattern, so exclude it.
  const wrong = rows
    .filter(r => !r.is_correct && r.selected_option && /^[A-E]$/.test(r.selected_option.trim()))
    .map(r => ({ ...r, selected_option: r.selected_option!.trim() }));
  if (wrong.length < 15) return null; // not enough signal yet

  // 1. Single-letter guessing bias — one option dominates their wrong answers regardless
  // of what the correct answer actually was.
  const letterCounts: Record<string, number> = {};
  for (const r of wrong) letterCounts[r.selected_option] = (letterCounts[r.selected_option] || 0) + 1;
  const [topLetter, topCount] = Object.entries(letterCounts).sort((a, b) => b[1] - a[1])[0];
  if (topCount / wrong.length >= 0.45) {
    const pct = Math.round((topCount / wrong.length) * 100);
    return `You tend to pick <b>${topLetter}</b> when you're unsure — ${pct}% of your wrong answers were ${topLetter}. That's a guessing habit, not a knowledge gap. Try eliminating options you're sure are wrong before picking.`;
  }

  // 2. Adjacent-option confusion — picks the option right next to the correct one more
  // often than chance would predict.
  const letterIndex: Record<string, number> = { A: 0, B: 1, C: 2, D: 3, E: 4 };
  const adjacent = wrong.filter(r => {
    const a = letterIndex[r.selected_option];
    const b = letterIndex[r.correct_option];
    return a !== undefined && b !== undefined && Math.abs(a - b) === 1;
  });
  if (adjacent.length / wrong.length >= 0.4) {
    const pct = Math.round((adjacent.length / wrong.length) * 100);
    return `You often pick the option right next to the correct one — ${pct}% of your wrong answers were adjacent to the right one. Slow down and compare similar-looking options before choosing.`;
  }

  // 3. Rushing — answers wrong questions noticeably faster than correct ones.
  const wrongTimed = wrong.filter(r => r.time_taken_ms != null);
  const correctTimed = rows.filter(r => r.is_correct && r.time_taken_ms != null);
  if (wrongTimed.length >= 10 && correctTimed.length >= 10) {
    const avg = (arr: { time_taken_ms: number | null }[]) => arr.reduce((s, r) => s + r.time_taken_ms!, 0) / arr.length;
    const wrongAvg = avg(wrongTimed);
    const correctAvg = avg(correctTimed);
    if (wrongAvg < correctAvg * 0.6) {
      const pct = Math.round((1 - wrongAvg / correctAvg) * 100);
      return `You answer wrong questions ${pct}% faster than the ones you get right — you're rushing. Re-read the question once before picking an answer.`;
    }
  }

  return null;
}

export async function getSubjectStats(userId: number, examType?: string): Promise<SubjectStat[]> {
  const filtered = examType && examType !== 'all';
  const params: any[] = filtered ? [userId, examType] : [userId];
  const { rows } = await pool.query<SubjectStat>(
    `SELECT q.subject,
            COUNT(*) as attempts,
            SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) as correct,
            ROUND(100.0 * SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0), 1) as accuracy
     FROM attempts a
     JOIN questions q ON a.question_id = q.id
     WHERE a.user_id = $1 ${filtered ? 'AND q.exam_type = $2' : ''}
     GROUP BY q.subject HAVING COUNT(*) >= 3
     ORDER BY accuracy DESC`,
    params
  );
  return rows;
}

export interface LeaderboardEntry {
  rank: number;
  first_name: string;
  correct: number;
  total: number;
  accuracy: number;
  telegram_id: number;
}

// Monday 00:00 WAT — resets every week
const WAT_WEEK_START = `(date_trunc('week', now() at time zone 'Africa/Lagos') at time zone 'Africa/Lagos')`;

export async function getLeaderboard(subject?: string): Promise<LeaderboardEntry[]> {
  const subjectFilter = subject ? `AND q.subject = $1` : '';
  const params = subject ? [subject] : [];

  const { rows } = await pool.query(
    `SELECT
       u.first_name,
       u.telegram_id,
       COUNT(*) AS total,
       SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) AS correct,
       ROUND(100.0 * SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) / COUNT(*), 1) AS accuracy
     FROM attempts a
     JOIN users u ON a.user_id = u.id
     JOIN questions q ON a.question_id = q.id
     WHERE a.attempted_at >= ${WAT_WEEK_START}
     ${subjectFilter}
     GROUP BY u.id, u.first_name, u.telegram_id
     HAVING COUNT(*) >= 5
     ORDER BY accuracy DESC, total DESC
     LIMIT 10`,
    params
  );

  return rows.map((r, i) => ({
    rank: i + 1,
    first_name: r.first_name,
    telegram_id: parseInt(r.telegram_id),
    correct: parseInt(r.correct),
    total: parseInt(r.total),
    accuracy: parseFloat(r.accuracy),
  }));
}

export async function getLeaderboardRank(telegramId: number, subject?: string): Promise<number | null> {
  const subjectFilter = subject ? `AND q.subject = $1` : '';
  const params: any[] = subject ? [subject] : [];

  const { rows } = await pool.query(
    `SELECT rank FROM (
       SELECT
         u.id,
         RANK() OVER (ORDER BY
           ROUND(100.0 * SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) / COUNT(*), 1) DESC,
           COUNT(*) DESC
         ) AS rank
       FROM attempts a
       JOIN users u ON a.user_id = u.id
       JOIN questions q ON a.question_id = q.id
       WHERE a.attempted_at >= ${WAT_WEEK_START}
       ${subjectFilter}
       GROUP BY u.id
       HAVING COUNT(*) >= 5
     ) ranked
     JOIN users u ON ranked.id = u.id
     WHERE u.telegram_id = $${params.length + 1}`,
    [...params, telegramId]
  );

  return rows[0] ? parseInt(rows[0].rank) : null;
}

export async function snapshotLeaderboard(): Promise<number> {
  const weekStartExpr = `date_trunc('week', now() at time zone 'Africa/Lagos')::date`;
  const { rows: existing } = await pool.query(
    `SELECT 1 FROM leaderboard_snapshots WHERE week_start = (${weekStartExpr}) LIMIT 1`
  );
  if (existing.length > 0) return 0;

  const entries = await getLeaderboard();
  if (entries.length === 0) return 0;

  for (const e of entries) {
    await pool.query(
      `INSERT INTO leaderboard_snapshots (week_start, rank, telegram_id, first_name, correct, total, accuracy)
       VALUES ((${weekStartExpr}), $1, $2, $3, $4, $5, $6)
       ON CONFLICT (week_start, rank) DO NOTHING`,
      [e.rank, e.telegram_id, e.first_name, e.correct, e.total, e.accuracy]
    );
  }
  return entries.length;
}

export async function getLastWeekSnapshot(): Promise<LeaderboardEntry[]> {
  // Snapshots are keyed by Monday in Africa/Lagos (WAT), so look up last week's WAT Monday.
  const { rows } = await pool.query(
    `SELECT rank, telegram_id, first_name, correct, total, accuracy
     FROM leaderboard_snapshots
     WHERE week_start = (date_trunc('week', now() at time zone 'Africa/Lagos')::date - 7)
     ORDER BY rank ASC`
  );
  return rows.map(r => ({
    rank: parseInt(r.rank),
    telegram_id: parseInt(r.telegram_id),
    first_name: r.first_name,
    correct: parseInt(r.correct),
    total: parseInt(r.total),
    accuracy: parseFloat(r.accuracy),
  }));
}

export async function getLeaderboardSnapshot(weekStart: string): Promise<LeaderboardEntry[]> {
  const { rows } = await pool.query(
    `SELECT rank, telegram_id, first_name, correct, total, accuracy
     FROM leaderboard_snapshots
     WHERE week_start = $1
     ORDER BY rank ASC`,
    [weekStart]
  );
  return rows.map(r => ({
    rank: parseInt(r.rank),
    telegram_id: parseInt(r.telegram_id),
    first_name: r.first_name,
    correct: parseInt(r.correct),
    total: parseInt(r.total),
    accuracy: parseFloat(r.accuracy),
  }));
}

export async function getSnapshotWeeks(): Promise<string[]> {
  const { rows } = await pool.query(
    `SELECT DISTINCT week_start::text
     FROM leaderboard_snapshots
     ORDER BY week_start DESC`
  );
  return rows.map(r => r.week_start);
}

export interface WeeklyRankRow {
  user_id: number;
  rank: number;
  correct: number;
  total: number;
  telegram_id: number;
  first_name: string | null;
  sendable: boolean;
  sent: boolean;
}

// Ranks every user by correct answers so far this WAT week (Mon-Sun). Users who
// answered nothing tie at the bottom. Runs once per week: returns this week's start
// date, computing the rows only if none exist yet, so a later run reuses them.
export async function rankThisWeek(): Promise<string> {
  const { rows } = await pool.query(
    `SELECT date_trunc('week', now() at time zone 'Africa/Lagos')::date::text AS week_start`
  );
  const weekStart: string = rows[0].week_start;

  const { rows: existing } = await pool.query(
    `SELECT 1 FROM weekly_ranks WHERE week_start = $1 LIMIT 1`, [weekStart]
  );
  if (existing.length > 0) return weekStart;

  await pool.query(
    `INSERT INTO weekly_ranks (week_start, user_id, rank, correct, total)
     SELECT $1::date, u.id,
            RANK() OVER (ORDER BY COALESCE(s.correct, 0) DESC),
            COALESCE(s.correct, 0), COALESCE(s.total, 0)
     FROM users u
     LEFT JOIN (
       SELECT user_id, COUNT(*) AS total, COUNT(*) FILTER (WHERE is_correct) AS correct
       FROM attempts
       WHERE attempted_at >= ${WAT_WEEK_START}
       GROUP BY user_id
     ) s ON s.user_id = u.id
     ON CONFLICT (week_start, user_id) DO NOTHING`,
    [weekStart]
  );
  return weekStart;
}

// Every ranked user for the week, best first. `sendable` mirrors the other broadcast
// crons: onboarded, notifications on, hasn't blocked the bot.
export async function getWeeklyRanks(weekStart: string): Promise<WeeklyRankRow[]> {
  const { rows } = await pool.query(
    `SELECT wr.user_id, wr.rank, wr.correct, wr.total, u.telegram_id, u.first_name,
            (u.exam_type IS NOT NULL AND u.notifications_enabled = TRUE AND u.blocked_at IS NULL) AS sendable,
            wr.sent_at IS NOT NULL AS sent
     FROM weekly_ranks wr
     JOIN users u ON u.id = wr.user_id
     WHERE wr.week_start = $1
     ORDER BY wr.rank ASC, wr.total ASC`,
    [weekStart]
  );
  return rows.map(r => ({
    user_id: r.user_id,
    rank: parseInt(r.rank),
    correct: parseInt(r.correct),
    total: parseInt(r.total),
    telegram_id: parseInt(r.telegram_id),
    first_name: r.first_name,
    sendable: r.sendable,
    sent: r.sent,
  }));
}

export async function markWeeklyRanksSent(weekStart: string, userIds: number[]): Promise<void> {
  if (!userIds.length) return;
  await pool.query(
    `UPDATE weekly_ranks SET sent_at = NOW() WHERE week_start = $1 AND user_id = ANY($2)`,
    [weekStart, userIds]
  );
}

export interface SubscriptionHistoryEntry {
  plan: string;
  amount_ngn: number;
  status: string;
  started_at: string | null;
  is_recurring: boolean;
  cancelled_at: string | null;
}

export async function getSubscriptionHistory(userId: number, limit = 10): Promise<SubscriptionHistoryEntry[]> {
  const { rows } = await pool.query(
    `SELECT plan, amount_ngn, status, started_at, is_recurring, cancelled_at
     FROM subscriptions
     WHERE user_id = $1 AND status != 'pending'
     ORDER BY started_at DESC NULLS LAST, created_at DESC
     LIMIT $2`,
    [userId, limit]
  );
  return rows;
}

export async function incrementDailyCount(telegramId: number | string): Promise<void> {
  await pool.query(`UPDATE users SET daily_count = daily_count + 1 WHERE telegram_id = $1`, [
    telegramId,
  ]);
  await clearCachedUser(telegramId).catch(() => {});
}

// WAT = UTC+1. All date logic uses WAT so Nigerian users practicing near midnight
// don't get credited to the wrong day.
function watDateString(offsetDays = 0): string {
  return new Date(Date.now() + 60 * 60 * 1000 + offsetDays * 86400000)
    .toISOString()
    .split('T')[0];
}

export async function updateStreak(telegramId: number | string): Promise<{ streak: number; isFirstToday: boolean } | undefined> {
  const today = watDateString();
  const yesterday = watDateString(-1);
  const user = await getUser(telegramId);
  if (!user) return;
  const lastActive = user.last_active_date
    ? new Date(new Date(user.last_active_date).getTime() + 60 * 60 * 1000).toISOString().split('T')[0]
    : null;
  if (lastActive === today) return { streak: user.streak, isFirstToday: false };
  // A streak freeze covers exactly one missed day: if yesterday was frozen and the
  // user was last active the day before, the streak carries on instead of restarting.
  const freezeDate = user.streak_freeze_used_at ? String(user.streak_freeze_used_at).slice(0, 10) : null;
  const bridgedByFreeze = freezeDate === yesterday && lastActive === watDateString(-2);
  const newStreak = lastActive === yesterday || bridgedByFreeze ? user.streak + 1 : 1;
  await pool.query(`UPDATE users SET streak = $1, last_active_date = $2 WHERE telegram_id = $3`, [
    newStreak,
    today,
    telegramId,
  ]);
  await clearCachedUser(telegramId).catch(() => {});
  return { streak: newStreak, isFirstToday: true };
}

export async function getWeeklyActivity(userId: number): Promise<boolean[]> {
  // Returns [Mon, Tue, Wed, Thu, Fri, Sat, Sun] using WAT (UTC+1) dates
  const nowWAT = new Date(Date.now() + 60 * 60 * 1000);
  const dayOfWeek = nowWAT.getUTCDay(); // 0=Sun
  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const mondayWAT = new Date(nowWAT);
  mondayWAT.setUTCDate(nowWAT.getUTCDate() + mondayOffset);
  mondayWAT.setUTCHours(0, 0, 0, 0);
  // convert back to UTC for the DB query: WAT midnight = UTC 23:00 previous day
  const mondayUTC = new Date(mondayWAT.getTime() - 60 * 60 * 1000);

  const { rows } = await pool.query(
    `SELECT DISTINCT DATE(attempted_at AT TIME ZONE 'Africa/Lagos') as day FROM attempts
     WHERE user_id = $1 AND attempted_at >= $2
     ORDER BY day`,
    [userId, mondayUTC.toISOString()]
  );

  const activeDays = new Set(rows.map((r: any) => {
    const d = new Date(r.day);
    return new Date(d.getTime() + 60 * 60 * 1000).toISOString().split('T')[0];
  }));

  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(mondayWAT);
    d.setUTCDate(mondayWAT.getUTCDate() + i);
    return activeDays.has(d.toISOString().split('T')[0]);
  });
}

export async function getTotalAttempts(userId: number): Promise<number> {
  const { rows } = await pool.query('SELECT COUNT(*) as cnt FROM attempts WHERE user_id = $1', [userId]);
  return parseInt(rows[0].cnt, 10);
}

export async function getTotalWrongAttempts(userId: number): Promise<number> {
  const { rows } = await pool.query(
    'SELECT COUNT(*) as cnt FROM attempts WHERE user_id = $1 AND is_correct = false',
    [userId]
  );
  return parseInt(rows[0].cnt, 10);
}

export async function getSubjectQuestionCounts(subjects: string[]): Promise<Record<string, number>> {
  if (!subjects.length) return {};
  const { rows } = await pool.query(
    `SELECT subject, COUNT(*) as count FROM questions
     WHERE subject = ANY($1) AND is_active = TRUE
     GROUP BY subject`,
    [subjects]
  );
  const map: Record<string, number> = {};
  for (const row of rows) map[row.subject] = parseInt(row.count, 10);
  return map;
}


export interface WeeklyReport {
  thisWeek: { attempts: number; accuracy: number };
  lastWeek: { attempts: number; accuracy: number };
  subjectBreakdown: { subject: string; attempts: number; accuracy: number }[];
  weakTopics: { subject: string; topic: string; accuracy: number; attempts: number }[];
  bestSubject: { subject: string; accuracy: number } | null;
  coverageStats: { subject: string; seen: number; total: number }[];
  percentileRank: number | null;
}

export async function getWeeklyReport(userId: number): Promise<WeeklyReport> {
  const [thisWeekRes, lastWeekRes, subjectRes, weakRes, coverageRes, percentileRes] = await Promise.all([
    pool.query(
      `SELECT COUNT(*) as attempts,
              ROUND(100.0 * SUM(CASE WHEN is_correct THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0), 1) as accuracy
       FROM attempts WHERE user_id = $1 AND attempted_at > NOW() - INTERVAL '7 days'`,
      [userId]
    ),
    pool.query(
      `SELECT COUNT(*) as attempts,
              ROUND(100.0 * SUM(CASE WHEN is_correct THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0), 1) as accuracy
       FROM attempts WHERE user_id = $1
         AND attempted_at > NOW() - INTERVAL '14 days'
         AND attempted_at <= NOW() - INTERVAL '7 days'`,
      [userId]
    ),
    pool.query(
      `SELECT q.subject,
              COUNT(*) as attempts,
              ROUND(100.0 * SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0), 1) as accuracy
       FROM attempts a
       JOIN questions q ON a.question_id = q.id
       WHERE a.user_id = $1 AND a.attempted_at > NOW() - INTERVAL '7 days'
       GROUP BY q.subject ORDER BY attempts DESC`,
      [userId]
    ),
    pool.query(
      `SELECT q.subject, q.topic,
              COUNT(*) as attempts,
              ROUND(100.0 * SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0), 1) as accuracy
       FROM attempts a
       JOIN questions q ON a.question_id = q.id
       WHERE a.user_id = $1 AND a.attempted_at > NOW() - INTERVAL '7 days'
         AND q.topic IS NOT NULL
       GROUP BY q.subject, q.topic HAVING COUNT(*) >= 2
       ORDER BY accuracy ASC LIMIT 5`,
      [userId]
    ),
    pool.query(
      `SELECT q.subject,
              COUNT(DISTINCT a.question_id) as seen,
              totals.total
       FROM attempts a
       JOIN questions q ON a.question_id = q.id
       JOIN (
         SELECT subject, COUNT(*) as total
         FROM questions
         WHERE is_active = TRUE
         GROUP BY subject
       ) totals ON q.subject = totals.subject
       WHERE a.user_id = $1
       GROUP BY q.subject, totals.total`,
      [userId]
    ),
    pool.query(
      `SELECT ROUND(
         100.0 * COUNT(CASE WHEN all_accs.acc < user_acc.user_accuracy THEN 1 END)
         / NULLIF(COUNT(*), 0)
       ) as percentile
       FROM (
         SELECT user_id,
                ROUND(100.0 * SUM(CASE WHEN is_correct THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0), 1) as acc
         FROM attempts
         WHERE attempted_at > NOW() - INTERVAL '7 days'
         GROUP BY user_id HAVING COUNT(*) >= 5
       ) all_accs
       CROSS JOIN (
         SELECT ROUND(100.0 * SUM(CASE WHEN is_correct THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0), 1) as user_accuracy
         FROM attempts WHERE user_id = $1 AND attempted_at > NOW() - INTERVAL '7 days'
       ) user_acc`,
      [userId]
    ),
  ]);

  const subjectBreakdown = subjectRes.rows.map((r: any) => ({
    subject: r.subject,
    attempts: parseInt(r.attempts),
    accuracy: parseFloat(r.accuracy),
  }));

  const bestSubject = subjectBreakdown.length > 0
    ? [...subjectBreakdown].sort((a, b) => b.accuracy - a.accuracy)[0]
    : null;

  return {
    thisWeek: {
      attempts: parseInt(thisWeekRes.rows[0]?.attempts || '0'),
      accuracy: parseFloat(thisWeekRes.rows[0]?.accuracy || '0'),
    },
    lastWeek: {
      attempts: parseInt(lastWeekRes.rows[0]?.attempts || '0'),
      accuracy: parseFloat(lastWeekRes.rows[0]?.accuracy || '0'),
    },
    subjectBreakdown,
    weakTopics: weakRes.rows.map((r: any) => ({
      subject: r.subject,
      topic: r.topic,
      attempts: parseInt(r.attempts),
      accuracy: parseFloat(r.accuracy),
    })),
    bestSubject: bestSubject ? { subject: bestSubject.subject, accuracy: bestSubject.accuracy } : null,
    coverageStats: coverageRes.rows.map((r: any) => ({
      subject: r.subject,
      seen: parseInt(r.seen),
      total: parseInt(r.total),
    })),
    percentileRank: percentileRes.rows[0]?.percentile != null
      ? parseInt(percentileRes.rows[0].percentile)
      : null,
  };
}

export async function getWeakTopicsAllSubjects(
  userId: number,
  subjects: string[]
): Promise<{ subject: string; topic: string; attempts: number; accuracy: number }[]> {
  if (!subjects.length) return [];
  const { rows } = await pool.query(
    `SELECT q.subject, q.topic,
            COUNT(*) as attempts,
            ROUND(100.0 * SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0), 1) as accuracy
     FROM attempts a
     JOIN questions q ON a.question_id = q.id
     WHERE a.user_id = $1 AND q.subject = ANY($2) AND q.topic IS NOT NULL
       AND a.attempted_at > NOW() - INTERVAL '7 days'
     GROUP BY q.subject, q.topic HAVING COUNT(*) >= 2 AND ROUND(100.0 * SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0), 1) < 100
     ORDER BY accuracy ASC LIMIT 3`,
    [userId, subjects]
  );
  return rows.map((r: any) => ({
    subject: r.subject,
    topic: r.topic,
    attempts: parseInt(r.attempts),
    accuracy: parseFloat(r.accuracy),
  }));
}

// ── Welcome-trial helpers ───────────────────────────────────────────────────
// A user counts as "on the welcome trial" when they have a trial_grants row, no
// live paid subscription, and an expiry no later than grant + that grant's own trial
// length (an admin gift or a paid renewal pushes it past that). Same rule as the admin
// USER_TIER_SQL. trial_days is per grant: 14 for students who joined before the trial
// was shortened, TRIAL_DAYS for everyone after.
export const ON_TRIAL_SQL = `
  EXISTS (
    SELECT 1 FROM trial_grants t
    WHERE t.telegram_id = users.telegram_id
      AND users.plan_expires_at <= t.granted_at + make_interval(days => t.trial_days, hours => 1)
  )
  AND NOT EXISTS (
    SELECT 1 FROM subscriptions s
    WHERE s.user_id = users.id AND s.status = 'active' AND s.expires_at > NOW()
  )`;

export interface TrialRecap {
  total: number;
  accuracy: number | null;
  daysActive: number;
  cbtCount: number;
  bestSubject: { subject: string; accuracy: number } | null;
  weakTopic: { subject: string; topic: string; accuracy: number } | null;
}

// What a user did since their trial started, for the "trial ending" message.
export async function getTrialRecap(userId: number, since: Date | string): Promise<TrialRecap> {
  const [totals, cbt, best, weak] = await Promise.all([
    pool.query(
      `SELECT COUNT(*) AS total,
              ROUND(100.0 * SUM(CASE WHEN is_correct THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0)) AS accuracy,
              COUNT(DISTINCT (attempted_at AT TIME ZONE 'Africa/Lagos')::date) AS days_active
       FROM attempts WHERE user_id = $1 AND attempted_at >= $2`,
      [userId, since]
    ),
    pool.query(
      `SELECT COUNT(*) AS n FROM sessions
       WHERE user_id = $1 AND mode = 'quiz' AND ended_at IS NOT NULL AND started_at >= $2`,
      [userId, since]
    ),
    pool.query(
      `SELECT q.subject,
              ROUND(100.0 * SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) / COUNT(*)) AS accuracy
       FROM attempts a JOIN questions q ON q.id = a.question_id
       WHERE a.user_id = $1 AND a.attempted_at >= $2
       GROUP BY q.subject HAVING COUNT(*) >= 10
       ORDER BY accuracy DESC, COUNT(*) DESC LIMIT 1`,
      [userId, since]
    ),
    pool.query(
      `SELECT q.subject, q.topic,
              ROUND(100.0 * SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) / COUNT(*)) AS accuracy
       FROM attempts a JOIN questions q ON q.id = a.question_id
       WHERE a.user_id = $1 AND a.attempted_at >= $2 AND q.topic IS NOT NULL
       GROUP BY q.subject, q.topic HAVING COUNT(*) >= 3
         AND SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) < COUNT(*)
       ORDER BY accuracy ASC, COUNT(*) DESC LIMIT 1`,
      [userId, since]
    ),
  ]);
  const t = totals.rows[0];
  return {
    total: parseInt(t.total, 10) || 0,
    accuracy: t.accuracy == null ? null : parseFloat(t.accuracy),
    daysActive: parseInt(t.days_active, 10) || 0,
    cbtCount: parseInt(cbt.rows[0].n, 10) || 0,
    bestSubject: best.rows[0]
      ? { subject: best.rows[0].subject, accuracy: parseFloat(best.rows[0].accuracy) }
      : null,
    weakTopic: weak.rows[0]
      ? { subject: weak.rows[0].subject, topic: weak.rows[0].topic, accuracy: parseFloat(weak.rows[0].accuracy) }
      : null,
  };
}

export async function markWeeklyReportSent(userIds: number[]): Promise<void> {
  if (!userIds.length) return;
  await pool.query(`UPDATE users SET last_report_sent_at = NOW() WHERE id = ANY($1)`, [userIds]);
}

// Everything ExamBuddie stores about one student, for the "Download my data" button
// (NDPA 2023 right of access and portability). Covers every table deleteUser() touches
// plus the ones keyed by telegram_id. Internal row ids and the subscriptions.email_token
// secret are left out; answers carry the question's subject/year/topic so the file makes
// sense on its own. Returns null when the user doesn't exist.
export async function exportUserData(telegramId: number | string): Promise<Record<string, unknown> | null> {
  const { rows: userRows } = await pool.query('SELECT * FROM users WHERE telegram_id = $1', [telegramId]);
  const user = userRows[0];
  if (!user) return null;
  const uid = user.id;
  const tid = user.telegram_id;
  const q = async (sql: string, params: unknown[]) => (await pool.query(sql, params)).rows;

  const profile = { ...user };
  delete profile.id;
  delete profile.referred_by;
  const [
    answers, theoryAnswers, sessions, bookmarks, reviewCards, achievements, ratings, flags,
    subscriptions, trial, weeklyRanks, leaderboard, challengeRooms, challengeEntries,
    bugReports, botMessages, announcements,
  ] = await Promise.all([
    q(`SELECT q.exam_type, q.subject, q.year, q.topic, a.question_id, a.selected_option, a.is_correct,
              a.time_taken_ms, a.attempted_at
         FROM attempts a LEFT JOIN questions q ON q.id = a.question_id
        WHERE a.user_id = $1 ORDER BY a.attempted_at`, [uid]),
    q(`SELECT q.subject, q.year, t.question_id, t.user_answer, t.attempted_at
         FROM theory_attempts t LEFT JOIN theory_questions q ON q.id = t.question_id
        WHERE t.user_id = $1 ORDER BY t.attempted_at`, [uid]),
    q(`SELECT mode, subject, topic, total_questions, correct_count, time_limit_secs, started_at, ended_at
         FROM sessions WHERE user_id = $1 ORDER BY started_at`, [uid]),
    q(`SELECT question_id, created_at FROM bookmarks WHERE user_id = $1 ORDER BY created_at`, [uid]),
    q(`SELECT question_id, interval_days, ease, reps, next_review_at, created_at
         FROM sr_cards WHERE user_id = $1 ORDER BY created_at`, [uid]),
    q(`SELECT badge_code, unlocked_at FROM achievements WHERE user_id = $1 ORDER BY unlocked_at`, [uid]),
    q(`SELECT question_id, rating, created_at FROM explanation_feedback WHERE user_id = $1 ORDER BY created_at`, [uid]),
    q(`SELECT question_id, reason, note, resolved, flagged_at FROM flagged_explanations
        WHERE user_id = $1 ORDER BY flagged_at`, [uid]),
    q(`SELECT plan, amount_ngn, status, is_recurring, started_at, expires_at, cancelled_at, created_at,
              COALESCE(paystack_tx_ref, flutterwave_tx_ref) AS payment_reference
         FROM subscriptions WHERE user_id = $1 ORDER BY created_at`, [uid]),
    q(`SELECT granted_at, trial_days FROM trial_grants WHERE telegram_id = $1`, [tid]),
    q(`SELECT week_start, rank, correct, total, sent_at FROM weekly_ranks WHERE user_id = $1 ORDER BY week_start`, [uid]),
    q(`SELECT week_start, rank, first_name, correct, total, accuracy FROM leaderboard_snapshots
        WHERE telegram_id = $1 ORDER BY week_start`, [tid]),
    q(`SELECT code, subject, exam_type, year, num_questions, status, created_at, ended_at
         FROM practice_rooms WHERE creator_telegram_id = $1 ORDER BY created_at`, [tid]),
    q(`SELECT r.code AS room_code, p.first_name, p.correct, p.total_answered, p.finished, p.joined_at, p.finished_at
         FROM room_participants p LEFT JOIN practice_rooms r ON r.id = p.room_id
        WHERE p.telegram_id = $1 ORDER BY p.joined_at`, [tid]),
    q(`SELECT name, message, resolved, created_at FROM bug_reports WHERE telegram_id = $1 ORDER BY created_at`, [tid]),
    q(`SELECT kind, message, ok, sent_at FROM bot_message_log WHERE telegram_id = $1 ORDER BY sent_at`, [tid]),
    q(`SELECT l.kind, l.message, l.sent_at, r.ok FROM admin_message_recipients r
         JOIN admin_message_log l ON l.id = r.message_id
        WHERE r.telegram_id = $1 ORDER BY l.sent_at`, [tid]),
  ]);

  return {
    exported_at: new Date().toISOString(),
    about: 'Everything ExamBuddie stores about you, under the Nigeria Data Protection Act 2023. Questions are referenced by id; subject, year and topic are included for context.',
    profile,
    answers,
    theory_answers: theoryAnswers,
    sessions,
    bookmarks,
    review_cards: reviewCards,
    achievements,
    explanation_ratings: ratings,
    question_reports: flags,
    subscriptions,
    welcome_trial: trial[0] || null,
    weekly_ranks: weeklyRanks,
    leaderboard_entries: leaderboard,
    challenge_rooms_created: challengeRooms,
    challenge_rooms_joined: challengeEntries,
    bug_reports: bugReports,
    messages_from_bot: botMessages,
    announcements_received: announcements,
  };
}

// Deletes everything in one transaction, so a failure can't leave an account half-deleted.
// Don't call this directly: use deleteAccount (services/accountDeletion.ts), which stops
// Paystack billing first.
export async function deleteUser(telegramId: number | string): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query('SELECT id FROM users WHERE telegram_id = $1', [telegramId]);
    if (!rows[0]) {
      await client.query('ROLLBACK');
      return;
    }
    const userId = rows[0].id;
    // Payments first, then the student: the same order activateSubscription locks them in,
    // so a payment and a deletion at the same moment take turns instead of deadlocking.
    await client.query('SELECT id FROM subscriptions WHERE user_id = $1 FOR UPDATE', [userId]);
    await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [userId]);
    // room_participants uses telegram_id directly (no FK), must delete manually
    await client.query('DELETE FROM room_participants WHERE telegram_id = $1', [telegramId]);
    await client.query('DELETE FROM admin_message_recipients WHERE telegram_id = $1', [telegramId]);
    await client.query('DELETE FROM bot_message_log WHERE telegram_id = $1', [telegramId]);
    // Bug reports and weekly leaderboard snapshots hold the student's name keyed by
    // telegram_id (no FK), so they used to survive "delete everything".
    await client.query('DELETE FROM bug_reports WHERE telegram_id = $1', [telegramId]);
    await client.query('DELETE FROM leaderboard_snapshots WHERE telegram_id = $1', [telegramId]);
    // Challenge rooms they created are shared with other players (room_participants
    // cascades from the room), so keep the room and blank out who made it.
    await client.query('UPDATE practice_rooms SET creator_telegram_id = 0 WHERE creator_telegram_id = $1', [telegramId]);
    await client.query('DELETE FROM flagged_explanations WHERE user_id = $1', [userId]);
    await client.query('DELETE FROM attempts WHERE user_id = $1', [userId]);
    await client.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
    // Anonymise payment records instead of deleting — 7-year retention required by FIRS.
    // The plain `tx_ref` column this originally targeted no longer exists — it split into
    // flutterwave_tx_ref/paystack_tx_ref when Paystack was added, and a row only ever has
    // one of the two set, so this broke every single user deletion, not just referral cases.
    await client.query(
      `UPDATE subscriptions SET
         user_id = NULL,
         flutterwave_tx_ref = CASE WHEN flutterwave_tx_ref IS NOT NULL THEN CONCAT('deleted_', flutterwave_tx_ref) END,
         paystack_tx_ref = CASE WHEN paystack_tx_ref IS NOT NULL THEN CONCAT('deleted_', paystack_tx_ref) END
       WHERE user_id = $1`,
      [userId]
    );
    // referred_by is a self-referencing FK with no ON DELETE clause — deleting anyone who's
    // successfully referred another user throws "violates foreign key constraint
    // users_referred_by_fkey" otherwise. The referred users themselves are real accounts and
    // shouldn't be touched, just detach them from a referrer that's about to stop existing.
    await client.query('UPDATE users SET referred_by = NULL WHERE referred_by = $1', [userId]);
    // bookmarks and sr_cards cascade from users ON DELETE CASCADE
    await client.query('DELETE FROM users WHERE id = $1', [userId]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// ── Challenge rooms ───────────────────────────────────────────────────────────

export interface PracticeRoom {
  id: number;
  code: string;
  creator_telegram_id: number;
  subject: string;
  exam_type: string;
  year: number | null;
  question_ids: number[];
  num_questions: number;
  time_limit_secs: number;
  status: 'waiting' | 'active' | 'ended';
  max_players: number;
  created_at: string;
  started_at: string | null;
  ended_at: string | null;
}

export interface RoomParticipant {
  id: number;
  room_id: number;
  telegram_id: number;
  first_name: string;
  current_q_idx: number;
  correct: number;
  total_answered: number;
  ready: boolean;
  finished: boolean;
  finished_at: string | null;
  joined_at: string;
}

// Postgres returns BIGINT as text, but Telegram ids in the bot are numbers, so comparing
// them with === was always false. Telegram ids are small enough to be exact as numbers.
function toRoom(row: any): PracticeRoom {
  return { ...row, creator_telegram_id: Number(row.creator_telegram_id) };
}

function toParticipant(row: any): RoomParticipant {
  return { ...row, telegram_id: Number(row.telegram_id) };
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[crypto.randomInt(chars.length)];
  return code;
}

export async function getQuestionById(id: number): Promise<Question | null> {
  const { rows } = await pool.query<Question>('SELECT * FROM questions WHERE id = $1', [id]);
  return rows[0] || null;
}

export async function createRoom(data: {
  creatorTelegramId: number;
  subject: string;
  examType: string;
  year: number | null;
  numQuestions: number;
  timeLimitSecs: number;
  expectedPlayers?: number;
}): Promise<PracticeRoom> {
  // Every current caller guarantees an integer/null year before it reaches here, so this
  // was never reachable with attacker-controlled input — but parameterize it anyway,
  // matching every other filter in this file, so it stays that way for any future caller.
  const yearClause = data.year ? `AND year = $4` : '';
  const params: any[] = [data.subject, data.examType, data.numQuestions];
  if (data.year) params.push(data.year);
  const qRes = await pool.query(
    `SELECT id FROM questions
     WHERE subject = $1 AND exam_type = $2
       AND is_active = TRUE
     ${yearClause}
     ORDER BY RANDOM() LIMIT $3`,
    params
  );
  const questionIds = qRes.rows.map((r: any) => r.id);
  if (questionIds.length < data.numQuestions) {
    throw new Error(`Only ${questionIds.length} questions available`);
  }

  let code = '';
  for (let i = 0; i < 10; i++) {
    const candidate = generateRoomCode();
    const { rows } = await pool.query('SELECT id FROM practice_rooms WHERE code = $1', [candidate]);
    if (rows.length === 0) { code = candidate; break; }
  }
  if (!code) throw new Error('Could not generate unique room code');

  const { rows } = await pool.query(
    `INSERT INTO practice_rooms (code, creator_telegram_id, subject, exam_type, year, question_ids, num_questions, time_limit_secs, max_players)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
    [code, data.creatorTelegramId, data.subject, data.examType, data.year, questionIds, data.numQuestions, data.timeLimitSecs, data.expectedPlayers ?? 2]
  );
  return toRoom(rows[0]);
}

export async function getRoom(code: string): Promise<PracticeRoom | null> {
  const { rows } = await pool.query('SELECT * FROM practice_rooms WHERE code = $1', [code]);
  return rows[0] ? toRoom(rows[0]) : null;
}

export async function getRoomById(id: number): Promise<PracticeRoom | null> {
  const { rows } = await pool.query('SELECT * FROM practice_rooms WHERE id = $1', [id]);
  return rows[0] ? toRoom(rows[0]) : null;
}

export async function getRoomParticipants(roomId: number): Promise<RoomParticipant[]> {
  const { rows } = await pool.query(
    'SELECT * FROM room_participants WHERE room_id = $1 ORDER BY joined_at',
    [roomId]
  );
  return rows.map(toParticipant);
}

export async function getRoomParticipant(roomId: number, telegramId: number): Promise<RoomParticipant | null> {
  const { rows } = await pool.query(
    'SELECT * FROM room_participants WHERE room_id = $1 AND telegram_id = $2',
    [roomId, telegramId]
  );
  return rows[0] ? toParticipant(rows[0]) : null;
}

// Locks a room that's still in the lobby, then runs fn. Joining, leaving and starting all
// need this lock, so they take turns: a room can't go over its limit, and nobody can join
// or leave once it has started. Returns null if it isn't in the lobby any more.
async function withWaitingRoom<T>(roomId: number, fn: (client: PoolClient, room: any) => Promise<T>): Promise<T | null> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `SELECT * FROM practice_rooms WHERE id = $1 AND status = 'waiting' FOR UPDATE`,
      [roomId]
    );
    const result = rows[0] ? await fn(client, rows[0]) : null;
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// 'already' means they were in the room before, so nobody needs to be told again.
export type JoinOutcome = 'joined' | 'already' | 'full' | 'closed';

export async function joinRoom(
  roomId: number,
  telegramId: number,
  firstName: string,
  ready = false
): Promise<JoinOutcome> {
  const outcome = await withWaitingRoom<JoinOutcome>(roomId, async (client, room) => {
    const { rowCount } = await client.query(
      `UPDATE room_participants SET first_name = $3, ready = ready OR $4
       WHERE room_id = $1 AND telegram_id = $2`,
      [roomId, telegramId, firstName, ready]
    );
    if (rowCount) return 'already';

    const { rows } = await client.query(
      'SELECT COUNT(*)::int AS n FROM room_participants WHERE room_id = $1',
      [roomId]
    );
    if (rows[0].n >= room.max_players) return 'full';

    await client.query(
      'INSERT INTO room_participants (room_id, telegram_id, first_name, ready) VALUES ($1, $2, $3, $4)',
      [roomId, telegramId, firstName, ready]
    );
    return 'joined';
  });
  return outcome ?? 'closed';
}

// If the creator leaves, the room is cancelled for everyone.
export type LeaveOutcome = 'left' | 'cancelled' | 'not_in' | 'closed';

export async function leaveRoom(roomId: number, telegramId: number): Promise<LeaveOutcome> {
  const outcome = await withWaitingRoom<LeaveOutcome>(roomId, async (client, room) => {
    const { rowCount } = await client.query(
      'DELETE FROM room_participants WHERE room_id = $1 AND telegram_id = $2',
      [roomId, telegramId]
    );
    if (!rowCount) return 'not_in';
    if (Number(room.creator_telegram_id) !== telegramId) return 'left';
    await client.query(`UPDATE practice_rooms SET status = 'ended', ended_at = NOW() WHERE id = $1`, [roomId]);
    return 'cancelled';
  });
  return outcome ?? 'closed';
}

// Returns true only if this changed them to ready. False if they already were, or they
// aren't in the room.
export async function setParticipantReady(roomId: number, telegramId: number): Promise<boolean> {
  const { rowCount } = await pool.query(
    'UPDATE room_participants SET ready = true WHERE room_id = $1 AND telegram_id = $2 AND ready = false',
    [roomId, telegramId]
  );
  return !!rowCount;
}

// Returns false if the room wasn't in 'waiting' status — i.e. it was already started by
// an overlapping cron tick or a concurrent "all ready" trigger. Callers should skip
// sending "Challenge starting!" messages a second time when this returns false.
export async function startRoom(roomId: number): Promise<boolean> {
  const { rowCount } = await pool.query(
    `UPDATE practice_rooms SET status = 'active', started_at = NOW() WHERE id = $1 AND status = 'waiting'`,
    [roomId]
  );
  return !!rowCount;
}

// Only counts if qIdx is the question they're on. Returns null otherwise, e.g. for an old
// button or a second tap. The check and update are one statement, so taps at the same
// moment can't both count.
export async function recordChallengeAnswer(
  roomId: number, telegramId: number, qIdx: number, isCorrect: boolean
): Promise<RoomParticipant | null> {
  const { rows } = await pool.query(
    `UPDATE room_participants
     SET current_q_idx = current_q_idx + 1,
         total_answered = total_answered + 1,
         correct = correct + $4
     WHERE room_id = $1 AND telegram_id = $2 AND current_q_idx = $3 AND finished = false
     RETURNING *`,
    [roomId, telegramId, qIdx, isCorrect ? 1 : 0]
  );
  return rows[0] ? toParticipant(rows[0]) : null;
}

export async function finishParticipant(roomId: number, telegramId: number): Promise<void> {
  await pool.query(
    `UPDATE room_participants SET finished = true, finished_at = NOW()
     WHERE room_id = $1 AND telegram_id = $2`,
    [roomId, telegramId]
  );
}

// Returns false if the room was already ended — i.e. an overlapping cron tick or a
// concurrent finish already processed it. Callers should skip broadcasting results
// a second time when this returns false.
export async function endRoom(roomId: number): Promise<boolean> {
  const { rowCount } = await pool.query(
    `UPDATE practice_rooms SET status = 'ended', ended_at = NOW() WHERE id = $1 AND status != 'ended'`,
    [roomId]
  );
  await pool.query(
    `UPDATE room_participants SET finished = true, finished_at = NOW()
     WHERE room_id = $1 AND finished = false`,
    [roomId]
  );
  return !!rowCount;
}

export async function getExpiredActiveRooms(): Promise<PracticeRoom[]> {
  const { rows } = await pool.query(
    `SELECT * FROM practice_rooms
     WHERE status = 'active'
     AND started_at + (time_limit_secs || ' seconds')::INTERVAL < NOW()`
  );
  return rows.map(toRoom);
}

export async function getExpiredLobbyRooms(): Promise<PracticeRoom[]> {
  const { rows } = await pool.query(
    `SELECT * FROM practice_rooms
     WHERE status = 'waiting'
     AND created_at + INTERVAL '60 seconds' < NOW()`
  );
  return rows.map(toRoom);
}

// ── Referral system ───────────────────────────────────────────────────────────

export async function getUserByReferralCode(code: string): Promise<User | null> {
  const { rows } = await pool.query<User>(
    'SELECT * FROM users WHERE referral_code = $1',
    [code.toUpperCase()]
  );
  return rows[0] || null;
}

// Only a brand-new account can be attributed to an inviter: joined in the last 10 minutes
// and no answers yet. Without this, any existing student who had never been referred
// could tap someone's link and earn them a Premium day (or two friends could swap taps).
// Since the inviter must be older than the invitee, this also rules out A↔B cycles.
export async function setReferredBy(userId: number, referrerId: number): Promise<void> {
  await pool.query(
    `UPDATE users SET referred_by = $2
      WHERE id = $1 AND id <> $2 AND referred_by IS NULL
        AND joined_at > NOW() - INTERVAL '10 minutes'
        AND EXISTS (SELECT 1 FROM users r WHERE r.id = $2 AND r.joined_at < users.joined_at)
        AND NOT EXISTS (SELECT 1 FROM attempts a WHERE a.user_id = $1)`,
    [userId, referrerId]
  );
}

// Invitees who joined in the last 7 days and have practised: the inviter's referral
// pace, used to alert the admin to likely fake-account farming.
export async function getRecentConfirmedReferralCount(referrerId: number): Promise<number> {
  const { rows } = await pool.query(
    `SELECT COUNT(*)::int AS c FROM users u
      WHERE u.referred_by = $1 AND u.joined_at > NOW() - INTERVAL '7 days'
        AND EXISTS (SELECT 1 FROM attempts a WHERE a.user_id = u.id)`,
    [referrerId]
  );
  return rows[0].c;
}

// joined_at window instead of a separate "is new" flag: /start runs right after the row
// is created, and the source IS NULL guard means the first tag always wins.
export async function tagJoinSourceIfNew(telegramId: number, source: string): Promise<void> {
  await pool.query(
    `UPDATE users SET source = $2
     WHERE telegram_id = $1 AND source IS NULL AND joined_at > NOW() - INTERVAL '10 minutes'`,
    [telegramId, source]
  );
}

export async function getConfirmedReferralCount(referrerId: number): Promise<number> {
  const { rows } = await pool.query(
    `SELECT COUNT(*) as c FROM users u
     WHERE u.referred_by = $1
       AND EXISTS (SELECT 1 FROM attempts a WHERE a.user_id = u.id)`,
    [referrerId]
  );
  return parseInt(rows[0].c);
}

// Pays the inviter of `userId` 1 Premium day per invitee who has answered at least one
// question, with no cap. referral_days_granted is the ledger, so this grants whatever
// is still owed (practising invitees - days already paid) and is safe to call on every
// answer: a call that finds nothing owed is a no-op, and a trigger missed in one mode is
// made good the next time any of that inviter's friends practise. The FOR UPDATE lock
// serialises two invitees practising at once, so no invitee is ever paid for twice.
export async function creditReferrer(
  userId: number
): Promise<{ referrer: User; daysAdded: number; confirmed: number } | null> {
  const { rows: me } = await pool.query<{ referred_by: number | null }>(
    'SELECT referred_by FROM users WHERE id = $1',
    [userId]
  );
  const referrerId = me[0]?.referred_by;
  if (!referrerId) return null;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: locked } = await client.query<{ referral_days_granted: number }>(
      'SELECT referral_days_granted FROM users WHERE id = $1 FOR UPDATE',
      [referrerId]
    );
    if (!locked.length) {
      await client.query('ROLLBACK');
      return null;
    }
    // Counted after taking the lock, so it sees every attempt committed before us
    const { rows: cnt } = await client.query<{ c: number }>(
      `SELECT COUNT(*)::int AS c FROM users u
        WHERE u.referred_by = $1
          AND EXISTS (SELECT 1 FROM attempts a WHERE a.user_id = u.id)`,
      [referrerId]
    );
    const confirmed = cnt[0].c;
    const daysAdded = confirmed - locked[0].referral_days_granted;
    if (daysAdded <= 0) {
      await client.query('ROLLBACK');
      return null;
    }
    // Stacks on unexpired Premium, otherwise starts now. Premium with no end date
    // (open-ended) stays open-ended rather than gaining an expiry.
    const { rows: updated } = await client.query<User>(
      `UPDATE users SET
         plan_expires_at = CASE
           WHEN plan = 'premium' AND plan_expires_at IS NULL THEN NULL
           ELSE GREATEST(NOW(), CASE WHEN plan = 'premium' THEN plan_expires_at END)
                + make_interval(days => $2)
         END,
         plan = 'premium',
         referral_days_granted = $3,
         updated_at = NOW()
       WHERE id = $1
       RETURNING *`,
      [referrerId, daysAdded, confirmed]
    );
    await client.query('COMMIT');
    return { referrer: updated[0], daysAdded, confirmed };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

// ── Did You Know ──────────────────────────────────────────────────────────────

export interface DidYouKnowFact {
  id: number;
  external_id: string;
  subject: string;
  subject_code: string;
  topic: string | null;
  fact_text: string;
  difficulty: string | null;
}

// Least-recently-used fact per (subject_code, difficulty) pair, not just per subject —
// lets each user get a fact matched to their own level in that subject (see
// getUserSubjectAccuracy) while still sharing one fact per subject+tier across all users
// that day, same as before, rather than a distinct pick per user.
export async function getDailyFactsForSubjects(
  subjectCodes: string[]
): Promise<Record<string, Record<string, DidYouKnowFact>>> {
  if (!subjectCodes.length) return {};

  const { rows } = await pool.query(
    `SELECT DISTINCT ON (subject_code, difficulty)
       id, external_id, subject, subject_code, topic, fact_text, difficulty
     FROM did_you_know
     WHERE subject_code = ANY($1)
     ORDER BY subject_code, difficulty, last_used_at NULLS FIRST, sent_count ASC, RANDOM()`,
    [subjectCodes]
  );

  const map: Record<string, Record<string, DidYouKnowFact>> = {};
  for (const row of rows) {
    const tier = row.difficulty || 'medium';
    if (!map[row.subject_code]) map[row.subject_code] = {};
    map[row.subject_code][tier] = row;
  }
  return map;
}

// A user's accuracy in one subject, across all attempts — used to pick a Did You Know
// fact difficulty that matches where they actually are, instead of a level-blind pick.
// Null means they haven't attempted anything in this subject yet.
export async function getUserSubjectAccuracy(userId: number, subject: string): Promise<number | null> {
  const { rows } = await pool.query(
    `SELECT ROUND(100.0 * SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) / COUNT(*), 1) as accuracy
     FROM attempts a
     JOIN questions q ON a.question_id = q.id
     WHERE a.user_id = $1 AND q.subject = $2`,
    [userId, subject]
  );
  const accuracy = rows[0]?.accuracy;
  return accuracy === null || accuracy === undefined ? null : Number(accuracy);
}

export async function getRandomFact(): Promise<DidYouKnowFact | null> {
  const { rows } = await pool.query(
    `SELECT id, external_id, subject, subject_code, topic, fact_text, difficulty
     FROM did_you_know
     ORDER BY last_used_at NULLS FIRST, sent_count ASC, RANDOM()
     LIMIT 1`
  );
  return rows[0] || null;
}

export async function markFactsSent(factIds: number[]): Promise<void> {
  if (!factIds.length) return;
  await pool.query(
    `UPDATE did_you_know
     SET sent_count = sent_count + 1, last_used_at = NOW()
     WHERE id = ANY($1)`,
    [factIds]
  );
}

// ── Referral leaderboard ──────────────────────────────────────────────────────

export async function getTopReferrers(limit = 10): Promise<{ first_name: string; referrals: number }[]> {
  const { rows } = await pool.query(
    `SELECT u.first_name, COUNT(r.id) as referrals
     FROM users u
     JOIN users r ON r.referred_by = u.id
     WHERE EXISTS (SELECT 1 FROM attempts a WHERE a.user_id = r.id)
     GROUP BY u.id, u.first_name
     ORDER BY referrals DESC
     LIMIT $1`,
    [limit]
  );
  return rows.map((r: any) => ({ first_name: r.first_name, referrals: parseInt(r.referrals) }));
}

// ── Revision: questions where last attempt was wrong ─────────────────────────

export async function getRevisionQuestions(
  userId: number,
  subjects: string[],
  examType: string | null,
  limit = 15
): Promise<Question[]> {
  const params: any[] = [userId, limit];
  const subjectFilter = subjects.length > 0
    ? `AND q.subject = ANY($${params.length + 1}::text[])`
    : '';
  if (subjects.length > 0) params.push(subjects);

  const examFilter = examType && !isAllExams(examType)
    ? `AND q.exam_type = $${params.length + 1}`
    : '';
  if (examType && !isAllExams(examType)) params.push(examType);

  const { rows } = await pool.query<Question>(
    `SELECT q.* FROM (
       SELECT DISTINCT ON (a.question_id) a.question_id, a.is_correct, a.attempted_at
       FROM attempts a
       WHERE a.user_id = $1
       ORDER BY a.question_id, a.attempted_at DESC
     ) latest
     JOIN questions q ON q.id = latest.question_id
     WHERE latest.is_correct = FALSE
       AND q.is_active = TRUE
       AND (q.has_diagram = FALSE OR q.image_url IS NOT NULL)
       ${subjectFilter}
       ${examFilter}
     ORDER BY latest.attempted_at DESC
     LIMIT $2`,
    params
  );
  return rows;
}

// Which of these questions the student has tried, in the bot or the mini app. Only tried
// questions may show their answer.
export async function getAnsweredQuestionIds(userId: number, questionIds: number[]): Promise<Set<number>> {
  if (!questionIds.length) return new Set();
  const { rows } = await pool.query(
    'SELECT DISTINCT question_id FROM attempts WHERE user_id = $1 AND question_id = ANY($2::int[])',
    [userId, questionIds]
  );
  return new Set(rows.map((r) => r.question_id as number));
}

// ── Bookmarks ────────────────────────────────────────────────────────────────

export async function addBookmark(userId: number, questionId: number): Promise<void> {
  await pool.query(
    `INSERT INTO bookmarks (user_id, question_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
    [userId, questionId]
  );
}

export async function removeBookmark(userId: number, questionId: number): Promise<void> {
  await pool.query(`DELETE FROM bookmarks WHERE user_id = $1 AND question_id = $2`, [userId, questionId]);
}

export async function isBookmarked(userId: number, questionId: number): Promise<boolean> {
  const { rows } = await pool.query(
    `SELECT 1 FROM bookmarks WHERE user_id = $1 AND question_id = $2`,
    [userId, questionId]
  );
  return rows.length > 0;
}

export async function getBookmarkCount(userId: number): Promise<number> {
  const { rows } = await pool.query(
    `SELECT COUNT(*) as cnt FROM bookmarks WHERE user_id = $1`,
    [userId]
  );
  return parseInt(rows[0]?.cnt || '0', 10);
}

export async function getUserBookmarks(userId: number, limit = 50): Promise<Question[]> {
  const { rows } = await pool.query<Question>(
    `SELECT q.* FROM bookmarks b
     JOIN questions q ON q.id = b.question_id
     WHERE b.user_id = $1
       AND q.is_active = TRUE
       AND (q.has_diagram = FALSE OR q.image_url IS NOT NULL)
     ORDER BY b.created_at DESC
     LIMIT $2`,
    [userId, limit]
  );
  return rows;
}

export async function clearBookmarks(userId: number): Promise<void> {
  await pool.query(`DELETE FROM bookmarks WHERE user_id = $1`, [userId]);
}

// ── Progress stats for /progress command ─────────────────────────────────────

export async function getProgressStats(userId: number): Promise<{
  totalAttempts: number;
  accuracy: number;
  subjectCoverage: { subject: string; seen: number; total: number }[];
}> {
  const [attRes, covRes] = await Promise.all([
    pool.query(
      `SELECT COUNT(*) as total,
              ROUND(100.0 * SUM(CASE WHEN is_correct THEN 1 ELSE 0 END) / NULLIF(COUNT(*), 0), 1) as accuracy
       FROM attempts WHERE user_id = $1`,
      [userId]
    ),
    pool.query(
      `SELECT q.subject, COUNT(DISTINCT a.question_id) as seen, totals.total
       FROM attempts a
       JOIN questions q ON a.question_id = q.id
       JOIN (
         SELECT subject, COUNT(*) as total FROM questions
         WHERE is_active = TRUE
         GROUP BY subject
       ) totals ON q.subject = totals.subject
       WHERE a.user_id = $1
       GROUP BY q.subject, totals.total`,
      [userId]
    ),
  ]);
  return {
    totalAttempts: parseInt(attRes.rows[0]?.total || '0'),
    accuracy: parseFloat(attRes.rows[0]?.accuracy || '0'),
    subjectCoverage: covRes.rows.map((r: any) => ({
      subject: r.subject,
      seen: parseInt(r.seen),
      total: parseInt(r.total),
    })),
  };
}

// ── Spaced Repetition ─────────────────────────────────────────────────────────

export async function addSRCard(userId: number, questionId: number): Promise<void> {
  await pool.query(
    `INSERT INTO sr_cards (user_id, question_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
    [userId, questionId]
  );
}

export async function getSRCards(userId: number, limit = 20): Promise<Question[]> {
  const { rows } = await pool.query<Question>(
    `SELECT q.* FROM sr_cards sr
     JOIN questions q ON q.id = sr.question_id
     WHERE sr.user_id = $1
       AND sr.next_review_at <= NOW()
       AND q.is_active = TRUE
     ORDER BY sr.next_review_at ASC
     LIMIT $2`,
    [userId, limit]
  );
  return rows;
}

export async function updateSRCard(userId: number, questionId: number, wasCorrect: boolean): Promise<void> {
  const { rows } = await pool.query(
    `SELECT interval_days, ease, reps FROM sr_cards WHERE user_id = $1 AND question_id = $2`,
    [userId, questionId]
  );
  if (!rows.length) return;
  const { interval_days, ease, reps } = rows[0];

  let newInterval: number;
  let newEase: number;
  let newReps: number;

  if (wasCorrect) {
    newReps = reps + 1;
    newInterval = Math.min(Math.round(interval_days * ease), 30);
    newEase = ease; // keep ease constant (simple SM-2 variant)
  } else {
    newReps = 0;
    newInterval = 1;
    newEase = Math.max(1.3, ease - 0.2);
  }

  await pool.query(
    `UPDATE sr_cards
     SET interval_days = $1, ease = $2, reps = $3,
         next_review_at = NOW() + $1::integer * INTERVAL '1 day'
     WHERE user_id = $4 AND question_id = $5`,
    [newInterval, newEase, newReps, userId, questionId]
  );
}

export async function getSRDueCount(userId: number): Promise<number> {
  const { rows } = await pool.query(
    `SELECT COUNT(*) as cnt FROM sr_cards WHERE user_id = $1 AND next_review_at <= NOW()`,
    [userId]
  );
  return parseInt(rows[0]?.cnt || '0', 10);
}

export async function getSRTotalCount(userId: number): Promise<number> {
  const { rows } = await pool.query(
    `SELECT COUNT(*) as cnt FROM sr_cards WHERE user_id = $1`,
    [userId]
  );
  return parseInt(rows[0]?.cnt || '0', 10);
}

// ── Achievements ──────────────────────────────────────────────────────────────

export async function grantBadge(userId: number, code: string): Promise<boolean> {
  const { rowCount } = await pool.query(
    `INSERT INTO achievements (user_id, badge_code) VALUES ($1, $2) ON CONFLICT DO NOTHING`,
    [userId, code]
  );
  return (rowCount ?? 0) > 0;
}

export async function getUserBadgeCodes(userId: number): Promise<string[]> {
  const { rows } = await pool.query(
    `SELECT badge_code FROM achievements WHERE user_id = $1 ORDER BY unlocked_at ASC`,
    [userId]
  );
  return rows.map((r: any) => r.badge_code);
}

// ── Topic mastery breakdown ───────────────────────────────────────────────────

export async function getTopicMastery(
  userId: number,
  subject: string,
  examType?: string
): Promise<{ topic: string; attempts: number; correct: number; accuracy: number }[]> {
  const filtered = examType && examType !== 'all';
  const params: any[] = filtered ? [userId, subject, examType] : [userId, subject];
  const { rows } = await pool.query(
    `SELECT q.topic,
            COUNT(*) AS attempts,
            SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) AS correct,
            ROUND(100.0 * SUM(CASE WHEN a.is_correct THEN 1 ELSE 0 END) / COUNT(*), 1) AS accuracy
     FROM attempts a
     JOIN questions q ON a.question_id = q.id
     WHERE a.user_id = $1 AND q.subject = $2 AND q.topic IS NOT NULL
     ${filtered ? 'AND q.exam_type = $3' : ''}
     GROUP BY q.topic HAVING COUNT(*) >= 1
     ORDER BY accuracy ASC, attempts DESC`,
    params
  );
  return rows.map((r: any) => ({
    topic: r.topic,
    attempts: parseInt(r.attempts),
    correct: parseInt(r.correct),
    accuracy: parseFloat(r.accuracy),
  }));
}

// ── Explanation quality feedback ──────────────────────────────────────────────

export async function saveExplanationFeedback(
  userId: number,
  questionId: number,
  rating: 1 | -1
): Promise<void> {
  await pool.query(
    `INSERT INTO explanation_feedback (user_id, question_id, rating)
     VALUES ($1, $2, $3)
     ON CONFLICT (user_id, question_id) DO UPDATE SET rating = EXCLUDED.rating`,
    [userId, questionId, rating]
  );
}

// ── Theory questions ──────────────────────────────────────────────────────────


// ── User lookup by Telegram username (for duel) ───────────────────────────────

export async function getUserByUsername(username: string): Promise<User | null> {
  const { rows } = await pool.query<User>(
    `SELECT * FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1`,
    [username.replace(/^@/, '')]
  );
  return rows[0] || null;
}

// ── System alerts (surfaced in admin UI — crons/jobs report failures here) ───

export interface SystemAlert {
  id: number;
  severity: 'info' | 'warning' | 'critical';
  source: string;
  message: string;
  resolved: boolean;
  created_at: string;
}

export async function createAlert(
  source: string,
  message: string,
  severity: 'info' | 'warning' | 'critical' = 'warning'
): Promise<void> {
  await pool.query(
    `INSERT INTO system_alerts (source, message, severity) VALUES ($1, $2, $3)`,
    [source, message, severity]
  );
}

// Same as createAlert, but skipped while an identical alert is still open. For failures
// that repeat, such as a webhook Paystack keeps resending.
export async function createAlertOnce(
  source: string,
  message: string,
  severity: 'info' | 'warning' | 'critical' = 'warning'
): Promise<void> {
  await pool.query(
    `INSERT INTO system_alerts (source, message, severity)
     SELECT $1::text, $2::text, $3::text
     WHERE NOT EXISTS (
       SELECT 1 FROM system_alerts WHERE source = $1::text AND message = $2::text AND resolved = false
     )`,
    [source, message, severity]
  );
}

export async function getUnresolvedAlerts(): Promise<SystemAlert[]> {
  const { rows } = await pool.query<SystemAlert>(
    `SELECT id, severity, source, message, resolved, created_at
     FROM system_alerts WHERE resolved = false
     ORDER BY created_at DESC LIMIT 100`
  );
  return rows;
}

export async function resolveAlert(id: number): Promise<void> {
  await pool.query(`UPDATE system_alerts SET resolved = true WHERE id = $1`, [id]);
}

// ── Bug reports (from the bot's "Report a Bug" flow) ─────────────────────────

export const MAX_BUG_REPORT_PHOTOS = 10;

export interface BugReport {
  id: number;
  telegram_id: string;
  name: string | null;
  message: string;
  photo_count: number;
  resolved: boolean;
  created_at: string;
}

// For an album, every photo calls this with the same mediaGroupId; the unique index
// folds them into one row, so concurrent updates can't split an album across reports.
export async function createBugReport(
  telegramId: number,
  name: string,
  message: string,
  photoFileIds: string[] = [],
  mediaGroupId: string | null = null
): Promise<number> {
  const { rows } = await pool.query<{ id: number }>(
    `INSERT INTO bug_reports (telegram_id, name, message, photo_file_ids, media_group_id)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (media_group_id) WHERE media_group_id IS NOT NULL DO UPDATE SET
       photo_file_ids = (bug_reports.photo_file_ids || EXCLUDED.photo_file_ids)[1:${MAX_BUG_REPORT_PHOTOS}],
       message = CASE WHEN bug_reports.message = '' THEN EXCLUDED.message ELSE bug_reports.message END
     RETURNING id`,
    [telegramId, name || null, message, photoFileIds, mediaGroupId]
  );
  return rows[0].id;
}

// Returns false when the report is full (or isn't this user's).
export async function addBugReportPhoto(id: number, telegramId: number, fileId: string): Promise<boolean> {
  const { rowCount } = await pool.query(
    `UPDATE bug_reports SET photo_file_ids = array_append(photo_file_ids, $3)
     WHERE id = $1 AND telegram_id = $2 AND cardinality(photo_file_ids) < $4`,
    [id, telegramId, fileId, MAX_BUG_REPORT_PHOTOS]
  );
  return (rowCount ?? 0) > 0;
}

export async function getBugReports(resolved: boolean): Promise<BugReport[]> {
  const { rows } = await pool.query<BugReport>(
    `SELECT id, telegram_id, name, message, cardinality(photo_file_ids) AS photo_count, resolved, created_at
     FROM bug_reports WHERE resolved = $1
     ORDER BY created_at DESC LIMIT 200`,
    [resolved]
  );
  return rows;
}

export async function getBugReportPhotoFileId(id: number, index: number): Promise<string | null> {
  const { rows } = await pool.query<{ file_id: string | null }>(
    `SELECT photo_file_ids[$2 + 1] AS file_id FROM bug_reports WHERE id = $1`,
    [id, index]
  );
  return rows[0]?.file_id ?? null;
}

export async function setBugReportResolved(id: number, resolved: boolean): Promise<void> {
  await pool.query(`UPDATE bug_reports SET resolved = $2 WHERE id = $1`, [id, resolved]);
}

// Claims the one-time "fixed" DM for a resolved report. Returns null if already sent
// (or not resolved), so a reopen + re-resolve never messages the user twice.
export async function claimBugReportFixedNotice(id: number): Promise<{ telegram_id: number; message: string } | null> {
  const { rows } = await pool.query<{ telegram_id: number; message: string }>(
    `UPDATE bug_reports SET notified_at = NOW()
     WHERE id = $1 AND resolved AND notified_at IS NULL
     RETURNING telegram_id, message`,
    [id]
  );
  return rows[0] ?? null;
}

// Same idea for question flags; joins users because flags store the internal user id.
export async function claimFlagFixedNotice(
  id: number
): Promise<{ telegram_id: number; subject: string; question_text: string } | null> {
  const { rows } = await pool.query<{ telegram_id: number; subject: string; question_text: string }>(
    `WITH claimed AS (
       UPDATE flagged_explanations SET notified_at = NOW()
       WHERE id = $1 AND resolved AND notified_at IS NULL
       RETURNING question_id, user_id
     )
     SELECT u.telegram_id, q.subject, q.question_text
     FROM claimed c
     JOIN users u ON u.id = c.user_id
     JOIN questions q ON q.id = c.question_id`,
    [id]
  );
  return rows[0] ?? null;
}

// ── Audit logs (admin actions) — table is append-only, see migrate.ts trigger ──

export async function logAudit(
  adminUsername: string,
  action: string,
  opts: { targetType?: string; targetId?: string | number; details?: object; ip?: string } = {}
): Promise<void> {
  await pool.query(
    `INSERT INTO audit_logs (admin_username, action, target_type, target_id, details, ip_address)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      adminUsername,
      action,
      opts.targetType ?? null,
      opts.targetId != null ? String(opts.targetId) : null,
      opts.details ? JSON.stringify(opts.details) : null,
      opts.ip ?? null,
    ]
  );
}

// ── Admin message history (broadcasts + DMs) ────────────────────────────────

export interface AdminMessageResult {
  telegram_id: number | string;
  ok: boolean;
  error?: string;
}

export async function logAdminMessage(
  kind: 'broadcast' | 'dm',
  message: string,
  sentBy: string,
  results: AdminMessageResult[],
  target: string | null = null
): Promise<number> {
  const sent = results.filter((r) => r.ok).length;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `INSERT INTO admin_message_log (kind, message, target, sent_by, sent, failed, total)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [kind, message, target, sentBy, sent, results.length - sent, results.length]
    );
    const id = rows[0].id;
    if (results.length) {
      // unnest keeps a broadcast to every user down to one INSERT
      await client.query(
        `INSERT INTO admin_message_recipients (message_id, telegram_id, ok, error)
         SELECT $1, * FROM unnest($2::bigint[], $3::boolean[], $4::text[])
         ON CONFLICT DO NOTHING`,
        [id, results.map((r) => r.telegram_id), results.map((r) => r.ok), results.map((r) => r.error ?? null)]
      );
    }
    await client.query('COMMIT');
    return id;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function getAdminMessages(opts: {
  kind?: 'broadcast' | 'dm';
  search?: string;
  limit: number;
  offset: number;
}): Promise<{ rows: any[]; total: number }> {
  const conditions: string[] = [];
  const params: any[] = [];
  if (opts.kind) {
    params.push(opts.kind);
    conditions.push(`m.kind = $${params.length}`);
  }
  if (opts.search) {
    params.push(`%${opts.search}%`);
    const p = `$${params.length}`;
    // Matches the message text, or (for DMs) a recipient's name/username/id
    conditions.push(`(m.message ILIKE ${p} OR (m.kind = 'dm' AND EXISTS (
      SELECT 1 FROM admin_message_recipients r LEFT JOIN users u ON u.telegram_id = r.telegram_id
      WHERE r.message_id = m.id
        AND (u.first_name ILIKE ${p} OR u.username ILIKE ${p} OR CAST(r.telegram_id AS TEXT) ILIKE ${p})
    )))`);
  }
  const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
  const { rows: countRows } = await pool.query(`SELECT COUNT(*)::int AS n FROM admin_message_log m ${where}`, params);
  params.push(opts.limit, opts.offset);
  const { rows } = await pool.query(
    `SELECT m.id, m.kind, m.message, m.target, m.sent_by, m.sent, m.failed, m.total, m.sent_at,
            CASE WHEN m.kind = 'dm' THEN (
              SELECT COALESCE(json_agg(json_build_object(
                'telegram_id', r.telegram_id, 'first_name', u.first_name, 'username', u.username,
                'ok', r.ok, 'error', r.error
              )), '[]'::json)
              FROM admin_message_recipients r LEFT JOIN users u ON u.telegram_id = r.telegram_id
              WHERE r.message_id = m.id
            ) END AS recipients
     FROM admin_message_log m ${where}
     ORDER BY m.sent_at DESC, m.id DESC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );
  return { rows, total: countRows[0].n };
}

// Admin broadcasts/DMs plus automatic bot messages (cron nudges, QOTD, etc.) for one user.
// Automatic ones come back as kind 'auto' with the cron job name in `target`.
export async function getUserAdminMessages(telegramId: number | string, limit = 100): Promise<any[]> {
  const { rows } = await pool.query(
    `SELECT * FROM (
       SELECT m.id, m.kind, m.message, m.target, m.sent_by, m.sent_at, r.ok, r.error
       FROM admin_message_recipients r
       JOIN admin_message_log m ON m.id = r.message_id
       WHERE r.telegram_id = $1
       UNION ALL
       SELECT b.id::int, 'auto', b.message, b.kind, NULL, b.sent_at, b.ok, b.error
       FROM bot_message_log b
       WHERE b.telegram_id = $1
     ) x
     ORDER BY sent_at DESC, id DESC
     LIMIT $2`,
    [telegramId, limit]
  );
  return rows;
}

export async function logBotMessage(
  telegramId: number | string, kind: string, message: string, ok: boolean, error: string | null
): Promise<void> {
  await pool.query(
    'INSERT INTO bot_message_log (telegram_id, kind, message, ok, error) VALUES ($1, $2, $3, $4, $5)',
    [telegramId, kind, message, ok, error]
  );
}

export async function getAuditLogs(limit = 100, offset = 0): Promise<any[]> {
  const { rows } = await pool.query(
    `SELECT id, admin_username, action, target_type, target_id, details, ip_address, created_at
     FROM audit_logs ORDER BY created_at DESC LIMIT $1 OFFSET $2`,
    [limit, offset]
  );
  return rows;
}

// ── Landing-page analytics (in-house — no third-party pixel/SDK) ────────────

export interface PageViewInput {
  path: string;
  referrer: string | null;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
  visitorId: string;
}

export async function logPageView(v: PageViewInput): Promise<void> {
  await pool.query(
    `INSERT INTO page_views (path, referrer, utm_source, utm_medium, utm_campaign, visitor_id)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [v.path, v.referrer, v.utmSource, v.utmMedium, v.utmCampaign, v.visitorId]
  );
}

export interface PageViewAnalytics {
  totalViews: number;
  uniqueVisitors: number;
  topPages: { path: string; views: number }[];
  topSources: { source: string; views: number }[];
  daily: { date: string; views: number; uniques: number }[];
}

// Buckets a raw referrer/utm_source pair into a human-readable channel name. Done in JS
// rather than a giant SQL CASE — the traffic volume here doesn't need the DB to do this.
function bucketSource(referrer: string | null, utmSource: string | null): string {
  const s = (utmSource || '').toLowerCase();
  const r = (referrer || '').toLowerCase();
  if (s.includes('tiktok') || r.includes('tiktok')) return 'TikTok';
  if (s.includes('instagram') || r.includes('instagram') || s === 'ig') return 'Instagram';
  if (s.includes('telegram') || r.includes('t.me') || r.includes('telegram')) return 'Telegram';
  if (r.includes('google.') || s.includes('google')) return 'Google';
  if (r.includes('bing.') || r.includes('duckduckgo')) return 'Other Search';
  if (r.includes('facebook.') || s.includes('facebook') || s === 'fb') return 'Facebook';
  if (r.includes('x.com') || r.includes('twitter.com') || s.includes('twitter')) return 'X / Twitter';
  if (!referrer && !utmSource) return 'Direct';
  return 'Other';
}

export async function getPageViewAnalytics(days = 30): Promise<PageViewAnalytics> {
  const [totals, pages, sources, daily] = await Promise.all([
    pool.query<{ total: string; uniques: string }>(
      `SELECT COUNT(*) as total, COUNT(DISTINCT visitor_id) as uniques
       FROM page_views WHERE created_at > NOW() - INTERVAL '1 day' * $1`,
      [days]
    ),
    pool.query<{ path: string; views: string }>(
      `SELECT path, COUNT(*) as views FROM page_views
       WHERE created_at > NOW() - INTERVAL '1 day' * $1
       GROUP BY path ORDER BY views DESC LIMIT 10`,
      [days]
    ),
    pool.query<{ referrer: string | null; utm_source: string | null; views: string }>(
      `SELECT referrer, utm_source, COUNT(*) as views FROM page_views
       WHERE created_at > NOW() - INTERVAL '1 day' * $1
       GROUP BY referrer, utm_source`,
      [days]
    ),
    pool.query<{ day: string; views: string; uniques: string }>(
      `SELECT to_char(date_trunc('day', created_at), 'YYYY-MM-DD') as day,
              COUNT(*) as views, COUNT(DISTINCT visitor_id) as uniques
       FROM page_views
       WHERE created_at > NOW() - INTERVAL '1 day' * $1
       GROUP BY day ORDER BY day ASC`,
      [days]
    ),
  ]);

  const sourceTotals: Record<string, number> = {};
  for (const row of sources.rows) {
    const bucket = bucketSource(row.referrer, row.utm_source);
    sourceTotals[bucket] = (sourceTotals[bucket] || 0) + parseInt(row.views, 10);
  }
  const topSources = Object.entries(sourceTotals)
    .map(([source, views]) => ({ source, views }))
    .sort((a, b) => b.views - a.views)
    .slice(0, 10);

  return {
    totalViews: parseInt(totals.rows[0]?.total || '0', 10),
    uniqueVisitors: parseInt(totals.rows[0]?.uniques || '0', 10),
    topPages: pages.rows.map(r => ({ path: r.path, views: parseInt(r.views, 10) })),
    topSources,
    daily: daily.rows.map(r => ({ date: r.day, views: parseInt(r.views, 10), uniques: parseInt(r.uniques, 10) })),
  };
}

// ── Theory questions (WAEC Paper 2/3, typed answer then model answer) ─────────
export interface TheoryQuestion {
  id: number;
  exam_type: string;
  subject: string;
  year: number;
  paper_type: string;
  question_number: number | null;
  question_text: string;
  worked_solution: string | null;
  image_urls: string[];
}

export async function getTheorySubjectCounts(subjects?: string[]): Promise<Record<string, number>> {
  const { rows } = await pool.query(
    `SELECT subject, COUNT(*) AS count FROM theory_questions
     WHERE is_active = TRUE AND ($1::text[] IS NULL OR subject = ANY($1))
     GROUP BY subject`,
    [subjects && subjects.length ? subjects : null]
  );
  const map: Record<string, number> = {};
  for (const row of rows) map[row.subject] = parseInt(row.count, 10);
  return map;
}

// Random active theory question the user has not attempted yet; falls back to any
// active question once they have been through the whole subject.
export async function getRandomTheoryQuestion(subject: string, userId: number, skipIds: number[] = [], year: number | null = null): Promise<TheoryQuestion | null> {
  const cols = `id, exam_type, subject, year, paper_type, question_number, question_text, worked_solution, image_urls`;
  const fresh = await pool.query<TheoryQuestion>(
    `SELECT ${cols} FROM theory_questions q
     WHERE q.is_active = TRUE AND q.subject = $1 AND NOT (q.id = ANY($3::int[]))
       AND ($4::int IS NULL OR q.year = $4)
       AND NOT EXISTS (SELECT 1 FROM theory_attempts a WHERE a.question_id = q.id AND a.user_id = $2)
     ORDER BY RANDOM() LIMIT 1`,
    [subject, userId, skipIds, year]
  );
  if (fresh.rows[0]) return fresh.rows[0];
  const any = await pool.query<TheoryQuestion>(
    `SELECT ${cols} FROM theory_questions WHERE is_active = TRUE AND subject = $1 AND NOT (id = ANY($2::int[]))
       AND ($3::int IS NULL OR year = $3)
     ORDER BY RANDOM() LIMIT 1`,
    [subject, skipIds, year]
  );
  return any.rows[0] || null;
}

export async function getTheoryYearCounts(subject: string): Promise<{ year: number; count: number }[]> {
  const { rows } = await pool.query(
    `SELECT year, COUNT(*) AS count FROM theory_questions WHERE is_active = TRUE AND subject = $1
     GROUP BY year ORDER BY year DESC`,
    [subject]
  );
  return rows.map((r: any) => ({ year: r.year, count: parseInt(r.count, 10) }));
}

export async function getTheoryQuestion(id: number): Promise<TheoryQuestion | null> {
  const { rows } = await pool.query<TheoryQuestion>(
    `SELECT id, exam_type, subject, year, paper_type, question_number, question_text, worked_solution, image_urls
     FROM theory_questions WHERE id = $1 AND is_active = TRUE`,
    [id]
  );
  return rows[0] || null;
}

export async function logTheoryAttempt(userId: number, questionId: number, answer: string | null): Promise<void> {
  await pool.query(
    `INSERT INTO theory_attempts (user_id, question_id, user_answer) VALUES ($1, $2, $3)`,
    [userId, questionId, answer]
  );
}

// ── Scheduled admin broadcasts ────────────────────────────────────────────────

export interface ScheduledBroadcast {
  id: number;
  message: string;
  target: string;
  cta: string;
  scheduled_for: string;
  status: 'pending' | 'sending' | 'sent' | 'failed' | 'cancelled';
  created_by: string;
  created_at: string;
  sent_at: string | null;
  sent: number;
  failed: number;
  total: number;
  error: string | null;
}

export async function createScheduledBroadcast(opts: {
  message: string;
  target: string;
  cta?: string;
  scheduledFor: Date;
  createdBy: string;
}): Promise<ScheduledBroadcast> {
  const { rows } = await pool.query<ScheduledBroadcast>(
    `INSERT INTO scheduled_broadcasts (message, target, cta, scheduled_for, created_by)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [opts.message, opts.target, opts.cta ?? 'none', opts.scheduledFor.toISOString(), opts.createdBy]
  );
  return rows[0];
}

export async function updateScheduledBroadcast(
  id: number,
  opts: { message: string; target: string; cta: string; scheduledFor: Date }
): Promise<ScheduledBroadcast | null> {
  const { rows } = await pool.query<ScheduledBroadcast>(
    `UPDATE scheduled_broadcasts
     SET message = $2, target = $3, cta = $4, scheduled_for = $5
     WHERE id = $1 AND status = 'pending'
     RETURNING *`,
    [id, opts.message, opts.target, opts.cta, opts.scheduledFor.toISOString()]
  );
  return rows[0] || null;
}

export async function claimScheduledBroadcastById(id: number): Promise<ScheduledBroadcast | null> {
  const { rows } = await pool.query<ScheduledBroadcast>(
    `UPDATE scheduled_broadcasts
     SET status = 'sending'
     WHERE id = $1 AND status = 'pending'
     RETURNING *`,
    [id]
  );
  return rows[0] || null;
}

export async function recoverStaleScheduledBroadcasts(): Promise<number[]> {
  const { rows } = await pool.query<{ id: number }>(
    `UPDATE scheduled_broadcasts
     SET status = 'failed', sent_at = NOW(), error = 'Interrupted by server restart/redeploy'
     WHERE status = 'sending'
     RETURNING id`
  );
  return rows.map((r) => r.id);
}

// ── Saved broadcast templates ─────────────────────────────────────────────────

export interface BroadcastTemplate {
  id: number;
  name: string;
  message: string;
  target: string;
  cta: string;
  created_by: string;
  created_at: string;
}

export async function getBroadcastTemplates(): Promise<BroadcastTemplate[]> {
  const { rows } = await pool.query<BroadcastTemplate>(
    `SELECT * FROM broadcast_templates ORDER BY created_at DESC`
  );
  return rows;
}

export async function createBroadcastTemplate(opts: {
  name: string;
  message: string;
  target: string;
  cta: string;
  createdBy: string;
}): Promise<BroadcastTemplate> {
  const { rows } = await pool.query<BroadcastTemplate>(
    `INSERT INTO broadcast_templates (name, message, target, cta, created_by)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [opts.name, opts.message, opts.target, opts.cta, opts.createdBy]
  );
  return rows[0];
}

export async function deleteBroadcastTemplate(id: number): Promise<boolean> {
  const { rowCount } = await pool.query(`DELETE FROM broadcast_templates WHERE id = $1`, [id]);
  return (rowCount ?? 0) > 0;
}

export async function getScheduledBroadcasts(limit = 50): Promise<ScheduledBroadcast[]> {
  const { rows } = await pool.query<ScheduledBroadcast>(
    `SELECT * FROM scheduled_broadcasts
     ORDER BY
       CASE WHEN status IN ('pending', 'sending') THEN 0 ELSE 1 END ASC,
       CASE WHEN status IN ('pending', 'sending') THEN scheduled_for END ASC,
       created_at DESC
     LIMIT $1`,
    [limit]
  );
  return rows;
}

export async function getScheduledBroadcastById(id: number): Promise<ScheduledBroadcast | null> {
  const { rows } = await pool.query<ScheduledBroadcast>(
    `SELECT * FROM scheduled_broadcasts WHERE id = $1`,
    [id]
  );
  return rows[0] || null;
}

export async function cancelScheduledBroadcast(id: number): Promise<ScheduledBroadcast | null> {
  const { rows } = await pool.query<ScheduledBroadcast>(
    `UPDATE scheduled_broadcasts
     SET status = 'cancelled'
     WHERE id = $1 AND status = 'pending'
     RETURNING *`,
    [id]
  );
  return rows[0] || null;
}

export async function claimNextDueScheduledBroadcast(): Promise<ScheduledBroadcast | null> {
  const { rows } = await pool.query<ScheduledBroadcast>(
    `UPDATE scheduled_broadcasts
     SET status = 'sending'
     WHERE id = (
       SELECT id FROM scheduled_broadcasts
       WHERE status = 'pending' AND scheduled_for <= NOW()
       ORDER BY scheduled_for ASC
       LIMIT 1
       FOR UPDATE SKIP LOCKED
     )
     RETURNING *`
  );
  return rows[0] || null;
}

export async function completeScheduledBroadcast(
  id: number,
  result: { sent: number; failed: number; total: number }
): Promise<void> {
  await pool.query(
    `UPDATE scheduled_broadcasts
     SET status = 'sent', sent_at = NOW(), sent = $2, failed = $3, total = $4
     WHERE id = $1`,
    [id, result.sent, result.failed, result.total]
  );
}

export async function failScheduledBroadcast(id: number, error: string): Promise<void> {
  await pool.query(
    `UPDATE scheduled_broadcasts
     SET status = 'failed', sent_at = NOW(), error = $2
     WHERE id = $1`,
    [id, error]
  );
}
