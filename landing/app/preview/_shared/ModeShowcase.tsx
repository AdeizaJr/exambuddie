"use client";

import { useState, useEffect } from "react";
import type { PreviewVariant } from "./previewData";

type ModeId = "practice" | "timed" | "drill" | "challenge";

const modes: {
  id: ModeId;
  label: string;
  tag: string;
  command: string;
  title: string;
  desc: string;
  bullets: string[];
  tier: string;
}[] = [
  {
    id: "practice",
    label: "Practice Mode",
    tag: "Free & Premium",
    command: "/practice",
    title: "41,000 past questions. Every answer explained.",
    desc: "Work through authentic 2010–2025 WAEC, JAMB and NECO questions at your own pace. Every attempt unlocks a clear step-by-step breakdown of why the answer works.",
    bullets: [
      "Real exam papers across 34 subjects",
      "Instant AI explanation after every option",
      "Bookmark tricky questions for exam-week revision",
    ],
    tier: "Included free",
  },
  {
    id: "timed",
    label: "Timed CBT Mock",
    tag: "Exam Simulation",
    command: "/quiz",
    title: "Real exam pressure. Before exam day.",
    desc: "50 questions in 60 minutes under authentic CBT timing. Finish with a topic-by-topic breakdown and a WhatsApp-ready score card to track improvement.",
    bullets: [
      "Full 60-minute timed mock conditions",
      "Per-topic accuracy breakdown on completion",
      "Compare mock scores across attempts",
    ],
    tier: "Premium · 5-day trial",
  },
  {
    id: "drill",
    label: "Weak-Topic Drill",
    tag: "Adaptive AI",
    command: "/drill",
    title: "Automatically zeroes in on where you lose marks.",
    desc: "ExamBuddie tracks every sub-topic you attempt. When Organic Chemistry or Waves drops below target, Drill Mode hammers those exact gaps until your accuracy climbs.",
    bullets: [
      "Detects weak sub-topics from your real history",
      "Spaced repetition brings missed questions back",
      "Focused sets so you stop wasting study hours",
    ],
    tier: "Premium · 5-day trial",
  },
  {
    id: "challenge",
    label: "Challenge Room",
    tag: "Multiplayer",
    command: "/challenge",
    title: "Turn revision into a live race with classmates.",
    desc: "Spin up a Challenge Room, drop the invite link on WhatsApp, and race up to 10 friends through identical questions with a live scoreboard at the finish.",
    bullets: [
      "One-tap WhatsApp or Telegram room invite",
      "Auto-starts the moment everyone taps Ready",
      "Friends can join for free — even without Premium",
    ],
    tier: "Create with Premium · Join free",
  },
];

