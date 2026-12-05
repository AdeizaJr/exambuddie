import React, { useState, useEffect, useCallback, useMemo } from "react";
import { RefreshCw, Search, ChevronDown, ChevronRight } from "lucide-react";
import { getAuditLogs } from "../api";
import type { AuditLogEntry } from "../types";
import Badge from "../components/Badge";
import { TableSkeleton } from "../components/Skeleton";

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString("en-NG", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function actionVariant(action: string): "green" | "amber" | "red" | "blue" | "gray" {
  if (action.endsWith("login_failed")) return "red";
  if (action.endsWith("delete")) return "red";
  if (action.endsWith("login") || action.endsWith("password_change")) return "blue";
  if (action.includes("plan_change") || action.includes("pricing")) return "amber";
  return "gray";
}

export default function AuditLog() {
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [offset, setOffset] = useState(0);
  const [actionFilter, setActionFilter] = useState("");
  const [adminFilter, setAdminFilter] = useState("");
  const [query, setQuery] = useState("");
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const limit = 100;

  const load = useCallback(async (o: number) => {
    setLoading(true);
    try {
      const data = await getAuditLogs(limit, o);
      setLogs(data);
      setError(null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to load audit log");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(offset);
  }, [load, offset]);

  const uniqueActions = useMemo(
    () => Array.from(new Set(logs.map((l) => l.action))).sort(),
    [logs]
  );

  const uniqueAdmins = useMemo(
    () => Array.from(new Set(logs.map((l) => l.admin_username))).sort(),
    [logs]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return logs.filter((l) => {
      if (actionFilter && l.action !== actionFilter) return false;
      if (adminFilter && l.admin_username !== adminFilter) return false;
      if (q) {
        const hay = [
          l.admin_username,
          l.action,
          l.target_type ?? "",
          l.target_id ?? "",
          l.ip_address ?? "",
          l.details ? JSON.stringify(l.details) : "",
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs, actionFilter, adminFilter, query]);

  return (
    <div className="space-y-5 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-white">Audit Log</h1>
          <p className="mt-0.5 text-sm text-muted">
            Every admin action, append-only — click any row with details to inspect the payload.
          </p>
        </div>
        <button
          onClick={() => load(offset)}
          disabled={loading}
          className="flex shrink-0 items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs font-medium text-muted transition-colors hover:border-accent/50 hover:text-white disabled:opacity-50"
        >
          <RefreshCw size={13} className={loading ? "animate-spin" : ""} />
          Refresh
        </button>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-52 flex-1">
          <Search size={14} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search target ID, IP, action, or details..."
            className="w-full rounded-lg border border-border bg-surface py-2 pl-9 pr-3 text-sm text-white placeholder-muted focus:border-accent focus:outline-none"
          />
        </div>
        <select
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-white focus:border-accent focus:outline-none"
        >
          <option value="">All Actions</option>
          {uniqueActions.map((a) => (
            <option key={a} value={a}>{a}</option>
          ))}
        </select>
        {uniqueAdmins.length > 1 && (
          <select
            value={adminFilter}
            onChange={(e) => setAdminFilter(e.target.value)}
            className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-white focus:border-accent focus:outline-none"
          >
            <option value="">All Admins</option>
            {uniqueAdmins.map((a) => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-surface">
        {loading && logs.length === 0 ? (
          <TableSkeleton rows={8} cols={6} />
        ) : error ? (
          <div className="p-6 text-red-400">{error}</div>
        ) : (
          <div className={`overflow-x-auto ${loading ? "opacity-60 transition-opacity" : ""}`}>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-surface2/40">
                  <th className="w-8 px-3 py-3" />
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted">Admin</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted">Action</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted">Target</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted">Details</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted">IP</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted">When</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.map((log) => {
                  const hasDetails = Boolean(log.details && Object.keys(log.details).length > 0);
                  const isOpen = expandedId === log.id;
                  return (
                    <React.Fragment key={log.id}>
                      <tr
                        onClick={hasDetails ? () => setExpandedId(isOpen ? null : log.id) : undefined}
                        className={`transition-colors hover:bg-surface2 ${hasDetails ? "cursor-pointer" : ""}`}
                      >
                        <td className="px-3 py-3 text-muted">
                          {hasDetails && (isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />)}
                        </td>
                        <td className="px-4 py-3 font-medium text-white">{log.admin_username}</td>
                        <td className="px-4 py-3">
                          <Badge variant={actionVariant(log.action)}>{log.action}</Badge>
                        </td>
                        <td className="px-4 py-3 text-xs text-muted">
                          {log.target_type ? `${log.target_type} #${log.target_id}` : "—"}
                        </td>
                        <td className="max-w-xs truncate px-4 py-3 font-mono text-xs text-muted">
                          {hasDetails ? JSON.stringify(log.details) : "—"}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-muted">{log.ip_address || "—"}</td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-muted">{formatDate(log.created_at)}</td>
                      </tr>
                      {isOpen && hasDetails && (
                        <tr className="bg-bg/70">
                          <td colSpan={7} className="px-6 py-3">
                            <pre className="overflow-x-auto rounded-lg border border-border bg-surface p-3 font-mono text-xs text-white">
                              {JSON.stringify(log.details, null, 2)}
                            </pre>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
            {filtered.length === 0 && (
              <div className="py-10 text-center text-sm text-muted">No matching audit log entries</div>
            )}
          </div>
        )}
      </div>

      <div className="flex items-center justify-between">
        <button
          onClick={() => setOffset((o) => Math.max(0, o - limit))}
          disabled={offset === 0 || loading}
          className="rounded-lg border border-border bg-surface2 px-4 py-2 text-sm text-white transition-colors hover:bg-border disabled:opacity-40"
        >
          Newer
        </button>
        <span className="text-xs text-muted">
          Showing {offset + 1}–{offset + logs.length} ({filtered.length} matching filters)
        </span>
        <button
          onClick={() => setOffset((o) => o + limit)}
          disabled={logs.length < limit || loading}
          className="rounded-lg border border-border bg-surface2 px-4 py-2 text-sm text-white transition-colors hover:bg-border disabled:opacity-40"
        >
          Older
        </button>
      </div>
    </div>
  );
}
