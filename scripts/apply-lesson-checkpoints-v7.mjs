import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const GRADES_DIR = path.join(ROOT, 'src', 'data', 'grades', '4e');
const CHECKPOINTS_DIR = path.join(ROOT, 'scripts', 'checkpoints-v7');

const SLICE_FILES = [
  'maths_a.json',
  'maths_b.json',
  'phys_tech.json',
  'svt_es.json',
  'fr.json',
  'en.json',
  'hg_hist.json',
  'hg_geo_emc.json',
];

const SUBJECT_FILES = [
  'maths.json',
  'fr.json',
  'phys.json',
  'svt.json',
  'hg.json',
  'en.json',
  'es.json',
  'tech.json',
];

const TWO_CHAR_DOMAIN_TOKENS = new Set([
  'ip',
  'ph',
  'ue',
  'o2',
  'h2',
  'n2',
  'ko',
  'mo',
  'go',
  'hz',
  'db',
  'km',
  'ms',
]);

const STOPWORDS = new Set([
  'les', 'des', 'une', 'par', 'sur', 'aux', 'est', 'que', 'qui', 'pas', 'ses', 'ces',
  'ont', 'ete', 'etre', 'avoir', 'faire', 'dire', 'dans', 'pour', 'avec', 'sans',
  'comme', 'cette', 'sont', 'quel', 'quelle', 'quelles', 'quels', 'comment', 'pourquoi',
  'plus', 'moins', 'entre', 'tout', 'tous', 'toute', 'toutes', 'fait', 'peut', 'doit',
  'alors', 'donc', 'mais', 'aussi', 'bien', 'tres', 'chaque', 'autre', 'autres', 'meme',
  'memes', 'elle', 'elles', 'nous', 'vous', 'leur', 'leurs', 'dont', 'quand', 'apres',
  'avant', 'sous', 'vers', 'chez', 'cela', 'ceci', 'encore', 'toujours', 'jamais', 'soit',
  'etape', 'etapes', 'question', 'questions', 'reponse', 'reponses', 'exemple', 'exemples',
  'methode', 'methodes', 'cours', 'chapitre', 'controle', 'calculer', 'donner', 'trouver',
  'choisir', 'parmi', 'suivantes', 'suivants', 'suivante', 'suivant', 'signifie', 'appelle',
  'vrai', 'faux', 'the', 'and', 'for', 'are', 'was', 'were', 'that', 'this', 'with',
  'from', 'have', 'what', 'which', 'when', 'where', 'los', 'las', 'una', 'del', 'para',
  'como', 'pero', 'este', 'esta', 'estos', 'estas', 'sobre', 'cual', 'quien',
]);

