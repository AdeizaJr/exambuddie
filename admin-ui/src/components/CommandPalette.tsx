import React, { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
  Search,
  LayoutDashboard,
  BarChart2,
  HelpCircle,
  FileText,
  CalendarDays,
  Flag,
  Users,
  CreditCard,
  Trophy,
  UserPlus,
  Megaphone,
  Bell,
  Bug,
  Tag,
  ScrollText,
  Sun,
  Moon,
  RefreshCw,
  ArrowRight,
  User as UserIcon,
} from "lucide-react";
import { searchUsers, invalidateCache, type UserSearchResult } from "../api";
import Spinner from "./Spinner";
import { useToast } from "./ToastContext";

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  isLight: boolean;
  onToggleTheme: () => void;
}

interface PaletteItem {
  id: string;
  group: "Pages" | "Actions" | "Students";
  label: string;
  hint?: string;
  icon: React.ReactNode;
  onSelect: () => void;
}

const PAGES = [
  { path: "/overview",      label: "Overview",      hint: "KPIs, sparklines & active users", icon: <LayoutDashboard size={15} /> },
  { path: "/analytics",     label: "Analytics",     hint: "Retention, funnel & pageviews",   icon: <BarChart2 size={15} /> },
  { path: "/questions",     label: "Questions",     hint: "Browse, edit & import MCQs",      icon: <HelpCircle size={15} /> },
  { path: "/theory",        label: "Theory",        hint: "Theory & practical essays",       icon: <FileText size={15} /> },
  { path: "/qotd",          label: "QOTD",          hint: "Question of the Day schedule",    icon: <CalendarDays size={15} /> },
  { path: "/flags",         label: "Flags",         hint: "Student-flagged questions",       icon: <Flag size={15} /> },
  { path: "/users",         label: "Users",         hint: "Accounts, plans & exports",       icon: <Users size={15} /> },
  { path: "/subscriptions", label: "Subscriptions", hint: "Payments & active billing",       icon: <CreditCard size={15} /> },
  { path: "/leaderboard",   label: "Leaderboard",   hint: "Weekly rankings & snapshots",     icon: <Trophy size={15} /> },
  { path: "/signups",       label: "Signups",       hint: "Referrals & join sources",        icon: <UserPlus size={15} /> },
  { path: "/broadcast",     label: "Broadcast",     hint: "Send announcements & DMs",        icon: <Megaphone size={15} /> },
  { path: "/alerts",        label: "Alerts",        hint: "System warnings & errors",        icon: <Bell size={15} /> },
  { path: "/bug-reports",   label: "Bug Reports",   hint: "User-reported bugs & screenshots",icon: <Bug size={15} /> },
  { path: "/pricing",       label: "Pricing",       hint: "Subscription tiers & history",    icon: <Tag size={15} /> },
  { path: "/audit-log",     label: "Audit Log",     hint: "Admin action history",            icon: <ScrollText size={15} /> },
];

