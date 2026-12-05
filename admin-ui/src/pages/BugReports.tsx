import React, { useState, useEffect, useCallback } from "react";
import { Link } from "react-router";
import { CheckCircle2, Inbox, MessageSquare, ExternalLink, RefreshCw } from "lucide-react";
import { getBugReports, getBugReportPhotoUrl, setBugReportResolved, invalidateCache } from "../api";
import type { BugReport } from "../types";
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

function Screenshot({ reportId, index }: { reportId: number; index: number }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let objectUrl: string | null = null;
    let cancelled = false;
    getBugReportPhotoUrl(reportId, index)
      .then((u) => {
        objectUrl = u;
        if (cancelled) URL.revokeObjectURL(u);
        else setUrl(u);
      })
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [reportId, index]);

  const box = "flex h-28 w-28 items-center justify-center overflow-hidden rounded-lg border border-border bg-surface2";
  if (failed) return <div className={`${box} text-xs text-muted`}>Failed to load</div>;
  if (!url) return <div className={box}><Spinner size="sm" /></div>;
  return (
    <a href={url} target="_blank" rel="noreferrer" className={`${box} transition-opacity hover:opacity-80`}>
      <img src={url} alt={`Screenshot ${index + 1}`} className="h-full w-full object-cover" />
    </a>
  );
}

interface BugCardProps {
  report: BugReport;
  onToggled: (id: number) => void;
  onReplyDM: (report: BugReport) => void;
}

function BugCard({ report, onToggled, onReplyDM }: BugCardProps) {
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);

  async function handleToggle() {
    setSaving(true);
    try {
      await setBugReportResolved(report.id, !report.resolved);
      toast(report.resolved ? "Bug report reopened" : "Bug report marked resolved");
      onToggled(report.id);
    } catch (e: unknown) {
      toast(e instanceof Error ? e.message : "Failed to update", "error");
      setSaving(false);
    }
  }

  return (
    <div className="space-y-3 rounded-xl border border-border bg-surface p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-white">{report.name || "Unknown user"}</span>
          <Link
            to={`/users?q=${report.telegram_id}`}
            className="inline-flex items-center gap-1 rounded border border-border bg-surface2 px-2 py-0.5 font-mono text-xs text-muted transition-colors hover:border-accent/40 hover:text-white"
          >
            {report.telegram_id}
            <ExternalLink size={10} />
          </Link>
        </div>
        <span className="text-xs text-muted">{formatDate(report.created_at)}</span>
      </div>
      {report.message ? (
        <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-white">{report.message}</p>
      ) : (
        <p className="text-sm italic text-muted">No description, screenshot only</p>
      )}
      {report.photo_count > 0 && (
        <div className="flex flex-wrap gap-2">
          {Array.from({ length: report.photo_count }, (_, i) => (
            <Screenshot key={i} reportId={report.id} index={i} />
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={() => onReplyDM(report)}
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-surface2 px-3 py-2 text-xs font-medium text-muted transition-colors hover:border-accent/40 hover:text-white"
        >
          <MessageSquare size={13} />
          Reply via DM
        </button>
        <button
          onClick={handleToggle}
          disabled={saving}
          className="flex items-center gap-2 rounded-lg border border-border bg-surface2 px-3 py-2 text-sm text-white transition-colors hover:bg-border disabled:opacity-50"
        >
          {saving && <Spinner size="sm" />}
          {report.resolved ? "Reopen" : "Mark resolved"}
        </button>
      </div>
    </div>
  );
}

interface BugReportsProps {
  onChanged?: () => void;
}

export default function BugReports({ onChanged }: BugReportsProps) {
  const [showResolved, setShowResolved] = useState(false);
  const [reports, setReports] = useState<BugReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dmReport, setDmReport] = useState<BugReport | null>(null);

  const load = useCallback(async (force = false) => {
    if (force) {
      setRefreshing(true);
      invalidateCache("/bug-reports");
    } else {
      setLoading(true);
    }
    try {
      const data = await getBugReports(showResolved);
      setReports(data);
      setError(null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to load bug reports");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [showResolved]);

  const handleToggled = useCallback(
    (id: number) => {
      setReports((prev) => prev.filter((r) => r.id !== id));
      onChanged?.();
    },
    [onChanged]
  );

  function handleRefresh() {
    load(true);
    onChanged?.();
  }

  useEffect(() => {
    load();
  }, [load]);

  const tabClass = (active: boolean) =>
    `rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
      active ? "bg-accent-dark text-white" : "text-muted hover:text-white"
    }`;

  return (
    <div className="space-y-5 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-white">Bug Reports</h1>
          <p className="mt-0.5 text-sm text-muted">Sent by users from the bot&apos;s &ldquo;Report a Bug&rdquo; button</p>
        </div>
        <button
          onClick={handleRefresh}
          disabled={refreshing}
          className="flex shrink-0 items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs font-medium text-muted transition-colors hover:border-accent/50 hover:text-white disabled:opacity-50"
        >
          <RefreshCw size={13} className={refreshing ? "animate-spin" : ""} />
          Refresh
        </button>
      </div>

      <div className="flex w-fit gap-1 rounded-lg border border-border bg-surface2 p-1">
        <button className={tabClass(!showResolved)} onClick={() => setShowResolved(false)}>Open</button>
        <button className={tabClass(showResolved)} onClick={() => setShowResolved(true)}>Resolved</button>
      </div>

      {loading ? (
        <div className="flex items-center justify-center py-16">
          <Spinner size="lg" />
        </div>
      ) : error ? (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-red-400">
          {error}
        </div>
      ) : reports.length === 0 ? (
        <div className="rounded-xl border border-border bg-surface p-12 text-center">
          {showResolved ? (
            <Inbox size={36} className="mx-auto mb-3 text-muted" />
          ) : (
            <CheckCircle2 size={36} className="mx-auto mb-3 text-success" />
          )}
          <p className="font-medium text-white">{showResolved ? "No resolved reports yet" : "No open bug reports"}</p>
        </div>
      ) : (
        <div className="space-y-4">
          {reports.map((report) => (
            <BugCard key={report.id} report={report} onToggled={handleToggled} onReplyDM={setDmReport} />
          ))}
        </div>
      )}

      {dmReport && (
        <QuickDMModal
          telegramId={Number(dmReport.telegram_id)}
          name={dmReport.name || `User #${dmReport.telegram_id}`}
          contextLabel={`Bug report #${dmReport.id}`}
          presets={[
            "Thanks for reporting this bug! We've pushed a fix — please try again and let us know.",
            "We saw your bug report and are looking into it right now. Could you share a bit more detail?",
            "Fixed! Thanks for helping make ExamBuddie better.",
          ]}
          onClose={() => setDmReport(null)}
        />
      )}
    </div>
  );
}
