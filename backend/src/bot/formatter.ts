// src/bot/formatter.ts — All message templates
import { Question, User } from '../types';
import { getPricing } from '../services/pricing';
import { TRIAL_LABEL } from '../services/trial';

const RANKS = [
  { tier: 'Rookie',    level: 'I',   min: 0    },
  { tier: 'Rookie',    level: 'II',  min: 50   },
  { tier: 'Rookie',    level: 'III', min: 120  },
  { tier: 'Rookie',    level: 'IV',  min: 200  },
  { tier: 'Rookie',    level: 'V',   min: 300  },
  { tier: 'Hustler',   level: 'I',   min: 420  },
  { tier: 'Hustler',   level: 'II',  min: 560  },
  { tier: 'Hustler',   level: 'III', min: 720  },
  { tier: 'Hustler',   level: 'IV',  min: 900  },
  { tier: 'Hustler',   level: 'V',   min: 1100 },
  { tier: 'Grinder',   level: 'I',   min: 1320 },
  { tier: 'Grinder',   level: 'II',  min: 1560 },
  { tier: 'Grinder',   level: 'III', min: 1820 },
  { tier: 'Grinder',   level: 'IV',  min: 2100 },
  { tier: 'Grinder',   level: 'V',   min: 2400 },
  { tier: 'Sharp Guy', level: 'I',   min: 2720 },
  { tier: 'Sharp Guy', level: 'II',  min: 3060 },
  { tier: 'Sharp Guy', level: 'III', min: 3420 },
  { tier: 'Sharp Guy', level: 'IV',  min: 3800 },
  { tier: 'Sharp Guy', level: 'V',   min: 4200 },
  { tier: 'Odogwu',    level: 'I',   min: 4620 },
  { tier: 'Odogwu',    level: 'II',  min: 5060 },
  { tier: 'Odogwu',    level: 'III', min: 5520 },
  { tier: 'Odogwu',    level: 'IV',  min: 6000 },
  { tier: 'Odogwu',    level: 'V',   min: 6500 },
  { tier: 'Legend',    level: 'I',   min: 7020 },
  { tier: 'Legend',    level: 'II',  min: 7560 },
  { tier: 'Legend',    level: 'III', min: 8120 },
  { tier: 'Legend',    level: 'IV',  min: 8700 },
  { tier: 'Legend',    level: 'V',   min: 9300 },
];

export function getRank(totalAnswered: number): { tier: string; level: string; label: string; next: number | null } {
  let current = RANKS[0];
  for (const r of RANKS) {
    if (totalAnswered >= r.min) current = r;
    else break;
  }
  const idx = RANKS.indexOf(current);
  const next = RANKS[idx + 1] ?? null;
  return {
    tier: current.tier,
    level: current.level,
    label: `${current.tier} ${current.level}`,
    next: next ? next.min : null,
  };
}

// Nigeria is UTC+1 (WAT)
export function timeGreeting(): string {
  const hour = new Date(Date.now() + 60 * 60 * 1000).getUTCHours();
  if (hour >= 5 && hour < 12)  return 'Good morning';
  if (hour >= 12 && hour < 17) return 'Good afternoon';
  if (hour >= 17 && hour < 21) return 'Good evening';
  return 'Hey, night owl 🦉';
}


const UNICODE_FRACS: Record<string, string> = {
  '1/2': '½',
  '1/3': '⅓', '2/3': '⅔',
  '1/4': '¼', '3/4': '¾',
  '1/5': '⅕', '2/5': '⅖', '3/5': '⅗', '4/5': '⅘',
  '1/6': '⅙', '5/6': '⅚',
  '1/8': '⅛', '3/8': '⅜', '5/8': '⅝', '7/8': '⅞',
};

const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const SUB = '₀₁₂₃₄₅₆₇₈₉';

// For single-digit fractions not in UNICODE_FRACS (e.g. 3/2, 4/3), build ³⁄₂ style
function toFracGlyph(n: string, d: string): string | null {
  if (!/^\d$/.test(n) || !/^\d$/.test(d)) return null;
  return `${SUP[parseInt(n)]}⁄${SUB[parseInt(d)]}`;
}

// Wrap in parens only if the string is multi-token (has space, binary +, or mid-string -)
function fracWrap(s: string): string {
  const needsParens = /\s/.test(s) || /[+]/.test(s) || /(?<!^)-/.test(s);
  return needsParens ? `(${s})` : s;
}

// Denominator needs parens when it's more than one number or one letter — otherwise
// \frac{5}{6x} flattens to "5/6x", which the numeric-fraction rule below then turns into
// "⅚x" (reads as (5/6)·x, not 5/(6x)) and silently changes the maths.
function fracDen(d: string): string {
  const wrapped = fracWrap(d);
  if (wrapped !== d) return wrapped;
  return /^\d+$/.test(d) || /^[a-zA-Z]$/.test(d) ? d : `(${d})`;
}

