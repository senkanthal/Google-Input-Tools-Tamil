export type Strategy = 'weighted' | 'rules' | 'itrans';
export interface Segment {
  source: string;
  target: string;
  score: number;
  kind: 'rule' | 'dictionary' | 'personal' | 'literal' | 'model';
}
export interface Candidate {
  text: string;
  score: number;
  segments?: readonly Segment[];
}
export interface Options {
  strategy?: Strategy;
  limit?: number;
  explain?: boolean;
  signal?: AbortSignal;
  reproducible?: boolean;
}
export interface WeightedMapping {
  source: string;
  target: string;
  probability: number;
}
export interface DictionaryEntry {
  source: string;
  target: string;
  score: number;
}

const vowels = {
  aa: ['ஆ', 'ா'],
  ii: ['ஈ', 'ீ'],
  uu: ['ஊ', 'ூ'],
  ee: ['ஏ', 'ே'],
  oo: ['ஓ', 'ோ'],
  ai: ['ஐ', 'ை'],
  au: ['ஔ', 'ௌ'],
  a: ['அ', ''],
  i: ['இ', 'ி'],
  u: ['உ', 'ு'],
  e: ['எ', 'ெ'],
  o: ['ஒ', 'ொ'],
} as const;
const natural: Record<string, readonly string[]> = {
  ng: ['ங'],
  nj: ['ஞ'],
  ny: ['ஞ'],
  zh: ['ழ'],
  th: ['த'],
  dh: ['த'],
  ch: ['ச'],
  sh: ['ஷ', 'ச'],
  nh: ['ந'],
  rr: ['ற'],
  nn: ['ண'],
  ll: ['ள'],
  k: ['க'],
  g: ['க'],
  c: ['க', 'ச'],
  s: ['ச', 'ஸ'],
  j: ['ஜ', 'ச'],
  t: ['ட', 'த'],
  d: ['ட', 'த'],
  n: ['ன', 'ந', 'ண'],
  p: ['ப'],
  b: ['ப'],
  m: ['ம'],
  y: ['ய'],
  r: ['ர', 'ற'],
  l: ['ல', 'ள', 'ழ'],
  v: ['வ'],
  w: ['வ'],
  h: ['ஹ'],
  f: ['ஃப', 'ப'],
  N: ['ண'],
  L: ['ள'],
  R: ['ற'],
  T: ['ட'],
};
const itrans: Record<string, readonly string[]> = {
  kSh: ['க்ஷ'],
  '~N': ['ங'],
  '~n': ['ஞ'],
  ng: ['ங'],
  nj: ['ஞ'],
  ch: ['ச'],
  zh: ['ழ'],
  sh: ['ஷ'],
  Sh: ['ஷ'],
  th: ['த'],
  dh: ['த'],
  nh: ['ந'],
  k: ['க'],
  g: ['க'],
  c: ['ச'],
  j: ['ஜ'],
  T: ['ட'],
  D: ['ட'],
  N: ['ண'],
  t: ['த'],
  d: ['த'],
  n: ['ன'],
  p: ['ப'],
  b: ['ப'],
  m: ['ம'],
  y: ['ய'],
  r: ['ர'],
  R: ['ற'],
  l: ['ல'],
  L: ['ள'],
  v: ['வ'],
  w: ['வ'],
  s: ['ஸ'],
  h: ['ஹ'],
};
const longVowels = {
  A: vowels.aa,
  I: vowels.ii,
  U: vowels.uu,
  E: vowels.ee,
  O: vowels.oo,
};
const vowelEntries = [...Object.entries(vowels), ...Object.entries(longVowels)];
const authored: readonly [string, string][] = [
  ['vanakkam', 'வணக்கம்'],
  ['vaNakkam', 'வணக்கம்'],
  ['tamil', 'தமிழ்'],
  ['tamizh', 'தமிழ்'],
  ['thamizh', 'தமிழ்'],
  ['nanri', 'நன்றி'],
  ['nandri', 'நன்றி'],
  ['kaatru', 'காற்று'],
  ['pirahu', 'பிறகு'],
  ['piragu', 'பிறகு'],
  ['amma', 'அம்மா'],
  ['appa', 'அப்பா'],
  ['naal', 'நாள்'],
  ['tamilnaadu', 'தமிழ்நாடு'],
  ['yaazhppaanam', 'யாழ்ப்பாணம்'],
  ['chennai', 'சென்னை'],
  ['kanini', 'கணினி'],
];
type Path = { text: string; score: number; segments: readonly Segment[] };

const match = (value: string, token: string, index: number) =>
  value.startsWith(token, index);
