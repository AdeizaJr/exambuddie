import { tg } from './telegram';
import type {
  User,
  Question,
  Stats,
  QuizResult,
  JambMode,
  JambSubjectOption,
  JambStartResponse,
  JambSubmitResponse,
} from './types';

export interface AnswerResult {
  ok: boolean;
  isCorrect: boolean;
  correct: string;
  explanation: string | null;
  explanation_html: string | null;
}

export interface LeaderboardEntry {
  rank: number;
  first_name: string;
  correct: number;
  total: number;
  accuracy: number;
}

const BASE = (import.meta.env.VITE_API_URL ?? '') + '/api/miniapp';

// In dev mode, send x-dev-user-id so the backend bypasses initData validation.
// Set VITE_DEV_USER_ID in miniapp/.env.local to your Telegram user ID, and
// MINIAPP_DEV_AUTH=1 in backend/.env (the backend ignores the header otherwise).
const DEV_USER_ID = import.meta.env.VITE_DEV_USER_ID;

// Session-scoped TTL cache — avoids redundant fetches across page mounts
const _cache = new Map<string, { data: unknown; expires: number }>();

function cacheGet<T>(key: string): T | null {
  const e = _cache.get(key);
  if (e && Date.now() < e.expires) return e.data as T;
  _cache.delete(key);
  return null;
}

function cacheSet(key: string, data: unknown, ttlMs: number) {
  _cache.set(key, { data, expires: Date.now() + ttlMs });
}

function authHeader(): Record<string, string> {
  const initData = tg?.initData || '';
  const headers: Record<string, string> = {
    'Authorization': `tma ${initData}`,
    'Content-Type': 'application/json',
  };
  if (import.meta.env.DEV && DEV_USER_ID) {
    headers['x-dev-user-id'] = String(DEV_USER_ID);
  }
  return headers;
}

async function req<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: authHeader(),
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Request failed' }));
    throw new Error(err.error || 'Request failed');
  }
  return res.json();
}

export const api = {
  getMe: () => {
    const cached = cacheGet<User>('me');
    if (cached) return Promise.resolve(cached);
    return req<User>('GET', '/me').then(u => { cacheSet('me', u, 30_000); return u; });
  },

  getTopics: (subject: string, examType?: string) => {
    const qs = new URLSearchParams({ subject });
    if (examType) qs.set('examType', examType);
    const key = `topics:${subject}:${examType ?? ''}`;
    const cached = cacheGet<string[]>(key);
    if (cached) return Promise.resolve(cached);
    return req<string[]>('GET', `/topics?${qs}`).then(t => { cacheSet(key, t, 300_000); return t; });
  },

  getQuestion: (params: {
    subject: string;
    examType: string;
    excludeIds?: number[];
    year?: number | null;
    topic?: string | null;
  }) => {
    const qs = new URLSearchParams({
      subject: params.subject,
      examType: params.examType,
    });
    if (params.year) qs.set('year', String(params.year));
    if (params.excludeIds?.length) qs.set('excludeIds', params.excludeIds.join(','));
    if (params.topic) qs.set('topic', params.topic);
    return req<Question | null>('GET', `/question?${qs}`);
  },

  // selectedOption null = the per-question timer ran out. The response is the only
  // place the correct option and explanation come from.
  submitAnswer: (body: {
    questionId: number;
    selectedOption: string | null;
    sessionId: string;
    timeTakenMs: number;
  }) => req<AnswerResult>('POST', '/answer', body),

  getStats: (examType?: string) => {
    const qs = examType ? `?examType=${examType}` : '';
    return req<Stats>('GET', `/stats${qs}`);
  },

  startQuiz: (body: { subject: string; examType: string }) =>
    req<{ questions: Question[]; sessionId: string }>('POST', '/quiz/start', body),

  // The server totals the score from the answers it graded; nothing score-related is sent.
  completeQuiz: (body: { sessionId: string; durationSecs: number }) =>
    req<Omit<QuizResult, 'answers'>>('POST', '/quiz/complete', body),

  getWeakTopics: (subject: string) => {
    const key = `weak:${subject}`;
    const cached = cacheGet<{ topic: string; accuracy: number }[]>(key);
    if (cached) return Promise.resolve(cached);
    return req<{ topic: string; accuracy: number }[]>('GET', `/weak-topics?subject=${subject}`)
      .then(t => { cacheSet(key, t, 120_000); return t; });
  },

  getDrillQuestions: (subject: string, topic: string) =>
    req<Question[]>('GET', `/drill?subject=${subject}&topic=${encodeURIComponent(topic)}`),

  // Updates the cached profile too, so other screens don't show the old one
  updateProfile: (body: { exam_type?: string; subjects?: string[] }) =>
    req<User>('PUT', '/me', body).then(u => { cacheSet('me', u, 30_000); return u; }),

  getBookmarks: () => req<Question[]>('GET', '/bookmarks'),

  addBookmark: (questionId: number) =>
    req<{ ok: boolean }>('POST', `/bookmarks/${questionId}`),

  removeBookmark: (questionId: number) =>
    req<{ ok: boolean }>('DELETE', `/bookmarks/${questionId}`),

  rateExplanation: (questionId: number, rating: 1 | -1) =>
    req<{ ok: boolean }>('POST', `/explanation-feedback/${questionId}`, { rating }),

  getLeaderboard: () =>
    req<{ entries: LeaderboardEntry[]; myRank: number | null }>('GET', '/leaderboard'),

  getJambSubjects: () => {
    const cached = cacheGet<{ subjects: JambSubjectOption[] }>('jamb:subjects');
    if (cached) return Promise.resolve(cached);
    return req<{ subjects: JambSubjectOption[] }>('GET', '/jamb/subjects').then((data) => {
      cacheSet('jamb:subjects', data, 300_000);
      return data;
    });
  },

  startJambMock: (body: { subjects: string[]; mode: JambMode }) =>
    req<JambStartResponse>('POST', '/jamb/start', body),

  submitJambMock: (body: {
    sessionId: string;
    answers: Record<string, string>;
    durationSecs: number;
  }) => req<JambSubmitResponse>('POST', '/jamb/submit', body),
};
