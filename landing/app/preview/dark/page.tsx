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
  MedalIcon,
  RepeatIcon,
  TargetIcon,
  RulerIcon,
  BoltIcon,
} from "../../components/icons";

export default async function DarkTechPreviewPage() {
  const pricing = await getPricing();

  return (
    <div id="top" className="min-h-screen bg-[#07090F] text-slate-100 selection:bg-blue-500/30 selection:text-white">
      <PreviewNav variant="dark" />

      {/* Hero */}
      <section className="relative isolate overflow-hidden px-4 pt-28 pb-16 sm:px-6 sm:pt-36 sm:pb-24">
        {/* Ambient cosmic / architectural backdrop */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
          <div className="absolute -top-40 left-1/4 h-[34rem] w-[34rem] rounded-full bg-blue-600/20 blur-[130px]" />
          <div className="absolute top-16 right-[10%] h-[26rem] w-[26rem] rounded-full bg-indigo-500/15 blur-[120px]" />
          <div
            className="absolute inset-0 opacity-30"
            style={{
              backgroundImage:
                "linear-gradient(to right, rgba(148,163,184,0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(148,163,184,0.08) 1px, transparent 1px)",
              backgroundSize: "48px 48px",
              maskImage: "radial-gradient(ellipse 80% 60% at 50% 0%, #000 30%, transparent 100%)",
            }}
          />
        </div>

        <div className="mx-auto max-w-6xl">
          <div className="grid items-center gap-12 lg:grid-cols-12">
            {/* Left Copy */}
            <div className="text-center lg:col-span-7 lg:text-left">
              <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-blue-400/25 bg-blue-500/10 px-3.5 py-1.5 font-[family-name:var(--font-mono)] text-[11px] font-semibold text-blue-300">
                <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-400" />
                LIVE ON TELEGRAM · WAEC · JAMB · NECO
              </div>

              <h1 className="font-[family-name:var(--font-jakarta)] text-4xl leading-[1.05] font-extrabold tracking-tight text-white text-balance sm:text-5xl lg:text-[3.6rem]">
                Turn exam prep into{" "}
                <span className="bg-gradient-to-r from-sky-400 via-blue-400 to-indigo-400 bg-clip-text text-transparent">
                  an unfair advantage.
                </span>
              </h1>

              <p className="mx-auto mt-6 max-w-xl text-base leading-relaxed text-slate-400 sm:text-lg lg:mx-0">
                Drill 41,000+ past questions, unlock instant AI explanations, race classmates in live Challenge Rooms, and climb 30 ranks — all without leaving Telegram.
              </p>

              <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row lg:justify-start">
                <a
                  href={BOT_URL_LANDING}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-blue-600 to-indigo-600 px-7 py-3.5 text-sm font-bold text-white shadow-[0_0_40px_-8px_rgba(59,130,246,0.75)] transition hover:-translate-y-0.5 hover:from-blue-500 hover:to-indigo-500 sm:text-base"
                >
                  Launch @ExamBuddieBot
                  <span aria-hidden="true">→</span>
                </a>
                <a
                  href="#modes"
                  className="inline-flex items-center justify-center rounded-full border border-white/15 bg-white/[0.04] px-7 py-3.5 text-sm font-semibold text-slate-200 transition hover:border-white/30 hover:bg-white/[0.08] sm:text-base"
                >
                  See all 4 modes
                </a>
              </div>

              {/* Telemetry Stats Strip */}
              <div className="mt-10 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[
                  { val: "41,000+", label: "Past Questions", accent: "text-white" },
                  { val: "34", label: "Subjects", accent: "text-sky-400" },
                  { val: "30", label: "XP Ranks", accent: "text-amber-400" },
                  { val: "5 Days", label: "Free Premium", accent: "text-emerald-400" },
                ].map((s) => (
                  <div
                    key={s.label}
                    className="rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3.5 text-left backdrop-blur"
                  >
                    <p className={`font-[family-name:var(--font-mono)] text-xl font-bold ${s.accent}`}>
                      {s.val}
                    </p>
                    <p className="mt-0.5 text-[11px] text-slate-400">{s.label}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Right Interactive Phone */}
            <div className="lg:col-span-5">
              <PlayableBotDemo variant="dark" />
            </div>
          </div>
        </div>
      </section>

      {/* Command Center — 4 Modes */}
      <section id="modes" className="px-4 py-16 sm:px-6 sm:py-24">
        <div className="mx-auto max-w-6xl">
          <div className="mb-10 flex flex-col justify-between gap-4 md:flex-row md:items-end">
            <div className="max-w-xl">
              <span className="font-[family-name:var(--font-mono)] text-xs font-semibold tracking-widest text-sky-400 uppercase">
                Command Center
              </span>
              <h2 className="mt-2 font-[family-name:var(--font-jakarta)] text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
                Four precision modes. Zero fluff.
              </h2>
            </div>
            <p className="max-w-sm text-sm text-slate-400">
              Switch between modes with one tap inside Telegram depending on whether you have 3 minutes or a full hour.
            </p>
          </div>
          <ModeShowcase variant="dark" />
        </div>
      </section>

      {/* Gaming / Progression Bento Grid */}
      <section className="px-4 py-16 sm:px-6 sm:py-24">
        <div className="mx-auto max-w-6xl">
          <div className="mb-12 max-w-2xl">
            <span className="font-[family-name:var(--font-mono)] text-xs font-semibold tracking-widest text-emerald-400 uppercase">
              Progression &amp; Retention Engine
            </span>
            <h2 className="mt-2 font-[family-name:var(--font-jakarta)] text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
              Built like a game you actually want to open every night.
            </h2>
          </div>

          <div className="grid gap-4 md:grid-cols-12">
            {/* Rank Progression Card */}
            <div className="rounded-3xl border border-white/10 bg-gradient-to-br from-blue-950/60 via-[#0D1322] to-[#0B0F1A] p-6 md:col-span-7">
              <div className="flex items-start justify-between">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-400/15 text-amber-400">
                  <MedalIcon className="h-5 w-5" />
                </div>
                <span className="rounded-full border border-amber-400/30 bg-amber-400/10 px-3 py-1 font-[family-name:var(--font-mono)] text-[11px] font-semibold text-amber-300">
                  30 RANKS · ROOKIE → LEGEND
                </span>
              </div>
              <h3 className="mt-4 font-[family-name:var(--font-jakarta)] text-xl font-bold text-white">
                XP Ranks, Badges &amp; Referral Leaderboards
              </h3>
              <p className="mt-2 max-w-lg text-sm text-slate-400">
                Every correct answer pushes you up the rank ladder. Invite classmates with <span className="font-[family-name:var(--font-mono)] text-sky-300">/invite</span> to earn free Premium days and climb the leaderboard.
              </p>

              <div className="mt-6 grid grid-cols-4 gap-2">
                {[
                  { rank: "R01", title: "Rookie", done: true },
                  { rank: "R10", title: "Contender", done: true },
                  { rank: "R18", title: "Scholar", active: true },
                  { rank: "R30", title: "Legend", done: false },
                ].map((r) => (
                  <div
                    key={r.rank}
                    className={`rounded-2xl border p-3 ${
                      r.active
                        ? "border-amber-400/60 bg-amber-400/10"
                        : r.done
                          ? "border-emerald-500/30 bg-emerald-500/10"
                          : "border-white/10 bg-white/[0.02]"
                    }`}
                  >
                    <p className="font-[family-name:var(--font-mono)] text-[10px] text-slate-400">{r.rank}</p>
                    <p className="mt-1 text-xs font-bold text-white">{r.title}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Streak & Freeze Card */}
            <div className="rounded-3xl border border-white/10 bg-[#0D121F] p-6 md:col-span-5">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-orange-500/15 text-orange-400">
                <FlameIcon className="h-5 w-5" />
              </div>
              <h3 className="mt-4 font-[family-name:var(--font-jakarta)] text-xl font-bold text-white">
                Unbreakable Study Streaks
              </h3>
              <p className="mt-2 text-sm text-slate-400">
                Daily Question drops every morning. Miss a hectic school day? Your weekly Streak Freeze keeps your chain alive.
              </p>
              <div className="mt-6 rounded-2xl border border-white/10 bg-black/40 p-4">
                <div className="flex items-baseline justify-between">
                  <span className="font-[family-name:var(--font-mono)] text-3xl font-extrabold text-amber-400">
                    45 DAYS
                  </span>
                  <span className="rounded-full bg-sky-500/15 px-2.5 py-1 font-[family-name:var(--font-mono)] text-[10px] text-sky-300">
                    SHIELD ARMED
                  </span>
                </div>
                <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                  <div className="h-full w-[88%] rounded-full bg-gradient-to-r from-amber-500 to-orange-400" />
                </div>
              </div>
            </div>

            {/* Spaced Repetition */}
            <div className="rounded-3xl border border-white/10 bg-[#0D121F] p-6 md:col-span-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400">
                <RepeatIcon className="h-5 w-5" />
              </div>
              <h3 className="mt-4 font-[family-name:var(--font-jakarta)] text-base font-bold text-white">
                Spaced Repetition Loop
              </h3>
              <p className="mt-1.5 text-sm text-slate-400">
                Missed questions never vanish. <span className="font-[family-name:var(--font-mono)] text-xs text-emerald-300">/review</span> brings them back at the exact interval that locks them into memory.
              </p>
            </div>

            {/* Formula Drawer */}
            <div className="rounded-3xl border border-white/10 bg-[#0D121F] p-6 md:col-span-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400">
                <RulerIcon className="h-5 w-5" />
              </div>
              <h3 className="mt-4 font-[family-name:var(--font-jakarta)] text-base font-bold text-white">
                Instant Formula Sheets
              </h3>
              <p className="mt-1.5 text-sm text-slate-400">
                Type <span className="font-[family-name:var(--font-mono)] text-xs text-sky-300">/formula</span> mid-session for Physics, Chemistry, Maths &amp; Economics cheat sheets.
              </p>
            </div>

            {/* Zero Install Speed */}
            <div className="rounded-3xl border border-white/10 bg-[#0D121F] p-6 md:col-span-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-500/15 text-indigo-400">
                <BoltIcon className="h-5 w-5" />
              </div>
              <h3 className="mt-4 font-[family-name:var(--font-jakarta)] text-base font-bold text-white">
                Zero Download. Instant Sync.
              </h3>
              <p className="mt-1.5 text-sm text-slate-400">
                Runs inside Telegram on any Android, iPhone, or desktop. Uses almost zero data and zero phone storage.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Subjects */}
      <section id="subjects" className="border-y border-white/[0.06] bg-[#0A0E19] px-4 py-16 sm:px-6 sm:py-24">
        <div className="mx-auto max-w-6xl">
          <div className="mb-10 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <span className="font-[family-name:var(--font-mono)] text-xs font-semibold tracking-widest text-sky-400 uppercase">
                Question Bank
              </span>
              <h2 className="mt-2 font-[family-name:var(--font-jakarta)] text-3xl font-extrabold text-white">
                34 Subjects. 3 Exam Boards.
              </h2>
            </div>
            <span className="w-fit rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 font-[family-name:var(--font-mono)] text-xs text-slate-300">
              Showing 12 core · +22 more inside Telegram
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {featuredSubjects.map(({ icon: Icon, name, slug, count }) => {
              const cls =
                "group flex items-center justify-between rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 transition hover:-translate-y-0.5 hover:border-blue-500/60 hover:bg-blue-500/10";
              const inner = (
                <>
                  <div className="flex items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-500/15 text-sky-400 transition group-hover:bg-blue-600 group-hover:text-white">
                      <Icon className="h-5 w-5" />
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-white">{name}</p>
                      <p className="font-[family-name:var(--font-mono)] text-[11px] text-slate-400">
                        {count} Qs
                      </p>
                    </div>
                  </div>
                  {slug && <span className="text-xs text-slate-500 group-hover:text-sky-300">→</span>}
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
      <section id="pricing" className="px-4 py-16 sm:px-6 sm:py-24">
        <div className="mx-auto max-w-5xl">
          <div className="mb-10 text-center">
            <span className="font-[family-name:var(--font-mono)] text-xs font-semibold tracking-widest text-amber-400 uppercase">
              Simple Pricing
            </span>
            <h2 className="mt-2 font-[family-name:var(--font-jakarta)] text-3xl font-extrabold text-white sm:text-4xl">
              5 days Premium free. Zero friction.
            </h2>
            <p className="mt-3 text-base text-slate-400">
              Start free today and upgrade only when you want unlimited drills, mocks, and Challenge Rooms.
            </p>
          </div>
          <PreviewPricing pricing={pricing} variant="dark" />
        </div>
      </section>

      {/* Compact Comparison */}
      <section className="px-4 py-12 sm:px-6 sm:py-20">
        <div className="mx-auto max-w-4xl">
          <h2 className="mb-8 text-center font-[family-name:var(--font-jakarta)] text-2xl font-extrabold text-white sm:text-3xl">
            Why students switch from booklets &amp; APKs
          </h2>
          <div className="overflow-x-auto rounded-2xl border border-white/10 bg-[#0B101D]">
            <table className="w-full min-w-[520px] text-sm">
              <thead>
                <tr className="border-b border-white/10 bg-white/[0.03] text-left">
                  <th className="px-5 py-3.5 text-xs font-semibold tracking-wider text-slate-400 uppercase">
                    Capability
                  </th>
                  <th className="bg-blue-600/15 px-5 py-3.5 text-center text-xs font-bold tracking-wider text-sky-300 uppercase">
                    ExamBuddie
                  </th>
                  <th className="px-5 py-3.5 text-center text-xs font-semibold tracking-wider text-slate-400 uppercase">
                    Booklets
                  </th>
                  <th className="px-5 py-3.5 text-center text-xs font-semibold tracking-wider text-slate-400 uppercase">
                    CBT Apps
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {comparisonRows.map((row) => (
                  <tr key={row.feature} className="hover:bg-white/[0.02]">
                    <td className="px-5 py-3.5 text-slate-200">{row.feature}</td>
                    <td className="bg-blue-600/10 px-5 py-3.5 text-center font-semibold text-emerald-400">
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

      {/* Testimonials */}
      <section className="px-4 py-16 sm:px-6 sm:py-24">
        <div className="mx-auto max-w-6xl">
          <div className="mb-12 text-center">
            <span className="font-[family-name:var(--font-mono)] text-xs font-semibold tracking-widest text-emerald-400 uppercase">
              Verified Reviews
            </span>
            <h2 className="mt-2 font-[family-name:var(--font-jakarta)] text-3xl font-extrabold text-white sm:text-4xl">
              From students, parents &amp; teachers across Nigeria
            </h2>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {curatedTestimonials.map((t) => (
              <div
                key={t.name}
                className="flex flex-col justify-between rounded-2xl border border-white/10 bg-white/[0.03] p-6"
              >
                <div>
                  <div className="mb-4 flex items-center justify-between">
                    <span className="text-sm text-amber-400">★★★★★</span>
                    <span className="rounded-full border border-white/10 bg-white/[0.05] px-2.5 py-0.5 font-[family-name:var(--font-mono)] text-[10px] text-slate-300">
                      {t.badge}
                    </span>
                  </div>
                  <p className="text-sm leading-relaxed text-slate-300">&ldquo;{t.quote}&rdquo;</p>
                </div>
                <div className="mt-6 flex items-center gap-3 border-t border-white/[0.07] pt-4">
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-600/25 text-xs font-bold text-sky-300">
                    {t.name[0]}
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-white">{t.name}</p>
                    <p className="text-xs text-slate-400">{t.role}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Founder Note */}
      <section className="px-4 py-12 sm:px-6 sm:py-20">
        <div className="mx-auto max-w-5xl rounded-3xl border border-white/10 bg-gradient-to-br from-[#0F172A] to-[#090D16] p-8 sm:p-12">
          <div className="grid gap-8 lg:grid-cols-12">
            <div className="lg:col-span-4">
              <span className="font-[family-name:var(--font-mono)] text-xs text-sky-400 uppercase">
                Origin Story
              </span>
              <h2 className="mt-2 font-[family-name:var(--font-jakarta)] text-2xl font-extrabold text-white">
                Built from a real classroom.
              </h2>
              <div className="mt-6 flex items-center gap-3">
                <div className="flex h-11 w-11 items-center justify-center rounded-full bg-blue-600 font-bold text-white">
                  AA
                </div>
                <div>
                  <p className="text-sm font-bold text-white">Alhassan Adeiza Hassan</p>
                  <p className="text-xs text-slate-400">Founder · NYSC Physics Teacher</p>
                </div>
              </div>
            </div>
            <div className="space-y-4 text-sm leading-relaxed text-slate-300 sm:text-base lg:col-span-8">
              <p>
                During my NYSC year teaching Basic Science, Technology, and Physics, I watched four students share a single faded past-questions booklet while each one already had a smartphone in their pocket.
              </p>
              <p className="text-slate-400">
                They weren&apos;t short on ambition or internet access — they just had nothing built specifically for how WAEC, NECO, and JAMB work. ExamBuddie closes that gap in 30 seconds inside Telegram.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="px-4 py-16 sm:px-6 sm:py-20">
        <div className="mx-auto max-w-3xl">
          <h2 className="mb-10 text-center font-[family-name:var(--font-jakarta)] text-3xl font-extrabold text-white">
            Questions, answered.
          </h2>
          <PreviewFaq variant="dark" />
        </div>
      </section>

      {/* Final CTA */}
      <section className="px-4 pb-16 sm:px-6 sm:pb-24">
        <div className="relative isolate mx-auto max-w-6xl overflow-hidden rounded-3xl border border-blue-500/30 bg-gradient-to-r from-blue-700 via-indigo-700 to-blue-900 px-6 py-16 text-center text-white sm:px-12">
          <div className="mx-auto max-w-xl">
            <div className="mb-4 inline-flex items-center gap-2 rounded-full bg-white/10 px-3 py-1 font-[family-name:var(--font-mono)] text-xs text-amber-300">
              <TargetIcon className="h-3.5 w-3.5" />
              READY IN 30 SECONDS
            </div>
            <h2 className="font-[family-name:var(--font-jakarta)] text-3xl font-extrabold sm:text-4xl">
              Lock in your exam score.
            </h2>
            <p className="mt-3 text-base text-blue-100">
              Start free today with 5 days of unrestricted Premium on Telegram.
            </p>
            <a
              href={BOT_URL_LANDING}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-8 inline-flex items-center gap-2 rounded-full bg-white px-8 py-4 text-base font-bold text-slate-950 shadow-2xl transition hover:-translate-y-0.5 hover:bg-blue-50"
            >
              Launch ExamBuddie Free →
            </a>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-white/10 px-4 pt-12 pb-24 text-slate-400 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-col justify-between gap-6 sm:flex-row sm:items-center">
          <div>
            <p className="font-[family-name:var(--font-jakarta)] text-lg font-extrabold text-white">
              ExamBuddie
            </p>
            <p className="mt-1 text-xs text-slate-500">
              WAEC, JAMB &amp; NECO practice inside Telegram.
            </p>
          </div>
          <div className="flex flex-wrap gap-5 text-xs">
            <Link href="/waec" className="hover:text-white">WAEC</Link>
            <Link href="/jamb" className="hover:text-white">JAMB</Link>
            <Link href="/neco" className="hover:text-white">NECO</Link>
            <Link href="/blog" className="hover:text-white">Blog</Link>
            <Link href="/privacy" className="hover:text-white">Privacy</Link>
            <Link href="/terms" className="hover:text-white">Terms</Link>
            <Link href="/refunds" className="hover:text-white">Refunds</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