// Convert LaTeX math notation to readable plain text for Telegram.
function convertLatex(text: string, subject?: string): string {
  const chemLike = subject === 'chemistry' || subject === 'biology';
  let out = text
    // normalize U+2212 (proper Unicode minus, common in AI-generated math text) to ASCII
    // hyphen FIRST — every sign check below (frac exponents, bare "^-3", unit exponents,
    // SUP_MAP) only recognizes ASCII "-", so "^{−\frac{1}{3}}" fell through all of them
    // untouched instead of becoming a negative fractional exponent.
    .replace(/−/g, '-')
    // fractional exponents FIRST — must run before \frac so ^{-\frac{1}{3}} → ^(-1/3)
    .replace(/\^\{(-?)\\?frac\{([^{}]+)\}\{([^{}]+)\}\}/g, (_, sign, n, d) => `^(${sign}${n.trim()}/${d.trim()})`)
    // frac(n)(d) — scraping artifact using parentheses instead of braces
    .replace(/\\?frac\(([^)]+)\)\(([^)]+)\)/g, (_, num, den) => {
      const n = num.trim(); const d = den.trim();
      const unicode = UNICODE_FRACS[`${n}/${d}`] ?? toFracGlyph(n, d);
      if (unicode) return unicode;
      return `${fracWrap(n)}/${fracDen(d)}`;
    })
    // general fraction with Unicode shorthand for common ones (with or without backslash)
    .replace(/\\?frac\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g, (_, num, den) => {
      const n = num.trim(); const d = den.trim();
      const unicode = UNICODE_FRACS[`${n}/${d}`] ?? toFracGlyph(n, d);
      if (unicode) return unicode;
      return `${fracWrap(n)}/${fracDen(d)}`;
    })
    // sqrt — single token: √5, multi-term: √(x + 1)
    .replace(/\\sqrt\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g, (_, inner) =>
      /^[0-9a-zA-Z]+$/.test(inner.trim()) ? `√${inner.trim()}` : `√(${inner.trim()})`
    )
    .replace(/\\sqrt\b/g, '√')
    // degree: ^{\circ} or \circ or \degree or 60o or (90)o pattern
    .replace(/\^\{\\circ\}/g, '°').replace(/\\circ/g, '°').replace(/\\degree/g, '°')
    .replace(/([0-9]+)o\b/g, '$1°')
    .replace(/\)o(?=\s|=|,|\.|$)/g, ')°')
    // scraping artifact: positive exponent fused "1.45x1023" / "8.0 x 106"
    // Require decimal coefficient to avoid false positives ("10 x 1024" = computer storage bytes)
    .replace(/(\d+\.\d+)\s*[x×]\s*10(?!\^)\s*(\d{1,3})(?=[^0-9]|$)/g, (_, c, e) => `${c} × 10^{${e}}`)
    // scraping artifact: negative exponent "8.8 x 10-1" / "1.95 × 10-2"
    .replace(/(\d+(?:\.\d+)?)\s*[x×]\s*10-(\d{1,3})(?=[^0-9]|$)/g, (_, c, e) => `${c} × 10^{-${e}}`)
    // scraping artifact: unit negative exponents "NC-1" → "NC⁻¹", "Nm-2" → "Nm⁻²"
    .replace(/\b([A-Z]{1,2}[a-z]{0,2})-(\d{1,2})\b/g, (_, u, e) => `${u}${toSup(`-${e}`)}`)
    // negative fractional exponent, braced or parenthesized ("^{-1/3}" / "^(-1/3)" — the
    // \frac-with-sign rule above emits the paren shape): match the existing bare
    // "y^1/3 → y¹⁄₃" convention below — numerator superscript, denominator SUBSCRIPT —
    // instead of falling through to the generic brace/paren rule, which would superscript
    // the denominator too and leave a full-height "/" sitting among tiny digits (Telegram
    // has no <sup>/<sub> tags, so this subscript-denominator pairing is the closest
    // Unicode gets to a matching size). Must run before the generic brace/paren rules.
    .replace(/\^\{(-?)(\d+)\/(\d+)\}/g, (_, sign, n, d) => `${sign ? '⁻' : ''}${toSup(n)}⁄${toSub(d)}`)
    .replace(/\^\((-?)(\d+)\/(\d+)\)/g, (_, sign, n, d) => `${sign ? '⁻' : ''}${toSup(n)}⁄${toSub(d)}`)
    // superscripts
    .replace(/\^\{([^}]+)\}/g, (_, e) => toSup(e))
    // parenthesized exponents: 2^(2 + n/3) → 2⁽² ⁺ ⁿ/³⁾
    .replace(/\^\(([^)]+)\)/g, (_, e) => toSup(`(${e})`))
    // negative/decimal unbraced exponents: y^-3 → y⁻³, x^-0.5 → x⁻⁰·⁵
    .replace(/\^(-\d+(?:\.\d+)?)/g, (_, e) => toSup(e))
    // bare charge superscripts: e^- → e⁻, e^+ → e⁺ (must run after digit patterns)
    .replace(/\^\-(?!\d)/g, '⁻').replace(/\^\+(?!\d)/g, '⁺')
    // fractional exponent WITH base (actual power): y^1/3 → y¹⁄₃
    .replace(/(?<=[a-zA-Z0-9])\^(\d+)\/(\d+)/g, (_, n, d) => `${toSup(n)}⁄${toSub(d)}`)
    // fraction coefficient with ^ prefix, NO base (scraper artifact): ^2/5x → ⅖x, ^3/4 → ¾
    .replace(/(?<![a-zA-Z0-9])\^(\d+)\/(\d+)/g, (_, n, d) => UNICODE_FRACS[`${n}/${d}`] ?? `${n}/${d}`)
    .replace(/\^(\w+)/g, (_, e) => toSup(e))
    // trig squared: sin2θ → sin²θ, cos2x → cos²x (digit is the power; allow letters after)
    .replace(/\b(sin|cos|tan|sec|csc|cot)([2-9])(?![0-9])/g, (_, fn, d) => fn + toSup(d))
    // log base: log2 → log₂, log10 → log₁₀
    .replace(/\blog([0-9]+)(?![0-9])/g, (_, d) => 'log' + toSub(d));

  if (chemLike) {
    out = out
      // chemistry two-letter elements: Na2 → Na₂, SO4 → SO₄ (two-letter symbols are unambiguous)
      .replace(/\b([A-Z][a-z])([0-9]+)/g, (_, sym, n) => sym + toSub(n))
      // chemistry: single-letter element before another element in formula: H in H2O, C in CH4.
      // (?<![a-zA-Z]) not \b: a leading coefficient with no space ("2H2O") is a digit-letter
      // transition with no \b, same gap fixed on the standalone-diatomic rule below.
      .replace(/(?<![a-zA-Z])([HCNOFPSBI])([0-9]+)(?=[A-Z])/g, (_, sym, n) => sym + toSub(n))
      // chemistry: element digit at end of formula, preceded by another element: O in CO2
      .replace(/(?<=[A-Za-z])([HCNOFPSBI])([0-9]+)(?![a-zA-Z])/g, (_, sym, n) => sym + toSub(n))
      // chemistry standalone diatomic/molecules: O2 → O₂, N2 → N₂ (also covers biology's F1/F2
      // filial-generation notation, since F ∈ this element set). A coefficient sits directly
      // against the formula with no space ("2H2 + O2 → 2H2O") — digit-then-letter has no \b,
      // so this used to fall through to the physics superscript rule below and render H2 as
      // H² instead of H₂. (?<![a-zA-Z]) allows a leading digit through, same permissive style
      // already used by the algebra/physics rules just below this one.
      // Gated to chemistry/biology only — elsewhere "N" is almost always Naira ("N800"),
      // and this rule doesn't know the difference between Nitrogen and currency. Even within
      // chemistry, a Naira mention can share a question with real formulas ("cost is N20.00");
      // no chemical formula ever has a decimal subscript ("N2.5"), so a digit run immediately
      // followed by ".digit" is a safe currency signal to exclude.
      .replace(/(?<![a-zA-Z])([HCNOFPSBI])([0-9]+)(?![a-zA-Z0-9]|\.\d)/g, (_, sym, n) => sym + toSub(n));
  }

  return out
    // algebra bare power: 4x2 → 4x², x2 → x² (not preceded by letter, not followed by alphanum)
    .replace(/(?<![a-zA-Z])([a-z])([2-9])(?![a-zA-Z0-9])/g, (_, l, d) => l + toSup(d))
    // physics/math uppercase variables: D2 R → D² R (D not in chemistry list; D2K stays — letter follows).
    // N excluded — in this corpus "N" immediately followed by digits is essentially always a
    // Naira amount ("N5,000"), never a bare algebra variable, so it collided with currency.
    .replace(/(?<![a-zA-Z])([A-MO-Z])([2-9])(?![a-zA-Z0-9])/g, (_, l, d) => l + toSup(d))
    // chemistry state symbols: Zn_(s) → Zn(s), H2O_(l) → H₂O(l)
    .replace(/_\(([slgaq]+)\)/gi, '($1)')
    // subscripts
    // A state symbol riding inside the braces stays full size and loses the underscore:
    // H_2O_{(g)} → H₂O(g), CuSO_{4(aq)} → CuSO₄(aq) (not "(ₐq)" / a stray "_(g)").
    .replace(/_\{([^}]+)\}/g, (_, e: string) => {
      const state = e.match(/\((?:s|l|g|aq)\)$/i)?.[0] ?? '';
      const body = e.slice(0, e.length - state.length);
      return (body ? toSub(body) : '') + state;
    })
    // fill-in-the-blank runs of underscores ("not_________hot") aren't LaTeX subscript
    // notation — require a single underscore, not part of a longer underscore run, so
    // the word right after a blank line doesn't get partially converted to subscript glyphs.
    // Only genuine math subscripts get glyphs. Unicode has subscript forms for just a handful
    // of letters (a e i o u n x), so blindly converting whatever follows an underscore turned
    // snake_case identifiers and transliterated words into half-converted garbage
    // ("my_variable" → "myvₐrᵢₐblₑ", "an_Nawawi" → "anNₐwₐwᵢ") and ate the underscore.
    //  - leading digits always subscript, the rest is left alone: H_2O → H₂O, m_1g → m₁g
    //  - a single letter subscripts if a glyph exists: x_n → xₙ, log_a → logₐ, C_nH → CₙH
    //  - a multi-letter subscript needs a single-letter base and a glyph for every letter;
    //    anything else (identifiers, _italic_ markers, V_faster) is kept exactly as written
    .replace(/(?<![_\\])_(?!_)([A-Za-z0-9]+)(?!_)/g, (m, e: string, offset: number, src: string) => {
      const digits = e.match(/^\d+/)?.[0];
      if (digits) return toSub(digits).replace(/^_/, '') + e.slice(digits.length);
      if (e.length === 1) return toSub(e);
      // general-formula index running straight into the next element: C_nH_{2n+2} → CₙH₂ₙ₊₂
      if (/^[a-z][A-Z]/.test(e) && SUB_MAP[e[0]]) return SUB_MAP[e[0]] + e.slice(1);
      const base = src.slice(0, offset).match(/[A-Za-z]+$/)?.[0] ?? '';
      if (base.length !== 1 || ![...e].every(c => SUB_MAP[c])) return m;
      return toSub(e);
    })
    // operators
    .replace(/\\times/g, '×').replace(/\\div/g, '÷')
    .replace(/\\pm/g, '±').replace(/\\mp/g, '∓')
    .replace(/\\geq/g, '≥').replace(/\\leq/g, '≤')
    .replace(/\\neq/g, '≠').replace(/\\approx/g, '≈')
    .replace(/\\equiv/g, '≡').replace(/\\propto/g, '∝')
    .replace(/\\infty/g, '∞')
    .replace(/\\therefore/g, '∴').replace(/\\because/g, '∵')
    .replace(/\\cdot/g, '·').replace(/\\ldots/g, '…').replace(/\\dots/g, '…')
    // arrows
    .replace(/\\Rightarrow/g, '⇒').replace(/\\Leftarrow/g, '⇐')
    .replace(/\\rightarrow/g, '→').replace(/\\leftarrow/g, '←')
    .replace(/\\leftrightarrow/g, '↔').replace(/\\to/g, '→')
    // implication — without this, \implies is silently stripped by the generic
    // command-stripper below, merging two separate derivation steps into one run-on line.
    // Leading newline (not just inline arrow) so the result starts its own step — otherwise
    // the equation-chain splitter further down sees one long "a = b ⇒ c = d" line and slices
    // it at the wrong "=", breaking "⇒ c" away from "= d".
    .replace(/\s*\\implies\s*/g, '\n⇒ ').replace(/\s*\\iff\s*/g, '\n⇔ ')
    // geometry
    .replace(/\\angle/g, '∠').replace(/\\parallel/g, '∥').replace(/\\perp/g, '⊥')
    .replace(/\\triangle/g, '△').replace(/\\sim/g, '∼').replace(/\\cong/g, '≅')
    // calculus / advanced
    .replace(/\\sum/g, 'Σ').replace(/\\prod/g, 'Π')
    .replace(/\\int/g, '∫').replace(/\\partial/g, '∂').replace(/\\nabla/g, '∇')
    // sets
    .replace(/\\in\b/g, '∈').replace(/\\notin/g, '∉')
    .replace(/\\subset/g, '⊂').replace(/\\supset/g, '⊃')
    .replace(/\\cup/g, '∪').replace(/\\cap/g, '∩').replace(/\\emptyset/g, '∅')
    // Greek lowercase
    .replace(/\\alpha/g, 'α').replace(/\\beta/g, 'β').replace(/\\gamma/g, 'γ')
    .replace(/\\delta/g, 'δ').replace(/\\epsilon/g, 'ε').replace(/\\varepsilon/g, 'ε')
    .replace(/\\zeta/g, 'ζ').replace(/\\eta/g, 'η').replace(/\\theta/g, 'θ')
    .replace(/\\iota/g, 'ι').replace(/\\kappa/g, 'κ').replace(/\\lambda/g, 'λ')
    .replace(/\\mu/g, 'μ').replace(/\\nu/g, 'ν').replace(/\\xi/g, 'ξ')
    .replace(/\\pi/g, 'π').replace(/\\rho/g, 'ρ').replace(/\\sigma/g, 'σ')
    .replace(/\\tau/g, 'τ').replace(/\\upsilon/g, 'υ')
    .replace(/\\varphi/g, 'φ').replace(/\\phi/g, 'φ')
    .replace(/\\chi/g, 'χ').replace(/\\psi/g, 'ψ').replace(/\\omega/g, 'ω')
    // Greek uppercase
    .replace(/\\Gamma/g, 'Γ').replace(/\\Delta/g, 'Δ').replace(/\\Theta/g, 'Θ')
    .replace(/\\Lambda/g, 'Λ').replace(/\\Xi/g, 'Ξ').replace(/\\Pi/g, 'Π')
    .replace(/\\Sigma/g, 'Σ').replace(/\\Phi/g, 'Φ').replace(/\\Psi/g, 'Ψ')
    .replace(/\\Omega/g, 'Ω')
    // trig / log
    .replace(/\\arcsin/g, 'arcsin').replace(/\\arccos/g, 'arccos').replace(/\\arctan/g, 'arctan')
    .replace(/\\cot/g, 'cot').replace(/\\sec/g, 'sec').replace(/\\csc/g, 'csc')
    .replace(/\\log/g, 'log').replace(/\\ln/g, 'ln').replace(/\\lim/g, 'lim')
    .replace(/\\sin/g, 'sin').replace(/\\cos/g, 'cos').replace(/\\tan/g, 'tan')
    // arrays/tables
    .replace(/\\begin\{array\}[\s\S]*?\\end\{array\}/g, (m) =>
      m.replace(/\\begin\{array\}\{[^}]*\}|\\end\{array\}|\\hline|\\multicolumn\{[^}]+\}\{[^}]+\}/g, '')
       .replace(/&/g, ' | ')
       .replace(/\\\\/g, '\n')
    )
    // vectors/matrices/determinants: \begin{pmatrix}...\end{pmatrix} (also v/b variants) had no
    // handling at all — fell through to the generic backslash-command stripper below, which
    // treats "begin"/"end" as commands and "pmatrix" as their brace content, leaving the raw
    // word "pmatrix" sitting in the message twice with a literal "\\" row separator between
    // rows. pmatrix/bmatrix render with round/square brackets; vmatrix (determinant) with bars.
    // A row with no "&" is a column vector, shown as "(a, b)"; multi-column rows join with "; ".
    .replace(/\\begin\s*\{(p|v|b)matrix\}([\s\S]*?)\\end\s*\{\1matrix\}/g, (_m, kind, content) => {
      const [open, close] = kind === 'v' ? ['|', '|'] : kind === 'b' ? ['[', ']'] : ['(', ')'];
      const rawRows = content.split('\\\\').map((r: string) => r.trim()).filter(Boolean);
      const isColumnVector = rawRows.every((r: string) => !r.includes('&'));
      const rows = rawRows.map((row: string) => row.split('&').map((cell: string) => cell.trim()).filter(Boolean).join(' '));
      return `${open}${rows.join(isColumnVector ? ', ' : '; ')}${close}`;
    })
    // strip remaining LaTeX delimiters
    // Only strip "$" when it is acting as a math delimiter: "$$", or a "$...$" pair hugging
    // something that actually looks like math. A lone "$" is real content (currency "$20
    // million", a spreadsheet reference "$G$5", an invalid identifier "my_variable$") and
    // stripping it changed the meaning of the question.
    .replace(/\$\$/g, '')
    .replace(/(?<![A-Za-z0-9$])\$(?=\S)([^$\n]*?[\\^_{}=/⁄][^$\n]*?)(?<=\S)\$(?![A-Za-z0-9$])/g, '$1')
    .replace(/\\\(|\\\)/g, '').replace(/\\\[|\\\]/g, '')
    // state symbol written with the underscore inside the brackets: PCl_5(_g) → PCl₅(g)
    .replace(/\(_(s|l|g|aq)\)/gi, '($1)').replace(/_\((s|l|g|aq)\)/gi, '($1)')
    // strip remaining backslash commands (unwrap content from braces)
    .replace(/\\[a-zA-Z]+\{([^}]*)\}/g, '$1')
    .replace(/\\[a-zA-Z]+/g, '')
    // space between digit and fraction glyph: 1⅞ → 1 ⅞
    .replace(/(\d)([½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])/g, '$1 $2')
    // numeric fractions: denominator is digits-only so trailing vars aren't consumed (2/5x → ⅖x not ⅖ₓ)
    .replace(/(?<![a-zA-Z0-9\/:.])([a-zA-Z0-9]+)\/(\d+)(?![\/:])/g, (_, n, d) => {
      const key = `${n}/${d}`;
      return UNICODE_FRACS[key] ?? `${n}⁄${d}`;
    })
    // single-letter algebraic fractions: m/n → m⁄n (single chars only — prevents sin/cos → s⁄c etc.)
    .replace(/(?<![a-zA-Z0-9\/:.])([a-zA-Z])\/([a-zA-Z])(?![a-zA-Z\/:])/g, '$1⁄$2')
    // fraction wrapped in parens by fracWrap() still leaves a bare ASCII "/" touching the
    // parens (e.g. "(-2m - 5)/4"). The rules above only re-glyph a "/" with an alphanumeric
    // right before it, so this one is missed and reaches Telegram as literal "/4" — which
    // Telegram auto-links as a bot command (renders as a blue tappable "4"). Swap it for the
    // Unicode fraction slash, which looks the same but isn't a command trigger.
    .replace(/\)\/(?=\d)/g, ')⁄')
    .replace(/(?<=\d)\/\(/g, '⁄(')
    .replace(/ {2,}/g, ' ')
    .trim();
}

const SUP_MAP: Record<string, string> = {
  '0':'⁰','1':'¹','2':'²','3':'³','4':'⁴','5':'⁵','6':'⁶','7':'⁷','8':'⁸','9':'⁹',
  '+':'⁺','-':'⁻','=':'⁼','(':'⁽',')':'⁾','/':'⁄',
  'a':'ᵃ','b':'ᵇ','c':'ᶜ','d':'ᵈ','e':'ᵉ','f':'ᶠ','g':'ᵍ','h':'ʰ','i':'ⁱ','j':'ʲ',
  'k':'ᵏ','l':'ˡ','m':'ᵐ','n':'ⁿ','o':'ᵒ','p':'ᵖ','r':'ʳ','s':'ˢ','t':'ᵗ','u':'ᵘ',
  'v':'ᵛ','w':'ʷ','x':'ˣ','y':'ʸ','z':'ᶻ',
};
const SUB_MAP: Record<string, string> = {
  '0':'₀','1':'₁','2':'₂','3':'₃','4':'₄','5':'₅','6':'₆','7':'₇','8':'₈','9':'₉',
  'a':'ₐ','e':'ₑ','i':'ᵢ','o':'ₒ','u':'ᵤ','n':'ₙ','x':'ₓ',
};
function toSup(s: string): string {
  const mapped = [...s].map(c => SUP_MAP[c] || c).join('');
  return mapped === s ? `^${s}` : mapped;
}
function toSub(s: string): string {
  const mapped = [...s].map(c => SUB_MAP[c] || c).join('');
  return mapped === s ? `_${s}` : mapped;
}