function normalizeFold(value) {
  return String(value ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function stripHtml(value) {
  return String(value ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ');
}

function tokenizeDistinctive(text) {
  const tokens = normalizeFold(stripHtml(text)).split(/[^a-z0-9]+/);
  const kept = [];
  for (const tok of tokens) {
    if (!tok) continue;
    if (TWO_CHAR_DOMAIN_TOKENS.has(tok) || (tok.length >= 3 && !STOPWORDS.has(tok))) {
      kept.push(tok);
    }
  }
  return [...new Set(kept)];
}

function hasVisibleContent(block) {
  return (
    Boolean(block.html && block.html.trim().length > 0) ||
    Boolean(block.fig) ||
    Boolean(block.fig2)
  );
}

function hasBrokenLtPattern(text) {
  const s = String(text ?? '');
  if (/<\s*script/i.test(s)) return true;
  // Raw '<' followed by space, digit, '=', or non-whitelisted HTML tag
  if (/<[\s0-9=]/.test(s)) return true;
  if (/<(?!\/?(?:b|strong|em|i|code|sub|sup|br|span|u)\b)/i.test(s)) return true;
  return false;
}

function scoreTextAgainstProfile(tokens, profile, idfMap) {
  let score = 0;
  for (const tok of tokens) {
    const w = profile.get(tok);
    if (w) score += w * (idfMap.get(tok) ?? 0.25);
  }
  return score;
}

function main() {
  const allEntries = new Map();

  for (const fileName of SLICE_FILES) {
    const filePath = path.join(CHECKPOINTS_DIR, fileName);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Missing slice file: ${filePath}`);
    }
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error(`Invalid JSON root object in ${fileName}`);
    }
    for (const [key, val] of Object.entries(parsed)) {
      if (allEntries.has(key)) {
        throw new Error(`Duplicate key "${key}" found in ${fileName}`);
      }
      allEntries.set(key, { fileName, ...val });
    }
  }

  const usedKeys = new Set();
  const validationErrors = [];
  const suspiciousAlignments = [];
  const answerCounts = new Map();
  let visibleCount = 0;
  let updatedFiles = 0;

  for (const subjFile of SUBJECT_FILES) {
    const subjPath = path.join(GRADES_DIR, subjFile);
    const rawText = fs.readFileSync(subjPath, 'utf8');
    const data = JSON.parse(rawText);

    for (const ch of data.chapters) {
      const visibleIndices = [];
      ch.lesson.forEach((block, rawIdx) => {
        if (hasVisibleContent(block)) {
          visibleIndices.push(rawIdx);
        }
      });

      // Build chapter IDF profiles for cross-step alignment audit
      const stepProfiles = new Map();
      const docFreq = new Map();
      for (const rawIdx of visibleIndices) {
        const b = ch.lesson[rawIdx];
        const profile = new Map();
        for (const t of tokenizeDistinctive(b.html)) profile.set(t, 1);
        for (const t of tokenizeDistinctive(b.heading)) profile.set(t, 3);
        stepProfiles.set(rawIdx, profile);
        for (const t of profile.keys()) {
          docFreq.set(t, (docFreq.get(t) ?? 0) + 1);
        }
      }
      const idfMap = new Map();
      for (const [tok, df] of docFreq.entries()) {
        idfMap.set(
          tok,
          visibleIndices.length <= 1
            ? 1.0
            : Math.log((visibleIndices.length + 1) / (df + 1)) + 0.25,
        );
      }

      ch.lesson.forEach((block, rawIdx) => {
        if (!hasVisibleContent(block)) {
          // Ensure empty widget stub stays untouched with no checkpoint
          if (block.checkpoint !== undefined) {
            validationErrors.push(`${subjFile}/${ch.id}::${rawIdx} is non-visible stub but has checkpoint`);
          }
          return;
        }

        visibleCount += 1;
        const key = `${ch.id}::${rawIdx}`;
        const entry = allEntries.get(key);
        if (!entry) {
          validationErrors.push(`Missing checkpoint entry for ${key}`);
          return;
        }
        usedKeys.add(key);

        if (entry.expectedHeading !== block.heading) {
          validationErrors.push(
            `${key}: expectedHeading mismatch ("${entry.expectedHeading}" !== "${block.heading}")`,
          );
        }

        const q = typeof entry.question === 'string' ? entry.question.trim() : '';
        const opts = Array.isArray(entry.options) ? entry.options : [];
        const ans = entry.answer;
        const expl = typeof entry.explanation === 'string' ? entry.explanation.trim() : '';

        if (q.length < 15) {
          validationErrors.push(`${key}: question too short ("${q}")`);
        }
        if (opts.length < 3 || opts.length > 4) {
          validationErrors.push(`${key}: options.length must be 3 or 4 (got ${opts.length})`);
        }
        const optNorms = opts.map((o) => normalizeFold(String(o ?? '').trim()));
        if (optNorms.some((o) => o.length === 0) || new Set(optNorms).size !== opts.length) {
          validationErrors.push(`${key}: blank or duplicate options`);
        }
        if (!Number.isInteger(ans) || ans < 0 || ans >= opts.length) {
          validationErrors.push(`${key}: invalid answer index ${ans}`);
        }
        if (expl.length < 20) {
          validationErrors.push(`${key}: explanation too short ("${expl}")`);
        }
        for (const fieldVal of [q, expl, ...opts]) {
          if (hasBrokenLtPattern(fieldVal)) {
            validationErrors.push(`${key}: unsafe or broken '<' pattern in "${fieldVal}"`);
          }
        }

        answerCounts.set(ans, (answerCounts.get(ans) ?? 0) + 1);

        // Cross-step semantic audit
        const cpText = `${q} ${opts[ans] ?? ''} ${expl}`;
        const cpTokens = tokenizeDistinctive(cpText);
        const ownScore = scoreTextAgainstProfile(cpTokens, stepProfiles.get(rawIdx), idfMap);
        let bestOtherIdx = -1;
        let bestOtherScore = 0;
        for (const otherIdx of visibleIndices) {
          if (otherIdx === rawIdx) continue;
          const sc = scoreTextAgainstProfile(cpTokens, stepProfiles.get(otherIdx), idfMap);
          if (sc > bestOtherScore) {
            bestOtherScore = sc;
            bestOtherIdx = otherIdx;
          }
        }
        if (bestOtherIdx >= 0 && bestOtherScore > ownScore * 1.6 && ownScore < 1.5) {
          suspiciousAlignments.push({
            key,
            heading: block.heading,
            ownScore: Number(ownScore.toFixed(2)),
            bestOtherIdx,
            bestOtherHeading: ch.lesson[bestOtherIdx].heading,
            bestOtherScore: Number(bestOtherScore.toFixed(2)),
            question: q.slice(0, 120),
          });
        }

        block.checkpoint = {
          question: q,
          options: opts.map((o) => String(o)),
          answer: ans,
          explanation: expl,
        };
      });
    }

    const nextText = JSON.stringify(data, null, 2) + '\n';
    if (nextText !== rawText) {
      fs.writeFileSync(subjPath, nextText, 'utf8');
      updatedFiles += 1;
    }
  }

  for (const key of allEntries.keys()) {
    if (!usedKeys.has(key)) {
      validationErrors.push(`Orphan/unused key in slice JSONs: ${key}`);
    }
  }

  const dist = {};
  for (const [idx, count] of [...answerCounts.entries()].sort((a, b) => a[0] - b[0])) {
    dist[idx] = {
      count,
      pct: visibleCount > 0 ? Number(((count / visibleCount) * 100).toFixed(1)) : 0,
    };
  }

  console.log(
    JSON.stringify(
      {
        visibleCount,
        loadedEntries: allEntries.size,
        updatedFiles,
        answerDistribution: dist,
        validationErrorsCount: validationErrors.length,
        suspiciousAlignmentsCount: suspiciousAlignments.length,
      },
      null,
      2,
    ),
  );

  if (validationErrors.length > 0) {
    console.error('\nVALIDATION ERRORS:\n' + validationErrors.slice(0, 40).join('\n'));
    process.exit(1);
  }

  for (const idx of [0, 1, 2]) {
    if (!dist[idx] || dist[idx].pct < 20) {
      console.error(`\nIMBALANCED ANSWER DISTRIBUTION for index ${idx}: ${JSON.stringify(dist[idx])}`);
      process.exit(1);
    }
  }

  if (suspiciousAlignments.length > 0) {
    console.log('\nSUSPICIOUS CROSS-STEP ALIGNMENTS TO INSPECT:');
    for (const s of suspiciousAlignments) {
      console.log(JSON.stringify(s));
    }
  }
}

main();
