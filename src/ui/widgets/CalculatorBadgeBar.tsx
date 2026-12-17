import React, { useEffect, useMemo, useState } from 'react';
import {
  resolveCalculatorPolicy,
  type CalculatorPolicyQuestionInput,
} from '../../engines/calculator-policy';
import { CollegeCalculator } from './CollegeCalculator';

export interface CalculatorBadgeBarProps {
  question: CalculatorPolicyQuestionInput;
  questionKey: string;
  disabled?: boolean;
  onInsertResult?: (formattedValue: string) => void;
}

export const CalculatorBadgeBar: React.FC<CalculatorBadgeBarProps> = ({
  question,
  questionKey,
  disabled = false,
  onInsertResult,
}) => {
  const policy = useMemo(() => resolveCalculatorPolicy(question), [question]);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setOpen(false);
  }, [questionKey]);

  if (policy.mode === 'hidden') return null;

  return (
    <div data-testid="calc-policy-bar" className="space-y-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        {policy.mode === 'forbidden' ? (
          <span
            data-testid="calc-policy-badge"
            data-calc-mode="forbidden"
            title={policy.reason}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-[var(--amber-soft)] text-[var(--amber)] border border-[var(--amber)]/30"
          >
            🧠 Calcul mental · Sans calculatrice
          </span>
        ) : (
          <div className="flex items-center gap-2 flex-wrap">
            <span
              data-testid="calc-policy-badge"
              data-calc-mode="allowed"
              title={policy.reason}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-[var(--emerald-soft)] text-[var(--emerald)] border border-[var(--emerald)]/30"
            >
              🧮 Calculatrice collège autorisée
            </span>
            {!disabled && (
              <button
                type="button"
                data-testid="calc-toggle-btn"
                aria-expanded={open}
                onClick={() => setOpen((v) => !v)}
                className="px-3 py-1 rounded-full text-xs font-bold bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--accent)]/35 hover:bg-[var(--accent)] hover:text-[var(--accent-ink)] cursor-pointer transition-colors"
              >
                {open ? 'Masquer la calculatrice' : 'Ouvrir la calculatrice'}
              </button>
            )}
          </div>
        )}
      </div>

      {policy.mode === 'allowed' && !disabled && (
        <CollegeCalculator
          open={open}
          onClose={() => setOpen(false)}
          onInsertResult={onInsertResult}
        />
      )}
    </div>
  );
};
