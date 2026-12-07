import React, { useState } from 'react';
import type { InteractiveLabDescriptor } from '../../core/types';
import { normalizeText } from '../../core/grading';

interface InteractiveLabWidgetProps {
  descriptor: InteractiveLabDescriptor;
}

/**
 * Unified React registry for all 16 interactive disciplinary lab widgets extracted from V9.
 * Pure React + local inline SVG — ZERO external assets, ZERO eval.
 */
export const InteractiveLabWidget: React.FC<InteractiveLabWidgetProps> = ({ descriptor }) => {
  return (
    <div
      data-testid="interactive-lab"
      data-lab-type={descriptor.id}
      className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 space-y-3"
    >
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
    </div>
  );
};

// 1. Labo Pythagore & Cosinus
const LaboPythagore: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_pythagore' }>;
}> = ({ descriptor }) => {
  const [a, setA] = useState(descriptor.a ?? 3);
  const [b, setB] = useState(descriptor.b ?? 4);
  const c = Math.sqrt(a * a + b * b);
  const cosAngle = b / c;
  const angleDeg = (Math.acos(cosAngle) * 180) / Math.PI;

  return (
    <div className="space-y-3">
      <div className="text-xs font-bold uppercase tracking-wide text-[var(--accent)]">
        Labo interactif — Triangle rectangle ({descriptor.mode === 'cos' ? 'Cosinus' : 'Pythagore'})
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
        <label className="block">
          <span>Côté AB = <strong>{a} cm</strong></span>
          <input
            type="range"
            min={2}
            max={12}
            value={a}
            onChange={(e) => setA(Number(e.target.value))}
            className="w-full"
          />
        </label>
        <label className="block">
          <span>Côté AC = <strong>{b} cm</strong></span>
          <input
            type="range"
            min={2}
            max={12}
            value={b}
            onChange={(e) => setB(Number(e.target.value))}
            className="w-full"
          />
        </label>
      </div>
      <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-sm space-y-1">
        <div>
          BC² = {a}² + {b}² = {a * a} + {b * b} = <strong>{a * a + b * b}</strong>
        </div>
        <div>
          Hypoténuse BC = √{a * a + b * b} ≈ <strong>{c.toFixed(2)} cm</strong>
        </div>
        <div>
          cos(Ĉ) = {b} / {c.toFixed(2)} ≈ <strong>{cosAngle.toFixed(3)}</strong> (angle ≈ {angleDeg.toFixed(1)}°)
        </div>
      </div>
    </div>
  );
};

// 2. Labo Fonction affine / proportionnalité
const LaboAffine: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_affine' }>;
}> = ({ descriptor }) => {
  const [a, setA] = useState(descriptor.a ?? 2);
  const [b, setB] = useState(descriptor.mode === 'prop' ? 0 : (descriptor.b ?? 1));
  const [x, setX] = useState(3);
  const y = a * x + b;

  return (
    <div className="space-y-3">
      <div className="text-xs font-bold uppercase tracking-wide text-[var(--accent)]">
        Labo interactif — Fonction {descriptor.mode === 'prop' ? 'linéaire' : 'affine'} f(x) = {a}x {b >= 0 ? `+ ${b}` : `- ${Math.abs(b)}`}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
        <label>
          Pente a = <strong>{a}</strong>
          <input type="range" min={-5} max={5} value={a} onChange={(e) => setA(Number(e.target.value))} className="w-full" />
        </label>
        {descriptor.mode !== 'prop' && (
          <label>
            Ordonnée b = <strong>{b}</strong>
            <input type="range" min={-5} max={5} value={b} onChange={(e) => setB(Number(e.target.value))} className="w-full" />
          </label>
        )}
        <label>
          Valeur x = <strong>{x}</strong>
          <input type="range" min={-5} max={5} value={x} onChange={(e) => setX(Number(e.target.value))} className="w-full" />
        </label>
      </div>
      <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-sm">
        Image : f({x}) = {a} × ({x}) {b >= 0 ? `+ ${b}` : `- ${Math.abs(b)}`} = <strong>{y}</strong>
      </div>
    </div>
  );
};

