import React, { useState, useEffect, useCallback, useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import { RefreshCw, Search, MessageSquare, Clock, ArrowUpDown, ExternalLink } from "lucide-react";
import { getSubscriptions, invalidateCache } from "../api";
import type { Subscription } from "../types";
import Badge from "../components/Badge";
import QuickDMModal from "../components/QuickDMModal";
import { TableSkeleton } from "../components/Skeleton";

function formatDate(dateStr: string | null): string {
  if (!dateStr) return "—";
  return new Date(dateStr).toLocaleDateString("en-NG", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function isExpiringSoon(s: Subscription): boolean {
  if (s.status !== "active" || !s.expires_at) return false;
  const msLeft = new Date(s.expires_at).getTime() - Date.now();
  return msLeft > 0 && msLeft <= 7 * 86400_000;
}

function statusVariant(status: string): "green" | "amber" | "red" | "gray" {
  if (status === "active") return "green";
  if (status === "pending") return "amber";
  if (status === "failed" || status === "cancelled") return "red";
  return "gray";
}

function billingLabel(s: Subscription): { text: string; variant: "green" | "amber" | "gray" } {
  if (!s.is_recurring) return { text: "One-off", variant: "gray" };
  if (s.cancelled_at) return { text: "Cancelled", variant: "amber" };
  return { text: "Recurring", variant: "green" };
}

type SortKey = "started_at" | "expires_at" | "amount_ngn";

export default function Subscriptions() {
  const [searchParams, setSearchParams] = useSearchParams();

  const statusFilter = searchParams.get("status") ?? "";
  const expiringOnly = searchParams.get("expiring") === "1";

  const [subs, setSubs] = useState<Subscription[]>([]);
  const [query, setQuery] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("started_at");
  const [sortAsc, setSortAsc] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dmTarget, setDmTarget] = useState<Subscription | null>(null);

  function setFilter(key: string, value: string) {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true }
    );
  }

  const load = useCallback(async (force = false) => {
    if (force) {
      setRefreshing(true);
      invalidateCache("/subscriptions");
    } else {
      setLoading(true);
    }
    try {
      const data = await getSubscriptions();
      setSubs(data);
      setError(null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to load subscriptions");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function toggleSort(key: SortKey) {
    if (sortKey === key) setSortAsc((a) => !a);
    else {
      setSortKey(key);
      setSortAsc(false);
    }
  }

  const activeSubs = useMemo(() => subs.filter((s) => s.status === "active"), [subs]);
  const expiringSoonCount = useMemo(() => subs.filter(isExpiringSoon).length, [subs]);
  const recurringActiveCount = useMemo(
    () => activeSubs.filter((s) => s.is_recurring && !s.cancelled_at).length,
    [activeSubs]
  );
  const totalRevenue = useMemo(
    () => activeSubs.reduce((sum, s) => sum + Number(s.amount_ngn), 0),
    [activeSubs]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = subs.filter((s) => {
      if (statusFilter && s.status !== statusFilter) return false;
      if (expiringOnly && !isExpiringSoon(s)) return false;
      if (q) {
        const hay = [
          s.first_name,
          s.username ?? "",
          String(s.telegram_id),
          s.plan,
          s.paystack_tx_ref ?? "",
          s.flutterwave_tx_ref ?? "",
        ]
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      let av = 0;
      let bv = 0;
      if (sortKey === "amount_ngn") {
        av = Number(a.amount_ngn);
        bv = Number(b.amount_ngn);
      } else {
        av = a[sortKey] ? new Date(a[sortKey]!).getTime() : 0;
        bv = b[sortKey] ? new Date(b[sortKey]!).getTime() : 0;
      }
      return sortAsc ? av - bv : bv - av;
    });
  }, [subs, statusFilter, expiringOnly, query, sortKey, sortAsc]);

  return (
    <div className="space-y-5 p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-bold text-white">Subscriptions</h1>
          <p className="mt-0.5 text-sm text-muted">
            {filtered.length} shown of {subs.length} total subscriptions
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

      {/* Summary strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-border bg-surface px-4 py-3">
          <p className="text-xs uppercase tracking-wider text-muted">Active Revenue</p>
          <p className="mt-1 font-display text-xl font-bold text-success-light">
            ₦{totalRevenue.toLocaleString()}
          </p>
        </div>
        <div className="rounded-xl border border-border bg-surface px-4 py-3">
          <p className="text-xs uppercase tracking-wider text-muted">Active Subs</p>
          <p className="mt-1 font-display text-xl font-bold text-white">{activeSubs.length}</p>
        </div>
        <div className="rounded-xl border border-border bg-surface px-4 py-3">
          <p className="text-xs uppercase tracking-wider text-muted">Auto-Renewing</p>
          <p className="mt-1 font-display text-xl font-bold text-accent">{recurringActiveCount}</p>
        </div>
        <button
          type="button"
          onClick={() => setFilter("expiring", expiringOnly ? "" : "1")}
          className={`rounded-xl border px-4 py-3 text-left transition-colors ${
            expiringOnly
              ? "border-amber-500/50 bg-amber-500/15"
              : "border-border bg-surface hover:border-amber-500/40"
          }`}
        >
          <p className="flex items-center gap-1.5 text-xs uppercase tracking-wider text-muted">
            <Clock size={12} className="text-amber-400" />
            Expiring ≤ 7d
          </p>
          <p className={`mt-1 font-display text-xl font-bold ${expiringSoonCount > 0 ? "text-amber-400" : "text-white"}`}>
            {expiringSoonCount}
          </p>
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
            placeholder="Search by student, @username, Telegram ID, or tx ref..."
            className="w-full rounded-lg border border-border bg-surface py-2 pl-9 pr-3 text-sm text-white placeholder-muted focus:border-accent focus:outline-none"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setFilter("status", e.target.value)}
          className="rounded-lg border border-border bg-surface px-3 py-2 text-sm text-white focus:border-accent focus:outline-none"
        >
          <option value="">All Statuses</option>
          <option value="active">Active</option>
          <option value="pending">Pending</option>
          <option value="failed">Failed</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-surface">
        {loading && subs.length === 0 ? (
          <TableSkeleton rows={7} cols={7} />
        ) : error ? (
          <div className="p-6 text-red-400">{error}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-surface2/40">
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted">
                    User
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted">
                    Plan
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted">
                    <button
                      type="button"
                      onClick={() => toggleSort("amount_ngn")}
                      className="inline-flex items-center gap-1 hover:text-white"
                    >
                      Amount <ArrowUpDown size={11} />
                    </button>
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted">
                    Status
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted">
                    Billing
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted">
                    <button
                      type="button"
                      onClick={() => toggleSort("started_at")}
                      className="inline-flex items-center gap-1 hover:text-white"
                    >
                      Started <ArrowUpDown size={11} />
                    </button>
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted">
                    <button
                      type="button"
                      onClick={() => toggleSort("expires_at")}
                      className="inline-flex items-center gap-1 hover:text-white"
                    >
                      Expires <ArrowUpDown size={11} />
                    </button>
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted">
                    Ref
                  </th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {filtered.map((s) => (
                  <tr key={s.id} className="transition-colors hover:bg-surface2">
                    <td className="px-4 py-3">
                      <Link
                        to={`/users?q=${s.telegram_id}`}
                        className="group inline-flex flex-col"
                      >
                        <span className="inline-flex items-center gap-1 font-medium text-white group-hover:text-accent">
                          {s.first_name}
                          <ExternalLink size={11} className="opacity-0 transition-opacity group-hover:opacity-70" />
                        </span>
                        <span className="text-xs text-muted">
                          {s.username ? `@${s.username}` : `ID: ${s.telegram_id}`}
                        </span>
                      </Link>
                    </td>
                    <td className="px-4 py-3 capitalize text-muted">{s.plan}</td>
                    <td className="px-4 py-3 font-medium text-success">
                      ₦{Number(s.amount_ngn).toLocaleString()}
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={statusVariant(s.status)}>{s.status}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      <Badge variant={billingLabel(s).variant}>{billingLabel(s).text}</Badge>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted">{formatDate(s.started_at)}</td>
                    <td className="px-4 py-3 text-xs">
                      <span className={isExpiringSoon(s) ? "font-medium text-amber-400" : "text-muted"}>
                        {formatDate(s.expires_at)}
                      </span>
                    </td>
                    <td
                      className="max-w-[160px] truncate px-4 py-3 font-mono text-xs text-muted"
                      title={s.paystack_tx_ref || s.flutterwave_tx_ref || ""}
                    >
                      {s.paystack_tx_ref || s.flutterwave_tx_ref || "—"}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => setDmTarget(s)}
                        className="inline-flex items-center gap-1 rounded border border-border bg-surface2 px-2 py-1 text-xs text-muted transition-colors hover:border-accent/40 hover:text-white"
                      >
                        <MessageSquare size={12} />
                        DM
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {filtered.length === 0 && (
              <div className="py-10 text-center text-sm text-muted">No subscriptions match these filters</div>
            )}
          </div>
        )}
      </div>

      {dmTarget && (
        <QuickDMModal
          telegramId={dmTarget.telegram_id}
          name={dmTarget.first_name}
          contextLabel={`${dmTarget.plan} · ${dmTarget.status}`}
          presets={[
            "Hi! Thanks for subscribing to ExamBuddie Premium — let us know if you need any help!",
            "Heads up: your ExamBuddie Premium subscription expires soon. Use /subscribe anytime to renew!",
            "We noticed your payment attempt didn't go through — let us know if you need any help completing it.",
          ]}
          onClose={() => setDmTarget(null)}
        />
      )}
    </div>
  );
}
