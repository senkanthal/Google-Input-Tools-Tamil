import { type MlFeedRow, replayMlFeed } from '@research/native/ml-feed';
import { expect, test } from 'bun:test';

const target = (text: string, score = 1) => ({ text, score });
const row = (
  type: MlFeedRow['type'],
  source: string,
  targets: MlFeedRow['targets'],
  sourceScore = 1
): MlFeedRow => ({ type, source, sourceScore, targets });

const leftRows = [
  row('SIMPLE', 'a', [target('A')]),
  row('SIMPLE', 'b', [target('B')]),
  row('SIMPLE', 'ab', [target('X')]),
];

test('reuses a recursively computed suffix for a later top-level split', () => {
  const options = {
    rows: [...leftRows, row('SUFFIX', 'é', [target('R', 2)], 3)],
    suffixLimit: 10,
  };
  const { events, rows } = replayMlFeed('abé', options);
  expect(events.filter(({ kind }) => kind.startsWith('suffix-'))).toEqual([
    { kind: 'suffix-miss', suffix: 'bé' },
    { kind: 'suffix-miss', suffix: 'é' },
    { kind: 'suffix-hit', suffix: 'é' },
  ]);
  expect(
    events
      .filter((event) => event.kind === 'ordinary-join')
      .map(({ text }) => text)
  ).toEqual(['BR', 'ABR', 'XR']);
  // The cached suffix's stored weight uses the two UTF-8 bytes of é.
  expect(
    Object.fromEntries(rows.map(({ text, score }) => [text, score]))
  ).toEqual({
    ABR: 12,
    XR: 12,
  });
  expect(replayMlFeed('abé', options)).toEqual({ events, rows });
});

test('caches an empty suffix after all candidates tie at the cutoff', () => {
  const result = replayMlFeed('abc', {
    rows: [...leftRows, row('SUFFIX', 'c', [target('x', 3), target('y', 3)])],
    suffixLimit: 1,
  });
  expect(result.rows).toEqual([]);
  expect(result.events).toEqual([
    { kind: 'suffix-miss', suffix: 'bc' },
    { kind: 'suffix-miss', suffix: 'c' },
    { kind: 'suffix-prune', suffix: 'c', cutoff: 3, retained: [] },
    { kind: 'suffix-hit', suffix: 'c' },
  ]);
});

test('drops stored ties at the cutoff and rebuilds the surviving buckets', () => {
  const { events, rows } = replayMlFeed('ab', {
    rows: [
      row('SIMPLE', 'a', [target('L')]),
      row('SUFFIX', 'b', [
        target('z', 2),
        target('e', 7),
        target('k', 7 + 2 ** -24),
        target('é', 9),
        target('s', 12),
        target('c', 1),
        target('a', 6),
        target('b', 5),
        target('sm', 8),
      ]),
    ],
    suffixLimit: 5,
  });
  // Nine keys grow the old table, where survivors traverse s, é, sm.
  // The smaller rebuilt table groups these three in one sorted bucket.
  expect(events.find(({ kind }) => kind === 'suffix-prune')).toEqual({
    kind: 'suffix-prune',
    suffix: 'b',
    cutoff: 7,
    retained: ['s', 'sm', 'é'],
  });
  expect(
    events
      .filter((event) => event.kind === 'ordinary-join')
      .map(({ text }) => text)
  ).toEqual(['Ls', 'Lsm', 'Lé']);
  expect(
    Object.fromEntries(rows.map(({ text, score }) => [text, score]))
  ).toEqual({
    Ls: 12,
    Lsm: 12,
    Lé: 9,
  });
});

test('prunes the Kth-highest cutoff itself even when all scores differ', () => {
  const { events } = replayMlFeed('ab', {
    rows: [
      row('SIMPLE', 'a', [target('L')]),
      row('SUFFIX', 'b', [target('x', 9), target('p', 8), target('w', 2)]),
    ],
    suffixLimit: 2,
  });
  expect(events.find(({ kind }) => kind === 'suffix-prune')).toEqual({
    kind: 'suffix-prune',
    suffix: 'b',
    cutoff: 8,
    retained: ['x'],
  });
});

test('preserves a suffix at the limit even when all stored scores tie', () => {
  const { events, rows } = replayMlFeed('ab', {
    rows: [
      row('SIMPLE', 'a', [target('L')]),
      row('SUFFIX', 'b', [target('x', 2), target('y', 2), target('y', 0)]),
    ],
    suffixLimit: 2,
  });
  expect(events.map(({ kind }) => kind)).toEqual([
    'suffix-miss',
    'ordinary-join',
    'ordinary-join',
  ]);
  expect(
    Object.fromEntries(rows.map(({ text, score }) => [text, score]))
  ).toEqual({
    Lx: 2,
    Ly: 2,
  });
});

test('feeds the ordinary join before the optional variant for each right-major pair', () => {
  const { events, rows } = replayMlFeed('ab', {
    rows: [
      row('SIMPLE', 'a', [target('z', 2), target('b', 3)]),
      row('SUFFIX', 'b', [target('y', 5), target('x', 7)]),
    ],
    suffixLimit: 10,
    vowelSuppressor: '்',
    allowsVowelSuppressor: (pair) =>
      pair.leftSource === 'a' &&
      pair.rightSource === 'b' &&
      pair.leftTarget === 'b' &&
      pair.rightTarget === 'y',
  });
  // The left collision bucket traverses b before z despite the row order.
  expect(
    events
      .filter(
        (event) =>
          event.kind === 'ordinary-join' ||
          event.kind === 'vowel-suppressor-join'
      )
      .map(({ kind, text }) => [kind, text])
  ).toEqual([
    ['ordinary-join', 'by'],
    ['vowel-suppressor-join', 'b்y'],
    ['ordinary-join', 'zy'],
    ['ordinary-join', 'bx'],
    ['ordinary-join', 'zx'],
  ]);
  expect(
    Object.fromEntries(rows.map(({ text, score }) => [text, score]))
  ).toEqual({
    by: 15,
    b்y: 22.5,
    zy: 10,
    bx: 21,
    zx: 14,
  });
});