export default function CommandPalette({ open, onClose, isLight, onToggleTheme }: CommandPaletteProps) {
  const navigate = useNavigate();
  const { toast } = useToast();
  const [query, setQuery] = useState("");
  const [users, setUsers] = useState<UserSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setUsers([]);
      setActiveIndex(0);
      return;
    }
    setTimeout(() => inputRef.current?.focus(), 0);
  }, [open]);

  useEffect(() => {
    const q = query.trim();
    if (!open || q.length < 2) {
      setUsers([]);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await searchUsers(q);
        if (!cancelled) setUsers(res);
      } catch {
        if (!cancelled) setUsers([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, open]);

  const items = useMemo<PaletteItem[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteItem[] = [];

    for (const u of users) {
      list.push({
        id: `user-${u.telegram_id}`,
        group: "Students",
        label: u.first_name + (u.username ? ` (@${u.username})` : ""),
        hint: `ID ${u.telegram_id} · ${u.plan}${u.exam_type ? ` · ${u.exam_type}` : ""}`,
        icon: <UserIcon size={15} />,
        onSelect: () => {
          navigate(`/users?q=${encodeURIComponent(String(u.telegram_id))}`);
          onClose();
        },
      });
    }

    for (const p of PAGES) {
      if (!q || p.label.toLowerCase().includes(q) || p.hint.toLowerCase().includes(q)) {
        list.push({
          id: `page-${p.path}`,
          group: "Pages",
          label: p.label,
          hint: p.hint,
          icon: p.icon,
          onSelect: () => {
            navigate(p.path);
            onClose();
          },
        });
      }
    }

    const actions: PaletteItem[] = [
      {
        id: "action-theme",
        group: "Actions",
        label: isLight ? "Switch to Dark Mode" : "Switch to Light Mode",
        hint: "Toggle dashboard appearance",
        icon: isLight ? <Moon size={15} /> : <Sun size={15} />,
        onSelect: () => {
          onToggleTheme();
          onClose();
        },
      },
      {
        id: "action-clear-cache",
        group: "Actions",
        label: "Clear API Cache",
        hint: "Force fresh data on next page view",
        icon: <RefreshCw size={15} />,
        onSelect: () => {
          invalidateCache();
          toast("API cache cleared", "info");
          onClose();
        },
      },
    ];

    for (const a of actions) {
      if (!q || a.label.toLowerCase().includes(q) || (a.hint && a.hint.toLowerCase().includes(q))) {
        list.push(a);
      }
    }

    return list;
  }, [query, users, isLight, navigate, onClose, onToggleTheme, toast]);

  useEffect(() => {
    setActiveIndex(0);
  }, [items.length, query]);

  if (!open) return null;

  function handleKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (items.length ? (i + 1) % items.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => (items.length ? (i - 1 + items.length) % items.length : 0));
    } else if (e.key === "Enter" && items[activeIndex]) {
      e.preventDefault();
      items[activeIndex].onSelect();
    }
  }

  const groups: PaletteItem["group"][] = ["Students", "Pages", "Actions"];

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center px-4 pt-[12vh] backdrop-blur-sm"
      style={{ background: "rgba(0,0,0,0.6)" }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onKeyDown={handleKeyDown}
        className="flex max-h-[70vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl"
      >
        <div className="flex items-center gap-3 border-b border-border px-4 py-3">
          <Search size={16} className="shrink-0 text-muted" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to a page or search students by name, @username, or ID..."
            className="flex-1 bg-transparent text-sm text-white placeholder-muted focus:outline-none"
          />
          {searching && <Spinner size="sm" />}
          <kbd className="hidden rounded border border-border bg-surface2 px-1.5 py-0.5 font-mono text-[10px] text-muted sm:inline">
            ESC
          </kbd>
        </div>

        <div className="overflow-y-auto p-2">
          {items.length === 0 ? (
            <div className="py-10 text-center text-sm text-muted">No matching pages or students</div>
          ) : (
            groups.map((group) => {
              const groupItems = items.filter((item) => item.group === group);
              if (!groupItems.length) return null;
              return (
                <div key={group} className="mb-2 last:mb-0">
                  <p className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted/80">
                    {group}
                  </p>
                  {groupItems.map((item) => {
                    const idx = items.indexOf(item);
                    const active = idx === activeIndex;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={item.onSelect}
                        className={`flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left transition-colors ${
                          active ? "bg-accent/15 text-white" : "text-muted hover:bg-surface2"
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-3">
                          <span className={active ? "text-accent" : "text-muted"}>{item.icon}</span>
                          <span className="min-w-0">
                            <span className="block truncate text-sm font-medium text-white">{item.label}</span>
                            {item.hint && (
                              <span className="block truncate text-xs text-muted">{item.hint}</span>
                            )}
                          </span>
                        </span>
                        {active && <ArrowRight size={14} className="shrink-0 text-accent" />}
                      </button>
                    );
                  })}
                </div>
              );
            })
          )}
        </div>

        <div className="flex items-center justify-between border-t border-border bg-surface2/50 px-4 py-2 text-[11px] text-muted">
          <span>↑↓ navigate · ↵ select</span>
          <span>⌘K / Ctrl+K anytime</span>
        </div>
      </div>
    </div>
  );
}
