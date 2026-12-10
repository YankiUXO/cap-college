import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  normalizeText,
  resolveDisplayOrder,
  type NormalizedQuestion,
} from '../../core/grading';
import { resolveRng, shuffle } from '../../core/rng';
import { plainTitle, sanitizeRichText } from '../../core/sanitize';
import type { CanonicalQuestion, ClozeGapSpec, SvgAstNode } from '../../core/types';
import { renderSvgAst } from '../../engines/svg-builders';
import { RichText } from '../components/RichText';

export interface QuestionInputProps {
  question: CanonicalQuestion | NormalizedQuestion;
  value: unknown;
  onChange: (nextVal: unknown) => void;
  disabled?: boolean;
}

const OptionInlineContent: React.FC<{
  html: string;
  inlineFigs: Record<string, SvgAstNode> | undefined;
}> = ({ html, inlineFigs }) => {
  const reactId = useId();
  const idPrefix = useMemo(() => {
    const cleaned = reactId.replace(/[^a-zA-Z0-9_-]/g, '');
    return `opt-${cleaned || '0'}`;
  }, [reactId]);

  const hasInlineFig = Boolean(html.includes('[[FIG:') && inlineFigs);

  const safeInlineHtml = useMemo(() => {
    if (!hasInlineFig || !inlineFigs) return '';
    let figCounter = 0;
    const rendered = sanitizeRichText(html || '', inlineFigs, {
      idPrefix,
      renderFig: (ast, opts) => {
        figCounter += 1;
        const base = opts?.idPrefix || idPrefix;
        const svg = renderSvgAst(ast, { idPrefix: `${base}-${figCounter}` });
        if (!svg) return '';
        const phrasingSvg = svg
          .replace(/<div(\b[^>]*)>/gi, '<span$1>')
          .replace(/<\/div>/gi, '</span>');
        return `<span class="inline-block align-middle mx-1 cap-svg-box">${phrasingSvg}</span>`;
      },
    });
    return rendered
      .replace(/<div(\b[^>]*)>/gi, '<span$1>')
      .replace(/<\/div>/gi, '</span>')
      .replace(/<p(\b[^>]*)>/gi, '<span$1>')
      .replace(/<\/p>/gi, '</span>');
  }, [hasInlineFig, html, inlineFigs, idPrefix]);

  if (!hasInlineFig) {
    return <RichText as="span" html={html} className="flex-1" />;
  }

  return (
    <span
      className="cap-richtext-inline flex-1"
      dangerouslySetInnerHTML={{ __html: safeInlineHtml }}
    />
  );
};

function getClozeGapCue(spec: ClozeGapSpec | undefined): string {
  if (!spec) return '';
  const explicitHint = (spec as ClozeGapSpec & { hint?: string }).hint;
  if (typeof explicitHint === 'string' && explicitHint.trim()) {
    return explicitHint.trim();
  }
  if (typeof spec.entry === 'string' && spec.entry.trim()) {
    const entryNorm = normalizeText(spec.entry);
    const accepted = Array.isArray(spec.answer) ? spec.answer : [spec.answer];
    const leaksAnswer = accepted.some((a) => normalizeText(a) === entryNorm);
    if (!leaksAnswer) {
      return spec.entry.trim();
    }
  }
  return '';
}