// Plain HTML-escape for dynamic strings that must NOT go through convertLatex/markup
// (names, topic labels) — without this, a first name or topic containing "<", ">", or a
// bare "&" (e.g. "Lexis & Structure", "Acids, Bases & Salts") breaks Telegram's strict
// HTML parser and the whole message fails to send.
export function escHtml(text: string | null | undefined): string {
  if (!text) return '';
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// HTML-escape dynamic DB content, render LaTeX math, and convert *word* markup to <u>word</u>.
function md(text: string | null | undefined, subject?: string): string {
  if (!text) return '';
  const mathConverted = convertLatex(text, subject);
  return mathConverted
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
    .replace(/\*([^*\n]+)\*/g, '<u>$1</u>')
    // _word_ → italic, for "word or phrase in italics" questions. Safe against fill-in-the-blank
    // underscore runs ("________") since those never contain a non-underscore char between two
    // underscores, so the [^_\n]+ requirement never matches inside a blank.
    // The markers must sit on the outside of the phrase, not inside a word, so two snake_case
    // identifiers on one line ("my_variable and 1my_variable") don't italicize the gap.
    .replace(/(?<![\p{L}\p{N}_])_(?=\S)([^_\n]+)(?<=\S)_(?![\p{L}\p{N}_])/gu, '<i>$1</i>')
    // Wrap IP addresses in <code> so Telegram doesn't auto-link them
    .replace(/\b(\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?)\b/g, '<code>$1</code>');
}

export const SUBJECT_MAP: Record<string, string> = {
  english:          'English Language',
  math:             'Mathematics',
  biology:          'Biology',
  chemistry:        'Chemistry',
  physics:          'Physics',
  economics:        'Economics',
  government:       'Government',
  literature:       'Literature In English',
  geography:        'Geography',
  accounts:         'Accounts',
  crk:              'Christian Religious Knowledge',
  commerce:         'Commerce',
  agric:            'Agricultural Science',
  irk:              'Islamic Religious Knowledge',
  computer:         'Computer Studies',
  history:          'History',
  'further-math':   'Further Mathematics',
  'civic-education':'Civic Education',
  yoruba:           'Yoruba',
  marketing:        'Marketing',
  'data-processing':'Data Processing',
  hausa:            'Hausa',
  'home-economics': 'Home Economics',
  catering:         'Catering Craft Practice',
  pe:               'Physical Education',
  'animal-husbandry':'Animal Husbandry',
  igbo:             'Igbo',
  french:           'French',
  'office-practice':'Office Practice',
  insurance:        'Insurance',
  'fine-arts':      'Fine Arts',
  music:            'Music',
  arabic:           'Arabic',
  'book-keeping':   'Book Keeping',
};

export const SUBJECT_EMOJI: Record<string, string> = {
  english:          '📝',
  math:             '🔢',
  biology:          '🧬',
  chemistry:        '⚗️',
  physics:          '⚡',
  economics:        '📊',
  government:       '🏛️',
  literature:       '📚',
  geography:        '🌍',
  accounts:         '💰',
  crk:              '✝️',
  commerce:         '🏪',
  agric:            '🌾',
  irk:              '☪️',
  computer:         '💻',
  history:          '📜',
  'further-math':   '📐',
  'civic-education':'🗳️',
  yoruba:           '🗣️',
  marketing:        '📈',
  'data-processing':'🖥️',
  hausa:            '🗣️',
  'home-economics': '🏠',
  catering:         '🍳',
  pe:               '⚽',
  'animal-husbandry':'🐄',
  igbo:             '🗣️',
  french:           '🇫🇷',
  'office-practice':'📋',
  insurance:        '🛡️',
  'fine-arts':      '🎨',
  music:            '🎵',
  arabic:           '🕌',
  'book-keeping':   '📒',
};

export function consentPrompt(firstName: string, trialAvailable = true): string {
  const offer = trialAvailable
    ? `🎁 Your <b>${TRIAL_LABEL} of free Premium</b> is waiting: unlimited WAEC, JAMB &amp; NECO past questions, every answer explained.`
    : `Real WAEC, JAMB &amp; NECO past questions, every answer explained.`;
  return `🎓 <b>Welcome to ExamBuddie, ${escHtml(firstName)}!</b>

${offer}

One quick question first (<a href="https://exambuddie.app/terms">Terms</a> · <a href="https://exambuddie.app/privacy">Privacy</a>):

<b>How old are you?</b>`;
}

// Shown to users who onboarded before the age question existed
export function ageCheckPrompt(firstName: string): string {
  return `📋 <b>Quick update, ${escHtml(firstName)}</b>

We've updated our <a href="https://exambuddie.app/terms">Terms of Use</a> and <a href="https://exambuddie.app/privacy">Privacy Policy</a> to better protect students under 18.

<b>How old are you?</b>`;
}

export function consentKeyboard() {
  return {
    inline_keyboard: [
      [{ text: "✅ I'm 18 or older, I agree", callback_data: 'onboard:consent:adult' }],
      [{ text: "🧒 I'm under 18 (needs a parent's OK)", callback_data: 'onboard:consent:under18' }],
    ],
  };
}

export function guardianConsentPrompt(): string {
  return `👨‍👩‍👧 <b>Ask your parent or guardian</b>

Because you're under 18, Nigerian law (the Nigeria Data Protection Act) says a parent or guardian must agree before we store your quiz progress.

Please show them this message and our <a href="https://exambuddie.app/privacy">Privacy Policy</a>. We only keep your Telegram name and ID, your exam choices and your quiz history. We never sell it or use it for ads.

Has your parent or guardian agreed?`;
}

export function guardianConsentKeyboard() {
  return {
    inline_keyboard: [
      [{ text: '✅ Yes, my parent/guardian agrees', callback_data: 'onboard:guardian:yes' }],
      [{ text: '⏳ Not yet', callback_data: 'onboard:guardian:no' }],
    ],
  };
}

export function guardianNotYet(): string {
  return `👍 No problem. Show your parent or guardian the message above, then send /start when they've agreed and we'll pick up from here.`;
}

export function welcome(): string {
  return `Let's set up your profile in 3 quick steps so I can tailor questions to your exam.

📅 <b>Step 1 of 3:</b> Which exam year do you want to practice?`;
}

function buildYearKeyboard(prefix: string, backButton?: { text: string; callback_data: string }) {
  const rows: any[][] = [
    [{ text: '📅 Any Year', callback_data: `${prefix}:any` }],
  ];
  const years: number[] = [];
  for (let y = 2025; y >= 2010; y--) years.push(y);
  for (let i = 0; i < years.length; i += 4) {
    rows.push(years.slice(i, i + 4).map(y => ({
      text: `${y}`,
      callback_data: `${prefix}:${y}`,
    })));
  }
  if (backButton) rows.push([backButton]);
  return { inline_keyboard: rows };
}

export function onboardYearKeyboard() {
  return buildYearKeyboard('onboard:year');
}

export function settingsYearKeyboard() {
  return buildYearKeyboard('settings:year', { text: '← Back to Settings', callback_data: 'settings:back' });
}

export function askExamType(year: number | null): string {
  const yearLabel = year ? `📅 Year: <b>${year}</b>` : `📅 Year: <b>Any</b>`;
  return `✅ ${yearLabel}

📋 <b>Step 2 of 3:</b> Which exam are you preparing for?`;
}

export function askSubjects(examType: string): string {
  return `✅ <b>${examType} selected!</b>

📚 <b>Step 3 of 3:</b> Choose your subjects. You can pick multiple — I'll prepare questions for each one.`;
}

export function profileComplete(user: User, closing = 'What would you like to do?'): string {
  const subjects = user.subjects.map(s => SUBJECT_MAP[s] || s).join(', ');
  const yearLabel = user.target_year ? `<b>${user.target_year}</b>` : '<b>Any Year</b>';
  return `🎉 <b>${timeGreeting()}, ${escHtml(user.first_name)}! You're all set.</b>

📋 <b>Your Profile:</b>
• 📅 Exam Year: ${yearLabel}
• 📋 Exam: <b>${user.exam_type || 'Not set'}</b>
• 📚 Subjects: ${subjects}

${closing}`;
}

// Label of the reply-keyboard button that opens the secondary menu
export const MORE_BUTTON = '☰ More';

// The always-visible keyboard. Kept to the three things students do every day plus
// one door to everything else, so it doesn't swallow half a small phone screen.
// (Older 10-button keyboards still on people's phones keep working: the text handler
// in index.ts still recognises every old label.)
// Reply-keyboard labels the free-text handler treats as commands, so a pending "type
// something" step (e.g. a flag note) never swallows a menu tap as the student's text.
const MENU_BUTTON_TEXTS = new Set([
  '📚 Practice', '📋 CBT', '📖 Review', MORE_BUTTON, '📊 My Stats', '⚙️ Settings',
  '🏆 Leaderboard', '🎯 Challenge', '📐 Formulas', '🎓 Mock Exam', '🏅 Badges', 'Skip for now →',
]);
export function isMenuButtonText(text: string): boolean {
  return MENU_BUTTON_TEXTS.has(text);
}

export function persistentMenuKeyboard() {
  return {
    keyboard: [
      [{ text: '📚 Practice' }, { text: '📋 CBT' }],
      [{ text: '📖 Review' }, { text: MORE_BUTTON }],
    ],
    resize_keyboard: true,
    is_persistent: true,
  };
}

// Everything that used to sit on the main keyboard, shown on demand under "More"
export function moreMenuKeyboard(isPremium: boolean) {
  return {
    inline_keyboard: [
      [
        { text: '🎯 Challenge', callback_data: 'challenge:pick' },
        { text: '🏆 Leaderboard', callback_data: 'more:leaderboard' },
      ],
      [
        { text: '🎓 Mock Exam', callback_data: 'more:mock' },
        { text: '📊 My Stats', callback_data: 'stats:show' },
      ],
      [
        { text: '🔄 Revise Mistakes', callback_data: 'revision:start_fresh' },
        { text: '⭐ Bookmarks', callback_data: 'bookmarks:show' },
      ],
      [
        { text: '✍️ Theory', callback_data: 'theory:pick' },
        { text: '📐 Formulas', callback_data: 'formula:pick' },
      ],
      [
        { text: '🏅 Badges', callback_data: 'badges:show' },
      ],
      [
        { text: '🔗 Invite Friends', callback_data: 'invite:link' },
        ...(isPremium ? [] : [{ text: '💎 Subscribe', callback_data: 'menu:subscribe' }]),
      ],
      [
        { text: '⚙️ Settings', callback_data: 'more:settings' },
        { text: '🛟 Help', callback_data: 'more:help' },
      ],
    ],
  };
}

// Detect scraped two-column tables (header\nvals...\n\nheader\nvals...)
// and rebuild them as aligned monospace tables wrapped in <code>.
function tryFormatColumnTable(rawText: string): string | null {
  const lines = rawText.split('\n').map(l => l.trim());
  const isNum = (s: string) => /^-?[\d.]+$/.test(s);
  const isBlank = (s: string) => s === '';
  const isShortLabel = (s: string) => s.length > 0 && !isNum(s) && s.split(' ').length <= 4;

  let i = 0;
  while (i < lines.length && isBlank(lines[i])) i++;
  if (i >= lines.length || !isShortLabel(lines[i])) return null;
  const h1 = lines[i++];

  const col1: string[] = [];
  while (i < lines.length && (isNum(lines[i]) || isBlank(lines[i]))) {
    if (isNum(lines[i])) col1.push(lines[i]);
    i++;
  }
  if (col1.length < 2) return null;

  while (i < lines.length && isBlank(lines[i])) i++;
  if (i >= lines.length || !isShortLabel(lines[i])) return null;
  const h2 = lines[i++];

  const col2: string[] = [];
  while (i < lines.length && (isNum(lines[i]) || isBlank(lines[i]))) {
    if (isNum(lines[i])) col2.push(lines[i]);
    i++;
  }
  if (col2.length !== col1.length) return null;

  const w1 = Math.max(h1.length, ...col1.map(v => v.length));
  const w2 = Math.max(h2.length, ...col2.map(v => v.length));
  const sep = '  │  ';
  const tableLines = [
    h1.padEnd(w1) + sep + h2,
    '─'.repeat(w1) + '──┼──' + '─'.repeat(w2),
    ...col1.map((v, idx) => v.padEnd(w1) + sep + col2[idx]),
  ];
  const tableHtml = tableLines.join('\n')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  while (i < lines.length && isBlank(lines[i])) i++;
  const rest = lines.slice(i).join('\n').trim();
  return `<code>${tableHtml}</code>${rest ? '\n\n' + md(rest) : ''}`;
}

export function formatQuestion(q: Question, number: number, total: number | string, mode?: string, personalized?: boolean): string {
  const modeTag = mode === 'quiz'
    ? `📋 <b>Question ${number}/${total}</b>`
    : mode === 'drill'
    ? `🎯 <b>Topic Drill: ${escHtml(q.topic) || 'Mixed'}</b>`
    : mode === 'challenge'
    ? `🎯 <b>Question ${number}/${total}</b>`
    : mode === 'sr_review'
    ? `📖 <b>Review Card ${number}/${total}</b>`
    : mode === 'quiz_review'
    ? `📖 <b>Wrong Answer ${number}/${total}</b>`
    : mode === 'qotd'
    ? `📅 <b>Question of the Day</b>${personalized ? ': Your Weak Spot' : ''}`
    : `📚 <b>Practice Mode</b>`;

  let questionText = q.question_text || '';

  if (questionText.trimStart().startsWith('From the novel;')) {
    // Inject topic/novel name when missing from question text
    if (q.topic && !questionText.toLowerCase().includes(q.topic.toLowerCase())) {
      questionText = questionText.replace(/From the novel;/, `From the novel: ${q.topic};`);
    }
    // Trim indentation and collapse excessive blank lines
    questionText = questionText
      .split('\n')
      .map(line => line.trim())
      .join('\n')
      .replace(/\n{3,}/g, '\n\n');
  }

  return `${modeTag}
<i>${q.exam_type} ${q.subject.charAt(0).toUpperCase() + q.subject.slice(1)} ${q.year}</i>

${tryFormatColumnTable(questionText) ?? md(questionText, q.subject)}`;
}

export function answerKeyboard(hasOptionE = false) {
  const rows: any[][] = [
    [
      { text: 'A', callback_data: 'answer:A' },
      { text: 'B', callback_data: 'answer:B' },
    ],
    [
      { text: 'C', callback_data: 'answer:C' },
      { text: 'D', callback_data: 'answer:D' },
    ],
  ];
  if (hasOptionE) rows.push([{ text: 'E', callback_data: 'answer:E' }]);
  return { inline_keyboard: rows };
}

// Practice/drill only — quiz, challenge, and sr_review reuse answerKeyboard() as-is,
// since skipping mid-quiz or mid-review would break those modes' fixed structure.
export function practiceAnswerKeyboard(hasOptionE = false) {
  const kb = answerKeyboard(hasOptionE);
  return { inline_keyboard: [...kb.inline_keyboard, [{ text: '⏭ Skip (save for review)', callback_data: 'practice:skip' }]] };
}

export function answerOptions(q: Question): string {
  let text = `\n\n<b>A.</b> ${md(q.option_a, q.subject)}\n<b>B.</b> ${md(q.option_b, q.subject)}\n<b>C.</b> ${md(q.option_c, q.subject)}\n<b>D.</b> ${md(q.option_d, q.subject)}`;
  if (q.option_e) text += `\n<b>E.</b> ${md(q.option_e, q.subject)}`;
  return text;
}

export function formatExplanation(rawText: string, subject?: string): string {
  // Scraped/OCR'd explanations routinely use "º" (U+00BA, masculine ordinal indicator) where
  // they mean the degree sign "°" (U+00B0) — visually near-identical, but every degree-based
  // splitting rule below matches literal U+00B0, so content using the wrong codepoint sailed
  // through none of them and rendered as one unbroken wall of text.
  // Strip a stray leading quote mark — a scraping artifact on some explanations (the
  // source data occasionally wraps just the opening of the text in a curly or straight
  // quote with no matching close), not real formatting.
  const text = rawText.replace(/º/g, '°').replace(/^[“”‘’"']\s*/, '');
  // Some AI-written explanations use Markdown bold ("**Net Debtors = ₦47,025**"), which
  // Telegram HTML shows as literal asterisks. Same-line pairs only, so a stray "**" can't
  // swallow a whole paragraph. Asterisks survive HTML-escaping, so this is safe in both paths.
  const mdBold = (s: string) => s.replace(/\*\*([^*\n]+?)\*\*/g, '<b>$1</b>');
  // Pre-formatted HTML explanations (stored with <b>/<code> tags) bypass the regex chain.
  // Still sanitize any bare < or & that aren't part of a valid Telegram tag/entity — otherwise
  // Telegram's HTML parser rejects the whole message and the send throws.
  if (/<(?:b|i|code)>/.test(text)) {
    return mdBold(text)
      // "(6+8−5)/6x" — a "/" right after a non-alphanumeric reaches Telegram as a bot
      // command and renders as a blue link. Swap for the look-alike fraction slash. The
      // lookbehind skips closing tags ("</b>") and URL "//".
      .replace(/(?<![A-Za-z0-9<\/:])\/(?=[A-Za-z0-9])/g, '⁄')
      .replace(/&(?!(?:amp|lt|gt|quot|#39);)/g, '&amp;')
      .replace(/<(?!\/?(?:b|i|u|code)>)/g, '&lt;');
  }
  // General pre-formatting — works across all subjects. Escape raw HTML metacharacters up
  // front: math/economics explanations routinely contain literal "<"/">" as inequality
  // operators (e.g. "-1/2 < x < 3"), and sending that unescaped with parse_mode HTML makes
  // Telegram reject the entire message ("can't parse entities") — which surfaced as QOTD
  // and practice results silently falling through to the generic bot-error handler. None of
  // the regexes below key off literal <, >, or & in the source text, so escaping first is safe.
  const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const preFormatted = mdBold(escaped)
    // Bare-digit exponents with no markup at all — "πr2h", "(5)2", "cm2" meaning πr²h,
    // (5)², cm². Deliberately narrow rather than a general letter-digit-letter rule: that
    // would also match H2O/CO2-style chemistry subscripts, which look identical but mean
    // the opposite thing (atom count, not a power). π never appears in a chemical formula,
    // and a bare digit stuck right after a closing paren or a cm/m/km/mm unit is a safe,
    // unambiguous exponent signal in this domain.
    .replace(/(π\s*[a-zA-Z])([23])(?=[a-zA-Z]|\b)/g, (_, base, exp) => base + (exp === '2' ? '²' : '³'))
    .replace(/\)([23])(?=[\s).,]|$)/g, (_, exp) => ')' + (exp === '2' ? '²' : '³'))
    // (?<![a-zA-Z]) not \b on the left: the number right before the unit ("314cm2") is a
    // digit-letter transition with no \b, same gap as the chemistry rule above.
    .replace(/(?<![a-zA-Z])(cm|km|mm|m)([23])(?![a-zA-Z0-9])/g, (_, unit, exp) => unit + (exp === '2' ? '²' : '³'))
    // Back-to-back LaTeX groups "\(...\) \(...\)" with nothing but whitespace between them
    // are separate derivation steps (common in AI-generated math/physics explanations).
    // Must run before convertLatex strips the \( \) delimiters, or the step boundary is lost
    // and later heuristics mangle the run-on line (e.g. "L = 2λ 4m = 2λ ⇒ λ = 4m⁄2 =2m").
    // A literal "=" or prose between the groups means it's glue/continuation, not a new step —
    // \s* only matches whitespace so those cases correctly fall through untouched.
    .replace(/\\\)\s*\\\(/g, '\\)\n\\(')
    // A LaTeX group closing directly into a capitalized word is math handing off to prose
    // (e.g. "...\(2m\) Recall, ..."). Break it into its own paragraph so the glued math on
    // the previous line doesn't drag trailing prose into the equation-chain splitter below.
    .replace(/\\\)\s+(?=[A-Z])/g, '\\)\n\n')
    // Bold section headers: "Given:", "Find:", "Solution:", "Step N:", "Where:", "Note:"
    // Inside an open paren ("Answer A. (Note: ...)") the label is an aside, not a section —
    // bold it in place. Breaking there stranded a lone "(" on its own line (97 rows).
    .replace(/(\(\s*)(Given|Find|Solution|Where|Note|Step\s*\d+)\s*:/gi, '$1<b>$2:</b>')
    .replace(/(?<!<b>)\b(Given|Find|Solution|Where|Note|Step\s*\d+)\s*:(?!<\/b>)/gi, '\n\n<b>$1:</b>')
    // Comma-separated variable assignments: ", WORD(optional) = value" → new line
    // e.g. "C = 0.25mol/dm3, volume = ?" → "C = 0.25mol/dm3\nvolume = ?"
    // Excludes phrases starting with an article/relative ("the frequency f =", "where v =") —
    // those are prose ("Recall, the frequency f = v/λ where...") not a list of variable
    // assignments, and splitting on the comma there rips the lead-in word off its sentence.
    .replace(/,\s*(?!(?:the|a|an|is|was|were|where)\s)([A-Za-z][A-Za-z ]{1,20}(?:\([^)]{1,10}\))?\s*=\s*[^,\n]{1,40})/g, '\n$1')
    // After a numeric value/unit, a new word phrase leading to "=" = new fact
    // Require first part to contain a digit so "number of" doesn't match
    // e.g. "0.25mol/dm3 volume =" → "0.25mol/dm3\nvolume ="
    .replace(/(\b\d[\d./]*[a-z³²]*)\s+([a-z][a-z ]{2,20}(?:\([^)]{1,10}\))?\s*=)/g, '$1\n$2')
    // Same glued-step pattern but for a single-letter variable (any case) rather than a
    // word phrase — mensuration explanations reuse short names like H, V, L, B, r, A.
    // e.g. "...H = 1560 H = 1560/(15 x 8) = 13cm" → new line before the second "H ="
    // (?<!\^) excludes a not-yet-converted LaTeX exponent digit (e.g. "\cos^2 x = 1"),
    // where the trailing letter is the trig function's argument, not a new equation's LHS.
    .replace(/(?<!\^)(\b\d[\d./]*[a-z³²]*)\s+([A-Za-z])(\s*=(?!=))/g, '$1\n$2$3')
    // "and WORD_PHRASE =" starting a new clause mid-sentence
    // e.g. "and number of mole(n) =" → new line
    .replace(/\s+and\s+([a-z][a-z ]{2,20}(?:\([^)]{1,10}\))?\s*=)/g, '\n\nand $1')
    // Closing paren/bracket followed by a new multi-word noun phrase leading to "="
    // e.g. "volume(dm³) molar concentration(C) =" → break before "molar"
    .replace(/\)\s+([a-z][a-z ]{2,25}(?:\([^)]{1,15}\))?\s*=)/g, ')\n$1')
    // A degree value or closing paren/bracket followed by a short algebra symbol
    // ("a", "b1", "c1", optionally "b1 + b2") leading to "=" is a new equation step in
    // circle-theorem-style geometry proofs (e.g. "...quad.) a = 100°", "100° b1 = b2").
    // Short-symbol only (≤2 letters+digits per term) — the word-phrase rule above already
    // covers longer variable names, and staying short avoids swallowing genuine prose.
    .replace(/(°|\))[ \t]+((?:\d{0,2}[a-zA-Z]\d{0,2})(?:[ \t]*[+\-][ \t]*\d{0,2}[a-zA-Z]\d{0,2})?[ \t]*=(?!=))/g, '$1\n$2')
    // "( where X = " → on its own line
    .replace(/\(\s*where\b/gi, '\n(where')
    .trim();
  // Algebra instructional connectives ("cross multiply", "divide both sides by a",
  // "take cube root of both sides", "collect like terms", "make x the subject", ...)
  // are step boundaries in math/physics/chemistry derivations, but the source glues
  // them to the equation on both sides with just a space — e.g. "ax³ = 3yz + b divide
  // both sides by a x³ = (3yz+b)/a take cube root of both sides" renders as one wall
  // of text. Break before AND after the phrase so it reads as its own line between
  // the two equations it separates. Verified against 117 glued candidates across
  // math/further-math/physics/chemistry/accounts/economics/agric.
  // Subject-gated to calculation subjects only — several of these phrases are also
  // ordinary English ("rationalize" = justify, "make X the subject" = grammar's
  // subject-of-a-sentence) and fired on unrelated literature/government prose when
  // this ran unconditionally, splicing a stray line break into the middle of a
  // sentence about a novel's plot.
  // Divisor/target after "by"/"to"/"from" is \S+ (one non-space token) — covers plain
  // words, numbers, degree signs, Greek letters, and ungapped LaTeX groups like
  // "\(\sqrt{2}\)" alike, since none of those contain a space. Multi-word divisors
  // ("the LCM of 4 and 3") aren't captured whole and so don't get a clean second
  // break — same trade-off already accepted elsewhere in this chain: narrow enough
  // to avoid swallowing real prose, at the cost of leaving rarer multi-word phrasing
  // less than perfectly split.
  // Trailing [,:;]? swallows (and drops) a stray comma/colon/semicolon some sources
  // put right after the phrase ("Divide through by 3:", "Cross multiply, hence...") —
  // losing that punctuation is a minor cosmetic trade for not silently failing to
  // match at all when the phrase isn't followed directly by whitespace.
  const CALC_SUBJECTS = new Set([
    'math', 'further-math', 'physics', 'chemistry', 'accounts', 'economics',
    'commerce', 'agric', 'geography', 'book-keeping', 'insurance', 'computer',
    'data-processing',
  ]);
  const withStepBreaks = CALC_SUBJECTS.has(subject ?? '')
    ? preFormatted.replace(/\s+\(?(cross\s+multiplying?|divide\s+(?:both(?:\s+the)?\s+sides|through)(?:\s+by\s+\S+)?|multiply\s+(?:both(?:\s+the)?\s+sides|through)(?:\s+by\s+\S+)?|take\s+(?:the\s+)?(?:cube|square)(?:\s+root)?(?:\s+of\s+both\s+sides)?|square\s+both\s+sides|collect(?:ing)?\s+(?:the\s+)?like\s+(?:terms?|roots?)(?:\s+together)?|rationaliz(?:e|ing)(?:\s+the\s+denominator)?|make\s+\S+\s+(?:the\s+)?subject(?:\s+of\s+(?:the\s+)?formula)?|add\s+\S+\s+to\s+both(?:\s+the)?\s+sides|subtract\s+\S+\s+from\s+both(?:\s+the)?\s+sides)\)?[,:;]?\s+/gi, '\n$1\n')
    : preFormatted;
  const converted = convertLatex(withStepBreaks, subject);
  return converted
    // "= 0" then the next equation step begins (chain of steps ending in = 0) — this must
    // run BEFORE the equation-chain collapser below, and its lookahead must include digits
    // and "-". AI-generated derivations often glue distinct equations with just a space and
    // no punctuation (e.g. "...- 3 = 0 2x(x - 3) + 1(x - 3) = 0..."). Previously this rule
    // only recognized a following letter/paren, so a digit-led next step (very common —
    // "2x2 - 6x", "2x(x - 3)") never got split here, and the whole run-on blob fell through
    // to the chain-collapser as if it were one giant "a = b = c" chain, shredding it into
    // nonsense fragments instead of clean per-equation lines.
    .replace(/=\s*0\s+(?=[a-zA-Zα-ωΑ-Ω0-9(\-])/g, '= 0\n\n')
    // equation step chains: "n = a = b = c" → one step per line
    // skip if any segment between = signs contains ≥2 English words (prose, not math)
    .replace(/^.+=.+=.+$/gm, (line) => {
      const eqIdx = line.indexOf(' = ');
      if (eqIdx === -1) return line;
      const lhs = line.slice(0, eqIdx + 3);
      const rest = line.slice(eqIdx + 3);
      const parts = rest.split(' = ');
      const looksEnglish = (s: string) => (s.match(/\b[a-zA-Z]{4,}\b/g) || []).length >= 2;
      if (parts.some(looksEnglish)) return line;
      return lhs + parts.join('\n= ');
    })
    // inverse trig: cos-1 / sin-1 / tan-1 → cos⁻¹ / sin⁻¹ / tan⁻¹
    .replace(/\b(sin|cos|tan)-1\b/g, '$1⁻¹')
    // packed equations: "0.5 0.8660" → "0.5\n0.8660" (two decimals with no operator)
    .replace(/(\d\.\d+) (\d)/g, '$1\n$2')
    // curly braces used as algebraic grouping → regular parens
    .replace(/\{/g, '(').replace(/\}/g, ')')
    // sentence breaks: ". Capital"
    .replace(/\.\s+([A-Z])/g, '.\n\n$1')
    // sentence breaks after ". lowercase transition word"
    .replace(/\.\s+(divide|multiply|substitut|simplif|cross|rearrang|expand|collect|factor|compar|from\s+the|since|recall|this\s+give|let\s+)/gi, '.\n\n$1')
    // colon used as step separator: "= expr : x = value" → "\n∴ x = value"
    .replace(/\s*:\s*([a-zA-Z])\s*=/g, '\n∴ $1 =')
    // arrow results on their own line: "... → expression"
    .replace(/\s+→\s+/g, '\n→ ')
    // factorization step chain: ") = NUMBER (" → break between steps
    // [ \t]* (not \s*) so this can't reach across a paragraph break already inserted by an
    // earlier rule (e.g. the "= 0" step-break above) and re-collapse two separated steps —
    // \s* matches newlines too, which was silently undoing that earlier split.
    .replace(/\)[ \t]*=[ \t]*(\d+)[ \t]*\(/g, ')\n= $1 (')
    // equation chain: ") = (" including ASCII/superscript exponents e.g. ")2 = (" or ")² = ("
    .replace(/\)([⁰¹²³⁴⁵⁶⁷⁸⁹ⁿ0-9]?)[ \t]*=[ \t]*\(/g, ')$1\n= (')
    // arithmetic chain at end of line: "= EXPR = SINGLE_NUMBER"
    .replace(/= ([^=\n]+) = (\d+)\s*$/gm, '= $1\n= $2')
    // substitution step: ") -4 =" or ") 3 =" — numeric value starting new equation after closing paren
    .replace(/\)\s+(-?\.?\d+(?:\.\d+)?)\s*=/g, ')\n\n$1 =')
    // cross-multiplying/cross multiply on its own line with result below
    .replace(/\s+(cross[\s-]multipl\w*)/gi, '\n\n$1\n')
    // "comparing/from the/since" following a math result mid-sentence
    .replace(/\s+([Cc]omparing|[Ff]rom the table|[Ff]rom the diagram|[Ff]rom the graph)\b/g, '\n\n$1')
    // end of parenthetical reason ) followed by new math step
    .replace(/\)\s+([∠∴A-Z0-9])/g, ')\n\n$1')
    // ) followed by lowercase variable + math operator
    .replace(/\)\s+([a-z])(?=\s*[+\-=×÷°^])/g, ')\n\n$1')
    // degree/unit result followed immediately by another angle/equation step
    .replace(/°\s+(∠|∴)/g, '°\n\n$1')
    // degree followed by variable starting a new equation
    .replace(/°\s+([a-z])(?=\s*[+\-=×÷°^])/g, '°\n\n$1')
    // plain number followed by variable+equals (e.g. "75 y = 105°")
    .replace(/([\d,.]+)\s+([a-z])(?=\s*=)/g, '$1\n\n$2')
    // numeric/unit result followed by a capital word starting a new clause
    // (unit suffix like "cm"/"kg" optional — "13cm Total surface area..." needs the
    // break as much as a bare "13 Total surface area...")
    // A bare number with no unit requires ≥2 digits — CRK/IRK explanations cite Bible
    // books as "1 Samuel", "2 Kings", "3 John" (always a single digit 1-3), and this
    // rule was splitting those mid-reference into "1\n\nSamuel...". Real math results
    // needing this break are virtually always ≥2 digits or carry a unit suffix, so
    // requiring one or the other excludes the biblical-citation collision without
    // losing the math case.
    .replace(/((?:°|%|\d{2,}[\d,.]*[a-z³²]*|[\d,.]+[a-z³²]+))\s+([A-Z][a-z]{2,})/g, '$1\n\n$2')
    // ) or ° followed by trig/log function starting a new step
    .replace(/([)°])\s+(sin|cos|tan|log|ln)\b/g, '$1\n\n$2')
    // ° followed by a digit starting a new equation
    .replace(/°\s+(\d)/g, '°\n\n$1')
    // common math-step transition words (case-insensitive, optional trailing comma)
    .replace(/\s+(hence|therefore|thus|note:|substituting|now|solving|dividing|multiplying|expanding|factoring|rearranging),?\s/gi, '\n\n$1 ')
    // Escape bare < that are not valid Telegram HTML tags (e.g. angle notation <POQ, <ABC)
    .replace(/<(?!\/?(?:b|i|u|code)\b)/g, '&lt;')
    .trim();
}

