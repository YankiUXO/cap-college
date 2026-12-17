import React, { useEffect, useState } from 'react';

export type EvalResult =
  | { ok: true; value: number; formatted: string }
  | { ok: false; error: string };

interface Token {
  type: 'num' | 'op' | 'lparen' | 'rparen' | 'fn' | 'const';
  value: string;
}

const FUNCTIONS = new Set(['sqrt', 'cos', 'acos', 'arccos', 'abs']);

function tokenizeExpression(raw: string): Token[] {
  const s = raw
    .replace(/\s+/g, '')
    .replace(/,/g, '.')
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/²/g, '^2')
    .replace(/√/g, 'sqrt');

  const tokens: Token[] = [];
  let i = 0;

  while (i < s.length) {
    const ch = s[i]!;

    // Number literal
    if (/\d/.test(ch) || (ch === '.' && /\d/.test(s[i + 1] ?? ''))) {
      let j = i;
      let dots = 0;
      while (j < s.length && (/\d/.test(s[j]!) || s[j] === '.')) {
        if (s[j] === '.') dots += 1;
        if (dots > 1) throw new Error('Nombre invalide');
        j += 1;
      }
      tokens.push({ type: 'num', value: s.slice(i, j) });
      i = j;
      continue;
    }

    // Pi symbol
    if (ch === 'π') {
      tokens.push({ type: 'const', value: 'pi' });
      i += 1;
      continue;
    }

    // Identifiers (functions or pi)
    if (/[a-zA-Z]/.test(ch)) {
      let j = i;
      while (j < s.length && /[a-zA-Z]/.test(s[j]!)) j += 1;
      const word = s.slice(i, j).toLowerCase();
      if (word === 'pi') {
        tokens.push({ type: 'const', value: 'pi' });
      } else if (FUNCTIONS.has(word)) {
        tokens.push({ type: 'fn', value: word });
      } else {
        throw new Error(`Fonction inconnue : ${word}`);
      }
      i = j;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'lparen', value: '(' });
      i += 1;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen', value: ')' });
      i += 1;
      continue;
    }
    if (ch === '+' || ch === '-' || ch === '*' || ch === '/' || ch === '^') {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }

    throw new Error(`Caractère non supporté : ${ch}`);
  }

  // Insert implicit multiplication (e.g. 2π, 2(3+4), (2)(3), 2sqrt(9))
  const withImplicit: Token[] = [];
  for (let idx = 0; idx < tokens.length; idx += 1) {
    const cur = tokens[idx]!;
    const prev = withImplicit[withImplicit.length - 1];
    if (
      prev &&
      (prev.type === 'num' || prev.type === 'const' || prev.type === 'rparen') &&
      (cur.type === 'lparen' || cur.type === 'const' || cur.type === 'fn' || cur.type === 'num')
    ) {
      withImplicit.push({ type: 'op', value: '*' });
    }
    withImplicit.push(cur);
  }

  return withImplicit;
}

export function formatFrenchNumber(value: number): string {
  if (!Number.isFinite(value)) return 'Erreur';
  const normalized = Math.abs(value) < 1e-12 ? 0 : value;
  const rounded = Number(normalized.toPrecision(10));
  const str = Number.isInteger(rounded)
    ? String(rounded)
    : String(Number(rounded.toFixed(6))).replace(/(\.\d*?[1-9])0+$/, '$1').replace(/\.0+$/, '');
  return str.replace('.', ',');
}

/**
 * Pure, zero-eval recursive-descent evaluator for collège scientific expressions.
 * Trigonometric functions operate in DEGREES (standard French 4e/3e collège mode).
 */
