import React, { useMemo, useState } from 'react';
import type { InteractiveLabDescriptor } from '../../../core/types';

function fmtFr(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Number(value.toFixed(decimals));
  return String(rounded).replace('.', ',');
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

// ---------------------------------------------------------------------------
// 1. Labo Relatifs : Droite graduée interactive + Règle des signes (× / ÷)
// ---------------------------------------------------------------------------

export const LaboRelatifs: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_relatifs' }>;
}> = ({ descriptor }) => {
  const [mode, setMode] = useState<'add' | 'mul'>(descriptor.mode === 'mul' ? 'mul' : 'add');
  const [a, setA] = useState(-3);
  const [op, setOp] = useState<'+' | '-'>('+');
  const [b, setB] = useState(-4);

  const effectiveShift = op === '+' ? b : -b;
  const sumRes = a + effectiveShift;
  const prodRes = a * b;

  // Number line coordinates from -12 to +12
  const minVal = -12;
  const maxVal = 12;
  const mapX = (v: number) => 24 + ((Math.max(minVal, Math.min(maxVal, v)) - minVal) / (maxVal - minVal)) * 312;

  const ax = mapX(a);
  const rx = mapX(sumRes);
  const midX = (ax + rx) / 2;

  return (
    <div data-testid="labo-relatifs" className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="font-extrabold text-sm text-[var(--ink)]">
          🧪 Labo Nombres relatifs — Droite graduée &amp; règle des signes
        </div>
        <div className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5">
          {(['add', 'mul'] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={`px-2.5 py-1 rounded-full text-xs font-bold border-0 cursor-pointer ${
                mode === m
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                  : 'bg-transparent text-[var(--muted)]'
              }`}
            >
              {m === 'add' ? 'Addition / Soustraction' : 'Produit & Signes'}
            </button>
          ))}
        </div>
      </div>

      {mode === 'add' ? (
        <>
          <svg viewBox="0 0 360 118" className="w-full max-w-lg mx-auto block rounded-xl bg-[var(--svg-bg)] border border-[var(--border)]">
            <line x1="20" y1="74" x2="340" y2="74" stroke="var(--svg-axis)" strokeWidth="2" />
            {Array.from({ length: 25 }, (_, i) => minVal + i).map((tick) => {
              const tx = mapX(tick);
              const isZero = tick === 0;
              const isMajor = tick % 2 === 0;
              return (
                <g key={tick}>
                  <line
                    x1={tx}
                    y1={isZero ? 64 : isMajor ? 69 : 71}
                    x2={tx}
                    y2={isZero ? 84 : isMajor ? 79 : 77}
                    stroke={isZero ? 'var(--svg-accent)' : 'var(--svg-axis)'}
                    strokeWidth={isZero ? 2.5 : 1}
                  />
                  {isMajor && (
                    <text
                      x={tx}
                      y="98"
                      textAnchor="middle"
                      fontSize="9"
                      fontWeight={isZero ? '800' : '600'}
                      fill={isZero ? 'var(--svg-accent)' : 'var(--svg-muted)'}
                    >
                      {tick}
                    </text>
                  )}
                </g>
              );
            })}
            {/* Jump arc */}
            <path
              d={`M ${ax} 70 Q ${midX} 22 ${rx} 70`}
              fill="none"
              stroke={effectiveShift >= 0 ? 'var(--emerald)' : 'var(--rose)'}
              strokeWidth="2.5"
              strokeDasharray="4 3"
            />
            <text
              x={midX}
              y="32"
              textAnchor="middle"
              fontSize="11"
              fontWeight="800"
              fill={effectiveShift >= 0 ? 'var(--emerald)' : 'var(--rose)'}
            >
              {effectiveShift >= 0 ? `+${effectiveShift}` : effectiveShift}
            </text>
            {/* Start point */}
            <circle cx={ax} cy="74" r="5" fill="var(--svg-accent)" />
            <text x={ax} y="60" textAnchor="middle" fontSize="10" fontWeight="800" fill="var(--svg-accent)">
              {a}
            </text>
            {/* Result point */}
            <circle cx={rx} cy="74" r="6" fill="var(--emerald)" />
          </svg>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 items-center text-xs">
            <label className="space-y-1">
              <span className="font-bold text-[var(--ink-soft)]">Départ a = {a}</span>
              <input
                type="range"
                min={-6}
                max={6}
                value={a}
                onChange={(e) => setA(Number(e.target.value))}
                className="w-full"
              />
            </label>
            <div className="flex items-center justify-center gap-1.5">
              {(['+', '-'] as const).map((sym) => (
                <button
                  key={sym}
                  type="button"
                  aria-pressed={op === sym}
                  onClick={() => setOp(sym)}
                  className={`px-3 py-1.5 rounded-xl font-extrabold border cursor-pointer ${
                    op === sym
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                      : 'bg-[var(--surface)] text-[var(--ink)] border-[var(--border)]'
                  }`}
                >
                  {sym === '+' ? 'Ajouter (+)' : 'Soustraire (−)'}
                </button>
              ))}
            </div>
            <label className="space-y-1">
              <span className="font-bold text-[var(--ink-soft)]">Nombre b = {b}</span>
              <input
                type="range"
                min={-6}
                max={6}
                value={b}
                onChange={(e) => setB(Number(e.target.value))}
                className="w-full"
              />
            </label>
          </div>

          <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-xs sm:text-sm space-y-1">
            <div className="font-mono font-extrabold text-[var(--ink)]">
              ({a}) {op === '+' ? '+' : '−'} ({b})
              {op === '-' ? ` = (${a}) + (${-b})` : ''} ={' '}
              <span className="text-[var(--emerald)]">{sumRes}</span>
            </div>
            <div className="text-xs text-[var(--muted)]">
              {op === '-'
                ? `Soustraire (${b}), c’est ajouter son opposé (${-b}) → on se déplace de ${effectiveShift >= 0 ? `+${effectiveShift} vers la droite` : `${effectiveShift} vers la gauche`}.`
                : `On part de ${a} et on se déplace de ${effectiveShift >= 0 ? `+${effectiveShift} vers la droite` : `${effectiveShift} vers la gauche`}.`}
            </div>
          </div>
        </>
      ) : (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="font-bold text-[var(--ink-soft)]">Facteur a = {a}</span>
              <input
                type="range"
                min={-9}
                max={9}
                value={a}
                onChange={(e) => setA(Number(e.target.value))}
                className="w-full"
              />
            </label>
            <label className="space-y-1">
              <span className="font-bold text-[var(--ink-soft)]">Facteur b = {b}</span>
              <input
                type="range"
                min={-9}
                max={9}
                value={b}
                onChange={(e) => setB(Number(e.target.value))}
                className="w-full"
              />
            </label>
          </div>
          <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3.5 text-center space-y-1">
            <div className="font-mono text-base font-extrabold text-[var(--ink)]">
              ({a}) × ({b}) ={' '}
              <span className={prodRes >= 0 ? 'text-[var(--emerald)]' : 'text-[var(--rose)]'}>
                {prodRes}
              </span>
            </div>
            <div className="text-xs text-[var(--muted)]">
              {a === 0 || b === 0
                ? 'Tout produit par 0 vaut 0.'
                : Math.sign(a) === Math.sign(b)
                  ? 'Même signe → résultat POSITIF (+).'
                  : 'Signes contraires → résultat NÉGATIF (−).'}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// 2. Labo Fractions : Barres visuelles, dénominateur commun & simplification
// ---------------------------------------------------------------------------

export const LaboFractions: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_fractions' }>;
}> = ({ descriptor }) => {
  const [mode, setMode] = useState<'add' | 'mul'>(descriptor.mode === 'mul' ? 'mul' : 'add');
  const [n1, setN1] = useState(1);
  const [d1, setD1] = useState(3);
  const [n2, setN2] = useState(1);
  const [d2, setD2] = useState(4);

  const lcm = (d1 * d2) / gcd(d1, d2);
  const rawNum = mode === 'add' ? n1 * (lcm / d1) + n2 * (lcm / d2) : n1 * n2;
  const rawDen = mode === 'add' ? lcm : d1 * d2;
  const g = gcd(rawNum, rawDen);
  const simpNum = rawNum / g;
  const simpDen = rawDen / g;

  const renderBar = (num: number, den: number, color: string, y: number, label: string) => {
    const w = 240;
    const cellW = w / den;
    return (
      <g>
        <text x="12" y={y + 15} fontSize="11" fontWeight="800" fill="var(--svg-ink)">
          {label}
        </text>
        {Array.from({ length: den }, (_, i) => (
          <rect
            key={i}
            x={72 + i * cellW}
            y={y}
            width={cellW}
            height={22}
            fill={i < num ? color : 'var(--svg-surface)'}
            stroke="var(--svg-axis)"
            strokeWidth="1"
          />
        ))}
      </g>
    );
  };

  return (
    <div data-testid="labo-fractions" className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="font-extrabold text-sm text-[var(--ink)]">
          🧪 Labo Fractions — Visualiser &amp; simplifier
        </div>
        <div className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5">
          {(['add', 'mul'] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={`px-2.5 py-1 rounded-full text-xs font-bold border-0 cursor-pointer ${
                mode === m
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                  : 'bg-transparent text-[var(--muted)]'
              }`}
            >
              {m === 'add' ? 'Addition (+)' : 'Multiplication (×)'}
            </button>
          ))}
        </div>
      </div>

      <svg viewBox="0 0 340 105" className="w-full max-w-lg mx-auto block rounded-xl bg-[var(--svg-bg)] border border-[var(--border)]">
        {renderBar(n1, d1, 'var(--svg-accent)', 12, `${n1}/${d1}`)}
        {renderBar(n2, d2, 'var(--emerald)', 44, `${n2}/${d2}`)}
        {renderBar(Math.min(simpNum, simpDen), simpDen, 'var(--amber)', 76, `${simpNum}/${simpDen}`)}
      </svg>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
        <label className="space-y-0.5">
          <span className="font-bold">Num. 1 : {n1}</span>
          <input type="range" min={1} max={d1} value={n1} onChange={(e) => setN1(Number(e.target.value))} className="w-full" />
        </label>
        <label className="space-y-0.5">
          <span className="font-bold">Dén. 1 : {d1}</span>
          <input
            type="range"
            min={2}
            max={8}
            value={d1}
            onChange={(e) => {
              const nd = Number(e.target.value);
              setD1(nd);
              if (n1 > nd) setN1(nd);
            }}
            className="w-full"
          />
        </label>
        <label className="space-y-0.5">
          <span className="font-bold">Num. 2 : {n2}</span>
          <input type="range" min={1} max={d2} value={n2} onChange={(e) => setN2(Number(e.target.value))} className="w-full" />
        </label>
        <label className="space-y-0.5">
          <span className="font-bold">Dén. 2 : {d2}</span>
          <input
            type="range"
            min={2}
            max={8}
            value={d2}
            onChange={(e) => {
              const nd = Number(e.target.value);
              setD2(nd);
              if (n2 > nd) setN2(nd);
            }}
            className="w-full"
          />
        </label>
      </div>

      <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-xs sm:text-sm space-y-1">
        {mode === 'add' ? (
          <div className="font-mono font-bold text-[var(--ink)]">
            {n1}/{d1} + {n2}/{d2} = {n1 * (lcm / d1)}/{lcm} + {n2 * (lcm / d2)}/{lcm} = {rawNum}/{rawDen}
            {g > 1 ? ` = ${simpNum}/${simpDen} (÷${g})` : ''}
          </div>
        ) : (
          <div className="font-mono font-bold text-[var(--ink)]">
            {n1}/{d1} × {n2}/{d2} = ({n1}×{n2})/({d1}×{d2}) = {rawNum}/{rawDen}
            {g > 1 ? ` = ${simpNum}/${simpDen} (÷${g})` : ''}
          </div>
        )}
        <div className="text-xs text-[var(--muted)]">
          {mode === 'add'
            ? `Dénominateur commun : ${lcm}. On n’additionne jamais les dénominateurs !`
            : 'Pour multiplier, on multiplie numérateurs ensemble et dénominateurs ensemble, puis on simplifie.'}
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 3. Labo Balance d'équations : Résolution symétrique ax + b = cx + d
// ---------------------------------------------------------------------------

export const LaboBalanceEq: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_balance_eq' }>;
}> = ({ descriptor }) => {
  const initA = descriptor.a ?? 3;
  const initB = descriptor.b ?? 4;
  const initC = descriptor.c ?? 1;
  const initD = descriptor.d ?? 10;

  const [step, setStep] = useState<0 | 1 | 2 | 3>(0);

  const a1 = initA - initC;
  const d2 = initD - initB;
  const sol = a1 !== 0 ? d2 / a1 : 0;

  const leftText =
    step === 0
      ? `${initA}x + ${initB}`
      : step === 1
        ? `${a1}x + ${initB}`
        : step === 2
          ? `${a1}x`
          : 'x';
  const rightText =
    step === 0
      ? `${initC}x + ${initD}`
      : step === 1
        ? `${initD}`
        : step === 2
          ? `${d2}`
          : fmtFr(sol, 2);

  return (
    <div data-testid="labo-balance-eq" className="space-y-3">
      <div className="font-extrabold text-sm text-[var(--ink)]">
        🧪 Labo Balance d&apos;équations — Isoler x en gardant l&apos;équilibre
      </div>

      <svg viewBox="0 0 340 120" className="w-full max-w-lg mx-auto block rounded-xl bg-[var(--svg-bg)] border border-[var(--border)]">
        {/* Fulcrum */}
        <polygon points="170,74 152,108 188,108" fill="var(--svg-accent)" opacity="0.25" stroke="var(--svg-accent)" strokeWidth="2" />
        {/* Beam (perfectly horizontal = equality preserved!) */}
        <line x1="48" y1="74" x2="292" y2="74" stroke="var(--svg-axis)" strokeWidth="4" strokeLinecap="round" />
        {/* Left Pan */}
        <rect x="38" y="34" width="110" height="34" rx="8" fill="var(--accent-soft)" stroke="var(--svg-accent)" strokeWidth="1.5" />
        <text x="93" y="56" textAnchor="middle" fontSize="14" fontWeight="800" fill="var(--svg-ink)">
          {leftText}
        </text>
        {/* Equals sign */}
        <text x="170" y="56" textAnchor="middle" fontSize="16" fontWeight="900" fill="var(--emerald)">
          =
        </text>
        {/* Right Pan */}
        <rect x="192" y="34" width="110" height="34" rx="8" fill="var(--emerald-soft)" stroke="var(--emerald)" strokeWidth="1.5" />
        <text x="247" y="56" textAnchor="middle" fontSize="14" fontWeight="800" fill="var(--svg-ink)">
          {rightText}
        </text>
      </svg>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          disabled={step !== 0}
          onClick={() => setStep(1)}
          className="cap-btn-soft px-3 py-1.5 text-xs font-bold disabled:opacity-50"
        >
          1. Retirer {initC}x des deux côtés
        </button>
        <button
          type="button"
          disabled={step !== 1}
          onClick={() => setStep(2)}
          className="cap-btn-soft px-3 py-1.5 text-xs font-bold disabled:opacity-50"
        >
          2. Retirer {initB} des deux côtés
        </button>
        <button
          type="button"
          disabled={step !== 2}
          onClick={() => setStep(3)}
          className="cap-btn-soft px-3 py-1.5 text-xs font-bold disabled:opacity-50"
        >
          3. Diviser par {a1} des deux côtés
        </button>
        <button
          type="button"
          onClick={() => setStep(0)}
          className="text-xs font-bold text-[var(--accent)] bg-transparent border-0 cursor-pointer hover:underline ml-auto"
        >
          Réinitialiser
        </button>
      </div>

      <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-xs">
        {step === 3 ? (
          <span className="font-bold text-[var(--emerald)]">
            ✓ Solution trouvée : x = {fmtFr(sol, 2)}. Vérification : {initA}×{fmtFr(sol, 2)} + {initB} ={' '}
            {fmtFr(initA * sol + initB, 2)} et {initC}×{fmtFr(sol, 2)} + {initD} = {fmtFr(initC * sol + initD, 2)}.
          </span>
        ) : (
          <span className="text-[var(--muted)]">
            Applique la même opération aux deux plateaux pour isoler x sans jamais rompre l&apos;égalité.
          </span>
        )}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 4. Labo Thalès & Agrandissement-Réduction
// ---------------------------------------------------------------------------

export const LaboThales: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_thales' }>;
}> = ({ descriptor }) => {
  const [k, setK] = useState(descriptor.ratio ?? 0.6);

  const ab = 10;
  const ac = 8;
  const bc = 6;
  const am = ab * k;
  const an = ac * k;
  const mn = bc * k;

  // Triangle coordinates
  const ax = 42;
  const ay = 148;
  const bx = 290;
  const by = 148;
  const cx = 240;
  const cy = 26;

  const mx = ax + (bx - ax) * k;
  const my = ay + (by - ay) * k;
  const nx = ax + (cx - ax) * k;
  const ny = ay + (cy - ay) * k;

  return (
    <div data-testid="labo-thales" className="space-y-3">
      <div className="font-extrabold text-sm text-[var(--ink)]">
        🧪 Labo Thalès &amp; Agrandissement — Rapport k = {fmtFr(k, 2)}
      </div>

      <svg viewBox="0 0 340 170" className="w-full max-w-lg mx-auto block rounded-xl bg-[var(--svg-bg)] border border-[var(--border)]">
        <polygon points={`${ax},${ay} ${bx},${by} ${cx},${cy}`} fill="var(--svg-tri-fill)" stroke="var(--svg-axis)" strokeWidth="2" />
        <polygon points={`${ax},${ay} ${mx},${my} ${nx},${ny}`} fill="var(--emerald-soft)" opacity="0.65" stroke="var(--emerald)" strokeWidth="2" />
        <line x1={mx} y1={my} x2={nx} y2={ny} stroke="var(--rose)" strokeWidth="2.5" />
        <line x1={bx} y1={by} x2={cx} y2={cy} stroke="var(--svg-accent)" strokeWidth="2.5" />
        <text x={ax - 12} y={ay + 5} fontSize="11" fontWeight="800" fill="var(--svg-ink)">A</text>
        <text x={bx + 6} y={by + 5} fontSize="11" fontWeight="800" fill="var(--svg-ink)">B</text>
        <text x={cx + 6} y={cy - 4} fontSize="11" fontWeight="800" fill="var(--svg-ink)">C</text>
        <text x={mx} y={my + 14} textAnchor="middle" fontSize="11" fontWeight="800" fill="var(--rose)">M</text>
        <text x={nx - 10} y={ny - 5} fontSize="11" fontWeight="800" fill="var(--rose)">N</text>
      </svg>

      <label className="block space-y-1 text-xs">
        <span className="font-bold text-[var(--ink-soft)]">
          Fais glisser (MN) ∥ (BC) — rapport k = {fmtFr(k, 2)} ({k < 1 ? 'réduction' : 'égalité'})
        </span>
        <input
          type="range"
          min={0.25}
          max={0.95}
          step={0.05}
          value={k}
          onChange={(e) => setK(Number(e.target.value))}
          className="w-full"
        />
      </label>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
        <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-2.5 font-mono">
          AM/AB = {fmtFr(am, 1)}/{ab} = <strong>{fmtFr(k, 2)}</strong>
          <br />
          AN/AC = {fmtFr(an, 1)}/{ac} = <strong>{fmtFr(k, 2)}</strong>
          <br />
          MN/BC = {fmtFr(mn, 1)}/{bc} = <strong>{fmtFr(k, 2)}</strong>
        </div>
        <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-2.5 space-y-1">
          <div>
            Longueurs × <strong>{fmtFr(k, 2)}</strong>
          </div>
          <div>
            Aire(AMN) = Aire(ABC) × k² = × <strong>{fmtFr(k * k, 2)}</strong>
          </div>
          <div className="text-[var(--muted)]">Les 3 rapports restent toujours égaux !</div>
        </div>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 5. Labo Solides 3D & Patron (Pyramide & Cône)
// ---------------------------------------------------------------------------

export const LaboSolides: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_solides' }>;
}> = ({ descriptor }) => {
  const [solid, setSolid] = useState<'pyramide' | 'cone'>(
    descriptor.solid === 'cone' ? 'cone' : 'pyramide',
  );
  const [r, setR] = useState(4);
  const [h, setH] = useState(6);
  const [unfold, setUnfold] = useState(0);

  const baseArea = solid === 'pyramide' ? r * r : Math.PI * r * r;
  const volume = (baseArea * h) / 3;
  const generatrice = Math.hypot(r, h);
  const coneSectorDeg = (360 * r) / generatrice;

  return (
    <div data-testid="labo-solides" className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="font-extrabold text-sm text-[var(--ink)]">
          🧪 Labo Solides 3D, Patrons &amp; Volumes
        </div>
        <div className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5">
          {(['pyramide', 'cone'] as const).map((s) => (
            <button
              key={s}
              type="button"
              aria-pressed={solid === s}
              onClick={() => setSolid(s)}
              className={`px-2.5 py-1 rounded-full text-xs font-bold border-0 cursor-pointer ${
                solid === s
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                  : 'bg-transparent text-[var(--muted)]'
              }`}
            >
              {s === 'pyramide' ? 'Pyramide carrée' : 'Cône de révolution'}
            </button>
          ))}
        </div>
      </div>

      <svg viewBox="0 0 340 165" className="w-full max-w-lg mx-auto block rounded-xl bg-[var(--svg-bg)] border border-[var(--border)]">
        {solid === 'pyramide' ? (
          unfold < 50 ? (
            <g>
              <polygon points="105,126 225,126 250,96 130,96" fill="var(--accent-soft)" stroke="var(--svg-accent)" strokeWidth="2" />
              <line x1="178" y1="28" x2="105" y2="126" stroke="var(--svg-axis)" strokeWidth="2" />
              <line x1="178" y1="28" x2="225" y2="126" stroke="var(--svg-axis)" strokeWidth="2" />
              <line x1="178" y1="28" x2="250" y2="96" stroke="var(--svg-axis)" strokeWidth="2" />
              <line x1="178" y1="28" x2="130" y2="96" stroke="var(--svg-guide)" strokeWidth="1.5" strokeDasharray="4 3" />
              <line x1="178" y1="28" x2="178" y2="111" stroke="var(--rose)" strokeWidth="2" strokeDasharray="3 2" />
              <text x="184" y="74" fontSize="11" fontWeight="800" fill="var(--rose)">h = {h} cm</text>
              <text x="165" y="145" textAnchor="middle" fontSize="11" fontWeight="800" fill="var(--svg-accent)">côté = {r} cm</text>
            </g>
          ) : (
            <g>
              <rect x="145" y="60" width="50" height="50" fill="var(--accent-soft)" stroke="var(--svg-accent)" strokeWidth="2" />
              <polygon points="145,60 195,60 170,18" fill="var(--emerald-soft)" stroke="var(--emerald)" strokeWidth="1.5" />
              <polygon points="145,110 195,110 170,152" fill="var(--emerald-soft)" stroke="var(--emerald)" strokeWidth="1.5" />
              <polygon points="145,60 145,110 103,85" fill="var(--emerald-soft)" stroke="var(--emerald)" strokeWidth="1.5" />
              <polygon points="195,60 195,110 237,85" fill="var(--emerald-soft)" stroke="var(--emerald)" strokeWidth="1.5" />
              <text x="170" y="89" textAnchor="middle" fontSize="10" fontWeight="800" fill="var(--svg-ink)">Base {r}×{r}</text>
            </g>
          )
        ) : unfold < 50 ? (
          <g>
            <ellipse cx="170" cy="122" rx="64" ry="18" fill="var(--accent-soft)" stroke="var(--svg-accent)" strokeWidth="2" />
            <line x1="170" y1="24" x2="106" y2="122" stroke="var(--svg-axis)" strokeWidth="2" />
            <line x1="170" y1="24" x2="234" y2="122" stroke="var(--svg-axis)" strokeWidth="2" />
            <line x1="170" y1="24" x2="170" y2="122" stroke="var(--rose)" strokeWidth="2" strokeDasharray="3 2" />
            <line x1="170" y1="122" x2="234" y2="122" stroke="var(--emerald)" strokeWidth="2" />
            <text x="176" y="76" fontSize="11" fontWeight="800" fill="var(--rose)">h = {h} cm</text>
            <text x="202" y="138" textAnchor="middle" fontSize="11" fontWeight="800" fill="var(--emerald)">r = {r} cm</text>
          </g>
        ) : (
          <g>
            <path d="M 135 84 L 220 42 A 95 95 0 0 1 220 126 Z" fill="var(--emerald-soft)" stroke="var(--emerald)" strokeWidth="2" />
            <circle cx="88" cy="84" r="30" fill="var(--accent-soft)" stroke="var(--svg-accent)" strokeWidth="2" />
            <text x="88" y="88" textAnchor="middle" fontSize="10" fontWeight="800" fill="var(--svg-ink)">r = {r}</text>
            <text x="205" y="88" textAnchor="middle" fontSize="10" fontWeight="800" fill="var(--emerald)">
              angle ≈ {fmtFr(coneSectorDeg, 0)}°
            </text>
          </g>
        )}
      </svg>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
        <label className="space-y-0.5">
          <span className="font-bold">{solid === 'pyramide' ? `Côté c = ${r} cm` : `Rayon r = ${r} cm`}</span>
          <input type="range" min={2} max={10} value={r} onChange={(e) => setR(Number(e.target.value))} className="w-full" />
        </label>
        <label className="space-y-0.5">
          <span className="font-bold">Hauteur h = {h} cm</span>
          <input type="range" min={3} max={12} value={h} onChange={(e) => setH(Number(e.target.value))} className="w-full" />
        </label>
        <label className="space-y-0.5">
          <span className="font-bold">Vue : {unfold < 50 ? 'Solide 3D' : 'Patron déplié'}</span>
          <input type="range" min={0} max={100} value={unfold} onChange={(e) => setUnfold(Number(e.target.value))} className="w-full" />
        </label>
      </div>

      <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-xs sm:text-sm space-y-1">
        <div className="font-mono font-bold text-[var(--ink)]">
          V = (1/3) × ℬ × h ={' '}
          {solid === 'pyramide' ? (
            <span>
              (1/3) × {r * r} × {h} = <strong className="text-[var(--emerald)]">{fmtFr(volume, 2)} cm³</strong>
            </span>
          ) : (
            <span>
              (1/3) × π × {r}² × {h} = {fmtFr((r * r * h) / 3, 2)}π ≈{' '}
              <strong className="text-[var(--emerald)]">{fmtFr(volume, 2)} cm³</strong>
            </span>
          )}
        </div>
        {solid === 'cone' && (
          <div className="text-xs text-[var(--muted)]">
            Génératrice g = √({r}² + {h}²) ≈ {fmtFr(generatrice, 2)} cm · Angle du patron ≈ {fmtFr(coneSectorDeg, 1)}°
          </div>
        )}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 6. Labo Statistiques & Probabilités (Moyenne vs Médiane + Fréquences)
// ---------------------------------------------------------------------------

export const LaboProbasStats: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_probas_stats' }>;
}> = ({ descriptor }) => {
  const [mode, setMode] = useState<'stats' | 'probas'>(
    descriptor.mode === 'probas' ? 'probas' : 'stats',
  );
  const [values, setValues] = useState<number[]>([8, 11, 12, 14, 15]);
  const [draws, setDraws] = useState<{ total: number; heads: number }>({ total: 0, heads: 0 });

  const stats = useMemo(() => {
    const sorted = [...values].sort((x, y) => x - y);
    const mean = sorted.reduce((s, v) => s + v, 0) / sorted.length;
    const median = sorted[Math.floor(sorted.length / 2)]!;
    const range = sorted[sorted.length - 1]! - sorted[0]!;
    return { sorted, mean, median, range };
  }, [values]);

  const simulateDraws = (n: number) => {
    let h = 0;
    for (let i = 0; i < n; i += 1) {
      if (Math.random() < 0.5) h += 1;
    }
    setDraws((prev) => ({ total: prev.total + n, heads: prev.heads + h }));
  };

  const freq = draws.total > 0 ? draws.heads / draws.total : 0;

  return (
    <div data-testid="labo-probas-stats" className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="font-extrabold text-sm text-[var(--ink)]">
          🧪 Labo Statistiques &amp; Probabilités
        </div>
        <div className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5">
          {(['stats', 'probas'] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => setMode(m)}
              className={`px-2.5 py-1 rounded-full text-xs font-bold border-0 cursor-pointer ${
                mode === m
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                  : 'bg-transparent text-[var(--muted)]'
              }`}
            >
              {m === 'stats' ? 'Moyenne vs Médiane' : 'Fréquences → Probabilité'}
            </button>
          ))}
        </div>
      </div>

      {mode === 'stats' ? (
        <div className="space-y-3">
          <svg viewBox="0 0 340 115" className="w-full max-w-lg mx-auto block rounded-xl bg-[var(--svg-bg)] border border-[var(--border)]">
            {stats.sorted.map((v, idx) => {
              const barH = (v / 20) * 70;
              const x = 34 + idx * 58;
              return (
                <g key={idx}>
                  <rect
                    x={x}
                    y={92 - barH}
                    width="34"
                    height={barH}
                    rx="5"
                    fill={idx === 2 ? 'var(--emerald)' : 'var(--svg-accent)'}
                    opacity={idx === 2 ? 0.9 : 0.65}
                  />
                  <text x={x + 17} y={88 - barH} textAnchor="middle" fontSize="10" fontWeight="800" fill="var(--svg-ink)">
                    {v}
                  </text>
                </g>
              );
            })}
            {/* Mean horizontal line */}
            <line
              x1="20"
              y1={92 - (stats.mean / 20) * 70}
              x2="320"
              y2={92 - (stats.mean / 20) * 70}
              stroke="var(--rose)"
              strokeWidth="2"
              strokeDasharray="4 3"
            />
            <text x="318" y={88 - (stats.mean / 20) * 70} textAnchor="end" fontSize="9.5" fontWeight="800" fill="var(--rose)">
              Moyenne {fmtFr(stats.mean, 1)}
            </text>
          </svg>

          <div className="grid grid-cols-5 gap-2 text-xs">
            {values.map((val, i) => (
              <label key={i} className="space-y-0.5 text-center">
                <span className="font-bold">x{i + 1}={val}</span>
                <input
                  type="range"
                  min={0}
                  max={20}
                  value={val}
                  onChange={(e) => {
                    const next = [...values];
                    next[i] = Number(e.target.value);
                    setValues(next);
                  }}
                  className="w-full"
                />
              </label>
            ))}
          </div>

          <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-xs flex flex-wrap gap-3 justify-between">
            <span>
              Moyenne : <strong className="text-[var(--rose)]">{fmtFr(stats.mean, 2)}</strong>
            </span>
            <span>
              Médiane : <strong className="text-[var(--emerald)]">{stats.median}</strong>
            </span>
            <span>
              Étendue : <strong>{stats.range}</strong>
            </span>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {[1, 10, 100, 1000].map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => simulateDraws(n)}
                className="cap-btn-soft px-3 py-1.5 text-xs font-bold"
              >
                +{n} lancer{n > 1 ? 's' : ''}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setDraws({ total: 0, heads: 0 })}
              className="text-xs font-bold text-[var(--accent)] bg-transparent border-0 cursor-pointer ml-auto"
            >
              Remettre à 0
            </button>
          </div>
          <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 space-y-2">
            <div className="flex items-center justify-between text-xs font-bold">
              <span>Lancers : {draws.total} (Pile : {draws.heads})</span>
              <span className="text-[var(--emerald)]">
                Fréquence observée : {draws.total > 0 ? `${fmtFr(freq * 100, 1)} %` : '—'} (théorique : 50 %)
              </span>
            </div>
            <div className="h-3 rounded-full bg-[var(--surface-2)] overflow-hidden relative">
              <div
                className="h-full bg-[var(--accent)] transition-all"
                style={{ width: `${draws.total > 0 ? Math.round(freq * 100) : 0}%` }}
              />
              <div className="absolute top-0 bottom-0 left-1/2 w-0.5 bg-[var(--rose)]" title="Probabilité théorique 0,5" />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