export function correctAnswer(q: Question, selected: string): string {
  const wasCorrect = selected === q.correct_option;
  const emoji = wasCorrect ? '✅' : '❌';
  const header = wasCorrect
    ? `${emoji} <b>Correct! Well done.</b>`
    : `${emoji} <b>Wrong. The correct answer is ${q.correct_option}.</b>`;

  const optionText: Record<string, string | null> = {
    A: q.option_a, B: q.option_b, C: q.option_c, D: q.option_d, E: q.option_e,
  };

  // "Which is NOT/FALSE/INCORRECT/EXCEPT..." questions: the correct option's
  // text is itself the false claim, so restating it next to a checkmark reads
  // as asserting the claim is true. Drop the restatement for these.
  const isNegativeQuestion = /\b(NOT|FALSE|INCORRECT|EXCEPT)\b/i.test(q.question_text);

  const explanation = q.explanation ? formatExplanation(q.explanation, q.subject) : '<i>Explanation not yet available.</i>';

  const answerLine = isNegativeQuestion
    ? `✔️ <b>Correct answer: ${q.correct_option}</b>`
    : `✔️ <b>Answer ${q.correct_option}:</b> ${md(optionText[q.correct_option] ?? '', q.subject)}`;

  return `${header}

${answerLine}

━━━━━━━━━━━━━━
💡 <b>Explanation</b>
━━━━━━━━━━━━━━

${explanation}`;
}

