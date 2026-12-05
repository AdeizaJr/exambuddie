import React, { useState, useEffect, useCallback } from "react";
import { Link } from "react-router";
import {
  CheckCircle2,
  Ban,
  Sparkles,
  MessageSquare,
  RefreshCw,
  User as UserIcon,
  Underline,
  ExternalLink,
} from "lucide-react";
import {
  getFlags,
  resolveFlag,
  toggleQuestionActive,
  generateExplanation,
  invalidateCache,
} from "../api";
import type { Flag } from "../types";
import Spinner from "../components/Spinner";
import QuickDMModal from "../components/QuickDMModal";
import { useToast } from "../components/ToastContext";

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString("en-NG", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

interface FlagCardProps {
  flag: Flag;
  onResolved: () => void;
  onReplyDM: (flag: Flag) => void;
}

function FlagCard({ flag, onResolved, onReplyDM }: FlagCardProps) {
  const { toast, confirm } = useToast();
  const isUnderline = flag.reason === "wrong_underline";
  const [explanation, setExplanation] = useState(flag.explanation || "");
  const [questionText, setQuestionText] = useState(flag.question_text || "");
  const [saving, setSaving] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [deactivating, setDeactivating] = useState(false);

  async function handleGenerate() {
    setGenerating(true);
    try {
      const { explanation: generated } = await generateExplanation(flag.question_id);
      setExplanation(generated);
      toast("AI explanation generated — review and save", "info");
    } catch (e: unknown) {
      toast(e instanceof Error ? e.message : "Failed to generate explanation", "error");
    } finally {
      setGenerating(false);
    }
  }

  async function handleSaveAndResolve() {
    setSaving(true);
    try {
      if (isUnderline) {
        await resolveFlag(flag.id, undefined, questionText);
      } else {
        await resolveFlag(flag.id, explanation);
      }
      toast(`Flag on Q#${flag.question_id} resolved`);
      onResolved();
    } catch (e: unknown) {
      toast(e instanceof Error ? e.message : "Failed to resolve", "error");
      setSaving(false);
    }
  }

  async function handleResolveOnly() {
    setSaving(true);
    try {
      await resolveFlag(flag.id);
      toast(`Flag on Q#${flag.question_id} resolved`);
      onResolved();
    } catch (e: unknown) {
      toast(e instanceof Error ? e.message : "Failed to resolve", "error");
      setSaving(false);
    }
  }

  async function handleDeactivate() {
    const ok = await confirm({
      title: `Deactivate Q#${flag.question_id}?`,
      message: "This question will be hidden from students until reactivated, and the flag will be marked resolved.",
      confirmLabel: "Deactivate & Resolve",
      danger: true,
    });
    if (!ok) return;
    setDeactivating(true);
    try {
      await toggleQuestionActive(flag.question_id, false);
      await resolveFlag(flag.id);
      toast(`Question #${flag.question_id} deactivated and flag resolved`);
      onResolved();
    } catch (e: unknown) {
      toast(e instanceof Error ? e.message : "Failed to deactivate", "error");
      setDeactivating(false);
    }
  }

  return (
    <div className={`space-y-4 rounded-xl border bg-surface p-5 ${isUnderline ? "border-blue-500/30" : "border-border"}`}>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        <div className="min-w-0 flex-1">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="rounded border border-border bg-surface2 px-2 py-0.5 text-xs font-medium text-muted">
              {flag.subject}
            </span>
            <span className="text-xs text-muted">
              Correct: <strong className="text-white">{flag.correct_option}</strong>
            </span>
            <span className="font-mono text-xs text-muted">Q#{flag.question_id}</span>
            {flag.resolved && (
              <span className="inline-flex items-center gap-1 rounded border border-green-500/30 bg-green-500/10 px-2 py-0.5 text-xs font-medium text-green-400">
                <CheckCircle2 size={12} />
                Resolved
              </span>
            )}
            {isUnderline && (
              <span className="inline-flex items-center gap-1 rounded border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 text-xs font-medium text-blue-400">
                <Underline size={12} />
                Wrong Underline
              </span>
            )}
            {flag.user_first_name && (
              flag.user_telegram_id ? (
                <Link
                  to={`/users?q=${flag.user_telegram_id}`}
                  className="inline-flex items-center gap-1 rounded border border-border bg-surface2 px-2 py-0.5 text-xs text-muted transition-colors hover:border-accent/40 hover:text-white"
                >
                  <UserIcon size={11} />
                  {flag.user_first_name}
                  <span className="font-mono text-[10px] opacity-60">#{flag.user_telegram_id}</span>
                  <ExternalLink size={10} className="opacity-60" />
                </Link>
              ) : (
                <span className="inline-flex items-center gap-1 rounded border border-border bg-surface2 px-2 py-0.5 text-xs text-muted">
                  <UserIcon size={11} />
                  {flag.user_first_name}
                </span>
              )
            )}
          </div>
          <p className="text-sm leading-relaxed text-white">{flag.question_text}</p>
        </div>
        <div className="text-xs text-muted sm:whitespace-nowrap">{formatDate(flag.flagged_at)}</div>
      </div>

      {flag.reason && !isUnderline && (
        <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-2">
          <p className="text-xs text-amber-400">
            <strong>Flag reason:</strong> {flag.reason}
          </p>
          {flag.note && (
            <p className="mt-1 whitespace-pre-wrap break-words text-xs text-amber-200">
              <strong>Student&apos;s note:</strong> {flag.note}
            </p>
          )}
        </div>
      )}

      {isUnderline ? (
        <div>
          <label className="mb-2 block text-xs font-medium uppercase tracking-wider text-muted">
            Fix Question Text{" "}
            <span className="ml-1 normal-case text-blue-400">(use *word* for underlined word)</span>
          </label>
          <textarea
            rows={4}
            value={questionText}
            onChange={(e) => setQuestionText(e.target.value)}
            className="w-full resize-y rounded-lg border border-border bg-bg px-3 py-2 text-sm text-white focus:border-blue-500 focus:outline-none"
          />
        </div>
      ) : (
        <div>
          <div className="mb-2 flex items-center justify-between gap-2">
            <label className="block text-xs font-medium uppercase tracking-wider text-muted">
              Explanation {!flag.explanation && <span className="ml-1 text-red-400">(missing)</span>}
            </label>
            <button
              type="button"
              onClick={handleGenerate}
              disabled={generating || saving}
              className="inline-flex items-center gap-1.5 rounded-md border border-accent/30 bg-accent/10 px-2.5 py-1 text-xs font-medium text-accent transition-colors hover:bg-accent/20 disabled:opacity-50"
            >
              {generating ? <Spinner size="sm" /> : <Sparkles size={12} />}
              {generating ? "Generating…" : "AI Generate"}
            </button>
          </div>
          <textarea
            rows={4}
            value={explanation}
            onChange={(e) => setExplanation(e.target.value)}
            className="w-full resize-y rounded-lg border border-border bg-bg px-3 py-2 text-sm text-white focus:border-accent focus:outline-none"
            placeholder="Write or update the explanation for this question..."
          />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          {flag.user_telegram_id && (
            <button
              type="button"
              onClick={() => onReplyDM(flag)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface2 px-3 py-2 text-xs font-medium text-muted transition-colors hover:border-accent/40 hover:text-white"
            >
              <MessageSquare size={13} />
              Reply to {flag.user_first_name || "Student"}
            </button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            onClick={handleDeactivate}
            disabled={saving || deactivating}
            className="flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-400 transition-colors hover:bg-red-500/20 disabled:opacity-50"
          >
            {deactivating ? <Spinner size="sm" /> : <Ban size={14} />}
            Deactivate
          </button>
          <button
            onClick={handleResolveOnly}
            disabled={saving || deactivating}
            className="rounded-lg border border-border bg-surface2 px-3 py-2 text-sm text-white transition-colors hover:bg-border disabled:opacity-50"
          >
            Resolve Only
          </button>
          <button
            onClick={handleSaveAndResolve}
            disabled={saving || deactivating}
            className="flex items-center gap-2 rounded-lg bg-accent-dark px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-deep disabled:opacity-50"
          >
            {saving && <Spinner size="sm" />}
            {isUnderline ? "Fix & Resolve" : "Save & Resolve"}
          </button>
        </div>
      </div>
    </div>
  );
}

interface FlagsProps {
  onFlagsResolved?: () => void;
}

type StatusFilter = "unresolved" | "resolved" | "all";

const STATUS_TABS: { value: StatusFilter; label: string }[] = [
  { value: "unresolved", label: "Unresolved" },
  { value: "resolved", label: "Resolved" },
  { value: "all", label: "All" },
];

export default function Flags({ onFlagsResolved }: FlagsProps) {
  const [status, setStatus] = useState<StatusFilter>("unresolved");
  const [flags, setFlags] = useState<Flag[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dmFlag, setDmFlag] = useState<Flag | null>(null);

  const load = useCallback(async (force = false) => {
    if (force) {
      setRefreshing(true);
      invalidateCache("/flags");
    } else {
      setLoading(true);
    }
    try {
      const data = await getFlags(status);
      setFlags(data);
      setError(null);
      if (force) onFlagsResolved?.();
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to load flags");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [status, onFlagsResolved]);

  const handleResolved = useCallback(() => {
    load(true);
  }, [load]);

  useEffect(() => {
    load();
  }, [load]);

  const emptyCopy =
    status === "resolved"
      ? { title: "No resolved flags yet", body: "Flags will show up here once resolved." }
      : status === "all"
        ? { title: "No flags", body: "No explanations have been flagged." }
        : { title: "No pending flags", body: "All flagged explanations have been resolved" };

  return (
    <div className="space-y-5 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-white">Flagged Explanations</h1>
          <p className="mt-0.5 text-sm text-muted">
            {flags.length > 0
              ? `${flags.length} ${status === "all" ? "" : status + " "}flag${flags.length === 1 ? "" : "s"}`
              : "All clear"}
          </p>
        </div>
        <button
          onClick={() => load(true)}
          disabled={refreshing}
          className="flex shrink-0 items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs font-medium text-muted transition-colors hover:border-accent/50 hover:text-white disabled:opacity-50"
        >
          <RefreshCw size={13} className={refreshing ? "animate-spin" : ""} />
          Refresh
        </button>
      </div>

      <div className="flex w-fit gap-1.5 rounded-lg border border-border bg-surface2 p-1">
        {STATUS_TABS.map((tab) => (
          <button
            key={tab.value}
            onClick={() => setStatus(tab.value)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              status === tab.value ? "bg-accent-dark text-white" : "text-muted hover:text-white"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <Spinner size="lg" />
        </div>
      ) : error ? (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-red-400">
          {error}
        </div>
      ) : flags.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface p-12 text-center">
          <CheckCircle2 size={36} className="mx-auto mb-3 text-success" />
          <p className="font-medium text-white">{emptyCopy.title}</p>
          <p className="mt-1 text-sm text-muted">{emptyCopy.body}</p>
        </div>
      ) : (
        <div className="space-y-4">
          {flags.map((flag) => (
            <FlagCard key={flag.id} flag={flag} onResolved={handleResolved} onReplyDM={setDmFlag} />
          ))}
        </div>
      )}

      {dmFlag && dmFlag.user_telegram_id && (
        <QuickDMModal
          telegramId={dmFlag.user_telegram_id}
          name={dmFlag.user_first_name || `User #${dmFlag.user_telegram_id}`}
          contextLabel={`Flagged Q#${dmFlag.question_id} · ${dmFlag.subject}`}
          presets={[
            `Thanks for flagging that ${dmFlag.subject} question — we've updated the explanation!`,
            `Thanks for the catch! We've fixed the wording on that ${dmFlag.subject} question.`,
            `We reviewed the ${dmFlag.subject} question you flagged and confirmed it's now fixed. Keep studying!`,
          ]}
          onClose={() => setDmFlag(null)}
        />
      )}
    </div>
  );
}
