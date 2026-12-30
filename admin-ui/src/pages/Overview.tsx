import React, { useEffect, useState, useCallback } from "react";
import { Link } from "react-router";
import {
  Users,
  Star,
  PenLine,
  Flag,
  Bell,
  Bug,
  RefreshCw,
  TrendingUp,
  Banknote,
  Flame,
  UserX,
  Gift,
  User as UserIcon,
  MessageSquare,
  ArrowUpRight,
} from "lucide-react";
import {
  getStats,
  getUsers,
  getGrowthAnalytics,
  getAlerts,
  getBugReports,
  updateUserPlan,
  invalidateCache,
} from "../api";
import type { Stats, User, GrowthAnalytics } from "../types";
import StatCard from "../components/StatCard";
import TierBadge from "../components/TierBadge";
import UserActivityModal from "../components/UserActivityModal";
import GrantPremiumModal from "../components/GrantPremiumModal";
import QuickDMModal from "../components/QuickDMModal";
import DonutChart, { SERIES_COLORS, NEUTRAL_COLOR } from "../components/DonutChart";
import { StatGridSkeleton, TableSkeleton } from "../components/Skeleton";
import { useToast } from "../components/ToastContext";

function formatDate(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString("en-NG", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatShortDay(dateStr: string): string {
  return new Date(dateStr).toLocaleDateString("en-NG", {
    month: "short",
    day: "numeric",
  });
}

function UserAvatar({ name }: { name: string }) {
  const initials = name.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase();
  const hue = (name.charCodeAt(0) * 37) % 360;
  return (
    <div
      data-keep-white=""
      className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-xs font-bold text-white"
      style={{ background: `hsl(${hue},50%,35%)` }}
    >
      {initials}
    </div>
  );
}

interface SparkPoint {
  date: string;
  value: number;
}

function Sparkline({
  data,
  color = "bg-accent",
  formatValue = (v: number) => v.toLocaleString(),
}: {
  data: SparkPoint[];
  color?: string;
  formatValue?: (v: number) => string;
}) {
  if (!data.length) return null;
  const max = Math.max(...data.map((d) => d.value), 1);
  return (
    <div>
      <div className="flex h-14 items-end gap-1">
        {data.map((pt, i) => (
          <div key={pt.date || i} className="group relative flex h-full flex-1 items-end">
            <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1.5 hidden -translate-x-1/2 group-hover:block">
              <div className="whitespace-nowrap rounded-md border border-border bg-surface2 px-2 py-1 text-[11px] font-medium text-white shadow-lg">
                <span className="text-muted">{formatShortDay(pt.date)}:</span>{" "}
                <span className="font-mono">{formatValue(pt.value)}</span>
              </div>
            </div>
            <div
              className={`w-full rounded-t-sm ${color} opacity-80 transition-opacity group-hover:opacity-100`}
              style={{ height: `${Math.max(6, Math.round((pt.value / max) * 100))}%` }}
            />
          </div>
        ))}
      </div>
      {data.length >= 2 && (
        <div className="mt-1.5 flex justify-between font-mono text-[10px] text-muted">
          <span>{formatShortDay(data[0].date)}</span>
          <span>{formatShortDay(data[data.length - 1].date)}</span>
        </div>
      )}
    </div>
  );
}

const EXAM_COLORS: Record<string, string> = {
  WAEC: SERIES_COLORS[0],
  JAMB: SERIES_COLORS[1],
  NECO: SERIES_COLORS[2],
  ALL: SERIES_COLORS[3],
  unset: NEUTRAL_COLOR,
};
// Slice order around the ring is fixed so neighbouring colours stay easy to tell apart
const EXAM_ORDER = Object.keys(EXAM_COLORS);
const examRank = (examType: string) => {
  const i = EXAM_ORDER.indexOf(examType);
  return i === -1 ? EXAM_ORDER.length : i;
};

async function fetchAllActiveUsers(): Promise<User[]> {
  const first = await getUsers({ page: 1, limit: 100, sort: "activity", active: "1" });
  if (first.pages <= 1) return first.data;
  const rest = await Promise.all(
    Array.from({ length: first.pages - 1 }, (_, i) =>
      getUsers({ page: i + 2, limit: 100, sort: "activity", active: "1" })
    )
  );
  return [first.data, ...rest.map((r) => r.data)].flat();
}

export default function Overview() {
  const { toast, confirm } = useToast();
  const [stats, setStats] = useState<Stats | null>(null);
  const [recentUsers, setRecentUsers] = useState<User[]>([]);
  const [growth, setGrowth] = useState<GrowthAnalytics | null>(null);
  const [activeAlerts, setActiveAlerts] = useState(0);
  const [openBugs, setOpenBugs] = useState(0);
  const [selectedExam, setSelectedExam] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastRefresh, setLastRefresh] = useState<Date>(new Date());
  const [activityUser, setActivityUser] = useState<User | null>(null);
  const [grantTarget, setGrantTarget] = useState<User | null>(null);
  const [dmTarget, setDmTarget] = useState<User | null>(null);

  const load = useCallback(async (manual = false) => {
    if (manual) {
      setRefreshing(true);
      invalidateCache("/stats");
      invalidateCache("/analytics/growth");
      invalidateCache("/alerts");
      invalidateCache("/bug-reports");
    }
    try {
      const [s, activeUsers, g, a, b] = await Promise.all([
        getStats(),
        fetchAllActiveUsers(),
        getGrowthAnalytics(),
        getAlerts(),
        getBugReports(false),
      ]);
      setStats(s);
      setRecentUsers(activeUsers);
      setGrowth(g);
      setActiveAlerts(a.length);
      setOpenBugs(b.length);
      setLastRefresh(new Date());
      setError(null);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "Failed to load");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  async function revoke(u: User) {
    const ok = await confirm({
      title: "Revoke Premium",
      message: `Downgrade ${u.first_name} back to the Free plan immediately?`,
      confirmLabel: "Revoke Premium",
      danger: true,
    });
    if (!ok) return;
    try {
      await updateUserPlan(u.telegram_id, "free");
      toast(`Premium revoked for ${u.first_name}`);
      load(true);
    } catch (e: unknown) {
      toast(e instanceof Error ? e.message : "Failed to update plan", "error");
    }
  }

  useEffect(() => {
    load();
    const interval = setInterval(() => load(true), 60_000);
    return () => clearInterval(interval);
  }, [load]);

  if (loading) {
    return (
      <div className="space-y-6 p-6">
        <div className="h-8 w-36 animate-pulse rounded-lg bg-surface2" />
        <StatGridSkeleton count={8} />
        <div className="overflow-hidden rounded-xl border border-border bg-surface">
          <TableSkeleton rows={6} cols={6} />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-8">
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400">{error}</div>
      </div>
    );
  }

  const pctOf = (n: number) =>
    stats && stats.total_users > 0 ? Math.round((n / stats.total_users) * 100) : 0;
  // Premium here means people who hold Premium outside the free trial
  const premiumCount = stats ? Number(stats.paid_users ?? 0) + Number(stats.gifted_users ?? 0) : 0;
  const blockedPct =
    stats && stats.total_users > 0
      ? Math.round((Number(stats.blocked_users ?? 0) / stats.total_users) * 100)
      : 0;

  const userSpark: SparkPoint[] =
    growth?.userGrowth.slice(-14).map((d) => ({ date: d.date, value: Number(d.new_users) })) ?? [];
  const revSpark: SparkPoint[] =
    growth?.revenueGrowth.slice(-14).map((d) => ({ date: d.date, value: Number(d.revenue_ngn) })) ?? [];
  const totalExamUsers = growth?.examBreakdown.reduce((s, e) => s + Number(e.users), 0) ?? 1;
  const needsAttentionCount = (stats?.pending_flags ?? 0) + activeAlerts + openBugs;

  return (
    <div className="space-y-6 p-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">Overview</h1>
          <p className="mt-0.5 text-sm text-muted">
            Last updated {lastRefresh.toLocaleTimeString("en-NG", { hour: "2-digit", minute: "2-digit" })}
          </p>
        </div>
        <button
          onClick={() => load(true)}
          disabled={refreshing}
          className="flex items-center gap-2 rounded-lg border border-border bg-surface px-3 py-2 text-xs font-medium text-muted transition-colors hover:border-accent/50 hover:text-white disabled:opacity-50"
        >
          <RefreshCw size={13} className={refreshing ? "animate-spin" : ""} />
          Refresh
        </button>
      </div>

      {/* Needs Attention triage strip */}
      {needsAttentionCount > 0 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-xs">
          <span className="font-semibold text-amber-400">Needs attention:</span>
          {(stats?.pending_flags ?? 0) > 0 && (
            <Link
              to="/flags"
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 font-medium text-white transition-colors hover:border-accent/50"
            >
              <Flag size={12} className="text-amber-400" />
              {stats?.pending_flags} flag{stats?.pending_flags === 1 ? "" : "s"}
              <ArrowUpRight size={11} className="text-muted" />
            </Link>
          )}
          {openBugs > 0 && (
            <Link
              to="/bug-reports"
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 font-medium text-white transition-colors hover:border-accent/50"
            >
              <Bug size={12} className="text-red-400" />
              {openBugs} bug report{openBugs === 1 ? "" : "s"}
              <ArrowUpRight size={11} className="text-muted" />
            </Link>
          )}
          {activeAlerts > 0 && (
            <Link
              to="/alerts"
              className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-2.5 py-1 font-medium text-white transition-colors hover:border-accent/50"
            >
              <Bell size={12} className="text-red-400" />
              {activeAlerts} alert{activeAlerts === 1 ? "" : "s"}
              <ArrowUpRight size={11} className="text-muted" />
            </Link>
          )}
        </div>
      )}

      {/* Stat cards — every KPI links to its detail view */}
      {stats && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Link to="/users" className="rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">
            <StatCard
              label="Total Users"
              value={stats.total_users}
              sub={`+${stats.new_today} today`}
              icon={<Users size={18} />}
              trend="up"
            />
          </Link>
          <Link to="/users?plan=premium" className="rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">
            <StatCard
              label="Premium"
              value={premiumCount}
              sub={`${Number(stats.paid_users ?? 0)} paying · ${Number(stats.gifted_users ?? 0)} gifted`}
              icon={<Star size={18} />}
              accent
            />
          </Link>
          <Link to="/subscriptions?status=active" className="rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">
            <StatCard
              label="Active Revenue"
              value={`₦${Number(stats.total_revenue_ngn).toLocaleString()}`}
              sub="active subscriptions"
              icon={<Banknote size={18} />}
              trend="up"
            />
          </Link>
          <Link to="/analytics" className="rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">
            <StatCard
              label="Questions Answered"
              value={Number(stats.total_attempts)}
              sub={`+${Number(stats.attempts_today).toLocaleString()} today`}
              icon={<PenLine size={18} />}
              trend="up"
            />
          </Link>
          <Link to="/users?plan=trial" className="rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">
            <StatCard
              label="On Trial"
              value={Number(stats.trial_users ?? 0)}
              sub={`${pctOf(Number(stats.trial_users ?? 0))}% of users · welcome trial`}
              icon={<Gift size={18} />}
            />
          </Link>
          <Link to="/users?plan=free" className="rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">
            <StatCard
              label="Free"
              value={Number(stats.free_users ?? 0)}
              sub={`${pctOf(Number(stats.free_users ?? 0))}% of users`}
              icon={<UserIcon size={18} />}
            />
          </Link>
          <Link to="/flags" className="rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">
            <StatCard
              label="Pending Flags"
              value={stats.pending_flags}
              sub={`${stats.total_questions.toLocaleString()} total questions`}
              icon={<Flag size={18} />}
              trend={stats.pending_flags > 0 ? "down" : "neutral"}
            />
          </Link>
          <Link to="/users?blocked=1" className="rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-accent">
            <StatCard
              label="Blocked the Bot"
              value={Number(stats.blocked_users ?? 0)}
              sub={`${blockedPct}% of all users`}
              icon={<UserX size={18} />}
              trend={Number(stats.blocked_users ?? 0) > 0 ? "down" : "neutral"}
            />
          </Link>
        </div>
      )}

      {/* Growth sparklines + exam breakdown */}
      {growth && (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-xl border border-border bg-surface p-5">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <p className="text-sm text-muted">New Users (14d)</p>
                <p className="mt-0.5 font-display text-2xl font-bold text-white">
                  {userSpark.reduce((a, b) => a + b.value, 0).toLocaleString()}
                </p>
              </div>
              <TrendingUp size={18} className="text-success" />
            </div>
            <Sparkline data={userSpark} color="bg-accent" formatValue={(v) => `${v} users`} />
          </div>

          <div className="rounded-xl border border-border bg-surface p-5">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <p className="text-sm text-muted">Revenue (14d)</p>
                <p className="mt-0.5 font-display text-2xl font-bold text-success-light">
                  ₦{revSpark.reduce((a, b) => a + b.value, 0).toLocaleString()}
                </p>
              </div>
              <Banknote size={18} className="text-success" />
            </div>
            <Sparkline
              data={revSpark}
              color="bg-amber-400"
              formatValue={(v) => `₦${v.toLocaleString()}`}
            />
          </div>

          <div className="rounded-xl border border-border bg-surface p-5">
            <p className="mb-3 text-sm text-muted">Users by Exam Type</p>
            <div className="mb-4">
              <DonutChart
                legend={false}
                centerLabel="users"
                selected={selectedExam}
                onSelect={setSelectedExam}
                slices={[...growth.examBreakdown]
                  .sort((a, b) => examRank(a.exam_type) - examRank(b.exam_type))
                  .map((e) => ({
                    label: e.exam_type,
                    value: Number(e.users),
                    color: EXAM_COLORS[e.exam_type] ?? NEUTRAL_COLOR,
                  }))}
              />
            </div>
            <div className="-mx-2 space-y-1">
              {growth.examBreakdown.map((e) => {
                const pct = Math.round((Number(e.users) / totalExamUsers) * 100);
                const color = EXAM_COLORS[e.exam_type] ?? NEUTRAL_COLOR;
                const isSelected = selectedExam === e.exam_type;
                return (
                  <button
                    key={e.exam_type}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setSelectedExam(isSelected ? null : e.exam_type)}
                    className={`block w-full rounded-lg px-2 py-1.5 text-left transition ${
                      isSelected ? "bg-surface2 ring-1 ring-border" : "hover:bg-surface2/60"
                    } ${selectedExam && !isSelected ? "opacity-40" : ""}`}
                  >
                    <div className="mb-1 flex justify-between text-xs">
                      <span className="font-medium text-white">{e.exam_type}</span>
                      <span className="text-muted">{Number(e.users).toLocaleString()} ({pct}%)</span>
                    </div>
                    <div className={`h-1.5 w-full rounded-full ${isSelected ? "bg-surface3" : "bg-surface2"}`}>
                      <div className="h-1.5 rounded-full" style={{ width: `${pct}%`, backgroundColor: color }} />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Recent users table */}
      <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-card">
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <h2 className="text-sm font-semibold text-white">
            Most Active Users
            {recentUsers.length > 0 && (
              <span className="ml-2 text-xs font-normal text-muted">({recentUsers.length})</span>
            )}
          </h2>
          <Link to="/users" className="text-xs font-medium text-accent hover:underline">
            View all users →
          </Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-surface2/50">
                {["Name", "Exam", "Plan", "Streak", "Last Active", "Actions"].map((h) => (
                  <th key={h} className="px-5 py-3 text-left text-xs font-semibold uppercase tracking-wider text-muted">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {recentUsers.map((u) => (
                <tr key={u.telegram_id} className="group transition-colors hover:bg-surface2/60">
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-3">
                      <UserAvatar name={u.first_name} />
                      <div>
                        <p className="font-medium text-white">{u.first_name}</p>
                        {u.username && <p className="text-xs text-muted">@{u.username}</p>}
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-3 font-mono text-xs text-muted">{u.exam_type || "—"}</td>
                  <td className="px-5 py-3">
                    <TierBadge user={u} />
                  </td>
                  <td className="px-5 py-3">
                    <span className="flex items-center gap-1 text-muted">
                      {u.streak > 0 && <Flame size={14} className="text-orange-400" />}
                      <span className={u.streak > 0 ? "text-white" : ""}>{u.streak}</span>
                    </span>
                  </td>
                  <td className="px-5 py-3 text-xs text-muted">
                    {u.last_active_date ? formatDate(u.last_active_date) : "—"}
                  </td>
                  <td className="px-5 py-3">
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
                            onClick={() => revoke(u)}
                            className="rounded border border-border bg-surface2 px-2.5 py-1 text-xs text-muted transition-colors hover:border-red-500/30 hover:bg-red-500/10 hover:text-red-400"
                          >
                            Revoke
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {recentUsers.length === 0 && (
            <div className="py-12 text-center text-sm text-muted">No users yet</div>
          )}
        </div>
      </div>

      {activityUser && (
        <UserActivityModal user={activityUser} onClose={() => setActivityUser(null)} />
      )}
      {grantTarget && (
        <GrantPremiumModal
          user={grantTarget}
          onClose={() => setGrantTarget(null)}
          onGranted={(msg, ok) => {
            setGrantTarget(null);
            toast(msg, ok ? "success" : "error");
            load(true);
          }}
        />
      )}
      {dmTarget && (
        <QuickDMModal
          telegramId={dmTarget.telegram_id}
          name={dmTarget.first_name}
          onClose={() => setDmTarget(null)}
        />
      )}
    </div>
  );
}
