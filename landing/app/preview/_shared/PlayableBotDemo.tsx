"use client";

import { useState } from "react";
import { demoQuestions, type PreviewVariant } from "./previewData";

const LETTERS = ["A", "B", "C", "D"];

export function PlayableBotDemo({ variant }: { variant: PreviewVariant }) {
  const [index, setIndex] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [attempted, setAttempted] = useState(0);
  const [streak, setStreak] = useState(0);

  const q = demoQuestions[index];
  const answered = selected !== null;
  const isCorrect = selected === q.correct;

  function pickOption(i: number) {
    if (answered) return;
    setSelected(i);
    setAttempted((a) => a + 1);
    if (i === q.correct) {
      setScore((s) => s + 1);
      setStreak((st) => st + 1);
    } else {
      setStreak(0);
    }
  }

  function jumpTo(i: number) {
    setIndex(i);
    setSelected(null);
  }

  function nextQuestion() {
    setIndex((prev) => (prev + 1) % demoQuestions.length);
    setSelected(null);
  }

  const isEditorial = variant === "editorial";
  const isDark = variant === "dark";
  const isHybrid = variant === "hybrid";

  return (
    <div className="mx-auto w-full max-w-[360px]">
      {/* Subject quick-pills */}
      <div className="mb-3 flex flex-wrap justify-center gap-1.5 lg:justify-start">
        {demoQuestions.map((item, i) => {
          const active = i === index;
          const activeCls = isEditorial
            ? "border-[#1B3A6B] bg-[#1B3A6B] text-[#FAF7F2]"
            : isDark
              ? "border-blue-400/50 bg-blue-500/20 text-blue-200 shadow-sm shadow-blue-500/20"
              : "border-blue-700 bg-blue-700 text-white shadow-sm shadow-blue-600/20";
          const idleCls = isEditorial
            ? "border-[#DDD5C7] bg-[#F4EFE6] text-[#4B5563] hover:border-[#B07D2B] hover:text-[#141923]"
            : isHybrid
              ? "border-[#E5E0D8] bg-white text-slate-600 hover:border-blue-400 hover:text-blue-700 dark:border-white/10 dark:bg-slate-900 dark:text-slate-300 dark:hover:border-blue-400 dark:hover:text-white"
              : isDark
                ? "border-white/10 bg-white/[0.04] text-slate-400 hover:border-white/25 hover:text-white"
                : "border-slate-200 bg-white text-slate-600 hover:border-blue-300 hover:text-blue-700";

          return (
            <button
              key={item.id}
              onClick={() => jumpTo(i)}
              className={`rounded-full border px-2.5 py-1 text-[11px] font-medium transition ${active ? activeCls : idleCls}`}
            >
              {item.tag}
            </button>
          );
        })}
      </div>

      {/* Phone frame */}
      <div
        className={`relative overflow-hidden rounded-[2rem] p-[3px] transition-all ${
          isEditorial
            ? "bg-gradient-to-b from-[#CFC6B8] to-[#B7AC9B] shadow-2xl shadow-[#1B3A6B]/12"
            : isDark
              ? "bg-gradient-to-b from-blue-400/40 via-indigo-500/20 to-white/10 shadow-[0_24px_80px_-12px_rgba(37,99,235,0.45)]"
              : isHybrid
                ? "bg-gradient-to-b from-slate-700 via-slate-800 to-slate-950 shadow-2xl shadow-slate-900/30 dark:from-blue-400/35 dark:via-slate-700/60 dark:to-white/10 dark:shadow-blue-950/50"
                : "bg-gradient-to-b from-slate-700 via-slate-800 to-slate-950 shadow-2xl shadow-slate-900/30"
        }`}
      >
        <div className="overflow-hidden rounded-[1.82rem] bg-[#0E1621] text-white">
          {/* Status bar + Dynamic Island */}
          <div className="flex items-center justify-between bg-[#17212B] px-5 pt-2.5 pb-1.5 text-[10px] font-medium text-slate-400">
            <span className="font-[family-name:var(--font-mono)]">9:41</span>
            <div className="h-3.5 w-16 rounded-full bg-black/80" />
            <span className="font-[family-name:var(--font-mono)]">5G</span>
          </div>

          {/* Telegram chat header */}
          <div className="flex items-center justify-between border-b border-white/[0.06] bg-[#17212B] px-4 py-2.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-blue-600 to-violet-600 text-xs font-extrabold text-white shadow-inner">
                E
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <p className="text-xs font-semibold text-white">ExamBuddie</p>
                  <span className="rounded bg-blue-500/20 px-1 py-0.5 text-[9px] font-semibold text-blue-300">
                    BOT
                  </span>
                </div>
                <p className="text-[10px] text-emerald-400">online · tap an answer to try</p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 font-[family-name:var(--font-mono)] text-[10px]">
              {streak > 0 && (
                <span className="rounded-full bg-amber-500/20 px-2 py-0.5 font-semibold text-amber-300">
                  {streak} streak
                </span>
              )}
              {attempted > 0 && (
                <span className="rounded-full bg-white/10 px-2 py-0.5 text-slate-200">
                  {score}/{attempted}
                </span>
              )}
            </div>
          </div>

          {/* Chat body */}
          <div className="min-h-[340px] space-y-2.5 bg-[#0E1621] p-3.5">
            {/* Bot question bubble */}
            <div className="rounded-2xl rounded-tl-sm border border-white/[0.06] bg-[#182533] p-3.5">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-[family-name:var(--font-mono)] text-[10px] font-semibold tracking-wide text-sky-400 uppercase">
                  {q.tag} · {q.board} {q.year}
                </span>
                <span className="font-[family-name:var(--font-mono)] text-[10px] text-slate-500">
                  {index + 1}/{demoQuestions.length}
                </span>
              </div>
              <p className="text-[13px] leading-snug font-medium text-slate-100">{q.question}</p>
            </div>

            {/* Interactive Telegram inline keyboard */}
            <div className="grid grid-cols-1 gap-1.5">
              {q.options.map((opt, i) => {
                let btnStyle =
                  "border-white/[0.08] bg-[#213245] text-slate-200 hover:border-sky-400/50 hover:bg-[#294058] cursor-pointer";
                let badge = "";

                if (answered) {
                  if (i === q.correct) {
                    btnStyle = "border-emerald-500/70 bg-emerald-600/25 text-emerald-200";
                    badge = "Correct";
                  } else if (i === selected) {
                    btnStyle = "border-rose-500/70 bg-rose-600/25 text-rose-200";
                    badge = "Wrong";
                  } else {
                    btnStyle = "border-white/[0.04] bg-[#16222E] text-slate-500 opacity-70";
                  }
                }

                return (
                  <button
                    key={opt}
                    type="button"
                    onClick={() => pickOption(i)}
                    disabled={answered}
                    className={`flex items-center justify-between rounded-xl border px-3 py-2 text-left text-xs font-medium transition ${btnStyle}`}
                  >
                    <span className="flex items-center gap-2">
                      <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-black/25 font-[family-name:var(--font-mono)] text-[10px] font-bold">
                        {LETTERS[i]}
                      </span>
                      <span>{opt}</span>
                    </span>
                    {badge && (
                      <span className="font-[family-name:var(--font-mono)] text-[10px] font-semibold uppercase">
                        {badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Feedback & AI explanation */}
            {answered ? (
              <div
                className={`rounded-2xl border p-3 text-left transition-all ${
                  isCorrect
                    ? "border-emerald-500/35 bg-emerald-950/50"
                    : "border-amber-500/35 bg-amber-950/40"
                }`}
              >
                <div className="mb-1 flex items-center justify-between">
                  <span
                    className={`text-[11px] font-bold ${
                      isCorrect ? "text-emerald-400" : "text-amber-300"
                    }`}
                  >
                    {isCorrect ? "Spot on — +10 XP" : `Answer: ${LETTERS[q.correct]}`}
                  </span>
                  <span className="font-[family-name:var(--font-mono)] text-[10px] text-slate-400">
                    AI Tutor
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed text-slate-200">{q.explanation}</p>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-white/10 bg-white/[0.02] px-3 py-2.5 text-center text-[11px] text-slate-400">
                Pick an option above to see the instant AI explanation
              </div>
            )}

            {/* Footer controls */}
            <div className="flex items-center justify-between pt-1">
              <span className="font-[family-name:var(--font-mono)] text-[10px] text-slate-500">
                /practice · interactive demo
              </span>
              <button
                type="button"
                onClick={nextQuestion}
                className="rounded-full bg-blue-600 px-3.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-blue-500"
              >
                {answered ? "Next question →" : "Skip →"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
