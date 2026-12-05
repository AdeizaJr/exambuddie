import {
  RulerIcon,
  DnaIcon,
  FlaskIcon,
  AtomIcon,
  BookOpenIcon,
  GlobeIcon,
  ScrollIcon,
  CoinsIcon,
  ChartBarIcon,
  BookHeartIcon,
  LeafIcon,
  ColumnsIcon,
} from "../../components/icons";

export const BOT_URL_LANDING = "https://t.me/ExamBuddieBot?start=from_landing";

export type PreviewVariant = "edtech" | "dark" | "editorial" | "hybrid";

export interface DemoQuestion {
  id: string;
  tag: string;
  board: string;
  year: string;
  question: string;
  options: string[];
  correct: number;
  explanation: string;
}

export const demoQuestions: DemoQuestion[] = [
  {
    id: "chem",
    tag: "Chemistry",
    board: "WAEC",
    year: "2023",
    question: "Which gas is liberated when dilute HCl reacts with granulated zinc?",
    options: ["Oxygen", "Hydrogen", "Chlorine", "Carbon (IV) oxide"],
    correct: 1,
    explanation:
      "Zinc displaces hydrogen from dilute hydrochloric acid: Zn + 2HCl → ZnCl₂ + H₂↑. Hydrogen burns with a pop sound.",
  },
  {
    id: "math",
    tag: "Mathematics",
    board: "JAMB",
    year: "2023",
    question: "If 2x + 5 = 13, what is the value of 3x − 1?",
    options: ["9", "11", "12", "15"],
    correct: 1,
    explanation:
      "First solve 2x = 13 − 5 = 8, so x = 4. Substituting into 3x − 1 gives 3(4) − 1 = 11.",
  },
  {
    id: "bio",
    tag: "Biology",
    board: "JAMB",
    year: "2022",
    question: "Which organelle is primarily responsible for cellular respiration and ATP synthesis?",
    options: ["Ribosome", "Golgi apparatus", "Mitochondrion", "Lysosome"],
    correct: 2,
    explanation:
      "Mitochondria convert glucose and oxygen into usable energy (ATP) during aerobic respiration.",
  },
  {
    id: "phy",
    tag: "Physics",
    board: "NECO",
    year: "2023",
    question: "The SI unit of electric current is the:",
    options: ["Volt", "Watt", "Ohm", "Ampere"],
    correct: 3,
    explanation:
      "Current measures rate of charge flow (coulombs per second), whose SI unit is the Ampere (A).",
  },
  {
    id: "eng",
    tag: "English",
    board: "WAEC",
    year: "2023",
    question: "Choose the option nearest in meaning to the italicised word: She gave an ELOQUENT speech.",
    options: ["Silent", "Fluent", "Hesitant", "Lengthy"],
    correct: 1,
    explanation:
      "'Eloquent' describes speech or writing that is fluent, clear, and persuasive.",
  },
  {
    id: "eco",
    tag: "Economics",
    board: "WAEC",
    year: "2022",
    question: "When demand rises while supply remains constant, equilibrium price will:",
    options: ["Fall sharply", "Stay unchanged", "Rise", "Drop to zero"],
    correct: 2,
    explanation:
      "Higher demand against fixed supply creates excess demand (shortage), bidding the market price upward.",
  },
];

export const featuredSubjects = [
  { icon: RulerIcon, name: "Mathematics", slug: "math", count: "1,800+" },
  { icon: BookOpenIcon, name: "English Language", slug: "english", count: "3,900+" },
  { icon: DnaIcon, name: "Biology", slug: "biology", count: "2,100+" },
  { icon: FlaskIcon, name: "Chemistry", slug: "chemistry", count: "1,900+" },
  { icon: AtomIcon, name: "Physics", slug: "physics", count: "1,850+" },
  { icon: CoinsIcon, name: "Economics", slug: "economics", count: "1,700+" },
  { icon: ColumnsIcon, name: "Government", slug: "government", count: "1,600+" },
  { icon: ChartBarIcon, name: "Accounts", slug: "accounts", count: "1,200+" },
  { icon: GlobeIcon, name: "Geography", slug: "geography", count: "1,100+" },
  { icon: LeafIcon, name: "Agric Science", slug: "agric", count: "1,050+" },
  { icon: BookHeartIcon, name: "CRK / IRK", slug: "crk", count: "1,400+" },
  { icon: ScrollIcon, name: "History", slug: null, count: "900+" },
];

export const curatedTestimonials = [
  {
    quote:
      "The timed quiz mode is no joke. 50 questions, 60 minutes — exactly like the real thing. I stopped panicking in the exam hall.",
    name: "Tobiloba A.",
    role: "Lagos · WAEC 2026",
    badge: "Student",
  },
  {
    quote:
      "What got me was the AI explanations after every question. Not just the answer: it breaks down WHY. That changed how I study.",
    name: "Roqeeb",
    role: "JAMB 2026",
    badge: "Student",
  },
  {
    quote:
      "I recommended ExamBuddie to my daughter two months before her WAEC. No app to install, works right inside Telegram. She practised every night.",
    name: "Mrs. Adeyemi",
    role: "Parent · Lagos",
    badge: "Parent",
  },
  {
    quote:
      "I tell all my SS3 students to use ExamBuddie. The instant explanations after each question do the work I don't have time to do for 40 students at once.",
    name: "Mr. Michael",
    role: "SS3 Chemistry Teacher · Ibadan",
    badge: "Teacher",
  },
  {
    quote:
      "My friend sent me the Telegram link. I thought it was a joke. Three months later I'm on a 45-day streak.",
    name: "Halima B.",
    role: "Kano · JAMB 2026",
    badge: "Student",
  },
  {
    quote:
      "It helped me practise questions from any subject and the solution explanations are very clear. Upgraded to Premium after my first week.",
    name: "Ayoola Farhan",
    role: "WAEC 2026",
    badge: "Student",
  },
];

export const comparisonRows = [
  { feature: "41,000+ WAEC, JAMB & NECO past questions", eb: "Yes", booklets: "Partial", apps: "Partial" },
  { feature: "Step-by-step AI explanations on every question", eb: "Instant", booklets: "Key only", apps: "Rarely" },
  { feature: "Auto-detects & drills weak topics", eb: "Yes", booklets: "No", apps: "No" },
  { feature: "Timed 60-minute CBT mock exams", eb: "Yes", booklets: "No", apps: "Yes" },
  { feature: "Multiplayer Challenge Rooms with friends", eb: "Yes", booklets: "No", apps: "No" },
  { feature: "Zero download — runs inside Telegram", eb: "Yes", booklets: "Physical", apps: "Heavy APK" },
  { feature: "5-day free Premium trial, no card needed", eb: "Yes", booklets: "No", apps: "Ads / Locked" },
];