// 3. Labo Loi d'Ohm / Puissance
const LaboOhm: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_ohm' }>;
}> = ({ descriptor }) => {
  const [u, setU] = useState(12);
  const [r, setR] = useState(100);
  const i = u / Math.max(1, r);
  const p = u * i;

  return (
    <div className="space-y-3">
      <div className="text-xs font-bold uppercase tracking-wide text-[var(--accent)]">
        Labo interactif — Loi d&apos;Ohm (U = R × I{descriptor.mode === 'power' ? ' & P = U × I' : ''})
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
        <label>
          Tension U = <strong>{u} V</strong>
          <input type="range" min={1} max={24} value={u} onChange={(e) => setU(Number(e.target.value))} className="w-full" />
        </label>
        <label>
          Résistance R = <strong>{r} Ω</strong>
          <input type="range" min={10} max={500} step={10} value={r} onChange={(e) => setR(Number(e.target.value))} className="w-full" />
        </label>
      </div>
      <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-sm flex flex-wrap gap-4">
        <span>Intensité I = U / R = <strong>{i.toFixed(3)} A</strong> ({Math.round(i * 1000)} mA)</span>
        <span>Puissance P = <strong>{p.toFixed(2)} W</strong></span>
      </div>
    </div>
  );
};

// 4. Labo Binaire (8 bits)
const LaboBinaire: React.FC = () => {
  const [bits, setBits] = useState<number[]>([0, 0, 1, 0, 1, 0, 1, 0]);
  const decimal = bits.reduce((acc, b, idx) => acc + b * 2 ** (7 - idx), 0);
  const toggleBit = (idx: number) =>
    setBits((prev) => prev.map((v, i) => (i === idx ? (v ? 0 : 1) : v)));

  return (
    <div className="space-y-3">
      <div className="text-xs font-bold uppercase tracking-wide text-[var(--accent)]">
        Labo interactif — Codage binaire sur 1 octet (8 bits)
      </div>
      <div className="grid grid-cols-8 gap-1.5">
        {bits.map((bit, idx) => (
          <button
            key={idx}
            type="button"
            onClick={() => toggleBit(idx)}
            className={`py-2 rounded-xl border text-center cursor-pointer transition-colors ${
              bit
                ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)] font-extrabold'
                : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)] font-semibold'
            }`}
          >
            <div className="text-base">{bit}</div>
            <div className="text-[10px] opacity-75">{2 ** (7 - idx)}</div>
          </button>
        ))}
      </div>
      <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-sm flex justify-between flex-wrap gap-2">
        <span>Binaire : <strong>{bits.join('')}</strong></span>
        <span>Décimal : <strong>{decimal}</strong></span>
        <span>Hexa : <strong>0x{decimal.toString(16).toUpperCase().padStart(2, '0')}</strong></span>
      </div>
    </div>
  );
};

// 5. Labo Chimie (pH / Équation)
const LaboChimie: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_chimie' }>;
}> = ({ descriptor }) => {
  const [ph, setPh] = useState(7);
  const nature = ph < 7 ? 'Solution acide (ions H⁺ majoritaires)' : ph > 7 ? 'Solution basique (ions HO⁻ majoritaires)' : 'Solution neutre';

  return (
    <div className="space-y-3">
      <div className="text-xs font-bold uppercase tracking-wide text-[var(--accent)]">
        Labo interactif — Chimie ({descriptor.tab === 'eq' ? 'Équation de réaction' : 'Échelle de pH'})
      </div>
      <label className="block text-sm">
        pH mesuré = <strong>{ph}</strong>
        <input type="range" min={0} max={14} value={ph} onChange={(e) => setPh(Number(e.target.value))} className="w-full" />
      </label>
      <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-sm">
        <strong>{nature}</strong>
        {descriptor.tab === 'eq' && (
          <p className="m-0 mt-1 text-xs text-[var(--muted)]">
            Conservation des atomes : CH₄ + 2 O₂ → CO₂ + 2 H₂O (1 C, 4 H, 4 O de chaque côté).
          </p>
        )}
      </div>
    </div>
  );
};

// 6. Labo Synoptique (Chaîne d'info / d'énergie)
const LaboSynoptique: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_synoptique' }>;
}> = ({ descriptor }) => {
  const [sensorOn, setSensorOn] = useState(true);
  const scenarios = {
    eclairage: { capteur: 'Capteur de luminosité', decision: 'Microcontrôleur', actionneur: 'Lampe LED' },
    robot: { capteur: 'Capteur ultrasons', decision: 'Carte programmable', actionneur: 'Moteurs roues' },
    serre: { capteur: 'Sonde de température', decision: 'Thermostat', actionneur: 'Vérin d’ouverture' },
  };
  const sc = scenarios[descriptor.scenario ?? 'eclairage'];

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
          <div>{sc.actionneur} {sensorOn ? '(ON)' : '(OFF)'}</div>
        </div>
      </div>
    </div>
  );
};

