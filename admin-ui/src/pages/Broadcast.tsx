import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  broadcast,
  getScheduledBroadcasts,
  scheduleBroadcast,
  updateScheduledBroadcast,
  sendScheduledBroadcastNow,
  cancelScheduledBroadcast,
  getBroadcastTemplates,
  createBroadcastTemplate,
  deleteBroadcastTemplate,
  getStats,
  searchUsers,
  sendDM,
  getMessageHistory,
  MAX_DM_RECIPIENTS,
} from "../api";
import type { BroadcastTarget, UserSearchResult } from "../api";
import type {
  Stats,
  AdminMessage,
  ScheduledBroadcast,
  ScheduledBroadcastStatus,
  BroadcastTemplate,
  BroadcastCta,
} from "../types";
import Spinner from "../components/Spinner";
import Modal from "../components/Modal";
import { useToast } from "../components/ToastContext";

interface TargetOption {
  value: BroadcastTarget;
  label: string;
  description: string;
}

const TARGETS: TargetOption[] = [
  { value: "all", label: "All Users", description: "Every registered user" },
  { value: "waec", label: "WAEC Students", description: "Users preparing for WAEC" },
  { value: "jamb", label: "JAMB Students", description: "Users preparing for JAMB" },
  { value: "neco", label: "NECO Students", description: "Users preparing for NECO" },
  { value: "premium", label: "Premium Users", description: "Paying subscribers only" },
  { value: "free", label: "Free Users", description: "Non-paying users" },
  { value: "expired_premium", label: "Expired Premium", description: "Free users who previously paid" },
  { value: "inactive_7d", label: "Inactive (7+ days)", description: "Users who haven't practised in 7+ days" },
  { value: "no_exam_type", label: "Incomplete Onboarding", description: "Users without an exam type set" },
];

const CTA_OPTIONS: { value: BroadcastCta; label: string; description: string }[] = [
  { value: "none", label: "No Buttons", description: "Plain message only" },
  {
    value: "subscribe_passes",
    label: "Day Pass & Weekly Buttons",
    description: "Attaches ⚡ 24h Day Pass, 🗓️ Weekly, and 💎 All Plans",
  },
  {
    value: "subscribe_all",
    label: "Subscribe Button",
    description: "Attaches 💎 Subscribe / Upgrade to Premium",
  },
];

function formatTelegramPreviewHtml(raw: string): string {
  const escaped = raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return escaped
    .replace(/&lt;(\/?)(b|strong|i|em|code)&gt;/gi, "<$1$2>")
    .replace(
      /&lt;a\s+href=(?:&quot;|"|&#39;|')(https?:\/\/[^"'\s&<>]+)(?:&quot;|"|&#39;|')&gt;([\s\S]*?)&lt;\/a&gt;/gi,
      '<a href="$1" target="_blank" rel="noopener noreferrer" class="text-accent underline">$2</a>'
    )
    .replace(/\n/g, "<br />");
}

