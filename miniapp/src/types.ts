export interface User {
  telegram_id: number;
  first_name: string;
  username?: string;
  exam_type: string;
  subjects: string[];
  plan: 'free' | 'premium';
  plan_expires_at?: string;
  streak: number;
  daily_count: number;
}

export interface Question {
  id: number;
  exam_type: string;
  subject: string;
  year?: number;
  question_text: string;
  option_a: string;
  option_b: string;
  option_c: string;
  option_d: string;
  option_e?: string;
  // Absent until the question is answered: the server only reveals the correct option
  // and explanation in its response to POST /answer (bookmarks include them up front).
  correct_option?: string;
  explanation?: string;
  // Server-formatted copy of `explanation` (same output the bot sends). Safe subset of
  // HTML: only <b>, <i>, <u>, <code>, with line breaks as \n.
  explanation_html?: string | null;
  has_diagram?: boolean;
  image_url?: string;
}

export interface SubjectStat {
  subject: string;
  total: number;
  correct: number;
  accuracy: number;
}

export interface Stats {
  total: number;
  correct: number;
  accuracy: number;
  streak: number;
  subjectStats: SubjectStat[];
  weakTopics: { topic: string; accuracy: number }[];
}

export interface QuizResult {
  sessionId: string;
  correct: number;
  total: number;
  accuracy: number;
  durationSecs: number;
  answers: { qId: number; selected: string; correct: string; isCorrect: boolean }[];
}

export type ExamType = 'WAEC' | 'JAMB' | 'NECO';

export type JambMode = 'full' | 'mini';

export interface JambSubjectOption {
  subject: string;
  label: string;
  count: number;
}

export interface JambSection {
  subject: string;
  label: string;
  questions: Question[];
}

export interface JambStartResponse {
  sessionId: string;
  mode: JambMode;
  timeLimitSecs: number;
  totalQuestions: number;
  sections: JambSection[];
}

export interface JambSubjectResult {
  subject: string;
  label: string;
  correct: number;
  answered: number;
  total: number;
  accuracy: number;
  jambScore: number;
}

export interface JambReviewItem {
  selected: string;
  correct: string;
  isCorrect: boolean;
  explanation: string | null;
  explanation_html: string | null;
}

export interface JambSubmitResponse {
  sessionId: string;
  mode: JambMode;
  jambScore: number;
  maxScore: number;
  grade: string;
  correct: number;
  answered: number;
  total: number;
  accuracy: number;
  durationSecs: number;
  subjects: JambSubjectResult[];
  weakTopics: { subject: string; topic: string; wrong: number; total: number }[];
  review: Record<string, JambReviewItem>;
}
