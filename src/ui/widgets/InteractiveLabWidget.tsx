import React, { useId, useMemo, useState } from 'react';
import type { InteractiveLabDescriptor } from '../../core/types';
import { normalizeText, nrm } from '../../core/grading';
import { createRng, hashStr, sample, shuffle } from '../../core/rng';
import {
  LaboBalanceEq,
  LaboFractions,
  LaboProbasStats,
  LaboRelatifs,
  LaboSolides,
  LaboThales,
} from './labs/MathsLabs';
import {
  LaboLoisElec,
  LaboMouvement,
  LaboPhraseComplexe,
  LaboScratch,
  LaboSignaux,
} from './labs/PhysTechFrLabs';

interface InteractiveLabWidgetProps {
  descriptor: InteractiveLabDescriptor;
}

// ---------------------------------------------------------------------------
// Shared Pure Helpers (French decimal formatting, GCD, deterministic shuffle)
// ---------------------------------------------------------------------------

function fmtFr(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return '0';
  return value.toFixed(decimals).replace('.', ',');
}

function gcd(a: number, b: number): number {
  let x = Math.abs(Math.trunc(a));
  let y = Math.abs(Math.trunc(b));
  while (y !== 0) {
    const t = x % y;
    x = y;
    y = t;
  }
  return x || 1;
}

function sameSequence<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/**
 * Deterministic token shuffler that avoids both the exact target sentence order
 * and ASCII/locale alphabetical sorting (which leaks capitalized first words).
 */
export function shuffleTokensDeterministically(
  target: readonly string[],
  seedKey: string,
): string[] {
  if (target.length <= 1 || new Set(target).size <= 1) {
    return target.slice();
  }
  const asciiSorted = target.slice().sort();
  const localeSorted = target.slice().sort((a, b) => a.localeCompare(b));

  for (let attempt = 0; attempt < 24; attempt += 1) {
    const cand = shuffle(target, createRng(hashStr(`${seedKey}|${attempt}`)));
    if (sameSequence(cand, target)) continue;
    if (
      attempt < 16 &&
      target.length >= 3 &&
      (sameSequence(cand, asciiSorted) || sameSequence(cand, localeSorted))
    ) {
      continue;
    }
    if (attempt < 12 && target.length >= 3 && cand[0] === target[0]) {
      continue;
    }
    return cand;
  }

  const rotated = [...target.slice(1), target[0]!];
  if (!sameSequence(rotated, target)) return rotated;
  return target.slice().reverse();
}

/**
 * Unified React registry for all 27 interactive disciplinary lab widgets.
 * Pure React + local theme-aware inline SVG — ZERO external assets, ZERO eval, ZERO /20.
 */