const ClozeQuestionInput: React.FC<QuestionInputProps> = ({
  question,
  value,
  onChange,
  disabled = false,
}) => {
  const gapsSpec = question.gaps ?? {};
  const gapSpecKeys = Object.keys(gapsSpec);
  const gapMap =
    value && typeof value === 'object' && !Array.isArray(value)
      ? (value as Record<string, string>)
      : {};
  const template = question.text || question.prompt;
  const parts = useMemo(() => template.split(/(\{\{\d+\}\})/g), [template]);

  const orderedGapKeys = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const part of parts) {
      const m = /^\{\{(\d+)\}\}$/.exec(part);
      if (m && m[1] && !seen.has(m[1])) {
        seen.add(m[1]);
        out.push(m[1]);
      }
    }
    return out;
  }, [parts]);

  const wordBank = useMemo(() => {
    if (!Array.isArray(question.wordBank)) return [];
    return question.wordBank
      .map((w) => (typeof w === 'string' ? w.trim() : ''))
      .filter((w) => w.length > 0);
  }, [question.wordBank]);

  const wordBankKey = wordBank.join('\0');
  const bankChips = useMemo(() => {
    const entries = wordBank.map((word, chipIdx) => ({ chipIdx, word }));
    if (entries.length <= 1) return entries;
    const rng = resolveRng(undefined, `${question.id || question.prompt || 'cloze'}:wordbank`);
    return shuffle(entries, rng);
  }, [question.id, question.prompt, wordBankKey]);

  const [activeGapKey, setActiveGapKey] = useState<string | null>(null);
  const [dragOverGapKey, setDragOverGapKey] = useState<string | null>(null);
  const [chipByGap, setChipByGap] = useState<Record<string, number>>({});

  useEffect(() => {
    setActiveGapKey(null);
    setDragOverGapKey(null);
    setChipByGap({});
  }, [question.id, question.prompt, question.text]);

  const effectiveGapKeys = useMemo(
    () => (orderedGapKeys.length > 0 ? orderedGapKeys : gapSpecKeys),
    [orderedGapKeys, gapSpecKeys],
  );

  // Derive currently active chip assignments cleanly against gapMap so manual edits/resets release chips
  // and externally restored drafts disable already-used wordBank chips (handling duplicate words via multiset matching).
  const { usedChipIndices } = useMemo(() => {
    const used = new Set<number>();
    const claimedGaps = new Set<string>();
    for (const gKey of effectiveGapKeys) {
      const cIdx = chipByGap[gKey];
      if (
        typeof cIdx === 'number' &&
        cIdx >= 0 &&
        cIdx < wordBank.length &&
        !used.has(cIdx) &&
        (gapMap[gKey] ?? '') === wordBank[cIdx]
      ) {
        used.add(cIdx);
        claimedGaps.add(gKey);
      }
    }
    for (const gKey of effectiveGapKeys) {
      if (claimedGaps.has(gKey)) continue;
      const val = (gapMap[gKey] ?? '').trim();
      if (!val) continue;
      const matchIdx = wordBank.findIndex((w, i) => !used.has(i) && w === val);
      if (matchIdx >= 0) {
        used.add(matchIdx);
        claimedGaps.add(gKey);
      }
    }
    return { usedChipIndices: used };
  }, [chipByGap, gapMap, effectiveGapKeys, wordBank]);

  const findNextEmptyGap = (
    nextGapMap: Record<string, string>,
    afterKey: string | null,
  ): string | null => {
    if (effectiveGapKeys.length === 0) return null;
    const startIdx = afterKey ? effectiveGapKeys.indexOf(afterKey) : -1;
    for (let offset = 1; offset <= effectiveGapKeys.length; offset++) {
      const candidate = effectiveGapKeys[(startIdx + offset) % effectiveGapKeys.length]!;
      if (!(nextGapMap[candidate] ?? '').trim()) {
        return candidate;
      }
    }
    return null;
  };

  const placeWordInGap = (targetKey: string, word: string, chipIdx: number | null) => {
    if (disabled) return;
    const nextGapMap = { ...gapMap, [targetKey]: word };
    setChipByGap((prev) => {
      const next = { ...prev };
      if (chipIdx !== null) {
        // Ensure a single chip index cannot be claimed by two gaps simultaneously
        for (const [k, existingIdx] of Object.entries(next)) {
          if (existingIdx === chipIdx && k !== targetKey) {
            delete next[k];
          }
        }
        next[targetKey] = chipIdx;
      } else {
        delete next[targetKey];
      }
      return next;
    });
    onChange(nextGapMap);
    setActiveGapKey(findNextEmptyGap(nextGapMap, targetKey));
  };

  const handleChipClick = (chipIdx: number, word: string) => {
    if (disabled || usedChipIndices.has(chipIdx)) return;
    let targetKey: string | null = null;
    if (activeGapKey && effectiveGapKeys.includes(activeGapKey)) {
      targetKey = activeGapKey;
    } else {
      targetKey = effectiveGapKeys.find((k) => !(gapMap[k] ?? '').trim()) ?? null;
    }
    if (!targetKey) return;
    placeWordInGap(targetKey, word, chipIdx);
  };

  const handleClearGap = (gKey: string) => {
    if (disabled) return;
    setChipByGap((prev) => {
      if (!(gKey in prev)) return prev;
      const next = { ...prev };
      delete next[gKey];
      return next;
    });
    onChange({ ...gapMap, [gKey]: '' });
    setActiveGapKey(gKey);
  };

  const handleTypingGap = (gKey: string, nextText: string) => {
    if (disabled) return;
    setChipByGap((prev) => {
      const assigned = prev[gKey];
      if (assigned === undefined) return prev;
      if (wordBank[assigned] === nextText) return prev;
      const next = { ...prev };
      delete next[gKey];
      return next;
    });
    onChange({ ...gapMap, [gKey]: nextText });
  };

  const handleDropOnGap = (e: React.DragEvent, gKey: string) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverGapKey(null);
    if (disabled) return;

    const dt = e.dataTransfer;
    if (!dt) return;

    let resolvedWord = '';
    let resolvedChipIdx: number | null = null;

    const rawChip = dt.getData('application/x-cap-chip');
    if (rawChip) {
      try {
        const parsed = JSON.parse(rawChip) as { chipIdx?: unknown; word?: unknown };
        if (typeof parsed.word === 'string' && parsed.word.trim().length > 0) {
          resolvedWord = parsed.word.trim();
          if (
            typeof parsed.chipIdx === 'number' &&
            Number.isInteger(parsed.chipIdx) &&
            parsed.chipIdx >= 0 &&
            parsed.chipIdx < wordBank.length &&
            wordBank[parsed.chipIdx] === resolvedWord &&
            !usedChipIndices.has(parsed.chipIdx)
          ) {
            resolvedChipIdx = parsed.chipIdx;
          }
        }
      } catch {
        // Ignore malformed drag payload and fall back to text/plain
      }
    }

    if (!resolvedWord) {
      const plain = dt.getData('text/plain').trim();
      if (plain) {
        resolvedWord = plain;
        const matchingIdx = wordBank.findIndex((w, i) => w === plain && !usedChipIndices.has(i));
        if (matchingIdx >= 0) {
          resolvedChipIdx = matchingIdx;
        }
      }
    }

    if (resolvedWord) {
      placeWordInGap(gKey, resolvedWord, resolvedChipIdx);
    }
  };

  const renderGapField = (gKey: string, reactKey: string | number) => {
    const cue = getClozeGapCue(gapsSpec[gKey]);
    const currentVal = gapMap[gKey] ?? '';
    const isHighlighted = activeGapKey === gKey || dragOverGapKey === gKey;

    return (
      <span
        key={reactKey}
        className="inline-flex items-center flex-wrap gap-1 mx-1 my-0.5 align-baseline"
        onDragOver={(e) => {
          if (disabled) return;
          e.preventDefault();
          e.stopPropagation();
          if (dragOverGapKey !== gKey) setDragOverGapKey(gKey);
        }}
        onDragLeave={() => {
          setDragOverGapKey((prev) => (prev === gKey ? null : prev));
        }}
        onDrop={(e) => handleDropOnGap(e, gKey)}
      >
        <input
          type="text"
          data-testid={`cloze-gap-${gKey}`}
          disabled={disabled}
          value={currentVal}
          aria-label={`Trou ${gKey}`}
          placeholder={`(${gKey})`}
          onFocus={() => setActiveGapKey(gKey)}
          onClick={() => setActiveGapKey(gKey)}
          onChange={(e) => handleTypingGap(gKey, e.target.value)}
          className={`inline-block w-32 sm:w-36 px-2.5 py-1 rounded-lg border-2 bg-[var(--surface)] text-[var(--ink)] text-sm font-semibold transition-colors ${
            isHighlighted
              ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/25'
              : 'border-[var(--accent)]/50'
          }`}
        />
        {wordBank.length > 0 && !disabled && currentVal !== '' && (
          <button
            type="button"
            data-testid={`cloze-clear-${gKey}`}
            aria-label={`Effacer le trou ${gKey}`}
            onClick={() => handleClearGap(gKey)}
            className="inline-flex items-center justify-center w-6 h-6 rounded-full border border-[var(--border)] bg-[var(--surface)] text-xs font-bold text-[var(--muted)] hover:text-[var(--rose)] hover:border-[var(--rose)]/50 cursor-pointer"
          >
            ×
          </button>
        )}
        {cue && <span className="text-xs font-normal text-[var(--muted)]">({cue})</span>}
      </span>
    );
  };

  return (
    <div data-testid="card-input-area" className="space-y-3">
      {bankChips.length > 0 && (
        <div
          data-testid="cloze-word-bank"
          className="rounded-2xl border border-[var(--accent)]/35 bg-[var(--accent-soft)]/45 p-3 space-y-2"
        >
          <div className="text-xs font-bold text-[var(--accent)]">
            Banque de mots — clique ou glisse un mot dans un trou (ou tape directement) :
          </div>
          <div className="flex flex-wrap gap-2">
            {bankChips.map(({ chipIdx, word }) => {
              const isUsed = usedChipIndices.has(chipIdx);
              return (
                <button
                  key={chipIdx}
                  type="button"
                  data-testid={`cloze-bank-chip-${chipIdx}`}
                  disabled={disabled || isUsed}
                  aria-pressed={isUsed}
                  draggable={!disabled && !isUsed}
                  onDragStart={(e) => {
                    if (disabled || isUsed || !e.dataTransfer) return;
                    e.dataTransfer.setData(
                      'application/x-cap-chip',
                      JSON.stringify({ chipIdx, word }),
                    );
                    e.dataTransfer.setData('text/plain', word);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onClick={() => handleChipClick(chipIdx, word)}
                  className={`px-3 py-1.5 rounded-xl border text-xs sm:text-sm font-semibold transition-all ${
                    isUsed
                      ? 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--muted)] line-through opacity-55 cursor-default'
                      : 'border-[var(--accent)]/50 bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)] cursor-grab active:cursor-grabbing'
                  } disabled:cursor-default`}
                >
                  {word}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 text-sm sm:text-base leading-relaxed whitespace-pre-line">
        {parts.map((part, idx) => {
          const m = /^\{\{(\d+)\}\}$/.exec(part);
          if (!m) {
            return <span key={idx}>{part}</span>;
          }
          return renderGapField(m[1]!, idx);
        })}
      </div>

      {orderedGapKeys.length === 0 && gapSpecKeys.length > 0 && (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-3 space-y-2">
          {gapSpecKeys.map((gKey) => (
            <div key={gKey} className="flex items-center flex-wrap gap-1.5 text-sm">
              <span className="text-xs font-bold text-[var(--muted)]">#{gKey}</span>
              {renderGapField(gKey, `fallback-${gKey}`)}
            </div>
          ))}
        </div>
      )}

      {orderedGapKeys.length === 0 && gapSpecKeys.length === 0 && (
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
};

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
    const rawPerm = '_o' in question ? question._o : undefined;
    const displayOrder = resolveDisplayOrder(rawPerm, opts.length);
    const selectedOrigIdx = typeof value === 'number' ? value : -1;

    return (
      <div data-testid="card-input-area" className="space-y-2.5">
        {displayOrder.map((origIdx, displayIdx) => {
          const opt = opts[origIdx] ?? '';
          const active = selectedOrigIdx === origIdx;
          return (
            <button
              key={origIdx}
              type="button"
              data-testid={`card-option-${displayIdx}`}
              disabled={disabled}
              aria-pressed={active}
              onClick={() => onChange(origIdx)}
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
                {String.fromCharCode(65 + displayIdx)}
              </span>
              <OptionInlineContent html={opt} inlineFigs={question.inlineFigs} />
            </button>
          );
        })}
      </div>
    );
  }

  // 2. Multi-select QCM
  if (type === 'multi') {
    const opts = question.opts ?? [];
    const rawPerm = '_o' in question ? question._o : undefined;
    const displayOrder = resolveDisplayOrder(rawPerm, opts.length);
    const selected = Array.isArray(value) ? (value as number[]) : [];

    const toggle = (origIdx: number) => {
      if (selected.includes(origIdx)) {
        onChange(selected.filter((x) => x !== origIdx));
      } else {
        onChange([...selected, origIdx].sort((a, b) => a - b));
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
        {displayOrder.map((origIdx, displayIdx) => {
          const opt = opts[origIdx] ?? '';
          const active = selected.includes(origIdx);
          return (
            <button
              key={origIdx}
              type="button"
              role="checkbox"
              aria-checked={active}
              data-testid={`card-option-${displayIdx}`}
              disabled={disabled}
              onClick={() => toggle(origIdx)}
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
              <OptionInlineContent html={opt} inlineFigs={question.inlineFigs} />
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
    const preparedChoices =
      '_c' in question && Array.isArray(question._c) && question._c.length > 0
        ? question._c
        : undefined;
    const choices =
      preparedChoices ??
      (question.choices && question.choices.length > 0
        ? question.choices
        : [...new Set(pairs.map((p) => p[1]))]);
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
            <RichText
              html={left}
              inlineFigs={question.inlineFigs}
              className="text-sm font-semibold flex-1"
            />
            <select
              disabled={disabled}
              value={currentMap[idx] ?? ''}
              aria-label={`Associer ${plainTitle(left) || `élément ${idx + 1}`}`}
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

  // 5. Order items (display-order pool + click-to-toggle + undo + reset)
  if (type === 'order') {
    const rawItems = (Array.isArray(question.items) ? question.items : []) as string[];
    const displayOrder = resolveDisplayOrder(
      '_o' in question ? question._o : undefined,
      rawItems.length,
    );
    const chosenDisplayIndices: number[] = [];
    if (Array.isArray(value)) {
      const seen = new Set<number>();
      for (const rawIdx of value) {
        if (
          typeof rawIdx === 'number' &&
          Number.isInteger(rawIdx) &&
          rawIdx >= 0 &&
          rawIdx < rawItems.length &&
          !seen.has(rawIdx)
        ) {
          seen.add(rawIdx);
          chosenDisplayIndices.push(rawIdx);
        }
      }
    }

    const toggleDisplayItem = (displayIdx: number) => {
      if (disabled) return;
      if (chosenDisplayIndices.includes(displayIdx)) {
        onChange(chosenDisplayIndices.filter((x) => x !== displayIdx));
      } else {
        onChange([...chosenDisplayIndices, displayIdx]);
      }
    };

    const undoLast = () => {
      if (disabled || chosenDisplayIndices.length === 0) return;
      onChange(chosenDisplayIndices.slice(0, -1));
    };

    const resetAll = () => {
      if (disabled || chosenDisplayIndices.length === 0) return;
      onChange([]);
    };

    return (
      <div data-testid="card-input-area" className="space-y-3">
        <div data-testid="order-pool" className="flex flex-wrap gap-2">
          {displayOrder.map((origIdx, displayIdx) => {
            const rankPos = chosenDisplayIndices.indexOf(displayIdx);
            const selected = rankPos !== -1;
            return (
              <button
                key={origIdx}
                type="button"
                data-testid={`order-item-${displayIdx}`}
                disabled={disabled}
                aria-pressed={selected}
                onClick={() => toggleDisplayItem(displayIdx)}
                className={`px-3.5 py-2 rounded-xl border-2 text-sm font-medium transition-all cursor-pointer inline-flex items-center gap-2 ${
                  selected
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--ink)] font-semibold'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink)] hover:border-[var(--accent)]'
                } disabled:opacity-70 disabled:cursor-default`}
              >
                {selected && (
                  <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[var(--accent)] text-[var(--accent-ink)] text-xs font-bold shrink-0">
                    {rankPos + 1}
                  </span>
                )}
                <RichText as="span" html={rawItems[origIdx] ?? ''} />
              </button>
            );
          })}
        </div>

        {chosenDisplayIndices.length > 0 && (
          <div className="rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-bold text-[var(--accent)]">Ton ordre choisi :</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="order-undo-btn"
                  disabled={disabled}
                  onClick={undoLast}
                  className="px-2.5 py-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold text-[var(--ink-soft)] hover:border-[var(--accent)] cursor-pointer disabled:opacity-60 disabled:cursor-default"
                >
                  Annuler dernier
                </button>
                <button
                  type="button"
                  data-testid="order-reset-btn"
                  disabled={disabled}
                  onClick={resetAll}
                  className="px-2.5 py-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-semibold text-[var(--ink-soft)] hover:border-[var(--rose)] cursor-pointer disabled:opacity-60 disabled:cursor-default"
                >
                  Réinitialiser
                </button>
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {chosenDisplayIndices.map((displayIdx, pos) => {
                const origIdx = displayOrder[displayIdx] ?? displayIdx;
                return (
                  <button
                    key={`${displayIdx}-${pos}`}
                    type="button"
                    disabled={disabled}
                    onClick={() => toggleDisplayItem(displayIdx)}
                    aria-pressed="true"
                    className="px-3 py-1.5 rounded-full text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] border-0 cursor-pointer inline-flex items-center gap-1 disabled:opacity-70 disabled:cursor-default"
                  >
                    <span>{pos + 1}.</span>
                    <RichText as="span" html={rawItems[origIdx] ?? ''} />
                    <span>✕</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    );
  }

  // 6. Cloze text with {{1}}, {{2}}... (+ optional interactive wordBank)
  if (type === 'cloze') {
    return (
      <ClozeQuestionInput
        question={question}
        value={value}
        onChange={onChange}
        disabled={disabled}
      />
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
