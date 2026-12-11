import { type Strategy, TamilEngine } from '@senkanthal/engine';

export const corpus: readonly {
  roman: string;
  expected: readonly string[];
  group: string;
}[] = [
  { roman: 'paal', expected: ['பால்'], group: 'long vowel' },
  { roman: 'pal', expected: ['பல்'], group: 'short vowel' },
  { roman: 'mazhai', expected: ['மழை'], group: 'common' },
  { roman: 'meen', expected: ['மீன்'], group: 'common' },
  { roman: 'aththu', expected: ['அத்து'], group: 'doubling' },
  { roman: 'akilaa', expected: ['அகிலா'], group: 'personal name' },
  { roman: 'thirukONamalai', expected: ['திருகோணமலை'], group: 'Sri Lanka' },
  { roman: 'madurai', expected: ['மதுரை'], group: 'India' },
  { roman: 'minnanjal', expected: ['மின்னஞ்சல்'], group: 'technical' },
  { roman: 'raedioo', expected: ['ரேடியோ'], group: 'borrowed' },
  { roman: 'uLLam', expected: ['உள்ளம்'], group: 'ambiguous consonant' },
  { roman: 'anRu', expected: ['அன்று'], group: 'alternative spelling' },
  { roman: 'nuthal', expected: ['நுதல்'], group: 'rare' },
  { roman: 'puthiya malar', expected: ['புதிய மலர்'], group: 'multi-word' },
  { roman: 'தமிழ், isai 2026', expected: ['தமிழ், இசை 2026'], group: 'mixed' },
];

function distance(a: readonly string[], b: readonly string[]) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  a.forEach((char, i) => {
    const next = [i + 1];
    b.forEach((other, j) => {
      next.push(
        Math.min(
          (row[j + 1] ?? Infinity) + 1,
          (next[j] ?? Infinity) + 1,
          (row[j] ?? Infinity) + Number(char !== other)
        )
      );
    });
    row = next;
  });
  return row[b.length] ?? 0;
}

function errors(
  top: string,
  expected: readonly string[],
  split: (text: string) => string[]
) {
  const candidate = split(top);
  const scores = expected.map((reference) => {
    const tokens = split(reference);
    return { edits: distance(tokens, candidate), units: tokens.length };
  });
  return scores.reduce((best, score) =>
    score.edits / score.units < best.edits / best.units ? score : best
  );
}

export function evaluate(strategy: Strategy = 'weighted', repeats = 5) {
  if (!Number.isInteger(repeats) || repeats < 1 || repeats > 100)
    throw new RangeError('Repeat count must be 1–100');
  const loadStarted = performance.now();
  const engine = new TamilEngine();
  const loadMs = performance.now() - loadStarted;
  const coldStarted = performance.now();
  engine.transliterate(corpus[0]?.roman ?? '', {
    strategy,
    reproducible: true,
  });
  const coldMs = performance.now() - coldStarted;
  const samples: number[] = [];
  const rows = corpus.map(({ roman, expected, group }) => {
    const ranked = engine.transliterate(roman, {
      strategy,
      reproducible: true,
    });
    const top = ranked[0]?.text ?? '';
    const rank = ranked.findIndex(({ text }) => expected.includes(text)) + 1;
    return {
      roman,
      expected,
      group,
      top,
      rank,
      covered: engine.hasEntry(roman),
      chars: errors(top, expected, (text) => Array.from(text)),
      words: errors(top, expected, (text) => text.split(/\s+/u)),
    };
  });
  for (let index = 0; index < repeats; index++)
    for (const { roman } of corpus) {
      const started = performance.now();
      engine.transliterate(roman, { strategy, reproducible: true });
      samples.push(performance.now() - started);
    }
  samples.sort((a, b) => a - b);
  const percentile = (p: number) =>
    samples[Math.ceil(samples.length * p) - 1] ?? 0;
  const accuracy = (k: number) =>
    rows.filter(({ rank }) => rank > 0 && rank <= k).length / rows.length;
  const unknown = rows.filter(({ covered }) => !covered);
  const aggregate = (key: 'chars' | 'words') =>
    rows.reduce((edits, row) => edits + row[key].edits, 0) /
    rows.reduce((units, row) => units + row[key].units, 0);
  return {
    strategy,
    metadata: engine.metadata,
    repeats,
    cases: rows.length,
    top1: accuracy(1),
    top3: accuracy(3),
    top5: accuracy(5),
    mrr:
      rows.reduce((sum, { rank }) => sum + (rank ? 1 / rank : 0), 0) /
      rows.length,
    cer: aggregate('chars'),
    wer: aggregate('words'),
    coverage: (rows.length - unknown.length) / rows.length,
    unseenTop1: unknown.length
      ? unknown.filter(({ rank }) => rank === 1).length / unknown.length
      : null,
    loadMs,
    coldMs,
    latencyMs: {
      p50: percentile(0.5),
      p95: percentile(0.95),
      p99: percentile(0.99),
    },
    rows,
  };
}
