import Link from "next/link";

const options = [
  {
    href: "/preview/edtech",
    number: "01",
    tag: "Recommended",
    title: "Crisp Modern EdTech",
    subtitle: "Light-first canvas · High-contrast dark product showcase · Cobalt + Gold",
    description:
      "Clean, airy light mode built for instant clarity with a dark showcase stage, playable Telegram hero demo, visual Bento grid, and streamlined conversion flow.",
    swatches: ["#FAFBFD", "#1D4ED8", "#0F172A", "#DCAE57"],
    previewBg: "from-blue-50 via-white to-slate-100 text-slate-900 border-slate-200",
    pillCls: "bg-blue-700 text-white",
  },
  {
    href: "/preview/dark",
    number: "02",
    tag: "High-Energy Student Focus",
    title: "Dark-First Tech & Gaming",
    subtitle: "Obsidian dark canvas · Electric cobalt & emerald glows · XP & Streaks",
    description:
      "Built to feel like a flagship developer/gaming product (Linear / Raycast / Duolingo dark). Highlights ranks, streaks, Challenge Rooms, and instant momentum.",
    swatches: ["#07090F", "#2563EB", "#10B981", "#F59E0B"],
    previewBg: "from-[#0B1020] via-[#07090F] to-slate-950 text-white border-white/15",
    pillCls: "bg-indigo-500 text-white",
  },
  {
    href: "/preview/editorial",
    number: "03",
    tag: "High Parent & Teacher Trust",
    title: "Editorial Academic",
    subtitle: "Warm ivory paper · Instrument Serif + Geist · Deep Academic Navy & Gold",
    description:
      "Refined study-guide and university-press aesthetic. Elevates the NYSC founder letter, structured syllabus directory, and trustworthy transparent tuition.",
    swatches: ["#FAF7F2", "#1B3A6B", "#B07D2B", "#141923"],
    previewBg: "from-[#FAF7F2] via-[#F4EFE6] to-[#EDE5D8] text-[#141923] border-[#DDD5C7]",
    pillCls: "bg-[#1B3A6B] text-[#FAF7F2]",
  },
  {
    href: "/preview/hybrid",
    number: "04",
    tag: "Best of Both",
    title: "Editorial × Modern EdTech",
    subtitle: "Warm alabaster + Cobalt & Gold · Bold Sans + Italic Serif · Dark Stage & Bento",
    description:
      "Blends Editorial's warmth, typography accents, and standout NYSC founder letter with Modern EdTech's cobalt energy, dark interactive showcase, and visual Bento grid.",
    swatches: ["#FAF8F5", "#1D4ED8", "#0F172A", "#B9862A"],
    previewBg: "from-[#FAF8F5] via-white to-[#F3EFE8] text-slate-900 border-[#E5E0D8]",
    pillCls: "bg-blue-700 text-white",
  },
];

export default function PreviewIndexPage() {
  return (
    <main className="min-h-screen bg-slate-950 px-4 py-16 pb-28 text-white sm:px-6 sm:py-24">
      <div className="mx-auto max-w-6xl">
        <div className="mb-12 max-w-2xl">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3.5 py-1 font-[family-name:var(--font-mono)] text-xs text-blue-300">
            ExamBuddie Landing Redesign · 3 Live Prototypes
          </span>
          <h1 className="mt-4 font-[family-name:var(--font-jakarta)] text-3xl font-extrabold tracking-tight sm:text-5xl">
            Compare all three redesign directions.
          </h1>
          <p className="mt-3 text-base text-slate-400 sm:text-lg">
            Every prototype includes a genuinely playable Telegram bot demo, interactive 4-mode switcher, Bento feature grid, and 3-way billing toggle. Use the floating bar at the bottom to hop between designs anytime.
          </p>
        </div>

        <div className="grid gap-6 md:grid-cols-2">
          {options.map((opt) => (
            <Link
              key={opt.href}
              href={opt.href}
              className={`group flex flex-col justify-between rounded-3xl border bg-gradient-to-br p-7 transition duration-200 hover:-translate-y-1 hover:shadow-2xl ${opt.previewBg}`}
            >
              <div>
                <div className="mb-5 flex items-center justify-between">
                  <span className="font-[family-name:var(--font-mono)] text-xs font-bold opacity-60">
                    OPTION {opt.number}
                  </span>
                  <span className={`rounded-full px-3 py-1 text-[11px] font-semibold ${opt.pillCls}`}>
                    {opt.tag}
                  </span>
                </div>

                <h2 className="font-[family-name:var(--font-jakarta)] text-2xl font-bold tracking-tight">
                  {opt.title}
                </h2>
                <p className="mt-1.5 text-xs font-medium opacity-70">{opt.subtitle}</p>
                <p className="mt-4 text-sm leading-relaxed opacity-85">{opt.description}</p>
              </div>

              <div className="mt-8 flex items-center justify-between border-t border-current/10 pt-5">
                <div className="flex items-center gap-1.5">
                  {opt.swatches.map((hex) => (
                    <span
                      key={hex}
                      className="h-5 w-5 rounded-full border border-black/15 shadow-sm"
                      style={{ backgroundColor: hex }}
                      title={hex}
                    />
                  ))}
                </div>
                <span className="text-sm font-bold transition-transform group-hover:translate-x-1">
                  Open preview →
                </span>
              </div>
            </Link>
          ))}
        </div>

        <div className="mt-10 flex items-center justify-between rounded-2xl border border-white/10 bg-white/[0.03] px-6 py-4 text-sm text-slate-400">
          <span>Your current live landing page is untouched.</span>
          <Link href="/" className="font-semibold text-white hover:underline">
            View current live page →
          </Link>
        </div>
      </div>
    </main>
  );
}