function TelegramPreview({ message, cta }: { message: string; cta: BroadcastCta }) {
  return (
    <div className="rounded-xl border border-border bg-surface p-4">
      <div className="rounded-lg bg-surface2 p-3 space-y-3">
        <p className="text-xs text-muted">ExamBuddie Bot · Telegram</p>
        <div
          className="text-sm leading-relaxed text-white break-words"
          dangerouslySetInnerHTML={{ __html: formatTelegramPreviewHtml(message) }}
        />
        {cta === "subscribe_passes" && (
          <div className="space-y-1.5 pt-1">
            <div className="grid grid-cols-2 gap-1.5">
              <div className="rounded border border-border bg-surface px-2 py-1.5 text-center text-xs text-white">
                ⚡ 24h Day Pass
              </div>
              <div className="rounded border border-border bg-surface px-2 py-1.5 text-center text-xs text-white">
                🗓️ Weekly (7d)
              </div>
            </div>
            <div className="rounded border border-border bg-surface px-2 py-1.5 text-center text-xs text-white">
              💎 See All Plans
            </div>
          </div>
        )}
        {cta === "subscribe_all" && (
          <div className="pt-1">
            <div className="rounded border border-border bg-surface px-2 py-1.5 text-center text-xs text-white">
              💎 Subscribe / Upgrade to Premium
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function estimateReach(target: BroadcastTarget, stats: Stats | null): number | null {
  if (!stats) return null;
  if (target === "all") return stats.total_users;
  if (target === "premium") return stats.premium_users;
  if (target === "free") return stats.total_users - stats.premium_users;
  return null; // can't estimate exam-type splits without extra data
}

function DirectMessage({ onSent }: { onSent: () => void }) {
  const { toast } = useToast();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<UserSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<UserSearchResult[]>([]);
  const [dmMessage, setDmMessage] = useState("");
  const [sending, setSending] = useState(false);
  const [sentCount, setSentCount] = useState<number | null>(null);
  const [failedNames, setFailedNames] = useState<string[]>([]);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const atLimit = selected.length >= MAX_DM_RECIPIENTS;

  function handleQueryChange(e: React.ChangeEvent<HTMLInputElement>) {
    const q = e.target.value;
    setQuery(q);
    setSentCount(null);
    setFailedNames([]);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (q.trim().length < 2) { setResults([]); return; }
    debounceRef.current = setTimeout(async () => {
      setSearching(true);
      try {
        const r = await searchUsers(q.trim());
        setResults(r);
      } catch { setResults([]); }
      finally { setSearching(false); }
    }, 300);
  }

  function addUser(u: UserSearchResult) {
    if (atLimit) return;
    setSelected((prev) => (prev.some((s) => s.telegram_id === u.telegram_id) ? prev : [...prev, u]));
    setQuery("");
    setResults([]);
  }

  function removeUser(telegramId: number) {
    setSelected((prev) => prev.filter((s) => s.telegram_id !== telegramId));
  }

  async function handleSend() {
    if (!selected.length || !dmMessage.trim()) return;
    setSending(true);
    try {
      const r = await sendDM(selected.map((s) => s.telegram_id), dmMessage.trim());
      // Number(): Postgres bigint ids can arrive as strings
      const failedIds = new Set(r.failed.map((f) => Number(f.telegram_id)));
      const stillFailed = selected.filter((s) => failedIds.has(Number(s.telegram_id)));
      setSentCount(r.sent);
      onSent();
      setFailedNames(stillFailed.map((s) => s.first_name));
      // Keep failed recipients + message so the admin can retry just those
      setSelected(stillFailed);
      if (!stillFailed.length) setDmMessage("");
      setQuery("");
      setResults([]);
    } catch (e: unknown) {
      toast(e instanceof Error ? e.message : "Failed to send", "error");
    } finally {
      setSending(false);
    }
  }

  const planBadge = (plan: string) =>
    plan === "premium"
      ? "text-accent border-accent/30 bg-accent/10"
      : "text-muted border-border bg-surface2";

  const visibleResults = results.filter((u) => !selected.some((s) => s.telegram_id === u.telegram_id));

  return (
    <div className="rounded-xl border border-border bg-surface p-5 space-y-4">
      <div>
        <h2 className="font-medium text-white">Direct Message</h2>
        <p className="text-xs text-muted mt-0.5">Send a message to up to {MAX_DM_RECIPIENTS} specific users</p>
      </div>

      {sentCount !== null && (
        <div className="rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-sm text-success">
          ✓ Sent to {sentCount} user{sentCount === 1 ? "" : "s"}!{" "}
          <button onClick={() => { setSentCount(null); setFailedNames([]); }} className="underline text-xs opacity-70 hover:opacity-100">
            Dismiss
          </button>
        </div>
      )}
      {failedNames.length > 0 && (
        <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-400">
          Failed to reach: {failedNames.join(", ")}. They are still selected, press send to retry.
        </div>
      )}

      {/* Selected recipients */}
      {selected.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selected.map((u) => (
            <span
              key={u.telegram_id}
              className="flex items-center gap-1 rounded-full border border-accent/30 bg-accent/10 py-0.5 pl-2.5 pr-1 text-xs text-white"
            >
              {u.first_name}
              {u.username && <span className="text-muted">@{u.username}</span>}
              <button
                onClick={() => removeUser(u.telegram_id)}
                aria-label={`Remove ${u.first_name}`}
                className="rounded-full px-1 text-muted hover:text-white"
              >
                ✕
              </button>
            </span>
          ))}
        </div>
      )}

      {/* User search */}
      <div className="relative">
        <input
          type="text"
          value={query}
          onChange={handleQueryChange}
          disabled={atLimit}
          placeholder={atLimit ? `Limit of ${MAX_DM_RECIPIENTS} users reached` : selected.length ? "Add another user..." : "Type a name or username..."}
          className="w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm text-white placeholder-muted focus:border-accent focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
        />
        {searching && (
          <div className="absolute right-3 top-1/2 -translate-y-1/2">
            <Spinner size="sm" />
          </div>
        )}
        {!atLimit && visibleResults.length > 0 && (
          <div className="absolute z-10 mt-1 w-full rounded-lg border border-border bg-surface shadow-lg">
            {visibleResults.map((u) => (
              <button
                key={u.telegram_id}
                onClick={() => addUser(u)}
                className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-surface2 first:rounded-t-lg last:rounded-b-lg"
              >
                <div>
                  <span className="font-medium text-white">{u.first_name}</span>
                  {u.username && <span className="ml-1.5 text-xs text-muted">@{u.username}</span>}
                  {u.exam_type && <span className="ml-1.5 text-xs text-muted">{u.exam_type}</span>}
                </div>
                <span className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${planBadge(u.plan)}`}>
                  {u.plan}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="text-xs text-muted">
        {selected.length}/{MAX_DM_RECIPIENTS} selected
      </p>

      {/* Message input — only show once at least one user selected */}
      {selected.length > 0 && (
        <>
          <textarea
            rows={5}
            value={dmMessage}
            onChange={(e) => setDmMessage(e.target.value)}
            placeholder="Write your message... (HTML supported: <b>bold</b>, <i>italic</i>)"
            className="w-full resize-y rounded-lg border border-border bg-bg px-3 py-2 text-sm text-white placeholder-muted focus:border-accent focus:outline-none"
          />
          <button
            onClick={handleSend}
            disabled={!dmMessage.trim() || sending}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-accent-dark py-2.5 text-sm font-medium text-white transition-colors hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-40"
          >
            {sending ? (
              <><Spinner size="sm" /> Sending...</>
            ) : selected.length === 1 ? (
              "Send Message"
            ) : (
              `Send to ${selected.length} users`
            )}
          </button>
        </>
      )}
    </div>
  );
}

type HistoryKind = "all" | "broadcast" | "dm";

const HISTORY_TABS: { value: HistoryKind; label: string }[] = [
  { value: "all", label: "All" },
  { value: "broadcast", label: "Broadcasts" },
  { value: "dm", label: "Direct Messages" },
];

function formatSentAt(d: string): string {
  return new Date(d).toLocaleString("en-NG", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

function MessageHistory({ refreshKey }: { refreshKey: number }) {
  const [kind, setKind] = useState<HistoryKind>("all");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<AdminMessage[]>([]);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Loading until the rows on screen belong to the current filters
  const queryKey = `${kind}|${search}|${page}|${refreshKey}`;
  const loading = loadedKey !== queryKey;

  useEffect(() => {
    getMessageHistory({ kind: kind === "all" ? undefined : kind, search: search || undefined, page })
      .then((r) => { setRows(r.data); setPages(Math.max(1, r.pages)); setTotal(r.total); })
      .catch(() => setRows([]))
      .finally(() => setLoadedKey(queryKey));
  }, [kind, search, page, refreshKey, queryKey]);

  function handleSearch(e: React.ChangeEvent<HTMLInputElement>) {
    const q = e.target.value;
    setSearchInput(q);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => { setSearch(q.trim()); setPage(1); }, 300);
  }

  return (
    <div className="rounded-xl border border-border bg-surface p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-medium text-white">Message History</h2>
          <p className="text-xs text-muted mt-0.5">Every broadcast and direct message sent from the admin panel</p>
        </div>
        <input
          type="text"
          value={searchInput}
          onChange={handleSearch}
          placeholder="Search message or recipient..."
          className="w-full rounded-lg border border-border bg-bg px-3 py-2 text-sm text-white placeholder-muted focus:border-accent focus:outline-none sm:w-64"
        />
      </div>

      <div className="flex gap-1.5">
        {HISTORY_TABS.map((t) => (
          <button
            key={t.value}
            onClick={() => { setKind(t.value); setPage(1); }}
            className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
              kind === t.value ? "bg-accent/15 text-accent" : "text-muted hover:text-white"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="py-6 text-center"><Spinner size="sm" /></div>
      ) : !rows.length ? (
        <p className="py-4 text-xs text-muted">{search ? "No messages match your search." : "No messages sent yet."}</p>
      ) : (
        <div className="space-y-2">
          {rows.map((m) => {
            const open = expanded === m.id;
            return (
              <div key={m.id} className="rounded-lg border border-border bg-surface2 p-3">
                <button onClick={() => setExpanded(open ? null : m.id)} className="w-full text-left">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mb-1.5">
                    <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                      m.kind === "dm" ? "border-purple-400/30 bg-purple-400/10 text-purple-300" : "border-accent/30 bg-accent/10 text-accent"
                    }`}>
                      {m.kind === "dm" ? "DM" : m.target}
                    </span>
                    {m.kind === "dm" && m.recipients && (
                      <span className="text-xs text-white">
                        To {m.recipients.map((r) => r.first_name ?? `#${r.telegram_id}`).join(", ")}
                      </span>
                    )}
                    <span className="ml-auto text-xs text-muted">
                      {m.sent_by ? `${m.sent_by} · ` : ""}{formatSentAt(m.sent_at)}
                    </span>
                  </div>
                  <p className={`text-xs text-white mb-1.5 whitespace-pre-wrap ${open ? "" : "line-clamp-2"}`}>{m.message}</p>
                  <div className="flex gap-4 text-xs text-muted">
                    <span>✅ {m.sent.toLocaleString()}</span>
                    {m.failed > 0 && <span className="text-red-400">❌ {m.failed.toLocaleString()}</span>}
                    <span className="ml-auto">of {m.total.toLocaleString()}</span>
                  </div>
                </button>
                {open && m.kind === "dm" && m.recipients && (
                  <div className="mt-2 space-y-1 border-t border-border pt-2">
                    {m.recipients.map((r) => (
                      <div key={r.telegram_id} className="flex items-center gap-2 text-xs">
                        <span className={r.ok ? "text-success" : "text-red-400"}>{r.ok ? "✓" : "✗"}</span>
                        <span className="text-white">{r.first_name ?? "Deleted user"}</span>
                        {r.username && <span className="text-muted">@{r.username}</span>}
                        <span className="text-muted">{r.telegram_id}</span>
                        {r.error && <span className="truncate text-red-400">{r.error}</span>}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {pages > 1 && (
        <div className="flex items-center justify-between text-xs text-muted">
          <span>{total.toLocaleString()} messages</span>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setPage((p) => p - 1)}
              disabled={page <= 1}
              className="rounded border border-border px-2 py-1 hover:text-white disabled:opacity-40"
            >
              Prev
            </button>
            <span>Page {page} of {pages}</span>
            <button
              onClick={() => setPage((p) => p + 1)}
              disabled={page >= pages}
              className="rounded border border-border px-2 py-1 hover:text-white disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function toLocalDatetimeValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const SCHEDULE_STATUS_STYLE: Record<ScheduledBroadcastStatus, string> = {
  pending: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  sending: "border-sky-500/30 bg-sky-500/10 text-sky-300",
  sent: "border-success/30 bg-success/10 text-success",
  failed: "border-red-500/30 bg-red-500/10 text-red-400",
  cancelled: "border-border bg-surface text-muted",
};

function ScheduledBroadcasts({
  refreshKey,
  onChanged,
}: {
  refreshKey: number;
  onChanged: () => void;
}) {
  const { toast } = useToast();
  const [rows, setRows] = useState<ScheduledBroadcast[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [editing, setEditing] = useState<ScheduledBroadcast | null>(null);
  const [editMessage, setEditMessage] = useState("");
  const [editTarget, setEditTarget] = useState<BroadcastTarget>("all");
  const [editCta, setEditCta] = useState<BroadcastCta>("none");
  const [editWhen, setEditWhen] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    getScheduledBroadcasts()
      .then((data) => {
        if (active) setRows(data);
      })
      .catch(() => {
        if (active) setRows([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshKey]);

  function openEdit(b: ScheduledBroadcast) {
    setEditing(b);
    setEditMessage(b.message);
    setEditTarget((TARGETS.some((t) => t.value === b.target) ? b.target : "all") as BroadcastTarget);
    setEditCta(b.cta ?? "none");
    setEditWhen(toLocalDatetimeValue(new Date(b.scheduled_for)));
  }

  async function handleSaveEdit() {
    if (!editing || !editMessage.trim()) return;
    const d = new Date(editWhen);
    if (Number.isNaN(d.getTime()) || d.getTime() <= Date.now()) {
      toast("Please choose a future date and time", "error");
      return;
    }
    setSavingEdit(true);
    try {
      await updateScheduledBroadcast(editing.id, {
        message: editMessage.trim(),
        target: editTarget,
        cta: editCta,
        scheduledFor: d.toISOString(),
      });
      toast("Scheduled broadcast updated", "success");
      setEditing(null);
      onChanged();
    } catch (e: unknown) {
      toast(e instanceof Error ? e.message : "Failed to update", "error");
    } finally {
      setSavingEdit(false);
    }
  }

  async function handleSendNow(id: number) {
    setBusyId(id);
    try {
      const r = await sendScheduledBroadcastNow(id);
      toast(`Broadcast sent (${r.sent}/${r.total})`, "success");
      onChanged();
    } catch (e: unknown) {
      toast(e instanceof Error ? e.message : "Failed to send now", "error");
      onChanged();
    } finally {
      setBusyId(null);
    }
  }

  async function handleCancel(id: number) {
    setBusyId(id);
    try {
      await cancelScheduledBroadcast(id);
      toast("Scheduled broadcast cancelled", "success");
      onChanged();
    } catch (e: unknown) {
      toast(e instanceof Error ? e.message : "Failed to cancel", "error");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="rounded-xl border border-border bg-surface p-5 space-y-4">
      <div>
        <h2 className="font-medium text-white">Scheduled Broadcasts</h2>
        <p className="text-xs text-muted mt-0.5">
          Queued broadcasts are dispatched automatically within ~1 minute of their scheduled time
        </p>
      </div>

      {loading ? (
        <div className="py-6 text-center"><Spinner size="sm" /></div>
      ) : !rows.length ? (
        <p className="py-2 text-xs text-muted">No scheduled broadcasts yet.</p>
      ) : (
        <div className="space-y-2">
          {rows.map((b) => (
            <div key={b.id} className="rounded-lg border border-border bg-surface2 p-3 space-y-2">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <span className="rounded border border-accent/30 bg-accent/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-accent">
                  {b.target}
                </span>
                {b.cta && b.cta !== "none" && (
                  <span className="rounded border border-purple-400/30 bg-purple-400/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-purple-300">
                    {b.cta === "subscribe_passes" ? "CTA: Passes" : "CTA: Subscribe"}
                  </span>
                )}
                <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${SCHEDULE_STATUS_STYLE[b.status]}`}>
                  {b.status}
                </span>
                <span className="text-xs text-white">
                  For {new Date(b.scheduled_for).toLocaleString()}
                </span>
                <span className="ml-auto text-xs text-muted">
                  by {b.created_by}
                </span>
                {b.status === "pending" && (
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => handleSendNow(b.id)}
                      disabled={busyId === b.id}
                      className="rounded border border-accent/30 bg-accent/10 px-2.5 py-1 text-xs font-medium text-accent transition-colors hover:bg-accent/20 disabled:opacity-40"
                    >
                      {busyId === b.id ? "Working..." : "Send Now"}
                    </button>
                    <button
                      onClick={() => openEdit(b)}
                      disabled={busyId === b.id}
                      className="rounded border border-border bg-surface px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-border disabled:opacity-40"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => handleCancel(b.id)}
                      disabled={busyId === b.id}
                      className="rounded border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-xs font-medium text-red-400 transition-colors hover:bg-red-500/20 disabled:opacity-40"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
              <pre className="whitespace-pre-wrap font-sans text-xs text-muted line-clamp-3">
                {b.message}
              </pre>
              {b.status === "sent" && (
                <p className="text-xs text-muted">
                  Sent: <strong className="text-success">{b.sent}</strong> · Failed:{" "}
                  <strong className={b.failed ? "text-red-400" : "text-muted"}>{b.failed}</strong> · Total:{" "}
                  <strong className="text-white">{b.total}</strong>
                </p>
              )}
              {b.status === "failed" && b.error && (
                <p className="text-xs text-red-400">Error: {b.error}</p>
              )}
            </div>
          ))}
        </div>
      )}

      {editing && (
        <Modal title={`Edit Scheduled Broadcast #${editing.id}`} onClose={() => setEditing(null)}>
          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-muted">
                Target
              </label>
              <select
                value={editTarget}
                onChange={(e) => setEditTarget(e.target.value as BroadcastTarget)}
                className="w-full rounded-lg border border-border bg-surface2 px-3 py-2 text-sm text-white focus:border-accent focus:outline-none"
              >
                {TARGETS.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-muted">
                CTA Buttons
              </label>
              <select
                value={editCta}
                onChange={(e) => setEditCta(e.target.value as BroadcastCta)}
                className="w-full rounded-lg border border-border bg-surface2 px-3 py-2 text-sm text-white focus:border-accent focus:outline-none"
              >
                {CTA_OPTIONS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-muted">
                Scheduled For
              </label>
              <input
                type="datetime-local"
                value={editWhen}
                min={toLocalDatetimeValue(new Date())}
                onChange={(e) => setEditWhen(e.target.value)}
                className="w-full rounded-lg border border-border bg-surface2 px-3 py-2 text-sm text-white focus:border-accent focus:outline-none"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-muted">
                Message
              </label>
              <textarea
                rows={6}
                value={editMessage}
                onChange={(e) => setEditMessage(e.target.value)}
                className="w-full resize-y rounded-lg border border-border bg-surface2 px-3 py-2 text-sm text-white focus:border-accent focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-3 pt-1">
              <button
                onClick={() => setEditing(null)}
                className="rounded-lg border border-border bg-surface2 px-4 py-2 text-sm text-white transition-colors hover:bg-border"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveEdit}
                disabled={savingEdit || !editMessage.trim()}
                className="rounded-lg bg-accent-dark px-4 py-2 text-sm text-white transition-colors hover:bg-accent-deep disabled:opacity-40"
              >
                {savingEdit ? "Saving..." : "Save Changes"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

export default function Broadcast() {
  const { toast } = useToast();
  const [target, setTarget] = useState<BroadcastTarget>("all");
  const [cta, setCta] = useState<BroadcastCta>("none");
  const [message, setMessage] = useState("");
  const [sendMode, setSendMode] = useState<"now" | "schedule">("now");
  const [scheduledFor, setScheduledFor] = useState(() =>
    toLocalDatetimeValue(new Date(Date.now() + 30 * 60 * 1000))
  );
  const [sending, setSending] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [result, setResult] = useState<{ sent: number; failed: number; total: number } | null>(
    null
  );
  const [scheduledBanner, setScheduledBanner] = useState<ScheduledBroadcast | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [templates, setTemplates] = useState<BroadcastTemplate[]>([]);
  const [templateName, setTemplateName] = useState("");
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [historyKey, setHistoryKey] = useState(0);
  const [scheduledKey, setScheduledKey] = useState(0);

  const loadStats = useCallback(async () => {
    try {
      const s = await getStats();
      setStats(s);
    } catch {
      // non-fatal
    }
  }, []);

  const loadTemplates = useCallback(async () => {
    try {
      setTemplates(await getBroadcastTemplates());
    } catch {
      // non-fatal
    }
  }, []);

  useEffect(() => {
    loadStats();
    loadTemplates();
  }, [loadStats, loadTemplates]);

  async function handleSaveTemplate() {
    if (!templateName.trim() || !message.trim()) return;
    setSavingTemplate(true);
    try {
      await createBroadcastTemplate({
        name: templateName.trim(),
        message: message.trim(),
        target,
        cta,
      });
      setTemplateName("");
      toast("Template saved", "success");
      loadTemplates();
    } catch (e: unknown) {
      toast(e instanceof Error ? e.message : "Failed to save template", "error");
    } finally {
      setSavingTemplate(false);
    }
  }

  async function handleDeleteTemplate(id: number) {
    try {
      await deleteBroadcastTemplate(id);
      toast("Template deleted", "success");
      loadTemplates();
    } catch (e: unknown) {
      toast(e instanceof Error ? e.message : "Failed to delete template", "error");
    }
  }

  const reach = estimateReach(target, stats);
  const scheduledDate = scheduledFor ? new Date(scheduledFor) : null;
  const isScheduleValid =
    sendMode === "now" ||
    (scheduledDate !== null &&
      !Number.isNaN(scheduledDate.getTime()) &&
      scheduledDate.getTime() > Date.now());

  async function handleSend() {
    setSending(true);
    setShowConfirm(false);
    try {
      if (sendMode === "schedule") {
        if (!scheduledDate || Number.isNaN(scheduledDate.getTime()) || scheduledDate.getTime() <= Date.now()) {
          toast("Please choose a future date and time", "error");
          return;
        }
        const created = await scheduleBroadcast(message, target, scheduledDate.toISOString(), cta);
        setScheduledBanner(created);
        setResult(null);
        setMessage("");
        setScheduledKey((k) => k + 1);
      } else {
        const r = await broadcast(message, target, cta);
        setResult(r);
        setScheduledBanner(null);
        setMessage("");
        setHistoryKey((k) => k + 1);
      }
    } catch (e: unknown) {
      toast(e instanceof Error ? e.message : "Broadcast failed", "error");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="p-6">
      {/* Two-column layout: broadcast left, DM right */}
      <div className="flex flex-col gap-6 items-start lg:flex-row">
        {/* Left — bulk broadcast */}
        <div className="min-w-0 flex-1 max-w-2xl space-y-6">
        <div>
          <h1 className="font-display text-xl font-bold text-white">Broadcast</h1>
          <p className="mt-0.5 text-sm text-muted">Send a message to all or targeted users</p>
        </div>

      {result && (
        <div className="rounded-xl border border-success/30 bg-success/10 p-4">
          <p className="text-sm font-medium text-success">Broadcast sent successfully</p>
          <div className="mt-2 flex gap-6">
            <span className="text-xs text-muted">
              Sent: <strong className="text-success">{result.sent}</strong>
            </span>
            <span className="text-xs text-muted">
              Failed: <strong className="text-red-400">{result.failed}</strong>
            </span>
            <span className="text-xs text-muted">
              Total: <strong className="text-white">{result.total}</strong>
            </span>
          </div>
          <button
            onClick={() => setResult(null)}
            className="mt-3 text-xs text-muted transition-colors hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}

      {scheduledBanner && (
        <div className="rounded-xl border border-success/30 bg-success/10 p-4">
          <p className="text-sm font-medium text-success">Broadcast scheduled</p>
          <p className="mt-1 text-xs text-muted">
            Queued for <strong className="text-white">{new Date(scheduledBanner.scheduled_for).toLocaleString()}</strong>{" "}
            ({TARGETS.find((t) => t.value === scheduledBanner.target)?.label ?? scheduledBanner.target})
          </p>
          <button
            onClick={() => setScheduledBanner(null)}
            className="mt-3 text-xs text-muted transition-colors hover:text-white"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Target selection */}
      <div>
        <label className="mb-3 block text-xs font-medium uppercase tracking-wider text-muted">
          Target Audience
        </label>
        <div className="space-y-2">
          {TARGETS.map((t) => (
            <label
              key={t.value}
              className={`flex cursor-pointer items-center gap-3 rounded-lg border p-3 transition-colors ${
                target === t.value
                  ? "border-accent bg-accent/10"
                  : "border-border bg-surface hover:border-muted"
              }`}
            >
              <input
                type="radio"
                name="target"
                value={t.value}
                checked={target === t.value}
                onChange={() => setTarget(t.value)}
                className="accent-accent"
              />
              <div className="flex-1">
                <p className="text-sm font-medium text-white">{t.label}</p>
                <p className="text-xs text-muted">{t.description}</p>
              </div>
              {t.value === target && reach !== null && (
                <span className="text-xs font-medium text-accent">
                  ~{reach.toLocaleString()} users
                </span>
              )}
            </label>
          ))}
        </div>
      </div>

      {/* Saved Templates */}
      <div className="rounded-xl border border-border bg-surface p-4 space-y-3">
        <div className="flex items-center justify-between">
          <label className="text-xs font-medium uppercase tracking-wider text-muted">
            Saved Templates
          </label>
          <span className="text-xs text-muted">{templates.length} saved</span>
        </div>
        {templates.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {templates.map((tpl) => (
              <div
                key={tpl.id}
                className="flex items-center gap-1 rounded-lg border border-border bg-surface2 px-2.5 py-1 text-xs"
              >
                <button
                  type="button"
                  onClick={() => {
                    setMessage(tpl.message);
                    if (TARGETS.some((t) => t.value === tpl.target)) {
                      setTarget(tpl.target as BroadcastTarget);
                    }
                    setCta(tpl.cta ?? "none");
                  }}
                  className="font-medium text-white hover:text-accent"
                >
                  {tpl.name}
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteTemplate(tpl.id)}
                  className="ml-1 text-muted hover:text-red-400"
                  aria-label={`Delete ${tpl.name}`}
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="flex gap-2">
          <input
            type="text"
            value={templateName}
            onChange={(e) => setTemplateName(e.target.value)}
            placeholder="Template name (e.g. Daily & Weekly Prices)"
            className="flex-1 rounded-lg border border-border bg-bg px-3 py-1.5 text-xs text-white placeholder-muted focus:border-accent focus:outline-none"
          />
          <button
            type="button"
            onClick={handleSaveTemplate}
            disabled={!templateName.trim() || !message.trim() || savingTemplate}
            className="rounded-lg border border-border bg-surface2 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-border disabled:opacity-40"
          >
            {savingTemplate ? "Saving..." : "Save Draft"}
          </button>
        </div>
      </div>

      {/* CTA Buttons */}
      <div>
        <label className="mb-2 block text-xs font-medium uppercase tracking-wider text-muted">
          Action Buttons (Optional)
        </label>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {CTA_OPTIONS.map((c) => (
            <button
              key={c.value}
              type="button"
              onClick={() => setCta(c.value)}
              className={`rounded-lg border p-2.5 text-left transition-colors ${
                cta === c.value
                  ? "border-accent bg-accent/10"
                  : "border-border bg-surface hover:border-muted"
              }`}
            >
              <p className="text-xs font-medium text-white">{c.label}</p>
              <p className="mt-0.5 text-[11px] text-muted">{c.description}</p>
            </button>
          ))}
        </div>
      </div>

      {/* Message */}
      <div>
        <label className="mb-2 block text-xs font-medium uppercase tracking-wider text-muted">
          Message <span className="font-normal normal-case text-muted">(HTML: &lt;b&gt;, &lt;i&gt;, &lt;code&gt;, &lt;a href&gt;)</span>
        </label>
        <textarea
          rows={8}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder={"Write your message here...\n\n<b>bold</b>, <i>italic</i>, <code>code</code> and <a href=\"...\">links</a> work.\n\nKeep messages concise and clear."}
          className="w-full resize-y rounded-lg border border-border bg-surface px-3 py-3 text-sm text-white placeholder-muted focus:border-accent focus:outline-none"
        />
        <p className="mt-1 text-xs text-muted">{message.length} characters</p>
      </div>

      {/* Preview */}
      {message && (
        <div>
          <label className="mb-2 block text-xs font-medium uppercase tracking-wider text-muted">
            Telegram Preview
          </label>
          <TelegramPreview message={message} cta={cta} />
        </div>
      )}

      {/* Delivery timing */}
      <div>
        <label className="mb-2 block text-xs font-medium uppercase tracking-wider text-muted">
          Delivery Timing
        </label>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setSendMode("now")}
            className={`rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors ${
              sendMode === "now"
                ? "border-accent bg-accent/10 text-white"
                : "border-border bg-surface text-muted hover:border-muted hover:text-white"
            }`}
          >
            Send Now
          </button>
          <button
            type="button"
            onClick={() => setSendMode("schedule")}
            className={`rounded-lg border px-3 py-2.5 text-sm font-medium transition-colors ${
              sendMode === "schedule"
                ? "border-accent bg-accent/10 text-white"
                : "border-border bg-surface text-muted hover:border-muted hover:text-white"
            }`}
          >
            Schedule for Later
          </button>
        </div>
        {sendMode === "schedule" && (
          <div className="mt-3 space-y-1.5">
            <input
              type="datetime-local"
              value={scheduledFor}
              min={toLocalDatetimeValue(new Date())}
              onChange={(e) => setScheduledFor(e.target.value)}
              className="w-full rounded-lg border border-border bg-surface px-3 py-2.5 text-sm text-white focus:border-accent focus:outline-none"
            />
            {!isScheduleValid && (
              <p className="text-xs text-red-400">Please choose a date and time in the future.</p>
            )}
          </div>
        )}
      </div>

      <button
        onClick={() => setShowConfirm(true)}
        disabled={!message.trim() || sending || !isScheduleValid}
        className="flex w-full items-center justify-center gap-2 rounded-lg bg-accent-dark py-3 font-medium text-white transition-colors hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-40"
      >
        {sending ? (
          <>
            <Spinner size="sm" />
            {sendMode === "schedule" ? "Scheduling..." : "Sending..."}
          </>
        ) : sendMode === "schedule" ? (
          "Schedule Broadcast"
        ) : (
          "Send Broadcast"
        )}
      </button>

      {showConfirm && (
        <Modal title={sendMode === "schedule" ? "Confirm Scheduled Broadcast" : "Confirm Broadcast"} onClose={() => setShowConfirm(false)}>
          <div className="space-y-4">
            <p className="text-sm text-white">
              {sendMode === "schedule" ? "You are about to schedule a message for " : "You are about to send a message to "}
              <strong className="text-accent">
                {reach !== null ? `~${reach.toLocaleString()}` : "all matching"}
              </strong>{" "}
              users ({TARGETS.find((t) => t.value === target)?.label})
              {sendMode === "schedule" && scheduledDate ? (
                <>
                  {" "}at <strong className="text-white">{scheduledDate.toLocaleString()}</strong>
                </>
              ) : null}
              .
            </p>
            <div className="rounded-lg border border-border bg-surface2 p-3">
              <pre className="whitespace-pre-wrap text-sm text-muted">
                {message.slice(0, 200)}
                {message.length > 200 ? "…" : ""}
              </pre>
            </div>
            <div className="rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-2">
              <p className="text-xs text-amber-400">
                Messages are sent at 50ms intervals. Large audiences may take several minutes.
              </p>
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button
                onClick={() => setShowConfirm(false)}
                className="rounded-lg border border-border bg-surface2 px-4 py-2 text-sm text-white transition-colors hover:bg-border"
              >
                Cancel
              </button>
              <button
                onClick={handleSend}
                className="flex items-center gap-2 rounded-lg bg-accent-dark px-4 py-2 text-sm text-white transition-colors hover:bg-accent-deep"
              >
                {sendMode === "schedule" ? "Yes, Schedule" : "Yes, Send Now"}
              </button>
            </div>
          </div>
        </Modal>
      )}

        </div>{/* end left column */}

        {/* Right — direct message, sticky top */}
        <div className="w-full shrink-0 lg:w-80 lg:sticky lg:top-6">
          <DirectMessage onSent={() => setHistoryKey((k) => k + 1)} />
        </div>
      </div>

      <div className="mt-6">
        <ScheduledBroadcasts
          refreshKey={scheduledKey}
          onChanged={() => {
            setScheduledKey((k) => k + 1);
            setHistoryKey((k) => k + 1);
          }}
        />
      </div>

      <div className="mt-6">
        <MessageHistory refreshKey={historyKey} />
      </div>
    </div>
  );
}
