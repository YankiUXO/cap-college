import React, { useState } from 'react';
import type { InteractiveLabDescriptor } from '../../../core/types';

function fmtFr(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Number(value.toFixed(decimals));
  return String(rounded).replace('.', ',');
}

// ---------------------------------------------------------------------------
// 7. Labo Lois de l'électricité (Série vs Dérivation : I et U en direct)
// ---------------------------------------------------------------------------

export const LaboLoisElec: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_lois_elec' }>;
}> = ({ descriptor }) => {
  const [mode, setMode] = useState<'serie' | 'derivation'>(
    descriptor.mode === 'derivation' ? 'derivation' : 'serie',
  );
  const [uGen, setUGen] = useState(12);
  const [r1, setR1] = useState(20);
  const [r2, setR2] = useState(40);

  const iSerie = uGen / (r1 + r2);
  const u1Serie = r1 * iSerie;
  const u2Serie = r2 * iSerie;

  const i1Deriv = uGen / r1;
  const i2Deriv = uGen / r2;
  const iMainDeriv = i1Deriv + i2Deriv;

  return (
    <div data-testid="labo-lois-elec" className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="font-extrabold text-sm text-[var(--ink)]">
          🧪 Labo Lois de l&apos;électricité — Intensité (A) &amp; Tension (V)
        </div>
        <div className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5">
          {(['serie', 'derivation'] as const).map((m) => (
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
              {m === 'serie' ? 'Circuit en série' : 'Circuit en dérivation'}
            </button>
          ))}
        </div>
      </div>

      <svg viewBox="0 0 340 140" className="w-full max-w-lg mx-auto block rounded-xl bg-[var(--svg-bg)] border border-[var(--border)]">
        {mode === 'serie' ? (
          <g>
            <rect x="44" y="28" width="252" height="84" rx="6" fill="none" stroke="var(--svg-axis)" strokeWidth="2.5" />
            <circle cx="44" cy="70" r="15" fill="var(--accent-soft)" stroke="var(--svg-accent)" strokeWidth="2" />
            <text x="44" y="74" textAnchor="middle" fontSize="11" fontWeight="800" fill="var(--svg-accent)">G</text>
            <rect x="112" y="16" width="46" height="24" rx="5" fill="var(--emerald-soft)" stroke="var(--emerald)" strokeWidth="2" />
            <text x="135" y="32" textAnchor="middle" fontSize="10" fontWeight="800" fill="var(--svg-ink)">L1</text>
            <rect x="200" y="16" width="46" height="24" rx="5" fill="var(--amber-soft)" stroke="var(--amber)" strokeWidth="2" />
            <text x="223" y="32" textAnchor="middle" fontSize="10" fontWeight="800" fill="var(--svg-ink)">L2</text>
            <text x="170" y="68" textAnchor="middle" fontSize="11" fontWeight="800" fill="var(--rose)">
              I = {fmtFr(iSerie, 2)} A partout (unicité)
            </text>
            <text x="170" y="92" textAnchor="middle" fontSize="11" fontWeight="800" fill="var(--svg-accent)">
              U_G = {uGen} V = {fmtFr(u1Serie, 1)} V + {fmtFr(u2Serie, 1)} V (additivité)
            </text>
          </g>
        ) : (
          <g>
            <rect x="44" y="24" width="140" height="92" rx="4" fill="none" stroke="var(--svg-axis)" strokeWidth="2.5" />
            <rect x="184" y="24" width="110" height="92" rx="4" fill="none" stroke="var(--svg-axis)" strokeWidth="2.5" />
            <circle cx="44" cy="70" r="15" fill="var(--accent-soft)" stroke="var(--svg-accent)" strokeWidth="2" />
            <text x="44" y="74" textAnchor="middle" fontSize="11" fontWeight="800" fill="var(--svg-accent)">G</text>
            <rect x="166" y="56" width="36" height="26" rx="5" fill="var(--emerald-soft)" stroke="var(--emerald)" strokeWidth="2" />
            <text x="184" y="73" textAnchor="middle" fontSize="10" fontWeight="800" fill="var(--svg-ink)">L1</text>
            <rect x="276" y="56" width="36" height="26" rx="5" fill="var(--amber-soft)" stroke="var(--amber)" strokeWidth="2" />
            <text x="294" y="73" textAnchor="middle" fontSize="10" fontWeight="800" fill="var(--svg-ink)">L2</text>
            <text x="112" y="18" textAnchor="middle" fontSize="10" fontWeight="800" fill="var(--rose)">
              I = {fmtFr(iMainDeriv, 2)} A
            </text>
            <text x="184" y="132" textAnchor="middle" fontSize="10" fontWeight="800" fill="var(--emerald)">
              I₁ = {fmtFr(i1Deriv, 2)} A · U₁ = {uGen} V
            </text>
            <text x="290" y="132" textAnchor="middle" fontSize="10" fontWeight="800" fill="var(--amber)">
              I₂ = {fmtFr(i2Deriv, 2)} A
            </text>
          </g>
        )}
      </svg>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
        <label className="space-y-0.5">
          <span className="font-bold">Générateur U = {uGen} V</span>
          <input type="range" min={3} max={24} value={uGen} onChange={(e) => setUGen(Number(e.target.value))} className="w-full" />
        </label>
        <label className="space-y-0.5">
          <span className="font-bold">Dipôle 1 : R₁ = {r1} Ω</span>
          <input type="range" min={10} max={100} step={5} value={r1} onChange={(e) => setR1(Number(e.target.value))} className="w-full" />
        </label>
        <label className="space-y-0.5">
          <span className="font-bold">Dipôle 2 : R₂ = {r2} Ω</span>
          <input type="range" min={10} max={100} step={5} value={r2} onChange={(e) => setR2(Number(e.target.value))} className="w-full" />
        </label>
      </div>

      <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-xs">
        {mode === 'serie' ? (
          <span>
            <strong>En série :</strong> l&apos;intensité est la même partout (<strong>I = {fmtFr(iSerie, 2)} A</strong>), mais les tensions s&apos;additionnent (<strong>{fmtFr(u1Serie, 2)} V + {fmtFr(u2Serie, 2)} V = {uGen} V</strong>).
          </span>
        ) : (
          <span>
            <strong>En dérivation :</strong> la tension est la même aux bornes de chaque branche (<strong>U = {uGen} V</strong>), mais les intensités s&apos;additionnent au nœud (<strong>I = {fmtFr(i1Deriv, 2)} + {fmtFr(i2Deriv, 2)} = {fmtFr(iMainDeriv, 2)} A</strong>).
          </span>
        )}
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 8. Labo Mouvement, Chronophotographie & Poids (P = m × g)
// ---------------------------------------------------------------------------

export const LaboMouvement: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_mouvement' }>;
}> = ({ descriptor }) => {
  const [mode, setMode] = useState<'chrono' | 'poids'>(
    descriptor.mode === 'poids' ? 'poids' : 'chrono',
  );
  const [motionType, setMotionType] = useState<'uniforme' | 'accelere' | 'ralenti'>('uniforme');
  const [massKg, setMassKg] = useState(50);
  const [planet, setPlanet] = useState<'terre' | 'lune' | 'mars'>('terre');

  const positions =
    motionType === 'uniforme'
      ? [35, 95, 155, 215, 275]
      : motionType === 'accelere'
        ? [35, 58, 102, 175, 285]
        : [35, 130, 205, 255, 285];

  const gByPlanet = { terre: 9.8, lune: 1.6, mars: 3.7 };
  const gVal = gByPlanet[planet];
  const weightN = massKg * gVal;

  return (
    <div data-testid="labo-mouvement" className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="font-extrabold text-sm text-[var(--ink)]">
          🧪 Labo Mouvement &amp; Forces — Chronophotographie &amp; P = m × g
        </div>
        <div className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5">
          {(['chrono', 'poids'] as const).map((m) => (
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
              {m === 'chrono' ? 'Chronophotographie' : 'Masse vs Poids'}
            </button>
          ))}
        </div>
      </div>

      {mode === 'chrono' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                { id: 'uniforme', label: 'Uniforme (v constante)' },
                { id: 'accelere', label: 'Accéléré (v augmente)' },
                { id: 'ralenti', label: 'Ralenti (v diminue)' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={motionType === opt.id}
                onClick={() => setMotionType(opt.id)}
                className={`px-3 py-1 rounded-full text-xs font-bold border cursor-pointer ${
                  motionType === opt.id
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/40'
                    : 'bg-[var(--surface)] text-[var(--muted)] border-[var(--border)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
          <svg viewBox="0 0 340 88" className="w-full max-w-lg mx-auto block rounded-xl bg-[var(--svg-bg)] border border-[var(--border)]">
            <line x1="20" y1="54" x2="320" y2="54" stroke="var(--svg-grid)" strokeWidth="2" />
            {positions.map((x, idx) => (
              <g key={idx}>
                <circle cx={x} cy="46" r="10" fill="var(--svg-accent)" opacity={0.35 + idx * 0.16} />
                <text x={x} y="74" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="var(--svg-muted)">
                  t{idx}
                </text>
              </g>
            ))}
          </svg>
          <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-xs">
            À intervalles de temps égaux (Δt = 0,5 s) :{' '}
            {motionType === 'uniforme'
              ? 'les distances entre deux positions successives sont égales → mouvement rectiligne uniforme.'
              : motionType === 'accelere'
                ? 'les distances augmentent → la vitesse augmente (mouvement accéléré).'
                : 'les distances diminuent → la vitesse diminue (mouvement ralenti).'}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-2 items-center">
            {(['terre', 'lune', 'mars'] as const).map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={planet === p}
                onClick={() => setPlanet(p)}
                className={`px-3 py-1 rounded-full text-xs font-bold border cursor-pointer ${
                  planet === p
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                    : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)]'
                }`}
              >
                {p === 'terre' ? '🌍 Terre (g=9,8)' : p === 'lune' ? '🌙 Lune (g=1,6)' : '🔴 Mars (g=3,7)'}
              </button>
            ))}
          </div>
          <label className="block space-y-1 text-xs">
            <span className="font-bold">Masse de l&apos;astronaute : m = {massKg} kg (ne change jamais !)</span>
            <input type="range" min={10} max={100} step={5} value={massKg} onChange={(e) => setMassKg(Number(e.target.value))} className="w-full" />
          </label>
          <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-xs sm:text-sm font-mono font-bold">
            P = m × g = {massKg} × {fmtFr(gVal, 1)} = <span className="text-[var(--emerald)]">{fmtFr(weightN, 1)} N</span>
          </div>
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// 9. Labo Signaux sonores & lumineux (Orage, Écho & Spectre audible)
// ---------------------------------------------------------------------------

export const LaboSignaux: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_signaux' }>;
}> = ({ descriptor }) => {
  const [mode, setMode] = useState<'orage' | 'spectre'>(
    descriptor.mode === 'spectre' ? 'spectre' : 'orage',
  );
  const [delaySec, setDelaySec] = useState(4);
  const [freqHz, setFreqHz] = useState(440);

  const distM = delaySec * 340;
  const domain =
    freqHz < 20
      ? { label: 'Infrasons (< 20 Hz)', color: 'var(--indigo)', desc: 'Inaudibles par l’humain (éléphants, séismes).' }
      : freqHz <= 20000
        ? { label: 'Sons audibles (20 Hz – 20 000 Hz)', color: 'var(--emerald)', desc: 'Perçus par l’oreille humaine (graves → aigus).' }
        : { label: 'Ultrasons (> 20 000 Hz)', color: 'var(--amber)', desc: 'Inaudibles par l’humain (chauve-souris, échographie, sonar).' };

  return (
    <div data-testid="labo-signaux" className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="font-extrabold text-sm text-[var(--ink)]">
          🧪 Labo Signaux sonores &amp; lumineux
        </div>
        <div className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5">
          {(['orage', 'spectre'] as const).map((m) => (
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
              {m === 'orage' ? 'Éclair vs Tonnerre' : 'Spectre des fréquences'}
            </button>
          ))}
        </div>
      </div>

      {mode === 'orage' ? (
        <div className="space-y-3">
          <label className="block space-y-1 text-xs">
            <span className="font-bold">
              Délai entre l&apos;éclair (lumière ~300 000 km/s) et le tonnerre (son 340 m/s) : Δt = {delaySec} s
            </span>
            <input type="range" min={1} max={15} value={delaySec} onChange={(e) => setDelaySec(Number(e.target.value))} className="w-full" />
          </label>
          <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-xs sm:text-sm space-y-1">
            <div className="font-mono font-bold text-[var(--ink)]">
              d = v_son × Δt = 340 × {delaySec} = <span className="text-[var(--emerald)]">{distM} m</span> (≈ {fmtFr(distM / 1000, 2)} km)
            </div>
            <div className="text-xs text-[var(--muted)]">
              La lumière arrive quasi instantanément ; le son parcourt environ 1 km toutes les 3 secondes.
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <label className="block space-y-1 text-xs">
            <span className="font-bold">Fréquence du signal : f = {freqHz} Hz</span>
            <input
              type="range"
              min={5}
              max={30000}
              step={freqHz < 100 ? 5 : 250}
              value={freqHz}
              onChange={(e) => setFreqHz(Number(e.target.value))}
              className="w-full"
            />
          </label>
          <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-xs space-y-1">
            <div className="font-extrabold" style={{ color: domain.color }}>
              {domain.label}
            </div>
            <div className="text-[var(--muted)]">{domain.desc}</div>
          </div>
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// 10. Labo Phrase complexe & Voix passive (Français 4e)
// ---------------------------------------------------------------------------

const PHRASE_EXAMPLES = [
  {
    sentence: 'Le détective examine la lettre [qui révèle le coupable].',
    clauses: [
      { text: 'Le détective examine la lettre', kind: 'Proposition principale', color: 'var(--accent)' },
      { text: 'qui révèle le coupable', kind: 'Subordonnée relative (complément de l’antécédent « lettre »)', color: 'var(--emerald)' },
    ],
  },
  {
    sentence: 'Nous pensons [que ce récit fantastique fait douter le lecteur].',
    clauses: [
      { text: 'Nous pensons', kind: 'Proposition principale', color: 'var(--accent)' },
      { text: 'que ce récit fantastique fait douter le lecteur', kind: 'Subordonnée conjonctive complétive (COD de « pensons »)', color: 'var(--indigo)' },
    ],
  },
  {
    sentence: '[Quand la nuit tombe], les ombres s’allongent dans le couloir.',
    clauses: [
      { text: 'Quand la nuit tombe', kind: 'Subordonnée conjonctive circonstancielle de temps', color: 'var(--amber)' },
      { text: 'les ombres s’allongent dans le couloir', kind: 'Proposition principale', color: 'var(--accent)' },
    ],
  },
];

const VOICE_EXAMPLES = [
  {
    active: { subj: 'Maupassant', verb: 'écrit', cod: 'une nouvelle fantastique', tense: 'Présent' },
    passive: { subj: 'Une nouvelle fantastique', verb: 'est écrite', agent: 'par Maupassant' },
  },
  {
    active: { subj: 'Les élèves', verb: 'ont analysé', cod: 'ce poème', tense: 'Passé composé' },
    passive: { subj: 'Ce poème', verb: 'a été analysé', agent: 'par les élèves' },
  },
];

export const LaboPhraseComplexe: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_phrase_complexe' }>;
}> = ({ descriptor }) => {
  const [mode, setMode] = useState<'analyse' | 'voix'>(
    descriptor.mode === 'voix' ? 'voix' : 'analyse',
  );
  const [pIdx, setPIdx] = useState(0);
  const [vIdx, setVIdx] = useState(0);
  const [isPassive, setIsPassive] = useState(false);

  const curP = PHRASE_EXAMPLES[pIdx]!;
  const curV = VOICE_EXAMPLES[vIdx]!;

  return (
    <div data-testid="labo-phrase-complexe" className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="font-extrabold text-sm text-[var(--ink)]">
          🧪 Labo Phrase complexe &amp; Voix passive
        </div>
        <div className="inline-flex rounded-full border border-[var(--border)] bg-[var(--surface)] p-0.5">
          {(['analyse', 'voix'] as const).map((m) => (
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
              {m === 'analyse' ? 'Découper les propositions' : 'Active ↔ Passive'}
            </button>
          ))}
        </div>
      </div>

      {mode === 'analyse' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1.5">
            {PHRASE_EXAMPLES.map((_, i) => (
              <button
                key={i}
                type="button"
                aria-pressed={pIdx === i}
                onClick={() => setPIdx(i)}
                className={`px-2.5 py-1 rounded-full text-xs font-bold border cursor-pointer ${
                  pIdx === i
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/40'
                    : 'bg-[var(--surface)] text-[var(--muted)] border-[var(--border)]'
                }`}
              >
                Phrase {i + 1}
              </button>
            ))}
          </div>
          <div className="space-y-2">
            {curP.clauses.map((cl, i) => (
              <div
                key={i}
                className="rounded-xl bg-[var(--surface)] border-l-4 border border-[var(--border)] p-3 space-y-0.5"
                style={{ borderLeftColor: cl.color }}
              >
                <div className="text-sm font-bold text-[var(--ink)]">« {cl.text} »</div>
                <div className="text-xs font-semibold" style={{ color: cl.color }}>
                  → {cl.kind}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex gap-1.5">
              {VOICE_EXAMPLES.map((v, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => {
                    setVIdx(i);
                    setIsPassive(false);
                  }}
                  className={`px-2.5 py-1 rounded-full text-xs font-bold border cursor-pointer ${
                    vIdx === i
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/40'
                      : 'bg-[var(--surface)] text-[var(--muted)] border-[var(--border)]'
                  }`}
                >
                  {v.active.tense}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setIsPassive((p) => !p)}
              className="cap-btn-primary px-3.5 py-1.5 text-xs"
            >
              {isPassive ? 'Revenir à la voix active ↺' : 'Transformer à la voix passive →'}
            </button>
          </div>
          <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3.5 text-sm font-bold flex flex-wrap items-center gap-1.5">
            {!isPassive ? (
              <>
                <span className="px-2 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)]">
                  {curV.active.subj} (Sujet)
                </span>
                <span>{curV.active.verb}</span>
                <span className="px-2 py-0.5 rounded bg-[var(--emerald-soft)] text-[var(--emerald)]">
                  {curV.active.cod} (COD)
                </span>
              </>
            ) : (
              <>
                <span className="px-2 py-0.5 rounded bg-[var(--emerald-soft)] text-[var(--emerald)]">
                  {curV.passive.subj} (Sujet passif)
                </span>
                <span className="px-2 py-0.5 rounded bg-[var(--indigo-soft)] text-[var(--indigo)]">
                  {curV.passive.verb} (être + PP)
                </span>
                <span className="px-2 py-0.5 rounded bg-[var(--accent-soft)] text-[var(--accent)]">
                  {curV.passive.agent} (C. d&apos;agent)
                </span>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

// ---------------------------------------------------------------------------
// 11. Labo Scratch : Exécuteur pas à pas (variables, boucles & tracé lutin)
// ---------------------------------------------------------------------------

export const LaboScratch: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_scratch' }>;
}> = ({ descriptor }) => {
  const [preset, setPreset] = useState<'carre' | 'escalier' | 'compteur'>(
    descriptor.preset ?? 'carre',
  );
  const [step, setStep] = useState(0);

  const maxSteps = preset === 'carre' ? 4 : preset === 'escalier' ? 4 : 5;

  const points: [number, number][] = [];
  if (preset === 'carre') {
    const seq: [number, number][] = [
      [155, 136],
      [285, 136],
      [285, 28],
      [155, 28],
      [155, 136],
    ];
    for (let i = 0; i <= Math.min(step, 4); i += 1) points.push(seq[i]!);
  } else if (preset === 'escalier') {
    const seq: [number, number][] = [
      [85, 138],
      [165, 138],
      [165, 102],
      [245, 102],
      [245, 66],
    ];
    for (let i = 0; i <= Math.min(step, 4); i += 1) points.push(seq[i]!);
  }

  const varScore = preset === 'compteur' ? 2 + step * 3 : step * 50;

  return (
    <div data-testid="labo-scratch" className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="font-extrabold text-sm text-[var(--ink)]">
          🧪 Labo Scratch — Exécuter un script pas à pas
        </div>
        <div className="flex gap-1.5">
          {(
            [
              { id: 'carre', label: 'Boucle Carré' },
              { id: 'escalier', label: 'Escalier' },
              { id: 'compteur', label: 'Variable +3' },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={preset === p.id}
              onClick={() => {
                setPreset(p.id);
                setStep(0);
              }}
              className={`px-2.5 py-1 rounded-full text-xs font-bold border cursor-pointer ${
                preset === p.id
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                  : 'bg-[var(--surface)] text-[var(--muted)] border-[var(--border)]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-3">
        {/* Script blocks */}
        <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 font-mono text-xs space-y-1.5">
          <div className="px-2.5 py-1 rounded bg-[var(--amber-soft)] text-[var(--amber)] font-bold">
            Quand drapeau vert cliqué
          </div>
          {preset === 'compteur' ? (
            <>
              <div className="px-2.5 py-1 rounded bg-[var(--accent-soft)] text-[var(--accent)]">
                mettre [score] à 2
              </div>
              <div className="px-2.5 py-1 rounded bg-[var(--indigo-soft)] text-[var(--indigo)]">
                répéter 5 fois : ajouter 3 à [score]
              </div>
              <div className="pt-1 font-sans text-xs text-[var(--ink)]">
                Tour actuel : <strong>{step} / 5</strong> · Variable <code>score</code> ={' '}
                <strong className="text-[var(--emerald)]">{varScore}</strong>
              </div>
            </>
          ) : (
            <>
              <div className="px-2.5 py-1 rounded bg-[var(--emerald-soft)] text-[var(--emerald)]">
                stylo en position d&apos;écriture
              </div>
              <div className="px-2.5 py-1 rounded bg-[var(--indigo-soft)] text-[var(--indigo)]">
                {preset === 'carre'
                  ? 'répéter 4 fois : avancer 50 · tourner ↻ 90°'
                  : 'répéter 2 fois : avancer 50 · tourner ↺ 90° · avancer 26 · tourner ↻ 90°'}
              </div>
              <div className="pt-1 font-sans text-xs text-[var(--ink)]">
                Étape exécutée : <strong>{step} / {maxSteps}</strong> · Distance tracée :{' '}
                <strong className="text-[var(--emerald)]">{varScore} pas</strong>
              </div>
            </>
          )}
        </div>

        {/* SVG Stage (full width stacked) */}
        <svg viewBox="0 0 440 165" className="w-full h-auto rounded-xl bg-[var(--svg-bg)] border border-[var(--border)] block">
          {preset === 'compteur' ? (
            <g>
              <text x="220" y="54" textAnchor="middle" fontSize="13.5" fontWeight="700" fill="var(--svg-muted)">
                Valeur de la variable [score]
              </text>
              <rect x="135" y="70" width="170" height="52" rx="12" fill="var(--emerald-soft)" stroke="var(--emerald)" strokeWidth="2.2" />
              <text x="220" y="103" textAnchor="middle" fontSize="24" fontWeight="900" fill="var(--emerald)">
                {varScore}
              </text>
            </g>
          ) : (
            <g>
              {points.length >= 2 && (
                <polyline
                  points={points.map(([x, y]) => `${x},${y}`).join(' ')}
                  fill="none"
                  stroke="var(--svg-accent)"
                  strokeWidth="3.5"
                  strokeLinejoin="round"
                />
              )}
              {points.length > 0 && (
                <circle
                  cx={points[points.length - 1]![0]}
                  cy={points[points.length - 1]![1]}
                  r="7"
                  fill="var(--emerald)"
                />
              )}
            </g>
          )}
        </svg>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={step >= maxSteps}
          onClick={() => setStep((s) => Math.min(maxSteps, s + 1))}
          className="cap-btn-primary px-4 py-1.5 text-xs disabled:opacity-50"
        >
          ▶ Exécuter 1 étape ({step}/{maxSteps})
        </button>
        <button
          type="button"
          onClick={() => setStep(0)}
          className="cap-btn-soft px-3 py-1.5 text-xs"
        >
          ↺ Remettre à zéro
        </button>
      </div>
    </div>
  );
};
