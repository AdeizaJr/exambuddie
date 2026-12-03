import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../api';
import { haptic, tg } from '../telegram';
import type {
  User,
  Question,
  JambMode,
  JambSubjectOption,
  JambSection,
  JambSubmitResponse,
} from '../types';
import { SUBJECT_LABELS, SUBJECT_ICONS } from '../components/SubjectPicker';
import QuestionCard from '../components/QuestionCard';
import CalculatorModal from '../components/CalculatorModal';
import LoadingScreen from '../components/LoadingScreen';

type Stage = 'setup' | 'exam' | 'results' | 'review';
type ReviewFilter = 'wrong' | 'skipped' | 'all';

const STORAGE_KEY = 'exambuddie:jamb_cbt_v1';

const SHORT_CODE: Record<string, string> = {
  english: 'ENG',
  math: 'MTH',
  physics: 'PHY',
  chemistry: 'CHM',
  biology: 'BIO',
  economics: 'ECO',
  government: 'GOV',
  literature: 'LIT',
  geography: 'GEO',
  accounts: 'ACC',
  commerce: 'COM',
  agric: 'AGR',
  crk: 'CRK',
  irk: 'IRK',
  computer: 'CMP',
  history: 'HIS',
  'further-math': 'FMT',
  'civic-education': 'CIV',
  yoruba: 'YOR',
  hausa: 'HAU',
  igbo: 'IGB',
  french: 'FRE',
  marketing: 'MKT',
  'data-processing': 'DPR',
  'home-economics': 'HEC',
  catering: 'CAT',
  pe: 'PHE',
  'animal-husbandry': 'ANH',
  'office-practice': 'OFP',
  insurance: 'INS',
  'fine-arts': 'ART',
  music: 'MUS',
  arabic: 'ARB',
  'book-keeping': 'BKP',
};

function shortCode(subj: string): string {
  return SHORT_CODE[subj] || subj.slice(0, 3).toUpperCase();
}