export const FLAG_REASONS: Record<string, string> = {
  wrong_answer: '❌ Wrong answer marked correct',
  wrong_explanation: '💡 Explanation is wrong/unclear',
  confusing_question: '❓ Question text is confusing',
  bad_image: '🖼 Image/diagram missing or wrong',
  other: '🤷 Other',
};

export function flagReasonKeyboard(questionId?: number) {
  const suffix = questionId ? `:${questionId}` : '';
  return {
    inline_keyboard: [
      ...Object.entries(FLAG_REASONS).map(([code, label]) => [
        { text: label, callback_data: `flag:reason:${code}${suffix}` },
      ]),
      [{ text: '« Cancel', callback_data: 'flag:cancel' }],
    ],
  };
}

export function qotdResultKeyboard(questionId: number, hasUnderline: boolean) {
  const rows: any[] = [
    [{ text: '📚 Keep Practising', callback_data: 'practice:pick' }],
    [{ text: '📋 Take a Quiz', callback_data: 'quiz:pick' }],
  ];
  if (hasUnderline) rows.push([{ text: '🔤 Wrong Underline?', callback_data: `flag:qotd_underline:${questionId}` }]);
  rows.push([{ text: '🚩 Flag', callback_data: `flag:qotd:${questionId}` }]);
  return { inline_keyboard: rows };
}

export function afterAnswerKeyboard(
  mode?: string,
  hasUnderline = false,
  questionId?: number,
  hasExplanation = false,
  isLast = false
) {
  if (mode === 'diagnostic') {
    const rows: any[] = [
      [{ text: isLast ? '📊 See Check-up Result' : '➡️  Next Question', callback_data: 'quiz:next' }],
      [
        { text: '⏹ End check-up', callback_data: 'quiz:stop' },
        { text: '🚩 Flag', callback_data: 'flag:question' },
      ],
    ];
    if (hasUnderline) rows.splice(1, 0, [{ text: '🔤 Wrong Underline?', callback_data: 'flag:underline' }]);
    return { inline_keyboard: rows };
  }
  if (mode === 'quiz') {
    const rows: any[] = [
      [
        { text: isLast ? '📊 See Result' : '➡️  Next Question', callback_data: 'quiz:next' },
        { text: '🚩 Flag', callback_data: 'flag:question' },
      ],
      [{ text: '⏹ End CBT', callback_data: 'quiz:stop' }],
    ];
    if (hasUnderline) rows.splice(1, 0, [{ text: '🔤 Wrong Underline?', callback_data: 'flag:underline' }]);
    if (questionId) rows.push([{ text: '⭐ Save Question', callback_data: `bookmark:toggle:${questionId}` }]);
    if (hasExplanation && questionId) rows.push([
      { text: '👍 Good explanation', callback_data: `feedback:good:${questionId}` },
      { text: '👎 Poor explanation', callback_data: `feedback:bad:${questionId}` },
    ]);
    return { inline_keyboard: rows };
  }
  const rows: any[] = [
    [
      { text: '➡️  Next Question', callback_data: 'practice:next' },
      { text: '🚩 Flag', callback_data: 'flag:question' },
    ],
    [
      { text: '📚 Change Subject', callback_data: 'practice:change_subject' },
      { text: '⏹  Stop', callback_data: 'practice:stop' },
    ],
  ];
  if (hasUnderline) rows.splice(1, 0, [{ text: '🔤 Wrong Underline?', callback_data: 'flag:underline' }]);
  if (questionId) rows.push([{ text: '⭐ Save Question', callback_data: `bookmark:toggle:${questionId}` }]);
  if (hasExplanation && questionId) rows.push([
    { text: '👍 Good explanation', callback_data: `feedback:good:${questionId}` },
    { text: '👎 Poor explanation', callback_data: `feedback:bad:${questionId}` },
  ]);
  return { inline_keyboard: rows };
}

export function sessionSummary({
  correct,
  total,
  subject,
  subjects,
  mode,
  durationSecs,
}: {
  correct: number;
  total: number;
  subject?: string;
  subjects?: string[];
  mode: string;
  durationSecs?: number;
}): string {
  const accuracy = total > 0 ? Math.round((correct / total) * 100) : 0;
  const grade = accuracy >= 70 ? '🌟 Excellent!' : accuracy >= 50 ? '👍 Good effort!' : '💪 Keep practising!';
  const minutes = durationSecs ? Math.round(durationSecs / 60) : null;

  const subjectList = subjects && subjects.length > 0 ? subjects : (subject ? [subject] : []);
  const subjectLabel = subjectList.length > 1
    ? subjectList.map(s => SUBJECT_MAP[s] || s).join(', ')
    : SUBJECT_MAP[subjectList[0] || ''] || subjectList[0] || '';

  return `📊 <b>Session Summary</b>

${grade}

📌 Mode: ${mode.charAt(0).toUpperCase() + mode.slice(1)}
📚 Subject${subjectList.length > 1 ? 's' : ''}: ${subjectLabel}
✅ Correct: ${correct}/${total}
🎯 Accuracy: ${accuracy}%${minutes ? `\n⏱️ Time: ${minutes} min` : ''}

${accuracy < 50 ? '💡 <i>Tip: Try /drill to focus on specific weak topics.</i>' : ''}
${accuracy >= 70 ? '🔥 Keep it up! Consistency is key.' : ''}

What next?`;
}

export function sessionKeyboard(subject: string, year?: number | null) {
  const yearSuffix = year ? `:${year}` : ':any';
  return {
    inline_keyboard: [
      [
        { text: '🔄 Practice Again', callback_data: `practice:start:${subject}${yearSuffix}` },
        { text: '🎯 Drill Weak Topics', callback_data: `drill:auto:${subject}` },
      ],
      [
        { text: '📅 Change Year', callback_data: `practice:year:${subject}` },
        { text: '📚 Change Subject', callback_data: 'practice:change_subject' },
      ],
      [
        { text: '📊 My Stats', callback_data: 'stats:show' },
        { text: '🏠 Main Menu', callback_data: 'menu:main' },
      ],
    ],
  };
}

export function examTypePickerKeyboard(mode: 'practice' | 'quiz') {
  return {
    inline_keyboard: [
      [
        { text: 'WAEC', callback_data: `${mode}:examtype:WAEC` },
        { text: 'NECO', callback_data: `${mode}:examtype:NECO` },
      ],
      [
        { text: 'JAMB', callback_data: `${mode}:examtype:JAMB` },
        { text: 'All Exams', callback_data: `${mode}:examtype:ALL` },
      ],
    ],
  };
}