const order = (a: Path, b: Path) =>
  b.score - a.score || (a.text < b.text ? -1 : a.text > b.text ? 1 : 0);

function best(paths: readonly Path[], limit: number) {
  const unique = new Map<string, Path>();
  for (const path of paths) {
    const normalized = path.text.normalize('NFC');
    const previous = unique.get(normalized);
    if (!previous || path.score > previous.score)
      unique.set(normalized, { ...path, text: normalized });
  }
  return [...unique.values()].sort(order).slice(0, limit);
}

function append(path: Path, segment: Segment): Path {
  return {
    text: path.text + segment.target,
    score: path.score + segment.score,
    segments: [...path.segments, segment],
  };
}

function ruleEdges(
  word: string,
  offset: number,
  strategy: Strategy
): Segment[] {
  const exact = strategy === 'itrans';
  const table = exact ? itrans : natural;
  const edges: Segment[] = [];
  const add = (source: string, target: string, score: number) =>
    edges.push({ source, target, score, kind: 'rule' });
  for (const [token, [letter]] of vowelEntries) {
    if (match(word, token, offset)) add(token, letter, -0.6);
  }
  if (exact && match(word, 'H', offset)) add('H', 'ஃ', -0.6);
  if (exact && match(word, 'M', offset)) add('M', 'ஂ', -0.6);
  for (const [token, defaults] of Object.entries(table)) {
    if (!match(word, token, offset)) continue;
    const after = offset + token.length;
    const letters =
      !exact && token === 'n' && offset === 0 ? ['ந', 'ன', 'ண'] : defaults;
    letters.forEach((letter, rank) => {
      for (const [vowel, [, sign]] of vowelEntries) {
        if (match(word, vowel, after))
          add(token + vowel, letter + sign, -0.55 - rank * 0.9);
      }
      add(token, letter + '்', -0.85 - rank * 0.9);
    });
  }
  return edges;
}

export class PersonalDictionary {
  private readonly selections = new Map<string, Map<string, number>>();

  record(source: string, target: string, count = 1): void {
    if (
      !source ||
      !target ||
      source.length > 256 ||
      target.length > 512 ||
      !Number.isSafeInteger(count) ||
      count < 1
    )
      throw new RangeError('Invalid personal entry');
    const key = source.normalize('NFC');
    const text = target.normalize('NFC');
    const values = this.selections.get(key) ?? new Map<string, number>();
    if (
      (!this.selections.has(key) && this.selections.size >= 1024) ||
      (!values.has(text) && values.size >= 16)
    )
      throw new RangeError('Personal dictionary is full');
    values.set(text, Math.min(10_000, (values.get(text) ?? 0) + count));
    this.selections.set(key, values);
  }

  entries(source: string): readonly (readonly [string, number])[] {
    return [...(this.selections.get(source) ?? [])];
  }

  export(): { source: string; target: string; count: number }[] {
    return [...this.selections].flatMap(([source, values]) =>
      [...values].map(([target, count]) => ({ source, target, count }))
    );
  }

  reset(): void {
    this.selections.clear();
  }
}

export class TamilEngine {
  readonly metadata = {
    language: 'ta',
    version: '1.0.0-rules',
    provenance: 'Senkanthal authored rules',
  };
  private readonly dictionary = new Map<string, DictionaryEntry[]>();
  private readonly startIndex = new Map<string, WeightedMapping[]>();

  constructor(
    model: {
      mappings?: Iterable<WeightedMapping>;
      dictionary?: Iterable<DictionaryEntry>;
      personal?: PersonalDictionary;
    } = {}
  ) {
    this.personal = model.personal;
    for (const [source, target] of authored)
      this.addEntry({ source, target, score: 3 });
    let count = 0;
    for (const item of model.dictionary ?? []) {
      if (
        ++count > 100_000 ||
        !item.source ||
        item.source.length > 256 ||
        item.target.length > 512 ||
        !Number.isFinite(item.score) ||
        Math.abs(item.score) > 1e6
      )
        throw new RangeError('Invalid dictionary entry');
      this.addEntry({
        ...item,
        source: item.source.normalize('NFC'),
        target: item.target.normalize('NFC'),
      });
    }
    count = 0;
    for (const item of model.mappings ?? []) {
      if (
        ++count > 500_000 ||
        !item.source ||
        item.source.length > 32 ||
        item.target.length > 128 ||
        !(item.probability > 0 && item.probability <= 1)
      )
        throw new RangeError('Invalid weighted mapping');
      const start = item.source.charAt(0);
      const mappings = this.startIndex.get(start) ?? [];
      mappings.push({ ...item, target: item.target.normalize('NFC') });
      this.startIndex.set(start, mappings);
    }
  }