export function ModeShowcase({ variant }: { variant: PreviewVariant }) {
  const [active, setActive] = useState<ModeId>("practice");
  const [secondsLeft, setSecondsLeft] = useState(41 * 60 + 14);
  const [drillTarget, setDrillTarget] = useState("Organic Chemistry");

  useEffect(() => {
    if (active !== "timed") return;
    const t = setInterval(() => {
      setSecondsLeft((s) => (s > 0 ? s - 1 : 41 * 60 + 14));
    }, 1000);
    return () => clearInterval(t);
  }, [active]);

  const mins = String(Math.floor(secondsLeft / 60)).padStart(2, "0");
  const secs = String(secondsLeft % 60).padStart(2, "0");
  const current = modes.find((m) => m.id === active)!;

  const isEditorial = variant === "editorial";
  const isDark = variant === "dark";
  const isHybrid = variant === "hybrid";

  return (
    <div>
      {/* Tabs */}
      <div
        className={`mb-8 flex flex-wrap gap-2 ${
          isEditorial ? "border-b border-[#E4DDD1] pb-4" : ""
        }`}
      >
        {modes.map((m) => {
          const on = m.id === active;
          const activeCls = isEditorial
            ? "bg-[#1B3A6B] text-[#FAF7F2] border-[#1B3A6B]"
            : isDark
              ? "bg-blue-600 text-white border-blue-500 shadow-lg shadow-blue-600/30"
              : isHybrid
                ? "bg-slate-900 text-white border-slate-900 shadow-sm dark:bg-blue-600 dark:border-blue-500 dark:shadow-blue-600/25"
                : "bg-slate-900 text-white border-slate-900 shadow-sm";
          const idleCls = isEditorial
            ? "bg-[#F4EFE6] text-[#4B5563] border-[#DDD5C7] hover:border-[#1B3A6B] hover:text-[#141923]"
            : isHybrid
              ? "bg-white text-slate-600 border-[#E5E0D8] hover:border-blue-400 hover:text-slate-900 dark:bg-slate-900 dark:text-slate-300 dark:border-white/10 dark:hover:border-blue-400 dark:hover:text-white"
              : isDark
                ? "bg-white/[0.04] text-slate-400 border-white/10 hover:bg-white/[0.08] hover:text-white"
                : "bg-white text-slate-600 border-slate-200 hover:border-slate-300 hover:text-slate-900";

          return (
            <button
              key={m.id}
              type="button"
              onClick={() => setActive(m.id)}
              className={`flex items-center gap-2 rounded-full border px-4 py-2 text-xs font-semibold transition sm:text-sm ${
                on ? activeCls : idleCls
              }`}
            >
              <span>{m.label}</span>
              <span
                className={`hidden font-[family-name:var(--font-mono)] text-[10px] sm:inline ${
                  on ? "opacity-80" : "opacity-55"
                }`}
              >
                {m.command}
              </span>
            </button>
          );
        })}
      </div>

      {/* Stage container */}
      <div
        className={`grid items-center gap-8 rounded-3xl p-6 sm:p-10 lg:grid-cols-12 lg:gap-12 ${
          isEditorial
            ? "border border-[#DDD5C7] bg-[#F4EFE6]"
            : isDark
              ? "border border-white/10 bg-gradient-to-br from-slate-900/90 via-[#0D1322] to-slate-950"
              : isHybrid
                ? "bg-slate-950 text-white shadow-2xl shadow-slate-900/15 dark:border dark:border-white/10 dark:bg-slate-900/90 dark:shadow-black/40"
                : "bg-slate-950 text-white shadow-2xl shadow-slate-900/15"
        }`}
      >
        {/* Left: Copy */}
        <div className="lg:col-span-6">
          <div className="mb-4 flex items-center gap-2.5">
            <span
              className={`rounded-full px-3 py-1 font-[family-name:var(--font-mono)] text-[11px] font-semibold ${
                isEditorial
                  ? "bg-[#1B3A6B]/10 text-[#1B3A6B]"
                  : "bg-blue-500/15 text-blue-300"
              }`}
            >
              {current.command}
            </span>
            <span
              className={`text-xs font-medium ${
                isEditorial ? "text-[#8A611C]" : "text-amber-300"
              }`}
            >
              {current.tier}
            </span>
          </div>

          <h3
            className={`text-2xl leading-tight font-bold sm:text-3xl ${
              isEditorial
                ? "font-[family-name:var(--font-serif)] text-3xl font-normal text-[#141923] sm:text-4xl"
                : "font-[family-name:var(--font-jakarta)] text-white"
            }`}
          >
            {current.title}
          </h3>
          <p
            className={`mt-4 text-sm leading-relaxed sm:text-base ${
              isEditorial ? "text-[#4B5563]" : "text-slate-300"
            }`}
          >
            {current.desc}
          </p>

          <ul className="mt-6 space-y-2.5">
            {current.bullets.map((b) => (
              <li
                key={b}
                className={`flex items-start gap-2.5 text-sm ${
                  isEditorial ? "text-[#1F2937]" : "text-slate-200"
                }`}
              >
                <span
                  className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${
                    isEditorial
                      ? "bg-[#1B3A6B] text-[#FAF7F2]"
                      : "bg-emerald-500/20 text-emerald-400"
                  }`}
                >
                  ✓
                </span>
                <span>{b}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Right: Interactive visual card */}
        <div className="lg:col-span-6">
          {active === "practice" && (
            <div className="rounded-2xl border border-white/10 bg-[#111827] p-5 text-white shadow-xl">
              <div className="mb-3 flex items-center justify-between">
                <span className="font-[family-name:var(--font-mono)] text-[11px] font-semibold text-sky-400">
                  CHEMISTRY · WAEC 2023
                </span>
                <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                  Bookmarked
                </span>
              </div>
              <p className="mb-4 text-sm font-medium text-white">
                Which of the following salts will undergo hydrolysis in water to form an acidic solution?
              </p>
              <div className="space-y-2">
                {[
                  ["A. Na₂CO₃", false],
                  ["B. NH₄Cl", true],
                  ["C. KCl", false],
                  ["D. CH₃COONa", false],
                ].map(([label, right]) => (
                  <div
                    key={String(label)}
                    className={`flex items-center justify-between rounded-xl px-3.5 py-2.5 text-xs font-medium ${
                      right
                        ? "border border-emerald-500/60 bg-emerald-600/25 text-emerald-200"
                        : "bg-slate-800/80 text-slate-400"
                    }`}
                  >
                    <span>{String(label)}</span>
                    {right && (
                      <span className="font-[family-name:var(--font-mono)] text-[10px] text-emerald-300">
                        CORRECT ✓
                      </span>
                    )}
                  </div>
                ))}
              </div>
              <div className="mt-4 rounded-xl border border-emerald-500/25 bg-emerald-950/40 p-3.5">
                <p className="font-[family-name:var(--font-mono)] text-[10px] font-semibold text-emerald-400 uppercase">
                  AI Explanation
                </p>
                <p className="mt-1 text-xs leading-relaxed text-emerald-100/90">
                  NH₄Cl is formed from a strong acid (HCl) and a weak base (NH₃). In water, NH₄⁺ donates H⁺ ions, making the solution acidic (pH &lt; 7).
                </p>
              </div>
            </div>
          )}

          {active === "timed" && (
            <div className="rounded-2xl border border-white/10 bg-[#111827] p-5 text-white shadow-xl">
              <div className="mb-3 flex items-center justify-between">
                <span className="font-[family-name:var(--font-mono)] text-xs text-slate-400">
                  PHYSICS CBT · Q35 / 50
                </span>
                <span className="rounded-full border border-rose-500/40 bg-rose-500/15 px-3 py-1 font-[family-name:var(--font-mono)] text-xs font-bold text-rose-300 tabular-nums">
                  {mins}:{secs} left
                </span>
              </div>
              <div className="mb-5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                <div className="h-full w-[70%] rounded-full bg-gradient-to-r from-blue-500 to-sky-400" />
              </div>
              <p className="mb-4 text-sm font-medium text-white">
                The speed of electromagnetic waves in a vacuum is approximately:
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                {["A. 3 × 10⁸ m/s", "B. 3 × 10⁶ m/s", "C. 3 × 10¹⁰ m/s", "D. 3 × 10⁴ m/s"].map(
                  (opt, idx) => (
                    <div
                      key={opt}
                      className={`rounded-xl border px-3 py-2.5 text-center font-[family-name:var(--font-mono)] text-xs font-semibold ${
                        idx === 0
                          ? "border-blue-400 bg-blue-600 text-white shadow-lg shadow-blue-600/30"
                          : "border-white/10 bg-slate-800/80 text-slate-300"
                      }`}
                    >
                      {opt}
                    </div>
                  )
                )}
              </div>
              <div className="mt-5 grid grid-cols-3 gap-2 border-t border-white/10 pt-4 text-center">
                <div>
                  <p className="font-[family-name:var(--font-mono)] text-sm font-bold text-white">28</p>
                  <p className="text-[10px] text-slate-400">Correct</p>
                </div>
                <div>
                  <p className="font-[family-name:var(--font-mono)] text-sm font-bold text-emerald-400">80%</p>
                  <p className="text-[10px] text-slate-400">Pace accuracy</p>
                </div>
                <div>
                  <p className="font-[family-name:var(--font-mono)] text-sm font-bold text-amber-300">B2</p>
                  <p className="text-[10px] text-slate-400">Projected</p>
                </div>
              </div>
            </div>
          )}

          {active === "drill" && (
            <div className="rounded-2xl border border-white/10 bg-[#111827] p-5 text-white shadow-xl">
              <div className="mb-4 flex items-center justify-between">
                <p className="text-sm font-bold text-white">Weak-topic radar</p>
                <span className="font-[family-name:var(--font-mono)] text-[10px] text-slate-400">
                  TAP TO SELECT
                </span>
              </div>
              <div className="space-y-3">
                {[
                  { topic: "Organic Chemistry", pct: 42, missed: 14, color: "bg-rose-500", text: "text-rose-400" },
                  { topic: "Electromagnetic Waves", pct: 55, missed: 9, color: "bg-amber-400", text: "text-amber-300" },
                  { topic: "Genetic Inheritance", pct: 64, missed: 6, color: "bg-sky-400", text: "text-sky-300" },
                ].map((item) => {
                  const chosen = drillTarget === item.topic;
                  return (
                    <button
                      key={item.topic}
                      type="button"
                      onClick={() => setDrillTarget(item.topic)}
                      className={`block w-full rounded-xl border p-3 text-left transition ${
                        chosen
                          ? "border-blue-500/70 bg-blue-950/40"
                          : "border-white/[0.06] bg-slate-900/70 hover:border-white/15"
                      }`}
                    >
                      <div className="mb-1.5 flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-100">{item.topic}</span>
                        <span className={`font-[family-name:var(--font-mono)] font-bold ${item.text}`}>
                          {item.pct}% · {item.missed} missed
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-800">
                        <div className={`h-1.5 rounded-full ${item.color}`} style={{ width: `${item.pct}%` }} />
                      </div>
                    </button>
                  );
                })}
              </div>
              <div className="mt-4 flex items-center justify-between rounded-xl bg-blue-600 px-4 py-3 text-xs font-bold text-white">
                <span>Drill {drillTarget} (15 targeted Qs)</span>
                <span>→</span>
              </div>
            </div>
          )}

          {active === "challenge" && (
            <div className="rounded-2xl border border-white/10 bg-[#111827] p-5 text-white shadow-xl">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <p className="text-sm font-bold text-white">SS3 Science Sprint</p>
                  <p className="font-[family-name:var(--font-mono)] text-[10px] text-slate-400">
                    ROOM AB7X2K · 6 PLAYERS · LIVE
                  </p>
                </div>
                <span className="flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-1 text-[10px] font-semibold text-emerald-300">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                  Round 8/10
                </span>
              </div>
              <div className="space-y-2">
                {[
                  { rank: 1, name: "You", score: 8, pct: 80, me: true },
                  { rank: 2, name: "Tobiloba", score: 7, pct: 70, me: false },
                  { rank: 3, name: "Halima", score: 6, pct: 60, me: false },
                  { rank: 4, name: "Chisom", score: 5, pct: 50, me: false },
                ].map((p) => (
                  <div
                    key={p.name}
                    className={`flex items-center justify-between rounded-xl border px-3.5 py-2.5 ${
                      p.me
                        ? "border-blue-500/60 bg-blue-600/20"
                        : "border-white/[0.06] bg-slate-900/70"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span
                        className={`flex h-6 w-6 items-center justify-center rounded-full font-[family-name:var(--font-mono)] text-xs font-bold ${
                          p.rank === 1
                            ? "bg-amber-400 text-slate-950"
                            : "bg-slate-800 text-slate-300"
                        }`}
                      >
                        {p.rank}
                      </span>
                      <span className="text-xs font-semibold text-white">{p.name}</span>
                    </div>
                    <span className="font-[family-name:var(--font-mono)] text-xs font-bold text-emerald-300">
                      {p.score}/10
                    </span>
                  </div>
                ))}
              </div>
              <p className="mt-4 text-center font-[family-name:var(--font-mono)] text-[10px] text-slate-400">
                Invite link shared via WhatsApp · Anyone joins free
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
