"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

const variants = [
  { href: "/preview/edtech", label: "1. EdTech", dot: "bg-blue-500" },
  { href: "/preview/dark", label: "2. Dark", dot: "bg-indigo-400" },
  { href: "/preview/editorial", label: "3. Editorial", dot: "bg-amber-600" },
  { href: "/preview/hybrid", label: "4. Hybrid ★", dot: "bg-emerald-400" },
  { href: "/", label: "Live", dot: "bg-slate-400" },
];

export function PreviewSwitcher() {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);

  if (collapsed) {
    return (
      <button
        onClick={() => setCollapsed(false)}
        className="fixed right-4 bottom-4 z-[70] flex items-center gap-2 rounded-full border border-white/15 bg-slate-950/90 px-4 py-2 text-xs font-semibold text-white shadow-2xl backdrop-blur-md transition hover:bg-slate-900"
      >
        <span className="h-2 w-2 rounded-full bg-emerald-400" />
        Switch Design
      </button>
    );
  }

  return (
    <div className="fixed bottom-4 left-1/2 z-[70] -translate-x-1/2 max-w-[95vw]">
      <div className="flex items-center gap-1 rounded-full border border-white/15 bg-slate-950/92 p-1.5 text-white shadow-2xl shadow-black/40 backdrop-blur-xl">
        <Link
          href="/preview"
          className="hidden rounded-full px-2.5 py-1.5 text-[11px] font-semibold tracking-wider text-slate-400 uppercase transition hover:text-white sm:inline-block"
        >
          Previews
        </Link>
        <span className="hidden h-4 w-px bg-white/15 sm:inline-block" />
        <div className="flex items-center gap-1 overflow-x-auto">
          {variants.map(({ href, label, dot }) => {
            const active = pathname === href;
            return (
              <Link
                key={href}
                href={href}
                className={`flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium whitespace-nowrap transition ${
                  active
                    ? "bg-white text-slate-950 shadow-sm"
                    : "text-slate-300 hover:bg-white/10 hover:text-white"
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
                {label}
              </Link>
            );
          })}
        </div>
        <button
          onClick={() => setCollapsed(true)}
          aria-label="Hide preview switcher"
          className="ml-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-white/10 hover:text-white"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </div>
    </div>
  );
}
