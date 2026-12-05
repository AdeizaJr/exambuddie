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

export default async function EditorialPreviewPage() {
  const pricing = await getPricing();

  return (
    <div id="top" className="min-h-screen bg-[#FAF7F2] text-[#141923] selection:bg-[#1B3A6B] selection:text-[#FAF7F2]">
      <PreviewNav variant="editorial" />

      {/* Hero — Editorial Academic Masthead */}
      <section className="relative overflow-hidden border-b border-[#E4DDD1] px-4 pt-28 pb-16 sm:px-6 sm:pt-36 sm:pb-24">
        {/* Subtle ruled-paper texture */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 opacity-45"
          style={{
            backgroundImage: "linear-gradient(to bottom, #E7E0D4 1px, transparent 1px)",
            backgroundSize: "100% 36px",
          }}
        />

        <div className="relative mx-auto max-w-6xl">
          {/* Academic Index Bar */}
          <div className="mb-10 flex flex-wrap items-center justify-between gap-2 border-y border-[#DDD5C7] bg-[#FAF7F2]/85 py-2.5 font-[family-name:var(--font-mono)] text-[11px] tracking-wider text-[#6B7280] uppercase">
            <span>EXAM PREP ARCHIVE · NIGERIA</span>
            <span>WAEC · JAMB UTME · NECO (2010–2025)</span>
            <span className="text-[#1B3A6B] font-semibold">41,000+ VERIFIED QUESTIONS</span>
          </div>

          <div className="grid items-center gap-12 lg:grid-cols-12">
            {/* Editorial Copy */}
            <div className="lg:col-span-7">
              <h1 className="font-[family-name:var(--font-serif)] text-5xl leading-[1.03] font-normal tracking-tight text-[#141923] text-balance sm:text-6xl lg:text-[4.25rem]">
                Serious exam preparation,{" "}
                <em className="italic text-[#1B3A6B]">right inside Telegram.</em>
              </h1>

              <p className="mt-6 max-w-xl text-base leading-relaxed text-[#4B5563] sm:text-lg">
                ExamBuddie replaces torn, shared past-question booklets with a structured daily tutor — delivering real WAEC, JAMB, and NECO papers, clear step-by-step explanations, and timed mocks on any phone.
              </p>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <a
                  href={BOT_URL_LANDING}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 rounded-full bg-[#1B3A6B] px-7 py-3.5 text-sm font-semibold text-[#FAF7F2] shadow-md shadow-[#1B3A6B]/15 transition hover:bg-[#142C52] sm:text-base"
                >
                  Begin Free · 5 Days Premium Included
                  <span aria-hidden="true">→</span>
                </a>
                <a
                  href="#letter"
                  className="inline-flex items-center justify-center rounded-full border border-[#CFC6B8] bg-[#FAF7F2] px-7 py-3.5 text-sm font-semibold text-[#141923] transition hover:border-[#1B3A6B] sm:text-base"
                >
                  Read the founder&apos;s note
                </a>
              </div>

              {/* Editorial Key Figures */}
              <dl className="mt-10 grid grid-cols-3 gap-6 border-t border-[#DDD5C7] pt-6">
                {[
                  { figure: "41,000+", label: "Annotated past questions" },
                  { figure: "34", label: "WAEC, JAMB & NECO subjects" },
                  { figure: "30 sec", label: "Setup — no app download" },
                ].map((stat) => (
                  <div key={stat.label}>
                    <dt className="font-[family-name:var(--font-serif)] text-3xl text-[#1B3A6B] sm:text-4xl">
                      {stat.figure}
                    </dt>
                    <dd className="mt-1 text-xs leading-snug text-[#6B7280]">{stat.label}</dd>
                  </div>
                ))}
              </dl>
            </div>

            {/* Playable Demo framed cleanly */}
            <div className="lg:col-span-5">
              <div className="rounded-3xl border border-[#DDD5C7] bg-[#F4EFE6]/90 p-4 shadow-sm sm:p-5">
                <div className="mb-3 flex items-center justify-between px-1 font-[family-name:var(--font-mono)] text-[10px] tracking-wider text-[#6B7280] uppercase">
                  <span>Interactive Specimen Paper</span>
                  <span className="text-[#8A611C] font-semibold">Try answering below</span>
                </div>
                <PlayableBotDemo variant="editorial" />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Study Method — 4 Modes */}
      <section id="modes" className="px-4 py-16 sm:px-6 sm:py-24">
        <div className="mx-auto max-w-6xl">
          <div className="mb-10 grid gap-4 md:grid-cols-12 md:items-end">
            <div className="md:col-span-7">
              <span className="font-[family-name:var(--font-mono)] text-xs tracking-widest text-[#8A611C] uppercase">
                Section I · The Study System
              </span>
              <h2 className="mt-2 font-[family-name:var(--font-serif)] text-3xl font-normal text-[#141923] sm:text-5xl">
                Four structured methods for genuine mastery.
              </h2>
            </div>
            <p className="text-sm leading-relaxed text-[#4B5563] md:col-span-5">
              Rather than rote memorisation of answer keys, ExamBuddie guides students through explanation-led practice, timed examinations, and targeted remediation.
            </p>
          </div>
          <ModeShowcase variant="editorial" />
        </div>
      </section>

      {/* Editorial Study Pillars — Calm structured grid */}
      <section className="border-y border-[#E4DDD1] bg-[#F4EFE6] px-4 py-16 sm:px-6 sm:py-24">
        <div className="mx-auto max-w-6xl">
          <div className="mb-12 max-w-2xl">
            <span className="font-[family-name:var(--font-mono)] text-xs tracking-widest text-[#8A611C] uppercase">
              Section II · Daily Discipline
            </span>
            <h2 className="mt-2 font-[family-name:var(--font-serif)] text-3xl font-normal text-[#141923] sm:text-5xl">
              Designed for steady progress, week after week.
            </h2>
          </div>

          <div className="grid gap-px overflow-hidden rounded-3xl border border-[#DDD5C7] bg-[#DDD5C7] md:grid-cols-3">
            {[
              {
                num: "01",
                title: "Spaced Repetition Review",
                cmd: "/review",
                desc: "Every incorrect answer is logged and scheduled to reappear days later until the underlying concept is mastered.",
              },
              {
                num: "02",
                title: "Subject Formula References",
                cmd: "/formula",
                desc: "Verified quick-reference sheets for Physics, Chemistry, Mathematics, Economics, and Government — always one message away.",
              },
              {
                num: "03",
                title: "Official Exam Countdown",
                cmd: "/timetable",
                desc: "Stay oriented with WAEC, JAMB, and NECO timetable dates, daily study targets, and per-topic accuracy reports.",
              },
              {
                num: "04",
                title: "Morning Question of the Day",
                cmd: "Daily broadcast",
                desc: "A single curated question tailored to your exam board arrives every morning to keep daily revision effortless.",
              },
              {
                num: "05",
                title: "Shareable Mock Score Cards",
                cmd: "WhatsApp-ready",
                desc: "Parents and students can review clean post-mock summaries showing scores, timing, and weak areas at a glance.",
              },
              {
                num: "06",
                title: "Zero Distractions, Zero Install",
                cmd: "Telegram native",
                desc: "No bloated app store downloads, no popup ads, and seamless progress sync between a student's phone and desktop.",
              },
            ].map((item) => (
              <div key={item.num} className="flex flex-col justify-between bg-[#FAF7F2] p-7">
                <div>
                  <div className="mb-4 flex items-center justify-between font-[family-name:var(--font-mono)] text-[11px]">
                    <span className="font-semibold text-[#8A611C]">{item.num}</span>
                    <span className="rounded bg-[#F4EFE6] px-2 py-0.5 text-[#1B3A6B]">{item.cmd}</span>
                  </div>
                  <h3 className="font-[family-name:var(--font-serif)] text-2xl font-normal text-[#141923]">
                    {item.title}
                  </h3>
                  <p className="mt-2.5 text-sm leading-relaxed text-[#4B5563]">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Prominent Founder's Letter — Star of the Editorial direction */}
      <section id="letter" className="px-4 py-16 sm:px-6 sm:py-24">
        <div className="mx-auto max-w-4xl rounded-3xl border border-[#DDD5C7] bg-white p-8 shadow-sm sm:p-14">
          <div className="mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-[#E4DDD1] pb-6">
            <div>
              <span className="font-[family-name:var(--font-mono)] text-xs tracking-widest text-[#8A611C] uppercase">
                A Note from the Founder
              </span>
              <h2 className="mt-1 font-[family-name:var(--font-serif)] text-3xl text-[#141923] sm:text-4xl">
                Why ExamBuddie exists
              </h2>
            </div>
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-full bg-[#1B3A6B] font-[family-name:var(--font-serif)] text-lg text-[#FAF7F2]">
                A
              </div>
              <div>
                <p className="text-sm font-semibold text-[#141923]">Alhassan Adeiza Hassan</p>
                <p className="text-xs text-[#6B7280]">Former NYSC Physics Teacher</p>
              </div>
            </div>
          </div>

          <blockquote className="mb-6 border-l-2 border-[#B07D2B] pl-5 font-[family-name:var(--font-serif)] text-2xl leading-snug italic text-[#1B3A6B] sm:text-3xl">
            &ldquo;Three or four students would pass around one faded past-questions booklet — while every single one of them had a smartphone in their pocket.&rdquo;
          </blockquote>

          <div className="space-y-4 text-sm leading-relaxed text-[#374151] sm:text-base">
            <p>
              I served my NYSC year teaching Basic Science, Technology, and Physics at a secondary school. When exam season came around, I saw up close how students prepared for WAEC, NECO, and JAMB.
            </p>
            <p>
              Some copies of the shared booklets were so worn from reuse that parts of the print had faded out completely, leaving students half-guessing what the question even asked. Others Googled answers on random forums with no explanation of the method.
            </p>
            <p>
              ExamBuddie was built to close that gap: verified past questions and clear explanations any student can pull up on their own phone in seconds — and any parent or teacher can trust.
            </p>
          </div>
        </div>
      </section>

      {/* Syllabus Directory */}
      <section id="subjects" className="border-t border-[#E4DDD1] px-4 py-16 sm:px-6 sm:py-24">
        <div className="mx-auto max-w-6xl">
          <div className="mb-10 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <span className="font-[family-name:var(--font-mono)] text-xs tracking-widest text-[#8A611C] uppercase">
                Section III · Subject Directory
              </span>
              <h2 className="mt-2 font-[family-name:var(--font-serif)] text-3xl text-[#141923] sm:text-5xl">
                34 subjects across Science, Arts &amp; Commercial.
              </h2>
            </div>
            <p className="font-[family-name:var(--font-mono)] text-xs text-[#6B7280]">
              12 CORE SUBJECTS BELOW · +22 MORE IN BOT
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {featuredSubjects.map(({ icon: Icon, name, slug, count }) => {
              const cls =
                "group flex items-center justify-between rounded-2xl border border-[#DDD5C7] bg-[#FAF7F2] px-5 py-4 transition hover:border-[#1B3A6B] hover:bg-white";
              const inner = (
                <>
                  <div className="flex items-center gap-3.5">
                    <Icon className="h-5 w-5 text-[#1B3A6B]" />
                    <span className="font-medium text-[#141923]">{name}</span>
                  </div>
                  <div className="flex items-center gap-2 font-[family-name:var(--font-mono)] text-xs text-[#6B7280]">
                    <span>{count}</span>
                    {slug && <span className="text-[#1B3A6B] transition group-hover:translate-x-0.5">→</span>}
                  </div>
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

      {/* Endorsements — Students, Parents, Teachers */}
      <section className="border-y border-[#E4DDD1] bg-[#F4EFE6] px-4 py-16 sm:px-6 sm:py-24">
        <div className="mx-auto max-w-6xl">
          <div className="mb-12 text-center">
            <span className="font-[family-name:var(--font-mono)] text-xs tracking-widest text-[#8A611C] uppercase">
              Endorsements
            </span>
            <h2 className="mt-2 font-[family-name:var(--font-serif)] text-3xl text-[#141923] sm:text-5xl">
              Trusted by parents, teachers &amp; candidates.
            </h2>
          </div>

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {curatedTestimonials.map((t) => (
              <figure
                key={t.name}
                className="flex flex-col justify-between rounded-2xl border border-[#DDD5C7] bg-[#FAF7F2] p-6"
              >
                <div>
                  <div className="mb-4 flex items-center justify-between border-b border-[#E4DDD1] pb-3">
                    <span className="font-[family-name:var(--font-mono)] text-[11px] font-semibold text-[#1B3A6B] uppercase">
                      {t.badge}
                    </span>
                    <span className="text-xs text-[#B07D2B]">★★★★★</span>
                  </div>
                  <blockquote className="text-sm leading-relaxed text-[#374151]">
                    &ldquo;{t.quote}&rdquo;
                  </blockquote>
                </div>
                <figcaption className="mt-6">
                  <p className="font-[family-name:var(--font-serif)] text-lg text-[#141923]">{t.name}</p>
                  <p className="text-xs text-[#6B7280]">{t.role}</p>
                </figcaption>
              </figure>
            ))}
          </div>
        </div>
      </section>

      {/* Pricing / Tuition */}
      <section id="pricing" className="px-4 py-16 sm:px-6 sm:py-24">
        <div className="mx-auto max-w-5xl">
          <div className="mb-10 text-center">
            <span className="font-[family-name:var(--font-mono)] text-xs tracking-widest text-[#8A611C] uppercase">
              Transparent Plans
            </span>
            <h2 className="mt-2 font-[family-name:var(--font-serif)] text-3xl text-[#141923] sm:text-5xl">
              Affordable for every household.
            </h2>
            <p className="mt-3 text-base text-[#4B5563]">
              Begin free with 5 days of unrestricted Premium access — less than the cost of two printed booklets.
            </p>
          </div>
          <PreviewPricing pricing={pricing} variant="editorial" />
        </div>
      </section>

      {/* Comparison */}
      <section className="px-4 py-12 sm:px-6 sm:py-20">
        <div className="mx-auto max-w-4xl">
          <h2 className="mb-8 text-center font-[family-name:var(--font-serif)] text-3xl text-[#141923]">
            ExamBuddie vs. traditional study tools
          </h2>
          <div className="overflow-x-auto rounded-2xl border border-[#DDD5C7] bg-white">
            <table className="w-full min-w-[520px] text-sm">
              <thead>
                <tr className="border-b border-[#DDD5C7] bg-[#F4EFE6] text-left">
                  <th className="px-5 py-3.5 font-[family-name:var(--font-mono)] text-[11px] text-[#6B7280] uppercase">
                    Criterion
                  </th>
                  <th className="bg-[#1B3A6B]/8 px-5 py-3.5 text-center font-[family-name:var(--font-mono)] text-[11px] font-bold text-[#1B3A6B] uppercase">
                    ExamBuddie
                  </th>
                  <th className="px-5 py-3.5 text-center font-[family-name:var(--font-mono)] text-[11px] text-[#6B7280] uppercase">
                    Paper Booklets
                  </th>
                  <th className="px-5 py-3.5 text-center font-[family-name:var(--font-mono)] text-[11px] text-[#6B7280] uppercase">
                    CBT Apps
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ECE6DC]">
                {comparisonRows.map((row) => (
                  <tr key={row.feature}>
                    <td className="px-5 py-3.5 font-medium text-[#141923]">{row.feature}</td>
                    <td className="bg-[#1B3A6B]/[0.04] px-5 py-3.5 text-center font-semibold text-[#1B3A6B]">
                      ✓ {row.eb}
                    </td>
                    <td className="px-5 py-3.5 text-center text-[#6B7280]">{row.booklets}</td>
                    <td className="px-5 py-3.5 text-center text-[#6B7280]">{row.apps}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="px-4 py-16 sm:px-6 sm:py-20">
        <div className="mx-auto max-w-3xl">
          <h2 className="mb-10 text-center font-[family-name:var(--font-serif)] text-3xl text-[#141923] sm:text-4xl">
            Frequently asked questions
          </h2>
          <PreviewFaq variant="editorial" />
        </div>
      </section>

      {/* Final CTA */}
      <section className="px-4 pb-16 sm:px-6 sm:pb-24">
        <div className="mx-auto max-w-5xl rounded-3xl bg-[#1B3A6B] px-6 py-16 text-center text-[#FAF7F2] sm:px-12">
          <p className="font-[family-name:var(--font-mono)] text-xs tracking-widest text-[#DCAE57] uppercase">
            READY IN 30 SECONDS · NO CARD REQUIRED
          </p>
          <h2 className="mt-3 font-[family-name:var(--font-serif)] text-4xl sm:text-5xl">
            Walk into the exam hall prepared.
          </h2>
          <p className="mx-auto mt-3 max-w-lg text-sm text-[#DCE4F0] sm:text-base">
            Open @ExamBuddieBot on Telegram today and try 5 full days of Premium free.
          </p>
          <a
            href={BOT_URL_LANDING}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-8 inline-flex items-center gap-2 rounded-full bg-[#FAF7F2] px-8 py-4 text-sm font-bold text-[#1B3A6B] transition hover:bg-[#F4EFE6] sm:text-base"
          >
            Open ExamBuddie on Telegram →
          </a>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-[#E4DDD1] bg-[#F4EFE6] px-4 pt-12 pb-24 sm:px-6">
        <div className="mx-auto flex max-w-6xl flex-col justify-between gap-6 sm:flex-row sm:items-center">
          <div>
            <p className="font-[family-name:var(--font-serif)] text-2xl text-[#141923]">ExamBuddie</p>
            <p className="mt-1 text-xs text-[#6B7280]">
              Built for Nigerian secondary school candidates, parents &amp; educators.
            </p>
          </div>
          <div className="flex flex-wrap gap-5 text-xs text-[#4B5563]">
            <Link href="/waec" className="hover:text-[#1B3A6B]">WAEC</Link>
            <Link href="/jamb" className="hover:text-[#1B3A6B]">JAMB</Link>
            <Link href="/neco" className="hover:text-[#1B3A6B]">NECO</Link>
            <Link href="/blog" className="hover:text-[#1B3A6B]">Blog</Link>
            <Link href="/privacy" className="hover:text-[#1B3A6B]">Privacy</Link>
            <Link href="/terms" className="hover:text-[#1B3A6B]">Terms</Link>
            <Link href="/refunds" className="hover:text-[#1B3A6B]">Refunds</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
