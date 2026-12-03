import { memo } from 'react';
import { haptic } from '../telegram';

const SUBJECT_LABELS: Record<string, string> = {
  english: 'English Language',
  math: 'Mathematics',
  biology: 'Biology',
  chemistry: 'Chemistry',
  physics: 'Physics',
  economics: 'Economics',
  government: 'Government',
  literature: 'Literature in English',
  geography: 'Geography',
  accounts: 'Accounts',
  crk: 'CRK',
  commerce: 'Commerce',
  agric: 'Agricultural Science',
  irk: 'IRK',
  computer: 'Computer Studies',
  history: 'History',
  'further-math': 'Further Maths',
  'civic-education': 'Civic Education',
  yoruba: 'Yoruba',
  marketing: 'Marketing',
  'data-processing': 'Data Processing',
  hausa: 'Hausa',
  'home-economics': 'Home Economics',
  catering: 'Catering Craft',
  pe: 'Physical Education',
  'animal-husbandry': 'Animal Husbandry',
  igbo: 'Igbo',
  french: 'French',
  'office-practice': 'Office Practice',
  insurance: 'Insurance',
  'fine-arts': 'Fine Arts',
  music: 'Music',
  arabic: 'Arabic',
  'book-keeping': 'Book Keeping',
};

const SUBJECT_ICONS: Record<string, string> = {
  english: '📝', math: '🔢', biology: '🧬', chemistry: '⚗️',
  physics: '⚡', economics: '📊', government: '🏛️', literature: '📚',
  geography: '🌍', accounts: '💰', crk: '✝️', commerce: '🏪',
  agric: '🌾', irk: '☪️', computer: '💻', history: '📜',
  'further-math': '📐', 'civic-education': '🗳️', yoruba: '🗣️', marketing: '📈',
  'data-processing': '🖥️', hausa: '🗣️', 'home-economics': '🏠', catering: '🍳',
  pe: '⚽', 'animal-husbandry': '🐄', igbo: '🗣️', french: '🇫🇷',
  'office-practice': '📋', insurance: '🛡️', 'fine-arts': '🎨', music: '🎵',
  arabic: '🕌', 'book-keeping': '📒',
};

interface Props {
  subjects: string[];
  onSelect: (subject: string) => void;
}

function SubjectPicker({ subjects, onSelect }: Props) {
  return (
    <div className="grid grid-cols-2 gap-3">
      {subjects.map(s => (
        <button
          key={s}
          onClick={() => { haptic('light'); onSelect(s); }}
          className="flex flex-col items-center gap-2 p-4 rounded-2xl border border-gray-200 bg-white/60 active:bg-gray-100 transition-colors text-sm font-medium text-[var(--tg-text)]"
        >
          <span className="text-3xl">{SUBJECT_ICONS[s] || '📚'}</span>
          <span className="text-center leading-tight">{SUBJECT_LABELS[s] || s}</span>
        </button>
      ))}
    </div>
  );
}

export default memo(SubjectPicker);
export { SUBJECT_LABELS, SUBJECT_ICONS };