export function evaluateCollegeExpression(raw: string): EvalResult {
  const trimmed = (raw || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Saisis un calcul.' };
  }

  try {
    const tokens = tokenizeExpression(trimmed);
    if (tokens.length === 0) return { ok: false, error: 'Saisis un calcul.' };
    let pos = 0;

    const peek = () => tokens[pos];
    const consume = () => tokens[pos++];

    const parseAddSub = (): number => {
      let left = parseMulDiv();
      while (peek()?.type === 'op' && (peek()!.value === '+' || peek()!.value === '-')) {
        const op = consume()!.value;
        const right = parseMulDiv();
        left = op === '+' ? left + right : left - right;
      }
      return left;
    };

    const parseMulDiv = (): number => {
      let left = parseUnary();
      while (peek()?.type === 'op' && (peek()!.value === '*' || peek()!.value === '/')) {
        const op = consume()!.value;
        const right = parseUnary();
        if (op === '/') {
          if (Math.abs(right) < 1e-15) throw new Error('Division par zéro impossible');
          left /= right;
        } else {
          left *= right;
        }
      }
      return left;
    };

    const parseUnary = (): number => {
      if (peek()?.type === 'op' && (peek()!.value === '+' || peek()!.value === '-')) {
        const op = consume()!.value;
        const val = parseUnary();
        return op === '-' ? -val : val;
      }
      return parsePower();
    };

    const parsePower = (): number => {
      const base = parsePrimary();
      if (peek()?.type === 'op' && peek()!.value === '^') {
        consume();
        const exp = parseUnary();
        const res = Math.pow(base, exp);
        if (!Number.isFinite(res)) throw new Error('Résultat hors limite');
        return res;
      }
      return base;
    };

    const parsePrimary = (): number => {
      const tok = peek();
      if (!tok) throw new Error('Expression incomplète');

      if (tok.type === 'num') {
        consume();
        return Number(tok.value);
      }

      if (tok.type === 'const' && tok.value === 'pi') {
        consume();
        return Math.PI;
      }

      if (tok.type === 'fn') {
        consume();
        let arg: number;
        if (peek()?.type === 'lparen') {
          consume();
          arg = parseAddSub();
          if (peek()?.type !== 'rparen') throw new Error('Parenthèse fermante manquante');
          consume();
        } else {
          arg = parseUnary();
        }
        if (tok.value === 'sqrt') {
          if (arg < 0) throw new Error('Racine carrée d’un nombre négatif impossible');
          return Math.sqrt(arg);
        }
        if (tok.value === 'cos') {
          return Math.cos((arg * Math.PI) / 180);
        }
        if (tok.value === 'acos' || tok.value === 'arccos') {
          if (arg < -1 || arg > 1) throw new Error('arccos attend un nombre entre -1 et 1');
          return (Math.acos(arg) * 180) / Math.PI;
        }
        if (tok.value === 'abs') {
          return Math.abs(arg);
        }
      }

      if (tok.type === 'lparen') {
        consume();
        const val = parseAddSub();
        if (peek()?.type !== 'rparen') throw new Error('Parenthèse fermante manquante');
        consume();
        return val;
      }

      throw new Error('Syntaxe de calcul invalide');
    };

    const value = parseAddSub();
    if (pos < tokens.length) {
      throw new Error('Syntaxe de calcul invalide');
    }
    if (!Number.isFinite(value)) {
      throw new Error('Résultat non défini');
    }

    return { ok: true, value, formatted: formatFrenchNumber(value) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Calcul invalide',
    };
  }
}

export interface CollegeCalculatorProps {
  open: boolean;
  onClose: () => void;
  onInsertResult?: (formattedValue: string) => void;
}

interface CalcHistoryEntry {
  expr: string;
  result: string;
}