// 7. Labo Schéma SVT
const LaboSchemaSvt: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_schema_svt' }>;
}> = ({ descriptor }) => {
  const defaultZones = [
    { n: 1, x: 30, y: 30, name: 'Membrane / limite', desc: 'Délimite la structure et contrôle les échanges.' },
    { n: 2, x: 55, y: 50, name: 'Zone active centrale', desc: 'Siège des transformations et du contrôle.' },
    { n: 3, x: 75, y: 70, name: 'Milieu d’échange', desc: 'Permet la circulation des nutriments ou des messages.' },
  ];
  const zones = descriptor.zones && descriptor.zones.length > 0 ? descriptor.zones : defaultZones;
  const [selected, setSelected] = useState(zones[0]!);

  return (
    <div className="space-y-3">
      <div className="text-xs font-bold uppercase tracking-wide text-[var(--emerald)]">
        Labo SVT — {descriptor.title || 'Explorer les zones du schéma'}
      </div>
      <div className="flex flex-wrap gap-2">
        {zones.map((z) => (
          <button
            key={z.n}
            type="button"
            onClick={() => setSelected(z)}
            className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
              selected.n === z.n
                ? 'bg-[var(--emerald)] text-white border-[var(--emerald)]'
                : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)]'
            }`}
          >
            {z.n}. {z.name}
          </button>
        ))}
      </div>
      <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-sm">
        <strong>{selected.name}</strong> : {selected.desc}
      </div>
    </div>
  );
};

// 8. Labo Génétique (Allèles)
const LaboGenetique: React.FC = () => {
  const [p1, setP1] = useState<'A' | 'O'>('A');
  const [p2, setP2] = useState<'B' | 'O'>('O');
  const pheno = p1 === 'A' && p2 === 'B' ? 'AB (codominance)' : p1 === 'A' ? 'A (A domine O)' : p2 === 'B' ? 'B (B domine O)' : 'O';
  return (
    <div className="space-y-3">
      <div className="text-xs font-bold uppercase tracking-wide text-[var(--emerald)]">
        Labo SVT — Combinaison d&apos;allèles (groupes sanguins)
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={() => setP1(p1 === 'A' ? 'O' : 'A')} className="cap-btn-soft px-3 py-1.5 text-xs">
          Allèle 1 : {p1}
        </button>
        <button type="button" onClick={() => setP2(p2 === 'B' ? 'O' : 'B')} className="cap-btn-soft px-3 py-1.5 text-xs">
          Allèle 2 : {p2}
        </button>
      </div>
      <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-sm">
        Génotype ({p1} // {p2}) → Phénotype : <strong>Groupe {pheno}</strong>
      </div>
    </div>
  );
};

// 9. Labo Effort physique (SVT)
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
        <input type="range" min={0} max={100} value={intensity} onChange={(e) => setIntensity(Number(e.target.value))} className="w-full" />
      </label>
      <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-sm flex flex-wrap gap-4">
        <span>Fréquence cardiaque : <strong>{fc} bpm</strong></span>
        <span>Fréquence respiratoire : <strong>{fr} cycles/min</strong></span>
      </div>
    </div>
  );
};

// 10. Labo Carte repères (HG)
const LaboCarteReperes: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_carte_reperes' }>;
}> = ({ descriptor }) => {
  const spots = [
    { name: 'Mégalopole européenne', info: 'Cœur économique dense allant de Londres à Milan.' },
    { name: 'Façade maritime atlantique', info: 'Interface majeure du commerce mondial (ports conteneurs).' },
    { name: 'Métropoles mondiales', info: 'Pôles de commandement politique, financier et culturel.' },
  ];
  const [idx, setIdx] = useState(0);
  return (
    <div className="space-y-3">
      <div className="text-xs font-bold uppercase tracking-wide text-[var(--amber)]">
        Labo Géographie — Repères spatiaux ({descriptor.map || 'monde'})
      </div>
      <div className="flex flex-wrap gap-2">
        {spots.map((s, i) => (
          <button
            key={s.name}
            type="button"
            onClick={() => setIdx(i)}
            className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
              idx === i
                ? 'bg-[var(--amber)] text-white border-[var(--amber)]'
                : 'bg-[var(--surface)] text-[var(--ink-soft)] border-[var(--border)]'
            }`}
          >
            {s.name}
          </button>
        ))}
      </div>
      <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-sm">
        {spots[idx]!.info}
      </div>
    </div>
  );
};

