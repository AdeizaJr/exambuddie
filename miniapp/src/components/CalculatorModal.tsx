import { useState } from 'react';
import { haptic } from '../telegram';

type Op = '+' | '-' | '*' | '/' | null;

function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return 'Error';
  if (Math.abs(n) >= 1e12 || (Math.abs(n) > 0 && Math.abs(n) < 1e-7)) {
    return n.toExponential(6).replace(/\.?0+e/, 'e');
  }
  const rounded = Math.round(n * 1e10) / 1e10;
  return String(rounded).slice(0, 14);
}

function compute(a: number, b: number, op: Op): number {
  switch (op) {
    case '+': return a + b;
    case '-': return a - b;
    case '*': return a * b;
    case '/': return b === 0 ? NaN : a / b;
    default: return b;
  }
}

const OP_SYMBOL: Record<Exclude<Op, null>, string> = {
  '+': '+',
  '-': '−',
  '*': '×',
  '/': '÷',
};

interface Props {
  open: boolean;
  onClose: () => void;
}

export default function CalculatorModal({ open, onClose }: Props) {
  const [display, setDisplay] = useState('0');
  const [stored, setStored] = useState<number | null>(null);
  const [op, setOp] = useState<Op>(null);
  const [fresh, setFresh] = useState(true);

  if (!open) return null;

  function pressDigit(d: string) {
    haptic('light');
    if (display === 'Error' || fresh) {
      setDisplay(d === '.' ? '0.' : d);
      setFresh(false);
      return;
    }
    if (d === '.' && display.includes('.')) return;
    if (display.length >= 14) return;
    setDisplay(display === '0' && d !== '.' ? d : display + d);
  }

  function pressOp(nextOp: Exclude<Op, null>) {
    haptic('selection');
    const current = parseFloat(display);
    if (!Number.isFinite(current)) {
      clear();
      return;
    }
    if (stored !== null && op && !fresh) {
      const res = compute(stored, current, op);
      const formatted = formatNumber(res);
      setDisplay(formatted);
      setStored(formatted === 'Error' ? null : res);
    } else {
      setStored(current);
    }
    setOp(nextOp);
    setFresh(true);
  }

  function pressEquals() {
    haptic('medium');
    if (stored === null || !op) return;
    const current = parseFloat(display);
    if (!Number.isFinite(current)) {
      clear();
      return;
    }
    const res = compute(stored, current, op);
    setDisplay(formatNumber(res));
    setStored(null);
    setOp(null);
    setFresh(true);
  }

  function clear() {
    haptic('light');
    setDisplay('0');
    setStored(null);
    setOp(null);
    setFresh(true);
  }

  function backspace() {
    haptic('light');
    if (fresh || display === 'Error') {
      setDisplay('0');
      setFresh(true);
      return;
    }
    const next = display.slice(0, -1);
    setDisplay(!next || next === '-' ? '0' : next);
  }

  function toggleSign() {
    haptic('light');
    const current = parseFloat(display);
    if (!Number.isFinite(current) || current === 0) return;
    setDisplay(formatNumber(-current));
  }

  function pressPercent() {
    haptic('light');
    const current = parseFloat(display);
    if (!Number.isFinite(current)) return;
    const val = stored !== null && (op === '+' || op === '-') ? (stored * current) / 100 : current / 100;
    setDisplay(formatNumber(val));
    setFresh(true);
  }

  function pressSqrt() {
    haptic('light');
    const current = parseFloat(display);
    if (!Number.isFinite(current) || current < 0) {
      setDisplay('Error');
      setStored(null);
      setOp(null);
      setFresh(true);
      return;
    }
    setDisplay(formatNumber(Math.sqrt(current)));
    setFresh(true);
  }

  const exprHint = stored !== null && op ? `${formatNumber(stored)} ${OP_SYMBOL[op]}` : '';

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center bg-black/45 p-3"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="JAMB CBT Calculator"
    >
      <div
        className="w-full max-w-xs rounded-2xl p-4 shadow-2xl"
        style={{ background: 'var(--tg-bg)', border: '1px solid rgba(0,0,0,0.1)' }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between mb-3">
          <span className="text-xs font-bold uppercase tracking-wider text-[var(--tg-hint)]">
            🧮 JAMB Basic Calculator
          </span>
          <button
            onClick={onClose}
            aria-label="Close calculator"
            className="w-7 h-7 rounded-full bg-gray-100 text-gray-600 text-sm font-bold flex items-center justify-center"
          >
            ✕
          </button>
        </div>

        {/* Display */}
        <div className="rounded-xl bg-slate-900 text-white px-4 py-3 mb-3 text-right">
          <p className="text-xs text-slate-400 h-4 truncate">{exprHint}</p>
          <p className="text-2xl font-mono font-bold tracking-tight truncate">{display}</p>
        </div>

        {/* Keys */}
        <div className="grid grid-cols-4 gap-2">
          <CalcKey label="C" variant="muted" onClick={clear} />
          <CalcKey label="⌫" variant="muted" onClick={backspace} />
          <CalcKey label="√" variant="muted" onClick={pressSqrt} />
          <CalcKey label="÷" variant={op === '/' ? 'activeOp' : 'op'} onClick={() => pressOp('/')} />

          <CalcKey label="7" onClick={() => pressDigit('7')} />
          <CalcKey label="8" onClick={() => pressDigit('8')} />
          <CalcKey label="9" onClick={() => pressDigit('9')} />
          <CalcKey label="×" variant={op === '*' ? 'activeOp' : 'op'} onClick={() => pressOp('*')} />

          <CalcKey label="4" onClick={() => pressDigit('4')} />
          <CalcKey label="5" onClick={() => pressDigit('5')} />
          <CalcKey label="6" onClick={() => pressDigit('6')} />
          <CalcKey label="−" variant={op === '-' ? 'activeOp' : 'op'} onClick={() => pressOp('-')} />

          <CalcKey label="1" onClick={() => pressDigit('1')} />
          <CalcKey label="2" onClick={() => pressDigit('2')} />
          <CalcKey label="3" onClick={() => pressDigit('3')} />
          <CalcKey label="+" variant={op === '+' ? 'activeOp' : 'op'} onClick={() => pressOp('+')} />

          <CalcKey label="±" variant="muted" onClick={toggleSign} />
          <CalcKey label="0" onClick={() => pressDigit('0')} />
          <CalcKey label="." onClick={() => pressDigit('.')} />
          <CalcKey label="=" variant="eq" onClick={pressEquals} />

          <button
            onClick={pressPercent}
            className="col-span-4 py-2 rounded-xl text-xs font-semibold bg-gray-100 text-gray-700"
          >
            % Percent
          </button>
        </div>
      </div>
    </div>
  );
}

function CalcKey({
  label,
  variant = 'num',
  onClick,
}: {
  label: string;
  variant?: 'num' | 'muted' | 'op' | 'activeOp' | 'eq';
  onClick: () => void;
}) {
  const styles: Record<typeof variant, string> = {
    num: 'bg-gray-100 text-gray-900 hover:bg-gray-200',
    muted: 'bg-slate-200 text-slate-700',
    op: 'bg-blue-100 text-blue-700',
    activeOp: 'bg-blue-600 text-white',
    eq: 'bg-emerald-600 text-white',
  };
  return (
    <button
      type="button"
      onClick={onClick}
      className={`h-11 rounded-xl font-bold text-base flex items-center justify-center transition-colors ${styles[variant]}`}
    >
      {label}
    </button>
  );
}