export const CollegeCalculator: React.FC<CollegeCalculatorProps> = ({
  open,
  onClose,
  onInsertResult,
}) => {
  const [expr, setExpr] = useState('');
  const [displayResult, setDisplayResult] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [history, setHistory] = useState<CalcHistoryEntry[]>([]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const append = (token: string) => {
    setErrorMsg(null);
    setExpr((prev) => `${prev}${token}`);
  };

  const handleClear = () => {
    setExpr('');
    setDisplayResult(null);
    setErrorMsg(null);
  };

  const handleBackspace = () => {
    setErrorMsg(null);
    setExpr((prev) => prev.slice(0, -1));
  };

  const handleNegate = () => {
    setErrorMsg(null);
    setExpr((prev) => {
      if (!prev) return '-';
      if (prev.startsWith('-')) return prev.slice(1);
      return `-(${prev})`;
    });
  };

  const handleEvaluate = () => {
    const res = evaluateCollegeExpression(expr);
    if (!res.ok) {
      setErrorMsg(res.error);
      setDisplayResult(null);
      return;
    }
    setErrorMsg(null);
    setDisplayResult(res.formatted);
    setHistory((prev) => [{ expr, result: res.formatted }, ...prev].slice(0, 3));
  };

  const sciButtons: { label: string; insert: string; title: string }[] = [
    { label: '√(', insert: '√(', title: 'Racine carrée' },
    { label: 'x²', insert: '²', title: 'Au carré' },
    { label: 'π', insert: 'π', title: 'Pi (3,14159...)' },
    { label: 'cos(', insert: 'cos(', title: 'Cosinus (en degrés)' },
    { label: 'arccos(', insert: 'arccos(', title: 'Angle à partir du cosinus (en degrés)' },
    { label: '10^', insert: '10^', title: 'Puissance de 10' },
  ];

  const mainButtons: { label: string; action: () => void; style?: string }[] = [
    { label: 'C', action: handleClear, style: 'bg-[var(--rose-soft)] text-[var(--rose)]' },
    { label: '(', action: () => append('(') },
    { label: ')', action: () => append(')') },
    { label: '÷', action: () => append('÷'), style: 'bg-[var(--accent-soft)] text-[var(--accent)]' },

    { label: '7', action: () => append('7') },
    { label: '8', action: () => append('8') },
    { label: '9', action: () => append('9') },
    { label: '×', action: () => append('×'), style: 'bg-[var(--accent-soft)] text-[var(--accent)]' },

    { label: '4', action: () => append('4') },
    { label: '5', action: () => append('5') },
    { label: '6', action: () => append('6') },
    { label: '−', action: () => append('−'), style: 'bg-[var(--accent-soft)] text-[var(--accent)]' },

    { label: '1', action: () => append('1') },
    { label: '2', action: () => append('2') },
    { label: '3', action: () => append('3') },
    { label: '+', action: () => append('+'), style: 'bg-[var(--accent-soft)] text-[var(--accent)]' },

    { label: '+/−', action: handleNegate },
    { label: '0', action: () => append('0') },
    { label: ',', action: () => append(',') },
    { label: '=', action: handleEvaluate, style: 'bg-[var(--accent)] text-[var(--accent-ink)]' },
  ];

  return (
    <aside
      data-testid="college-calculator"
      aria-label="Calculatrice collège intégrée"
      className="rounded-2xl border-2 border-[var(--accent)]/35 bg-[var(--surface)] shadow-lg p-3.5 space-y-3 cap-fade-in"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-sm font-extrabold text-[var(--ink)]">
            🧮 Calculatrice Collège
          </span>
          <span className="px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-[var(--indigo-soft)] text-[var(--indigo)]">
            DEG
          </span>
        </div>
        <button
          type="button"
          data-testid="college-calculator-close"
          onClick={onClose}
          className="text-xs font-bold text-[var(--muted)] hover:text-[var(--ink)] bg-transparent border-0 cursor-pointer px-1.5 py-0.5"
        >
          Fermer ✕
        </button>
      </div>

      {/* Expression input & display */}
      <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-2.5 space-y-1">
        <div className="flex items-center gap-1.5">
          <input
            type="text"
            data-testid="college-calculator-input"
            aria-label="Expression à calculer"
            value={expr}
            onChange={(e) => {
              setErrorMsg(null);
              setExpr(e.target.value);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleEvaluate();
              }
            }}
            placeholder="Ex. √(47) ou cos(34) ou 12,5 × 4,8"
            className="flex-1 bg-transparent border-0 text-right font-mono text-sm font-bold text-[var(--ink)] focus:outline-none min-w-0"
          />
          <button
            type="button"
            aria-label="Effacer le dernier caractère"
            onClick={handleBackspace}
            className="px-2 py-1 rounded-lg text-xs font-bold bg-[var(--surface)] border border-[var(--border)] text-[var(--ink-soft)] cursor-pointer"
          >
            ⌫
          </button>
        </div>

        <div className="min-h-6 flex items-center justify-between gap-2">
          {errorMsg ? (
            <span data-testid="college-calculator-error" className="text-xs font-semibold text-[var(--rose)]">
              {errorMsg}
            </span>
          ) : displayResult !== null ? (
            <>
              <span className="text-[11px] font-semibold text-[var(--muted)]">Résultat</span>
              <span
                data-testid="college-calculator-result"
                className="font-mono text-lg font-extrabold text-[var(--emerald)]"
              >
                = {displayResult}
              </span>
            </>
          ) : (
            <span className="text-[11px] text-[var(--muted)]">
              Mode degrés actif · arrondis selon la consigne
            </span>
          )}
        </div>
      </div>

      {/* Scientific 4e row */}
      <div className="grid grid-cols-6 gap-1.5">
        {sciButtons.map((b) => (
          <button
            key={b.label}
            type="button"
            title={b.title}
            onClick={() => append(b.insert)}
            className="py-1.5 px-1 rounded-lg border border-[var(--border)] bg-[var(--indigo-soft)]/60 text-[var(--indigo)] text-xs font-extrabold cursor-pointer hover:bg-[var(--indigo-soft)]"
          >
            {b.label}
          </button>
        ))}
      </div>

      {/* Main keypad */}
      <div className="grid grid-cols-4 gap-1.5">
        {mainButtons.map((b) => (
          <button
            key={b.label}
            type="button"
            data-testid={b.label === '=' ? 'college-calculator-equals' : undefined}
            onClick={b.action}
            className={`py-2 rounded-xl border border-[var(--border)] text-sm font-extrabold cursor-pointer transition-colors ${
              b.style ?? 'bg-[var(--surface-2)] text-[var(--ink)] hover:bg-[var(--surface-3)]'
            }`}
          >
            {b.label}
          </button>
        ))}
      </div>

      {/* Optional "Use result" + mini history */}
      {displayResult !== null && onInsertResult && (
        <button
          type="button"
          data-testid="college-calculator-insert"
          onClick={() => onInsertResult(displayResult)}
          className="cap-btn-soft w-full py-1.5 text-xs font-bold text-[var(--emerald)]"
        >
          Reporter « {displayResult} » dans ma réponse
        </button>
      )}

      {history.length > 0 && (
        <div className="pt-1 border-t border-[var(--border)] space-y-1">
          <div className="text-[10px] font-bold uppercase tracking-wide text-[var(--muted)]">
            Derniers calculs
          </div>
          <div className="flex flex-wrap gap-1.5">
            {history.map((h, i) => (
              <button
                key={i}
                type="button"
                onClick={() => {
                  setExpr(h.result);
                  setDisplayResult(h.result);
                }}
                className="px-2 py-0.5 rounded-full text-[11px] font-mono bg-[var(--surface-2)] border border-[var(--border)] text-[var(--ink-soft)] cursor-pointer hover:border-[var(--accent)]"
              >
                {h.expr} = <strong>{h.result}</strong>
              </button>
            ))}
          </div>
        </div>
      )}
    </aside>
  );
};