// 11. Labo Frise chronologique (HG)
const LaboFrise: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_frise' }>;
}> = ({ descriptor }) => {
  const items = descriptor.items && descriptor.items.length > 0
    ? descriptor.items
    : [
        { y: '1789', txt: 'Révolution française & DDHC' },
        { y: '1848', txt: 'Abolition de l’esclavage & IIe République' },
        { y: '1905', txt: 'Loi de séparation des Églises et de l’État' },
      ];
  const [revealed, setRevealed] = useState(false);

  return (
    <div className="space-y-3">
      <div className="text-xs font-bold uppercase tracking-wide text-[var(--amber)]">
        Labo Histoire — {descriptor.title || 'Frise chronologique'}
      </div>
      <div className="space-y-1.5">
        {items.slice(0, 6).map((it, i) => (
          <div key={i} className="rounded-xl bg-[var(--surface)] border border-[var(--border)] px-3 py-2 text-sm flex items-center gap-3">
            <span className="font-extrabold text-[var(--amber)] w-16 shrink-0">
              {revealed ? it.y : '????'}
            </span>
            <span>{it.txt}</span>
          </div>
        ))}
      </div>
      <button type="button" onClick={() => setRevealed((v) => !v)} className="cap-btn-soft px-3.5 py-1.5 text-xs">
        {revealed ? 'Masquer les dates pour se tester' : 'Révéler les dates'}
      </button>
    </div>
  );
};

// 12. Labo Syntaxe (Français)
const LaboSyntaxe: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_syntaxe' }>;
}> = ({ descriptor }) => {
  const groups = descriptor.items?.[0]?.groups ?? [
    { txt: 'Le jeune narrateur', role: 'Sujet', col: '#2563EB' },
    { txt: 'observe', role: 'Verbe conjugué', col: '#BE123C' },
    { txt: 'les étoiles', role: 'COD', col: '#0F766E' },
    { txt: 'en silence.', role: 'CC de manière', col: '#C2410C' },
  ];
  const [selectedIdx, setSelectedIdx] = useState<number | null>(0);

  return (
    <div className="space-y-3">
      <div className="text-xs font-bold uppercase tracking-wide text-[var(--indigo)]">
        Labo Français — {descriptor.title || 'Analyse syntaxique interactive'}
      </div>
      <div className="flex flex-wrap gap-2">
        {groups.map((g, i) => (
          <button
            key={i}
            type="button"
            onClick={() => setSelectedIdx(i)}
            className="px-3 py-1.5 rounded-xl border-2 text-sm font-semibold bg-[var(--surface)] cursor-pointer"
            style={{ borderColor: selectedIdx === i ? g.col : 'var(--border)' }}
          >
            {g.txt}
          </button>
        ))}
      </div>
      {selectedIdx !== null && groups[selectedIdx] && (
        <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-sm">
          Fonction de « <strong>{groups[selectedIdx]!.txt}</strong> » :{' '}
          <strong style={{ color: groups[selectedIdx]!.col }}>{groups[selectedIdx]!.role}</strong>
        </div>
      )}
    </div>
  );
};

// 13. Labo Réécriture (Français)
const LaboReecriture: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_reecriture' }>;
}> = ({ descriptor }) => {
  const task = descriptor.items?.[0] ?? {
    consigne: 'Réécris au pluriel en remplaçant « Il » par « Ils ».',
    source: 'Il finit son travail et prend son cahier.',
    expected: 'Ils finissent leur travail et prennent leur cahier.',
  };
  const [val, setVal] = useState('');
  const [checked, setChecked] = useState(false);
  const ok = normalizeText(val) === normalizeText(task.expected);

  return (
    <div className="space-y-2.5">
      <div className="text-xs font-bold uppercase tracking-wide text-[var(--indigo)]">
        Labo Français — Réécriture
      </div>
      <p className="text-xs font-semibold m-0">{task.consigne}</p>
      <p className="text-sm italic bg-[var(--surface)] rounded-xl p-2.5 border border-[var(--border)] m-0">
        {task.source}
      </p>
      <input
        type="text"
        value={val}
        onChange={(e) => {
          setVal(e.target.value);
          setChecked(false);
        }}
        placeholder="Tape ta réécriture..."
        className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm"
      />
      <button type="button" onClick={() => setChecked(true)} className="cap-btn-soft px-3.5 py-1.5 text-xs">
        Vérifier
      </button>
      {checked && (
        <div className="text-xs p-2.5 rounded-xl bg-[var(--surface)] border border-[var(--border)]">
          {ok ? '✓ Parfait !' : `Attendu : ${task.expected}`}
        </div>
      )}
    </div>
  );
};

