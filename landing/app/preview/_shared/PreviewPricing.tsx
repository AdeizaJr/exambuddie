"use client";

import { useState } from "react";
import type { PricingData } from "../../lib/pricing";
import type { PreviewVariant } from "./previewData";

const BOT_URL = "https://t.me/ExamBuddieBot";

type Cycle = "daily" | "weekly" | "monthly" | "term" | "yearly";

function naira(amount: number): string {
  return `₦${amount.toLocaleString()}`;
}

export function PreviewPricing({
  pricing,
  variant,
}: {
  pricing: PricingData;
  variant: PreviewVariant;
}) {
  const [cycle, setCycle] = useState<Cycle>("term");
  const { daily_ngn, weekly_ngn, monthly_ngn, term_ngn, yearly_ngn } = pricing;

  const weeklySavings = daily_ngn * 7 - weekly_ngn;
  const termSavings = monthly_ngn * 3 - term_ngn;
  const yearlySavings = monthly_ngn * 12 - yearly_ngn;
  const yearlyPct = Math.round((yearlySavings / (monthly_ngn * 12)) * 100);

  const premiumConfig = {
    daily: {
      price: naira(daily_ngn),
      period: "/ 24 hours",
      sub: "One-off 24h Day Pass — no auto-renewal, pay only when you study",
      href: `${BOT_URL}?start=subscribe_daily`,
      cta: "Get 24h Day Pass",
      badge: "Pay As You Go",
    },
    weekly: {
      price: naira(weekly_ngn),
      period: "/ 7 days",
      sub:
        weeklySavings > 0
          ? `7 full days — save ${naira(weeklySavings)} vs daily passes, cancel anytime`
          : `7 full days of unlimited practice — cancel anytime`,
      href: `${BOT_URL}?start=subscribe_weekly`,
      cta: "Start Weekly Premium",
      badge: "7-Day Sprint",
    },
    monthly: {
      price: naira(monthly_ngn),
      period: "/ month",
      sub: `Less than ${naira(Math.round(monthly_ngn / 30))}/day — cancel anytime`,
      href: `${BOT_URL}?start=subscribe_monthly`,
      cta: "Start Monthly Premium",
      badge: "Flexible",
    },
    term: {
      price: naira(term_ngn),
      period: "/ 3 months",
      sub: `Exam-season bundle — save ${naira(termSavings)} vs monthly`,
      href: `${BOT_URL}?start=subscribe_term`,
      cta: "Get Exam-Season Bundle",
      badge: "Most Popular",
    },
    yearly: {
      price: naira(yearly_ngn),
      period: "/ year",
      sub: `${naira(Math.round(yearly_ngn / 12))}/month — save ${naira(yearlySavings)} (${yearlyPct}% off)`,
      href: `${BOT_URL}?start=subscribe_yearly`,
      cta: "Get Full-Year Access",
      badge: `Best Value · -${yearlyPct}%`,
    },
  }[cycle];

  const isEditorial = variant === "editorial";
  const isDark = variant === "dark";
  const isHybrid = variant === "hybrid";

  return (
    <div>
      {/* 5-way Billing Switcher */}
      <div className="mb-10 flex justify-center">
        <div
          className={`inline-flex flex-wrap justify-center gap-0.5 rounded-2xl p-1 sm:rounded-full ${
            isEditorial
              ? "border border-[#DDD5C7] bg-[#F4EFE6]"
              : isHybrid
                ? "border border-[#E5E0D8] bg-[#F3EFE8] dark:border-white/10 dark:bg-slate-900"
                : isDark
                  ? "border border-white/10 bg-white/[0.04]"
                  : "border border-slate-200 bg-slate-100"
          }`}
        >
          {(
            [
              { id: "daily", label: "Daily (24h)" },
              { id: "weekly", label: "Weekly (7d)" },
              { id: "monthly", label: "Monthly" },
              { id: "term", label: "Term (3 mo)", tag: `Save ${naira(termSavings)}` },
              { id: "yearly", label: "Yearly", tag: `-${yearlyPct}%` },
            ] as const
          ).map((item) => {
            const on = cycle === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setCycle(item.id)}
                className={`flex items-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold transition sm:px-4 sm:text-sm ${
                  on
                    ? isEditorial
                      ? "bg-[#1B3A6B] text-[#FAF7F2] shadow-sm"
                      : isDark
                        ? "bg-white text-slate-950 shadow-sm"
                        : isHybrid
                          ? "bg-white text-slate-900 shadow-sm dark:bg-blue-600 dark:text-white"
                          : "bg-white text-slate-900 shadow-sm"
                    : isEditorial
                      ? "text-[#4B5563] hover:text-[#141923]"
                      : isDark
                        ? "text-slate-400 hover:text-white"
                        : isHybrid
                          ? "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
                          : "text-slate-600 hover:text-slate-900"
                }`}
              >
                <span>{item.label}</span>
                {"tag" in item && (
                  <span
                    className={`hidden rounded-full px-2 py-0.5 text-[10px] font-bold sm:inline ${
                      on
                        ? isEditorial
                          ? "bg-[#DCAE57] text-[#141923]"
                          : isHybrid
                            ? "bg-emerald-500/20 text-emerald-700 dark:bg-white/20 dark:text-white"
                            : "bg-emerald-500/20 text-emerald-700"
                        : isDark
                          ? "bg-emerald-500/15 text-emerald-300"
                          : isHybrid
                            ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                            : "bg-emerald-100 text-emerald-700"
                    }`}
                  >
                    {item.tag}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* 2 Clear Cards: Free vs Premium */}
      <div className="mx-auto grid max-w-4xl gap-6 md:grid-cols-2">
        {/* Free */}
        <div
          className={`flex flex-col rounded-3xl p-7 sm:p-9 ${
            isEditorial
              ? "border border-[#DDD5C7] bg-[#FAF7F2]"
              : isHybrid
                ? "border border-[#E5E0D8] bg-white shadow-xs dark:border-white/10 dark:bg-slate-900/80"
                : isDark
                  ? "border border-white/10 bg-white/[0.03]"
                  : "border border-slate-200 bg-white shadow-sm"
          }`}
        >
          <div className="mb-6">
            <span
              className={`font-[family-name:var(--font-mono)] text-xs font-semibold tracking-wider uppercase ${
                isEditorial ? "text-[#6B7280]" : isDark ? "text-slate-400" : isHybrid ? "text-slate-500 dark:text-slate-400" : "text-slate-500"
              }`}
            >
              Free Starter
            </span>
            <div className="mt-2 flex items-baseline gap-2">
              <span
                className={`text-4xl font-bold ${
                  isEditorial
                    ? "font-[family-name:var(--font-serif)] text-5xl font-normal text-[#141923]"
                    : isDark
                      ? "font-[family-name:var(--font-jakarta)] text-white"
                      : isHybrid
                        ? "font-[family-name:var(--font-jakarta)] text-slate-900 dark:text-white"
                        : "font-[family-name:var(--font-jakarta)] text-slate-900"
                }`}
              >
                ₦0
              </span>
              <span className={`text-sm ${isDark ? "text-slate-400" : isHybrid ? "text-slate-500 dark:text-slate-400" : "text-slate-500"}`}>
                forever
              </span>
            </div>
            <p className={`mt-2 text-sm ${isDark ? "text-slate-400" : isHybrid ? "text-slate-600 dark:text-slate-400" : "text-slate-600"}`}>
              Includes a full 5-day Premium trial the moment you tap Start — no card needed.
            </p>
          </div>

          <ul className="mb-8 flex-1 space-y-3 text-sm">
            {[
              "5-day unrestricted Premium trial on signup",
              "5 questions per subject every 6 hours",
              "All 34 WAEC, JAMB & NECO subjects",
              "Instant AI explanations on every question",
              "Join friends' Challenge Rooms for free",
              "Daily Question & exam countdown",
            ].map((f) => (
              <li
                key={f}
                className={`flex items-start gap-2.5 ${
                  isDark ? "text-slate-300" : isHybrid ? "text-slate-700 dark:text-slate-300" : "text-slate-700"
                }`}
              >
                <span className="mt-0.5 text-emerald-500 font-bold">✓</span>
                <span>{f}</span>
              </li>
            ))}
          </ul>

          <a
            href={`${BOT_URL}?start=from_pricing`}
            target="_blank"
            rel="noopener noreferrer"
            className={`w-full rounded-full py-3.5 text-center text-sm font-semibold transition ${
              isEditorial
                ? "border border-[#1B3A6B] text-[#1B3A6B] hover:bg-[#1B3A6B] hover:text-[#FAF7F2]"
                : isDark
                  ? "border border-white/15 bg-white/5 text-white hover:bg-white/10"
                  : isHybrid
                    ? "border border-slate-300 bg-white text-slate-900 hover:border-slate-400 hover:bg-slate-50 dark:border-white/15 dark:bg-white/5 dark:text-white dark:hover:bg-white/10"
                    : "border border-slate-300 bg-white text-slate-900 hover:border-slate-400 hover:bg-slate-50"
            }`}
          >
            Start Free on Telegram
          </a>
        </div>

        {/* Premium */}
        <div
          className={`relative flex flex-col rounded-3xl p-7 sm:p-9 ${
            isEditorial
              ? "border-2 border-[#1B3A6B] bg-[#1B3A6B] text-[#FAF7F2] shadow-xl shadow-[#1B3A6B]/15"
              : isDark
                ? "border border-blue-400/50 bg-gradient-to-b from-blue-600/25 via-indigo-950/60 to-slate-950 text-white shadow-[0_24px_70px_-15px_rgba(37,99,235,0.45)]"
                : "bg-gradient-to-b from-blue-700 to-blue-900 text-white shadow-2xl shadow-blue-700/25 ring-1 ring-blue-500"
          }`}
        >
          <span
            className={`absolute -top-3.5 right-6 rounded-full px-3.5 py-1 text-[11px] font-bold tracking-wide uppercase shadow ${
              isEditorial
                ? "bg-[#DCAE57] text-[#141923]"
                : "bg-amber-400 text-slate-950"
            }`}
          >
            {premiumConfig.badge}
          </span>

          <div className="mb-6">
            <span className="font-[family-name:var(--font-mono)] text-xs font-semibold tracking-wider text-blue-200 uppercase">
              ExamBuddie Premium
            </span>
            <div className="mt-2 flex items-baseline gap-2">
              <span
                className={`text-4xl font-bold tabular-nums ${
                  isEditorial
                    ? "font-[family-name:var(--font-serif)] text-5xl font-normal"
                    : "font-[family-name:var(--font-jakarta)]"
                }`}
              >
                {premiumConfig.price}
              </span>
              <span className="text-sm text-blue-200">{premiumConfig.period}</span>
            </div>
            <p className="mt-2 text-sm text-blue-100/90">{premiumConfig.sub}</p>
          </div>

          <ul className="mb-8 flex-1 space-y-3 text-sm text-blue-50">
            {[
              "Unlimited past questions — zero cooldowns",
              "Timed 60-minute CBT Mock Exams",
              "Weak-Topic Drill Mode & Spaced Repetition",
              "Multi-subject practice & custom mixes",
              "Create Multiplayer Challenge Rooms",
              "Weekly Streak Freeze + performance reports",
              "Earn extra free days with /invite referrals",
            ].map((f) => (
              <li key={f} className="flex items-start gap-2.5">
                <span className="mt-0.5 text-amber-300 font-bold">✓</span>
                <span>{f}</span>
              </li>
            ))}
          </ul>

          <a
            href={premiumConfig.href}
            target="_blank"
            rel="noopener noreferrer"
            className={`w-full rounded-full py-3.5 text-center text-sm font-bold transition ${
              isEditorial
                ? "bg-[#FAF7F2] text-[#1B3A6B] hover:bg-[#F4EFE6]"
                : "bg-white text-blue-800 shadow-lg hover:bg-blue-50"
            }`}
          >
            {premiumConfig.cta} →
          </a>
        </div>
      </div>

      <p
        className={`mt-6 text-center text-xs ${
          isDark ? "text-slate-500" : isEditorial ? "text-[#6B7280]" : isHybrid ? "text-slate-500 dark:text-slate-400" : "text-slate-500"
        }`}
      >
        Pay easily with Nigerian debit card, transfer, OPay, or USSD via Paystack. Day Pass is one-off; recurring plans can be cancelled anytime inside the bot.
      </p>
    </div>
  );
}
