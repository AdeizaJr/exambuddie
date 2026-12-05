import React, { useState, useEffect, useCallback } from "react";
import { useSearchParams } from "react-router";
import { Flame, UserX, Download, RefreshCw, Trash2, MessageSquare } from "lucide-react";
import { getUsers, updateUserPlan, deleteUsers, exportUsersCSV, type DeleteUsersResult } from "../api";
import type { User, PaginatedResponse } from "../types";
import Spinner from "../components/Spinner";
import TierBadge, { tierOf } from "../components/TierBadge";
import Modal from "../components/Modal";
import UserActivityModal from "../components/UserActivityModal";
import GrantPremiumModal from "../components/GrantPremiumModal";
import QuickDMModal from "../components/QuickDMModal";
import { TableSkeleton } from "../components/Skeleton";
import { useToast } from "../components/ToastContext";

function daysLeft(dateStr: string): string {
  const days = Math.ceil((new Date(dateStr).getTime() - Date.now()) / 86400000);
  if (days <= 0) return "ends today";
  return days === 1 ? "1 day" : `${days} days`;
}

function trialLine(dateStr: string): string {
  const left = daysLeft(dateStr);
  return left === "ends today" ? "trial ends today" : `${left} left · ends ${formatDate(dateStr)}`;
}

function formatDate(dateStr: string | null): string {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleDateString("en-NG", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

// WAT (UTC+1) — matches the date the backend cron stamps sends with.
function watToday(): string {
  return new Date(Date.now() + 3600000).toISOString().split("T")[0];
}

export default function Users() {
  const { toast: showToast, confirm } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const search = searchParams.get("q") ?? "";
  const [searchInput, setSearchInput] = useState(search);
  const planFilter = (searchParams.get("plan") ?? "all") as "all" | "premium" | "free" | "trial";
  const sentFilter = (searchParams.get("sent") ?? "") as "" | "qotd" | "dyk";
  const sentDate = searchParams.get("sentDate") || watToday();
  const blockedOnly = searchParams.get("blocked") === "1";
  const page = Math.max(1, parseInt(searchParams.get("page") ?? "1", 10));

  const [result, setResult] = useState<PaginatedResponse<User> | null>(null);
  const tierCounts = result?.tierCounts;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [grantTarget, setGrantTarget] = useState<User | null>(null);
  const [dmTarget, setDmTarget] = useState<User | null>(null);

  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [selectAllPages, setSelectAllPages] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<User | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmText, setConfirmText] = useState("");

  const [activityUser, setActivityUser] = useState<User | null>(null);

  const setFilter = useCallback(
    (key: string, value: string, keepPage = false) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (value) next.set(key, value);
          else next.delete(key);
          if (!keepPage) next.delete("page");
          return next;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );

  // Keep input synced when navigating from CommandPalette / links (?q=...)
  useEffect(() => {
    setSearchInput(search);
  }, [search]);

  // Debounce URL query updates so typing doesn't fire a request per keystroke
  useEffect(() => {
    if (searchInput === search) return;
    const t = setTimeout(() => setFilter("q", searchInput), 300);
    return () => clearTimeout(t);
  }, [searchInput, search, setFilter]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getUsers({
        page,
        limit: 50,
        search: search || undefined,
        plan: planFilter === 'all' ? undefined : planFilter,
        sent: sentFilter || undefined,
        sentDate: sentFilter ? sentDate : undefined,
        blocked: blockedOnly ? '1' : undefined,
      });
      setResult(data);
      setError(null);
      setSelected(new Set());
      setSelectAllPages(false);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to load users");
    } finally {
      setLoading(false);
    }
  }, [page, search, planFilter, sentFilter, sentDate, blockedOnly]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleRevoke(user: User) {
    const ok = await confirm({
      title: "Revoke Premium",
      message: `Downgrade ${user.first_name} back to the Free plan immediately?`,
      confirmLabel: "Revoke Premium",
      danger: true,
    });
    if (!ok) return;
    try {
      await updateUserPlan(user.telegram_id, "free");
      showToast(`Premium revoked for ${user.first_name}`);
      load();
    } catch (e: unknown) {
      showToast(e instanceof Error ? e.message : "Failed to update plan", "error");
    }
  }

  async function handleDeleteConfirm() {
    setDeleting(true);
    try {
      let result: DeleteUsersResult;
      if (deleteTarget) {
        result = await deleteUsers({ ids: [deleteTarget.telegram_id] });
        showToast(`Deleted ${deleteTarget.first_name}`);
      } else if (selectAllPages) {
        result = await deleteUsers({
          all: true,
          search: search || undefined,
          confirmAll: search ? undefined : 'DELETE_ALL_USERS',
        });
      } else {
        result = await deleteUsers({ ids: Array.from(selected) });
      }
      if (!deleteTarget) {
        const deletedText = `Deleted ${result.deleted} user${result.deleted !== 1 ? "s" : ""}`;
        const kept = result.failed?.length ?? 0;
        if (kept > 0) showToast(`${deletedText}. ${kept} not deleted: ${result.failed![0].error}`, "error");
        else showToast(deletedText);
      }
      setConfirmOpen(false);
      setDeleteTarget(null);
      setConfirmText("");
      load();
    } catch (e: unknown) {
      showToast(e instanceof Error ? e.message : "Delete failed", "error");
    } finally {
      setDeleting(false);
    }
  }

  const pageIds = result?.data.map((u) => u.telegram_id) ?? [];
  const allOnPageSelected = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const someOnPageSelected = pageIds.some((id) => selected.has(id));
  const hasMorePages = result ? result.total > result.data.length : false;

  function toggleAll() {
    if (allOnPageSelected) {
      setSelected((prev) => {
        const next = new Set(prev);
        pageIds.forEach((id) => next.delete(id));
        return next;
      });
      setSelectAllPages(false);
    } else {
      setSelected((prev) => new Set([...prev, ...pageIds]));
    }
  }

  function toggleOne(id: number) {
    setSelectAllPages(false);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  // Names shown in confirm modal
  const pendingUsers: User[] = deleteTarget
    ? [deleteTarget]
    : (result?.data.filter((u) => selected.has(u.telegram_id)) ?? []);

  function deleteLabel() {
    if (deleteTarget) return deleteTarget.first_name;
    if (selectAllPages)
      return `all ${result?.total.toLocaleString()} users${search ? ` matching "${search}"` : ""}`;
    const count = selected.size;
    return `${count} user${count !== 1 ? "s" : ""}`;
  }

  const bulkCount = selectAllPages ? (result?.total ?? 0) : selected.size;

  return (
    <div className="space-y-5 p-6">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="font-display text-xl font-bold text-white">Users</h1>
          <p className="mt-0.5 text-sm text-muted">Manage user accounts and plans</p>
        </div>
        <button
          onClick={() => exportUsersCSV().catch((e) => showToast(e instanceof Error ? e.message : "Export failed", "error"))}
          className="flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs font-medium text-muted transition-colors hover:border-accent/50 hover:text-white"
        >
          <Download size={13} />
          Export CSV
        </button>
      </div>

      {/* Plan filter tabs */}
      <div className="flex gap-1 rounded-lg border border-border bg-surface p-1 w-fit">
        {(["all", "premium", "trial", "free"] as const).map((p) => (
          <button
            key={p}
            onClick={() => setFilter("plan", p === "all" ? "" : p)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium capitalize transition-colors ${
              planFilter === p
                ? "bg-accent-dark text-white"
                : "text-muted hover:text-white"
            }`}
          >
            {p === "all" ? "All Users" : p === "trial" ? "Trial" : p === "premium" ? "Premium" : "Free"}
            {tierCounts && (
              <span className="ml-1.5 tabular-nums opacity-70">
                {p === "all"
                  ? tierCounts.free + tierCounts.trial + tierCounts.paid + tierCounts.gifted
                  : p === "premium"
                    ? tierCounts.paid + tierCounts.gifted
                    : tierCounts[p]}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Sent filter tabs — who received QOTD / Did You Know on a given day */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={() => setFilter("blocked", blockedOnly ? "" : "1")}
          aria-pressed={blockedOnly}
          className={`flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
            blockedOnly
              ? "border-red-500/40 bg-red-500/15 text-red-300"
              : "border-border bg-surface text-muted hover:text-white"
          }`}
        >
          <UserX size={13} />
          Blocked the bot
          {result?.blockedCount !== undefined && (
            <span className="tabular-nums opacity-70">{result.blockedCount}</span>
          )}
        </button>
        <div className="flex gap-1 rounded-lg border border-border bg-surface p-1 w-fit">
          {(["", "qotd", "dyk"] as const).map((s) => (
            <button
              key={s}
              onClick={() => setFilter("sent", s)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                sentFilter === s
                  ? "bg-accent-dark text-white"
                  : "text-muted hover:text-white"
              }`}
            >
              {s === "" ? "Any" : s === "qotd" ? "Got QOTD" : "Got Did You Know"}
            </button>
          ))}
        </div>
        {sentFilter && (
          <input
            type="date"
            value={sentDate}
            onChange={(e) => setFilter("sentDate", e.target.value, true)}
            className="rounded-lg border border-border bg-surface px-3 py-2 text-xs text-white focus:border-accent focus:outline-none"
          />
        )}
      </div>

      <div className="flex flex-wrap gap-3">
        <input
          type="text"
          placeholder="Search by name, username, or Telegram ID..."
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
          className="min-w-48 flex-1 rounded-lg border border-border bg-surface px-3 py-2 text-sm text-white placeholder-muted focus:border-accent focus:outline-none"
        />
        <button
          onClick={load}
          disabled={loading}
          className="flex shrink-0 items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs font-medium text-muted transition-colors hover:border-accent/50 hover:text-white disabled:opacity-50"
        >
          <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
          Refresh
        </button>
        {(selected.size > 0 || selectAllPages) && (
          <button
            onClick={() => {
              setDeleteTarget(null);
              setConfirmOpen(true);
            }}
            className="shrink-0 rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-2 text-sm text-red-400 transition-colors hover:bg-red-500/20"
          >
            Delete {selectAllPages ? `all ${result?.total.toLocaleString()}` : bulkCount} user
            {bulkCount !== 1 ? "s" : ""}
          </button>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-surface">
        {/* Select-all-pages banner */}
        {allOnPageSelected && hasMorePages && !selectAllPages && (
          <div className="border-b border-accent/20 bg-accent/10 px-4 py-2.5 text-center text-sm">
            <span className="text-muted">All {pageIds.length} users on this page selected. </span>
            <button
              onClick={() => setSelectAllPages(true)}
              className="font-medium text-accent hover:underline"
            >
              Select all {result?.total.toLocaleString()} users
            </button>
          </div>
        )}
        {selectAllPages && (
          <div className="border-b border-red-500/20 bg-red-500/10 px-4 py-2.5 text-center text-sm">
            <span className="text-red-300">
              All {result?.total.toLocaleString()} users selected.{" "}
            </span>
            <button
              onClick={() => {
                setSelectAllPages(false);
                setSelected(new Set(pageIds));
              }}
              className="font-medium text-red-400 hover:underline"
            >
              Undo
            </button>
          </div>
        )}

        {loading && !result ? (
          <TableSkeleton rows={8} cols={7} />
        ) : error ? (
          <div className="p-6 text-red-400">{error}</div>
        ) : (
          <div className={loading ? "opacity-60 transition-opacity" : ""}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border">
                    <th className="w-8 px-4 py-3">
                      <input
                        type="checkbox"
                        checked={allOnPageSelected}
                        ref={(el) => {
                          if (el) el.indeterminate = someOnPageSelected && !allOnPageSelected;
                        }}
                        onChange={toggleAll}
                        className="cursor-pointer rounded border-border bg-surface2 text-accent focus:ring-accent focus:ring-offset-0"
                      />
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted">
                      Name
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted">
                      Username
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted">
                      Telegram ID
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted">
                      Exam
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted">
                      Subjects
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted">
                      Plan
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted">
                      Streak
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted">
                      Phone
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted">
                      Last Active
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted">
                      QOTD Sent
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted">
                      DYK Sent
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted">
                      Joined
                    </th>
                    <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {result?.data.map((u) => (
                    <tr
                      key={u.telegram_id}
                      className={`group transition-colors hover:bg-surface2 ${selected.has(u.telegram_id) ? "bg-surface2" : ""}`}
                    >
                      <td className="px-4 py-3">
                        <input
                          type="checkbox"
                          checked={selected.has(u.telegram_id)}
                          onChange={() => toggleOne(u.telegram_id)}
                          className="cursor-pointer rounded border-border bg-surface2 text-accent focus:ring-accent focus:ring-offset-0"
                        />
                      </td>
                      <td className="px-4 py-3 font-medium text-white">
                        {u.first_name}
                        {u.blocked_at && (
                          <p className="mt-1 flex items-center gap-1 text-xs font-normal text-red-400" title="Blocked the bot or deleted their Telegram account. The bot no longer messages them.">
                            <UserX size={11} />
                            blocked {formatDate(u.blocked_at)}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted">
                        {u.username ? `@${u.username}` : "—"}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-muted">{u.telegram_id}</td>
                      <td className="px-4 py-3 text-muted">{u.exam_type || "—"}</td>
                      <td
                        className="max-w-xs truncate px-4 py-3 text-xs text-muted"
                        title={u.subjects?.join(", ")}
                      >
                        {u.subjects?.length ? u.subjects.join(", ") : "—"}
                      </td>
                      <td className="px-4 py-3">
                        <div>
                          <TierBadge user={u} />
                          {u.plan === "premium" && u.plan_expires_at && (
                            <p className="mt-1 text-xs text-muted">
                              {tierOf(u) === "trial"
                                ? trialLine(u.plan_expires_at)
                                : `exp. ${formatDate(u.plan_expires_at)}`}
                            </p>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-muted">
                        <span className="inline-flex items-center gap-1">
                          {u.streak}
                          <Flame size={13} className={u.streak > 0 ? "text-orange-400" : "text-muted"} />
                        </span>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-muted">
                        {u.phone_number ?? <span className="text-muted/40">—</span>}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted">
                        {formatDate(u.last_active_date)}
                      </td>
                      <td className="px-4 py-3 text-xs text-muted">{formatDate(u.last_qotd_sent_at)}</td>
                      <td className="px-4 py-3 text-xs text-muted">{formatDate(u.last_dyk_sent_at)}</td>
                      <td className="px-4 py-3 text-xs text-muted">{formatDate(u.joined_at)}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <button
                            onClick={() => setActivityUser(u)}
                            className="whitespace-nowrap rounded border border-border bg-surface2 px-2.5 py-1 text-xs text-muted transition-colors hover:border-accent/30 hover:bg-accent/10 hover:text-accent"
                          >
                            Activity
                          </button>
                          <button
                            onClick={() => setDmTarget(u)}
                            title={`Message ${u.first_name}`}
                            className="flex items-center gap-1 whitespace-nowrap rounded border border-border bg-surface2 px-2 py-1 text-xs text-muted transition-colors hover:border-accent/30 hover:bg-accent/10 hover:text-accent"
                          >
                            <MessageSquare size={12} />
                            DM
                          </button>
                          <div className="h-4 w-px bg-border" />
                          {u.plan === "free" ? (
                            <button
                              onClick={() => setGrantTarget(u)}
                              className="whitespace-nowrap rounded border border-accent/20 bg-accent/10 px-2.5 py-1 text-xs text-accent transition-colors hover:bg-accent/20"
                            >
                              Grant Premium
                            </button>
                          ) : (
                            <>
                            <button
                              onClick={() => setGrantTarget(u)}
                              className="whitespace-nowrap rounded border border-accent/20 bg-accent/10 px-2.5 py-1 text-xs text-accent transition-colors hover:bg-accent/20"
                            >
                              Extend
                            </button>
                            <button
                              onClick={() => handleRevoke(u)}
                              className="rounded border border-border bg-surface2 px-2.5 py-1 text-xs text-muted transition-colors hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-400"
                            >
                              Revoke
                            </button>
                          </>
                          )}
                          <div className="h-4 w-px bg-border" />
                          <button
                            onClick={() => {
                              setDeleteTarget(u);
                              setConfirmOpen(true);
                            }}
                            className="rounded p-1.5 text-muted opacity-0 transition-all group-hover:opacity-100 hover:bg-red-500/10 hover:text-red-400"
                            title="Delete user"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {result?.data.length === 0 && (
                <div className="py-10 text-center text-sm text-muted">No users found</div>
              )}
            </div>

            {result && result.pages > 1 && (
              <div className="flex items-center justify-between border-t border-border px-4 py-3">
                <p className="text-xs text-muted">
                  {result.total.toLocaleString()} users · page {result.page} of {result.pages}
                </p>
                <div className="flex gap-2">
                  <button
                    onClick={() => setFilter("page", String(page - 1), true)}
                    disabled={page === 1}
                    className="rounded border border-border bg-surface2 px-3 py-1.5 text-xs text-white transition-colors hover:bg-border disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Previous
                  </button>
                  <button
                    onClick={() => setFilter("page", String(page + 1), true)}
                    disabled={page === result.pages}
                    className="rounded border border-border bg-surface2 px-3 py-1.5 text-xs text-white transition-colors hover:bg-border disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {activityUser && (
        <UserActivityModal user={activityUser} onClose={() => setActivityUser(null)} />
      )}

      {dmTarget && (
        <QuickDMModal
          telegramId={dmTarget.telegram_id}
          name={dmTarget.first_name}
          onClose={() => setDmTarget(null)}
        />
      )}

      {grantTarget && (
        <GrantPremiumModal
          user={grantTarget}
          onClose={() => setGrantTarget(null)}
          onGranted={(msg, ok) => { setGrantTarget(null); showToast(msg, ok ? "success" : "error"); load(); }}
        />
      )}

      {/* Delete confirm modal */}
      {confirmOpen && (
        <Modal
          title="Confirm Deletion"
          onClose={() => {
            setConfirmOpen(false);
            setDeleteTarget(null);
            setConfirmText("");
          }}
        >
          <div className="space-y-5">
            {/* Icon + heading */}
            <div className="flex flex-col items-center gap-3 pt-1 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-red-500/15 ring-4 ring-red-500/8">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="3 6 5 6 21 6" />
                  <path d="M19 6l-1 14H6L5 6" />
                  <path d="M10 11v6M14 11v6" />
                  <path d="M9 6V4h6v2" />
                </svg>
              </div>
              <div>
                <h3 className="text-base font-bold text-white">
                  Delete {deleteLabel()}?
                </h3>
                <p className="mt-0.5 text-xs text-muted">This action is permanent and cannot be undone.</p>
              </div>
            </div>

            {/* User chips */}
            {!selectAllPages && pendingUsers.length > 0 && (
              <div className="flex flex-wrap gap-2 rounded-lg border border-border bg-surface2 p-3">
                {pendingUsers.slice(0, 5).map((u) => (
                  <span
                    key={u.telegram_id}
                    className="flex items-center gap-1.5 rounded-full border border-red-500/20 bg-red-500/10 px-2.5 py-1 text-xs font-medium text-red-300"
                  >
                    <span className="flex h-4 w-4 items-center justify-center rounded-full bg-red-500/30 text-[9px] font-bold text-red-200">
                      {u.first_name[0].toUpperCase()}
                    </span>
                    {u.first_name}
                  </span>
                ))}
                {pendingUsers.length > 5 && (
                  <span className="flex items-center rounded-full border border-border bg-surface px-2.5 py-1 text-xs text-muted">
                    +{pendingUsers.length - 5} more
                  </span>
                )}
              </div>
            )}

            {/* All-pages filter label */}
            {selectAllPages && search && (
              <div className="rounded-lg border border-border bg-surface2 px-3 py-2 text-xs text-muted">
                Filtered by: <span className="font-medium text-white">"{search}"</span>
              </div>
            )}

            {/* Warning */}
            <div className="flex gap-2.5 rounded-lg border border-red-500/20 bg-red-500/8 p-3">
              <svg className="mt-0.5 shrink-0 text-red-400" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                <line x1="12" y1="9" x2="12" y2="13" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
              </svg>
              <p className="text-xs text-red-400">
                All practice history, stats, and session data for {selectAllPages ? "these" : pendingUsers.length === 1 ? "this" : "these"} user{pendingUsers.length !== 1 || selectAllPages ? "s" : ""} will be permanently lost.
              </p>
            </div>

            {/* Type-to-confirm for bulk deletes */}
            {(selectAllPages || selected.size > 5) && (
              <div className="space-y-1.5">
                <label className="text-xs text-muted">
                  Type <span className="font-mono font-bold text-red-400">DELETE</span> to confirm
                </label>
                <input
                  type="text"
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  placeholder="DELETE"
                  className="w-full rounded-lg border border-border bg-surface2 px-3 py-2 text-sm text-white placeholder-muted focus:border-red-500/50 focus:outline-none"
                />
              </div>
            )}

            {/* Actions */}
            <div className="flex gap-3 pt-1">
              <button
                onClick={() => {
                  setConfirmOpen(false);
                  setDeleteTarget(null);
                  setConfirmText("");
                }}
                className="flex-1 rounded-lg border border-border bg-surface2 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-border"
              >
                Cancel
              </button>
              <button
                onClick={handleDeleteConfirm}
                disabled={deleting || ((selectAllPages || selected.size > 5) && confirmText !== "DELETE")}
                className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {deleting ? (
                  <Spinner size="sm" />
                ) : (
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="3 6 5 6 21 6" />
                    <path d="M19 6l-1 14H6L5 6" />
                    <path d="M10 11v6M14 11v6" />
                    <path d="M9 6V4h6v2" />
                  </svg>
                )}
                {deleting ? "Deleting..." : "Delete"}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
