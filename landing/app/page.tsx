import Link from "next/link";
import { ScrollProgress } from "./components/ScrollProgress";
import { testimonials } from "./data/testimonials";
import { getPricing } from "./lib/pricing";
import { PreviewNav } from "./preview/_shared/PreviewNav";
import { PlayableBotDemo } from "./preview/_shared/PlayableBotDemo";
import { ModeShowcase } from "./preview/_shared/ModeShowcase";
import { PreviewPricing } from "./preview/_shared/PreviewPricing";
import { PreviewFaq } from "./preview/_shared/PreviewFaq";
import {
  BOT_URL_LANDING,
  featuredSubjects,
  curatedTestimonials,
  comparisonRows,
} from "./preview/_shared/previewData";
import {
  FlameIcon,
  RepeatIcon,
  ShareIcon,
  RulerIcon,
  MedalIcon,
  BoltIcon,
  GraduationCapIcon,
} from "./components/icons";

const reviewJsonLd = {
  "@context": "https://schema.org",
  "@type": "Product",
  name: "ExamBuddie",
  description:
    "Past question practice for WAEC, JAMB and NECO on Telegram, with timed quizzes, instant AI explanations, and progress tracking.",
  url: "https://exambuddie.app",
  aggregateRating: {
    "@type": "AggregateRating",
    ratingValue: "5",
    bestRating: "5",
    worstRating: "1",
    reviewCount: String(testimonials.length),
  },
  review: testimonials.map(({ quote, name, role }) => ({
    "@type": "Review",
    reviewRating: { "@type": "Rating", ratingValue: "5", bestRating: "5" },
    author: { "@type": "Person", name },
    reviewBody: quote,
    name: role,
  })),
};