export function timerPickerKeyboard(mode: 'practice' | 'quiz') {
  return {
    inline_keyboard: [
      [
        { text: '⏱️ 30 seconds', callback_data: `${mode}:timer:30` },
        { text: '⏱️ 45 seconds', callback_data: `${mode}:timer:45` },
      ],
      [
        { text: '⏱️ 50 seconds (WAEC pace)', callback_data: `${mode}:timer:50` },
        { text: '▶️ No Timer',               callback_data: `${mode}:timer:0`  },
      ],
    ],
  };
}

export function statsFilterKeyboard() {
  return {
    inline_keyboard: [
      [
        { text: 'WAEC', callback_data: 'stats:filter:WAEC' },
        { text: 'NECO', callback_data: 'stats:filter:NECO' },
        { text: 'JAMB', callback_data: 'stats:filter:JAMB' },
      ],
      [{ text: 'All Exams', callback_data: 'stats:filter:all' }],
      [{ text: '📜 CBT History', callback_data: 'quiz:history' }],
    ],
  };
}

export function statsMessage(user: User, stats: any, weakTopics?: any[], examType?: string, subjectStats?: any[], mistakePattern?: string | null): string {
  const plan = user.plan === 'premium'
    ? `⭐ Premium (expires ${user.plan_expires_at ? new Date(user.plan_expires_at).toLocaleDateString('en-NG') : 'N/A'})`
    : `🆓 Free (${SUBJECT_Q_LIMIT} questions per subject every ${SUBJECT_WINDOW_HRS} hours)`;

  const weakSection = weakTopics && weakTopics.length > 0
    ? '\n⚠️ <b>Weak Topics (focus here!):</b>\n' +
      weakTopics.map(t => `  • ${escHtml(t.topic)}: ${t.accuracy}% accuracy (${t.attempts} attempts)`).join('\n')
    : '';

  const worstTopic = weakTopics && weakTopics.length > 0 ? weakTopics[0] : null;
  const drillTip = worstTopic
    ? `\n\n💡 <b>Score Tip:</b> Drilling <i>${escHtml(worstTopic.topic)}</i> (${worstTopic.accuracy}%) could meaningfully boost your score. Use /drill to target it now.`
    : '';

  const mistakeTip = mistakePattern ? `\n\n🔍 <b>Mistake Pattern:</b> ${mistakePattern}` : '';

  const examLabel = examType && examType !== 'all' ? examType : 'Overall';

  let subjectSection = '';
  if (subjectStats && subjectStats.length > 0) {
    const strong = subjectStats.filter(s => Number(s.accuracy) >= 60);
    const weak = subjectStats.filter(s => Number(s.accuracy) < 60);

    if (strong.length > 0) {
      subjectSection += '\n✅ <b>Strong Subjects:</b>\n' +
        strong.map(s => `  • ${s.subject}: ${s.accuracy}% (${s.attempts} attempts)`).join('\n');
    }
    if (weak.length > 0) {
      subjectSection += '\n❌ <b>Needs Work:</b>\n' +
        weak.map(s => `  • ${s.subject}: ${s.accuracy}% (${s.attempts} attempts)`).join('\n');
    }
  }

  const countdown = examCountdown(user.exam_type || null, user.target_year || null);
  const dailyTarget = 10;
  const dailyProgress = `📅 Today: ${user.daily_count || 0}/${dailyTarget} questions · 🔥 ${user.streak || 0} day streak`;
  const totalAnswered = Number(stats.total_attempts || 0);
  const rank = getRank(totalAnswered);
  const rankLine = rank.next
    ? `🏅 Rank: <b>${rank.label}</b> · ${rank.next - totalAnswered} questions to next rank`
    : `🏅 Rank: <b>${rank.label}</b> · 👑 Max rank reached!`;
  return `📈 <b>Your ${examLabel} Stats</b>

👤 ${escHtml(user.first_name)}
📋 Exam: ${user.exam_type || 'Not set'}
🗓️ Joined: ${new Date(user.joined_at).toLocaleDateString('en-NG')}${countdown ? `\n${countdown}` : ''}

📊 <b>${examLabel} Performance:</b>
• Total Attempts: ${stats.total_attempts || 0}
• Correct Answers: ${stats.correct || 0}
• Accuracy: ${stats.accuracy || 0}%
• 🔥 Streak: ${user.streak || 0} days
• ${rankLine}
• ${dailyProgress}

💳 <b>Plan:</b> ${plan}
${subjectSection}${weakSection}${drillTip}${mistakeTip}`;
}

