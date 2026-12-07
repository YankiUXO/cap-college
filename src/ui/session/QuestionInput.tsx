import React from 'react';
import type { CanonicalQuestion } from '../../core/types';
import { RichText } from '../components/RichText';

export interface QuestionInputProps {
  question: CanonicalQuestion;
  value: unknown;
  onChange: (nextVal: unknown) => void;
  disabled?: boolean;
}

export const QuestionInput: React.FC<QuestionInputProps> = ({
  question,
  value,
  onChange,
  disabled = false,
}) => {
  const { type } = question;

  // 1. QCM & True/False
  if (type === 'qcm' || type === 'tf') {
    const opts =
      question.opts && question.opts.length > 0
        ? question.opts
        : type === 'tf'
          ? ['Vrai', 'Faux']
          : [];
    const selectedIdx = typeof value === 'number' ? value : -1;

    return (
      <div data-testid="card-input-area" className="space-y-2.5">
        {opts.map((opt, idx) => {
          const active = selectedIdx === idx;
          return (
            <button
              key={idx}
              type="button"
              data-testid={`card-option-${idx}`}
              disabled={disabled}
              aria-pressed={active}
              onClick={() => onChange(idx)}
              className={`w-full text-left px-4 py-3 rounded-2xl border-2 text-sm sm:text-base transition-all cursor-pointer flex items-center gap-3 ${
                active
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] font-semibold text-[var(--ink)]'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-soft)] hover:border-[var(--border-strong)]'
              } disabled:opacity-70 disabled:cursor-default`}
            >
              <span
                className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                  active
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                    : 'bg-[var(--surface-2)] text-[var(--muted)]'
                }`}
              >
                {String.fromCharCode(65 + idx)}
              </span>
              <RichText html={opt} className="flex-1" />
            </button>
          );
        })}
      </div>
    );
  }

  // 2. Multi-select QCM
  if (type === 'multi') {
    const opts = question.opts ?? [];
    const selected = Array.isArray(value) ? (value as number[]) : [];

    const toggle = (idx: number) => {
      if (selected.includes(idx)) {
        onChange(selected.filter((x) => x !== idx));
      } else {
        onChange([...selected, idx].sort((a, b) => a - b));
      }
    };

    return (
      <div
        data-testid="card-input-area"
        data-multi="true"
        aria-multiselectable="true"
        className="space-y-2.5"
      >
        <p className="text-xs text-[var(--muted)] m-0">
          Plusieurs réponses peuvent être correctes.
        </p>
        {opts.map((opt, idx) => {
          const active = selected.includes(idx);
          return (
            <button
              key={idx}
              type="button"
              role="checkbox"
              aria-checked={active}
              data-testid={`card-option-${idx}`}
              disabled={disabled}
              onClick={() => toggle(idx)}
              className={`w-full text-left px-4 py-3 rounded-2xl border-2 text-sm sm:text-base transition-all cursor-pointer flex items-center gap-3 ${
                active
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] font-semibold text-[var(--ink)]'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-soft)] hover:border-[var(--border-strong)]'
              }`}
            >
              <span
                className={`w-6 h-6 rounded-md border flex items-center justify-center text-xs font-bold shrink-0 ${
                  active
                    ? 'bg-[var(--accent)] border-[var(--accent)] text-[var(--accent-ink)]'
                    : 'bg-[var(--surface-2)] border-[var(--border-strong)] text-transparent'
                }`}
              >
                ✓
              </span>
              <RichText html={opt} className="flex-1" />
            </button>
          );
        })}
      </div>
    );
  }

  // 3. Numeric input (accepts fractions, decimals, signs)
  if (type === 'num') {
    const strVal = typeof value === 'string' ? value : '';
    return (
      <div data-testid="card-input-area" className="space-y-2">
        <div className="flex items-center gap-2">
          {question.prefix && (
            <span className="text-sm font-semibold text-[var(--ink-soft)]">
              {question.prefix}
            </span>
          )}
          <input
            type="text"
            inputMode="decimal"
            data-testid="card-text-input"
            disabled={disabled}
            value={strVal}
            onChange={(e) => onChange(e.target.value)}
            placeholder={
              question.acceptFraction
                ? 'Ta réponse numérique ou fraction (ex. 3/4 ou 12,5)'
                : 'Ta réponse numérique (ex. 12,5)'
            }
            className="flex-1 rounded-2xl border-2 border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] px-4 py-3 text-base font-semibold focus:border-[var(--accent)]"
          />
          {question.unit && (
            <span className="text-sm font-bold text-[var(--muted)] px-2">{question.unit}</span>
          )}
        </div>
      </div>
    );
  }

  // 4. Match pairs (dropdown selects)
  if (type === 'match') {
    const pairs = (Array.isArray(question.items) ? question.items : []) as [string, string][];
    const choices =
      question.choices && question.choices.length > 0
        ? question.choices
        : [...new Set(pairs.map((p) => p[1]))];
    const currentMap =
      value && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<number, string>)
        : {};

    return (
      <div data-testid="card-input-area" className="space-y-2.5">
        {pairs.map(([left], idx) => (
          <div
            key={idx}
            className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3"
          >
            <RichText html={left} className="text-sm font-semibold flex-1" />
            <select
              disabled={disabled}
              value={currentMap[idx] ?? ''}
              aria-label={`Associer ${left}`}
              onChange={(e) => onChange({ ...currentMap, [idx]: e.target.value })}
              className="rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] px-3 py-2 text-sm sm:w-64"
            >
              <option value="">Choisir...</option>
              {choices.map((ch, cIdx) => (
                <option key={cIdx} value={ch}>
                  {ch}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>
    );
  }

  // 5. Order items (click-to-build ordered sequence)
  if (type === 'order') {
    const rawItems = (Array.isArray(question.items) ? question.items : []) as string[];
    const chosenIndices = Array.isArray(value) ? (value as number[]) : [];

    const addItem = (idx: number) => {
      if (chosenIndices.includes(idx)) return;
      onChange([...chosenIndices, idx]);
    };

    const removeAt = (pos: number) => {
      const copy = chosenIndices.slice();
      copy.splice(pos, 1);
      onChange(copy);
    };

    return (
      <div data-testid="card-input-area" className="space-y-3">
        {chosenIndices.length > 0 && (
          <div className="rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] p-3 space-y-1.5">
            <div className="text-xs font-bold text-[var(--accent)]">Ton ordre choisi :</div>
            <div className="flex flex-wrap gap-1.5">
              {chosenIndices.map((itemIdx, pos) => (
                <button
                  key={`${itemIdx}-${pos}`}
                  type="button"
                  disabled={disabled}
                  onClick={() => removeAt(pos)}
                  aria-pressed="true"
                  className="px-3 py-1.5 rounded-full text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] border-0 cursor-pointer"
                >
                  {pos + 1}. {rawItems[itemIdx]} ✕
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {rawItems.map((label, idx) => {
            const used = chosenIndices.includes(idx);
            if (used) return null;
            return (
              <button
                key={idx}
                type="button"
                disabled={disabled}
                aria-pressed="false"
                onClick={() => addItem(idx)}
                className="px-3.5 py-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] text-sm font-medium text-[var(--ink)] hover:border-[var(--accent)] cursor-pointer"
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  // 6. Cloze text with {{1}}, {{2}}...
  if (type === 'cloze') {
    const gapKeys = Object.keys(question.gaps ?? {});
    const gapMap =
      value && typeof value === 'object' && !Array.isArray(value)
        ? (value as Record<string, string>)
        : {};
    const template = question.text || question.prompt;
    const parts = template.split(/(\{\{\d+\}\})/g);

    return (
      <div data-testid="card-input-area" className="space-y-3">
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 text-sm sm:text-base leading-relaxed">
          {parts.map((part, idx) => {
            const m = /^\{\{(\d+)\}\}$/.exec(part);
            if (!m) {
              return <span key={idx}>{part}</span>;
            }
            const gKey = m[1]!;
            return (
              <input
                key={idx}
                type="text"
                disabled={disabled}
                value={gapMap[gKey] ?? ''}
                aria-label={`Trou ${gKey}`}
                onChange={(e) => onChange({ ...gapMap, [gKey]: e.target.value })}
                placeholder={`(${gKey})`}
                className="inline-block w-32 mx-1 px-2.5 py-1 rounded-lg border-2 border-[var(--accent)]/50 bg-[var(--surface)] text-[var(--ink)] text-sm font-semibold"
              />
            );
          })}
        </div>
        {gapKeys.length === 0 && (
          <input
            type="text"
            data-testid="card-text-input"
            disabled={disabled}
            value={gapMap['1'] ?? ''}
            onChange={(e) => onChange({ ...gapMap, '1': e.target.value })}
            placeholder="Complète la réponse..."
            className="w-full rounded-2xl border-2 border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm"
          />
        )}
      </div>
    );
  }

  // 7. Essay / open written response
  if (type === 'essay') {
    const strVal = typeof value === 'string' ? value : '';
    return (
      <div data-testid="card-input-area" className="space-y-2">
        <textarea
          data-testid="card-text-input"
          disabled={disabled}
          rows={4}
          value={strVal}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Rédige ta réponse en quelques phrases claires..."
          className="w-full rounded-2xl border-2 border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] p-3.5 text-sm leading-relaxed"
        />
      </div>
    );
  }

  // 8. Default text input
  const strVal = typeof value === 'string' ? value : '';
  return (
    <div data-testid="card-input-area" className="space-y-2">
      <input
        type="text"
        data-testid="card-text-input"
        disabled={disabled}
        value={strVal}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Écris ta réponse..."
        className="w-full rounded-2xl border-2 border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] px-4 py-3 text-base"
      />
    </div>
  );
};
