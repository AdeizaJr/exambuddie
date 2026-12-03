import { useState, useEffect, useCallback } from 'react';
import { useSearchParams } from 'react-router';
import { api } from '../api';
import { haptic } from '../telegram';
import type { User, Question } from '../types';
import SubjectPicker, { SUBJECT_LABELS } from '../components/SubjectPicker';
import QuestionCard from '../components/QuestionCard';
import Timer from '../components/Timer';
import LoadingScreen from '../components/LoadingScreen';

type Stage = 'subject' | 'examtype' | 'timer' | 'topic' | 'question' | 'revealed' | 'done';

const EXAM_TYPES = ['WAEC', 'JAMB', 'NECO'];
const TIMER_OPTIONS = [
  { label: '10s', secs: 10 },
  { label: '20s', secs: 20 },
  { label: '30s', secs: 30 },
  { label: 'No timer', secs: 0 },
];

function randomUUID() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export default function Practice() {
  const [searchParams] = useSearchParams();
  const isDrill = searchParams.get('mode') === 'drill';

  const [user, setUser] = useState<User | null>(null);
  const [stage, setStage] = useState<Stage>('subject');
  const [subject, setSubject] = useState('');
  const [examType, setExamType] = useState('');
  const [timerSecs, setTimerSecs] = useState(0);
  const [question, setQuestion] = useState<Question | null>(null);
  const [selected, setSelected] = useState('');
  const [usedIds, setUsedIds] = useState<number[]>([]);
  const [qNum, setQNum] = useState(1);
  const [correct, setCorrect] = useState(0);
  const [total, setTotal] = useState(0);
  const [sessionId] = useState(randomUUID);
  const [loading, setLoading] = useState(false);
  const [topic, setTopic] = useState<string | null>(null);
  const [topics, setTopics] = useState<string[]>([]);
  const [weakTopics, setWeakTopics] = useState<{ topic: string; accuracy: number }[]>([]);
  const [drillTopic, setDrillTopic] = useState('');
  const [drillQuestions, setDrillQuestions] = useState<Question[]>([]);
  const [drillIndex, setDrillIndex] = useState(0);
  const [bookmarked, setBookmarked] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // Why we had to stop, e.g. the free limit is used up. Replaces the question.
  const [notice, setNotice] = useState('');

  useEffect(() => {
    api.getMe().then(setUser).catch(() => {});
  }, []);

  function showError(e: unknown) {
    haptic('error');
    setNotice(e instanceof Error ? e.message : 'Something went wrong. Please try again.');
  }

  // Sends the answer ('' = timed out) and merges the server's correct option and
  // explanation into the question, which arrived without them. Returns whether it was right,
  // or null if it couldn't be graded, so it must not be scored.
  async function gradeAnswer(q: Question, opt: string): Promise<boolean | null> {
    setSubmitting(true);
    try {
      const r = await api.submitAnswer({ questionId: q.id, selectedOption: opt || null, sessionId, timeTakenMs: 0 });
      setQuestion(cur => cur && cur.id === q.id
        ? { ...cur, correct_option: r.correct, explanation: r.explanation ?? undefined, explanation_html: r.explanation_html }
        : cur);
      return r.isCorrect;
    } catch (e) {
      showError(e);
      return null;
    } finally {
      setSubmitting(false);
    }
  }

  const handleTimerExpire = useCallback(() => {
    if (!question) return;
    haptic('error');
    setSelected('');
    gradeAnswer(question, '').then(graded => {
      if (graded === null) return;
      setTotal(t => t + 1);
      setUsedIds(ids => [...ids, question.id]);
      setStage('revealed');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [question]);

  async function loadQuestion(subj: string, et: string, t: string | null = topic) {
    setLoading(true);
    try {
      const q = await api.getQuestion({ subject: subj, examType: et, excludeIds: usedIds, topic: t });
      if (!q) {
        setStage('done');
        return;
      }
      setQuestion(q);
      setSelected('');
      setBookmarked(false);
      setStage('question');
    } catch (e) {
      showError(e);
    } finally {
      setLoading(false);
    }
  }

  async function handleSubject(s: string) {
    haptic('light');
    setSubject(s);
    setTopic(null);

    if (isDrill) {
      setLoading(true);
      try {
        const weak = await api.getWeakTopics(s);
        setWeakTopics(weak);
        if (weak.length === 0) {
          setNotice(
            `No weak topics detected in ${SUBJECT_LABELS[s] || s} yet. Answer a few questions in Practice mode first so we can spot your weak areas!`
          );
        }
      } catch (e) {
        showError(e);
      } finally {
        setLoading(false);
      }
      return;
    }

    const et = user?.plan === 'premium' ? examType : (user?.exam_type || 'WAEC');
    if (user?.plan !== 'premium') setExamType(et);

    if (user?.plan === 'premium' && !examType) {
      setStage('examtype');
      return;
    }

    // Fetch topics and show picker if any exist
    setLoading(true);
    try {
      const topicList = await api.getTopics(s, et);
      if (topicList.length > 0) {
        setTopics(topicList);
        setStage('topic');
      } else {
        await loadQuestion(s, et, null);
      }
    } catch (e) {
      showError(e);
    } finally {
      setLoading(false);
    }
  }

  async function handleExamType(et: string) {
    haptic('light');
    setExamType(et);
    setLoading(true);
    try {
      const topicList = await api.getTopics(subject, et);
      if (topicList.length > 0) { setTopics(topicList); setStage('topic'); }
      else { setStage('timer'); }
    } catch (e) {
      showError(e);
    } finally {
      setLoading(false);
    }
  }

  function handleTopic(t: string | null) {
    haptic('light');
    setTopic(t);
    if (user?.plan === 'premium') { setStage('timer'); }
    else { loadQuestion(subject, examType || user?.exam_type || 'WAEC', t); }
  }

  function handleTimer(secs: number) {
    haptic('light');
    setTimerSecs(secs);
    loadQuestion(subject, examType, topic);
  }

  async function handleAnswer(opt: string) {
    if (stage !== 'question' || !question || submitting) return;
    setSelected(opt);
    const isCorrect = await gradeAnswer(question, opt);
    if (isCorrect === null) return;
    haptic(isCorrect ? 'success' : 'error');
    if (isCorrect) setCorrect(c => c + 1);
    setTotal(t => t + 1);
    setUsedIds(ids => [...ids, question.id]);
    setStage('revealed');
  }

  // Skip without answering — bookmarks the question for later review and moves on.
  // Builds excludeIds explicitly rather than reading `usedIds` state right after
  // setUsedIds(), since that update hasn't flushed yet and the API call would miss
  // the just-skipped id, letting it reappear on the very next fetch.
  async function handleSkip() {
    if (!question) return;
    haptic('light');
    api.addBookmark(question.id).catch(() => {});
    setQNum(n => n + 1);

    if (isDrill && drillQuestions.length > 0) {
      const next = drillIndex + 1;
      if (next >= drillQuestions.length) { setStage('done'); return; }
      setDrillIndex(next);
      setQuestion(drillQuestions[next]);
      setSelected('');
      setStage('question');
      return;
    }

    const newUsedIds = [...usedIds, question.id];
    setUsedIds(newUsedIds);
    setLoading(true);
    try {
      const q = await api.getQuestion({ subject, examType, excludeIds: newUsedIds, topic });
      if (!q) { setStage('done'); return; }
      setQuestion(q);
      setSelected('');
      setBookmarked(false);
      setStage('question');
    } catch (e) {
      showError(e);
    } finally {
      setLoading(false);
    }
  }

  function handleNext() {
    haptic('light');
    setQNum(n => n + 1);
    if (isDrill && drillQuestions.length > 0) {
      const next = drillIndex + 1;
      if (next >= drillQuestions.length) { setStage('done'); return; }
      setDrillIndex(next);
      setQuestion(drillQuestions[next]);
      setSelected('');
      setStage('question');
    } else {
      loadQuestion(subject, examType);
    }
  }

  async function handleDrillTopic(topic: string) {
    haptic('light');
    setDrillTopic(topic);
    setLoading(true);
    try {
      const qs = await api.getDrillQuestions(subject, topic);
      if (!qs.length) {
        setDrillTopic('');
        setNotice(`No drill questions found for "${topic}" right now. Try another topic or Practise mode.`);
        return;
      }
      setDrillQuestions(qs);
      setDrillIndex(0);
      setQuestion(qs[0]);
      setStage('question');
    } catch (e) {
      setDrillTopic('');
      showError(e);
    } finally { setLoading(false); }
  }

  if (!user) return <LoadingScreen />;
  if (loading) return <LoadingScreen message="Getting question..." />;

  // ── Stopped, e.g. free limit used up ────────────────────────────────────────
  if (notice) {
    return (
      <div className="page px-4 pt-10 flex flex-col items-center text-center">
        <span className="text-6xl mb-4">⏳</span>
        <p className="text-[var(--tg-text)] mb-6 max-w-xs">{notice}</p>
        {total > 0 && (
          <p className="text-sm text-[var(--tg-hint)] mb-6">This session: {correct} of {total} correct</p>
        )}
        <button
          onClick={() => window.location.reload()}
          className="px-5 py-2.5 bg-blue-600 text-white text-sm font-semibold rounded-full"
        >
          Start again
        </button>
      </div>
    );
  }

  // ── Drill paywall (same rule as /drill in the bot) ──────────────────────────
  if (isDrill && user.plan !== 'premium') {
    return (
      <div className="page px-4 pt-10 flex flex-col items-center text-center">
        <span className="text-6xl mb-4">🎯</span>
        <h1 className="text-xl font-bold mb-2">Topic Drill</h1>
        <p className="text-[var(--tg-hint)] mb-6 max-w-xs">
          💎 Drills are a Premium feature. They give you questions on your weakest topics.
        </p>
        <p className="text-xs text-[var(--tg-hint)]">Upgrade via /subscribe in the bot</p>
      </div>
    );
  }

  // ── Drill topic picker ──────────────────────────────────────────────────────
  if (isDrill && stage === 'subject' && subject && weakTopics.length > 0 && !drillTopic) {
    return (
      <div className="page px-4 pt-6">
        <h1 className="text-lg font-bold mb-1">🎯 Topic Drill</h1>
        <p className="text-sm text-[var(--tg-hint)] mb-5">Your weakest topics in {SUBJECT_LABELS[subject] || subject}</p>
        <div className="flex flex-col gap-3">
          {weakTopics.map(t => (
            <button key={t.topic} onClick={() => handleDrillTopic(t.topic)}
              className="flex items-center justify-between p-4 bg-white/70 rounded-2xl border border-gray-100 shadow-sm">
              <span className="text-sm font-medium">{t.topic}</span>
              <span className={`text-xs font-bold px-2 py-1 rounded-full ${t.accuracy < 40 ? 'bg-red-100 text-red-600' : 'bg-orange-100 text-orange-600'}`}>
                {t.accuracy}%
              </span>
            </button>
          ))}
        </div>
      </div>
    );
  }

  // ── Subject picker ──────────────────────────────────────────────────────────
  if (stage === 'subject') {
    return (
      <div className="page px-4 pt-6">
        <h1 className="text-lg font-bold mb-1">{isDrill ? '🎯 Topic Drill' : '📚 Practice'}</h1>
        <p className="text-sm text-[var(--tg-hint)] mb-5">Choose a subject to start</p>
        <SubjectPicker subjects={user.subjects} onSelect={handleSubject} />
      </div>
    );
  }

  // ── Exam type picker ────────────────────────────────────────────────────────
  if (stage === 'examtype') {
    return (
      <div className="page px-4 pt-6">
        <h1 className="text-lg font-bold mb-1">🎓 Exam Type</h1>
        <p className="text-sm text-[var(--tg-hint)] mb-5">Which exam are you preparing for?</p>
        <div className="flex flex-col gap-3">
          {EXAM_TYPES.map(et => (
            <button key={et} onClick={() => handleExamType(et)}
              className="flex items-center gap-4 p-4 bg-white/70 rounded-2xl border border-gray-100 shadow-sm text-left">
              <span className="text-2xl">{et === 'WAEC' ? '🏫' : et === 'JAMB' ? '🎓' : '📝'}</span>
              <div>
                <p className="font-semibold">{et}</p>
                <p className="text-xs text-[var(--tg-hint)]">
                  {et === 'WAEC' ? 'West African Examinations Council' : et === 'JAMB' ? 'Joint Admissions Board' : 'National Examinations Council'}
                </p>
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  }

  // ── Topic picker ─────────────────────────────────────────────────────────────
  if (stage === 'topic') {
    return (
      <div className="page px-4 pt-6">
        <h1 className="text-lg font-bold mb-1">🎯 Choose Topic</h1>
        <p className="text-sm text-[var(--tg-hint)] mb-5">
          {SUBJECT_LABELS[subject] || subject} — pick a topic or practise all
        </p>
        <div className="flex flex-col gap-3">
          <button
            onClick={() => handleTopic(null)}
            className="flex items-center gap-4 p-4 bg-white/70 rounded-2xl border-2 border-[var(--tg-button)] shadow-sm text-left"
          >
            <span className="text-2xl">📚</span>
            <div>
              <p className="font-semibold text-[var(--tg-button)]">All Topics</p>
              <p className="text-xs text-[var(--tg-hint)]">Mix of everything</p>
            </div>
          </button>
          {topics.map(t => (
            <button key={t} onClick={() => handleTopic(t)}
              className="flex items-center gap-4 p-4 bg-white/70 rounded-2xl border border-gray-100 shadow-sm text-left">
              <span className="text-2xl">🎯</span>
              <p className="font-medium text-sm">{t}</p>
            </button>
          ))}
        </div>
      </div>
    );
  }

  // ── Timer picker ────────────────────────────────────────────────────────────
  if (stage === 'timer') {
    return (
      <div className="page px-4 pt-6">
        <h1 className="text-lg font-bold mb-1">⏱️ Per-Question Timer</h1>
        <p className="text-sm text-[var(--tg-hint)] mb-5">How long per question?</p>
        <div className="grid grid-cols-2 gap-3">
          {TIMER_OPTIONS.map(opt => (
            <button key={opt.secs} onClick={() => handleTimer(opt.secs)}
              className="p-5 bg-white/70 rounded-2xl border border-gray-100 shadow-sm text-center">
              <p className="text-2xl font-bold text-[var(--tg-button)]">{opt.label}</p>
              {opt.secs > 0 && <p className="text-xs text-[var(--tg-hint)] mt-1">per question</p>}
            </button>
          ))}
        </div>
      </div>
    );
  }

  // ── Done ────────────────────────────────────────────────────────────────────
  if (stage === 'done') {
    const acc = total > 0 ? Math.round((correct / total) * 100) : 0;
    return (
      <div className="page px-4 pt-10 flex flex-col items-center text-center">
        <span className="text-6xl mb-4">{acc >= 70 ? '🏆' : acc >= 50 ? '👍' : '💪'}</span>
        <h1 className="text-2xl font-bold mb-2">Session Complete</h1>
        <p className="text-[var(--tg-hint)] mb-6">You answered {total} question{total !== 1 ? 's' : ''}</p>
        <div className="grid grid-cols-2 gap-4 w-full max-w-xs mb-8">
          <div className="bg-white/70 rounded-2xl p-4 border border-gray-100 text-center">
            <p className="text-2xl font-bold text-green-600">{correct}</p>
            <p className="text-xs text-[var(--tg-hint)]">Correct</p>
          </div>
          <div className="bg-white/70 rounded-2xl p-4 border border-gray-100 text-center">
            <p className="text-2xl font-bold text-[var(--tg-button)]">{acc}%</p>
            <p className="text-xs text-[var(--tg-hint)]">Accuracy</p>
          </div>
        </div>
        <button
          onClick={() => {
            setStage('subject');
            setSubject('');
            setExamType('');
            setUsedIds([]);
            setQNum(1);
            setCorrect(0);
            setTotal(0);
            setTopic(null);
            setTopics([]);
            setWeakTopics([]);
            setDrillTopic('');
            setDrillQuestions([]);
            setDrillIndex(0);
          }}
          className="w-full max-w-xs py-3 rounded-2xl font-bold text-[var(--tg-button-text)]"
          style={{ background: 'var(--tg-button)' }}>
          New Session
        </button>
      </div>
    );
  }

  // ── Active question ─────────────────────────────────────────────────────────
  return (
    <div className="page px-4 pt-4">
      {/* Timer bar — mounts per question, unmounts on reveal (auto-clears interval) */}
      {timerSecs > 0 && stage === 'question' && !submitting && (
        <div className="mb-4">
          <Timer
            key={question?.id}
            totalSecs={timerSecs}
            label="Time left:"
            onExpire={handleTimerExpire}
          />
        </div>
      )}

      {question && (
        <QuestionCard
          question={question}
          qNum={qNum}
          total="?"
          selected={selected}
          revealed={stage === 'revealed'}
          onSelect={handleAnswer}
          disabled={stage === 'revealed' || submitting}
        />
      )}

      {/* Skip — only before answering; after reveal, use the bookmark button instead */}
      {stage === 'question' && (
        <button onClick={handleSkip}
          className="mt-4 w-full py-3 rounded-2xl font-medium border border-gray-200 text-[var(--tg-hint)]">
          ⏭ Skip (save for review)
        </button>
      )}

      {/* Action row after reveal */}
      {stage === 'revealed' && (
        <div className="mt-4 flex gap-3">
          <button onClick={handleNext}
            className="flex-1 py-3 rounded-2xl font-bold text-[var(--tg-button-text)]"
            style={{ background: 'var(--tg-button)' }}>
            Next Question →
          </button>
          <button
            onClick={async () => {
              if (!question) return;
              haptic('selection');
              const next = !bookmarked;
              setBookmarked(next);
              try {
                if (next) await api.addBookmark(question.id);
                else await api.removeBookmark(question.id);
              } catch { setBookmarked(!next); }
            }}
            className="px-4 py-3 rounded-2xl font-medium border text-base transition-colors"
            style={bookmarked ? { background: '#FFF7ED', border: '1.5px solid #FB923C', color: '#EA580C' } : { border: '1.5px solid rgba(0,0,0,0.12)', color: 'var(--tg-hint)' }}
            title={bookmarked ? 'Remove bookmark' : 'Bookmark'}
            aria-label={bookmarked ? 'Remove bookmark' : 'Add bookmark'}
            aria-pressed={bookmarked}
          >
            {bookmarked ? '🔖' : '☆'}
          </button>
          <button onClick={() => setStage('done')}
            className="px-4 py-3 rounded-2xl font-medium border border-gray-200 text-[var(--tg-hint)]">
            Stop
          </button>
        </div>
      )}
    </div>
  );
}