  readonly personal: PersonalDictionary | undefined;

  private addEntry(entry: DictionaryEntry) {
    const entries = this.dictionary.get(entry.source) ?? [];
    entries.push(entry);
    this.dictionary.set(entry.source, entries);
  }

  hasEntry(source: string) {
    return this.dictionary.has(source.normalize('NFC'));
  }

  private weightedWord(word: string, limit: number, options: Options): Path[] {
    const beams: Path[][] = Array.from({ length: word.length + 1 }, () => []);
    beams[0]?.push({ text: '', score: 0, segments: [] });
    for (let i = 0; i < word.length; i++) {
      options.signal?.throwIfAborted();
      const current = best(beams[i] ?? [], limit);
      const edges = ruleEdges(word, i, 'weighted');
      for (const entry of this.startIndex.get(word.charAt(i)) ?? []) {
        if (match(word, entry.source, i))
          edges.push({
            source: entry.source,
            target: entry.target,
            score: Math.log(entry.probability),
            kind: 'model',
          });
      }
      const char = word.charAt(i);
      edges.push({ source: char, target: char, score: -8, kind: 'literal' });
      const byEnd = new Map<number, Segment[]>();
      for (const edge of edges) {
        const end = i + edge.source.length;
        const group = byEnd.get(end) ?? [];
        group.push(edge);
        byEnd.set(end, group);
      }
      for (const [end, group] of byEnd) {
        const segmentPaths = best(
          group.map((edge) =>
            append({ text: '', score: 0, segments: [] }, edge)
          ),
          limit
        );
        const next = [...(beams[end] ?? [])];
        for (const path of current)
          for (const edge of segmentPaths) {
            next.push({
              text: path.text + edge.text,
              score: path.score + edge.score,
              segments: [...path.segments, ...edge.segments],
            });
          }
        beams[end] = best(next, limit);
      }
    }
    return beams[word.length] ?? [];
  }

  private decodeWord(
    word: string,
    strategy: Strategy,
    limit: number,
    options: Options
  ): Path[] {
    const initial: Path = { text: '', score: 0, segments: [] };
    if (strategy !== 'weighted') {
      let path = initial;
      for (let i = 0; i < word.length;) {
        options.signal?.throwIfAborted();
        const edges = ruleEdges(word, i, strategy).sort(
          (a, b) => b.source.length - a.source.length || b.score - a.score
        );
        const char = word.charAt(i);
        const edge = edges[0] ?? {
          source: char,
          target: char,
          score: -8,
          kind: 'literal',
        };
        path = append(path, edge);
        i += edge.source.length;
      }
      return [path];
    }
    const paths = this.weightedWord(word, Math.max(16, limit), options);
    for (const entry of this.dictionary.get(word) ?? []) {
      paths.push(
        append(initial, {
          source: word,
          target: entry.target,
          score: entry.score,
          kind: 'dictionary',
        })
      );
    }
    if (!options.reproducible) {
      for (const [target, count] of this.personal?.entries(word) ?? []) {
        paths.push(
          append(initial, {
            source: word,
            target,
            score: 4 + Math.log1p(count),
            kind: 'personal',
          })
        );
      }
    }
    return best(paths, limit);
  }

  transliterate(input: string, options: Options = {}): readonly Candidate[] {
    const { limit = 5, strategy = 'weighted' } = options;
    if (!Number.isInteger(limit) || limit < 1 || limit > 20)
      throw new RangeError('Candidate limit must be 1–20');
    if (input.length > 512)
      throw new RangeError('Input exceeds 512 UTF-16 code units');
    options.signal?.throwIfAborted();
    if (!input) return [];
    let paths: Path[] = [{ text: '', score: 0, segments: [] }];
    for (const part of input.match(/(?:[A-Za-z]|~(?=[Nn]))+|[^A-Za-z~]+|~/gu) ??
      []) {
      options.signal?.throwIfAborted();
      const choices: Path[] =
        /^[A-Za-z~]+$/.test(part) && part !== '~'
          ? this.decodeWord(part, strategy, limit, options)
          : [
              {
                text: part,
                score: 0,
                segments: [
                  { source: part, target: part, score: 0, kind: 'literal' },
                ],
              },
            ];
      paths = best(
        paths.flatMap((left) =>
          choices.map((right) => ({
            text: left.text + right.text,
            score: left.score + right.score,
            segments: [...left.segments, ...right.segments],
          }))
        ),
        limit
      );
    }
    return paths.map(({ text, score, segments }) =>
      options.explain ? { text, score, segments } : { text, score }
    );
  }
}