export default async function Home() {
  const pricing = await getPricing();

  return (
    <div
      id="top"
      className="min-h-screen bg-[#FAF8F5] font-sans text-slate-900 transition-colors selection:bg-blue-100 selection:text-blue-950 dark:bg-[#0B0F1A] dark:text-slate-100 dark:selection:bg-blue-900 dark:selection:text-blue-100"
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(reviewJsonLd) }}
      />

      <ScrollProgress />

      <PreviewNav variant="hybrid" />

      {/* Hero — Editorial warmth + Modern EdTech clarity */}
      <section className="relative isolate overflow-hidden border-b border-[#E5E0D8] px-4 pt-28 pb-16 sm:px-6 sm:pt-36 sm:pb-24 dark:border-white/10">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_75%_55%_at_50%_-10%,rgba(29,78,216,0.08),transparent_70%)] dark:bg-[radial-gradient(ellipse_75%_55%_at_50%_-10%,rgba(37,99,235,0.22),transparent_70%)]" />
          <div
            className="absolute inset-0 opacity-40 dark:opacity-20"
            style={{
              backgroundImage:
                "linear-gradient(to right, rgba(180,170,155,0.18) 1px, transparent 1px), linear-gradient(to bottom, rgba(180,170,155,0.18) 1px, transparent 1px)",
              backgroundSize: "48px 48px",
              maskImage: "radial-gradient(ellipse 75% 60% at 50% 0%, #000 35%, transparent 100%)",
            }}
          />
          <div className="absolute top-28 right-[8%] h-72 w-72 rounded-full bg-[#DCAE57]/15 blur-3xl dark:bg-blue-600/15" />
        </div>

        <div className="mx-auto max-w-6xl">
          {/* Crisp editorial index strip */}
          <div className="mb-9 hidden items-center justify-between border-y border-[#E5E0D8] bg-[#FAF8F5]/80 py-2 font-[family-name:var(--font-mono)] text-[11px] tracking-wider text-slate-500 uppercase sm:flex dark:border-white/10 dark:bg-[#0B0F1A]/80 dark:text-slate-400">
            <span className="flex items-center gap-2 font-semibold text-blue-800 dark:text-sky-400">
              <GraduationCapIcon className="h-3.5 w-3.5" />
              WAEC · JAMB UTME · NECO
            </span>
            <span>2010–2025 VERIFIED PAST PAPERS</span>
            <span className="font-semibold text-[#8A611C] dark:text-[#DCAE57]">
              41,000+ QUESTIONS · 34 SUBJECTS
            </span>
          </div>

          <div className="grid items-center gap-12 lg:grid-cols-12">
            {/* Hero Copy */}
            <div className="text-center lg:col-span-7 lg:text-left">
              <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-[#E5E0D8] bg-white px-3.5 py-1.5 text-xs font-semibold text-blue-800 shadow-xs sm:hidden dark:border-white/10 dark:bg-slate-900 dark:text-sky-300">
                <GraduationCapIcon className="h-4 w-4 text-blue-700 dark:text-sky-400" />
                <span>WAEC · JAMB · NECO on Telegram</span>
              </div>

              <h1 className="font-[family-name:var(--font-jakarta)] text-4xl leading-[1.06] font-extrabold tracking-tight text-slate-950 text-balance sm:text-5xl lg:text-[3.55rem] dark:text-white">
                Stop guessing past papers.{" "}
                <em className="font-[family-name:var(--font-serif)] text-[1.12em] font-normal italic text-blue-700 dark:text-sky-400">
                  Master every topic.
                </em>
              </h1>

              <p className="mx-auto mt-6 max-w-xl text-base leading-relaxed text-slate-600 sm:text-lg lg:mx-0 dark:text-slate-400">
                Real WAEC, JAMB, and NECO questions directly inside Telegram — paired with instant step-by-step AI explanations, timed 60-minute CBT mocks, and adaptive weak-topic drills.
              </p>

              <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row lg:justify-start">
                <a
                  href={BOT_URL_LANDING}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-blue-700 px-7 py-3.5 text-sm font-bold text-white shadow-lg shadow-blue-700/20 transition hover:-translate-y-0.5 hover:bg-blue-800 sm:text-base dark:bg-blue-600 dark:shadow-blue-600/25 dark:hover:bg-blue-500"
                >
                  Start Free · 5 Days Premium
                  <span aria-hidden="true">→</span>
                </a>
                <a
                  href="#modes"
                  className="inline-flex items-center justify-center rounded-full border border-[#D8D1C6] bg-white px-7 py-3.5 text-sm font-semibold text-slate-800 transition hover:border-blue-400 hover:text-blue-800 sm:text-base dark:border-white/15 dark:bg-white/5 dark:text-slate-200 dark:hover:border-blue-400/60 dark:hover:text-white"
                >
                  See how it works
                </a>
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-slate-500 lg:justify-start dark:text-slate-400">
                <span className="flex items-center gap-1.5">
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">✓</span> Zero app download
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">✓</span> No credit card needed
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="font-bold text-emerald-600 dark:text-emerald-400">✓</span> Ready in 30 seconds
                </span>
              </div>

              {/* Compact Trust & Metrics Card */}
              <div className="mt-9 inline-flex flex-wrap items-center justify-center gap-4 rounded-2xl border border-[#E5E0D8] bg-white px-4 py-3 shadow-xs lg:justify-start dark:border-white/10 dark:bg-slate-900/80">
                <div className="flex -space-x-2">
                  {["T", "H", "R", "A"].map((ch, i) => (
                    <span
                      key={ch}
                      className={`flex h-7 w-7 items-center justify-center rounded-full border-2 border-white text-[11px] font-bold text-white dark:border-slate-900 ${
                        ["bg-blue-700", "bg-[#1B3A6B]", "bg-[#B9862A]", "bg-emerald-700"][i]
                      }`}
                    >
                      {ch}
                    </span>
                  ))}
                </div>
                <div className="text-left">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-900 dark:text-white">
                    <span className="text-[#B9862A] dark:text-[#DCAE57]">★★★★★</span>
                    <span>Trusted by students, parents &amp; teachers</span>
                  </div>
                  <p className="font-[family-name:var(--font-mono)] text-[11px] text-slate-500 dark:text-slate-400">
                    INSTANT EXPLANATIONS · TIMED CBT · ADAPTIVE DRILLS
                  </p>
                </div>
              </div>
            </div>

            {/* Playable Bot framed in subtle editorial tray */}
            <div className="lg:col-span-5">
              <div className="rounded-[2.2rem] border border-[#E5E0D8] bg-[#F3EFE8]/85 p-3.5 shadow-sm sm:p-4 dark:border-white/10 dark:bg-slate-900/70">
                <div className="mb-2.5 flex items-center justify-between px-2 font-[family-name:var(--font-mono)] text-[10px] tracking-wider text-slate-500 uppercase dark:text-slate-400">
                  <span>Interactive Demo</span>
                  <span className="font-semibold text-[#8A611C] dark:text-[#DCAE57]">
                    Tap an option to test
                  </span>
                </div>
                <PlayableBotDemo variant="hybrid" />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Section I: Interactive 4-Mode Switcher (Modern EdTech high-contrast stage) */}
      <section id="modes" className="px-4 py-16 sm:px-6 sm:py-24">
        <div className="mx-auto max-w-6xl">
          <div className="mb-10 grid gap-4 md:grid-cols-12 md:items-end">
            <div className="md:col-span-7">
              <span className="font-[family-name:var(--font-mono)] text-xs font-semibold tracking-widest text-[#8A611C] uppercase dark:text-[#DCAE57]">
                01 · The Study System
              </span>
              <h2 className="mt-2 font-[family-name:var(--font-jakarta)] text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl dark:text-white">
                Four structured ways to{" "}
                <em className="font-[family-name:var(--font-serif)] text-[1.1em] font-normal italic text-blue-700 dark:text-sky-400">
                  build real mastery.
                </em>
              </h2>
            </div>
            <p className="text-sm leading-relaxed text-slate-600 md:col-span-5 dark:text-slate-400">
              Move smoothly from explanation-led daily revision to full 60-minute timed mocks, targeted weak-topic drills, and live multiplayer sprints.
            </p>
          </div>
          <ModeShowcase variant="hybrid" />
        </div>
      </section>

      {/* Section II: Visual Bento Grid with Editorial Craft */}
      <section className="border-y border-[#E5E0D8] bg-[#F3EFE8]/55 px-4 py-16 sm:px-6 sm:py-24 dark:border-white/10 dark:bg-slate-900/40">
        <div className="mx-auto max-w-6xl">
          <div className="mb-12 flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <div className="max-w-xl">
              <span className="font-[family-name:var(--font-mono)] text-xs font-semibold tracking-widest text-[#8A611C] uppercase dark:text-[#DCAE57]">
                02 · Built for Daily Consistency
              </span>
              <h2 className="mt-2 font-[family-name:var(--font-jakarta)] text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl dark:text-white">
                Every tool that keeps scores{" "}
                <em className="font-[family-name:var(--font-serif)] text-[1.1em] font-normal italic text-blue-700 dark:text-sky-400">
                  climbing.
                </em>
              </h2>
            </div>
            <p className="max-w-sm text-sm text-slate-600 dark:text-slate-400">
              No distracting feeds or ad-heavy screens. Every study tool sits one tap away inside Telegram.
            </p>
          </div>

          <div className="grid gap-4 md:grid-cols-12">
            {/* Tile 1: Streaks */}
            <div className="flex flex-col justify-between rounded-3xl border border-[#E5E0D8] bg-white p-6 shadow-xs md:col-span-5 dark:border-white/10 dark:bg-slate-900/80">
              <div>
                <div className="mb-4 flex items-center justify-between">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-[#B9862A] dark:bg-amber-500/15 dark:text-[#DCAE57]">
                    <FlameIcon className="h-5 w-5" />
                  </span>
                  <span className="font-[family-name:var(--font-mono)] text-[10px] text-slate-400 dark:text-slate-500">
                    DAILY HABIT
                  </span>
                </div>
                <h3 className="font-[family-name:var(--font-jakarta)] text-lg font-bold text-slate-950 dark:text-white">
                  Daily Streaks &amp; Streak Freeze
                </h3>
                <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                  Morning Question of the Day keeps revision effortless, backed by a weekly Streak Freeze for busy school days.
                </p>
              </div>
              <div className="mt-6 rounded-2xl border border-[#ECE7DF] bg-[#FAF8F5] p-4 dark:border-white/10 dark:bg-[#0B0F1A]">
                <div className="mb-2 flex items-center justify-between text-xs font-semibold">
                  <span className="text-slate-800 dark:text-slate-200">45-day streak active</span>
                  <span className="font-[family-name:var(--font-mono)] text-[#8A611C] dark:text-[#DCAE57]">
                    1 FREEZE LEFT
                  </span>
                </div>
                <div className="grid grid-cols-7 gap-1.5">
                  {["M", "T", "W", "T", "F", "S", "S"].map((d, i) => (
                    <div
                      key={i}
                      className={`flex flex-col items-center rounded-lg py-1.5 text-[11px] font-bold ${
                        i < 6
                          ? "bg-blue-700 text-white dark:bg-blue-600"
                          : "border border-dashed border-[#D5CEC3] bg-white text-slate-400 dark:border-white/15 dark:bg-slate-900 dark:text-slate-500"
                      }`}
                    >
                      <span>{d}</span>
                      <span className="text-[9px]">{i < 6 ? "✓" : "·"}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Tile 2: Spaced Repetition */}
            <div className="flex flex-col justify-between rounded-3xl border border-[#E5E0D8] bg-white p-6 shadow-xs md:col-span-7 dark:border-white/10 dark:bg-slate-900/80">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                <div>
                  <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-sky-400">
                    <RepeatIcon className="h-5 w-5" />
                  </div>
                  <h3 className="font-[family-name:var(--font-jakarta)] text-lg font-bold text-slate-950 dark:text-white">
                    Spaced Repetition &amp; Mistake Vault
                  </h3>
                  <p className="mt-1.5 max-w-md text-sm text-slate-600 dark:text-slate-400">
                    Missed questions are automatically logged into{" "}
                    <span className="font-[family-name:var(--font-mono)] text-xs text-blue-700 dark:text-sky-400">/review</span>{" "}
                    and{" "}
                    <span className="font-[family-name:var(--font-mono)] text-xs text-blue-700 dark:text-sky-400">/revision</span>{" "}
                    and resurface until mastered.
                  </p>
                </div>
                <span className="shrink-0 rounded-full bg-emerald-50 px-3 py-1 font-[family-name:var(--font-mono)] text-[11px] font-semibold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300">
                  +24% avg accuracy
                </span>
              </div>
              <div className="mt-6 grid gap-2.5 sm:grid-cols-3">
                {[
                  { sub: "Chemistry", item: "Electrolysis · 2 due", status: "Review now" },
                  { sub: "Maths", item: "Differentiation · 1 due", status: "In 2 days" },
                  { sub: "Biology", item: "Osmosis · Mastered", status: "Cleared ✓" },
                ].map((row) => (
                  <div
                    key={row.sub}
                    className="rounded-2xl border border-[#ECE7DF] bg-[#FAF8F5] p-3.5 dark:border-white/10 dark:bg-[#0B0F1A]"
                  >
                    <p className="font-[family-name:var(--font-mono)] text-[10px] font-semibold text-blue-700 uppercase dark:text-sky-400">
                      {row.sub}
                    </p>
                    <p className="mt-1 text-xs font-semibold text-slate-900 dark:text-white">{row.item}</p>
                    <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">{row.status}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Tile 3: Formula Sheets */}
            <div className="rounded-3xl border border-[#E5E0D8] bg-white p-6 shadow-xs md:col-span-4 dark:border-white/10 dark:bg-slate-900/80">
              <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-800 dark:bg-white/10 dark:text-slate-200">
                <RulerIcon className="h-5 w-5" />
              </div>
              <h3 className="font-[family-name:var(--font-jakarta)] text-base font-bold text-slate-950 dark:text-white">
                Instant Formula Sheets
              </h3>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Pull up verified Physics, Chemistry, Maths &amp; Economics formulas mid-practice with{" "}
                <span className="font-[family-name:var(--font-mono)] text-xs">/formula</span>.
              </p>
              <div className="mt-4 space-y-1.5 rounded-xl bg-slate-950 p-3 font-[family-name:var(--font-mono)] text-[11px] text-sky-300 dark:border dark:border-white/10 dark:bg-[#07090F]">
                <p>v² = u² + 2as</p>
                <p>PV = nRT</p>
                <p>x = (−b ± √(b²−4ac)) / 2a</p>
              </div>
            </div>

            {/* Tile 4: Shareable Score Cards */}
            <div className="rounded-3xl border border-[#E5E0D8] bg-white p-6 shadow-xs md:col-span-4 dark:border-white/10 dark:bg-slate-900/80">
              <div className="mb-4 flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-400">
                <ShareIcon className="h-5 w-5" />
              </div>
              <h3 className="font-[family-name:var(--font-jakarta)] text-base font-bold text-slate-950 dark:text-white">
                WhatsApp Score Cards &amp; Referrals
              </h3>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                Share clean mock summaries with parents or classmates, and earn 1 free Premium day per friend invited.
              </p>
              <div className="mt-4 flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 dark:border-emerald-500/25 dark:bg-emerald-500/10">
                <div>
                  <p className="text-xs font-bold text-emerald-950 dark:text-emerald-200">JAMB Physics Mock</p>
                  <p className="font-[family-name:var(--font-mono)] text-[11px] text-emerald-700 dark:text-emerald-400">
                    44/50 · 88% · Top 5%
                  </p>
                </div>
                <span className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[10px] font-bold text-white">
                  Share
                </span>
              </div>
            </div>

            {/* Tile 5: Ranks + Zero Download */}
            <div className="rounded-3xl bg-gradient-to-br from-blue-700 via-blue-800 to-slate-950 p-6 text-white shadow-md md:col-span-4 dark:border dark:border-blue-500/30">
              <div className="mb-4 flex items-center justify-between">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 text-[#FDE68A]">
                  <MedalIcon className="h-5 w-5" />
                </span>
                <span className="flex items-center gap-1 rounded-full bg-white/10 px-2.5 py-1 text-[10px] font-semibold">
                  <BoltIcon className="h-3.5 w-3.5 text-[#FDE68A]" />
                  Zero Download
                </span>
              </div>
              <h3 className="font-[family-name:var(--font-jakarta)] text-base font-bold">
                30 Ranks · Any Phone or Laptop
              </h3>
              <p className="mt-1 text-sm text-blue-100">
                Rise from Rookie to Legend across Android, iPhone, or desktop — progress syncs inside Telegram automatically.
              </p>
              <div className="mt-4">
                <div className="mb-1 flex justify-between font-[family-name:var(--font-mono)] text-[10px] text-blue-200">
                  <span>RANK 14 · SCHOLAR</span>
                  <span>840 / 1000 XP</span>
                </div>
                <div className="h-2 w-full rounded-full bg-white/15">
                  <div className="h-2 w-[84%] rounded-full bg-[#DCAE57]" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Zero-Friction 3-Step Strip */}
      <section className="px-4 py-14 sm:px-6 sm:py-16">
        <div className="mx-auto max-w-6xl rounded-3xl bg-slate-950 px-6 py-12 text-white sm:px-12 sm:py-16 dark:border dark:border-white/10 dark:bg-slate-900/90">
          <div className="mb-10 flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <div>
              <span className="font-[family-name:var(--font-mono)] text-xs font-semibold tracking-widest text-[#DCAE57] uppercase">
                30-Second Onboarding
              </span>
              <h2 className="mt-2 font-[family-name:var(--font-jakarta)] text-2xl font-extrabold sm:text-3xl">
                No app store. No forms.{" "}
                <em className="font-[family-name:var(--font-serif)] text-[1.12em] font-normal italic text-sky-300">
                  Just Telegram.
                </em>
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
                title: "Tap Start on Telegram",
                desc: "Uses the Telegram app already on your phone or laptop — zero storage space and zero sign-up forms.",
              },
              {
                num: "02",
                title: "Choose exam & subjects",
                desc: "Select WAEC, JAMB or NECO and your subject combination. Update anytime with /settings.",
              },
              {
                num: "03",
                title: "Practise & watch gaps close",
                desc: "Every session tracks your accuracy, builds your streak, and surfaces the topics worth fixing first.",
              },
            ].map((s) => (
              <div key={s.num} className="rounded-2xl border border-white/10 bg-white/[0.04] p-6">
                <span className="font-[family-name:var(--font-mono)] text-xs font-bold text-[#DCAE57]">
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

      {/* Section III: Subjects Directory */}
      <section id="subjects" className="px-4 py-16 sm:px-6 sm:py-24">
        <div className="mx-auto max-w-6xl">
          <div className="mb-10 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <span className="font-[family-name:var(--font-mono)] text-xs font-semibold tracking-widest text-[#8A611C] uppercase dark:text-[#DCAE57]">
                03 · Subject Syllabus
              </span>
              <h2 className="mt-2 font-[family-name:var(--font-jakarta)] text-3xl font-extrabold tracking-tight text-slate-950 dark:text-white">
                34 subjects across Science, Arts &amp; Commercial.
              </h2>
            </div>
            <span className="w-fit rounded-full border border-[#E5E0D8] bg-white px-3.5 py-1.5 font-[family-name:var(--font-mono)] text-xs font-semibold text-blue-800 dark:border-white/10 dark:bg-slate-900 dark:text-sky-400">
              12 featured below · +22 more inside the bot
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {featuredSubjects.map(({ icon: Icon, name, slug, count }) => {
              const cls =
                "group flex items-center justify-between rounded-2xl border border-[#E5E0D8] bg-white p-4 transition hover:-translate-y-0.5 hover:border-blue-500 hover:shadow-md dark:border-white/10 dark:bg-slate-900/80 dark:hover:border-blue-400/60";
              const inner = (
                <>
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 transition group-hover:bg-blue-700 group-hover:text-white dark:bg-blue-500/15 dark:text-sky-400 dark:group-hover:bg-blue-600 dark:group-hover:text-white">
                      <Icon className="h-5 w-5" />
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-slate-900 dark:text-white">{name}</p>
                      <p className="font-[family-name:var(--font-mono)] text-[11px] text-slate-500 dark:text-slate-400">
                        {count} Qs
                      </p>
                    </div>
                  </div>
                  {slug && (
                    <span className="text-xs text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-blue-700 dark:text-slate-500 dark:group-hover:text-sky-400">
                      →
                    </span>
                  )}
                </>
              );
              return slug ? (
                <Link key={name} href={`/waec/${slug}`} className={cls}>
                  {inner}
                </Link>
              ) : (
                <div key={name} className={cls}>
                  {inner}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* Editorial Founder's Letter — High-trust centerpiece */}
      <section id="letter" className="px-4 py-12 sm:px-6 sm:py-20">
        <div className="mx-auto max-w-4xl rounded-3xl border border-[#E5E0D8] bg-white p-8 shadow-sm sm:p-14 dark:border-white/10 dark:bg-slate-900/80">
          <div className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-[#ECE7DF] pb-6 dark:border-white/10">
            <div>
              <span className="font-[family-name:var(--font-mono)] text-xs font-semibold tracking-widest text-[#8A611C] uppercase dark:text-[#DCAE57]">
                A Note from the Founder
              </span>
              <h2 className="mt-1 font-[family-name:var(--font-jakarta)] text-2xl font-extrabold text-slate-950 sm:text-3xl dark:text-white">
                Started in an NYSC physics classroom.
              </h2>
            </div>
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-blue-700 font-[family-name:var(--font-jakarta)] text-sm font-bold text-white dark:bg-blue-600">
                AA
              </div>
              <div>
                <p className="text-sm font-bold text-slate-900 dark:text-white">Alhassan Adeiza Hassan</p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Founder · Former NYSC Physics Teacher
                </p>
              </div>
            </div>
          </div>

          <blockquote className="mb-6 border-l-2 border-[#B9862A] pl-5 font-[family-name:var(--font-serif)] text-2xl leading-snug italic text-blue-900 sm:text-3xl dark:border-[#DCAE57] dark:text-sky-300">
            &ldquo;Three or four students would pass around one faded past-questions booklet — while every single one of them had a smartphone in their pocket.&rdquo;
          </blockquote>

          <div className="space-y-4 text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-300">
            <p>
              I served my NYSC year teaching Basic Science, Technology, and Physics at a secondary school. When exam season came around, I saw up close how students actually prepared for WAEC, NECO, and JAMB.
            </p>
            <p>
              Some copies of the shared booklets were so worn from reuse that parts of the print had faded out completely, leaving students half-guessing what the question even asked. Others Googled answers on random forums without ever learning the method.
            </p>
            <p className="font-medium text-slate-800 dark:text-white">
              ExamBuddie was built to close that gap: verified past questions and clear explanations any student can open on their own phone in seconds — and any parent or teacher can trust.
            </p>
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section
        id="pricing"
        className="border-y border-[#E5E0D8] bg-[#F3EFE8]/55 px-4 py-16 sm:px-6 sm:py-24 dark:border-white/10 dark:bg-slate-900/40"
      >
        <div className="mx-auto max-w-5xl">
          <div className="mb-10 text-center">
            <span className="font-[family-name:var(--font-mono)] text-xs font-semibold tracking-widest text-[#8A611C] uppercase dark:text-[#DCAE57]">
              04 · Transparent Pricing
            </span>
            <h2 className="mt-2 font-[family-name:var(--font-jakarta)] text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl dark:text-white">
              Start free. Upgrade when{" "}
              <em className="font-[family-name:var(--font-serif)] text-[1.1em] font-normal italic text-blue-700 dark:text-sky-400">
                exam season heats up.
              </em>
            </h2>
            <p className="mt-3 text-base text-slate-600 dark:text-slate-400">
              Every student starts with 5 full days of Premium free — less than the cost of two printed booklets.
            </p>
          </div>
          <PreviewPricing pricing={pricing} variant="hybrid" />
        </div>
      </section>

      {/* Honest Comparison */}
      <section className="px-4 py-16 sm:px-6 sm:py-20">
        <div className="mx-auto max-w-4xl">
          <div className="mb-10 text-center">
            <h2 className="font-[family-name:var(--font-jakarta)] text-2xl font-extrabold text-slate-950 sm:text-3xl dark:text-white">
              How ExamBuddie compares
            </h2>
            <p className="mt-2 text-sm text-slate-600 sm:text-base dark:text-slate-400">
              Built to beat torn past-question booklets and ad-heavy CBT APKs.
            </p>
          </div>
          <div className="overflow-x-auto rounded-2xl border border-[#E5E0D8] bg-white shadow-xs dark:border-white/10 dark:bg-slate-900/80">
            <table className="w-full min-w-[520px] text-sm">
              <thead>
                <tr className="border-b border-[#E5E0D8] bg-[#F3EFE8]/70 text-left dark:border-white/10 dark:bg-white/[0.03]">
                  <th className="px-5 py-3.5 font-[family-name:var(--font-mono)] text-[11px] font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                    What matters
                  </th>
                  <th className="bg-blue-50/80 px-5 py-3.5 text-center font-[family-name:var(--font-mono)] text-[11px] font-bold tracking-wider text-blue-800 uppercase dark:bg-blue-500/15 dark:text-sky-300">
                    ExamBuddie
                  </th>
                  <th className="px-5 py-3.5 text-center font-[family-name:var(--font-mono)] text-[11px] font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                    Paper Booklets
                  </th>
                  <th className="px-5 py-3.5 text-center font-[family-name:var(--font-mono)] text-[11px] font-semibold tracking-wider text-slate-500 uppercase dark:text-slate-400">
                    CBT Apps
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEBE3] dark:divide-white/10">
                {comparisonRows.map((row) => (
                  <tr key={row.feature} className="hover:bg-[#FAF8F5] dark:hover:bg-white/[0.02]">
                    <td className="px-5 py-3.5 font-medium text-slate-800 dark:text-slate-200">
                      {row.feature}
                    </td>
                    <td className="bg-blue-50/40 px-5 py-3.5 text-center font-semibold text-emerald-700 dark:bg-blue-500/10 dark:text-emerald-400">
                      ✓ {row.eb}
                    </td>
                    <td className="px-5 py-3.5 text-center text-slate-500 dark:text-slate-400">
                      {row.booklets}
                    </td>
                    <td className="px-5 py-3.5 text-center text-slate-500 dark:text-slate-400">
                      {row.apps}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Testimonials — Balanced 6-Card Grid */}
      <section className="px-4 py-16 sm:px-6 sm:py-24">
        <div className="mx-auto max-w-6xl">
          <div className="mb-12 text-center">
            <span className="font-[family-name:var(--font-mono)] text-xs font-semibold tracking-widest text-[#8A611C] uppercase dark:text-[#DCAE57]">
              05 · Endorsements
            </span>
            <h2 className="mt-2 font-[family-name:var(--font-jakarta)] text-3xl font-extrabold tracking-tight text-slate-950 sm:text-4xl dark:text-white">
              Trusted by parents, teachers &amp;{" "}
              <em className="font-[family-name:var(--font-serif)] text-[1.1em] font-normal italic text-blue-700 dark:text-sky-400">
                candidates.
              </em>
            </h2>
          </div>

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {curatedTestimonials.map((t) => (
              <figure
                key={t.name}
                className="flex flex-col justify-between rounded-2xl border border-[#E5E0D8] bg-white p-6 shadow-xs dark:border-white/10 dark:bg-slate-900/80"
              >
                <div>
                  <div className="mb-4 flex items-center justify-between border-b border-[#EFEBE3] pb-3 dark:border-white/10">
                    <span className="font-[family-name:var(--font-mono)] text-[10px] font-semibold tracking-wider text-blue-800 uppercase dark:text-sky-400">
                      {t.badge}
                    </span>
                    <span className="text-xs text-[#B9862A] dark:text-[#DCAE57]">★★★★★</span>
                  </div>
                  <blockquote className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                    &ldquo;{t.quote}&rdquo;
                  </blockquote>
                </div>
                <figcaption className="mt-6 flex items-center gap-3">
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-50 text-xs font-bold text-blue-700 dark:bg-blue-500/15 dark:text-sky-400">
                    {t.name[0]}
                  </div>
                  <div>
                    <p className="font-[family-name:var(--font-serif)] text-lg leading-tight text-slate-950 dark:text-white">
                      {t.name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">{t.role}</p>
                  </div>
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="px-4 py-16 sm:px-6 sm:py-20">
        <div className="mx-auto max-w-3xl">
          <h2 className="mb-10 text-center font-[family-name:var(--font-jakarta)] text-3xl font-extrabold text-slate-950 dark:text-white">
            Frequently asked questions
          </h2>
          <PreviewFaq variant="hybrid" />
        </div>
      </section>

      {/* Final CTA */}
      <section className="px-4 pb-16 sm:px-6 sm:pb-24">
        <div className="relative isolate mx-auto max-w-6xl overflow-hidden rounded-3xl bg-gradient-to-br from-blue-700 via-blue-900 to-slate-950 px-6 py-16 text-center text-white sm:px-12 dark:border dark:border-blue-500/30">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-28 left-1/2 -z-10 h-72 w-[36rem] -translate-x-1/2 rounded-full bg-sky-400/25 blur-3xl"
          />
          <p className="font-[family-name:var(--font-mono)] text-xs tracking-widest text-[#FDE68A] uppercase">
            READY IN 30 SECONDS · NO CARD REQUIRED
          </p>
          <h2 className="mt-3 font-[family-name:var(--font-jakarta)] text-3xl font-extrabold sm:text-4xl">
            Walk into the exam hall{" "}
            <em className="font-[family-name:var(--font-serif)] text-[1.12em] font-normal italic text-sky-200">
              prepared.
            </em>
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-base text-blue-100">
            Open @ExamBuddieBot on Telegram today and get 5 full days of Premium free.
          </p>
          <a
            href={BOT_URL_LANDING}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-8 inline-flex items-center gap-2 rounded-full bg-white px-8 py-4 text-base font-bold text-blue-900 shadow-xl transition hover:-translate-y-0.5 hover:bg-blue-50"
          >
            Start Practising Free →
          </a>
        </div>
      </section>

      {/* Structured 4-Column Footer */}
      <footer className="border-t border-[#E5E0D8] bg-white px-4 py-12 sm:px-6 dark:border-white/10 dark:bg-[#070A12]">
        <div className="mx-auto grid max-w-6xl gap-8 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="font-[family-name:var(--font-jakarta)] text-lg font-extrabold text-slate-950 dark:text-white">
              ExamBuddie
            </p>
            <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
              Verified WAEC, JAMB &amp; NECO past questions, AI explanations, and timed mocks on Telegram.
            </p>
            <div className="mt-4 flex items-center gap-2.5">
              <a
                href="https://x.com/exambuddiebot"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="X (Twitter)"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-[#E5E0D8] text-slate-500 transition-colors hover:border-blue-500 hover:text-blue-700 dark:border-white/10 dark:text-slate-400 dark:hover:border-sky-400 dark:hover:text-sky-400"
              >
                <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4">
                  <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-4.714-6.231-5.401 6.231H2.746l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
                </svg>
              </a>
              <a
                href="https://www.instagram.com/exambuddiebot"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="Instagram"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-[#E5E0D8] text-slate-500 transition-colors hover:border-blue-500 hover:text-blue-700 dark:border-white/10 dark:text-slate-400 dark:hover:border-sky-400 dark:hover:text-sky-400"
              >
                <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4">
                  <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zM12 0C8.741 0 8.333.014 7.053.072 2.695.272.273 2.69.073 7.052.014 8.333 0 8.741 0 12c0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98C8.333 23.986 8.741 24 12 24c3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98C15.668.014 15.259 0 12 0zm0 5.838a6.162 6.162 0 1 0 0 12.324 6.162 6.162 0 0 0 0-12.324zM12 16a4 4 0 1 1 0-8 4 4 0 0 1 0 8zm6.406-11.845a1.44 1.44 0 1 0 0 2.881 1.44 1.44 0 0 0 0-2.881z" />
                </svg>
              </a>
              <a
                href="https://www.tiktok.com/@exambuddiebot"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="TikTok"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-[#E5E0D8] text-slate-500 transition-colors hover:border-blue-500 hover:text-blue-700 dark:border-white/10 dark:text-slate-400 dark:hover:border-sky-400 dark:hover:text-sky-400"
              >
                <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4">
                  <path d="M12.53.02C13.84 0 15.14.01 16.44 0c.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.12-.01 2.19-.66 2.77-1.61.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.07z" />
                </svg>
              </a>
              <a
                href="https://linkedin.com/company/exambuddie"
                target="_blank"
                rel="noopener noreferrer"
                aria-label="LinkedIn"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-[#E5E0D8] text-slate-500 transition-colors hover:border-blue-500 hover:text-blue-700 dark:border-white/10 dark:text-slate-400 dark:hover:border-sky-400 dark:hover:text-sky-400"
              >
                <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4">
                  <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 01-2.063-2.065 2.064 2.064 0 112.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
                </svg>
              </a>
              <a
                href="mailto:hello@exambuddie.app"
                aria-label="Email"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-[#E5E0D8] text-slate-500 transition-colors hover:border-blue-500 hover:text-blue-700 dark:border-white/10 dark:text-slate-400 dark:hover:border-sky-400 dark:hover:text-sky-400"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="h-4 w-4">
                  <rect x="2" y="4" width="20" height="16" rx="2" />
                  <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                </svg>
              </a>
            </div>
          </div>
          <div>
            <p className="font-[family-name:var(--font-mono)] text-[11px] font-semibold tracking-wider text-slate-400 uppercase dark:text-slate-500">
              Exams
            </p>
            <ul className="mt-3 space-y-2 text-sm text-slate-600 dark:text-slate-400">
              <li>
                <Link href="/waec" className="hover:text-blue-700 dark:hover:text-sky-400">
                  WAEC Past Questions
                </Link>
              </li>
              <li>
                <Link href="/jamb" className="hover:text-blue-700 dark:hover:text-sky-400">
                  JAMB CBT Practice
                </Link>
              </li>
              <li>
                <Link href="/neco" className="hover:text-blue-700 dark:hover:text-sky-400">
                  NECO Past Questions
                </Link>
              </li>
            </ul>
          </div>
          <div>
            <p className="font-[family-name:var(--font-mono)] text-[11px] font-semibold tracking-wider text-slate-400 uppercase dark:text-slate-500">
              Resources
            </p>
            <ul className="mt-3 space-y-2 text-sm text-slate-600 dark:text-slate-400">
              <li>
                <Link href="/blog" className="hover:text-blue-700 dark:hover:text-sky-400">
                  Study Blog
                </Link>
              </li>
              <li>
                <a href="#pricing" className="hover:text-blue-700 dark:hover:text-sky-400">
                  Pricing
                </a>
              </li>
              <li>
                <a href="mailto:hello@exambuddie.app" className="hover:text-blue-700 dark:hover:text-sky-400">
                  hello@exambuddie.app
                </a>
              </li>
            </ul>
          </div>
          <div>
            <p className="font-[family-name:var(--font-mono)] text-[11px] font-semibold tracking-wider text-slate-400 uppercase dark:text-slate-500">
              Legal
            </p>
            <ul className="mt-3 space-y-2 text-sm text-slate-600 dark:text-slate-400">
              <li>
                <Link href="/privacy" className="hover:text-blue-700 dark:hover:text-sky-400">
                  Privacy Policy
                </Link>
              </li>
              <li>
                <Link href="/terms" className="hover:text-blue-700 dark:hover:text-sky-400">
                  Terms of Use
                </Link>
              </li>
              <li>
                <Link href="/refunds" className="hover:text-blue-700 dark:hover:text-sky-400">
                  Refund Policy
                </Link>
              </li>
            </ul>
          </div>
        </div>
        <div className="mx-auto mt-10 max-w-6xl border-t border-[#EFEBE3] pt-6 text-xs text-slate-400 dark:border-white/10 dark:text-slate-500">
          © {new Date().getFullYear()} ExamBuddie. Built with ❤️ for Nigerian students
        </div>
      </footer>
    </div>
  );
}
