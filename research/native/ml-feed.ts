import { replayMlAccumulator } from '@research/native/ml-accumulator';
import { accumulateSegment } from '@research/native/ranking-replay';
import { utf8Encoder } from '@research/native/utf8-bytes';

type ScoredRow = { text: string; score: number };
type SegmentType = 'PREFIX' | 'SIMPLE' | 'SUFFIX';

export type MlFeedRow = {
  type: SegmentType;
  source: string;
  sourceScore: number;
  targets: readonly ScoredRow[];
};

export type MlFeedPair = {
  leftSource: string;
  rightSource: string;
  leftTarget: string;
  rightTarget: string;
};

export type MlFeedEvent =
  | { kind: 'suffix-hit' | 'suffix-miss'; suffix: string }
  | { kind: 'suffix-prune'; suffix: string; cutoff: number; retained: string[] }
  | (MlFeedPair & { text: string } & (
        { kind: 'ordinary-join' } | { kind: 'vowel-suppressor-join' }
      ));

type MlFeedOptions = {
  rows: readonly MlFeedRow[];
  suffixLimit: number;
  contributionLimit?: number;
  vowelSuppressor?: string;
  allowsVowelSuppressor?: (pair: MlFeedPair) => boolean;
};

type Contribution =
  | ScoredRow
  | {
      text: string;
      targetWeight: number;
      sourceWeight: number;
      lengthFactor: 1 | 1.5;
    };

function collect(
  contributions: Iterable<Contribution>,
  onContribution: () => void
): ScoredRow[] {
  const scores = new Map<string, number>();

  function* updates(): Generator<ScoredRow> {
    for (const contribution of contributions) {
      onContribution();
      const { text } = contribution;
      const previous = scores.get(text) ?? 0;
      const score =
        'score' in contribution
          ? Math.fround(previous + contribution.score)
          : accumulateSegment(
              previous,
              contribution.targetWeight,
              contribution.sourceWeight,
              contribution.lengthFactor
            );
      scores.set(text, score);
      yield { text, score };
    }
  }

  return replayMlAccumulator(updates());
}

/** Replays pre-normalization feeds for authored UTF-8 segments and finite scores. */
export function replayMlFeed(
  source: string,
  {
    rows,
    suffixLimit,
    contributionLimit = Infinity,
    vowelSuppressor,
    allowsVowelSuppressor,
  }: MlFeedOptions
): { rows: ScoredRow[]; events: MlFeedEvent[] } {
  if (!Number.isSafeInteger(suffixLimit) || suffixLimit < 1) {
    throw new RangeError('Expected a positive ML suffix limit');
  }
  const segments = {
    PREFIX: new Map<string, MlFeedRow>(),
    SIMPLE: new Map<string, MlFeedRow>(),
    SUFFIX: new Map<string, MlFeedRow>(),
  };
  for (const row of rows) segments[row.type].set(row.source, row);
  const suffixCache = new Map<string, ScoredRow[]>();
  const events: MlFeedEvent[] = [];
  let contributions = 0;

  function consumeContribution() {
    if (++contributions > contributionLimit) {
      throw new RangeError('ML feed exceeded its contribution limit');
    }
  }

  function* segment(
    type: SegmentType,
    text: string,
    whole = false
  ): Generator<Contribution> {
    const row = segments[type].get(text);
    if (!row) return;
    let sourceWeight = row.sourceScore;
    if (whole) sourceWeight = 2;
    else if (type === 'SUFFIX') {
      sourceWeight = Math.fround(
        Math.fround(sourceWeight) * utf8Encoder.encode(text).length
      );
    }
    for (const target of row.targets) {
      yield {
        text: target.text,
        targetWeight: target.score,
        sourceWeight,
        lengthFactor: [...target.text].length > 1 ? 1.5 : 1,
      };
    }
  }

  function* leftCandidates(
    left: string,
    initial: boolean
  ): Generator<Contribution> {
    if (initial) yield* segment('PREFIX', left);
    yield* segment('SIMPLE', left);
  }

  function* suffixCandidates(suffix: string): Generator<Contribution> {
    yield* expand(suffix, false);
    yield* segment('SUFFIX', suffix);
  }

  function rightCandidates(suffix: string): ScoredRow[] {
    const cached = suffixCache.get(suffix);
    if (cached !== undefined) {
      events.push({ kind: 'suffix-hit', suffix });
      return cached;
    }
    events.push({ kind: 'suffix-miss', suffix });
    let right = collect(suffixCandidates(suffix), consumeContribution);
    if (right.length > suffixLimit) {
      // The native heap exposes the minimum among its suffixLimit active scores.
      const cutoff = right.map(({ score }) => score).sort((a, b) => b - a)[
        suffixLimit - 1
      ]!;
      right = replayMlAccumulator(right.filter(({ score }) => score > cutoff));
      events.push({
        kind: 'suffix-prune',
        suffix,
        cutoff,
        retained: right.map(({ text }) => text),
      });
    }
    suffixCache.set(suffix, right);
    return right;
  }

  function* expand(text: string, initial: boolean): Generator<Contribution> {
    if (initial) {
      yield* segment('PREFIX', text, true);
      yield* segment('SUFFIX', text, true);
    }
    let offset = 0;
    for (const character of text) {
      offset += character.length;
      if (offset === text.length) break;
      const leftSource = text.slice(0, offset);
      const rightSource = text.slice(offset);
      const left = collect(
        leftCandidates(leftSource, initial),
        consumeContribution
      );
      if (!left.length) continue;
      for (const rightRow of rightCandidates(rightSource)) {
        for (const leftRow of left) {
          const pair = {
            leftSource,
            rightSource,
            leftTarget: leftRow.text,
            rightTarget: rightRow.text,
          };
          const ordinary = leftRow.text + rightRow.text;
          const scoreProduct = leftRow.score * rightRow.score;
          events.push({ kind: 'ordinary-join', ...pair, text: ordinary });
          yield { text: ordinary, score: scoreProduct };
          if (vowelSuppressor && allowsVowelSuppressor?.(pair)) {
            const text = leftRow.text + vowelSuppressor + rightRow.text;
            events.push({ kind: 'vowel-suppressor-join', ...pair, text });
            yield { text, score: 1.5 * Math.fround(scoreProduct) };
          }
        }
      }
    }
  }

  return { rows: collect(expand(source, true), consumeContribution), events };
}