// Sent once, 1-2 days before the welcome trial runs out. Built around what
// the student actually did, so the choice is "keep this going" not "buy a thing".
export function trialEndingMessage(
  firstName: string,
  expiresAt: Date | string,
  r: { total: number; accuracy: number | null; daysActive: number; cbtCount: number;
       bestSubject: { subject: string; accuracy: number } | null;
       weakTopic: { subject: string; topic: string; accuracy: number } | null },
): string {
  const p = getPricing();
  const perDay = Math.round(p.monthly_ngn / 30);
  const ends = new Date(expiresAt).toLocaleDateString('en-NG', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Lagos' });
  const name = escHtml(firstName || 'there');
  const freeLine =
    `On the free plan you get ${SUBJECT_Q_LIMIT} questions per subject every ${SUBJECT_WINDOW_HRS} hours, ` +
    `and CBT mode, mock exams, topic drills and your review deck lock.`;
  const priceLine = `Premium is ₦${p.monthly_ngn.toLocaleString()} a month, about ₦${perDay} a day.`;

  if (r.total === 0) {
    return `⏳ <b>${name}, your free Premium ends ${ends}</b>

You haven't tried a question yet, so you still have time to see what it's like with no limits. Tap /practice and do 10 questions today, it takes about 5 minutes.

${freeLine}

${priceLine} Pick a plan below whenever you're ready 👇`;
  }

  const lines: string[] = [
    `📝 <b>${r.total.toLocaleString()}</b> questions answered`,
  ];
  if (r.accuracy != null) lines.push(`🎯 <b>${r.accuracy}%</b> correct`);
  if (r.daysActive > 1) lines.push(`📅 Studied on <b>${r.daysActive}</b> different days`);
  if (r.cbtCount > 0) lines.push(`📋 <b>${r.cbtCount}</b> timed CBT exam${r.cbtCount === 1 ? '' : 's'} done`);
  if (r.bestSubject) {
    lines.push(`💪 Strongest: <b>${escHtml(SUBJECT_MAP[r.bestSubject.subject] || r.bestSubject.subject)}</b> (${r.bestSubject.accuracy}%)`);
  }

  const weak = r.weakTopic
    ? `\n\nStill to fix: <b>${escHtml(r.weakTopic.topic)}</b> in ${escHtml(SUBJECT_MAP[r.weakTopic.subject] || r.weakTopic.subject)}, you're getting ${r.weakTopic.accuracy}% there. /drill is the fastest way to close that gap.`
    : '';

  return `⏳ <b>${name}, your free Premium ends ${ends}</b>

Here's what you've done in your trial:
${lines.join('\n')}${weak}

${freeLine}

${priceLine} Keep your momentum going 👇`;
}

// ── First-session check-up ────────────────────────────────────────────────────
export const DIAGNOSTIC_QUESTIONS = 10;

export function diagnosticIntro(subject: string, count: number): string {
  const name = escHtml(SUBJECT_MAP[subject] || subject);
  return `🩺 <b>Quick ${name} check-up</b>

${count} questions from different topics, no timer. At the end you'll see your score and which topics you already know.

After each answer you get the full explanation, so you learn as you go 👇`;
}

export function diagnosticResult(
  subject: string,
  correct: number,
  answered: number,
  strongTopics: string[],
  weakTopics: string[],
  stoppedEarly: boolean,
): string {
  const name = escHtml(SUBJECT_MAP[subject] || subject);
  const pct = answered > 0 ? Math.round((correct / answered) * 100) : 0;
  const verdict =
    pct >= 80 ? 'Strong start. Daily practice will keep it sharp.' :
    pct >= 50 ? 'Good base. A few topics need work, and that is where the extra marks are.' :
    'Plenty of room to grow, and that is what ExamBuddie is for. Start with the first topic below.';
  const list = (ts: string[]) => ts.slice(0, 3).map(escHtml).join(', ');
  const strong = strongTopics.length ? `\n💪 You know: ${list(strongTopics)}` : '';
  const weak = weakTopics.length ? `\n📌 Work on: ${list(weakTopics)}` : '';
  const next = weakTopics.length
    ? `\n\nNext step: practise <b>${escHtml(weakTopics[0])}</b> 👇`
    : `\n\nNext step: keep practising ${name} 👇`;
  return `🩺 <b>Your ${name} check-up${stoppedEarly ? ' (ended early)' : ''}</b>

✅ Score: <b>${correct}/${answered}</b> (${pct}%)
${verdict}
${strong}${weak}${next}`;
}

// Appended to the check-up result: tells the student a daily challenge is coming.
export function dailyChallengeNote(hour: number, topic: string | null): string {
  const time = `${hour % 12 || 12}${hour < 12 ? 'am' : 'pm'}`;
  const what = topic ? `5 questions on <b>${escHtml(topic)}</b>` : '5 quick questions';
  return `\n\n⏰ Tomorrow at <b>${time}</b> I'll send you ${what}. Same time every day, skipped on days you've already practised. Change the time in /settings.`;
}

// Sent when the welcome trial has just run out.
export function trialEndedMessage(firstName: string): string {
  const p = getPricing();
  return `🔓 <b>Your free Premium has ended, ${escHtml(firstName || 'there')}</b>

You're on the free plan now: ${SUBJECT_Q_LIMIT} questions per subject every ${SUBJECT_WINDOW_HRS} hours. Your stats, streak and bookmarks are all still here.

Want unlimited practice, CBT mode and topic drills back? Premium starts at ₦${p.daily_ngn.toLocaleString()} for a 24h pass or ₦${p.monthly_ngn.toLocaleString()}/month 👇`;
}

// "27 November 2026", in Nigerian time
function longDate(d: Date | string): string {
  return new Date(d).toLocaleDateString('en-NG', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Lagos' });
}

// "14 Dec, 10:30 am" in Nigerian time — used when expiry is within 48h (e.g. 24h Day Pass)
function dateOrDateTime(d: Date | string): string {
  const dt = new Date(d);
  if (Math.abs(dt.getTime() - Date.now()) <= 48 * 60 * 60 * 1000) {
    return dt.toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Lagos' });
  }
  return longDate(dt);
}

const REFERRAL_PITCH =
  `Every friend who joins with your invite link and answers their first question gives you ` +
  `<b>1 extra day of Premium</b>. Invite 5 friends, get 5 days. Invite 30, get 30 days. There's no limit.`;

export function inviteLinkKeyboard() {
  return { inline_keyboard: [[{ text: '🔗 Get my invite link', callback_data: 'invite:link' }]] };
}

// Sent when an admin gifts Premium and ticks "notify". expiresAt is the new end date
// (gifts stack on unexpired Premium), or null for open-ended Premium.
export function premiumGiftMessage(
  firstName: string,
  duration: number,
  unit: 'week' | 'month',
  expiresAt: Date | string | null,
): string {
  const length = `${duration} ${unit}${duration > 1 ? 's' : ''}`;
  const until = expiresAt ? ` Your Premium runs until <b>${longDate(expiresAt)}</b>.` : '';
  return `🎁 <b>You've been gifted ExamBuddie Premium!</b>

Hi ${escHtml(firstName || 'there')}, you've got <b>${length} of Premium</b>, free.${until}

That means unlimited questions in every subject, plus CBT mode, mock exams, topic drills and your review deck. Make the most of it! 📚

👥 <b>Want more free Premium days?</b>
${REFERRAL_PITCH}

Tap the button below or send /invite to get your personal invite link.`;
}

// Sent to an inviter when friends they invited start practising.
export function referralRewardMessage(
  firstName: string,
  daysAdded: number,
  confirmed: number,
  expiresAt: Date | string | null,
): string {
  const days = `${daysAdded} free day${daysAdded > 1 ? 's' : ''} of Premium`;
  const why = daysAdded > 1
    ? `Friends you invited have started practising on ExamBuddie, so you've earned <b>${days}</b>! 🎉`
    : `A friend you invited just answered their first question on ExamBuddie, so you've earned <b>${days}</b>! 🎉`;
  const until = expiresAt ? `\n💎 Premium now runs until <b>${longDate(expiresAt)}</b>` : '';
  return `🎁 <b>+${daysAdded} Premium day${daysAdded > 1 ? 's' : ''}, ${escHtml(firstName || 'there')}!</b>

${why}

👥 Friends practising: <b>${confirmed}</b>${until}

Keep inviting. Every friend who practises adds another day.`;
}

// For students who already have Premium (trial, gift, referral days or an early renewal).
// Paystack counts its billing cycle from the payment date, not from when current Premium
// ends, so say that before they pay.
function keepYourDaysNote(currentEnd?: Date | string | null, recurring = true): string {
  if (!currentEnd) return '';
  const renewNote = recurring ? ' If it auto-renews, the next charge is counted from the day you pay.' : '';
  return `\n\n🎁 <b>You won't lose any days.</b> You have Premium until ${dateOrDateTime(currentEnd)}, and your new plan is added on top.${renewNote}`;
}

export function alreadyPaidMessage(b: { autoRenews: boolean; paidUntil: Date; renewFrom: Date }): string {
  if (b.autoRenews) {
    return `✅ <b>Your Premium renews automatically</b>, so there's nothing to pay now.\n\nTo switch plans, first cancel your current one with /billing, then use /subscribe.`;
  }
  return `✅ <b>Your Premium is paid until ${dateOrDateTime(b.paidUntil)}</b>, so there's nothing to pay now.\n\nIf it isn't set to renew automatically, you can renew with /subscribe from ${dateOrDateTime(b.renewFrom)}. You can check with /billing.`;
}

export function upgradeMessage(currentEnd?: Date | string | null): string {
  const p = getPricing();
  const termSavings = p.monthly_ngn * 3 - p.term_ngn;
  const yearlySavings = p.monthly_ngn * 12 - p.yearly_ngn;
  return `💎 <b>Upgrade to ExamBuddie Premium</b>

Unlock everything you need to ace your exams:

✅ Unlimited questions (no daily cap)
✅ CBT mode — timed mock exam (50 questions, 60 mins)
✅ Topic drill (target weak areas)
✅ Progress tracking &amp; stats
✅ Weak topic detection
✅ Priority support

💰 <b>Pricing:</b>
• Day Pass (24h): ₦${p.daily_ngn.toLocaleString()} <i>(one-off, no auto-renew)</i>
• Weekly (7 days): ₦${p.weekly_ngn.toLocaleString()}/week
• Monthly: ₦${p.monthly_ngn.toLocaleString()}/month
• Term (3 months): ₦${p.term_ngn.toLocaleString()} <b>(save ₦${termSavings.toLocaleString()})</b>
• Yearly: ₦${p.yearly_ngn.toLocaleString()} <b>(save ₦${yearlySavings.toLocaleString()})</b>

<i>Pay with Bank Transfer, OPay, USSD, or Card — or forward the payment link to a parent/sponsor. Day Pass is a one-off 24h pass; Weekly, Monthly, Term &amp; Yearly auto-renew if your card supports it (cancel anytime with /billing).</i>${keepYourDaysNote(currentEnd)}

Choose your plan:`;
}

export function subscribeKeyboard() {
  const p = getPricing();
  return {
    inline_keyboard: [
      [{ text: `⚡ 24h Day Pass — ₦${p.daily_ngn.toLocaleString()}`, callback_data: 'subscribe:daily' }],
      [{ text: `🗓️ Weekly (7 days) — ₦${p.weekly_ngn.toLocaleString()}`, callback_data: 'subscribe:weekly' }],
      [{ text: `📅 Monthly — ₦${p.monthly_ngn.toLocaleString()}`, callback_data: 'subscribe:monthly' }],
      [{ text: `📆 Term (3 months) — ₦${p.term_ngn.toLocaleString()}`, callback_data: 'subscribe:term' }],
      [{ text: `🏆 Yearly — ₦${p.yearly_ngn.toLocaleString()} (Best Value)`, callback_data: 'subscribe:yearly' }],
      [{ text: '❌ Maybe Later', callback_data: 'menu:main' }],
    ],
  };
}

export function parentPayShareText(opts: {
  examType?: string | null;
  planLabel: string;
  link: string;
  totalAttempts?: number;
  accuracy?: number;
}): string {
  const exam = opts.examType && !['ALL', 'BOTH'].includes(opts.examType) ? `${opts.examType} ` : 'WAEC/JAMB ';
  const progress =
    opts.totalAttempts && opts.totalAttempts >= 5
      ? ` I've already practised ${opts.totalAttempts.toLocaleString()} past questions (${Math.round(opts.accuracy || 0)}% accuracy).`
      : '';
  return (
    `Hi! I'm using ExamBuddie to prepare for my ${exam}exams.${progress}\n\n` +
    `Could you please help me pay for ExamBuddie Premium (${opts.planLabel})? ` +
    `It unlocks unlimited past questions, timed CBT mock exams, and weak-topic drills.\n\n` +
    `Secure Paystack link (Bank Transfer, OPay, USSD, or Card all work):\n${opts.link}\n\n` +
    `My account activates automatically once paid. Thank you! 🙏`
  );
}

export function paymentLinkKeyboard(opts: {
  link: string;
  planLabel: string;
  examType?: string | null;
  totalAttempts?: number;
  accuracy?: number;
}) {
  const shareText = parentPayShareText(opts);
  const waUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;
  const tgUrl = `https://t.me/share/url?url=${encodeURIComponent(opts.link)}&text=${encodeURIComponent(shareText.replace(opts.link, '').trim())}`;
  return {
    inline_keyboard: [
      [{ text: '💳 Pay Now (Transfer / USSD / Card)', url: opts.link }],
      [{ text: '👨‍👩‍👧 Ask a Parent to Pay (WhatsApp)', url: waUrl }],
      [{ text: '📤 Forward Payment Link (Telegram)', url: tgUrl }],
    ],
  };
}

export function paymentLinkMessage(
  link: string,
  planLabel: string,
  txRef: string,
  currentEnd?: Date | string | null,
  recurring = true
): string {
  const billingNote = recurring
    ? `If your card supports it, this will auto-renew each cycle — manage or cancel anytime with /billing.`
    : `This is a one-off 24-hour pass and will not auto-renew.`;
  return `🔗 <b>Your Secure Payment Link</b>

Plan: ${planLabel}

👉 <a href="${link}">Click here to pay securely</a>

<i>Bank Transfer, OPay, USSD, and Card all work via Paystack. Don't have a card? Tap <b>Ask a Parent to Pay</b> below to send this link on WhatsApp — your access activates automatically once they pay.</i>${keepYourDaysNote(currentEnd, recurring)}

Reference: <code>${txRef}</code>

<i>${billingNote} By paying, you agree to our <a href="https://exambuddie.app/refunds">Refund Policy</a>. Subscriptions are non-refundable once activated except in cases of prolonged service outage.</i>`;
}

const PLAN_NAME: Record<string, string> = {
  daily: 'Day Pass (24h)',
  weekly: 'Weekly (7d)',
  monthly: 'Monthly',
  term: 'Term (3mo)',
  yearly: 'Yearly',
};

const BILLING_STATUS_ICON: Record<string, string> = {
  active: '✅',
  failed: '❌',
  expired: '⌛',
};

export function billingHistoryMessage(
  history: { plan: string; amount_ngn: number; status: string; started_at: string | null; is_recurring: boolean; cancelled_at: string | null }[]
): string {
  if (history.length === 0) {
    return '💳 <b>Billing History</b>\n\nNo billing history yet — use /subscribe to go Premium.';
  }

  const lines = history.map((h) => {
    const date = h.started_at
      ? new Date(h.started_at).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' })
      : '—';
    const planName = PLAN_NAME[h.plan] || h.plan;
    const icon = BILLING_STATUS_ICON[h.status] || 'ℹ️';
    const tag = h.cancelled_at ? ' (cancelled)' : h.is_recurring ? ' (auto-renew)' : '';
    return `${icon} ${date} — ${planName} — ₦${Number(h.amount_ngn).toLocaleString()}${tag}`;
  });

  return `💳 <b>Billing History</b>\n\n${lines.join('\n')}`;
}

const CONSECUTIVE_HYPE: Record<number, string> = {
  3:  '🔥 3 in a row! You\'re on a roll — keep it up!',
  5:  '🔥🔥 5 correct in a row! You\'re on fire!',
  10: '🏆 10 in a row! Absolute genius energy — don\'t stop now!',
};

const TOTAL_MILESTONE: Record<number, string> = {
  10:   '🚀 10 questions answered! The journey has begun.',
  25:   '💪 25 questions done! You\'re building real momentum.',
  50:   '🎯 50 questions! Halfway to your first century.',
  100:  '🏆 100 questions answered! You\'re dead serious about this.',
  250:  '💎 250 questions! You\'re in the top tier now.',
  500:  '🎓 500 questions! Exam-ready energy.',
  1000: '🌟 1,000 questions! You\'ve reached legend status.',
};

export function consecutiveHype(count: number): string | null {
  return CONSECUTIVE_HYPE[count] ?? null;
}

export function totalMilestone(total: number): string | null {
  return TOTAL_MILESTONE[total] ?? null;
}

export function helpMessage(): string {
  return `📖 <b>ExamBuddie Help</b>

<b>📚 Practice Mode</b>
/practice — Answer questions one at a time, pick subject and year
/theory — WAEC theory and practical questions: type your answer, then see the model answer
<i>Best for daily revision and building topic confidence</i>

<b>📋 CBT Mode</b>
/quiz — 50-question timed CBT exam (60 mins), scored at the end
/mock — Full timed mock exam across your subjects (Premium)
<i>Best for simulating real exam conditions</i>

<b>🎯 Drill Mode</b>
/drill — Focus on a specific weak topic
/review — Spaced-repetition review deck (Premium)
<i>Best for fixing gaps after you see your stats</i>

<b>📊 Account</b>
/stats — Your accuracy, streak, and subject breakdown
/progress — Full progress report, sharable as an image
/timetable — Countdown to your exam dates
/settings — Change exam type, subjects, or target year
/subscribe — Unlock unlimited questions with Premium
/billing — Manage or cancel auto-renewing Premium

<b>🏆 Social</b>
/leaderboard — See how you rank against other users
/challenge — Race friends in a live quiz room
/invite — Get 1 free Premium day for every friend who joins
/badges — Your achievements

<b>🛠 Extras</b>
/revision — Quick-fire revision of past questions
/bookmarks — Questions you've saved for later
/formula — Look up a subject's key formulas
/app — Open the ExamBuddie web app

<b>⏹ Other</b>
/stop — End your current session
/support — Report a bug, delete your account, or request your data
/help — Show this message

<b>During a session:</b>
• Tap <b>A / B / C / D</b> to answer
• Tap <b>➡️ Next</b> after seeing the explanation
• Tap <b>🚩 Flag</b> if an explanation looks wrong

Need help? Use /support`;
}

export function examTypeKeyboard() {
  return {
    inline_keyboard: [
      [{ text: '📘 WAEC', callback_data: 'onboard:exam:WAEC' }],
      [{ text: '📗 JAMB (UTME)', callback_data: 'onboard:exam:JAMB' }],
      [{ text: '📙 NECO', callback_data: 'onboard:exam:NECO' }],
      [{ text: '📚 All (WAEC, NECO & JAMB)', callback_data: 'onboard:exam:ALL' }],
    ],
  };
}

export const MAX_SUBJECTS = 5;    // including English
export const SUBJECT_Q_LIMIT = 5; // questions per subject per 6-hour window
export const SUBJECT_WINDOW_HRS = 6;

export function subjectKeyboard(selectedSubjects: string[] = [], allowedSubjects?: string[], unlimited = false) {
  const subjects = Object.entries(SUBJECT_MAP)
    .filter(([code]) => !allowedSubjects || allowedSubjects.includes(code))
    .map(([code, name]) => ({ code, label: `${SUBJECT_EMOJI[code] || '📖'} ${name}`, name }))
    .sort((a, b) => {
      if (a.code === 'english') return -1;
      if (b.code === 'english') return 1;
      return a.name.localeCompare(b.name);
    });

  const buttons = subjects.map(s => {
    const isEnglish = s.code === 'english';
    const isSelected = selectedSubjects.includes(s.code);
    return {
      // English shown as locked — tick + lock so user knows it can't be removed
      text: isEnglish
        ? `✅🔒 ${s.label}`
        : isSelected ? `✅ ${s.label}` : s.label,
      callback_data: `onboard:subject:${s.code}`,
    };
  });

  const rows: any[][] = [];
  for (let i = 0; i < buttons.length; i += 2) {
    rows.push(buttons.slice(i, i + 2));
  }
  // Show done button as soon as english is selected (always)
  const doneLabel = unlimited
    ? `✅ Done (${selectedSubjects.length} selected)`
    : `✅ Done (${selectedSubjects.length} selected, ${MAX_SUBJECTS - selectedSubjects.length} slots left)`;
  rows.push([{
    text: doneLabel,
    callback_data: 'onboard:subjects:done',
  }]);
  return { inline_keyboard: rows };
}

export function subjectLimitMessage(subjectName: string, msLeft: number): string {
  const p = getPricing();
  const hrs = Math.floor(msLeft / 3600000);
  const mins = Math.ceil((msLeft % 3600000) / 60000);
  const timeStr = hrs > 0 ? `${hrs}h ${mins}m` : `${mins} min`;
  return `⏰ <b>Subject limit reached!</b>

You've used all ${SUBJECT_Q_LIMIT} free questions for <b>${subjectName}</b> in this ${SUBJECT_WINDOW_HRS}-hour window.
Resets in <b>${timeStr}</b>.

Keep going right now — no monthly commitment needed:
• <b>₦${p.daily_ngn.toLocaleString()}</b> — 24h Day Pass <i>(one-off, no auto-renewal)</i>
• <b>₦${p.weekly_ngn.toLocaleString()}</b> — Weekly Plan <i>(7 days unlimited)</i>

Or switch to another subject 👇`;
}

export function subjectLimitKeyboard(plan?: string) {
  const isPremium = plan === 'premium';
  const p = getPricing();
  return {
    inline_keyboard: [
      ...(isPremium ? [] : [
        [
          { text: `⚡ ₦${p.daily_ngn.toLocaleString()} Day Pass (24h)`, callback_data: 'subscribe:daily' },
          { text: `🗓️ ₦${p.weekly_ngn.toLocaleString()} Weekly (7d)`, callback_data: 'subscribe:weekly' },
        ],
      ]),
      [
        { text: '📚 Switch Subject', callback_data: 'practice:change_subject' },
        ...(isPremium ? [] : [{ text: '💎 All Plans', callback_data: 'menu:subscribe' }]),
      ],
    ],
  };
}

export function freePassPromoMessage(): string {
  const p = getPricing();
  return `⚡ <b>Practise without the ${SUBJECT_Q_LIMIT}-question limit</b>

Free accounts get ${SUBJECT_Q_LIMIT} questions per subject every ${SUBJECT_WINDOW_HRS} hours. You don't need a monthly subscription to unlock unlimited questions:

• <b>₦${p.daily_ngn.toLocaleString()}</b> — 24h Day Pass <i>(one-off, no auto-renewal)</i>
• <b>₦${p.weekly_ngn.toLocaleString()}</b> — Weekly Plan <i>(7 days unlimited)</i>

Unlimited past questions, CBT simulator, and weak-topic drills 👇`;
}

export function freePassPromoKeyboard(includeNext = false) {
  const p = getPricing();
  const rows: any[][] = [
    [{ text: `⚡ Get ₦${p.daily_ngn.toLocaleString()} Day Pass (24h)`, callback_data: 'subscribe:daily' }],
    [{ text: `🗓️ Get ₦${p.weekly_ngn.toLocaleString()} Weekly Plan (7 days)`, callback_data: 'subscribe:weekly' }],
    [{ text: '💎 See All Plans', callback_data: 'menu:subscribe' }],
  ];
  if (includeNext) {
    rows.push([{ text: '➡️  Next Question', callback_data: 'practice:next' }]);
  }
  return { inline_keyboard: rows };
}

export function practiceSubjectKeyboard(subjects: string[], counts: Record<string, number> = {}) {
  const sorted = [...subjects].sort((a, b) => {
    if (a === 'english') return -1;
    if (b === 'english') return 1;
    return (SUBJECT_MAP[a] || a).localeCompare(SUBJECT_MAP[b] || b);
  });
  const buttons = sorted.map(s => {
    const label = SUBJECT_MAP[s] || s.charAt(0).toUpperCase() + s.slice(1);
    const count = counts[s];
    const countStr = count !== undefined ? ` (${count.toLocaleString()})` : '';
    return { text: `${SUBJECT_EMOJI[s] || '📖'} ${label}${countStr}`, callback_data: `practice:subject:${s}` };
  });
  const rows: any[][] = [];
  for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));
  rows.push([
    { text: '➕ Add / Remove Subjects', callback_data: 'practice:add_subject' },
    { text: '🔄 Change Exam Type', callback_data: 'practice:change_exam' },
  ]);
  return { inline_keyboard: rows };
}

