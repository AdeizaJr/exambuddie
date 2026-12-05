import Link from "next/link";
import { getPricing } from "../../lib/pricing";
import { PreviewNav } from "../_shared/PreviewNav";
import { PlayableBotDemo } from "../_shared/PlayableBotDemo";
import { ModeShowcase } from "../_shared/ModeShowcase";
import { PreviewPricing } from "../_shared/PreviewPricing";
import { PreviewFaq } from "../_shared/PreviewFaq";
import {
  BOT_URL_LANDING,
  featuredSubjects,
  curatedTestimonials,
  comparisonRows,
} from "../_shared/previewData";
import {
  FlameIcon,
  RepeatIcon,
  ShareIcon,
  RulerIcon,
  MedalIcon,
  BoltIcon,
  GraduationCapIcon,
} from "../../components/icons";

export default async function EdTechPreviewPage() {
  const pricing = await getPricing();

  return (
    <div id="top" className="min-h-screen bg-[#FAFBFD] text-slate-900 selection:bg-blue-100 selection:text-blue-900">
      <PreviewNav variant="edtech" />

      {/* Hero */}
      <section className="relative isolate overflow-hidden px-4 pt-28 pb-16 sm:px-6 sm:pt-36 sm:pb-24">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_80%_60%_at_50%_-10%,rgba(29,78,216,0.10),transparent_70%)]" />
          <div className="hero-grid absolute inset-0 opacity-70" />
          <div className="absolute top-24 right-[8%] h-80 w-80 rounded-full bg-amber-300/15 blur-3xl" />
        </div>

        <div className="mx-auto max-w-6xl">
          <div className="grid items-center gap-12 lg:grid-cols-12 lg:gap-12">
            {/* Hero Copy */}
            <div className="text-center lg:col-span-7 lg:text-left">
              <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-blue-200/80 bg-white px-3.5 py-1.5 text-xs font-semibold text-blue-800 shadow-xs">
                <GraduationCapIcon className="h-4 w-4 text-blue-600" />
                <span>WAEC · JAMB · NECO Exam Tutor on Telegram</span>
              </div>

              <h1 className="font-[family-name:var(--font-jakarta)] text-4xl leading-[1.06] font-extrabold tracking-tight text-slate-950 text-balance sm:text-5xl lg:text-[3.5rem]">
                Stop guessing past questions.{" "}
                <span className="bg-gradient-to-r from-blue-700 via-blue-600 to-sky-500 bg-clip-text text-transparent">
                  Master every topic.
                </span>
              </h1>

              <p className="mx-auto mt-6 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg lg:mx-0">
                Practice 41,000+ real WAEC, JAMB and NECO questions directly inside Telegram — with instant step-by-step AI explanations, 60-minute CBT mocks, and adaptive weak-topic drills.
              </p>

              <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row lg:justify-start">
                <a
                  href={BOT_URL_LANDING}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-blue-700 px-7 py-3.5 text-sm font-bold text-white shadow-lg shadow-blue-700/25 transition hover:-translate-y-0.5 hover:bg-blue-800 sm:text-base"
                >
                  Start Free · 5 Days Premium
                  <span aria-hidden="true">→</span>
                </a>
                <a
                  href="#modes"
                  className="inline-flex items-center justify-center rounded-full border border-slate-200 bg-white px-7 py-3.5 text-sm font-semibold text-slate-700 shadow-xs transition hover:border-slate-300 hover:bg-slate-50 sm:text-base"
                >
                  Explore study modes
                </a>
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-slate-500 lg:justify-start">
                <span className="flex items-center gap-1.5">
                  <span className="text-emerald-600 font-bold">✓</span> No app download
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="text-emerald-600 font-bold">✓</span> No credit card needed
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="text-emerald-600 font-bold">✓</span> Ready in 30 seconds
                </span>
              </div>

              {/* Compact Trust Strip */}
              <div className="mt-9 inline-flex flex-wrap items-center justify-center gap-4 rounded-2xl border border-slate-200/80 bg-white/90 px-4 py-3 shadow-xs lg:justify-start">
                <div className="flex -space-x-2">
                  {["T", "H", "R", "A"].map((ch, i) => (
                    <span
                      key={ch}
                      className={`flex h-7 w-7 items-center justify-center rounded-full border-2 border-white text-[11px] font-bold text-white ${
                        ["bg-blue-700", "bg-emerald-600", "bg-amber-600", "bg-indigo-600"][i]
                      }`}
                    >
                      {ch}
                    </span>
                  ))}
                </div>
                <div className="text-left">
                  <div className="flex items-center gap-1 text-xs font-bold text-slate-900">
                    <span className="text-amber-500">★★★★★</span>
                    <span>Loved by students, parents &amp; teachers</span>
                  </div>
                  <p className="font-[family-name:var(--font-mono)] text-[11px] text-slate-500">
                    41,000+ QUESTIONS · 34 SUBJECTS · 2010–2025 PAPERS
                  </p>
                </div>
              </div>
            </div>

            {/* Playable Bot Demo */}
            <div className="lg:col-span-5">
              <PlayableBotDemo variant="edtech" />
            </div>
          </div>
        </div>
      </section>

      {/* Interactive 4-Mode Showcase */}
      <section id="modes" className="px-4 py-16 sm:px-6 sm:py-24">
        <div className="mx-auto max-w-6xl">
          <div className="mb-10 max-w-2xl">
            <span className="font-[family-name:var(--font-mono)] text-xs font-semibold tracking-widest text-blue-700 uppercase">
              Study System
            </span>
            <h2 className="mt-2 font-[family-name:var(--font-jakarta)] text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl">
              Four ways to train until the exam feels easy.
            </h2>
            <p className="mt-3 text-base text-slate-600">
              Switch modes below to see how ExamBuddie moves you from casual revision to full exam readiness.
            </p>
          </div>
          <ModeShowcase variant="edtech" />
        </div>
      </section>

      {/* Asymmetric Bento Grid — replaces 14 flat cards */}
      <section className="px-4 py-16 sm:px-6 sm:py-24">
        <div className="mx-auto max-w-6xl">
          <div className="mb-12 flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <div className="max-w-xl">
              <span className="font-[family-name:var(--font-mono)] text-xs font-semibold tracking-widest text-blue-700 uppercase">
                Built for daily consistency
              </span>
              <h2 className="mt-2 font-[family-name:var(--font-jakarta)] text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl">
                Every tool that keeps scores climbing.
              </h2>
            </div>
            <p className="max-w-sm text-sm text-slate-600">
              No bloated app menus. Every feature is one tap or slash-command away inside your Telegram chat.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-12">
            {/* Tile 1: Streaks (col-span-5) */}
            <div className="flex flex-col justify-between rounded-3xl border border-slate-200 bg-white p-6 shadow-xs md:col-span-5">
              <div>
                <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
                  <FlameIcon className="h-5 w-5" />
                </div>
                <h3 className="font-[family-name:var(--font-jakarta)] text-lg font-bold text-slate-950">
                  Daily Streaks &amp; Streak Freeze
                </h3>
                <p className="mt-1.5 text-sm text-slate-600">
                  Build an automatic 10-minute daily habit with morning Question of the Day and a weekly streak shield.
                </p>
              </div>
              <div className="mt-6 rounded-2xl border border-slate-100 bg-slate-50 p-4">
                <div className="mb-2 flex items-center justify-between text-xs font-semibold">
                  <span className="text-slate-700">45-day streak active</span>
                  <span className="font-[family-name:var(--font-mono)] text-amber-600">1 FREEZE LEFT</span>
                </div>
                <div className="grid grid-cols-7 gap-1.5">
                  {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
                    <div
                      key={i}
                      className={`flex flex-col items-center rounded-lg py-1.5 text-[11px] font-bold ${
                        i < 6
                          ? "bg-blue-700 text-white"
                          : "border border-dashed border-slate-300 bg-white text-slate-400"
                      }`}
                    >
                      <span>{d}</span>
                      <span className="text-[9px]">{i < 6 ? "✓" : "·"}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Tile 2: Spaced Repetition (col-span-7) */}
            <div className="flex flex-col justify-between rounded-3xl border border-slate-200 bg-white p-6 shadow-xs md:col-span-7">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                <div>
                  <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700">
                    <RepeatIcon className="h-5 w-5" />
                  </div>
                  <h3 className="font-[family-name:var(--font-jakarta)] text-lg font-bold text-slate-950">
                    Spaced Repetition &amp; Mistake Vault
                  </h3>
                  <p className="mt-1.5 max-w-md text-sm text-slate-600">
                    Every wrong answer goes straight into your personal review queue (<span className="font-[family-name:var(--font-mono)] text-xs text-blue-700">/review</span> &amp; <span className="font-[family-name:var(--font-mono)] text-xs text-blue-700">/revision</span>) and resurfaces until you nail it twice in a row.
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-emerald-50 px-3 py-1 font-[family-name:var(--font-mono)] text-[11px] font-semibold text-emerald-700">
                  +24% avg accuracy
                </span>
              </div>
              <div className="mt-6 grid gap-2.5 sm:grid-cols-3">
                {[
                  { sub: "Chemistry", item: "Electrolysis · 2 due", status: "Review now" },
                  { sub: "Maths", item: "Differentiation · 1 due", status: "In 2 days" },
                  { sub: "Biology", item: "Osmosis · Mastered", status: "Cleared ✓" },
                ].map((row) => (
                  <div key={row.sub} className="rounded-2xl border border-slate-100 bg-slate-50 p-3.5">
                    <p className="font-[family-name:var(--font-mono)] text-[10px] font-semibold text-blue-700 uppercase">
                      {row.sub}
                    </p>
                    <p className="mt-1 text-xs font-semibold text-slate-900">{row.item}</p>
                    <p className="mt-2 text-[11px] text-slate-500">{row.status}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Tile 3: Formula Sheets (col-span-4) */}
            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs md:col-span-4">
              <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
                <RulerIcon className="h-5 w-5" />
              </div>
              <h3 className="font-[family-name:var(--font-jakarta)] text-base font-bold text-slate-950">
                Instant Formula Sheets
              </h3>
              <p className="mt-1 text-sm text-slate-600">
                Pull up crisp Physics, Chemistry, Maths &amp; Economics formulas anytime with <span className="font-[family-name:var(--font-mono)] text-xs">/formula</span>.
              </p>
              <div className="mt-4 space-y-1.5 rounded-xl bg-slate-950 p-3 font-[family-name:var(--font-mono)] text-[11px] text-sky-300">
                <p>v² = u² + 2as</p>
                <p>PV = nRT</p>
                <p>x = (−b ± √(b²−4ac)) / 2a</p>
              </div>
            </div>

            {/* Tile 4: Shareable Score Cards (col-span-4) */}
            <div className="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs md:col-span-4">
              <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                <ShareIcon className="h-5 w-5" />
              </div>
              <h3 className="font-[family-name:var(--font-jakarta)] text-base font-bold text-slate-950">
                WhatsApp Score Cards &amp; Referrals
              </h3>
              <p className="mt-1 text-sm text-slate-600">
                Share clean mock score cards on WhatsApp Status and earn 1 free Premium day for every friend who joins.
              </p>
              <div className="mt-4 flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5">
                <div>
                  <p className="text-xs font-bold text-emerald-950">JAMB Physics Mock</p>
                  <p className="font-[family-name:var(--font-mono)] text-[11px] text-emerald-700">
                    44/50 · 88% · Top 5%
                  </p>
                </div>
                <span className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[10px] font-bold text-white">
                  Share
                </span>
              </div>
            </div>

            {/* Tile 5: Ranks & Zero Download (col-span-4) */}
            <div className="rounded-3xl border border-slate-200 bg-gradient-to-br from-blue-700 to-blue-900 p-6 text-white shadow-md md:col-span-4">
              <div className="mb-4 flex items-center justify-between">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 text-amber-300">
                  <MedalIcon className="h-5 w-5" />
                </span>
                <span className="flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-semibold">
                  <BoltIcon className="h-3.5 w-3.5 text-amber-300" />
                  Zero Download
                </span>
              </div>
              <h3 className="font-[family-name:var(--font-jakarta)] text-base font-bold">
                30 Ranks · Works on Any Phone
              </h3>
              <p className="mt-1 text-sm text-blue-100">
                Climb from Rookie to Legend on Android, iPhone, or desktop — synced automatically inside Telegram.
              </p>
              <div className="mt-4">
                <div className="mb-1 flex justify-between font-[family-name:var(--font-mono)] text-[10px] text-blue-200">
                  <span>RANK 14 · SCHOLAR</span>
                  <span>840 / 1000 XP</span>
                </div>
                <div className="h-2 w-full rounded-full bg-white/15">
                  <div className="h-2 w-[84%] rounded-full bg-amber-400" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Streamlined 3-step How It Works + Why Telegram */}
      <section className="px-4 py-12 sm:px-6 sm:py-16">
        <div className="mx-auto max-w-6xl rounded-3xl bg-slate-950 px-6 py-12 text-white sm:px-12 sm:py-16">
          <div className="mb-10 flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <div>
              <span className="font-[family-name:var(--font-mono)] text-xs font-semibold tracking-widest text-sky-400 uppercase">
                Zero friction
              </span>
              <h2 className="mt-2 font-[family-name:var(--font-jakarta)] text-2xl font-extrabold sm:text-3xl">
                From tap to your first question in 30 seconds.
              </h2>
            </div>
            <a
              href={BOT_URL_LANDING}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex w-fit items-center gap-2 rounded-full bg-white px-6 py-2.5 text-sm font-bold text-slate-950 transition hover:bg-blue-50"
            >
              Open @ExamBuddieBot →
            </a>
          </div>
          <div className="grid gap-6 md:grid-cols-3">
            {[
              {
                num: "01",
                title: "Open Telegram — no install",
                desc: "Uses the Telegram app already on your phone or laptop. Zero storage used, zero sign-up forms.",
              },
              {
                num: "02",
                title: "Pick exam & subjects",
                desc: "Select WAEC, JAMB or NECO and the subjects you're sitting for. Switch anytime with /settings.",
              },
              {
                num: "03",
                title: "Practice, drill & improve",
                desc: "Your streak, bookmarks, weak topics, and mock scores sync automatically across every device.",
              },
            ].map((s) => (
              <div key={s.num} className="rounded-2xl border border-white/10 bg-white/[0.04] p-6">
                <span className="font-[family-name:var(--font-mono)] text-xs font-bold text-amber-300">
                  STEP {s.num}
                </span>
                <h3 className="mt-2 font-[family-name:var(--font-jakarta)] text-base font-bold">
                  {s.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-400">{s.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Subjects */}
      <section id="subjects" className="px-4 py-16 sm:px-6 sm:py-24">
        <div className="mx-auto max-w-6xl">
          <div className="mb-10 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <span className="font-[family-name:var(--font-mono)] text-xs font-semibold tracking-widest text-blue-700 uppercase">
                Full Syllabus Coverage
              </span>
              <h2 className="mt-2 font-[family-name:var(--font-jakarta)] text-3xl font-extrabold tracking-tight text-slate-950">
                34 subjects across WAEC, JAMB &amp; NECO
              </h2>
            </div>
            <span className="w-fit rounded-full border border-blue-200 bg-blue-50 px-3.5 py-1.5 font-[family-name:var(--font-mono)] text-xs font-semibold text-blue-800">
              12 featured below · +22 more inside the bot
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {featuredSubjects.map(({ icon: Icon, name, slug, count }) => {
              const cls =
                "group flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 transition hover:-translate-y-0.5 hover:border-blue-400 hover:shadow-md";
              const inner = (
                <>
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 transition group-hover:bg-blue-700 group-hover:text-white">
                      <Icon className="h-5 w-5" />
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-slate-900">{name}</p>
                      <p className="font-[family-name:var(--font-mono)] text-[11px] text-slate-500">
                        {count} Qs
                      </p>
                    </div>
                  </div>
                  {slug && (
                    <span className="text-xs text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-blue-700">
                      →
                    </span>
                  )}
                </>
              );
              return slug ? (
                <a key={name} href={`/waec/${slug}`} className={cls}>
                  {inner}
                </a>
              ) : (
                <div key={name} className={cls}>
                  {inner}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="border-y border-slate-200/80 bg-white px-4 py-16 sm:px-6 sm:py-24">
        <div className="mx-auto max-w-5xl">
          <div className="mb-10 text-center">
            <span className="font-[family-name:var(--font-mono)] text-xs font-semibold tracking-widest text-blue-700 uppercase">
              Simple Pricing
            </span>
            <h2 className="mt-2 font-[family-name:var(--font-jakarta)] text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl">
              Start free. Upgrade when exam season heats up.
            </h2>
            <p className="mt-3 text-base text-slate-600">
              Every new student gets 5 full days of Premium free — no card required.
            </p>
          </div>
          <PreviewPricing pricing={pricing} variant="edtech" />
        </div>
      </section>

      {/* Honest Compact Comparison */}
      <section className="px-4 py-16 sm:px-6 sm:py-20">
        <div className="mx-auto max-w-4xl">
          <div className="mb-10 text-center">
            <h2 className="font-[family-name:var(--font-jakarta)] text-2xl font-extrabold text-slate-950 sm:text-3xl">
              How ExamBuddie compares
            </h2>
            <p className="mt-2 text-sm text-slate-600 sm:text-base">
              Built to beat torn past-question booklets and ad-heavy CBT APKs.
            </p>
          </div>
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-xs">
            <table className="w-full min-w-[520px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left">
                  <th className="px-5 py-3.5 text-xs font-semibold tracking-wider text-slate-500 uppercase">
                    What matters
                  </th>
                  <th className="bg-blue-50/70 px-5 py-3.5 text-center text-xs font-bold tracking-wider text-blue-800 uppercase">
                    ExamBuddie
                  </th>
                  <th className="px-5 py-3.5 text-center text-xs font-semibold tracking-wider text-slate-500 uppercase">
                    Paper Booklets
                  </th>
                  <th className="px-5 py-3.5 text-center text-xs font-semibold tracking-wider text-slate-500 uppercase">
                    Typical CBT Apps
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {comparisonRows.map((row) => (
                  <tr key={row.feature} className="hover:bg-slate-50/60">
                    <td className="px-5 py-3.5 font-medium text-slate-800">{row.feature}</td>
                    <td className="bg-blue-50/40 px-5 py-3.5 text-center font-semibold text-emerald-700">
                      ✓ {row.eb}
                    </td>
                    <td className="px-5 py-3.5 text-center text-slate-500">{row.booklets}</td>
                    <td className="px-5 py-3.5 text-center text-slate-500">{row.apps}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Testimonials — 6 curated balanced cards */}
      <section className="px-4 py-16 sm:px-6 sm:py-24">
        <div className="mx-auto max-w-6xl">
          <div className="mb-12 text-center">
            <span className="font-[family-name:var(--font-mono)] text-xs font-semibold tracking-widest text-blue-700 uppercase">
              Real Results
            </span>
            <h2 className="mt-2 font-[family-name:var(--font-jakarta)] text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl">
              Trusted by students, parents &amp; teachers
            </h2>
          </div>

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {curatedTestimonials.map((t) => (
              <div
                key={t.name}
                className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-6 shadow-xs"
              >
                <div>
                  <div className="mb-4 flex items-center justify-between">
                    <span className="text-sm text-amber-500">★★★★★</span>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600">
                      {t.badge}
                    </span>
                  </div>
                  <p className="text-sm leading-relaxed text-slate-700">&ldquo;{t.quote}&rdquo;</p>
                </div>
                <div className="mt-6 flex items-center gap-3 border-t border-slate-100 pt-4">
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-50 text-xs font-bold text-blue-700">
                    {t.name[0]}
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-slate-900">{t.name}</p>
                    <p className="text-xs text-slate-500">{t.role}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Origin Story */}
      <section className="px-4 py-16 sm:px-6 sm:py-20">
        <div className="mx-auto max-w-5xl rounded-3xl border border-slate-200 bg-white p-8 shadow-xs sm:p-12">
          <div className="grid gap-8 lg:grid-cols-12 lg:gap-12">
            <div className="lg:col-span-4">
              <span className="font-[family-name:var(--font-mono)] text-xs font-semibold tracking-widest text-blue-700 uppercase">
                Why we built this
              </span>
              <h2 className="mt-2 font-[family-name:var(--font-jakarta)] text-2xl font-extrabold text-slate-950 sm:text-3xl">
                Started in an NYSC physics classroom.
              </h2>
              <div className="mt-6 flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-blue-700 font-bold text-white">
                  AA
                </div>
                <div>
                  <p className="text-sm font-bold text-slate-900">Alhassan Adeiza Hassan</p>
                  <p className="text-xs text-slate-500">Founder, ExamBuddie</p>
                </div>
              </div>
            </div>
            <div className="space-y-4 text-sm leading-relaxed text-slate-600 sm:text-base lg:col-span-8">
              <p className="font-medium text-slate-900">
                &ldquo;Every student had a smartphone on them — they just didn&apos;t have anything built for how they actually prepare for WAEC, NECO, and JAMB.&rdquo;
              </p>
              <p>
                During my NYSC year teaching Basic Science, Technology, and Physics, I watched three or four students huddle around a single worn-out past-questions booklet with faded print, waiting their turn just to check answers.
              </p>
              <p>
                ExamBuddie puts 41,000+ past questions and clear explanations inside Telegram so any student can practise seriously on their own phone in seconds.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="px-4 py-16 sm:px-6 sm:py-20">
        <div className="mx-auto max-w-3xl">
          <h2 className="mb-10 text-center font-[family-name:var(--font-jakarta)] text-3xl font-extrabold text-slate-950">
            Frequently asked questions
          </h2>
          <PreviewFaq variant="edtech" />
        </div>
      </section>

      {/* Final CTA */}
      <section className="px-4 pb-16 sm:px-6 sm:pb-24">
        <div className="relative isolate mx-auto max-w-6xl overflow-hidden rounded-3xl bg-gradient-to-br from-blue-700 via-blue-800 to-slate-950 px-6 py-16 text-center text-white sm:px-12">
          <div aria-hidden="true" className="pointer-events-none absolute -top-28 left-1/2 -z-10 h-72 w-[36rem] -translate-x-1/2 rounded-full bg-sky-400/30 blur-3xl" />
          <h2 className="font-[family-name:var(--font-jakarta)] text-3xl font-extrabold sm:text-4xl">
            Your next exam score starts today.
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-base text-blue-100">
            Open @ExamBuddieBot on Telegram and unlock 5 days of Premium free — no card, no download.
          </p>
          <a
            href={BOT_URL_LANDING}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-8 inline-flex items-center gap-2 rounded-full bg-white px-8 py-4 text-base font-bold text-blue-800 shadow-xl transition hover:-translate-y-0.5 hover:bg-blue-50"
          >
            Start Practising Free →
          </a>
        </div>
      </section>

      {/* Multi-column Footer */}
      <footer className="border-t border-slate-200 bg-white px-4 pt-12 pb-24 sm:px-6">
        <div className="mx-auto grid max-w-6xl gap-8 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="font-[family-name:var(--font-jakarta)] text-lg font-extrabold text-slate-950">
              ExamBuddie
            </p>
            <p className="mt-2 text-sm text-slate-500">
              Past questions, AI explanations &amp; timed mocks for WAEC, JAMB &amp; NECO on Telegram.
            </p>
          </div>
          <div>
            <p className="text-xs font-bold tracking-wider text-slate-400 uppercase">Exams</p>
            <ul className="mt-3 space-y-2 text-sm text-slate-600">
              <li><Link href="/waec" className="hover:text-blue-700">WAEC Past Questions</Link></li>
              <li><Link href="/jamb" className="hover:text-blue-700">JAMB CBT Practice</Link></li>
              <li><Link href="/neco" className="hover:text-blue-700">NECO Past Questions</Link></li>
            </ul>
          </div>
          <div>
            <p className="text-xs font-bold tracking-wider text-slate-400 uppercase">Resources</p>
            <ul className="mt-3 space-y-2 text-sm text-slate-600">
              <li><Link href="/blog" className="hover:text-blue-700">Study Blog</Link></li>
              <li><a href="#pricing" className="hover:text-blue-700">Pricing</a></li>
              <li><a href="mailto:hello@exambuddie.app" className="hover:text-blue-700">hello@exambuddie.app</a></li>
            </ul>
          </div>
          <div>
            <p className="text-xs font-bold tracking-wider text-slate-400 uppercase">Legal</p>
            <ul className="mt-3 space-y-2 text-sm text-slate-600">
              <li><a href="/privacy" className="hover:text-blue-700">Privacy Policy</a></li>
              <li><a href="/terms" className="hover:text-blue-700">Terms of Use</a></li>
              <li><a href="/refunds" className="hover:text-blue-700">Refund Policy</a></li>
            </ul>
          </div>
        </div>
        <div className="mx-auto mt-10 max-w-6xl border-t border-slate-100 pt-6 text-xs text-slate-400">
          © {new Date().getFullYear()} ExamBuddie. Built for Nigerian students.
        </div>
      </footer>
    </div>
  );
}
