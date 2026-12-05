"use client";

import Link from "next/link";
import { useState } from "react";
import { ThemeToggle } from "../../theme-toggle";
import { BOT_URL_LANDING, type PreviewVariant } from "./previewData";

export function PreviewNav({ variant }: { variant: PreviewVariant }) {
  const [examsOpen, setExamsOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const isEditorial = variant === "editorial";
  const isDark = variant === "dark";
  const isHybrid = variant === "hybrid";

  return (
    <header className="fixed inset-x-0 top-0 z-50 px-4 pt-3 sm:px-6">
      <div
        className={`mx-auto flex h-14 max-w-6xl items-center justify-between px-4 transition sm:px-5 ${
          isEditorial
            ? "rounded-xl border border-[#DDD5C7] bg-[#FAF7F2]/92 shadow-sm backdrop-blur-md"
            : isHybrid
              ? "rounded-full border border-[#E5E0D8] bg-[#FAF8F5]/90 shadow-sm shadow-slate-900/5 backdrop-blur-xl dark:border-white/10 dark:bg-[#0B0F1A]/85 dark:shadow-black/30"
              : isDark
                ? "rounded-full border border-white/10 bg-[#0A0E1A]/85 shadow-lg shadow-black/30 backdrop-blur-xl"
                : "rounded-full border border-slate-200/80 bg-white/85 shadow-sm shadow-slate-900/5 backdrop-blur-xl"
        }`}
      >
        {/* Brand */}
        <a href="#top" className="flex items-center gap-2.5">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" className="h-7 w-7 shrink-0">
            <defs>
              <linearGradient id={`logo-${variant}`} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor={isEditorial ? "#1B3A6B" : "#1D4ED8"} />
                <stop offset="100%" stopColor={isEditorial ? "#0F2445" : "#6D28D9"} />
              </linearGradient>
            </defs>
            <rect width="32" height="32" rx="7" fill={`url(#logo-${variant})`} />
            <rect x="6" y="6" width="4" height="20" rx="1" fill="white" />
            <rect x="6" y="6" width="18" height="5" rx="1" fill="white" />
            <rect x="6" y="13.5" width="13" height="4" rx="1" fill="white" />
            <rect x="6" y="21" width="18" height="5" rx="1" fill="white" />
            <path d="M26,22 L26.8,24.5 L29.5,25.2 L26.8,26 L26,28.5 L25.2,26 L22.5,25.2 L25.2,24.5 Z" fill="#FDE68A" />
          </svg>
          <span
            className={`text-base font-bold tracking-tight ${
              isEditorial
                ? "font-[family-name:var(--font-serif)] text-xl font-normal text-[#141923]"
                : isDark
                  ? "font-[family-name:var(--font-jakarta)] text-white"
                  : isHybrid
                    ? "font-[family-name:var(--font-jakarta)] text-slate-900 dark:text-white"
                    : "font-[family-name:var(--font-jakarta)] text-slate-900"
            }`}
          >
            ExamBuddie
          </span>
        </a>

        {/* Desktop links — streamlined to 5 items */}
        <nav
          className={`hidden items-center gap-7 text-sm font-medium md:flex ${
            isEditorial
              ? "text-[#4B5563]"
              : isDark
                ? "text-slate-300"
                : isHybrid
                  ? "text-slate-600 dark:text-slate-300"
                  : "text-slate-600"
          }`}
        >
          <a href="#modes" className="transition hover:opacity-100 hover:text-blue-600">
            Features
          </a>

          {/* Exams dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setExamsOpen((o) => !o)}
              onBlur={() => setTimeout(() => setExamsOpen(false), 160)}
              className="flex items-center gap-1 transition hover:text-blue-600"
            >
              Exams
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
            {examsOpen && (
              <div
                className={`absolute top-9 left-0 w-44 rounded-2xl border p-1.5 shadow-xl ${
                  isEditorial
                    ? "border-[#DDD5C7] bg-[#FAF7F2] text-[#141923]"
                    : isDark
                      ? "border-white/10 bg-[#0F1629] text-white"
                      : isHybrid
                        ? "border-slate-200 bg-white text-slate-900 dark:border-white/10 dark:bg-[#111827] dark:text-white"
                        : "border-slate-200 bg-white text-slate-900"
                }`}
              >
                {[
                  { label: "WAEC Past Questions", href: "/waec" },
                  { label: "JAMB CBT Practice", href: "/jamb" },
                  { label: "NECO Past Questions", href: "/neco" },
                ].map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`block rounded-xl px-3 py-2 text-xs font-medium transition ${
                      isDark
                        ? "hover:bg-white/10"
                        : isHybrid
                          ? "hover:bg-slate-100 dark:hover:bg-white/10"
                          : "hover:bg-slate-100"
                    }`}
                  >
                    {item.label}
                  </Link>
                ))}
              </div>
            )}
          </div>

          <a href="#subjects" className="transition hover:text-blue-600">
            Subjects
          </a>
          <a href="#pricing" className="transition hover:text-blue-600">
            Pricing
          </a>
          <Link href="/blog" className="transition hover:text-blue-600">
            Blog
          </Link>
        </nav>

        {/* Actions */}
        <div className="flex items-center gap-2">
          {isHybrid && <ThemeToggle className="rounded-full" />}
          <a
            href={BOT_URL_LANDING}
            target="_blank"
            rel="noopener noreferrer"
            className={`rounded-full px-4 py-2 text-xs font-semibold transition sm:text-sm ${
              isEditorial
                ? "bg-[#1B3A6B] text-[#FAF7F2] hover:bg-[#142C52]"
                : isDark
                  ? "bg-blue-600 text-white shadow-md shadow-blue-600/30 hover:bg-blue-500"
                  : "bg-blue-700 text-white hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
            }`}
          >
            <span className="sm:hidden">Open Bot</span>
            <span className="hidden sm:inline">Open in Telegram</span>
          </a>
          <button
            type="button"
            onClick={() => setMobileOpen((o) => !o)}
            aria-label="Toggle menu"
            className={`flex h-9 w-9 items-center justify-center rounded-full md:hidden ${
              isDark
                ? "text-slate-300 hover:bg-white/10"
                : isHybrid
                  ? "text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10"
                  : "text-slate-700 hover:bg-slate-100"
            }`}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              {mobileOpen ? (
                <path d="M18 6 6 18M6 6l12 12" />
              ) : (
                <path d="M4 7h16M4 12h16M4 17h16" />
              )}
            </svg>
          </button>
        </div>
      </div>

      {/* Mobile menu */}
      {mobileOpen && (
        <div
          className={`mx-auto mt-2 max-w-6xl rounded-2xl border p-4 shadow-xl md:hidden ${
            isEditorial
              ? "border-[#DDD5C7] bg-[#FAF7F2] text-[#141923]"
              : isDark
                ? "border-white/10 bg-[#0D1322] text-white"
                : isHybrid
                  ? "border-slate-200 bg-white text-slate-900 dark:border-white/10 dark:bg-[#111827] dark:text-white"
                  : "border-slate-200 bg-white text-slate-900"
          }`}
        >
          <div className="flex flex-col gap-3 text-sm font-medium">
            <a href="#modes" onClick={() => setMobileOpen(false)}>Features</a>
            <Link href="/waec" onClick={() => setMobileOpen(false)}>WAEC</Link>
            <Link href="/jamb" onClick={() => setMobileOpen(false)}>JAMB</Link>
            <Link href="/neco" onClick={() => setMobileOpen(false)}>NECO</Link>
            <a href="#subjects" onClick={() => setMobileOpen(false)}>Subjects</a>
            <a href="#pricing" onClick={() => setMobileOpen(false)}>Pricing</a>
            <Link href="/blog" onClick={() => setMobileOpen(false)}>Blog</Link>
          </div>
        </div>
      )}
    </header>
  );
}