// 14. Labo Lang Builder (EN/ES phrase builder)
const LaboLangBuilder: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_lang_builder' }>;
}> = ({ descriptor }) => {
  const task = descriptor.tasks?.[0] ?? {
    target: ['Yesterday', 'I', 'went', 'to', 'school'],
    fr: 'Hier, je suis allé à l’école.',
  };
  const [built, setBuilt] = useState<string[]>([]);
  const pool = [...task.target].sort();
  const isComplete = built.length === task.target.length;
  const isOk = built.join(' ') === task.target.join(' ');

  return (
    <div className="space-y-2.5">
      <div className="text-xs font-bold uppercase tracking-wide text-[var(--accent)]">
        Labo Langues — Construis la phrase ({descriptor.lang === 'es' ? 'Espagnol' : 'Anglais'})
      </div>
      <p className="text-sm m-0 font-semibold">{task.fr}</p>
      <div className="min-h-10 rounded-xl bg-[var(--surface)] border border-[var(--border)] p-2 flex flex-wrap gap-1.5">
        {built.map((w, i) => (
          <button
            key={`${w}-${i}`}
            type="button"
            onClick={() => setBuilt((prev) => prev.filter((_, idx) => idx !== i))}
            className="px-2.5 py-1 rounded-lg bg-[var(--accent)] text-[var(--accent-ink)] text-xs font-bold border-0 cursor-pointer"
          >
            {w}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {pool.map((w, i) => (
          <button
            key={`${w}-${i}`}
            type="button"
            onClick={() => setBuilt((prev) => [...prev, w])}
            className="px-2.5 py-1 rounded-lg bg-[var(--surface)] border border-[var(--border)] text-xs font-semibold cursor-pointer"
          >
            + {w}
          </button>
        ))}
      </div>
      {isComplete && (
        <div className="text-xs font-bold">
          {isOk ? '✓ Phrase correcte !' : `Ordre attendu : ${task.target.join(' ')}`}
        </div>
      )}
    </div>
  );
};

// 15. Labo Lang Choice (for/since, ser/estar, etc.)
const LaboLangChoice: React.FC<{
  descriptor: Extract<InteractiveLabDescriptor, { id: 'labo_lang_choice' }>;
}> = ({ descriptor }) => {
  const item = descriptor.items?.[0] ?? {
    before: 'I have lived here',
    after: 'three years.',
    opts: ['for', 'since'],
    ans: 0,
    rule: 'FOR + durée (three years) ; SINCE + point de départ (2022).',
  };
  const [chosen, setChosen] = useState<number | null>(null);

  return (
    <div className="space-y-2.5">
      <div className="text-xs font-bold uppercase tracking-wide text-[var(--accent)]">
        Labo Langues — {descriptor.title || 'Choisis le bon mot'}
      </div>
      <p className="text-sm m-0">
        {item.before} <strong className="underline">___</strong> {item.after}
      </p>
      <div className="flex flex-wrap gap-2">
        {item.opts.map((opt, idx) => (
          <button
            key={opt}
            type="button"
            onClick={() => setChosen(idx)}
            className={`px-3.5 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
              chosen === idx
                ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                : 'bg-[var(--surface)] text-[var(--ink)] border-[var(--border)]'
            }`}
          >
            {opt}
          </button>
        ))}
      </div>
      {chosen !== null && (
        <div className="text-xs rounded-xl bg-[var(--surface)] border border-[var(--border)] p-2.5">
          <strong>{chosen === item.ans ? '✓ Exact !' : `✗ Réponse : ${item.opts[item.ans]}`}</strong> — {item.rule}
        </div>
      )}
    </div>
  );
};

// 16. Labo Circuit électrique générique (`labo`)
const LaboCircuit: React.FC = () => {
  const [mode, setMode] = useState<'serie' | 'derivation'>('serie');
  const [uGen] = useState(12);
  return (
    <div className="space-y-3">
      <div className="text-xs font-bold uppercase tracking-wide text-[var(--accent)]">
        Labo Électricité — Circuit en série vs dérivation
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => setMode('serie')}
          className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
            mode === 'serie'
              ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
              : 'bg-[var(--surface)] border-[var(--border)]'
          }`}
        >
          Série (additivité des tensions)
        </button>
        <button
          type="button"
          onClick={() => setMode('derivation')}
          className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer ${
            mode === 'derivation'
              ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
              : 'bg-[var(--surface)] border-[var(--border)]'
          }`}
        >
          Dérivation (unicité des tensions)
        </button>
      </div>
      <div className="rounded-xl bg-[var(--surface)] border border-[var(--border)] p-3 text-sm">
        {mode === 'serie' ? (
          <span>Générateur {uGen} V → L₁ ({uGen / 2} V) + L₂ ({uGen / 2} V) = {uGen} V · Même intensité partout.</span>
        ) : (
          <span>Générateur {uGen} V → L₁ ({uGen} V) et L₂ ({uGen} V) · Les intensités s&apos;additionnent au nœud.</span>
        )}
      </div>
    </div>
  );
};
