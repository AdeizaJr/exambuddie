import React from "react";

export function StatGridSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      {Array.from({ length: count }, (_, i) => (
        <div
          key={i}
          className="animate-pulse rounded-xl border border-border bg-surface p-5 space-y-4"
        >
          <div className="flex items-center justify-between">
            <div className="h-3.5 w-24 rounded bg-surface2" />
            <div className="h-9 w-9 rounded-lg bg-surface2" />
          </div>
          <div className="space-y-2">
            <div className="h-8 w-20 rounded bg-surface2" />
            <div className="h-3 w-32 rounded bg-surface2" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function TableSkeleton({ rows = 6, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="animate-pulse divide-y divide-border">
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="flex items-center gap-4 px-4 py-3.5">
          {Array.from({ length: cols }, (_, c) => (
            <div
              key={c}
              className="h-3.5 rounded bg-surface2"
              style={{ width: c === 0 ? "26%" : `${Math.max(10, Math.floor(68 / cols))}%` }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