export function practiceMultiSubjectKeyboard(allSubjects: string[], selected: string[]) {
  const sorted = [...allSubjects].sort((a, b) => {
    if (a === 'english') return -1;
    if (b === 'english') return 1;
    return (SUBJECT_MAP[a] || a).localeCompare(SUBJECT_MAP[b] || b);
  });
  const buttons = sorted.map(s => {
    const isSelected = selected.includes(s);
    return {
      text: `${isSelected ? '✅ ' : ''}${SUBJECT_EMOJI[s] || '📖'} ${SUBJECT_MAP[s] || s}`,
      callback_data: `practice:multisubject:toggle:${s}`,
    };
  });
  const rows: any[][] = [];
  for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));
  rows.push([{
    text: selected.length > 0
      ? `▶️ Start Practice (${selected.length} subject${selected.length > 1 ? 's' : ''})`
      : '⚠️ Select at least one subject',
    callback_data: 'practice:multisubject:start',
  }]);
  return { inline_keyboard: rows };
}


export function flowYearKeyboard(mode: 'practice' | 'quiz') {
  const rows: any[][] = [
    [{ text: '📅 Any Year', callback_data: `${mode}:flow_year:any` }],
  ];
  const years: number[] = [];
  for (let y = 2025; y >= 2010; y--) years.push(y);
  for (let i = 0; i < years.length; i += 4) {
    rows.push(years.slice(i, i + 4).map(y => ({
      text: `${y}`,
      callback_data: `${mode}:flow_year:${y}`,
    })));
  }
  return { inline_keyboard: rows };
}

export function quizSubjectKeyboard(subjects: string[], counts: Record<string, number> = {}) {
  const sorted = [...subjects].sort((a, b) => {
    if (a === 'english') return -1;
    if (b === 'english') return 1;
    return (SUBJECT_MAP[a] || a).localeCompare(SUBJECT_MAP[b] || b);
  });
  const buttons = sorted.map(s => {
    const label = SUBJECT_MAP[s] || s.charAt(0).toUpperCase() + s.slice(1);
    const count = counts[s];
    const countStr = count !== undefined ? ` (${count.toLocaleString()})` : '';
    return { text: `${SUBJECT_EMOJI[s] || '📖'} ${label}${countStr}`, callback_data: `quiz:subject:${s}` };
  });
  const rows: any[][] = [];
  for (let i = 0; i < buttons.length; i += 2) rows.push(buttons.slice(i, i + 2));
  rows.push([
    { text: '➕ Add / Remove Subjects', callback_data: 'practice:add_subject' },
    { text: '🔄 Change Exam Type', callback_data: 'practice:change_exam' },
  ]);
  return { inline_keyboard: rows };
}

export function topicKeyboard(topics: string[], hasDiagrams = false) {
  const rows: any[][] = [
    [{ text: '📚 All Topics', callback_data: 'practice:topic:__all__' }],
  ];
  if (hasDiagrams) {
    rows.push([{ text: '🖼 Questions with Diagram', callback_data: 'practice:topic:__diagram__' }]);
  }
  for (let i = 0; i < topics.length; i += 2) {
    rows.push(topics.slice(i, i + 2).map(t => ({
      text: t,
      callback_data: `practice:topic:${t}`,
    })));
  }
  return { inline_keyboard: rows };
}

export function subjectAvailabilityKeyboard(
  subject: string,
  availability: { examType: string; years: number[] }[],
  mode: 'quiz' | 'practice'
) {
  const rows: any[][] = [];
  for (const { examType, years } of availability) {
    for (const year of years) {
      rows.push([{ text: `${examType} — ${year}`, callback_data: `${mode}:avail:${subject}:${examType}:${year}` }]);
    }
  }
  rows.push([
    { text: '📚 Pick Another Subject', callback_data: `${mode}:pick` },
    { text: '🏠 Main Menu', callback_data: 'menu:main' },
  ]);
  return { inline_keyboard: rows };
}

export function yearPickerKeyboard(subject: string) {
  const rows: any[][] = [
    [{ text: '📅 Any Year', callback_data: `practice:start:${subject}:any` }],
  ];
  const years: number[] = [];
  for (let y = 2025; y >= 2010; y--) years.push(y);
  for (let i = 0; i < years.length; i += 4) {
    rows.push(years.slice(i, i + 4).map(y => ({
      text: `${y}`,
      callback_data: `practice:start:${subject}:${y}`,
    })));
  }
  rows.push([{ text: '← Back to Subjects', callback_data: 'practice:pick' }]);
  return { inline_keyboard: rows };
}

export function examCountdown(examType: string | null, targetYear: number | null): string | null {
  if (!targetYear) return null;
  const now = new Date();
  if (targetYear < now.getFullYear()) return null;
  let month: number, day: number;
  if (examType === 'JAMB') { month = 3; day = 15; }
  else if (examType === 'NECO') { month = 7; day = 1; }
  else { month = 5; day = 15; } // WAEC default
  const examDate = new Date(targetYear, month - 1, day);
  const daysLeft = Math.ceil((examDate.getTime() - now.getTime()) / 86400000);
  if (daysLeft <= 0) return null;
  if (daysLeft === 1) return '⏰ 1 day until your exam!';
  if (daysLeft < 7) return `⏰ ${daysLeft} days until your exam!`;
  if (daysLeft < 30) return `📅 ${Math.floor(daysLeft / 7)} week${Math.floor(daysLeft / 7) > 1 ? 's' : ''} until your exam`;
  return `📅 ~${Math.floor(daysLeft / 30)} month${Math.floor(daysLeft / 30) > 1 ? 's' : ''} until your exam`;
}

export function progressMessage(
  user: User,
  totalAttempts: number,
  accuracy: number,
  subjectCoverage: { subject: string; seen: number; total: number }[]
): string {
  const plan = user.plan === 'premium'
    ? `💎 Premium${user.plan_expires_at ? ` (until ${new Date(user.plan_expires_at).toLocaleDateString('en-NG')})` : ''}`
    : '🆓 Free';
  const countdown = examCountdown(user.exam_type || null, user.target_year || null);
  const coverageLines = subjectCoverage
    .filter(c => user.subjects?.includes(c.subject))
    .map(c => {
      const pct = Math.round((c.seen / c.total) * 100);
      const filled = Math.round(pct / 10);
      const bar = '█'.repeat(filled) + '░'.repeat(10 - filled);
      const emoji = SUBJECT_EMOJI[c.subject] || '📖';
      return `  ${emoji} ${SUBJECT_MAP[c.subject] || c.subject}\n  <code>${bar}</code> ${pct}% (${c.seen}/${c.total})`;
    }).join('\n');

  const dailyTarget = 10;
  return `⚡ <b>Your Progress</b>

🔥 Streak: ${user.streak || 0} days
📅 Today: ${user.daily_count || 0}/${dailyTarget} questions
📝 Questions: ${totalAttempts.toLocaleString()} answered
🎯 Accuracy: ${accuracy}%${countdown ? `\n${countdown}` : ''}${coverageLines ? `\n\n📈 <b>Coverage:</b>\n${coverageLines}` : ''}

💳 Plan: ${plan}`;
}

export function streakBadge(streak: number): string {
  if (streak >= 90) return '🏆 LEGEND';
  if (streak >= 60) return '🥇 EXAM READY';
  if (streak >= 30) return '🥈 MONTHLY GRINDER';
  if (streak >= 7)  return '🥉 WEEK WARRIOR';
  return '📖 IN TRAINING';
}

export function shareableProgressCard(
  user: User,
  totalAttempts: number,
  accuracy: number,
  botUsername: string,
  subjectCoverage?: { subject: string; seen: number; total: number }[]
): string {
  const streak = user.streak || 0;
  const badge = streakBadge(streak);
  const examLine = user.exam_type && user.target_year ? `🎯 ${user.exam_type} ${user.target_year}` : '';

  // Best covered subject
  let coverageLine = '';
  if (subjectCoverage && subjectCoverage.length > 0) {
    const best = subjectCoverage
      .filter(c => user.subjects?.includes(c.subject) && c.total > 0)
      .sort((a, b) => (b.seen / b.total) - (a.seen / a.total))[0];
    if (best) {
      const pct = Math.round((best.seen / best.total) * 100);
      coverageLine = `📈 ${SUBJECT_MAP[best.subject] || best.subject}: ${pct}% covered`;
    }
  }

  const link = user.referral_code
    ? `https://t.me/${botUsername}?start=ref_${user.referral_code}`
    : `https://t.me/${botUsername}`;

  const rank = getRank(totalAttempts);

  const lines = [
    badge,
    '━━━━━━━━━━━━━━━━',
    `${user.first_name} · ExamBuddie`,
    `🏅 ${rank.label}`,
    `🔥 ${streak}-day streak`,
    `✅ ${totalAttempts.toLocaleString()} questions answered`,
    `🎯 ${accuracy}% accuracy`,
    examLine,
    coverageLine,
    '',
    'Studying smarter for WAEC/JAMB/NECO 📖',
    `Join me → ${link}`,
  ].filter(Boolean);

  return lines.join('\n');
}

export function onboardingGuide(): string {
  return `🎓 <b>Here's what you can do:</b>

📚 /practice — Answer past questions one at a time
📋 /quiz — 40-question timed mock exam
🎯 /drill — Focus on a weak topic
📊 /stats — See your accuracy &amp; streaks
🏆 /leaderboard — Weekly ranking
🔗 /invite — Earn Premium by referring friends
⚙️ /settings — Update your profile

💡 <i>Practise daily to build your streak!</i>`;
}

export function formatStreakCard(streak: number, weekActivity: boolean[]): string {
  const days = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

  // Determine today's index in the week (0=Mon ... 6=Sun) using WAT (UTC+1)
  const watDay = new Date(Date.now() + 60 * 60 * 1000).getUTCDay(); // 0=Sun
  const todayIdx = watDay === 0 ? 6 : watDay - 1;

  const icons = weekActivity.map((active, i) => {
    if (active) return '🟠';
    if (i < todayIdx) return '❌'; // past day, not practiced
    return '⬜'; // today (if not yet done) or future
  });

  const streakLine = streak === 1
    ? '🔥 <b>1 day streak!</b> You\'re just getting started!'
    : streak >= 30
    ? `🔥 <b>${streak} day streak!</b> You're on fire! 🏆`
    : streak >= 7
    ? `🔥 <b>${streak} day streak!</b> Keep it going!`
    : `🔥 <b>${streak} day streak!</b>`;

  return `${streakLine}

<code>${days.join('  ')}
${icons.join('  ')}</code>`;
}