export const InteractiveLabWidget: React.FC<InteractiveLabWidgetProps> = ({ descriptor }) => {
  const descriptorKey = useMemo(() => JSON.stringify(descriptor), [descriptor]);

  return (
    <div
      data-testid="interactive-lab"
      data-lab-type={descriptor.id}
      className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 space-y-3"
    >
      <React.Fragment key={descriptorKey}>
        {descriptor.id === 'labo_pythagore' && <LaboPythagore descriptor={descriptor} />}
        {descriptor.id === 'labo_affine' && <LaboAffine descriptor={descriptor} />}
        {descriptor.id === 'labo_ohm' && <LaboOhm descriptor={descriptor} />}
        {descriptor.id === 'labo_binaire' && <LaboBinaire />}
        {descriptor.id === 'labo_chimie' && <LaboChimie descriptor={descriptor} />}
        {descriptor.id === 'labo_synoptique' && <LaboSynoptique descriptor={descriptor} />}
        {descriptor.id === 'labo_schema_svt' && <LaboSchemaSvt descriptor={descriptor} />}
        {descriptor.id === 'labo_genetique' && <LaboGenetique />}
        {descriptor.id === 'labo_effort' && <LaboEffort />}
        {descriptor.id === 'labo_carte_reperes' && <LaboCarteReperes descriptor={descriptor} />}
        {descriptor.id === 'labo_frise' && <LaboFrise descriptor={descriptor} />}
        {descriptor.id === 'labo_syntaxe' && <LaboSyntaxe descriptor={descriptor} />}
        {descriptor.id === 'labo_reecriture' && <LaboReecriture descriptor={descriptor} />}
        {descriptor.id === 'labo_lang_builder' && <LaboLangBuilder descriptor={descriptor} />}
        {descriptor.id === 'labo_lang_choice' && <LaboLangChoice descriptor={descriptor} />}
        {descriptor.id === 'labo' && <LaboCircuit />}
        {descriptor.id === 'labo_relatifs' && <LaboRelatifs descriptor={descriptor} />}
        {descriptor.id === 'labo_fractions' && <LaboFractions descriptor={descriptor} />}
        {descriptor.id === 'labo_balance_eq' && <LaboBalanceEq descriptor={descriptor} />}
        {descriptor.id === 'labo_thales' && <LaboThales descriptor={descriptor} />}
        {descriptor.id === 'labo_solides' && <LaboSolides descriptor={descriptor} />}
        {descriptor.id === 'labo_probas_stats' && <LaboProbasStats descriptor={descriptor} />}
        {descriptor.id === 'labo_lois_elec' && <LaboLoisElec descriptor={descriptor} />}
        {descriptor.id === 'labo_mouvement' && <LaboMouvement descriptor={descriptor} />}
        {descriptor.id === 'labo_signaux' && <LaboSignaux descriptor={descriptor} />}
        {descriptor.id === 'labo_phrase_complexe' && <LaboPhraseComplexe descriptor={descriptor} />}
        {descriptor.id === 'labo_scratch' && <LaboScratch descriptor={descriptor} />}
      </React.Fragment>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 1. Labo Pythagore & Cosinus (Dynamic inline SVG triangle + French commas)
// ---------------------------------------------------------------------------

export interface LaboPythagoreLabel {
  x: number;
  y: number;
  anchor: 'start' | 'middle' | 'end';
}

export interface LaboPythagoreLayout {
  viewWidth: number;
  viewHeight: number;
  unit: number;
  triW: number;
  triH: number;
  c: number;
  cosAngle: number;
  angleDeg: number;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  cx: number;
  cy: number;
  sq: number;
  arcR: number;
  arcStartX: number;
  arcStartY: number;
  arcEndX: number;
  arcEndY: number;
  angleFitsInside: boolean;
  labels: {
    vertexA: LaboPythagoreLabel;
    vertexB: LaboPythagoreLabel;
    vertexC: LaboPythagoreLabel;
    edgeAB: LaboPythagoreLabel;
    edgeAC: LaboPythagoreLabel;
    edgeBC: LaboPythagoreLabel;
    angle: LaboPythagoreLabel;
  };
}

export function computeLaboPythagoreLayout(a: number, b: number): LaboPythagoreLayout {
  const rawA = typeof a === 'number' && Number.isFinite(a) ? a : 3;
  const rawB = typeof b === 'number' && Number.isFinite(b) ? b : 4;
  const safeA = Math.max(2, Math.min(12, rawA));
  const safeB = Math.max(2, Math.min(12, rawB));
  const viewWidth = 320;
  const viewHeight = 215;

  const c = Math.hypot(safeA, safeB);
  const cosAngle = safeB / c;
  const angleDeg = (Math.atan2(safeA, safeB) * 180) / Math.PI;

  const unit = Math.min(26, Math.max(11.5, 130 / Math.max(safeA, safeB)));
  const triH = safeA * unit;
  const triW = safeB * unit;

  const ax = 84;
  const ay = 170;
  const bx = 84;
  const by = ay - triH;
  const cx = ax + triW;
  const cy = ay;

  const sq = Math.min(11, triH * 0.28, triW * 0.28);
  const arcR = Math.min(18, triW * 0.42, c * unit * 0.35);
  const arcStartX = cx - arcR;
  const arcStartY = cy;
  const arcEndX = cx - arcR * cosAngle;
  const arcEndY = cy - arcR * (safeA / c);

  const midHypX = (bx + cx) / 2;
  const midHypY = (by + cy) / 2;

  const angleText = `${fmtFr(angleDeg, 1)}°`;
  const angleEstW = angleText.length * 7.2;
  const angleInX = cx - arcR - 5;
  const angleInY = cy - 9;
  const angleTopRightClearance =
    (safeB / c) * (angleInY - 10 - by) - (safeA / c) * (angleInX - bx);
  const angleFitsInside =
    angleInX - angleEstW >= ax + sq + 4 && angleTopRightClearance >= 6;

  return {
    viewWidth,
    viewHeight,
    unit,
    triW,
    triH,
    c,
    cosAngle,
    angleDeg,
    ax,
    ay,
    bx,
    by,
    cx,
    cy,
    sq,
    arcR,
    arcStartX,
    arcStartY,
    arcEndX,
    arcEndY,
    angleFitsInside,
    labels: {
      vertexA: { x: ax - 8, y: ay + 13, anchor: 'end' },
      vertexB: { x: bx, y: by - 9, anchor: 'middle' },
      vertexC: { x: cx + 7, y: cy + 13, anchor: 'start' },
      edgeAB: { x: ax - 8, y: (ay + by) / 2 + 3.5, anchor: 'end' },
      edgeAC: { x: (ax + cx) / 2, y: triW < 88 ? ay + 30 : ay + 19, anchor: 'middle' },
      edgeBC: {
        x: midHypX + 10 * (safeA / c),
        y: midHypY - 10 * (safeB / c) - 3,
        anchor: 'start',
      },
      angle: {
        x: angleFitsInside ? angleInX : cx + 10,
        y: angleFitsInside ? angleInY : cy - 6,
        anchor: angleFitsInside ? 'end' : 'start',
      },
    },
  };
}

const LaboPythagore: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_pythagore' }>;
}> = ({ descriptor }) => {
  const rawA = typeof descriptor.a === 'number' && Number.isFinite(descriptor.a) ? descriptor.a : 3;
  const rawB = typeof descriptor.b === 'number' && Number.isFinite(descriptor.b) ? descriptor.b : 4;
  const initA = Math.max(2, Math.min(12, Math.round(rawA)));
  const initB = Math.max(2, Math.min(12, Math.round(rawB)));
  const [a, setA] = useState(initA);
  const [b, setB] = useState(initB);

  const sumSq = a * a + b * b;
  const layout = computeLaboPythagoreLayout(a, b);
  const {
    viewWidth,
    viewHeight,
    c,
    cosAngle,
    angleDeg,
    ax,
    ay,
    bx,
    by,
    cx,
    cy,
    sq,
    arcR,
    arcStartX,
    arcStartY,
    arcEndX,
    arcEndY,
    labels,
  } = layout;
  const isCosMode = descriptor.mode === 'cos' || descriptor.mode === 'trigo';

  return (
    <div className="space-y-3">
      <div className="text-xs font-bold uppercase tracking-wide text-[var(--accent)]">
        Labo interactif — Triangle rectangle ({isCosMode ? 'Cosinus' : 'Pythagore'})
      </div>

      <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-2">
        <svg
          viewBox={`0 0 ${viewWidth} ${viewHeight}`}
          role="img"
          aria-label="Triangle rectangle ABC dynamique"
          className="w-full h-auto max-w-full block"
        >
          <rect x="0" y="0" width={viewWidth} height={viewHeight} rx="10" fill="var(--surface)" />

          {/* Dynamic right triangle ABC */}
          <polygon
            points={`${ax},${ay} ${bx},${by} ${cx},${cy}`}
            fill="var(--accent-soft)"
            stroke="var(--accent)"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />

          {/* Right-angle square at A */}
          <path
            d={`M ${ax} ${ay - sq} L ${ax + sq} ${ay - sq} L ${ax + sq} ${ay}`}
            fill="none"
            stroke="var(--ink-soft)"
            strokeWidth="1.6"
          />

          {/* Cosinus / Trigo highlighted sides */}
          {isCosMode && (
            <>
              <line
                x1={ax}
                y1={ay}
                x2={cx}
                y2={cy}
                stroke="var(--emerald)"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
              <line
                x1={bx}
                y1={by}
                x2={cx}
                y2={cy}
                stroke="var(--rose)"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
            </>
          )}

          {/* Angle arc at C */}
          <path
            d={`M ${arcStartX} ${arcStartY} A ${arcR} ${arcR} 0 0 1 ${arcEndX} ${arcEndY}`}
            fill="none"
            stroke="var(--amber)"
            strokeWidth="2.2"
          />
          <text
            data-label="angle-c"
            x={labels.angle.x}
            y={labels.angle.y}
            textAnchor={labels.angle.anchor}
            fontSize="10"
            fontWeight="700"
            fill="var(--amber)"
          >
            {fmtFr(angleDeg, 1)}°
          </text>

          {/* Vertices */}
          <text
            data-label="vertex-a"
            x={labels.vertexA.x}
            y={labels.vertexA.y}
            textAnchor={labels.vertexA.anchor}
            fontSize="12"
            fontWeight="700"
            fill="var(--ink)"
          >
            A
          </text>
          <text
            data-label="vertex-b"
            x={labels.vertexB.x}
            y={labels.vertexB.y}
            textAnchor={labels.vertexB.anchor}
            fontSize="12"
            fontWeight="700"
            fill="var(--ink)"
          >
            B
          </text>
          <text
            data-label="vertex-c"
            x={labels.vertexC.x}
            y={labels.vertexC.y}
            textAnchor={labels.vertexC.anchor}
            fontSize="12"
            fontWeight="700"
            fill="var(--ink)"
          >
            C
          </text>

          {/* Edge labels */}
          <text
            data-label="edge-ab"
            x={labels.edgeAB.x}
            y={labels.edgeAB.y}
            textAnchor={labels.edgeAB.anchor}
            fontSize="10"
            fontWeight="600"
            fill="var(--ink-soft)"
          >
            AB = {a} cm
          </text>
          <text
            data-label="edge-ac"
            x={labels.edgeAC.x}
            y={labels.edgeAC.y}
            textAnchor={labels.edgeAC.anchor}
            fontSize="10"
            fontWeight="700"
            fill={isCosMode ? 'var(--emerald)' : 'var(--ink-soft)'}
          >
            AC = {b} cm
          </text>
          <text
            data-label="edge-bc"
            x={labels.edgeBC.x}
            y={labels.edgeBC.y}
            textAnchor={labels.edgeBC.anchor}
            fontSize="10"
            fontWeight="700"
            fill={isCosMode ? 'var(--rose)' : 'var(--accent)'}
          >
            BC {Number.isInteger(c) ? '=' : '≈'} {fmtFr(c, 2)} cm
          </text>

          {/* Compact legend in cosinus mode */}
          {isCosMode && (
            <g>
              <circle cx="204" cy="15" r="4" fill="var(--emerald)" />
              <text x="212" y="18" fontSize="9.5" fontWeight="600" fill="var(--ink-soft)">
                Adjacent (AC)
              </text>
              <circle cx="204" cy="31" r="4" fill="var(--rose)" />
              <text x="212" y="34" fontSize="9.5" fontWeight="600" fill="var(--ink-soft)">
                Hypoténuse (BC)
              </text>
            </g>
          )}
        </svg>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
        <label className="block">
          <span>
            Côté AB = <strong>{a} cm</strong>
          </span>
          <input
            type="range"
            min={2}
            max={12}
            step={1}
            value={a}
            onChange={(e) => setA(Number(e.target.value))}
            className="w-full"
          />
        </label>
        <label className="block">
          <span>
            Côté AC = <strong>{b} cm</strong>
          </span>
          <input
            type="range"
            min={2}
            max={12}
            step={1}
            value={b}
            onChange={(e) => setB(Number(e.target.value))}
            className="w-full"
          />
        </label>
      </div>

      <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-sm space-y-1">
        <div>
          BC² = {a}² + {b}² = {a * a} + {b * b} = <strong>{sumSq}</strong>
        </div>
        <div>
          Hypoténuse BC = √{sumSq}{' '}
          {Number.isInteger(c) ? (
            <>
              = <strong>{fmtFr(c, 2)} cm</strong> (exact)
            </>
          ) : (
            <>
              ≈ <strong>{fmtFr(c, 2)} cm</strong>
            </>
          )}
        </div>
        <div>
          cos(Ĉ) = AC / BC = {b} / {fmtFr(c, 2)} ≈ <strong>{fmtFr(cosAngle, 3)}</strong> (angle Ĉ ≈{' '}
          <strong>{fmtFr(angleDeg, 1)}°</strong>)
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 2. Labo Fonction affine / proportionnalité (Dynamic Cartesian SVG)
// ---------------------------------------------------------------------------

const LaboAffine: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_affine' }>;
}> = ({ descriptor }) => {
  const clipId = useId();
  const [a, setA] = useState(Math.max(-5, Math.min(5, Math.round(descriptor.a ?? 2))));
  const [b, setB] = useState(
    descriptor.mode === 'prop' ? 0 : Math.max(-5, Math.min(5, Math.round(descriptor.b ?? 1))),
  );
  const [x, setX] = useState(3);
  const y = a * x + b;

  const px = (u: number) => 150 + u * 20;
  const py = (v: number) => 105 - v * 15;
  const yLeft = a * -6 + b;
  const yRight = a * 6 + b;
  const inWindow = Math.abs(y) <= 6;
  const formulaLabel =
    b === 0 ? `f(x) = ${a}x` : b > 0 ? `f(x) = ${a}x + ${b}` : `f(x) = ${a}x − ${Math.abs(b)}`;

  const ticks = [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6];

  return (
    <div className="space-y-3">
      <div className="text-xs font-bold uppercase tracking-wide text-[var(--accent)]">
        Labo interactif — Fonction {descriptor.mode === 'prop' ? 'linéaire' : 'affine'} {formulaLabel}
      </div>

      <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-2">
        <svg
          viewBox="0 0 300 210"
          role="img"
          aria-label="Représentation graphique dans un repère orthogonal"
          className="w-full h-auto max-w-full block"
        >
          <defs>
            <clipPath id={clipId}>
              <rect x="30" y="15" width="240" height="180" />
            </clipPath>
          </defs>

          <rect x="30" y="15" width="240" height="180" fill="var(--surface)" stroke="var(--border)" />

          {/* Gridlines */}
          {ticks.map((t) => (
            <g key={t}>
              <line
                x1={px(t)}
                y1={15}
                x2={px(t)}
                y2={195}
                stroke="var(--border)"
                strokeWidth={t === 0 ? 0 : 0.8}
              />
              <line
                x1={30}
                y1={py(t)}
                x2={270}
                y2={py(t)}
                stroke="var(--border)"
                strokeWidth={t === 0 ? 0 : 0.8}
              />
            </g>
          ))}

          {/* Coordinate axes */}
          <line x1="30" y1="105" x2="274" y2="105" stroke="var(--ink-soft)" strokeWidth="1.6" />
          <line x1="150" y1="195" x2="150" y2="11" stroke="var(--ink-soft)" strokeWidth="1.6" />
          <text x="275" y="108" fontSize="10" fontWeight="700" fill="var(--ink-soft)">
            x
          </text>
          <text x="155" y="16" fontSize="10" fontWeight="700" fill="var(--ink-soft)">
            y
          </text>
          <text x="142" y="116" fontSize="9" fill="var(--muted)">
            0
          </text>
          <text x={px(2) - 3} y="116" fontSize="8.5" fill="var(--muted)">
            2
          </text>
          <text x={px(-2) - 6} y="116" fontSize="8.5" fill="var(--muted)">
            −2
          </text>
          <text x="139" y={py(2) + 3} fontSize="8.5" fill="var(--muted)">
            2
          </text>
          <text x="135" y={py(-2) + 3} fontSize="8.5" fill="var(--muted)">
            −2
          </text>

          {/* Clipped affine line */}
          <g clipPath={`url(#${clipId})`}>
            <line
              x1={px(-6)}
              y1={py(yLeft)}
              x2={px(6)}
              y2={py(yRight)}
              stroke="var(--accent)"
              strokeWidth="2.6"
              strokeLinecap="round"
            />
          </g>

          {/* y-intercept (0, b) */}
          {Math.abs(b) <= 6 && (
            <circle
              cx={px(0)}
              cy={py(b)}
              r="4.5"
              fill="var(--amber)"
              stroke="var(--surface)"
              strokeWidth="1.5"
            />
          )}

          {/* Active point (x, y) */}
          {inWindow ? (
            <g>
              <line
                x1={px(x)}
                y1={py(0)}
                x2={px(x)}
                y2={py(y)}
                stroke="var(--rose)"
                strokeWidth="1.2"
                strokeDasharray="3 3"
              />
              <line
                x1={px(0)}
                y1={py(y)}
                x2={px(x)}
                y2={py(y)}
                stroke="var(--rose)"
                strokeWidth="1.2"
                strokeDasharray="3 3"
              />
              <circle
                cx={px(x)}
                cy={py(y)}
                r="5"
                fill="var(--rose)"
                stroke="var(--surface)"
                strokeWidth="1.5"
              />
              <text
                x={Math.min(258, Math.max(36, px(x) + 7))}
                y={Math.max(26, py(y) - 6)}
                fontSize="9.5"
                fontWeight="700"
                fill="var(--rose)"
              >
                ({x} ; {y})
              </text>
            </g>
          ) : (
            <g>
              <rect
                x="56"
                y="174"
                width="188"
                height="18"
                rx="6"
                fill="var(--amber-soft)"
                stroke="var(--amber)"
                strokeWidth="1"
              />
              <text
                x="150"
                y="186"
                textAnchor="middle"
                fontSize="9"
                fontWeight="700"
                fill="var(--amber)"
              >
                Point hors fenêtre graphique
              </text>
            </g>
          )}
        </svg>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
        <label>
          Pente a = <strong>{a}</strong>
          <input
            type="range"
            min={-5}
            max={5}
            value={a}
            onChange={(e) => setA(Number(e.target.value))}
            className="w-full"
          />
        </label>
        {descriptor.mode !== 'prop' && (
          <label>
            Ordonnée b = <strong>{b}</strong>
            <input
              type="range"
              min={-5}
              max={5}
              value={b}
              onChange={(e) => setB(Number(e.target.value))}
              className="w-full"
            />
          </label>
        )}
        <label>
          Valeur x = <strong>{x}</strong>
          <input
            type="range"
            min={-5}
            max={5}
            value={x}
            onChange={(e) => setX(Number(e.target.value))}
            className="w-full"
          />
        </label>
      </div>

      <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-sm space-y-1">
        <div>
          Image : f({x}) = {a} × ({x}) {b >= 0 ? `+ ${b}` : `− ${Math.abs(b)}`} = <strong>{y}</strong>
        </div>
        {!inWindow && (
          <div className="text-xs text-[var(--amber)] font-semibold">
            Point ({x} ; {y}) hors fenêtre graphique (axe des ordonnées affiché de −6 à 6).
          </div>
        )}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 3. Labo Loi d'Ohm / Puissance (Circuit + U=f(I) dual-panel inline SVG)
// ---------------------------------------------------------------------------

const LaboOhm: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_ohm' }>;
}> = ({ descriptor }) => {
  const [u, setU] = useState(12);
  const [r, setR] = useState(100);
  const i = u / Math.max(1, r);
  const iMa = i * 1000;
  const p = u * i;

  // Dynamic characteristic scale so full U=24 V line fits cleanly inside plot
  const iAt24Ma = (24 / Math.max(10, r)) * 1000;
  const iMaxMa = Math.max(250, Math.ceil(iAt24Ma / 50) * 50);
  const gx = (ma: number) => 66 + (Math.max(0, Math.min(iMaxMa, ma)) / iMaxMa) * 350;
  const gy = (volts: number) => 170 - (Math.max(0, Math.min(24, volts)) / 24) * 130;

  return (
    <div className="space-y-3">
      <div className="text-xs font-bold uppercase tracking-wide text-[var(--accent)]">
        Labo interactif — Loi d&apos;Ohm (U = R × I{descriptor.mode === 'power' ? ' & P = U × I' : ''})
      </div>

      <div className="space-y-3">
        {/* Panel 1 (stacked top): Circuit schematic */}
        <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-2.5">
          <svg
            viewBox="0 0 460 190"
            role="img"
            aria-label="Montage électrique : ampèremètre en série et voltmètre en dérivation"
            className="w-full h-auto max-w-full block"
          >
            <rect x="0" y="0" width="460" height="190" rx="10" fill="var(--surface-2)" />
            <text x="230" y="22" textAnchor="middle" fontSize="13" fontWeight="700" fill="var(--muted)">
              Montage expérimental (A en série · V en dérivation aux bornes de R)
            </text>

            {/* Main series loop */}
            <rect
              x="76"
              y="48"
              width="210"
              height="114"
              fill="none"
              stroke="var(--ink-soft)"
              strokeWidth="2.4"
            />

            {/* Current arrow I */}
            <path d="M 122 42 L 134 48 L 122 54" fill="none" stroke="var(--accent)" strokeWidth="2.4" />
            <text x="128" y="37" textAnchor="middle" fontSize="12.5" fontWeight="800" fill="var(--accent)">
              I
            </text>

            {/* Generator G */}
            <circle cx="76" cy="105" r="20" fill="var(--surface)" stroke="var(--accent)" strokeWidth="2.4" />
            <text x="76" y="109" textAnchor="middle" fontSize="14" fontWeight="800" fill="var(--accent)">
              G
            </text>
            <text x="46" y="109" textAnchor="end" fontSize="12.5" fontWeight="700" fill="var(--ink)">
              {u} V
            </text>

            {/* Ammeter A */}
            <circle cx="185" cy="48" r="16" fill="var(--surface)" stroke="var(--emerald)" strokeWidth="2.4" />
            <text x="185" y="53" textAnchor="middle" fontSize="13" fontWeight="800" fill="var(--emerald)">
              A
            </text>
            <text x="185" y="80" textAnchor="middle" fontSize="12" fontWeight="700" fill="var(--emerald)">
              {Math.round(iMa)} mA
            </text>

            {/* Resistor R */}
            <rect
              x="270"
              y="76"
              width="32"
              height="58"
              rx="4"
              fill="var(--amber-soft)"
              stroke="var(--amber)"
              strokeWidth="2.4"
            />
            <text x="286" y="110" textAnchor="middle" fontSize="14" fontWeight="800" fill="var(--amber)">
              R
            </text>
            <text x="181" y="152" textAnchor="middle" fontSize="12.5" fontWeight="700" fill="var(--ink)">
              R = {r} Ω
            </text>

            {/* Voltmeter V in parallel across R */}
            <path
              d="M 286 64 L 380 64 L 380 146 L 286 146"
              fill="none"
              stroke="var(--indigo)"
              strokeWidth="2.2"
              strokeDasharray="4 3"
            />
            <circle cx="380" cy="105" r="17" fill="var(--surface)" stroke="var(--indigo)" strokeWidth="2.4" />
            <text x="380" y="110" textAnchor="middle" fontSize="13" fontWeight="800" fill="var(--indigo)">
              V
            </text>
            <text x="405" y="109" textAnchor="start" fontSize="12.5" fontWeight="700" fill="var(--indigo)">
              {u} V
            </text>
          </svg>
        </div>

        {/* Panel 2 (stacked bottom): Characteristic U = f(I) */}
        <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-2.5">
          <svg
            viewBox="0 0 460 210"
            role="img"
            aria-label="Graphique de la caractéristique U en fonction de I"
            className="w-full h-auto max-w-full block"
          >
            <rect x="0" y="0" width="460" height="210" rx="10" fill="var(--surface-2)" />
            <text x="230" y="22" textAnchor="middle" fontSize="13" fontWeight="700" fill="var(--muted)">
              Caractéristique U = f(I) — droite passant par l&apos;origine (proportionnalité)
            </text>

            {/* Axes */}
            <line x1="66" y1="170" x2="424" y2="170" stroke="var(--ink-soft)" strokeWidth="2" />
            <line x1="66" y1="170" x2="66" y2="36" stroke="var(--ink-soft)" strokeWidth="2" />
            <text x="424" y="194" textAnchor="end" fontSize="12" fontWeight="700" fill="var(--muted)">
              I max ({iMaxMa} mA)
            </text>
            <text x="58" y="45" textAnchor="end" fontSize="12" fontWeight="700" fill="var(--muted)">
              24 V
            </text>
            <text x="58" y="174" textAnchor="end" fontSize="12" fontWeight="700" fill="var(--muted)">
              0
            </text>

            {/* Proportional line U = R * I */}
            <line
              x1={gx(0)}
              y1={gy(0)}
              x2={gx(iAt24Ma)}
              y2={gy(24)}
              stroke="var(--accent)"
              strokeWidth="3"
              strokeLinecap="round"
            />

            {/* Active operating point */}
            <line
              x1={gx(iMa)}
              y1={gy(0)}
              x2={gx(iMa)}
              y2={gy(u)}
              stroke="var(--rose)"
              strokeWidth="1.6"
              strokeDasharray="4 3"
            />
            <line
              x1={gx(0)}
              y1={gy(u)}
              x2={gx(iMa)}
              y2={gy(u)}
              stroke="var(--rose)"
              strokeWidth="1.6"
              strokeDasharray="4 3"
            />
            <circle
              cx={gx(iMa)}
              cy={gy(u)}
              r="6"
              fill="var(--rose)"
              stroke="var(--surface)"
              strokeWidth="2"
            />
            <text
              x={Math.min(340, gx(iMa) + 10)}
              y={Math.max(52, gy(u) - 10)}
              fontSize="12.5"
              fontWeight="800"
              fill="var(--rose)"
            >
              ({Math.round(iMa)} mA ; {u} V)
            </text>
          </svg>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
        <label>
          Tension U = <strong>{u} V</strong>
          <input
            type="range"
            min={1}
            max={24}
            value={u}
            onChange={(e) => setU(Number(e.target.value))}
            className="w-full"
          />
        </label>
        <label>
          Résistance R = <strong>{r} Ω</strong>
          <input
            type="range"
            min={10}
            max={500}
            step={10}
            value={r}
            onChange={(e) => setR(Number(e.target.value))}
            className="w-full"
          />
        </label>
      </div>

      <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-sm flex flex-wrap gap-4">
        <span>
          Intensité I = U / R = <strong>{fmtFr(i, 3)} A</strong> ({Math.round(iMa)} mA)
        </span>
        <span>
          Puissance P = U × I = <strong>{fmtFr(p, 2)} W</strong>
        </span>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 4. Labo Binaire (8 bits — mobile-safe min-w-0 px-0.5)
// ---------------------------------------------------------------------------

const BINARY_PRESETS: readonly { label: string; value: number }[] = [
  { label: '0', value: 0 },
  { label: '42 (Réponse)', value: 42 },
  { label: "65 ('A' ASCII)", value: 65 },
  { label: '192 (1er octet IPv4)', value: 192 },
  { label: '255 (Max)', value: 255 },
];

const LaboBinaire: React.FC = () => {
  const [tab, setTab] = useState<'octet' | 'debit'>('octet');
  const [bits, setBits] = useState<number[]>([0, 0, 1, 0, 1, 0, 1, 0]);
  const [sizeMo, setSizeMo] = useState<number>(50);
  const [speedMbps, setSpeedMbps] = useState<number>(40);

  const decimal = bits.reduce((acc, b, idx) => acc + b * 2 ** (7 - idx), 0);
  const activeWeights = bits
    .map((b, idx) => (b ? 2 ** (7 - idx) : null))
    .filter((w): w is number => w !== null);
  const asciiChar = decimal >= 32 && decimal <= 126 ? String.fromCharCode(decimal) : null;

  const setByteValue = (val: number) => {
    const clamped = Math.max(0, Math.min(255, Math.round(val)));
    const next = Array.from({ length: 8 }, (_, idx) => ((clamped >> (7 - idx)) & 1 ? 1 : 0));
    setBits(next);
  };

  const toggleBit = (idx: number) =>
    setBits((prev) => prev.map((v, i) => (i === idx ? (v ? 0 : 1) : v)));

  const sizeMbits = sizeMo * 8;
  const speedMoPerSec = speedMbps / 8;
  const durationSec = speedMbps > 0 ? sizeMbits / speedMbps : 0;

  return (
    <div data-testid="labo-binaire" className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="text-xs font-bold uppercase tracking-wide text-[var(--accent)]">
          Labo interactif — Bits, Octets, IPv4 &amp; Débit
        </div>
        <div className="flex gap-1.5">
          <button
            type="button"
            aria-pressed={tab === 'octet'}
            onClick={() => setTab('octet')}
            className={`px-2.5 py-1 rounded-full text-xs font-bold border cursor-pointer ${
              tab === 'octet'
                ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)]'
            }`}
          >
            ⚡ Bit → Octet → IPv4/ASCII
          </button>
          <button
            type="button"
            aria-pressed={tab === 'debit'}
            onClick={() => setTab('debit')}
            className={`px-2.5 py-1 rounded-full text-xs font-bold border cursor-pointer ${
              tab === 'debit'
                ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)]'
            }`}
          >
            🚀 Débit : Mbit/s ↔ Mo/s
          </button>
        </div>
      </div>

      {tab === 'octet' ? (
        <div className="space-y-3">
          <div className="grid grid-cols-8 gap-1">
            {bits.map((bit, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => toggleBit(idx)}
                aria-label={`Bit poids ${2 ** (7 - idx)} (${bit ? 'allumé 1' : 'éteint 0'})`}
                className={`min-w-0 px-0.5 py-2 rounded-xl border text-center cursor-pointer transition-colors ${
                  bit
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)] font-extrabold'
                    : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)] font-semibold'
                }`}
              >
                <div className="text-sm sm:text-base">{bit}</div>
                <div className="text-[10px] opacity-80">{2 ** (7 - idx)}</div>
              </button>
            ))}
          </div>

          <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 space-y-2 text-xs sm:text-sm">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span>
                Décomposition :{' '}
                <strong>
                  {activeWeights.length > 0 ? `${activeWeights.join(' + ')} = ${decimal}` : '0'}
                </strong>
              </span>
              <span>
                Binaire : <strong className="font-mono">{bits.join('')}</strong> · Hexa :{' '}
                <strong className="font-mono">
                  0x{decimal.toString(16).toUpperCase().padStart(2, '0')}
                </strong>
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
              <div className="rounded-lg bg-[var(--surface-2)] border border-[var(--border)] px-2.5 py-1.5 text-xs">
                <span className="text-[var(--muted)]">Texte ASCII : </span>
                <strong className="text-[var(--ink)]">
                  {asciiChar ? `'${asciiChar}' (code ${decimal})` : `Contrôle (${decimal})`}
                </strong>
              </div>
              <div className="rounded-lg bg-[var(--surface-2)] border border-[var(--border)] px-2.5 py-1.5 text-xs flex items-center gap-2">
                <span
                  aria-hidden="true"
                  className="inline-block w-4 h-4 rounded border border-[var(--border)] shrink-0"
                  style={{ backgroundColor: `rgb(${decimal},${decimal},${decimal})` }}
                />
                <span>
                  Niveau de gris RVB : <strong>{decimal}/255</strong>
                </span>
              </div>
              <div className="rounded-lg bg-[var(--emerald-soft)] text-[var(--emerald)] px-2.5 py-1.5 text-xs font-bold">
                IPv4 : {decimal} ∈ [0..255] (1 octet valide)
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-semibold text-[var(--muted)]">Exemples rapides :</span>
            {BINARY_PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => setByteValue(p.value)}
                className={`px-2.5 py-1 rounded-full text-xs font-semibold border cursor-pointer ${
                  decimal === p.value
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]'
                    : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)] hover:border-[var(--accent)]'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-3 rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3.5 text-xs sm:text-sm">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="space-y-1">
              <span>
                Taille du fichier : <strong>{sizeMo} Mo</strong> ({sizeMbits} Mbits)
              </span>
              <input
                type="range"
                min={5}
                max={500}
                step={5}
                value={sizeMo}
                onChange={(e) => setSizeMo(Number(e.target.value))}
                className="w-full"
              />
            </label>
            <label className="space-y-1">
              <span>
                Débit connexion : <strong>{speedMbps} Mbit/s</strong> (={' '}
                {speedMoPerSec.toFixed(1).replace('.', ',')} Mo/s)
              </span>
              <input
                type="range"
                min={8}
                max={400}
                step={8}
                value={speedMbps}
                onChange={(e) => setSpeedMbps(Number(e.target.value))}
                className="w-full"
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {[
              { label: 'ADSL (16 Mbit/s)', mbps: 16 },
              { label: '4G (40 Mbit/s)', mbps: 40 },
              { label: 'Fibre (400 Mbit/s)', mbps: 400 },
            ].map((conn) => (
              <button
                key={conn.label}
                type="button"
                onClick={() => setSpeedMbps(conn.mbps)}
                className={`px-2.5 py-1 rounded-full text-xs font-semibold border cursor-pointer ${
                  speedMbps === conn.mbps
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]'
                    : 'bg-[var(--surface-2)] text-[var(--ink-soft)] border-[var(--border)]'
                }`}
              >
                {conn.label}
              </button>
            ))}
          </div>

          <div className="rounded-lg bg-[var(--surface-2)] border border-[var(--border)] p-3 space-y-1">
            <div>
              <strong>Étape 1 (octets → bits) :</strong> {sizeMo} Mo × 8 ={' '}
              <strong>{sizeMbits} Mbits</strong>
            </div>
            <div>
              <strong>Étape 2 (débit réel en Mo/s) :</strong> {speedMbps} Mbit/s ÷ 8 ={' '}
              <strong>{speedMoPerSec.toFixed(1).replace('.', ',')} Mo/s</strong>
            </div>
            <div className="text-[var(--emerald)] font-extrabold pt-0.5">
              ⏱ Durée de téléchargement : {sizeMbits} ÷ {speedMbps} ={' '}
              {durationSec.toFixed(1).replace('.', ',')} secondes
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// 5. Labo Chimie (F25 Equation Balancer in tab='eq' — ZERO pH slider/text!)
// ---------------------------------------------------------------------------

interface ChemSpecies {
  formula: string;
  name: string;
  atoms: Partial<Record<'C' | 'H' | 'O' | 'Fe', number>>;
}

interface ChemEquationDef {
  id: 'methane' | 'carbone' | 'eau' | 'propane' | 'fer_acide';
  label: string;
  reactants: ChemSpecies[];
  products: ChemSpecies[];
  initial: number[];
  atomsOrder: ('C' | 'H' | 'O' | 'Fe')[];
  hint: string;
}

const CHEM_EQUATIONS: Record<ChemEquationDef['id'], ChemEquationDef> = {
  methane: {
    id: 'methane',
    label: 'Combustion du méthane',
    reactants: [
      { formula: 'CH₄', name: 'Méthane', atoms: { C: 1, H: 4 } },
      { formula: 'O₂', name: 'Dioxygène', atoms: { O: 2 } },
    ],
    products: [
      { formula: 'CO₂', name: 'Dioxyde de carbone', atoms: { C: 1, O: 2 } },
      { formula: 'H₂O', name: 'Eau', atoms: { H: 2, O: 1 } },
    ],
    initial: [1, 1, 1, 1],
    atomsOrder: ['C', 'H', 'O'],
    hint: 'Commence par C (déjà 1), équilibre H en plaçant 2 devant H₂O (4 H), puis compte O à droite (2 + 2 = 4 O → 2 devant O₂).',
  },
  carbone: {
    id: 'carbone',
    label: 'Combustion du carbone',
    reactants: [
      { formula: 'C', name: 'Carbone', atoms: { C: 1 } },
      { formula: 'O₂', name: 'Dioxygène', atoms: { O: 2 } },
    ],
    products: [{ formula: 'CO₂', name: 'Dioxyde de carbone', atoms: { C: 1, O: 2 } }],
    initial: [2, 1, 1],
    atomsOrder: ['C', 'O'],
    hint: 'Une molécule de CO₂ contient 1 atome de carbone et 2 atomes d’oxygène : les coefficients minimaux sont 1, 1, 1.',
  },
  eau: {
    id: 'eau',
    label: 'Synthèse de l’eau',
    reactants: [
      { formula: 'H₂', name: 'Dihydrogène', atoms: { H: 2 } },
      { formula: 'O₂', name: 'Dioxygène', atoms: { O: 2 } },
    ],
    products: [{ formula: 'H₂O', name: 'Eau', atoms: { H: 2, O: 1 } }],
    initial: [1, 1, 1],
    atomsOrder: ['H', 'O'],
    hint: 'Il y a 2 O dans O₂ : place 2 devant H₂O (soit 4 H et 2 O), puis 2 devant H₂ pour obtenir 4 H à gauche.',
  },
  propane: {
    id: 'propane',
    label: 'Combustion du propane',
    reactants: [
      { formula: 'C₃H₈', name: 'Propane', atoms: { C: 3, H: 8 } },
      { formula: 'O₂', name: 'Dioxygène', atoms: { O: 2 } },
    ],
    products: [
      { formula: 'CO₂', name: 'Dioxyde de carbone', atoms: { C: 1, O: 2 } },
      { formula: 'H₂O', name: 'Eau', atoms: { H: 2, O: 1 } },
    ],
    initial: [1, 1, 1, 1],
    atomsOrder: ['C', 'H', 'O'],
    hint: '3 C → 3 CO₂ ; 8 H → 4 H₂O ; à droite on obtient 3×2 + 4×1 = 10 atomes d’oxygène, soit 5 O₂.',
  },
  fer_acide: {
    id: 'fer_acide',
    label: 'Fer et ions hydrogène',
    reactants: [
      { formula: 'Fe', name: 'Fer', atoms: { Fe: 1 } },
      { formula: 'H⁺', name: 'Ion hydrogène', atoms: { H: 1 } },
    ],
    products: [
      { formula: 'Fe²⁺', name: 'Ion fer II', atoms: { Fe: 1 } },
      { formula: 'H₂', name: 'Dihydrogène', atoms: { H: 2 } },
    ],
    initial: [1, 1, 1, 1],
    atomsOrder: ['Fe', 'H'],
    hint: 'H₂ contient 2 atomes d’hydrogène : place 2 devant H⁺ pour équilibrer à la fois les atomes H et les charges (+2).',
  },
};

const ATOM_COLORS: Record<'C' | 'H' | 'O' | 'Fe', string> = {
  C: 'var(--ink-soft)',
  H: 'var(--accent)',
  O: 'var(--rose)',
  Fe: 'var(--amber)',
};

const LaboChimie: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_chimie' }>;
}> = ({ descriptor }) => {
  // Mode 1: Chemical equation balancer (4e — ZERO pH slider, ZERO "pH" text)
  const initialEqId: ChemEquationDef['id'] =
    descriptor.eq && descriptor.eq in CHEM_EQUATIONS ? descriptor.eq : 'methane';
  const [eqId, setEqId] = useState<ChemEquationDef['id']>(initialEqId);
  const [coeffs, setCoeffs] = useState<number[]>(() => CHEM_EQUATIONS[initialEqId].initial.slice());
  const [showHint, setShowHint] = useState(false);

  // Mode 2: pH scale (only when descriptor.tab !== 'eq')
  const [ph, setPh] = useState(7);

  if (descriptor.tab === 'eq') {
    const eq = CHEM_EQUATIONS[eqId] ?? CHEM_EQUATIONS.methane;
    const selectableIds: ChemEquationDef['id'][] =
      descriptor.eq === 'fer_acide'
        ? ['fer_acide', 'methane', 'carbone', 'eau', 'propane']
        : ['methane', 'carbone', 'eau', 'propane'];

    const selectEq = (nextId: ChemEquationDef['id']) => {
      setEqId(nextId);
      setCoeffs(CHEM_EQUATIONS[nextId].initial.slice());
      setShowHint(false);
    };

    const updateCoeff = (idx: number, delta: number) => {
      setCoeffs((prev) =>
        prev.map((c, i) => (i === idx ? Math.max(1, Math.min(10, c + delta)) : c)),
      );
    };

    const handleReset = () => {
      setCoeffs(eq.initial.slice());
      setShowHint(false);
    };

    const leftCounts: Record<string, number> = {};
    const rightCounts: Record<string, number> = {};
    for (const el of eq.atomsOrder) {
      leftCounts[el] = 0;
      rightCounts[el] = 0;
    }
    eq.reactants.forEach((sp, i) => {
      const k = coeffs[i] ?? 1;
      for (const el of eq.atomsOrder) {
        leftCounts[el] = (leftCounts[el] ?? 0) + k * (sp.atoms[el] ?? 0);
      }
    });
    eq.products.forEach((sp, j) => {
      const k = coeffs[eq.reactants.length + j] ?? 1;
      for (const el of eq.atomsOrder) {
        rightCounts[el] = (rightCounts[el] ?? 0) + k * (sp.atoms[el] ?? 0);
      }
    });

    const isBalanced = eq.atomsOrder.every((el) => leftCounts[el] === rightCounts[el]);
    const gcdAll = coeffs.reduce((acc, v) => gcd(acc, v), coeffs[0] ?? 1);
    const maxAtomCount = Math.max(
      1,
      ...eq.atomsOrder.flatMap((el) => [leftCounts[el] ?? 0, rightCounts[el] ?? 0]),
    );

    const formattedEq = `${eq.reactants
      .map((sp, i) => `${coeffs[i] === 1 ? '' : `${coeffs[i]} `}${sp.formula}`)
      .join(' + ')} → ${eq.products
      .map((sp, j) => {
        const k = coeffs[eq.reactants.length + j] ?? 1;
        return `${k === 1 ? '' : `${k} `}${sp.formula}`;
      })
      .join(' + ')}`;

    return (
      <div className="space-y-3">
        <div className="text-xs font-bold uppercase tracking-wide text-[var(--accent)]">
          Labo Chimie — Équilibrer une équation de réaction (Loi de Lavoisier)
        </div>

        {/* Reaction selector */}
        <div className="flex flex-wrap gap-1.5">
          {selectableIds.map((id) => {
            const def = CHEM_EQUATIONS[id];
            return (
              <button
                key={id}
                type="button"
                onClick={() => selectEq(id)}
                className={`px-2.5 py-1 rounded-full text-xs font-bold border cursor-pointer ${
                  eqId === id
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                    : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)]'
                }`}
              >
                {def.label}
              </button>
            );
          })}
        </div>

        {/* Interactive stoichiometric coefficient controls */}
        <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 space-y-2.5">
          <div className="text-xs font-semibold text-[var(--muted)]">
            Ajuste les coefficients devant les molécules (sans jamais modifier les indices) :
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {eq.reactants.map((sp, i) => {
              const k = coeffs[i] ?? 1;
              return (
                <React.Fragment key={`r-${sp.formula}-${i}`}>
                  {i > 0 && <span className="font-extrabold text-[var(--muted)]">+</span>}
                  <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] px-2.5 py-1.5 flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={k <= 1}
                      aria-label={`Diminuer le coefficient de ${sp.formula}`}
                      onClick={() => updateCoeff(i, -1)}
                      className="w-6 h-6 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-extrabold cursor-pointer disabled:opacity-40"
                    >
                      −
                    </button>
                    <span className="min-w-5 text-center font-extrabold text-sm text-[var(--accent)]">
                      {k}
                    </span>
                    <button
                      type="button"
                      disabled={k >= 10}
                      aria-label={`Augmenter le coefficient de ${sp.formula}`}
                      onClick={() => updateCoeff(i, 1)}
                      className="w-6 h-6 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-extrabold cursor-pointer disabled:opacity-40"
                    >
                      +
                    </button>
                    <span className="font-bold text-sm text-[var(--ink)]">{sp.formula}</span>
                  </div>
                </React.Fragment>
              );
            })}

            <span className="font-extrabold text-base text-[var(--accent)] px-1">→</span>

            {eq.products.map((sp, j) => {
              const idx = eq.reactants.length + j;
              const k = coeffs[idx] ?? 1;
              return (
                <React.Fragment key={`p-${sp.formula}-${j}`}>
                  {j > 0 && <span className="font-extrabold text-[var(--muted)]">+</span>}
                  <div className="rounded-xl bg-[var(--surface-2)] border border-[var(--border)] px-2.5 py-1.5 flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={k <= 1}
                      aria-label={`Diminuer le coefficient de ${sp.formula}`}
                      onClick={() => updateCoeff(idx, -1)}
                      className="w-6 h-6 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-extrabold cursor-pointer disabled:opacity-40"
                    >
                      −
                    </button>
                    <span className="min-w-5 text-center font-extrabold text-sm text-[var(--accent)]">
                      {k}
                    </span>
                    <button
                      type="button"
                      disabled={k >= 10}
                      aria-label={`Augmenter le coefficient de ${sp.formula}`}
                      onClick={() => updateCoeff(idx, 1)}
                      className="w-6 h-6 rounded-lg border border-[var(--border)] bg-[var(--surface)] text-xs font-extrabold cursor-pointer disabled:opacity-40"
                    >
                      +
                    </button>
                    <span className="font-bold text-sm text-[var(--ink)]">{sp.formula}</span>
                  </div>
                </React.Fragment>
              );
            })}
          </div>
          <div className="text-sm font-bold text-[var(--ink)]">
            Équation actuelle : <span>{formattedEq}</span>
          </div>
        </div>

        {/* Inline SVG atom balance visual */}
        <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-2">
          <svg
            viewBox="0 0 360 116"
            role="img"
            aria-label="Bilan visuel des atomes entre réactifs et produits"
            className="w-full h-auto max-w-full block"
          >
            <rect x="6" y="6" width="144" height="104" rx="8" fill="var(--surface-2)" stroke="var(--border)" />
            <rect x="210" y="6" width="144" height="104" rx="8" fill="var(--surface-2)" stroke="var(--border)" />
            <text x="78" y="21" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="var(--ink-soft)">
              Réactifs (avant)
            </text>
            <text x="282" y="21" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="var(--ink-soft)">
              Produits (après)
            </text>

            {/* Central balance arrow */}
            <path
              d="M 162 58 L 196 58 M 189 51 L 197 58 L 189 65"
              fill="none"
              stroke={isBalanced ? 'var(--emerald)' : 'var(--amber)'}
              strokeWidth="2.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <text
              x="180"
              y="82"
              textAnchor="middle"
              fontSize="9"
              fontWeight="700"
              fill={isBalanced ? 'var(--emerald)' : 'var(--amber)'}
            >
              {isBalanced ? 'Équilibrée' : 'Déséquilibre'}
            </text>

            {eq.atomsOrder.map((el, rowIdx) => {
              const y = 40 + rowIdx * 25;
              const lc = leftCounts[el] ?? 0;
              const rc = rightCounts[el] ?? 0;
              const lw = Math.max(4, (lc / maxAtomCount) * 78);
              const rw = Math.max(4, (rc / maxAtomCount) * 78);
              const col = ATOM_COLORS[el];
              const same = lc === rc;
              return (
                <g key={el}>
                  <circle cx="24" cy={y} r="8" fill={col} />
                  <text x="24" y={y + 3} textAnchor="middle" fontSize="8.5" fontWeight="700" fill="var(--surface)">
                    {el}
                  </text>
                  <rect x="38" y={y - 5} width={lw} height="10" rx="4" fill={col} opacity="0.85" />
                  <text x="142" y={y + 3.5} textAnchor="end" fontSize="10" fontWeight="700" fill="var(--ink)">
                    {lc}
                  </text>

                  <circle cx="228" cy={y} r="8" fill={col} />
                  <text x="228" y={y + 3} textAnchor="middle" fontSize="8.5" fontWeight="700" fill="var(--surface)">
                    {el}
                  </text>
                  <rect x="242" y={y - 5} width={rw} height="10" rx="4" fill={col} opacity="0.85" />
                  <text
                    x="346"
                    y={y + 3.5}
                    textAnchor="end"
                    fontSize="10"
                    fontWeight="700"
                    fill={same ? 'var(--emerald)' : 'var(--rose)'}
                  >
                    {rc}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Atom count table */}
        <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-2.5 text-xs">
          <div className="grid grid-cols-4 gap-2 font-bold text-[var(--muted)] border-b border-[var(--border)] pb-1 mb-1">
            <span>Atome</span>
            <span>Réactifs</span>
            <span>Produits</span>
            <span>Bilan</span>
          </div>
          {eq.atomsOrder.map((el) => {
            const lc = leftCounts[el] ?? 0;
            const rc = rightCounts[el] ?? 0;
            const ok = lc === rc;
            return (
              <div key={el} className="grid grid-cols-4 gap-2 py-0.5 font-semibold">
                <span>{el}</span>
                <span>{lc}</span>
                <span>{rc}</span>
                <span className={ok ? 'text-[var(--emerald)]' : 'text-[var(--rose)]'}>
                  {ok ? '✓ Égal' : '✗ Différent'}
                </span>
              </div>
            );
          })}
        </div>

        {/* Feedback banner */}
        <div
          className={`rounded-xl border p-3 text-xs font-semibold ${
            isBalanced
              ? 'bg-[var(--emerald-soft)] border-[var(--emerald)] text-[var(--emerald)]'
              : 'bg-[var(--amber-soft)] border-[var(--amber)] text-[var(--amber)]'
          }`}
        >
          {isBalanced ? (
            gcdAll === 1 ? (
              <span>
                ✓ Équation équilibrée ! Conservation des atomes respectée (loi de Lavoisier).
              </span>
            ) : (
              <span>
                ✓ Équation équilibrée ! Astuce : tu peux simplifier tous les coefficients en divisant par {gcdAll}.
              </span>
            )
          ) : (
            <span>
              Pas encore équilibrée — ajuste les coefficients pour avoir le même nombre d&apos;atomes de chaque côté.
            </span>
          )}
        </div>

        {/* Hint & Reset actions */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-expanded={showHint}
            onClick={() => setShowHint((v) => !v)}
            className="cap-btn-soft px-3 py-1.5 text-xs"
          >
            {showHint ? 'Masquer l’indice' : '💡 Indice'}
          </button>
          <button type="button" onClick={handleReset} className="cap-btn-soft px-3 py-1.5 text-xs">
            Réinitialiser
          </button>
        </div>

        {showHint && (
          <div className="rounded-xl bg-[var(--amber-soft)] border border-[var(--amber)] p-2.5 text-xs text-[var(--ink)]">
            {eq.hint}
          </div>
        )}
      </div>
    );
  }

  // Fallback pH mode (when descriptor.tab !== 'eq')
  const nature =
    ph < 7
      ? 'Solution acide (ions H⁺ majoritaires)'
      : ph > 7
        ? 'Solution basique (ions HO⁻ majoritaires)'
        : 'Solution neutre';
  const markerX = 16 + (ph / 14) * 288;

  return (
    <div className="space-y-3">
      <div className="text-xs font-bold uppercase tracking-wide text-[var(--accent)]">
        Labo interactif — Chimie (Échelle de pH)
      </div>

      <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-2">
        <svg
          viewBox="0 0 320 64"
          role="img"
          aria-label="Échelle de pH de 0 à 14"
          className="w-full h-auto max-w-full block"
        >
          <rect x="16" y="20" width="134" height="18" rx="4" fill="var(--rose-soft)" stroke="var(--rose)" />
          <rect x="150" y="20" width="20" height="18" fill="var(--emerald-soft)" stroke="var(--emerald)" />
          <rect x="170" y="20" width="134" height="18" rx="4" fill="var(--indigo-soft)" stroke="var(--indigo)" />
          <text x="80" y="32" textAnchor="middle" fontSize="9" fontWeight="700" fill="var(--rose)">
            Acide (0–6)
          </text>
          <text x="160" y="32" textAnchor="middle" fontSize="9" fontWeight="700" fill="var(--emerald)">
            7
          </text>
          <text x="238" y="32" textAnchor="middle" fontSize="9" fontWeight="700" fill="var(--indigo)">
            Basique (8–14)
          </text>
          <polygon
            points={`${markerX},18 ${markerX - 6},8 ${markerX + 6},8`}
            fill="var(--ink)"
          />
          <text x="16" y="54" fontSize="9" fill="var(--muted)">
            0
          </text>
          <text x="160" y="54" textAnchor="middle" fontSize="9" fill="var(--muted)">
            7 (neutre)
          </text>
          <text x="304" y="54" textAnchor="end" fontSize="9" fill="var(--muted)">
            14
          </text>
        </svg>
      </div>

      <label className="block text-sm">
        pH mesuré = <strong>{ph}</strong>
        <input
          type="range"
          min={0}
          max={14}
          value={ph}
          onChange={(e) => setPh(Number(e.target.value))}
          className="w-full"
        />
      </label>
      <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-sm">
        <strong>{nature}</strong>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 6. Labo Synoptique (Chaîne d'info / d'énergie)
// ---------------------------------------------------------------------------

const LaboSynoptique: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_synoptique' }>;
}> = ({ descriptor }) => {
  const [scenario, setScenario] = useState<'eclairage' | 'robot' | 'serre'>(
    descriptor.scenario ?? 'eclairage',
  );
  const [sensorOn, setSensorOn] = useState(true);
  const scenarios = {
    eclairage: {
      label: 'Éclairage auto',
      capteur: 'Capteur de luminosité',
      decision: 'Microcontrôleur',
      actionneur: 'Lampe LED',
    },
    robot: {
      label: 'Robot obstacle',
      capteur: 'Capteur ultrasons',
      decision: 'Carte programmable',
      actionneur: 'Moteurs roues',
    },
    serre: {
      label: 'Serre autonome',
      capteur: 'Sonde de température',
      decision: 'Thermostat',
      actionneur: 'Vérin d’ouverture',
    },
  };
  const sc = scenarios[scenario];

  return (
    <div className="space-y-3">
      <div className="text-xs font-bold uppercase tracking-wide text-[var(--accent)]">
        Labo interactif — Chaîne d&apos;information &amp; d&apos;énergie
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <button
          type="button"
          onClick={() => setSensorOn((v) => !v)}
          className="cap-btn-soft px-3 py-1.5 text-xs"
        >
          Signal capteur : {sensorOn ? 'ACTIF (1)' : 'INACTIF (0)'}
        </button>
        {(['eclairage', 'robot', 'serre'] as const).map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => setScenario(key)}
            className={`px-2.5 py-1 rounded-full text-xs font-bold border cursor-pointer ${
              scenario === key
                ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)]'
            }`}
          >
            {scenarios[key].label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-3 gap-2 text-center text-xs">
        <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-2.5">
          <div className="font-bold text-[var(--accent)]">1. Acquérir</div>
          <div>{sc.capteur}</div>
        </div>
        <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-2.5">
          <div className="font-bold text-[var(--indigo)]">2. Traiter</div>
          <div>{sc.decision}</div>
        </div>
        <div
          className={`rounded-xl border p-2.5 ${
            sensorOn
              ? 'bg-[var(--emerald-soft)] border-[var(--emerald)] text-[var(--emerald)] font-bold'
              : 'bg-[var(--surface)] border-[var(--border)] text-[var(--muted)]'
          }`}
        >
          <div>3. Agir</div>
          <div>
            {sc.actionneur} {sensorOn ? '(ON)' : '(OFF)'}
          </div>
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 7. Labo Schéma SVT (Dedicated SVG diagrams + interactive (x, y) hotspots)
// ---------------------------------------------------------------------------

interface SvtZone {
  n: number;
  x: number;
  y: number;
  name: string;
  desc: string;
}

type SvtSchemaKey = 'alveole' | 'tectonique' | 'arc_reflexe' | 'cellule_animale' | 'cellule_vegetale';

const SVT_SCHEMAS: Record<SvtSchemaKey, { title: string; zones: SvtZone[] }> = {
  alveole: {
    title: 'Échanges gazeux dans l’alvéole pulmonaire',
    zones: [
      {
        n: 1,
        x: 22,
        y: 20,
        name: 'Bronchiole',
        desc: 'Achemine l’air inspiré riche en dioxygène (O₂) jusqu’au sac alvéolaire.',
      },
      {
        n: 2,
        x: 48,
        y: 42,
        name: 'Cavité alvéolaire (air)',
        desc: 'Espace rempli d’air renouvelé par la ventilation pulmonaire.',
      },
      {
        n: 3,
        x: 64,
        y: 58,
        name: 'Paroi très fine',
        desc: 'Surface d’échange extrêmement mince et richement vascularisée facilitant la diffusion de O₂ et CO₂.',
      },
      {
        n: 4,
        x: 26,
        y: 78,
        name: 'Capillaire — arrivée',
        desc: 'Sang pauvre en O₂ et riche en CO₂ provenant des organes.',
      },
      {
        n: 5,
        x: 76,
        y: 78,
        name: 'Capillaire — départ',
        desc: 'Sang enrichi en O₂ et appauvri en CO₂ repartant vers le cœur puis les organes.',
      },
    ],
  },
  tectonique: {
    title: 'Dynamique des plaques tectoniques (divergence & subduction)',
    zones: [
      {
        n: 1,
        x: 24,
        y: 36,
        name: 'Dorsale océanique',
        desc: 'Zone de divergence où deux plaques s’écartent et où du magma forme de la nouvelle lithosphère océanique.',
      },
      {
        n: 2,
        x: 48,
        y: 46,
        name: 'Lithosphère océanique',
        desc: 'Couche externe rigide qui s’éloigne de la dorsale, refroidit et devient plus dense.',
      },
      {
        n: 3,
        x: 64,
        y: 54,
        name: 'Fosse de subduction',
        desc: 'Zone de convergence où la plaque océanique plus dense plonge sous la plaque continentale.',
      },
      {
        n: 4,
        x: 82,
        y: 28,
        name: 'Volcanisme de subduction',
        desc: 'Volcans explosifs alignés sur la plaque chevauchante suite à la fusion partielle en profondeur.',
      },
      {
        n: 5,
        x: 46,
        y: 80,
        name: 'Asthénosphère ductile',
        desc: 'Couche sous-jacente moins rigide sur laquelle se déplacent les plaques lithosphériques.',
      },
    ],
  },
  arc_reflexe: {
    title: 'Communication nerveuse : du stimulus à l’action',
    zones: [
      {
        n: 1,
        x: 14,
        y: 32,
        name: 'Récepteur sensoriel',
        desc: 'Capte le stimulus (lumière, son, contact) et le transforme en message nerveux électrique.',
      },
      {
        n: 2,
        x: 34,
        y: 26,
        name: 'Nerf sensitif (afférent)',
        desc: 'Conduit le message nerveux sensitif du récepteur vers les centres nerveux.',
      },
      {
        n: 3,
        x: 54,
        y: 45,
        name: 'Centres nerveux',
        desc: 'Cerveau et moelle épinière : intègrent les informations grâce aux synapses et élaborent la commande.',
      },
      {
        n: 4,
        x: 70,
        y: 68,
        name: 'Nerf moteur (efférent)',
        desc: 'Transmet le message nerveux moteur des centres nerveux jusqu’aux muscles.',
      },
      {
        n: 5,
        x: 86,
        y: 74,
        name: 'Muscle effecteur',
        desc: 'Se contracte à réception du message nerveux pour produire le mouvement.',
      },
    ],
  },
  cellule_animale: {
    title: 'Organisation d’une cellule animale',
    zones: [
      { n: 1, x: 24, y: 34, name: 'Membrane plasmique', desc: 'Délimite la cellule et contrôle les échanges avec le milieu extérieur.' },
      { n: 2, x: 52, y: 50, name: 'Noyau', desc: 'Contient l’information génétique (ADN) qui commande le fonctionnement cellulaire.' },
      { n: 3, x: 74, y: 62, name: 'Cytoplasme', desc: 'Milieu interne gélatineux où se déroulent les réactions cellulaires.' },
    ],
  },
  cellule_vegetale: {
    title: 'Organisation d’une cellule végétale',
    zones: [
      { n: 1, x: 18, y: 28, name: 'Paroi rigide', desc: 'Enveloppe protectrice donnant sa forme géométrique à la cellule végétale.' },
      { n: 2, x: 46, y: 48, name: 'Noyau', desc: 'Renferme l’ADN cellulaire.' },
      { n: 3, x: 72, y: 36, name: 'Chloroplaste', desc: 'Siège de la photosynthèse grâce à la chlorophylle.' },
      { n: 4, x: 64, y: 72, name: 'Vacuole', desc: 'Réserve d’eau et de nutriments.' },
    ],
  },
};

const LaboSchemaSvt: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_schema_svt' }>;
}> = ({ descriptor }) => {
  const schemaKey: SvtSchemaKey = descriptor.schema ?? 'alveole';
  const schemaDef = SVT_SCHEMAS[schemaKey] ?? SVT_SCHEMAS.alveole;
  const zones = descriptor.zones && descriptor.zones.length > 0 ? descriptor.zones : schemaDef.zones;

  const [selectedN, setSelectedN] = useState<number>(zones[0]?.n ?? 1);
  const selected = zones.find((z) => z.n === selectedN) ?? zones[0]!;

  const toX = (pctX: number) => Math.max(16, Math.min(344, pctX * 3.6));
  const toY = (pctY: number) => Math.max(16, Math.min(204, pctY * 2.2));

  return (
    <div className="space-y-3">
      <div className="text-xs font-bold uppercase tracking-wide text-[var(--emerald)]">
        Labo SVT — {descriptor.title || schemaDef.title}
      </div>

      <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-2">
        <svg
          viewBox="0 0 360 220"
          role="img"
          aria-label={descriptor.title || schemaDef.title}
          className="w-full h-auto max-w-full block"
        >
          <rect x="0" y="0" width="360" height="220" rx="10" fill="var(--surface)" />

          {/* Dedicated schema artwork */}
          {schemaKey === 'alveole' && (
            <g>
              {/* Bronchiole & alveolar air sac */}
              <path
                d="M 54 14 L 112 14 L 112 52 C 155 44 226 52 246 88 C 266 124 220 156 172 154 C 122 152 72 132 76 86 C 78 66 54 58 54 58 Z"
                fill="var(--accent-soft)"
                stroke="var(--accent)"
                strokeWidth="2.4"
              />
              <text x="164" y="106" textAnchor="middle" fontSize="10" fontWeight="700" fill="var(--accent)">
                Air alvéolaire
              </text>
              {/* Surrounding capillary arch (CO2 -> O2) */}
              <path
                d="M 28 190 Q 98 158 176 168"
                fill="none"
                stroke="var(--indigo)"
                strokeWidth="14"
                strokeLinecap="round"
                opacity="0.7"
              />
              <path
                d="M 176 168 Q 254 176 332 188"
                fill="none"
                stroke="var(--rose)"
                strokeWidth="14"
                strokeLinecap="round"
                opacity="0.7"
              />
              <text x="58" y="206" fontSize="9" fontWeight="700" fill="var(--indigo)">
                Arrivée (CO₂ ↑)
              </text>
              <text x="236" y="206" fontSize="9" fontWeight="700" fill="var(--rose)">
                Départ (O₂ ↑)
              </text>
              {/* Diffusion arrows */}
              <path d="M 196 132 L 204 156" stroke="var(--rose)" strokeWidth="2.2" />
              <text x="210" y="148" fontSize="9" fontWeight="700" fill="var(--rose)">
                O₂ ↓
              </text>
              <path d="M 136 156 L 144 132" stroke="var(--indigo)" strokeWidth="2.2" />
              <text x="112" y="148" fontSize="9" fontWeight="700" fill="var(--indigo)">
                CO₂ ↑
              </text>
            </g>
          )}

          {schemaKey === 'tectonique' && (
            <g>
              {/* Ocean water */}
              <rect x="10" y="54" width="234" height="34" fill="var(--accent-soft)" />
              {/* Ductile asthenosphere */}
              <rect x="10" y="128" width="340" height="82" rx="6" fill="var(--amber-soft)" />
              <text x="165" y="198" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="var(--amber)">
                Asthénosphère ductile
              </text>
              {/* Oceanic lithosphere diverging & subducting */}
              <path
                d="M 10 88 L 76 74 L 94 74 L 210 88 L 266 158 L 240 166 L 194 114 L 94 106 L 76 106 L 10 116 Z"
                fill="var(--surface-3)"
                stroke="var(--border-strong)"
                strokeWidth="2"
              />
              {/* Ridge magma plume */}
              <path
                d="M 74 150 L 82 72 L 92 72 L 100 150 Z"
                fill="var(--rose-soft)"
                stroke="var(--rose)"
                strokeWidth="2"
              />
              {/* Divergence arrows */}
              <text x="48" y="68" fontSize="11" fontWeight="700" fill="var(--accent)">
                ←
              </text>
              <text x="114" y="68" fontSize="11" fontWeight="700" fill="var(--accent)">
                →
              </text>
              {/* Continental plate + volcano cone */}
              <path
                d="M 224 88 L 270 76 L 296 42 L 320 76 L 350 76 L 350 132 L 242 132 Z"
                fill="var(--surface-2)"
                stroke="var(--ink-soft)"
                strokeWidth="2"
              />
              {/* Volcano eruption plume */}
              <path d="M 294 42 L 298 42 L 304 128 L 288 128 Z" fill="var(--rose)" opacity="0.65" />
              <circle cx="296" cy="30" r="8" fill="var(--rose-soft)" stroke="var(--rose)" strokeWidth="1.5" />
            </g>
          )}

          {schemaKey === 'arc_reflexe' && (
            <g>
              {/* Sensory receptor */}
              <rect x="18" y="42" width="66" height="54" rx="10" fill="var(--accent-soft)" stroke="var(--accent)" strokeWidth="2" />
              <text x="51" y="88" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="var(--accent)">
                Récepteur
              </text>
              {/* Afferent sensory nerve */}
              <path
                d="M 84 64 Q 126 42 166 78"
                fill="none"
                stroke="var(--accent)"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
              {/* Central nervous system */}
              <ellipse cx="194" cy="100" rx="34" ry="40" fill="var(--indigo-soft)" stroke="var(--indigo)" strokeWidth="2.4" />
              <text x="194" y="128" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="var(--indigo)">
                Centres
              </text>
              {/* Efferent motor nerve */}
              <path
                d="M 226 114 Q 254 146 280 156"
                fill="none"
                stroke="var(--amber)"
                strokeWidth="3.5"
                strokeLinecap="round"
              />
              {/* Effector muscle */}
              <ellipse cx="310" cy="162" rx="34" ry="24" fill="var(--rose-soft)" stroke="var(--rose)" strokeWidth="2" />
              <text x="310" y="180" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="var(--rose)">
                Muscle
              </text>
            </g>
          )}

          {(schemaKey === 'cellule_animale' || schemaKey === 'cellule_vegetale') && (
            <g>
              {schemaKey === 'cellule_vegetale' ? (
                <rect
                  x="48"
                  y="24"
                  width="264"
                  height="172"
                  rx="22"
                  fill="var(--emerald-soft)"
                  stroke="var(--emerald)"
                  strokeWidth="4"
                />
              ) : (
                <ellipse
                  cx="180"
                  cy="110"
                  rx="132"
                  ry="84"
                  fill="var(--accent-soft)"
                  stroke="var(--accent)"
                  strokeWidth="3"
                />
              )}
              <circle cx="176" cy="108" r="34" fill="var(--indigo-soft)" stroke="var(--indigo)" strokeWidth="2" />
              {schemaKey === 'cellule_vegetale' && (
                <>
                  <ellipse cx="258" cy="78" rx="18" ry="10" fill="var(--emerald)" opacity="0.65" />
                  <ellipse cx="230" cy="154" rx="44" ry="20" fill="var(--accent-soft)" stroke="var(--accent)" />
                </>
              )}
            </g>
          )}

          {/* Interactive SVG Hotspot Pins */}
          {zones.map((z) => {
            const cx = toX(z.x);
            const cy = toY(z.y);
            const isActive = selected.n === z.n;
            return (
              <g
                key={z.n}
                role="button"
                tabIndex={0}
                aria-label={`${z.n}. ${z.name}`}
                aria-pressed={isActive}
                onClick={() => setSelectedN(z.n)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setSelectedN(z.n);
                  }
                }}
                style={{ cursor: 'pointer' }}
              >
                {isActive && (
                  <circle cx={cx} cy={cy} r="17" fill="var(--emerald-soft)" stroke="var(--emerald)" strokeWidth="2" />
                )}
                <circle
                  cx={cx}
                  cy={cy}
                  r="12"
                  fill={isActive ? 'var(--accent)' : 'var(--surface)'}
                  stroke={isActive ? 'var(--accent)' : 'var(--emerald)'}
                  strokeWidth="2.2"
                />
                <text
                  x={cx}
                  y={cy + 4}
                  textAnchor="middle"
                  fontSize="10.5"
                  fontWeight="800"
                  fill={isActive ? 'var(--accent-ink)' : 'var(--ink)'}
                >
                  {z.n}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Synchronized numbered pills */}
      <div className="flex flex-wrap gap-2">
        {zones.map((z) => (
          <button
            key={z.n}
            type="button"
            onClick={() => setSelectedN(z.n)}
            className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
              selected.n === z.n
                ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)]'
            }`}
          >
            {z.n}. {z.name}
          </button>
        ))}
      </div>

      <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-sm">
        <strong>
          {selected.n}. {selected.name}
        </strong>{' '}
        : {selected.desc}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 8. Labo Génétique (Allèles)