function formatClock(secs: number): string {
  const s = Math.max(0, Math.floor(secs));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function formatDuration(secs: number): string {
  const s = Math.max(0, Math.floor(secs));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${r}s`;
  return `${r}s`;
}

function hasOption(q: Question, opt: string): boolean {
  switch (opt) {
    case 'A': return Boolean(q.option_a);
    case 'B': return Boolean(q.option_b);
    case 'C': return Boolean(q.option_c);
    case 'D': return Boolean(q.option_d);
    case 'E': return Boolean(q.option_e);
    default: return false;
  }
}

interface SavedExamState {
  telegramId: number;
  sessionId: string;
  mode: JambMode;
  timeLimitSecs: number;
  startedAt: number;
  deadlineAt: number;
  sections: JambSection[];
  answers: Record<string, string>;
  flagged: number[];
  activeSec: number;
  secIndexes: number[];
}

function readSavedSession(telegramId: number): SavedExamState | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedExamState;
    if (
      parsed.telegramId !== telegramId ||
      !parsed.sessionId ||
      !Array.isArray(parsed.sections) ||
      parsed.sections.length !== 4 ||
      parsed.deadlineAt <= Date.now()
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function clearSavedSession() {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore storage quota / privacy mode errors
  }
}

export default function JambMock() {
  const nav = useNavigate();

  // Setup state
  const [user, setUser] = useState<User | null>(null);
  const [available, setAvailable] = useState<JambSubjectOption[]>([]);
  const [loadingInit, setLoadingInit] = useState(true);
  const [stage, setStage] = useState<Stage>('setup');
  const [mode, setMode] = useState<JambMode>('full');
  const [electives, setElectives] = useState<string[]>([]);
  const [savedResume, setSavedResume] = useState<SavedExamState | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');

  // Exam state
  const [sessionId, setSessionId] = useState('');
  const [timeLimitSecs, setTimeLimitSecs] = useState(7200);
  const [sections, setSections] = useState<JambSection[]>([]);
  const [activeSec, setActiveSec] = useState(0);
  const [secIndexes, setSecIndexes] = useState<number[]>([0, 0, 0, 0]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [flagged, setFlagged] = useState<Set<number>>(new Set());
  const [secsLeft, setSecsLeft] = useState(7200);
  const [showCalc, setShowCalc] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');

  // Results & Review state
  const [result, setResult] = useState<JambSubmitResponse | null>(null);
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('wrong');
  const [reviewSubject, setReviewSubject] = useState<string>('all');
  const [reviewIdx, setReviewIdx] = useState(0);
  const [bookmarked, setBookmarked] = useState<Set<number>>(new Set());

  const startedAtRef = useRef(0);
  const deadlineAtRef = useRef(0);
  const submittedRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const answersRef = useRef<Record<string, string>>({});
  const sessionIdRef = useRef('');

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);

  useEffect(() => {
    sessionIdRef.current = sessionId;
  }, [sessionId]);

  useEffect(() => {
    let active = true;
    Promise.all([api.getMe(), api.getJambSubjects()])
      .then(([u, subData]) => {
        if (!active) return;
        setUser(u);
        setAvailable(subData.subjects);

        // Pre-select up to 3 electives from the student's profile that exist in JAMB bank
        const availSet = new Set(subData.subjects.map((s) => s.subject));
        const preferred = (u.subjects || []).filter((s) => s !== 'english' && availSet.has(s)).slice(0, 3);
        if (preferred.length === 3) {
          setElectives(preferred);
        } else {
          // Fill remaining slots from top available subjects (excluding english)
          const fallback = subData.subjects
            .map((s) => s.subject)
            .filter((s) => s !== 'english' && !preferred.includes(s));
          setElectives([...preferred, ...fallback].slice(0, 3));
        }

        const existing = readSavedSession(u.telegram_id);
        if (existing) setSavedResume(existing);
      })
      .catch((e) => {
        if (!active) return;
        setError(e instanceof Error ? e.message : 'Failed to load JAMB simulator');
      })
      .finally(() => {
        if (active) setLoadingInit(false);
      });
    return () => { active = false; };
  }, []);

  // Clean up interval on unmount
  useEffect(() => () => {
    if (timerRef.current) clearInterval(timerRef.current);
  }, []);

  // Persist active exam state to sessionStorage
  useEffect(() => {
    if (stage !== 'exam' || !user || !sessionId || !sections.length) return;
    try {
      const payload: SavedExamState = {
        telegramId: user.telegram_id,
        sessionId,
        mode,
        timeLimitSecs,
        startedAt: startedAtRef.current,
        deadlineAt: deadlineAtRef.current,
        sections,
        answers,
        flagged: [...flagged],
        activeSec,
        secIndexes,
      };
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage errors
    }
  }, [stage, user, sessionId, mode, timeLimitSecs, sections, answers, flagged, activeSec, secIndexes]);

  const submitExam = useCallback(async (forced = false) => {
    const sid = sessionIdRef.current;
    if (!sid || submittedRef.current) return;
    submittedRef.current = true;
    setSubmitting(true);
    setSubmitError('');
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }

    const durationSecs = Math.max(0, Math.round((Date.now() - startedAtRef.current) / 1000));
    try {
      const res = await api.submitJambMock({
        sessionId: sid,
        answers: answersRef.current,
        durationSecs,
      });
      clearSavedSession();
      setSavedResume(null);
      setShowConfirm(false);
      setShowCalc(false);
      setShowGrid(false);
      setResult(res);
      setStage('results');
      haptic(res.jambScore >= 240 ? 'success' : 'medium');
    } catch (e) {
      submittedRef.current = false;
      haptic('error');
      const msg = e instanceof Error ? e.message : 'Could not submit exam. Check your connection and retry.';
      setSubmitError(msg);
      if (forced) setShowConfirm(true);
    } finally {
      setSubmitting(false);
    }
  }, []);

  function startCountdown(deadlineAt: number) {
    if (timerRef.current) clearInterval(timerRef.current);
    const update = () => {
      const left = Math.max(0, Math.ceil((deadlineAt - Date.now()) / 1000));
      setSecsLeft(left);
      if (left <= 0) {
        if (timerRef.current) {
          clearInterval(timerRef.current);
          timerRef.current = null;
        }
        submitExam(true);
      }
    };
    update();
    timerRef.current = setInterval(update, 1000);
  }

  function toggleElective(subj: string) {
    if (subj === 'english') return;
    haptic('selection');
    setError('');
    setElectives((prev) => {
      if (prev.includes(subj)) return prev.filter((s) => s !== subj);
      if (prev.length >= 3) return prev;
      return [...prev, subj];
    });
  }

  async function beginMock() {
    if (electives.length !== 3 || starting) return;
    setStarting(true);
    setError('');
    try {
      const data = await api.startJambMock({
        subjects: ['english', ...electives],
        mode,
      });
      const now = Date.now();
      const deadline = now + data.timeLimitSecs * 1000;
      startedAtRef.current = now;
      deadlineAtRef.current = deadline;
      submittedRef.current = false;

      setSessionId(data.sessionId);
      setTimeLimitSecs(data.timeLimitSecs);
      setSections(data.sections);
      setActiveSec(0);
      setSecIndexes(data.sections.map(() => 0));
      setAnswers({});
      setFlagged(new Set());
      setResult(null);
      setSubmitError('');
      setShowConfirm(false);
      setShowCalc(false);
      setShowGrid(false);
      setStage('exam');
      haptic('medium');
      startCountdown(deadline);
    } catch (e) {
      haptic('error');
      setError(e instanceof Error ? e.message : 'Could not start JAMB CBT mock');
    } finally {
      setStarting(false);
    }
  }

  function resumeSaved() {
    if (!savedResume) return;
    startedAtRef.current = savedResume.startedAt;
    deadlineAtRef.current = savedResume.deadlineAt;
    submittedRef.current = false;
    setMode(savedResume.mode);
    setSessionId(savedResume.sessionId);
    setTimeLimitSecs(savedResume.timeLimitSecs);
    setSections(savedResume.sections);
    setAnswers(savedResume.answers);
    setFlagged(new Set(savedResume.flagged));
    setActiveSec(savedResume.activeSec);
    setSecIndexes(savedResume.secIndexes);
    setSubmitError('');
    setStage('exam');
    haptic('light');
    startCountdown(savedResume.deadlineAt);
  }

  function discardSaved() {
    clearSavedSession();
    setSavedResume(null);
    haptic('light');
  }

  // Current question helpers in exam mode
  const currentSection = sections[activeSec];
  const currentIdx = secIndexes[activeSec] ?? 0;
  const currentQuestion = currentSection?.questions[currentIdx];

  const selectOption = useCallback((qid: number, opt: string) => {
    haptic('light');
    setAnswers((prev) => ({ ...prev, [String(qid)]: opt }));
  }, []);

  const clearOption = useCallback((qid: number) => {
    haptic('light');
    setAnswers((prev) => {
      const next = { ...prev };
      delete next[String(qid)];
      return next;
    });
  }, []);

  const toggleFlag = useCallback((qid: number) => {
    haptic('selection');
    setFlagged((prev) => {
      const next = new Set(prev);
      if (next.has(qid)) next.delete(qid);
      else next.add(qid);
      return next;
    });
  }, []);

  const goPrev = useCallback(() => {
    if (!sections.length) return;
    haptic('light');
    if (currentIdx > 0) {
      setSecIndexes((prev) => prev.map((v, i) => (i === activeSec ? v - 1 : v)));
    } else if (activeSec > 0) {
      const prevSec = activeSec - 1;
      setActiveSec(prevSec);
      setSecIndexes((prev) => prev.map((v, i) => (i === prevSec ? sections[prevSec].questions.length - 1 : v)));
    }
  }, [sections, activeSec, currentIdx]);

  const goNext = useCallback(() => {
    if (!sections.length || !currentSection) return;
    haptic('light');
    if (currentIdx + 1 < currentSection.questions.length) {
      setSecIndexes((prev) => prev.map((v, i) => (i === activeSec ? v + 1 : v)));
    } else if (activeSec + 1 < sections.length) {
      setActiveSec(activeSec + 1);
      setSecIndexes((prev) => prev.map((v, i) => (i === activeSec + 1 ? 0 : v)));
    } else {
      setShowConfirm(true);
    }
  }, [sections, currentSection, activeSec, currentIdx]);

  // Desktop keyboard shortcuts matching real JAMB CBT terminals (A/B/C/D, N, P, F, C)
  useEffect(() => {
    if (stage !== 'exam' || showConfirm || showGrid) return;
    function onKey(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'c') {
        e.preventDefault();
        setShowCalc((v) => !v);
        return;
      }
      if (showCalc || !currentQuestion) return;
      if (['a', 'b', 'c', 'd', 'e'].includes(key)) {
        const opt = key.toUpperCase();
        if (hasOption(currentQuestion, opt)) {
          e.preventDefault();
          selectOption(currentQuestion.id, opt);
        }
      } else if (key === 'n' || e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      } else if (key === 'p' || e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (key === 'f') {
        e.preventDefault();
        toggleFlag(currentQuestion.id);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stage, showConfirm, showGrid, showCalc, currentQuestion, selectOption, goNext, goPrev, toggleFlag]);

  // Review items list
  const allReviewItems = useMemo(() => {
    if (!result) return [];
    const items: { sectionSubject: string; sectionLabel: string; numInSection: number; question: Question; selected: string; isCorrect: boolean }[] = [];
    for (const sec of sections) {
      sec.questions.forEach((q, idx) => {
        const r = result.review[String(q.id)];
        if (!r) return;
        items.push({
          sectionSubject: sec.subject,
          sectionLabel: sec.label,
          numInSection: idx + 1,
          question: {
            ...q,
            correct_option: r.correct,
            explanation: r.explanation ?? undefined,
            explanation_html: r.explanation_html,
          },
          selected: r.selected,
          isCorrect: r.isCorrect,
        });
      });
    }
    return items;
  }, [sections, result]);

  const filteredReview = useMemo(() => {
    return allReviewItems.filter((item) => {
      if (reviewSubject !== 'all' && item.sectionSubject !== reviewSubject) return false;
      if (reviewFilter === 'wrong') return !item.isCorrect;
      if (reviewFilter === 'skipped') return item.selected === '';
      return true;
    });
  }, [allReviewItems, reviewFilter, reviewSubject]);

  async function toggleBookmark(qid: number) {
    haptic('light');
    if (bookmarked.has(qid)) {
      setBookmarked((prev) => { const n = new Set(prev); n.delete(qid); return n; });
      api.removeBookmark(qid).catch(() => {});
    } else {
      setBookmarked((prev) => new Set(prev).add(qid));
      api.addBookmark(qid).catch(() => {});
    }
  }

  if (loadingInit) return <LoadingScreen />;

  // ── Premium Paywall Preview for Free Users ──────────────────────────────────
  if (user && user.plan !== 'premium') {
    return (
      <div className="page px-4 pt-6">
        <div className="flex items-center gap-2 mb-4">
          <button onClick={() => nav('/')} className="text-sm text-[var(--tg-link)] font-medium">
            ← Home
          </button>
        </div>

        <div
          className="rounded-3xl p-6 text-white mb-5 shadow-lg"
          style={{ background: 'linear-gradient(135deg, #059669 0%, #2563eb 100%)' }}
        >
          <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-white/20 mb-3">
            💎 PREMIUM SIMULATOR
          </span>
          <h1 className="text-2xl font-extrabold tracking-tight mb-2">
            🎓 JAMB UTME CBT Simulator
          </h1>
          <p className="text-sm text-emerald-50 leading-relaxed">
            Experience the real JAMB computer-based exam hall right on your phone before exam day.
          </p>
        </div>

        <div
          className="rounded-2xl p-4 mb-5 flex flex-col gap-3"
          style={{ background: 'var(--tg-bg)', border: '1px solid rgba(0,0,0,0.07)' }}
        >
          <FeatureRow icon="📝" title="Authentic 4-Subject UTME" desc="Use of English (60Q) + 3 electives (40Q each) = 180 questions, or Quick 90Q mock." />
          <FeatureRow icon="⏱️" title="Real 2-Hour CBT Hall & Navigator" desc="Switch subjects freely, flag questions for review, jump to any number, and change answers before submitting." />
          <FeatureRow icon="🧮" title="Built-in JAMB Calculator" desc="Practice using the exact basic on-screen calculator allowed in CBT centres." />
          <FeatureRow icon="🎯" title="Estimated Score /400 + Full Review" desc="Instant subject-by-subject /100 breakdown, weak topics, and step-by-step explanations." />
        </div>

        <div className="rounded-2xl p-4 bg-amber-50 border border-amber-200 text-center">
          <p className="text-sm font-bold text-amber-900 mb-1">Unlock with ExamBuddie Premium</p>
          <p className="text-xs text-amber-800 mb-3 leading-relaxed">
            Send <span className="font-mono font-bold">/subscribe</span> in the ExamBuddie Telegram bot to upgrade (or share a payment link with a parent).
          </p>
          <div className="flex gap-2">
            <button
              onClick={() => nav('/settings')}
              className="flex-1 py-2.5 rounded-xl text-sm font-semibold bg-white text-amber-900 border border-amber-300"
            >
              View Settings
            </button>
            {tg && (
              <button
                onClick={() => tg.close()}
                className="flex-1 py-2.5 rounded-xl text-sm font-bold text-white bg-emerald-600"
              >
                Open Bot Chat
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ── STAGE 1: SETUP ──────────────────────────────────────────────────────────
  if (stage === 'setup') {
    const englishOpt = available.find((s) => s.subject === 'english');
    const electiveOpts = available.filter((s) => s.subject !== 'english');
    const engCount = mode === 'full' ? Math.min(60, englishOpt?.count ?? 60) : Math.min(30, englishOpt?.count ?? 30);
    const elecCount = mode === 'full' ? 40 : 20;
    const estTotal =
      engCount +
      electives.reduce((sum, s) => {
        const c = available.find((a) => a.subject === s)?.count ?? elecCount;
        return sum + Math.min(elecCount, c);
      }, 0);

    return (
      <div className="page px-4 pt-5">
        <div className="flex items-center justify-between mb-4">
          <button onClick={() => nav('/')} className="text-sm font-medium text-[var(--tg-link)]">
            ← Home
          </button>
          <span className="text-xs font-bold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800">
            CBT Hall Mode
          </span>
        </div>

        {/* Hero banner */}
        <div
          className="rounded-2xl p-4 text-white mb-4 shadow-sm"
          style={{ background: 'linear-gradient(135deg, #059669 0%, #0d9488 55%, #2563eb 100%)' }}
        >
          <h1 className="text-xl font-extrabold tracking-tight mb-1">🎓 JAMB UTME CBT Simulator</h1>
          <p className="text-xs text-emerald-50 leading-relaxed">
            4 subjects · Switch tabs freely · Built-in calculator · Graded /400 on submit
          </p>
        </div>

        {/* Resume active session banner */}
        {savedResume && (
          <div className="rounded-2xl p-4 mb-4 bg-blue-50 border border-blue-200">
            <p className="text-sm font-bold text-blue-900 mb-1">⏳ Unfinished JAMB CBT Mock</p>
            <p className="text-xs text-blue-800 mb-3">
              {Object.keys(savedResume.answers).length} answered ·{' '}
              {savedResume.sections.map((s) => shortCode(s.subject)).join(' · ')}
            </p>
            <div className="flex gap-2">
              <button
                onClick={resumeSaved}
                className="flex-1 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-bold"
              >
                Resume Exam →
              </button>
              <button
                onClick={discardSaved}
                className="px-4 py-2.5 rounded-xl bg-white border border-blue-200 text-blue-800 text-sm font-medium"
              >
                Discard
              </button>
            </div>
          </div>
        )}

        {error && (
          <p role="alert" className="mb-4 rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        )}

        {/* Mode selector */}
        <p className="text-xs font-semibold text-[var(--tg-hint)] uppercase tracking-wider mb-2">
          1. Choose Exam Length
        </p>
        <div className="grid grid-cols-2 gap-2.5 mb-5">
          <ModeCard
            active={mode === 'full'}
            title="Full UTME"
            badge="Official"
            meta="180 Qs · 2 Hours"
            desc="ENG 60 + 3 × 40"
            onClick={() => { haptic('selection'); setMode('full'); }}
          />
          <ModeCard
            active={mode === 'mini'}
            title="Quick Mock"
            badge="Fast"
            meta="90 Qs · 1 Hour"
            desc="ENG 30 + 3 × 20"
            onClick={() => { haptic('selection'); setMode('mini'); }}
          />
        </div>

        {/* Subject combination */}
        <div className="flex items-center justify-between mb-2">
          <p className="text-xs font-semibold text-[var(--tg-hint)] uppercase tracking-wider">
            2. Subject Combination
          </p>
          <span
            className={`text-xs font-bold px-2 py-0.5 rounded-full ${
              electives.length === 3 ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700'
            }`}
          >
            {1 + electives.length} / 4 selected
          </span>
        </div>

        {/* Compulsory English */}
        <div
          className="flex items-center justify-between px-3.5 py-3 rounded-xl mb-3"
          style={{ background: '#ECFDF5', border: '1.5px solid #10B981' }}
        >
          <div className="flex items-center gap-2.5">
            <span className="text-xl">{SUBJECT_ICONS.english}</span>
            <div>
              <p className="text-sm font-bold text-emerald-950">Use of English</p>
              <p className="text-[11px] text-emerald-700">
                Compulsory · {engCount} questions{englishOpt ? ` (${englishOpt.count} in bank)` : ''}
              </p>
            </div>
          </div>
          <span className="text-xs font-bold text-emerald-700 bg-white px-2.5 py-1 rounded-full border border-emerald-200">
            ✓ Locked
          </span>
        </div>

        {/* Electives picker */}
        <p className="text-xs text-[var(--tg-hint)] mb-2">Pick 3 other subjects:</p>
        <div className="grid grid-cols-2 gap-2 mb-5">
          {electiveOpts.map((opt) => {
            const selected = electives.includes(opt.subject);
            const disabled = !selected && electives.length >= 3;
            return (
              <button
                key={opt.subject}
                type="button"
                disabled={disabled}
                onClick={() => toggleElective(opt.subject)}
                className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left border transition-colors ${
                  selected
                    ? 'border-blue-600 bg-blue-50 text-blue-900'
                    : disabled
                      ? 'border-gray-200 bg-gray-50 text-gray-400 opacity-60'
                      : 'border-gray-200 bg-white text-[var(--tg-text)]'
                }`}
              >
                <span className="text-lg flex-shrink-0">{SUBJECT_ICONS[opt.subject] || '📚'}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold truncate">{opt.label}</p>
                  <p className="text-[10px] text-[var(--tg-hint)]">
                    {Math.min(elecCount, opt.count)} Qs · {opt.count} avail
                  </p>
                </div>
                {selected && <span className="text-blue-600 font-bold text-xs">✓</span>}
              </button>
            );
          })}
        </div>

        {/* Launch button */}
        <button
          type="button"
          disabled={electives.length !== 3 || starting || !englishOpt}
          onClick={beginMock}
          className="w-full py-4 rounded-2xl font-extrabold text-base text-white shadow-md disabled:opacity-45 transition-opacity"
          style={{ background: 'linear-gradient(135deg, #059669 0%, #2563eb 100%)' }}
        >
          {starting
            ? 'Preparing CBT Exam Hall…'
            : electives.length === 3
              ? `🚀 Start JAMB CBT (${estTotal} Qs · ${mode === 'full' ? '2h' : '1h'})`
              : `Select ${3 - electives.length} more subject${3 - electives.length > 1 ? 's' : ''}`}
        </button>

        <p className="text-[11px] text-center text-[var(--tg-hint)] mt-3 mb-2">
          Desktop shortcuts: A–D answer · N next · P prev · F flag · C calculator
        </p>
      </div>
    );
  }

  // ── STAGE 2: ACTIVE CBT HALL ────────────────────────────────────────────────
  if (stage === 'exam' && currentSection && currentQuestion) {
    const totalQs = sections.reduce((s, sec) => s + sec.questions.length, 0);
    const totalAnswered = Object.keys(answers).length;
    const isUrgent = secsLeft <= 300;
    const isWarning = secsLeft <= 900 && secsLeft > 300;
    const isFlagged = flagged.has(currentQuestion.id);
    const selectedOpt = answers[String(currentQuestion.id)];
    const isFirstOverall = activeSec === 0 && currentIdx === 0;
    const isLastOverall =
      activeSec === sections.length - 1 && currentIdx === currentSection.questions.length - 1;

    return (
      <div
        className="fixed inset-0 z-[60] flex flex-col"
        style={{ background: 'var(--tg-secondary-bg)' }}
      >
        {/* Top CBT Bar */}
        <div
          className="px-3 pt-2.5 pb-2 flex items-center justify-between gap-2 shadow-sm flex-shrink-0"
          style={{ background: 'var(--tg-bg)', borderBottom: '1px solid rgba(0,0,0,0.08)' }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <span
              className={`font-mono font-extrabold text-sm px-2.5 py-1 rounded-lg ${
                isUrgent
                  ? 'bg-red-100 text-red-700 animate-pulse'
                  : isWarning
                    ? 'bg-amber-100 text-amber-800'
                    : 'bg-slate-900 text-white'
              }`}
            >
              ⏱ {formatClock(secsLeft)}
            </span>
            <span className="text-xs font-semibold text-[var(--tg-hint)] truncate">
              {totalAnswered}/{totalQs}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => { haptic('light'); setShowCalc(true); }}
              className="px-2.5 py-1.5 rounded-lg text-xs font-bold bg-slate-100 text-slate-800"
              aria-label="Open calculator"
            >
              🧮 Calc
            </button>
            <button
              type="button"
              onClick={() => { haptic('medium'); setSubmitError(''); setShowConfirm(true); }}
              className="px-3 py-1.5 rounded-lg text-xs font-extrabold bg-emerald-600 text-white"
            >
              Submit
            </button>
          </div>
        </div>

        {/* 4-Subject Tab Strip */}
        <div
          className="grid grid-cols-4 gap-1 px-2 py-1.5 flex-shrink-0"
          style={{ background: 'var(--tg-bg)', borderBottom: '1px solid rgba(0,0,0,0.08)' }}
        >
          {sections.map((sec, idx) => {
            const secAns = sec.questions.filter((q) => Boolean(answers[String(q.id)])).length;
            const secFlag = sec.questions.filter((q) => flagged.has(q.id)).length;
            const active = idx === activeSec;
            const done = secAns === sec.questions.length;
            return (
              <button
                key={sec.subject}
                type="button"
                onClick={() => { haptic('selection'); setActiveSec(idx); }}
                className={`relative rounded-xl py-1.5 px-1 text-center transition-colors ${
                  active
                    ? 'bg-blue-600 text-white shadow-sm'
                    : done
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : 'bg-gray-100 text-[var(--tg-text)]'
                }`}
              >
                <p className="text-[11px] font-extrabold leading-tight">{shortCode(sec.subject)}</p>
                <p className={`text-[10px] leading-tight ${active ? 'text-blue-100' : 'text-[var(--tg-hint)]'}`}>
                  {secAns}/{sec.questions.length}
                </p>
                {secFlag > 0 && (
                  <span
                    className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-amber-400 border border-white"
                    aria-label={`${secFlag} flagged`}
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Scrollable Question Body */}
        <div className="flex-1 overflow-y-auto px-4 pt-3 pb-6">
          {/* Subject & Flag row */}
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-blue-700 bg-blue-50 px-2.5 py-1 rounded-full">
              {SUBJECT_ICONS[currentSection.subject] || '📚'} {currentSection.label}
            </span>
            <div className="flex items-center gap-2">
              {selectedOpt && (
                <button
                  type="button"
                  onClick={() => clearOption(currentQuestion.id)}
                  className="text-xs font-medium text-[var(--tg-hint)] underline"
                >
                  Clear
                </button>
              )}
              <button
                type="button"
                onClick={() => toggleFlag(currentQuestion.id)}
                className={`px-2.5 py-1 rounded-full text-xs font-bold border transition-colors ${
                  isFlagged
                    ? 'bg-amber-100 text-amber-800 border-amber-300'
                    : 'bg-white text-[var(--tg-hint)] border-gray-200'
                }`}
              >
                {isFlagged ? '🚩 Flagged' : '🏳️ Flag'}
              </button>
            </div>
          </div>

          <QuestionCard
            question={currentQuestion}
            qNum={currentIdx + 1}
            total={currentSection.questions.length}
            selected={selectedOpt}
            revealed={false}
            disabled={false}
            onSelect={(opt) => selectOption(currentQuestion.id, opt)}
          />
        </div>

        {/* Bottom CBT Navigation Controls */}
        <div
          className="px-3 py-2.5 flex items-center gap-2 flex-shrink-0"
          style={{
            background: 'var(--tg-bg)',
            borderTop: '1px solid rgba(0,0,0,0.08)',
            paddingBottom: 'max(10px, env(safe-area-inset-bottom))',
          }}
        >
          <button
            type="button"
            disabled={isFirstOverall}
            onClick={goPrev}
            className="px-4 py-3 rounded-xl font-bold text-sm bg-gray-100 text-[var(--tg-text)] disabled:opacity-40"
          >
            ← Prev
          </button>

          <button
            type="button"
            onClick={() => { haptic('light'); setShowGrid(true); }}
            className="flex-1 py-3 rounded-xl font-bold text-sm bg-slate-100 text-slate-800"
          >
            ⊞ Q {currentIdx + 1}/{currentSection.questions.length}
          </button>

          <button
            type="button"
            onClick={goNext}
            className={`px-5 py-3 rounded-xl font-bold text-sm text-white ${
              isLastOverall ? 'bg-emerald-600' : 'bg-blue-600'
            }`}
          >
            {isLastOverall ? 'Finish ✓' : 'Next →'}
          </button>
        </div>

        {/* Built-in Calculator Modal */}
        <CalculatorModal open={showCalc} onClose={() => setShowCalc(false)} />

        {/* Question Navigator Grid Sheet */}
        {showGrid && (
          <div
            className="fixed inset-0 z-[75] flex items-end justify-center bg-black/45"
            onClick={() => setShowGrid(false)}
            role="dialog"
            aria-modal="true"
            aria-label="Question navigator"
          >
            <div
              className="w-full max-w-lg rounded-t-3xl p-4 max-h-[80vh] flex flex-col"
              style={{ background: 'var(--tg-bg)' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-sm font-extrabold text-[var(--tg-text)]">
                  Question Navigator · {currentSection.label}
                </h2>
                <button
                  type="button"
                  onClick={() => setShowGrid(false)}
                  className="w-7 h-7 rounded-full bg-gray-100 text-gray-600 font-bold text-sm"
                >
                  ✕
                </button>
              </div>

              {/* Subject switcher inside grid */}
              <div className="grid grid-cols-4 gap-1.5 mb-3">
                {sections.map((sec, idx) => (
                  <button
                    key={sec.subject}
                    type="button"
                    onClick={() => { haptic('selection'); setActiveSec(idx); }}
                    className={`py-1.5 rounded-lg text-xs font-bold ${
                      idx === activeSec ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-700'
                    }`}
                  >
                    {shortCode(sec.subject)}
                  </button>
                ))}
              </div>

              {/* Legend */}
              <div className="flex items-center gap-3 text-[11px] text-[var(--tg-hint)] mb-3 flex-wrap">
                <span className="flex items-center gap-1"><span className="w-3 h-3 rounded bg-blue-600 inline-block" /> Answered</span>
                <span className="flex items-center gap-1"><span className="w-3 h-3 rounded bg-amber-400 inline-block" /> Flagged</span>
                <span className="flex items-center gap-1"><span className="w-3 h-3 rounded bg-gray-200 inline-block" /> Unanswered</span>
              </div>

              {/* Number Grid */}
              <div className="grid grid-cols-8 gap-1.5 overflow-y-auto pb-2">
                {currentSection.questions.map((q, idx) => {
                  const ans = Boolean(answers[String(q.id)]);
                  const flg = flagged.has(q.id);
                  const cur = idx === currentIdx;
                  let cls = 'bg-gray-100 text-gray-700';
                  if (flg) cls = 'bg-amber-400 text-amber-950';
                  else if (ans) cls = 'bg-blue-600 text-white';
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => {
                        haptic('selection');
                        setSecIndexes((prev) => prev.map((v, i) => (i === activeSec ? idx : v)));
                        setShowGrid(false);
                      }}
                      className={`h-9 rounded-lg text-xs font-bold flex items-center justify-center ${cls} ${
                        cur ? 'ring-2 ring-offset-1 ring-slate-900' : ''
                      }`}
                    >
                      {idx + 1}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Submit Confirmation Modal */}
        {showConfirm && (
          <div
            className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Submit JAMB Mock Exam"
          >
            <div
              className="w-full max-w-sm rounded-2xl p-5 shadow-2xl"
              style={{ background: 'var(--tg-bg)' }}
            >
              <h2 className="text-lg font-extrabold text-[var(--tg-text)] mb-1">Submit Exam?</h2>
              <p className="text-xs text-[var(--tg-hint)] mb-4">
                Once submitted, all 4 subjects are graded immediately and your /400 score is calculated.
              </p>

              <div className="flex flex-col gap-2 mb-4">
                {sections.map((sec) => {
                  const ans = sec.questions.filter((q) => Boolean(answers[String(q.id)])).length;
                  const flg = sec.questions.filter((q) => flagged.has(q.id)).length;
                  const blank = sec.questions.length - ans;
                  return (
                    <div
                      key={sec.subject}
                      className="flex items-center justify-between text-xs px-3 py-2 rounded-xl bg-gray-50"
                    >
                      <span className="font-bold text-[var(--tg-text)]">{sec.label}</span>
                      <span className="text-[var(--tg-hint)]">
                        <strong className="text-blue-700">{ans}</strong>/{sec.questions.length}
                        {blank > 0 && <span className="text-amber-600 ml-1">({blank} left)</span>}
                        {flg > 0 && <span className="ml-1">🚩{flg}</span>}
                      </span>
                    </div>
                  );
                })}
              </div>

              {totalQs - totalAnswered > 0 && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800 mb-4">
                  ⚠️ You still have <strong>{totalQs - totalAnswered}</strong> unanswered question
                  {totalQs - totalAnswered > 1 ? 's' : ''}.
                </div>
              )}

              {submitError && (
                <p role="alert" className="rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700 mb-4">
                  {submitError}
                </p>
              )}

              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setShowConfirm(false)}
                  className="flex-1 py-3 rounded-xl font-bold text-sm bg-gray-100 text-[var(--tg-text)] disabled:opacity-50"
                >
                  Back to Exam
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => submitExam(false)}
                  className="flex-1 py-3 rounded-xl font-extrabold text-sm bg-emerald-600 text-white disabled:opacity-60"
                >
                  {submitting ? 'Grading…' : 'Submit Now'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── STAGE 3: RESULTS ────────────────────────────────────────────────────────
  if (stage === 'results' && result) {
    const pct = result.maxScore > 0 ? result.jambScore / result.maxScore : 0;
    const radius = 58;
    const circ = 2 * Math.PI * radius;
    const dashOffset = circ * (1 - Math.min(1, Math.max(0, pct)));
    const ringColor =
      result.jambScore >= 280
        ? '#10B981'
        : result.jambScore >= 220
          ? '#2563EB'
          : result.jambScore >= 180
            ? '#F59E0B'
            : '#EF4444';
    const wrongCount = result.total - result.correct;

    return (
      <div className="page px-4 pt-6">
        {/* Hero Score Ring */}
        <div
          className="rounded-3xl p-6 text-center mb-5 shadow-sm"
          style={{ background: 'var(--tg-bg)', border: '1px solid rgba(0,0,0,0.07)' }}
        >
          <span className="inline-block px-3 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 mb-3">
            🎓 JAMB {result.mode === 'full' ? 'Full UTME' : 'Quick Mock'} Result
          </span>

          <div className="relative w-36 h-36 mx-auto my-2 flex items-center justify-center">
            <svg className="w-36 h-36 -rotate-90" viewBox="0 0 140 140">
              <circle cx="70" cy="70" r={radius} fill="none" stroke="rgba(0,0,0,0.08)" strokeWidth="12" />
              <circle
                cx="70"
                cy="70"
                r={radius}
                fill="none"
                stroke={ringColor}
                strokeWidth="12"
                strokeLinecap="round"
                strokeDasharray={circ}
                strokeDashoffset={dashOffset}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-4xl font-extrabold leading-none" style={{ color: ringColor }}>
                {result.jambScore}
              </span>
              <span className="text-xs font-bold text-[var(--tg-hint)] mt-1">/ {result.maxScore}</span>
            </div>
          </div>

          <p className="text-base font-extrabold text-[var(--tg-text)] mt-1">{result.grade}</p>
          <p className="text-xs text-[var(--tg-hint)] mt-1">
            {result.correct}/{result.total} correct ({result.accuracy}%) · Time: {formatDuration(result.durationSecs)}
          </p>
        </div>

        {/* Subject Breakdown */}
        <p className="text-xs font-semibold text-[var(--tg-hint)] uppercase tracking-wider mb-2.5">
          Subject Breakdown (/100 each)
        </p>
        <div className="flex flex-col gap-2.5 mb-5">
          {result.subjects.map((sub) => {
            const barColor =
              sub.jambScore >= 70 ? '#10B981' : sub.jambScore >= 50 ? '#3B82F6' : '#EF4444';
            return (
              <div
                key={sub.subject}
                className="rounded-2xl p-3.5"
                style={{ background: 'var(--tg-bg)', border: '1px solid rgba(0,0,0,0.07)' }}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="text-sm font-bold text-[var(--tg-text)]">
                    {SUBJECT_ICONS[sub.subject] || '📚'} {sub.label}
                  </span>
                  <span className="text-sm font-extrabold" style={{ color: barColor }}>
                    {sub.jambScore}/100
                  </span>
                </div>
                <div className="h-2 rounded-full bg-gray-100 overflow-hidden mb-1.5">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${sub.jambScore}%`, background: barColor }}
                  />
                </div>
                <p className="text-[11px] text-[var(--tg-hint)]">
                  {sub.correct} correct · {sub.answered}/{sub.total} answered
                </p>
              </div>
            );
          })}
        </div>

        {/* Weak Topics */}
        {result.weakTopics.length > 0 && (
          <div
            className="rounded-2xl p-4 mb-5"
            style={{ background: '#FFFBEB', border: '1px solid #FDE68A' }}
          >
            <p className="text-xs font-extrabold uppercase tracking-wider text-amber-800 mb-2">
              🎯 Topics to Revise Next
            </p>
            <div className="flex flex-col gap-1.5 mb-3">
              {result.weakTopics.map((wt) => (
                <div key={`${wt.subject}-${wt.topic}`} className="flex items-center justify-between text-xs">
                  <span className="text-amber-950 font-medium truncate pr-2">
                    {wt.topic}{' '}
                    <span className="text-amber-700">({SUBJECT_LABELS[wt.subject] || wt.subject})</span>
                  </span>
                  <span className="font-bold text-red-600 flex-shrink-0">
                    {wt.wrong}/{wt.total} missed
                  </span>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={() => nav('/practice?mode=drill')}
              className="w-full py-2 rounded-xl bg-amber-500 text-white text-xs font-bold"
            >
              🎯 Practice Weak Topics in Drill Mode →
            </button>
          </div>
        )}

        {/* Review & Retry Actions */}
        <div className="flex flex-col gap-2.5">
          {wrongCount > 0 && (
            <button
              type="button"
              onClick={() => {
                setReviewFilter('wrong');
                setReviewSubject('all');
                setReviewIdx(0);
                setStage('review');
              }}
              className="w-full py-3.5 rounded-2xl font-extrabold text-sm text-white bg-blue-600 shadow-sm"
            >
              📖 Review Wrong & Skipped ({wrongCount})
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setReviewFilter('all');
              setReviewSubject('all');
              setReviewIdx(0);
              setStage('review');
            }}
            className="w-full py-3 rounded-2xl font-bold text-sm bg-white border border-gray-200 text-[var(--tg-text)]"
          >
            📋 Review All {result.total} Questions
          </button>
          <button
            type="button"
            onClick={() => {
              setStage('setup');
              setResult(null);
            }}
            className="w-full py-3 rounded-2xl font-bold text-sm bg-gray-100 text-[var(--tg-text)]"
          >
            🔄 Take Another JAMB Mock
          </button>
        </div>
      </div>
    );
  }

  // ── STAGE 4: ANSWER REVIEW ──────────────────────────────────────────────────
  if (stage === 'review' && result) {
    const safeIdx = Math.min(reviewIdx, Math.max(0, filteredReview.length - 1));
    const current = filteredReview[safeIdx];
    const wrongCount = allReviewItems.filter((i) => !i.isCorrect).length;
    const skippedCount = allReviewItems.filter((i) => i.selected === '').length;

    return (
      <div className="page px-4 pt-5">
        <div className="flex items-center justify-between mb-3">
          <button
            type="button"
            onClick={() => setStage('results')}
            className="text-sm font-bold text-[var(--tg-link)]"
          >
            ← Back to Score ({result.jambScore}/{result.maxScore})
          </button>
          <span className="text-xs font-semibold text-[var(--tg-hint)]">
            {filteredReview.length > 0 ? `${safeIdx + 1} / ${filteredReview.length}` : '0 items'}
          </span>
        </div>

        {/* Status filters */}
        <div className="flex gap-2 mb-2.5">
          {([
            ['wrong', `Wrong (${wrongCount})`],
            ['skipped', `Skipped (${skippedCount})`],
            ['all', `All (${allReviewItems.length})`],
          ] as [ReviewFilter, string][]).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => { setReviewFilter(key); setReviewIdx(0); }}
              className={`flex-1 py-2 rounded-xl text-xs font-bold transition-colors ${
                reviewFilter === key
                  ? 'bg-blue-600 text-white'
                  : 'bg-white border border-gray-200 text-[var(--tg-text)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Subject filters */}
        <div className="flex gap-1.5 overflow-x-auto pb-2 mb-3">
          <button
            type="button"
            onClick={() => { setReviewSubject('all'); setReviewIdx(0); }}
            className={`px-3 py-1 rounded-full text-xs font-bold flex-shrink-0 ${
              reviewSubject === 'all' ? 'bg-slate-900 text-white' : 'bg-white border border-gray-200 text-[var(--tg-text)]'
            }`}
          >
            All Subjects
          </button>
          {sections.map((sec) => (
            <button
              key={sec.subject}
              type="button"
              onClick={() => { setReviewSubject(sec.subject); setReviewIdx(0); }}
              className={`px-3 py-1 rounded-full text-xs font-bold flex-shrink-0 ${
                reviewSubject === sec.subject
                  ? 'bg-slate-900 text-white'
                  : 'bg-white border border-gray-200 text-[var(--tg-text)]'
              }`}
            >
              {shortCode(sec.subject)}
            </button>
          ))}
        </div>

        {!current ? (
          <div className="rounded-2xl p-8 text-center bg-white border border-gray-100 mt-4">
            <p className="text-3xl mb-2">🎉</p>
            <p className="font-bold text-sm text-[var(--tg-text)]">No questions match this filter</p>
            <p className="text-xs text-[var(--tg-hint)] mt-1">Try switching the filter or subject above.</p>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-blue-700 bg-blue-50 px-2.5 py-0.5 rounded-full">
                  {current.sectionLabel} · Q{current.numInSection}
                </span>
                <span
                  className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                    current.isCorrect
                      ? 'bg-emerald-100 text-emerald-700'
                      : current.selected === ''
                        ? 'bg-gray-100 text-gray-600'
                        : 'bg-red-100 text-red-700'
                  }`}
                >
                  {current.isCorrect ? '✓ Correct' : current.selected === '' ? '— Skipped' : `✗ Picked ${current.selected}`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => toggleBookmark(current.question.id)}
                className={`text-xs font-bold px-2.5 py-1 rounded-full border ${
                  bookmarked.has(current.question.id)
                    ? 'bg-pink-50 text-pink-700 border-pink-200'
                    : 'bg-white text-[var(--tg-hint)] border-gray-200'
                }`}
              >
                {bookmarked.has(current.question.id) ? '🔖 Saved' : '🔖 Save'}
              </button>
            </div>

            <QuestionCard
              question={current.question}
              qNum={safeIdx + 1}
              total={filteredReview.length}
              selected={current.selected}
              revealed={true}
              disabled={true}
            />

            <div className="flex gap-2 mt-4">
              <button
                type="button"
                disabled={safeIdx === 0}
                onClick={() => { haptic('light'); setReviewIdx((i) => Math.max(0, i - 1)); }}
                className="flex-1 py-3 rounded-xl font-bold text-sm bg-white border border-gray-200 text-[var(--tg-text)] disabled:opacity-40"
              >
                ← Previous
              </button>
              <button
                type="button"
                disabled={safeIdx + 1 >= filteredReview.length}
                onClick={() => { haptic('light'); setReviewIdx((i) => Math.min(filteredReview.length - 1, i + 1)); }}
                className="flex-1 py-3 rounded-xl font-bold text-sm bg-blue-600 text-white disabled:opacity-40"
              >
                Next →
              </button>
            </div>
          </>
        )}
      </div>
    );
  }

  return <LoadingScreen />;
}

function ModeCard({
  active,
  title,
  badge,
  meta,
  desc,
  onClick,
}: {
  active: boolean;
  title: string;
  badge: string;
  meta: string;
  desc: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-2xl p-3.5 text-left border-2 transition-all ${
        active
          ? 'border-emerald-600 bg-emerald-50/70 shadow-sm'
          : 'border-gray-200 bg-white'
      }`}
    >
      <div className="flex items-center justify-between mb-1">
        <span className="font-extrabold text-sm text-[var(--tg-text)]">{title}</span>
        <span
          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
            active ? 'bg-emerald-600 text-white' : 'bg-gray-100 text-gray-600'
          }`}
        >
          {badge}
        </span>
      </div>
      <p className="text-xs font-bold text-emerald-700">{meta}</p>
      <p className="text-[11px] text-[var(--tg-hint)] mt-0.5">{desc}</p>
    </button>
  );
}

function FeatureRow({ icon, title, desc }: { icon: string; title: string; desc: string }) {
  return (
    <div className="flex items-start gap-3">
      <span className="text-xl flex-shrink-0 mt-0.5">{icon}</span>
      <div>
        <p className="text-sm font-bold text-[var(--tg-text)]">{title}</p>
        <p className="text-xs text-[var(--tg-hint)] leading-relaxed">{desc}</p>
      </div>
    </div>
  );
}
