"use client";
import { useState, useEffect } from "react";
import { usePathname } from "next/navigation";
import { ThemeToggle } from "../theme-toggle";

// Tag the bot link with the section the visitor is in, so the bot can record where
// new users joined from (blog, waec, jamb, neco, else the main landing page).
function botUrlFor(pathname: string): string {
  const section = pathname.split("/")[1];
  const page = ["blog", "waec", "jamb", "neco"].includes(section) ? section : "landing";
  return `https://t.me/ExamBuddieBot?start=from_${page}`;
}

export function Nav() {
  const [menuOpen, setMenuOpen] = useState(false);
  const BOT_URL = botUrlFor(usePathname() ?? "/");

  useEffect(() => {
    if (!menuOpen) return;
    const handler = (e: KeyboardEvent) => { if (e.key === "Escape") setMenuOpen(false); };
    document.addEventListener("keydown", handler);
    return () => document.removeEventListener("keydown", handler);
  }, [menuOpen]);

  return (
    <nav className="fixed inset-x-0 top-0 z-50 border-b border-slate-100 bg-white/80 backdrop-blur dark:border-slate-800 dark:bg-slate-950/80">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <a href="/" className="flex items-center gap-2">
          <img
            src="/logo.png"
            alt="ExamBuddie"
            width={32}
            height={32}
            className="h-8 w-8 shrink-0"
          />
          <span className="text-lg font-bold text-blue-700 sm:text-xl dark:text-blue-400">ExamBuddie</span>
        </a>
        <div className="hidden items-center gap-8 text-sm font-medium text-slate-600 md:flex dark:text-slate-300">
          <a href="/#features" className="transition-colors hover:text-slate-900 dark:hover:text-white">Features</a>
          <a href="/#subjects" className="transition-colors hover:text-slate-900 dark:hover:text-white">Subjects</a>
          <a href="/waec" className="transition-colors hover:text-slate-900 dark:hover:text-white">WAEC</a>
          <a href="/jamb" className="transition-colors hover:text-slate-900 dark:hover:text-white">JAMB</a>
          <a href="/neco" className="transition-colors hover:text-slate-900 dark:hover:text-white">NECO</a>
          <a href="/#pricing" className="transition-colors hover:text-slate-900 dark:hover:text-white">Pricing</a>
          <a href="/#faq" className="transition-colors hover:text-slate-900 dark:hover:text-white">FAQ</a>
          <a href="/blog" className="transition-colors hover:text-slate-900 dark:hover:text-white">Blog</a>
        </div>
        <div className="flex items-center gap-2">
          <ThemeToggle />
          <a
            href={BOT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="rounded-full bg-blue-700 px-3 py-2 text-xs font-semibold whitespace-nowrap text-white transition-colors hover:bg-blue-800 sm:px-4 sm:text-sm"
          >
            <span className="md:hidden">Open Bot</span>
            <span className="hidden md:inline">Open in Telegram</span>
          </a>
          <button
            onClick={() => setMenuOpen((o) => !o)}
            className="flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 transition-colors hover:bg-slate-100 md:hidden dark:text-slate-300 dark:hover:bg-slate-800"
            aria-label="Toggle menu"
            aria-expanded={menuOpen}
          >
            {menuOpen ? (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            ) : (
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <line x1="3" y1="6" x2="21" y2="6" /><line x1="3" y1="12" x2="21" y2="12" /><line x1="3" y1="18" x2="21" y2="18" />
              </svg>
            )}
          </button>
        </div>
      </div>
      {menuOpen && (
        <div className="border-t border-slate-100 bg-white px-4 py-4 md:hidden dark:border-slate-800 dark:bg-slate-950">
          <div className="flex flex-col gap-4 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a href="/#features" onClick={() => setMenuOpen(false)} className="hover:text-slate-900 dark:hover:text-white">Features</a>
            <a href="/#subjects" onClick={() => setMenuOpen(false)} className="hover:text-slate-900 dark:hover:text-white">Subjects</a>
            <a href="/waec" onClick={() => setMenuOpen(false)} className="hover:text-slate-900 dark:hover:text-white">WAEC</a>
            <a href="/jamb" onClick={() => setMenuOpen(false)} className="hover:text-slate-900 dark:hover:text-white">JAMB</a>
            <a href="/neco" onClick={() => setMenuOpen(false)} className="hover:text-slate-900 dark:hover:text-white">NECO</a>
            <a href="/#pricing" onClick={() => setMenuOpen(false)} className="hover:text-slate-900 dark:hover:text-white">Pricing</a>
            <a href="/#faq" onClick={() => setMenuOpen(false)} className="hover:text-slate-900 dark:hover:text-white">FAQ</a>
            <a href="/blog" onClick={() => setMenuOpen(false)} className="hover:text-slate-900 dark:hover:text-white">Blog</a>
          </div>
        </div>
      )}
    </nav>
  );
}