// ---------------------------------------------------------------------------

const LaboGenetique: React.FC = () => {
  const [p1, setP1] = useState<'A' | 'O'>('A');
  const [p2, setP2] = useState<'B' | 'O'>('O');
  const pheno =
    p1 === 'A' && p2 === 'B'
      ? 'AB (codominance)'
      : p1 === 'A'
        ? 'A (A domine O)'
        : p2 === 'B'
          ? 'B (B domine O)'
          : 'O';
  return (
    <div className="space-y-3">
      <div className="text-xs font-bold uppercase tracking-wide text-[var(--emerald)]">
        Labo SVT — Combinaison d&apos;allèles (groupes sanguins)
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setP1(p1 === 'A' ? 'O' : 'A')}
          className="cap-btn-soft px-3 py-1.5 text-xs"
        >
          Allèle 1 : {p1}
        </button>
        <button
          type="button"
          onClick={() => setP2(p2 === 'B' ? 'O' : 'B')}
          className="cap-btn-soft px-3 py-1.5 text-xs"
        >
          Allèle 2 : {p2}
        </button>
      </div>
      <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-sm">
        Génotype ({p1} // {p2}) → Phénotype : <strong>Groupe {pheno}</strong>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 9. Labo Effort physique (SVT)
// ---------------------------------------------------------------------------

const LaboEffort: React.FC = () => {
  const [intensity, setIntensity] = useState(50);
  const fc = Math.round(65 + intensity * 1.15);
  const fr = Math.round(14 + intensity * 0.3);
  return (
    <div className="space-y-3">
      <div className="text-xs font-bold uppercase tracking-wide text-[var(--emerald)]">
        Labo SVT — Adaptation cardio-respiratoire à l&apos;effort
      </div>
      <label className="block text-sm">
        Intensité de l&apos;effort : <strong>{intensity} %</strong>
        <input
          type="range"
          min={0}
          max={100}
          value={intensity}
          onChange={(e) => setIntensity(Number(e.target.value))}
          className="w-full"
        />
      </label>
      <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-sm flex flex-wrap gap-4">
        <span>
          Fréquence cardiaque : <strong>{fc} bpm</strong>
        </span>
        <span>
          Fréquence respiratoire : <strong>{fr} cycles/min</strong>
        </span>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 10. Labo Carte repères (HG — Dedicated SVG maps + clickable markers + quiz)
// ---------------------------------------------------------------------------

interface MapSpot {
  n: number;
  x: number;
  y: number;
  name: string;
  info: string;
}

type MapKey = 'monde' | 'france' | 'ue' | 'peuplement' | 'urbanisation' | 'mobilites';

const MAP_CONFIGS: Record<MapKey, { label: string; spots: MapSpot[] }> = {
  monde: {
    label: 'Mers et océans — Routes et passages stratégiques',
    spots: [
      {
        n: 1,
        x: 108,
        y: 114,
        name: 'Canal de Panama',
        info: 'Passage transocéanique clé reliant l’océan Atlantique et l’océan Pacifique (évite le cap Horn).',
      },
      {
        n: 2,
        x: 198,
        y: 56,
        name: 'Northern Range européenne',
        info: 'Deuxième façade maritime mondiale, du Havre à Hambourg, dominée par Rotterdam et Anvers.',
      },
      {
        n: 3,
        x: 186,
        y: 78,
        name: 'Détroit de Gibraltar',
        info: 'Verrou stratégique reliant la mer Méditerranée à l’océan Atlantique.',
      },
      {
        n: 4,
        x: 228,
        y: 92,
        name: 'Canal de Suez & Bab el-Mandeb',
        info: 'Axe vital reliant la Méditerranée à la mer Rouge puis à l’océan Indien (~12 % du commerce mondial).',
      },
      {
        n: 5,
        x: 252,
        y: 98,
        name: 'Détroit d’Ormuz',
        info: 'Passage stratégique majeur pour les hydrocarbures exportés depuis le golfe Persique.',
      },
      {
        n: 6,
        x: 305,
        y: 124,
        name: 'Détroit de Malacca & Singapour',
        info: 'Carrefour maritime le plus fréquenté entre océan Indien et mer de Chine méridionale (hub de Singapour).',
      },
      {
        n: 7,
        x: 332,
        y: 82,
        name: 'Façade d’Asie orientale (Shanghai)',
        info: 'Première façade maritime mondiale (Shanghai, Ningbo, Shenzhen, Busan), moteur de la conteneurisation.',
      },
    ],
  },
  france: {
    label: 'Repères géographiques de France',
    spots: [
      { n: 1, x: 204, y: 74, name: 'Paris — Île-de-France', info: 'Métropole mondiale, principal pôle politique, économique et de transports.' },
      { n: 2, x: 246, y: 124, name: 'Lyon / Vallée du Rhône', info: 'Carrefour européen majeur entre Europe du Nord et Méditerranée.' },
      { n: 3, x: 254, y: 164, name: 'Marseille-Fos', info: 'Premier port maritime français sur la façade méditerranéenne.' },
      { n: 4, x: 164, y: 64, name: 'Le Havre', info: 'Porte d’entrée maritime de l’axe Seine, intégré à la Northern Range.' },
      { n: 5, x: 214, y: 38, name: 'Lille', info: 'Carrefour transfrontalier vers la Belgique, Londres et le Benelux.' },
    ],
  },
  ue: {
    label: 'Repères de l’Union européenne',
    spots: [
      { n: 1, x: 196, y: 92, name: 'Mégalopole européenne', info: 'Cœur économique dense allant de Londres à Milan (dorsale européenne).' },
      { n: 2, x: 186, y: 72, name: 'Northern Range', info: 'Principale façade portuaire européenne ouverte sur la mer du Nord.' },
      { n: 3, x: 202, y: 108, name: 'Bruxelles & Strasbourg', info: 'Capitales institutionnelles de l’Union européenne.' },
      { n: 4, x: 216, y: 158, name: 'Façade méditerranéenne', info: 'Interface maritime méridionale tournée vers Suez et le Maghreb.' },
    ],
  },
  peuplement: {
    label: 'Grands foyers de peuplement mondiaux',
    spots: [
      { n: 1, x: 324, y: 82, name: 'Asie de l’Est', info: 'Plus de 1,5 milliard d’habitants (Chine orientale, Japon, Corée).' },
      { n: 2, x: 278, y: 102, name: 'Asie du Sud', info: 'Foyer majeur dépassant 1,8 milliard d’habitants (Inde, Bangladesh, Pakistan).' },
      { n: 3, x: 204, y: 60, name: 'Europe', info: 'Foyer ancien, fortement urbanisé et densément relié.' },
      { n: 4, x: 112, y: 74, name: 'Côte Est nord-américaine', info: 'Mégalopole de Boston à Washington (« BosWash »).' },
      { n: 5, x: 196, y: 126, name: 'Golfe de Guinée', info: 'Foyer secondaire en très forte croissance démographique (Nigeria).' },
    ],
  },
  urbanisation: {
    label: 'Métropoles mondiales & urbanisation (4e)',
    spots: [
      { n: 1, x: 112, y: 74, name: 'New York', info: 'Ville mondiale majeure (finance Wall Street, ONU, métropole de la mégalopole nord-américaine).' },
      { n: 2, x: 198, y: 60, name: 'Londres & Paris', info: 'Grandes métropoles européennes connectées par hubs aériens et ferroviaires.' },
      { n: 3, x: 342, y: 78, name: 'Tokyo', info: 'Première mégapole mondiale (> 37 M d’habitants) au cœur de la mégalopole japonaise.' },
      { n: 4, x: 196, y: 126, name: 'Lagos', info: 'Métropole africaine à très forte croissance urbaine (défis des infrastructures et bidonvilles).' },
      { n: 5, x: 274, y: 108, name: 'Mumbai', info: 'Grande métropole émergente d’Inde combinant quartiers d’affaires et habitat informel.' },
    ],
  },
  mobilites: {
    label: 'Grandes mobilités humaines transnationales (4e)',
    spots: [
      { n: 1, x: 100, y: 88, name: 'Frontière Mexique – États-Unis', info: 'Couloir migratoire majeur Amérique latine → Amérique du Nord.' },
      { n: 2, x: 204, y: 84, name: 'Bassin méditerranéen', info: 'Double espace de mobilités : tourisme balnéaire massif ET routes migratoires vers l’UE.' },
      { n: 3, x: 242, y: 98, name: 'Pays du Golfe (Dubaï, Qatar)', info: 'Pôle d’attraction majeur de travailleurs migrants venus d’Asie du Sud et d’Afrique de l’Est.' },
      { n: 4, x: 202, y: 62, name: 'Europe occidentale', info: 'Première destination touristique mondiale (France, Espagne, Italie) et espace d’accueil.' },
      { n: 5, x: 318, y: 108, name: 'Asie du Sud-Est', info: 'Forte croissance du tourisme international et des flux d’étudiants/travailleurs qualifiés.' },
    ],
  },
};

const LaboCarteReperes: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_carte_reperes' }>;
}> = ({ descriptor }) => {
  const rawMap = String(descriptor.map ?? 'monde');
  const mapKey: MapKey =
    rawMap === 'france'
      ? 'france'
      : rawMap === 'ue' || rawMap === 'europe'
        ? 'ue'
        : rawMap === 'peuplement'
          ? 'peuplement'
          : rawMap === 'urbanisation'
            ? 'urbanisation'
            : rawMap === 'mobilites'
              ? 'mobilites'
              : 'monde';

  const config = MAP_CONFIGS[mapKey];
  const spots = config.spots;

  const [idx, setIdx] = useState(0);
  const [mode, setMode] = useState<'explore' | 'quiz'>('explore');
  const [quizTargetIdx, setQuizTargetIdx] = useState(0);
  const [quizPickedIdx, setQuizPickedIdx] = useState<number | null>(null);
  const [quizSolved, setQuizSolved] = useState<Record<number, boolean>>({});

  const activeSpot = spots[idx] ?? spots[0]!;
  const targetSpot = spots[quizTargetIdx] ?? spots[0]!;
  const quizScore = Object.values(quizSolved).filter(Boolean).length;

  const handleSelectSpot = (spotIdx: number) => {
    if (mode === 'explore') {
      setIdx(spotIdx);
      return;
    }
    setQuizPickedIdx(spotIdx);
    if (spotIdx === quizTargetIdx) {
      setQuizSolved((prev) => ({ ...prev, [quizTargetIdx]: true }));
    }
  };

  const handleRestartQuiz = () => {
    setQuizTargetIdx(0);
    setQuizPickedIdx(null);
    setQuizSolved({});
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="text-xs font-bold uppercase tracking-wide text-[var(--amber)]">
          Labo Géographie — {config.label}
        </div>
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => setMode('explore')}
            className={`px-2.5 py-1 rounded-full text-xs font-bold border cursor-pointer ${
              mode === 'explore'
                ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)]'
            }`}
          >
            Explorer
          </button>
          <button
            type="button"
            onClick={() => setMode('quiz')}
            className={`px-2.5 py-1 rounded-full text-xs font-bold border cursor-pointer ${
              mode === 'quiz'
                ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)]'
            }`}
          >
            Mode quiz ({quizScore} / {spots.length})
          </button>
        </div>
      </div>

      {mode === 'quiz' && (
        <div className="rounded-xl bg-[var(--amber-soft)] border border-[var(--amber)] px-3 py-2 text-xs font-bold text-[var(--ink)] flex items-center justify-between gap-2 flex-wrap">
          <span>
            Repère sur la carte ({quizTargetIdx + 1} / {spots.length}) : « {targetSpot.name} »
          </span>
          <div className="flex gap-1.5">
            {quizTargetIdx < spots.length - 1 && (
              <button
                type="button"
                onClick={() => {
                  setQuizTargetIdx((v) => Math.min(spots.length - 1, v + 1));
                  setQuizPickedIdx(null);
                }}
                className="cap-btn-soft px-2.5 py-1 text-xs"
              >
                Suivant →
              </button>
            )}
            <button type="button" onClick={handleRestartQuiz} className="cap-btn-soft px-2.5 py-1 text-xs">
              Recommencer
            </button>
          </div>
        </div>
      )}

      <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-2">
        <svg
          viewBox="0 0 400 210"
          role="img"
          aria-label={`Carte interactive : ${config.label}`}
          className="w-full h-auto max-w-full block"
        >
          {/* Ocean backdrop */}
          <rect x="0" y="0" width="400" height="210" rx="10" fill="var(--accent-soft)" />

          {(mapKey === 'monde' || mapKey === 'peuplement') && (
            <g>
              {/* Stylized continents */}
              <polygon
                points="32,34 118,28 136,64 110,98 92,108 66,86 42,66"
                fill="var(--surface-3)"
                stroke="var(--border-strong)"
                strokeWidth="1.4"
              />
              <polygon
                points="108,118 144,126 154,160 128,196 112,186 104,146"
                fill="var(--surface-3)"
                stroke="var(--border-strong)"
                strokeWidth="1.4"
              />
              <polygon
                points="178,36 226,32 232,68 188,74 176,58"
                fill="var(--surface-3)"
                stroke="var(--border-strong)"
                strokeWidth="1.4"
              />
              <polygon
                points="182,80 226,82 246,118 222,174 198,170 184,122 174,98"
                fill="var(--surface-3)"
                stroke="var(--border-strong)"
                strokeWidth="1.4"
              />
              <polygon
                points="232,34 344,36 356,74 334,108 300,118 262,102 236,80"
                fill="var(--surface-3)"
                stroke="var(--border-strong)"
                strokeWidth="1.4"
              />
              <polygon
                points="318,144 366,144 372,178 332,184 316,166"
                fill="var(--surface-3)"
                stroke="var(--border-strong)"
                strokeWidth="1.4"
              />

              {/* Circumterrestrial maritime route */}
              {mapKey === 'monde' && (
                <path
                  d="M 16 112 Q 66 116 108 114 Q 152 104 186 78 Q 194 64 198 56 M 186 78 Q 208 86 228 92 Q 242 106 252 98 M 228 92 Q 268 122 305 124 Q 326 108 332 82 Q 366 80 394 94"
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth="2.2"
                  strokeDasharray="5 3"
                />
              )}
            </g>
          )}

          {mapKey === 'france' && (
            <polygon
              points="154,54 214,24 276,66 266,158 214,186 146,162 126,96"
              fill="var(--surface-3)"
              stroke="var(--border-strong)"
              strokeWidth="2"
            />
          )}

          {mapKey === 'ue' && (
            <g>
              <polygon
                points="108,146 146,120 154,68 206,36 274,48 292,118 256,174 176,166"
                fill="var(--surface-3)"
                stroke="var(--border-strong)"
                strokeWidth="1.8"
              />
              <path
                d="M 164 62 Q 198 94 218 144"
                fill="none"
                stroke="var(--accent)"
                strokeWidth="5"
                opacity="0.35"
              />
            </g>
          )}

          {/* Clickable SVG markers */}
          {spots.map((s, i) => {
            const isSelected = mode === 'explore' ? idx === i : quizPickedIdx === i;
            return (
              <g
                key={s.name}
                role="button"
                tabIndex={0}
                aria-label={`${s.n}. ${s.name}`}
                aria-pressed={isSelected}
                onClick={() => handleSelectSpot(i)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleSelectSpot(i);
                  }
                }}
                style={{ cursor: 'pointer' }}
              >
                {isSelected && (
                  <circle cx={s.x} cy={s.y} r="14" fill="var(--amber-soft)" stroke="var(--amber)" strokeWidth="2" />
                )}
                <circle
                  cx={s.x}
                  cy={s.y}
                  r="9.5"
                  fill={isSelected ? 'var(--accent)' : 'var(--surface)'}
                  stroke={isSelected ? 'var(--accent)' : 'var(--amber)'}
                  strokeWidth="2"
                />
                <text
                  x={s.x}
                  y={s.y + 3.5}
                  textAnchor="middle"
                  fontSize="9"
                  fontWeight="800"
                  fill={isSelected ? 'var(--accent-ink)' : 'var(--ink)'}
                >
                  {s.n}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {mode === 'explore' ? (
        <>
          <div className="flex flex-wrap gap-2">
            {spots.map((s, i) => (
              <button
                key={s.name}
                type="button"
                onClick={() => setIdx(i)}
                className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
                  idx === i
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                    : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)]'
                }`}
              >
                {s.n}. {s.name}
              </button>
            ))}
          </div>
          <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-sm">
            <strong>
              {activeSpot.n}. {activeSpot.name}
            </strong>{' '}
            : {activeSpot.info}
          </div>
        </>
      ) : (
        quizPickedIdx !== null && (
          <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-xs font-semibold">
            {quizPickedIdx === quizTargetIdx ? (
              <span className="text-[var(--emerald)]">
                ✓ Bravo ! {targetSpot.name} — {targetSpot.info}
              </span>
            ) : (
              <span className="text-[var(--rose)]">
                ✗ Tu as cliqué sur « {spots[quizPickedIdx]?.name ?? ''} ». Essaie de repérer « {targetSpot.name} ».
              </span>
            )}
          </div>
        )
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// 11. Labo Frise chronologique (HG — ALL items, ord sorting, Study + Quiz)
// ---------------------------------------------------------------------------

interface NormalizedFriseItem {
  id: number;
  ord: number;
  y: string;
  txt: string;
}

const LaboFrise: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_frise' }>;
}> = ({ descriptor }) => {
  const items: NormalizedFriseItem[] = useMemo(() => {
    const raw =
      descriptor.items && descriptor.items.length > 0
        ? descriptor.items
        : [
            { ord: 0, y: '1789', txt: 'Révolution française & DDHC' },
            { ord: 1, y: '1848', txt: 'Abolition de l’esclavage & IIe République' },
            { ord: 2, y: '1905', txt: 'Loi de séparation des Églises et de l’État' },
          ];
    return raw
      .map((it, originalIndex) => ({
        id: originalIndex,
        ord: typeof it.ord === 'number' && Number.isFinite(it.ord) ? it.ord : originalIndex,
        y: it.y,
        txt: it.txt,
      }))
      .sort((a, b) => a.ord - b.ord || a.id - b.id);
  }, [descriptor.items]);

  const defaultQuizSize = Math.min(items.length, Math.max(2, descriptor.count ?? 5));

  const [mode, setMode] = useState<'study' | 'quiz'>('study');
  const [revealAll, setRevealAll] = useState(false);
  const [revealedIds, setRevealedIds] = useState<Record<number, boolean>>({});

  // Quiz mode state
  const [quizScope, setQuizScope] = useState<'subset' | 'all'>('subset');
  const [round, setRound] = useState(0);
  const [placedIds, setPlacedIds] = useState<number[]>([]);
  const [quizChecked, setQuizChecked] = useState(false);

  const quizSize = quizScope === 'all' ? items.length : defaultQuizSize;

  const { expectedOrder, quizPool } = useMemo(() => {
    const seed = `${descriptor.title ?? 'frise'}|${quizScope}|${round}`;
    const rng = createRng(hashStr(seed));
    const chosen = quizSize >= items.length ? items.slice() : sample(items, quizSize, rng);
    const expected = chosen.slice().sort((a, b) => a.ord - b.ord || a.id - b.id);
    if (expected.length <= 1) {
      return { expectedOrder: expected, quizPool: expected };
    }
    const expIds = expected.map((x) => x.id);
    let cand = expected.slice();
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const trial = shuffle(expected, createRng(hashStr(`${seed}|sh|${attempt}`)));
      if (!sameSequence(trial.map((x) => x.id), expIds)) {
        cand = trial;
        break;
      }
    }
    if (sameSequence(cand.map((x) => x.id), expIds)) {
      cand = [...expected.slice(1), expected[0]!];
    }
    return { expectedOrder: expected, quizPool: cand };
  }, [descriptor.title, items, quizScope, quizSize, round]);

  const itemById = useMemo(() => new Map(items.map((it) => [it.id, it])), [items]);
  const placedSet = new Set(placedIds);
  const remainingPool = quizPool.filter((it) => !placedSet.has(it.id));
  const allPlaced = placedIds.length === expectedOrder.length;
  const correctPos = expectedOrder.reduce(
    (acc, exp, i) => acc + (placedIds[i] === exp.id ? 1 : 0),
    0,
  );

  const handleToggleItemDate = (id: number) => {
    setRevealedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleClearQuiz = () => {
    setPlacedIds([]);
    setQuizChecked(false);
  };

  const handleNewRound = () => {
    setRound((r) => r + 1);
    setPlacedIds([]);
    setQuizChecked(false);
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="text-xs font-bold uppercase tracking-wide text-[var(--amber)]">
          Labo Histoire — {descriptor.title || 'Frise chronologique'}
        </div>
        <div className="flex gap-1.5 flex-wrap">
          <button
            type="button"
            onClick={() => setMode('study')}
            className={`px-2.5 py-1 rounded-full text-xs font-bold border cursor-pointer ${
              mode === 'study'
                ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)]'
            }`}
          >
            Frise complète ({items.length} repères)
          </button>
          <button
            type="button"
            onClick={() => setMode('quiz')}
            className={`px-2.5 py-1 rounded-full text-xs font-bold border cursor-pointer ${
              mode === 'quiz'
                ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)]'
            }`}
          >
            Quiz chronologique
          </button>
        </div>
      </div>

      {mode === 'study' ? (
        <>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-xs text-[var(--muted)]">
              Clique sur une case « ???? » pour tester ta mémoire, ou révèle toute la frise.
            </span>
            <button
              type="button"
              onClick={() => {
                const next = !revealAll;
                setRevealAll(next);
                if (!next) setRevealedIds({});
              }}
              className="cap-btn-soft px-3.5 py-1.5 text-xs"
            >
              {revealAll ? 'Masquer toutes les dates' : 'Révéler toutes les dates'}
            </button>
          </div>
          <div className="space-y-1.5">
            {items.map((it) => {
              const isShown = revealAll || Boolean(revealedIds[it.id]);
              return (
                <div
                  key={it.id}
                  className="rounded-xl bg-[var(--surface)] border border-[var(--border)] px-3 py-2 text-sm flex items-center gap-3"
                >
                  <button
                    type="button"
                    aria-label={isShown ? `Masquer cette date (${it.y})` : 'Dévoiler cette date'}
                    onClick={() => handleToggleItemDate(it.id)}
                    className="min-w-[6.75rem] whitespace-nowrap text-center shrink-0 px-2 py-1 rounded-lg bg-[var(--surface-2)] border border-[var(--border)] font-extrabold text-xs text-[var(--amber)] cursor-pointer"
                  >
                    {isShown ? it.y : '????'}
                  </button>
                  <span className="min-w-0 flex-1 break-words">{it.txt}</span>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <div className="space-y-3">
          {items.length > defaultQuizSize && (
            <div className="flex flex-wrap gap-1.5 text-xs">
              <button
                type="button"
                onClick={() => {
                  setQuizScope('subset');
                  setPlacedIds([]);
                  setQuizChecked(false);
                }}
                className={`px-2.5 py-1 rounded-full font-bold border cursor-pointer ${
                  quizScope === 'subset'
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                    : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)]'
                }`}
              >
                Série de {defaultQuizSize}
              </button>
              <button
                type="button"
                onClick={() => {
                  setQuizScope('all');
                  setPlacedIds([]);
                  setQuizChecked(false);
                }}
                className={`px-2.5 py-1 rounded-full font-bold border cursor-pointer ${
                  quizScope === 'all'
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                    : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)]'
                }`}
              >
                Toute la frise ({items.length})
              </button>
            </div>
          )}

          <p className="text-xs text-[var(--muted)] m-0">
            Clique sur les événements du plus ancien au plus récent pour reconstituer l&apos;ordre chronologique :
          </p>

          {/* Ordered slots */}
          <div className="space-y-1.5">
            {expectedOrder.map((exp, slotIdx) => {
              const placedId = placedIds[slotIdx];
              const placed = placedId !== undefined ? itemById.get(placedId) : undefined;
              const isSlotOk = quizChecked && placed && placed.id === exp.id;
              return (
                <div
                  key={`slot-${slotIdx}`}
                  className={`rounded-xl border px-3 py-2 text-xs flex items-center justify-between gap-2 ${
                    quizChecked
                      ? isSlotOk
                        ? 'bg-[var(--emerald-soft)] border-[var(--emerald)]'
                        : 'bg-[var(--rose-soft)] border-[var(--rose)]'
                      : 'bg-[var(--surface)] border-[var(--border)]'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <span className="font-extrabold text-[var(--amber)] shrink-0">{slotIdx + 1}.</span>
                    {placed ? (
                      <button
                        type="button"
                        onClick={() => {
                          setPlacedIds((prev) => prev.filter((id) => id !== placed.id));
                          setQuizChecked(false);
                        }}
                        className="text-left bg-transparent border-0 p-0 text-xs font-semibold text-[var(--ink)] cursor-pointer break-words"
                      >
                        {placed.txt}
                      </button>
                    ) : (
                      <span className="text-[var(--muted)] italic">Emplacement libre</span>
                    )}
                  </div>
                  {quizChecked && placed && (
                    <span
                      className={`shrink-0 font-bold whitespace-nowrap ${
                        isSlotOk ? 'text-[var(--emerald)]' : 'text-[var(--rose)]'
                      }`}
                    >
                      {isSlotOk ? '✓' : '✗'} {placed.y}
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {/* Remaining shuffled pool */}
          {remainingPool.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {remainingPool.map((it) => (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => {
                    setPlacedIds((prev) => (prev.includes(it.id) ? prev : [...prev, it.id]));
                    setQuizChecked(false);
                  }}
                  className="px-2.5 py-1.5 rounded-xl bg-[var(--surface)] border border-[var(--border)] text-xs font-semibold text-left cursor-pointer hover:border-[var(--accent)]"
                >
                  + {it.txt}
                </button>
              ))}
            </div>
          )}

          {/* Quiz action row */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!allPlaced}
              onClick={() => setQuizChecked(true)}
              className="cap-btn-primary px-3.5 py-1.5 text-xs disabled:opacity-45"
            >
              Vérifier l&apos;ordre
            </button>
            <button type="button" onClick={handleClearQuiz} className="cap-btn-soft px-3 py-1.5 text-xs">
              Effacer
            </button>
            <button type="button" onClick={handleNewRound} className="cap-btn-soft px-3 py-1.5 text-xs">
              Nouvelle série
            </button>
          </div>

          {quizChecked && (
            <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-xs space-y-1.5">
              <div className="font-bold">
                Score : {correctPos} / {expectedOrder.length}{' '}
                {correctPos === expectedOrder.length ? '— Parfait !' : '— Ordre chronologique attendu :'}
              </div>
              {correctPos < expectedOrder.length && (
                <ol className="m-0 pl-4 space-y-0.5 text-[var(--ink-soft)]">
                  {expectedOrder.map((it) => (
                    <li key={it.id}>
                      <strong>{it.y}</strong> — {it.txt}
                    </li>
                  ))}
                </ol>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// 12. Labo Syntaxe (Français — Multi-item navigation + Explore / Quiz modes)
// ---------------------------------------------------------------------------

const DEFAULT_SYNTAXE_ITEMS = [
  {
    groups: [
      { txt: 'Le jeune narrateur', role: 'Sujet', col: '#2563EB' },
      { txt: 'observe', role: 'Verbe conjugué', col: '#BE123C' },
      { txt: 'les étoiles', role: 'COD', col: '#0F766E' },
      { txt: 'en silence.', role: 'CC de manière', col: '#C2410C' },
    ],
  },
  {
    groups: [
      { txt: 'Cette histoire', role: 'Sujet', col: '#2563EB' },
      { txt: 'semble', role: 'Verbe attributif', col: '#BE123C' },
      { txt: 'mystérieuse', role: 'Attribut du sujet', col: '#7C3AED' },
      { txt: 'aux élèves.', role: 'COI', col: '#C2410C' },
    ],
  },
];

const LaboSyntaxe: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_syntaxe' }>;
}> = ({ descriptor }) => {
  const items = useMemo(() => {
    const valid = (descriptor.items ?? []).filter((it) => it && Array.isArray(it.groups) && it.groups.length > 0);
    return valid.length > 0 ? valid : DEFAULT_SYNTAXE_ITEMS;
  }, [descriptor.items]);

  const [itemIdx, setItemIdx] = useState(0);
  const [mode, setMode] = useState<'explore' | 'quiz'>('explore');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [exploredByItem, setExploredByItem] = useState<Record<number, number[]>>({ 0: [0] });

  // Quiz state
  const [quizGroupIdx, setQuizGroupIdx] = useState(0);
  const [quizChosenRole, setQuizChosenRole] = useState<string | null>(null);
  const [quizSolvedKeys, setQuizSolvedKeys] = useState<Record<string, boolean>>({});

  const currentItem = items[itemIdx] ?? items[0]!;
  const groups = currentItem.groups;
  const safeSelectedIdx = selectedIdx < groups.length ? selectedIdx : 0;
  const selectedGroup = groups[safeSelectedIdx] ?? groups[0]!;
  const exploredCount = (exploredByItem[itemIdx] ?? [0]).length;

  const totalGroups = useMemo(
    () => items.reduce((sum, it) => sum + it.groups.length, 0),
    [items],
  );
  const quizScore = Object.values(quizSolvedKeys).filter(Boolean).length;
  const safeQuizGroupIdx = quizGroupIdx < groups.length ? quizGroupIdx : 0;
  const targetGroup = groups[safeQuizGroupIdx] ?? groups[0]!;

  const roleChoices = useMemo(() => {
    const localRoles = [...new Set(groups.map((g) => g.role))];
    const pool =
      localRoles.length >= 2
        ? localRoles
        : [...new Set(items.flatMap((it) => it.groups.map((g) => g.role)))];
    return shuffleTokensDeterministically(pool, `syntaxe|${itemIdx}|${safeQuizGroupIdx}`);
  }, [groups, items, itemIdx, safeQuizGroupIdx]);

  const switchSentence = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(items.length - 1, nextIdx));
    setItemIdx(clamped);
    setSelectedIdx(0);
    setQuizGroupIdx(0);
    setQuizChosenRole(null);
    setExploredByItem((prev) => ({
      ...prev,
      [clamped]: prev[clamped] ?? [0],
    }));
  };

  const handleSelectGroup = (gIdx: number) => {
    setSelectedIdx(gIdx);
    setExploredByItem((prev) => {
      const curr = prev[itemIdx] ?? [0];
      return curr.includes(gIdx) ? prev : { ...prev, [itemIdx]: [...curr, gIdx] };
    });
  };

  const handleChooseQuizRole = (role: string) => {
    setQuizChosenRole(role);
    if (role === targetGroup.role) {
      const key = `${itemIdx}:${safeQuizGroupIdx}`;
      setQuizSolvedKeys((prev) => ({ ...prev, [key]: true }));
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="text-xs font-bold uppercase tracking-wide text-[var(--indigo)]">
          Labo Français — {descriptor.title || 'Analyse syntaxique interactive'}
        </div>
        <span className="text-xs font-bold text-[var(--muted)]">
          Phrase {itemIdx + 1} / {items.length}
        </span>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setMode('explore')}
          className={`px-2.5 py-1 rounded-full text-xs font-bold border cursor-pointer ${
            mode === 'explore'
              ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
              : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)]'
          }`}
        >
          Explorer les fonctions
        </button>
        <button
          type="button"
          onClick={() => {
            setMode('quiz');
            setQuizGroupIdx(0);
            setQuizChosenRole(null);
          }}
          className={`px-2.5 py-1 rounded-full text-xs font-bold border cursor-pointer ${
            mode === 'quiz'
              ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
              : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)]'
          }`}
        >
          Mode quiz ({quizScore} / {totalGroups})
        </button>
      </div>

      {mode === 'explore' ? (
        <>
          <div className="flex flex-wrap gap-2">
            {groups.map((g, i) => (
              <button
                key={`${itemIdx}-${i}-${g.txt}`}
                type="button"
                onClick={() => handleSelectGroup(i)}
                className="px-3 py-1.5 rounded-xl border-2 text-sm font-semibold bg-[var(--surface)] cursor-pointer"
                style={{ borderColor: safeSelectedIdx === i ? g.col : 'var(--border)' }}
              >
                {g.txt}
              </button>
            ))}
          </div>
          <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-sm space-y-1">
            <div>
              Fonction de « <strong>{selectedGroup.txt}</strong> » :{' '}
              <strong style={{ color: selectedGroup.col }}>{selectedGroup.role}</strong>
            </div>
            <div className="text-xs text-[var(--muted)]">
              Groupes explorés : {exploredCount} / {groups.length}
            </div>
          </div>
        </>
      ) : (
        <div className="space-y-2.5">
          <div className="flex flex-wrap gap-1.5 text-sm">
            {groups.map((g, i) => (
              <span
                key={`q-${itemIdx}-${i}`}
                className={`px-2.5 py-1 rounded-lg border ${
                  i === safeQuizGroupIdx
                    ? 'bg-[var(--amber-soft)] border-[var(--amber)] font-extrabold text-[var(--ink)]'
                    : 'bg-[var(--surface)] border-[var(--border)] text-[var(--muted)]'
                }`}
              >
                {g.txt}
              </span>
            ))}
          </div>
          <p className="text-xs font-bold m-0">
            Quelle est la fonction de « {targetGroup.txt} » ?
          </p>
          <div className="flex flex-wrap gap-2">
            {roleChoices.map((role) => (
              <button
                key={role}
                type="button"
                onClick={() => handleChooseQuizRole(role)}
                className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
                  quizChosenRole === role
                    ? role === targetGroup.role
                      ? 'bg-[var(--emerald-soft)] text-[var(--emerald)] border-[var(--emerald)]'
                      : 'bg-[var(--rose-soft)] text-[var(--rose)] border-[var(--rose)]'
                    : 'bg-[var(--surface)] text-[var(--ink)] border-[var(--border)]'
                }`}
              >
                {role}
              </button>
            ))}
          </div>
          {quizChosenRole !== null && (
            <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-2.5 text-xs flex items-center justify-between gap-2 flex-wrap">
              <strong>
                {quizChosenRole === targetGroup.role
                  ? `✓ Exact ! « ${targetGroup.txt} » est ${targetGroup.role}.`
                  : `✗ Attendu : ${targetGroup.role}`}
              </strong>
              {safeQuizGroupIdx < groups.length - 1 && (
                <button
                  type="button"
                  onClick={() => {
                    setQuizGroupIdx((v) => Math.min(groups.length - 1, v + 1));
                    setQuizChosenRole(null);
                  }}
                  className="cap-btn-soft px-2.5 py-1 text-xs"
                >
                  Groupe suivant →
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {items.length > 1 && (
        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            disabled={itemIdx === 0}
            onClick={() => switchSentence(itemIdx - 1)}
            className="cap-btn-soft px-3 py-1.5 text-xs disabled:opacity-45"
          >
            ← Précédente
          </button>
          <span className="text-xs font-semibold text-[var(--muted)]">
            Phrase {itemIdx + 1} / {items.length}
          </span>
          <button
            type="button"
            disabled={itemIdx === items.length - 1}
            onClick={() => switchSentence(itemIdx + 1)}
            className="cap-btn-soft px-3 py-1.5 text-xs disabled:opacity-45"
          >
            Suivante →
          </button>
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// 13. Labo Réécriture (Français — Multi-item + Indice + empty guard + accents)
// ---------------------------------------------------------------------------

const DEFAULT_REECRITURE_ITEMS = [
  {
    consigne: 'Réécris au pluriel en remplaçant « Il » par « Ils ».',
    source: 'Il finit son travail et prend son cahier.',
    expected: 'Ils finissent leur travail et prennent leur cahier.',
    hint: 'Accorde les deux verbes à la 3e personne du pluriel (-issent, -ennent) et remplace « son » par « leur ».',
  },
  {
    consigne: 'Réécris au présent de l’indicatif :',
    source: 'Nous marchions vite et finissions notre devoir.',
    expected: 'Nous marchons vite et finissons notre devoir.',
    hint: '1er groupe : -ons ; 2e groupe : -issons.',
  },
];

const LaboReecriture: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_reecriture' }>;
}> = ({ descriptor }) => {
  const items = useMemo(
    () => (descriptor.items && descriptor.items.length > 0 ? descriptor.items : DEFAULT_REECRITURE_ITEMS),
    [descriptor.items],
  );

  const [itemIdx, setItemIdx] = useState(0);
  const [answersByIdx, setAnswersByIdx] = useState<Record<number, string>>({});
  const [checkedByIdx, setCheckedByIdx] = useState<Record<number, boolean>>({});
  const [solvedByIdx, setSolvedByIdx] = useState<Record<number, boolean>>({});
  const [showHint, setShowHint] = useState(false);
  const [emptyNotice, setEmptyNotice] = useState(false);

  const task = items[itemIdx] ?? items[0]!;
  const val = answersByIdx[itemIdx] ?? '';
  const checked = Boolean(checkedByIdx[itemIdx]);
  const ok = normalizeText(val) === normalizeText(task.expected);
  const exactAccent = nrm(val) === nrm(task.expected);
  const solvedCount = Object.values(solvedByIdx).filter(Boolean).length;

  const handleVerify = () => {
    if (val.trim().length === 0) {
      setEmptyNotice(true);
      setCheckedByIdx((prev) => ({ ...prev, [itemIdx]: false }));
      return;
    }
    setEmptyNotice(false);
    setCheckedByIdx((prev) => ({ ...prev, [itemIdx]: true }));
    if (normalizeText(val) === normalizeText(task.expected)) {
      setSolvedByIdx((prev) => ({ ...prev, [itemIdx]: true }));
    }
  };

  const handleReset = () => {
    setAnswersByIdx((prev) => ({ ...prev, [itemIdx]: '' }));
    setCheckedByIdx((prev) => ({ ...prev, [itemIdx]: false }));
    setEmptyNotice(false);
    setShowHint(false);
  };

  const switchItem = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(items.length - 1, nextIdx));
    setItemIdx(clamped);
    setShowHint(false);
    setEmptyNotice(false);
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="text-xs font-bold uppercase tracking-wide text-[var(--indigo)]">
          Labo Français — Réécriture
        </div>
        <div className="text-xs font-bold text-[var(--muted)]">
          Phrase {itemIdx + 1} / {items.length} · Score : {solvedCount} / {items.length}
        </div>
      </div>

      <p className="text-xs font-semibold m-0">{task.consigne}</p>
      <p className="text-sm italic bg-[var(--surface)] rounded-xl p-2.5 border border-[var(--border)] m-0">
        {task.source}
      </p>
      <input
        type="text"
        value={val}
        onChange={(e) => {
          setAnswersByIdx((prev) => ({ ...prev, [itemIdx]: e.target.value }));
          setCheckedByIdx((prev) => ({ ...prev, [itemIdx]: false }));
          setEmptyNotice(false);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            handleVerify();
          }
        }}
        placeholder="Tape ta réécriture..."
        className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
      />

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={handleVerify} className="cap-btn-primary px-3.5 py-1.5 text-xs">
          Vérifier
        </button>
        {task.hint && task.hint.trim().length > 0 && (
          <button
            type="button"
            aria-expanded={showHint}
            onClick={() => setShowHint((v) => !v)}
            className="cap-btn-soft px-3 py-1.5 text-xs"
          >
            {showHint ? 'Masquer l’indice' : '💡 Indice'}
          </button>
        )}
        <button type="button" onClick={handleReset} className="cap-btn-soft px-3 py-1.5 text-xs">
          Réinitialiser
        </button>
      </div>

      {showHint && task.hint && (
        <div className="text-xs p-2.5 rounded-xl bg-[var(--amber-soft)] border border-[var(--amber)] text-[var(--ink)]">
          {task.hint}
        </div>
      )}

      {emptyNotice && (
        <div className="text-xs p-2.5 rounded-xl bg-[var(--amber-soft)] border border-[var(--amber)] font-semibold text-[var(--amber)]">
          Écris ta réécriture avant de vérifier.
        </div>
      )}

      {checked && (
        <div
          className={`text-xs p-2.5 rounded-xl border font-semibold ${
            ok
              ? 'bg-[var(--emerald-soft)] border-[var(--emerald)] text-[var(--emerald)]'
              : 'bg-[var(--rose-soft)] border-[var(--rose)] text-[var(--rose)]'
          }`}
        >
          {ok
            ? exactAccent
              ? '✓ Parfait !'
              : `✓ Correct ! (Pense aux accents/majuscules : « ${task.expected} »)`
            : `✗ Attendu : ${task.expected}`}
        </div>
      )}

      {items.length > 1 && (
        <div className="flex items-center justify-between gap-2 pt-1">
          <button
            type="button"
            disabled={itemIdx === 0}
            onClick={() => switchItem(itemIdx - 1)}
            className="cap-btn-soft px-3 py-1.5 text-xs disabled:opacity-45"
          >
            ← Précédente
          </button>
          <span className="text-xs font-semibold text-[var(--muted)]">
            Phrase {itemIdx + 1} / {items.length}
          </span>
          <button
            type="button"
            disabled={itemIdx === items.length - 1}
            onClick={() => switchItem(itemIdx + 1)}
            className="cap-btn-soft px-3 py-1.5 text-xs disabled:opacity-45"
          >
            Suivante →
          </button>
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// 14. Labo Lang Builder (Multi-item + index-based token consumption + shuffle)
// ---------------------------------------------------------------------------

const DEFAULT_EN_BUILDER_TASKS = [
  { target: ['Yesterday', 'I', 'went', 'to', 'school.'], fr: 'Hier, je suis allé à l’école.' },
  { target: ['Where', 'did', 'you', 'go', 'yesterday?'], fr: 'Où es-tu allé hier ?' },
];

const DEFAULT_ES_BUILDER_TASKS = [
  { target: ['A', 'mí', 'me', 'gustan', 'los', 'deportes.'], fr: 'Moi, j’aime les sports.' },
  { target: ['Soy', 'de', 'Sevilla', 'y', 'estoy', 'contento.'], fr: 'Je suis de Séville et je suis content.' },
];

const LaboLangBuilder: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_lang_builder' }>;
}> = ({ descriptor }) => {
  const tasks = useMemo(() => {
    if (descriptor.tasks && descriptor.tasks.length > 0) return descriptor.tasks;
    return descriptor.lang === 'es' ? DEFAULT_ES_BUILDER_TASKS : DEFAULT_EN_BUILDER_TASKS;
  }, [descriptor.tasks, descriptor.lang]);

  const [itemIdx, setItemIdx] = useState(0);
  const [usedPoolIndices, setUsedPoolIndices] = useState<number[]>([]);
  const [solvedByIdx, setSolvedByIdx] = useState<Record<number, boolean>>({});

  const task = tasks[itemIdx] ?? tasks[0]!;
  const shuffledPool = useMemo(
    () =>
      shuffleTokensDeterministically(
        task.target,
        `${descriptor.lang ?? 'en'}|${itemIdx}|${task.target.join(' ')}`,
      ).map((word, poolIdx) => ({ poolIdx, word })),
    [descriptor.lang, itemIdx, task.target],
  );

  const usedSet = new Set(usedPoolIndices);
  const builtTokens = usedPoolIndices
    .map((pi) => shuffledPool[pi])
    .filter((t): t is { poolIdx: number; word: string } => Boolean(t));
  const availableTokens = shuffledPool.filter((t) => !usedSet.has(t.poolIdx));
  const isComplete = task.target.length > 0 && builtTokens.length === task.target.length;
  const isOk = isComplete && builtTokens.every((t, i) => t.word === task.target[i]);
  const solvedCount = Object.values(solvedByIdx).filter(Boolean).length;

  const handleAddToken = (poolIdx: number) => {
    if (usedPoolIndices.includes(poolIdx)) return;
    const next = [...usedPoolIndices, poolIdx];
    setUsedPoolIndices(next);
    if (next.length === task.target.length) {
      const matched = next.every((pi, i) => shuffledPool[pi]?.word === task.target[i]);
      if (matched) {
        setSolvedByIdx((prev) => ({ ...prev, [itemIdx]: true }));
      }
    }
  };

  const handleRemoveToken = (poolIdx: number) => {
    setUsedPoolIndices((prev) => prev.filter((pi) => pi !== poolIdx));
  };

  const switchTask = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(tasks.length - 1, nextIdx));
    setItemIdx(clamped);
    setUsedPoolIndices([]);
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="text-xs font-bold uppercase tracking-wide text-[var(--accent)]">
          Labo Langues — Construis la phrase ({descriptor.lang === 'es' ? 'Espagnol' : 'Anglais'})
        </div>
        <div className="text-xs font-bold text-[var(--muted)]">
          Phrase {itemIdx + 1} / {tasks.length} · Score : {solvedCount} / {tasks.length}
        </div>
      </div>

      <p className="text-sm m-0 font-semibold">{task.fr}</p>

      {/* Built sentence zone */}
      <div
        data-testid="lab-builder-built"
        className="min-h-10 rounded-xl bg-[var(--surface)] border border-[var(--border)] p-2 flex flex-wrap items-center gap-1.5"
      >
        {builtTokens.length === 0 ? (
          <span className="text-xs text-[var(--muted)] italic">
            Clique sur les mots ci-dessous dans le bon ordre...
          </span>
        ) : (
          builtTokens.map((t) => (
            <button
              key={`built-${t.poolIdx}`}
              type="button"
              onClick={() => handleRemoveToken(t.poolIdx)}
              title={`Retirer ${t.word}`}
              className="px-2.5 py-1 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-xs font-bold border-0 cursor-pointer inline-flex items-center gap-1"
            >
              <span>{t.word}</span>
              <span aria-hidden="true" className="opacity-80">
                ×
              </span>
            </button>
          ))
        )}
      </div>

      {/* Remaining unconsumed pool tokens */}
      <div data-testid="lab-builder-pool" className="flex flex-wrap gap-1.5">
        {availableTokens.map((t) => (
          <button
            key={`pool-${t.poolIdx}`}
            type="button"
            onClick={() => handleAddToken(t.poolIdx)}
            className="px-2.5 py-1 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-xs font-semibold cursor-pointer hover:border-[var(--accent)]"
          >
            {t.word}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setUsedPoolIndices([])}
          className="cap-btn-soft px-3 py-1.5 text-xs"
        >
          Effacer
        </button>

        {tasks.length > 1 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={itemIdx === 0}
              onClick={() => switchTask(itemIdx - 1)}
              className="cap-btn-soft px-3 py-1.5 text-xs disabled:opacity-45"
            >
              ← Précédente
            </button>
            <button
              type="button"
              disabled={itemIdx === tasks.length - 1}
              onClick={() => switchTask(itemIdx + 1)}
              className="cap-btn-soft px-3 py-1.5 text-xs disabled:opacity-45"
            >
              Suivante →
            </button>
          </div>
        )}
      </div>

      {isComplete && (
        <div
          className={`text-xs font-bold p-2.5 rounded-xl border flex items-center justify-between gap-2 flex-wrap ${
            isOk
              ? 'bg-[var(--emerald-soft)] border-[var(--emerald)] text-[var(--emerald)]'
              : 'bg-[var(--rose-soft)] border-[var(--rose)] text-[var(--rose)]'
          }`}
        >
          <span>
            {isOk
              ? '✓ Phrase correcte !'
              : `✗ Pas tout à fait — Ordre attendu : ${task.target.join(' ')}`}
          </span>
          {!isOk && (
            <button
              type="button"
              onClick={() => setUsedPoolIndices([])}
              className="cap-btn-soft px-2.5 py-1 text-xs"
            >
              Réessayer
            </button>
          )}
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// 15. Labo Lang Choice (Per-topic EN & ES 6-item banks + multi-item navigation)
// ---------------------------------------------------------------------------

interface LangChoiceItem {
  before: string;
  after: string;
  opts: string[];
  ans: number;
  rule: string;
  visual?: string;
}

type LangChoiceTopic = 'for_since' | 'past_choice' | 'ser_estar' | 'por_para';

const LANG_CHOICE_TITLES: Record<LangChoiceTopic, string> = {
  for_since: 'Anglais — FOR ou SINCE ?',
  past_choice: 'Anglais — Past simple ou Past continuous ?',
  por_para: 'Espagnol — POR ou PARA ?',
  ser_estar: 'Espagnol — SER ou ESTAR ?',
};

const LANG_CHOICE_BANKS: Record<LangChoiceTopic, LangChoiceItem[]> = {
  for_since: [
    {
      before: 'I have lived in Lyon',
      after: 'three years.',
      opts: ['for', 'since'],
      ans: 0,
      rule: 'FOR s’utilise devant une durée mesurable (three years = trois ans).',
    },
    {
      before: 'She has played the piano',
      after: '2021.',
      opts: ['for', 'since'],
      ans: 1,
      rule: 'SINCE introduit un point de départ précis dans le passé (l’année 2021).',
    },
    {
      before: 'We haven’t seen Tom',
      after: 'last Monday.',
      opts: ['for', 'since'],
      ans: 1,
      rule: 'SINCE s’emploie devant un repère temporel précis (last Monday = lundi dernier).',
    },
    {
      before: 'He has waited for the bus',
      after: 'twenty minutes.',
      opts: ['for', 'since'],
      ans: 0,
      rule: 'FOR accompagne une durée écoulée (twenty minutes = vingt minutes).',
    },
    {
      before: 'They have known each other',
      after: 'primary school.',
      opts: ['for', 'since'],
      ans: 1,
      rule: 'SINCE marque le moment de départ d’une situation (primary school = l’école primaire).',
    },
    {
      before: 'I have studied English',
      after: 'a long time.',
      opts: ['for', 'since'],
      ans: 0,
      rule: 'FOR introduit une durée, même approximative (a long time = longtemps).',
    },
  ],
  por_para: [
    {
      before: 'Estudio español',
      after: 'viajar a México.',
      opts: ['por', 'para'],
      ans: 1,
      rule: 'PARA + infinitif exprime le but, l’objectif (pour voyager au Mexique).',
    },
    {
      before: 'Gracias',
      after: 'tu ayuda ayer.',
      opts: ['por', 'para'],
      ans: 0,
      rule: 'POR exprime la cause ou le motif (merci pour = à cause de ton aide).',
    },
    {
      before: 'Este regalo es',
      after: 'mi hermana.',
      opts: ['por', 'para'],
      ans: 1,
      rule: 'PARA introduit le destinataire d’un objet ou d’une action (pour ma sœur).',
    },
    {
      before: 'Paseamos',
      after: 'el parque cada domingo.',
      opts: ['por', 'para'],
      ans: 0,
      rule: 'POR indique un lieu de passage ou de déplacement à travers un espace (par / dans le parc).',
    },
    {
      before: 'El tren sale',
      after: 'Madrid a las ocho.',
      opts: ['por', 'para'],
      ans: 1,
      rule: 'PARA exprime la direction ou la destination finale (en direction de Madrid).',
    },
    {
      before: 'Compré este libro',
      after: 'diez euros.',
      opts: ['por', 'para'],
      ans: 0,
      rule: 'POR s’emploie pour un échange ou un prix (pour / contre dix euros).',
    },
  ],
  past_choice: [
    {
      before: 'I',
      after: 'TV when the lights went out.',
      opts: ['watched', 'was watching'],
      ans: 1,
      rule: 'Action en cours interrompue par un événement soudain : Past continuous (was watching).',
    },
    {
      before: 'Yesterday, we',
      after: 'to the science museum.',
      opts: ['went', 'were going'],
      ans: 0,
      rule: 'Action terminée et datée (yesterday) : Past simple (went).',
    },
    {
      before: 'While she',
      after: 'her homework, her brother played music.',
      opts: ['did', 'was doing'],
      ans: 1,
      rule: 'Après WHILE pour une action de durée en cours : Past continuous (was doing).',
    },
    {
      before: 'The phone',
      after: 'while I was taking a shower.',
      opts: ['rang', 'was ringing'],
      ans: 0,
      rule: 'Événement bref qui interrompt une action en cours : Past simple (rang).',
    },
    {
      before: 'At 8 p.m. last night, they',
      after: 'dinner together.',
      opts: ['had', 'were having'],
      ans: 1,
      rule: 'Action en train de se dérouler à un instant précis du passé (at 8 p.m.) : Past continuous (were having).',
    },
    {
      before: 'What',
      after: 'you do last weekend?',
      opts: ['did', 'were'],
      ans: 0,
      rule: 'Question au Past simple avec verbe d’action (do) et repère terminé (last weekend) : auxiliaire did.',
    },
  ],
  ser_estar: [
    {
      before: 'Mi prima',
      after: 'de Valencia.',
      opts: ['es', 'está'],
      ans: 0,
      rule: 'SER exprime l’origine géographique ou la nationalité (es de Valencia).',
    },
    {
      before: 'El museo del Prado',
      after: 'en Madrid.',
      opts: ['es', 'está'],
      ans: 1,
      rule: 'ESTAR sert toujours à situer un lieu dans l’espace (même un monument fixe).',
    },
    {
      before: 'Hoy mis amigos',
      after: 'muy cansados.',
      opts: ['son', 'están'],
      ans: 1,
      rule: 'ESTAR exprime un état physique ou émotionnel passager (être fatigué aujourd’hui).',
    },
    {
      before: 'Esta mesa',
      after: 'de madera.',
      opts: ['es', 'está'],
      ans: 0,
      rule: 'SER indique la matière ou une caractéristique essentielle (en bois).',
    },
    {
      before: 'Nosotros',
      after: 'estudiando para el examen.',
      opts: ['somos', 'estamos'],
      ans: 1,
      rule: 'Action en cours de déroulement : toujours ESTAR + gérondif (estamos estudiando).',
    },
    {
      before: 'Carlos',
      after: 'un alumno muy simpático.',
      opts: ['es', 'está'],
      ans: 0,
      rule: 'SER décrit l’identité, le statut ou un trait de caractère durable.',
    },
  ],
};

const LaboLangChoice: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_lang_choice' }>;
}> = ({ descriptor }) => {
  const resolvedTopic: LangChoiceTopic =
    descriptor.topic && descriptor.topic in LANG_CHOICE_BANKS
      ? descriptor.topic
      : descriptor.lang === 'es'
        ? 'ser_estar'
        : 'for_since';

  const items = useMemo(
    () =>
      descriptor.items && descriptor.items.length > 0
        ? descriptor.items
        : LANG_CHOICE_BANKS[resolvedTopic],
    [descriptor.items, resolvedTopic],
  );

  const [itemIdx, setItemIdx] = useState(0);
  const [answersByIdx, setAnswersByIdx] = useState<Record<number, number>>({});

  const item = items[itemIdx] ?? items[0]!;
  const chosen = answersByIdx[itemIdx] ?? null;
  const correctCount = items.reduce(
    (sum, it, i) => sum + (answersByIdx[i] === it.ans ? 1 : 0),
    0,
  );

  const handleRestart = () => {
    setAnswersByIdx({});
    setItemIdx(0);
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="text-xs font-bold uppercase tracking-wide text-[var(--accent)]">
          Labo Langues — {descriptor.title || LANG_CHOICE_TITLES[resolvedTopic]}
        </div>
        <div className="text-xs font-bold text-[var(--muted)]">
          Phrase {itemIdx + 1} / {items.length} · Score : {correctCount} / {items.length}
        </div>
      </div>

      <p className="text-sm m-0">
        {item.before}{' '}
        <strong className="underline text-[var(--accent)]">
          {chosen !== null ? (item.opts[chosen] ?? '___') : '___'}
        </strong>{' '}
        {item.after}
      </p>
      {item.visual && <p className="text-xs text-[var(--muted)] m-0">{item.visual}</p>}

      <div className="flex flex-wrap gap-2">
        {item.opts.map((opt, idx) => {
          const isPicked = chosen === idx;
          const isCorrectChoice = idx === item.ans;
          return (
            <button
              key={`${opt}-${idx}`}
              type="button"
              onClick={() => setAnswersByIdx((prev) => ({ ...prev, [itemIdx]: idx }))}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
                isPicked
                  ? isCorrectChoice
                    ? 'bg-[var(--emerald-soft)] text-[var(--emerald)] border-[var(--emerald)]'
                    : 'bg-[var(--rose-soft)] text-[var(--rose)] border-[var(--rose)]'
                  : 'bg-[var(--surface)] text-[var(--ink)] border-[var(--border)]'
              }`}
            >
              {opt}
            </button>
          );
        })}
      </div>

      {chosen !== null && (
        <div className="text-xs rounded-xl bg-[var(--surface)] border border-[var(--border)] p-2.5">
          <strong>
            {chosen === item.ans ? '✓ Exact !' : `✗ Réponse : ${item.opts[item.ans] ?? ''}`}
          </strong>{' '}
          — {item.rule}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <button type="button" onClick={handleRestart} className="cap-btn-soft px-3 py-1.5 text-xs">
          Recommencer
        </button>

        {items.length > 1 && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={itemIdx === 0}
              onClick={() => setItemIdx((v) => Math.max(0, v - 1))}
              className="cap-btn-soft px-3 py-1.5 text-xs disabled:opacity-45"
            >
              ← Précédente
            </button>
            <button
              type="button"
              disabled={itemIdx === items.length - 1}
              onClick={() => setItemIdx((v) => Math.min(items.length - 1, v + 1))}
              className="cap-btn-soft px-3 py-1.5 text-xs disabled:opacity-45"
            >
              Suivante →
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 16. Labo Circuit électrique (`labo` — Série/Dérivation SVG + U_G + K + L₁)
// ---------------------------------------------------------------------------

const LaboCircuit: React.FC = () => {
  const [mode, setMode] = useState<'serie' | 'derivation'>('serie');
  const [uGen, setUGen] = useState(12);
  const [switchClosed, setSwitchClosed] = useState(true);
  const [lamp1Broken, setLamp1Broken] = useState(false);

  // Identical lamps R = 20 Ω
  const isSerie = mode === 'serie';
  const l1On = switchClosed && !lamp1Broken;
  const l2On = isSerie ? l1On : switchClosed;

  const i1 = isSerie ? (l1On ? uGen / 40 : 0) : l1On ? uGen / 20 : 0;
  const i2 = isSerie ? (l2On ? uGen / 40 : 0) : l2On ? uGen / 20 : 0;
  const iMain = isSerie ? i1 : i1 + i2;
  const u1 = isSerie ? (l1On ? uGen / 2 : 0) : l1On ? uGen : 0;
  const u2 = isSerie ? (l2On ? uGen / 2 : 0) : l2On ? uGen : 0;

  const mainWire = iMain > 0 ? 'var(--accent)' : 'var(--border-strong)';
  const branch1Wire = l1On ? 'var(--accent)' : 'var(--border-strong)';
  const branch2Wire = l2On ? 'var(--accent)' : 'var(--border-strong)';

  const renderLamp = (cx: number, cy: number, label: string, on: boolean, broken: boolean) => (
    <g>
      {on && (
        <circle cx={cx} cy={cy} r="19" fill="var(--amber-soft)" opacity="0.85" />
      )}
      <circle
        cx={cx}
        cy={cy}
        r="13"
        fill={on ? 'var(--amber-soft)' : 'var(--surface)'}
        stroke={broken ? 'var(--rose)' : on ? 'var(--amber)' : 'var(--border-strong)'}
        strokeWidth="2.2"
      />
      <line
        x1={cx - 8}
        y1={cy - 8}
        x2={cx + 8}
        y2={cy + 8}
        stroke={broken ? 'var(--rose)' : on ? 'var(--amber)' : 'var(--muted)'}
        strokeWidth="1.8"
      />
      <line
        x1={cx + 8}
        y1={cy - 8}
        x2={cx - 8}
        y2={cy + 8}
        stroke={broken ? 'var(--rose)' : on ? 'var(--amber)' : 'var(--muted)'}
        strokeWidth="1.8"
      />
      <text x={cx} y={cy + 26} textAnchor="middle" fontSize="9.5" fontWeight="700" fill="var(--ink)">
        {label} {broken ? '(Grillée)' : on ? '(Allumée)' : '(Éteinte)'}
      </text>
    </g>
  );

  return (
    <div className="space-y-3">
      <div className="text-xs font-bold uppercase tracking-wide text-[var(--accent)]">
        Labo Électricité — Circuit en série vs dérivation
      </div>

      {/* Mode switcher */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setMode('serie')}
          className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
            isSerie
              ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
              : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)]'
          }`}
        >
          Série (1 boucle)
        </button>
        <button
          type="button"
          onClick={() => setMode('derivation')}
          className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
            !isSerie
              ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
              : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)]'
          }`}
        >
          Dérivation (2 branches)
        </button>
      </div>

      {/* Interactive circuit SVG */}
      <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-2">
        <svg
          viewBox="0 0 360 185"
          role="img"
          aria-label={`Schéma du circuit en ${isSerie ? 'série' : 'dérivation'}`}
          className="w-full h-auto max-w-full block"
        >
          <rect x="0" y="0" width="360" height="185" rx="10" fill="var(--surface)" />

          {isSerie ? (
            <g>
              {/* Single series loop */}
              <path
                d="M 48 36 L 98 36 M 134 36 L 312 36 L 312 146 L 48 146 L 48 36"
                fill="none"
                stroke={mainWire}
                strokeWidth="2.4"
              />
              {/* Switch K */}
              <circle cx="98" cy="36" r="3" fill="var(--ink)" />
              <circle cx="134" cy="36" r="3" fill="var(--ink)" />
              <line
                x1="98"
                y1="36"
                x2={switchClosed ? 134 : 130}
                y2={switchClosed ? 36 : 20}
                stroke={switchClosed ? 'var(--emerald)' : 'var(--rose)'}
                strokeWidth="2.6"
                strokeLinecap="round"
              />
              <text x="116" y="18" textAnchor="middle" fontSize="9" fontWeight="700" fill="var(--ink-soft)">
                K ({switchClosed ? 'Fermé' : 'Ouvert'})
              </text>

              {/* Generator G */}
              <circle cx="48" cy="92" r="16" fill="var(--surface)" stroke="var(--accent)" strokeWidth="2.2" />
              <text x="48" y="95" textAnchor="middle" fontSize="11" fontWeight="700" fill="var(--accent)">
                G
              </text>
              <text x="48" y="122" textAnchor="middle" fontSize="9" fontWeight="700" fill="var(--ink-soft)">
                {uGen} V
              </text>

              {/* Lamps L1 and L2 in series */}
              {renderLamp(202, 36, 'L₁', l1On, lamp1Broken)}
              {renderLamp(312, 92, 'L₂', l2On, false)}

              {/* Ammeter A */}
              <circle cx="180" cy="146" r="13" fill="var(--surface)" stroke="var(--emerald)" strokeWidth="2.2" />
              <text x="180" y="150" textAnchor="middle" fontSize="10" fontWeight="700" fill="var(--emerald)">
                A
              </text>
              <text x="180" y="172" textAnchor="middle" fontSize="9" fontWeight="700" fill="var(--emerald)">
                I = {fmtFr(iMain, 2)} A
              </text>
            </g>
          ) : (
            <g>
              {/* Main branch left */}
              <path
                d="M 44 40 L 82 40 M 114 40 L 148 40 M 148 148 L 44 148 L 44 40"
                fill="none"
                stroke={mainWire}
                strokeWidth="2.4"
              />
              {/* Upper branch L1 */}
              <path
                d="M 148 40 L 318 40 L 318 94"
                fill="none"
                stroke={branch1Wire}
                strokeWidth="2.4"
              />
              {/* Lower branch L2 */}
              <path
                d="M 148 40 L 148 148 M 148 118 L 318 118 L 318 148 L 148 148"
                fill="none"
                stroke={branch2Wire}
                strokeWidth="2.4"
              />
              <line x1="318" y1="94" x2="318" y2="118" stroke={mainWire} strokeWidth="2.4" />

              {/* Junction nodes */}
              <circle cx="148" cy="40" r="4.5" fill="var(--amber)" />
              <circle cx="318" cy="118" r="4.5" fill="var(--amber)" />
              <text x="148" y="27" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="var(--amber)">
                Nœud
              </text>

              {/* Switch K */}
              <circle cx="82" cy="40" r="3" fill="var(--ink)" />
              <circle cx="114" cy="40" r="3" fill="var(--ink)" />
              <line
                x1="82"
                y1="40"
                x2={switchClosed ? 114 : 110}
                y2={switchClosed ? 40 : 24}
                stroke={switchClosed ? 'var(--emerald)' : 'var(--rose)'}
                strokeWidth="2.6"
                strokeLinecap="round"
              />
              <text x="98" y="20" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="var(--ink-soft)">
                K
              </text>

              {/* Generator G */}
              <circle cx="44" cy="94" r="15" fill="var(--surface)" stroke="var(--accent)" strokeWidth="2.2" />
              <text x="44" y="98" textAnchor="middle" fontSize="10.5" fontWeight="700" fill="var(--accent)">
                G
              </text>
              <text x="44" y="122" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="var(--ink-soft)">
                {uGen} V
              </text>

              {/* Main ammeter */}
              <circle cx="96" cy="148" r="11" fill="var(--surface)" stroke="var(--emerald)" strokeWidth="2" />
              <text x="96" y="151.5" textAnchor="middle" fontSize="9" fontWeight="700" fill="var(--emerald)">
                A
              </text>
              <text x="96" y="172" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="var(--emerald)">
                I_G = {fmtFr(iMain, 2)} A
              </text>

              {/* Branch 1 lamp & current */}
              {renderLamp(218, 40, 'L₁', l1On, lamp1Broken)}
              <text x="284" y="32" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="var(--emerald)">
                I₁ = {fmtFr(i1, 2)} A
              </text>

              {/* Branch 2 lamp & current */}
              {renderLamp(218, 118, 'L₂', l2On, false)}
              <text x="284" y="110" textAnchor="middle" fontSize="8.5" fontWeight="700" fill="var(--emerald)">
                I₂ = {fmtFr(i2, 2)} A
              </text>
            </g>
          )}
        </svg>
      </div>

      {/* Controls: voltage slider, switch K, lamp L1 fault */}
      <div className="space-y-2">
        <label className="block text-sm">
          Tension du générateur U_G = <strong>{uGen} V</strong>
          <input
            type="range"
            min={3}
            max={24}
            value={uGen}
            onChange={(e) => setUGen(Number(e.target.value))}
            className="w-full"
          />
        </label>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSwitchClosed((v) => !v)}
            className="cap-btn-soft px-3 py-1.5 text-xs"
          >
            Interrupteur K : {switchClosed ? 'Fermé' : 'Ouvert'}
          </button>
          <button
            type="button"
            onClick={() => setLamp1Broken((v) => !v)}
            className="cap-btn-soft px-3 py-1.5 text-xs"
          >
            Lampe L₁ : {lamp1Broken ? 'Grillée' : 'OK'}
          </button>
        </div>
      </div>

      {/* Pedagogical readout in French decimals */}
      <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-sm space-y-1">
        {isSerie ? (
          <>
            <div>
              <strong>Loi d&apos;unicité :</strong> I = <strong>{fmtFr(iMain, 2)} A</strong> partout ·{' '}
              <strong>Loi d&apos;additivité :</strong> U₁ ({fmtFr(u1, 1)} V) + U₂ ({fmtFr(u2, 1)} V) ={' '}
              <strong>{switchClosed && !lamp1Broken ? `${uGen} V` : '0 V'}</strong>
            </div>
            {lamp1Broken && switchClosed && (
              <div className="text-xs font-semibold text-[var(--rose)]">
                L₁ est grillée → la boucle est ouverte, L₂ s&apos;éteint aussi !
              </div>
            )}
          </>
        ) : (
          <>
            <div>
              <strong>Loi d&apos;unicité des tensions :</strong> U₁ = {fmtFr(u1, 1)} V · U₂ ={' '}
              {fmtFr(u2, 1)} V · <strong>Loi d&apos;additivité au nœud :</strong> I_G = I₁ (
              {fmtFr(i1, 2)} A) + I₂ ({fmtFr(i2, 2)} A) = <strong>{fmtFr(iMain, 2)} A</strong>
            </div>
            {lamp1Broken && switchClosed && (
              <div className="text-xs font-semibold text-[var(--emerald)]">
                L₁ est grillée, mais L₂ reste allumée car les branches dérivées sont indépendantes !
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
};
