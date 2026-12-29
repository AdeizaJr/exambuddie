import type { Metadata } from "next";
import Link from "next/link";
import { Nav } from "../../components/Nav";

const BOT_URL_NOVEL = "https://t.me/ExamBuddieBot?start=from_jamb_novel";
const NOVEL_PDF_URL = "/downloads/wounds-to-wings-samuel-adekoya.pdf";
const NOVEL_DOWNLOAD_NAME = "Wounds-to-Wings-by-Samuel-Adekoya-JAMB-Novel.pdf";

export const metadata: Metadata = {
  title: "Download Wounds to Wings by Samuel Adekoya (JAMB Novel PDF) | ExamBuddie",
  description:
    "Download the JAMB recommended novel Wounds to Wings by Samuel Adekoya (PDF, 20 pages) for free, and practice JAMB Use of English past questions on Telegram with ExamBuddie.",
  keywords: [
    "Wounds to Wings PDF",
    "Wounds to Wings Samuel Adekoya",
    "JAMB recommended novel PDF download",
    "JAMB Use of English novel",
    "download JAMB novel",
    "ExamBuddie JAMB",
  ],
  alternates: { canonical: "/jamb/novel" },
  openGraph: {
    title: "Wounds to Wings by Samuel Adekoya — JAMB Recommended Novel (PDF)",
    description:
      "Free PDF download of the JAMB recommended novel Wounds to Wings by Samuel Adekoya, plus JAMB Use of English practice on Telegram.",
    type: "website",
    url: "https://exambuddie.app/jamb/novel",
    siteName: "ExamBuddie",
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "ExamBuddie: JAMB Recommended Novel Download" }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Wounds to Wings by Samuel Adekoya — JAMB Novel PDF",
    description: "Download the JAMB recommended novel Wounds to Wings (PDF) free on ExamBuddie.",
    images: ["/opengraph-image"],
  },
};

export default function JambNovelPage() {
  return (
    <div className="font-sans">
      <Nav />

      {/* Hero */}
      <section className="bg-gradient-to-b from-blue-50 to-white px-4 pt-28 pb-16 sm:px-6 sm:pt-32 sm:pb-24 dark:from-slate-900 dark:to-slate-950">
        <div className="mx-auto max-w-3xl text-center">
          <div className="mb-6 inline-flex items-center gap-2 rounded-full bg-blue-100 px-3 py-1.5 text-xs font-medium text-blue-700 sm:px-4 sm:text-sm dark:bg-blue-950 dark:text-blue-300">
            📖 JAMB Recommended Novel · Use of English
          </div>
          <h1 className="mb-4 text-3xl leading-tight font-bold tracking-tight text-slate-900 sm:text-5xl dark:text-white">
            Wounds to Wings
          </h1>
          <p className="mb-6 text-base font-medium text-blue-700 sm:text-lg dark:text-blue-400">
            By Samuel Adekoya
          </p>
          <p className="mx-auto mb-8 max-w-2xl text-base leading-relaxed text-slate-600 sm:mb-10 sm:text-lg dark:text-slate-400">
            Download the JAMB UTME recommended novel in PDF format so you can read offline anytime, then test yourself with real JAMB Use of English questions on ExamBuddie.
          </p>

          <div className="flex flex-col items-center justify-center gap-3 sm:flex-row sm:gap-4">
            <a
              href={NOVEL_PDF_URL}
              download={NOVEL_DOWNLOAD_NAME}
              className="inline-flex items-center gap-2 rounded-full bg-blue-700 px-7 py-3.5 text-base font-bold text-white shadow-lg shadow-blue-200 transition-colors hover:bg-blue-800 sm:px-8 sm:py-4 sm:text-lg dark:shadow-none"
            >
              <span>Download PDF (20 pages)</span>
              <span aria-hidden="true">↓</span>
            </a>
            <a
              href={BOT_URL_NOVEL}
              target="_blank"
              rel="noopener noreferrer"
              className="rounded-full border border-slate-300 bg-white px-6 py-3.5 text-base font-semibold text-slate-800 transition-colors hover:bg-slate-50 sm:px-8 sm:py-4 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Practice JAMB English →
            </a>
          </div>

          <p className="mt-5 text-xs text-slate-500 sm:text-sm dark:text-slate-400">
            PDF · 20 pages · Free direct download
          </p>
        </div>
      </section>

      {/* Details Card */}
      <section className="px-4 py-12 sm:px-6 sm:py-16">
        <div className="mx-auto max-w-3xl rounded-2xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
          <h2 className="mb-4 text-xl font-bold text-slate-900 sm:text-2xl dark:text-white">
            How to prepare for the JAMB novel section
          </h2>
          <ul className="space-y-3 text-sm leading-relaxed text-slate-600 sm:text-base dark:text-slate-400">
            <li>
              <strong className="text-slate-900 dark:text-white">1. Read the full text carefully:</strong> Pay close attention to character names, relationships, settings, and turning points—JAMB frequently tests specific details.
            </li>
            <li>
              <strong className="text-slate-900 dark:text-white">2. Note key themes &amp; lessons:</strong> Understand the central message of <em>Wounds to Wings</em> and how each character&apos;s choices reflect it.
            </li>
            <li>
              <strong className="text-slate-900 dark:text-white">3. Practice CBT-style questions:</strong> Use ExamBuddie on Telegram to drill JAMB Use of English past questions and build exam speed.
            </li>
          </ul>
          <div className="mt-6 flex flex-wrap gap-4 border-t border-slate-100 pt-6 text-sm dark:border-slate-800">
            <Link href="/jamb" className="font-semibold text-blue-700 hover:underline dark:text-blue-400">
              ← Back to JAMB UTME Prep
            </Link>
            <Link href="/jamb/english" className="font-semibold text-blue-700 hover:underline dark:text-blue-400">
              JAMB English Past Questions →
            </Link>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-100 px-4 py-8 sm:px-6 sm:py-10 dark:border-slate-800">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 text-center text-xs text-slate-500 sm:gap-4 sm:text-sm md:flex-row md:text-left dark:text-slate-400">
          <Link href="/" className="text-sm font-bold text-slate-700 hover:text-blue-700 sm:text-base dark:text-slate-200 dark:hover:text-blue-400">ExamBuddie</Link>
          <div className="flex flex-col items-center gap-1">
            <span>© {new Date().getFullYear()} ExamBuddie. All Rights Reserved.</span>
            <span>Built with ❤️ for Nigerian students.</span>
          </div>
          <div className="flex gap-4">
            <Link href="/jamb" className="hover:text-blue-700 dark:hover:text-blue-400">JAMB →</Link>
            <Link href="/waec" className="hover:text-blue-700 dark:hover:text-blue-400">WAEC →</Link>
            <Link href="/neco" className="hover:text-blue-700 dark:hover:text-blue-400">NECO →</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
