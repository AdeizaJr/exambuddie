"use client";

import { useState } from "react";
import { faqs } from "../../data/faqs";
import type { PreviewVariant } from "./previewData";

export function PreviewFaq({ variant }: { variant: PreviewVariant }) {
  const [open, setOpen] = useState<number | null>(0);
  const isEditorial = variant === "editorial";
  const isDark = variant === "dark";
  const isHybrid = variant === "hybrid";

  return (
    <div
      className={`divide-y ${
        isEditorial
          ? "divide-[#E4DDD1] border-y border-[#E4DDD1]"
          : isDark
            ? "divide-white/10 border-y border-white/10"
            : isHybrid
              ? "divide-slate-200 border-y border-slate-200 dark:divide-white/10 dark:border-white/10"
              : "divide-slate-200 border-y border-slate-200"
      }`}
    >
      {faqs.slice(0, 8).map(({ q, a }, i) => {
        const isOpen = open === i;
        return (
          <div key={q}>
            <h3>
              <button
                type="button"
                aria-expanded={isOpen}
                onClick={() => setOpen(isOpen ? null : i)}
                className="flex w-full items-center justify-between gap-4 py-5 text-left transition"
              >
                <span
                  className={`text-sm font-semibold sm:text-base ${
                    isEditorial
                      ? "text-[#141923]"
                      : isDark
                        ? "text-white"
                        : isHybrid
                          ? "text-slate-900 dark:text-white"
                          : "text-slate-900"
                  }`}
                >
                  {q}
                </span>
                <span
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-sm transition-transform duration-200 ${
                    isOpen ? "rotate-45" : ""
                  } ${
                    isEditorial
                      ? "border-[#DDD5C7] text-[#1B3A6B]"
                      : isDark
                        ? "border-white/15 text-slate-300"
                        : isHybrid
                          ? "border-slate-200 text-slate-500 dark:border-white/15 dark:text-slate-300"
                          : "border-slate-200 text-slate-500"
                  }`}
                >
                  +
                </span>
              </button>
            </h3>
            <div
              className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                isOpen ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
              }`}
            >
              <div className="overflow-hidden">
                <p
                  className={`pb-5 text-sm leading-relaxed sm:text-base ${
                    isEditorial
                      ? "text-[#4B5563]"
                      : isDark
                        ? "text-slate-400"
                        : isHybrid
                          ? "text-slate-600 dark:text-slate-400"
                          : "text-slate-600"
                  }`}
                >
                  {a}
                </p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
