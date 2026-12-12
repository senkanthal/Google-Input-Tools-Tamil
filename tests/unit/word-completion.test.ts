import { Buffer } from 'node:buffer';

import { rankShortWordCompletions } from '@research/native/word-completion';
import { expect, test } from 'bun:test';

const row = (encodedKey: string, text: string, weight: number) => ({
  encodedKey: Buffer.from(encodedKey),
  text,
  weight,
});

test('queries the first two non-custom seeds and suppresses all decoded copies of those seeds', () => {
  const queried: string[] = [];
  const ranked = rankShortWordCompletions(
    [
      { text: 'ignored custom token', tag: 2 },
      { text: 'a', tag: 4 },
      { text: 'ignored custom token', tag: 2 },
      { text: 'b', tag: 0 },
      { text: 'ignored third seed', tag: 0 },
    ],
    4,
    (seed) => {
      queried.push(seed);
      return seed === 'a'
        ? {
            encodedSeed: Buffer.from('x'),
            rows: [
              row('x', 'exact encoded key', 0x7fffffff),
              row('xa', 'b', 100),
              row('xb', 'word', 5),
              row('xc', 'max', 0x7fffffff),
              row('z', 'past prefix', 0x7fffffff),
            ],
          }
        : {
            encodedSeed: Buffer.from('y'),
            rows: [row('ya', 'a', 100), row('yb', 'word', 25)],
          };
    }
  );

  expect(queried).toEqual(['a', 'b']);
  expect(ranked).toEqual([
    { text: 'max', weight: 0x7ffffffe },
    { text: 'word', weight: 25 },
  ]);
});

test('uses encoded bytes for bounded retention and decoded UTF-8 bytes for short output ties', () => {
  const ranked = rankShortWordCompletions([{ text: 'a', tag: 0 }], 2, () => ({
    encodedSeed: Buffer.from('x'),
    rows: [
      row('xa', 'discarded despite sorting first as text', 7),
      row('xb', '\u{10000}', 7),
      row('xc', '\uE000', 7),
    ],
  }));

  expect(ranked).toEqual([
    { text: '\uE000', weight: 7 },
    { text: '\u{10000}', weight: 7 },
  ]);
});

test('applies the length penalty using the source byte length and caps across seeds', () => {
  const ranked = rankShortWordCompletions(
    [
      { text: 'அ', tag: 0 },
      { text: 'b', tag: 5 },
    ],
    1,
    (seed) =>
      seed === 'அ'
        ? {
            encodedSeed: Buffer.from('x'),
            rows: [row('xxxxxxxxx', 'penalized', 47)],
          }
        : {
            encodedSeed: Buffer.from('y'),
            rows: [row('yb', 'unpenalized', 10)],
          }
  );

  // Tamil UTF-8 uses three source bytes, so the first gap is 9 - (3 + 4) = 2.
  expect(ranked).toEqual([{ text: 'penalized', weight: 11 }]);
});

test('excludes the exact seed and visits the first 20,000 strict matches only', () => {
  function* rows() {
    yield row('x', 'exact encoded seed', 0x7fffffff);
    for (let i = 0; i <= 20_000; i++) {
      const key = Buffer.alloc(3, 0x78);
      key.writeUInt16BE(i, 1);
      yield { encodedKey: key, text: String(i), weight: i };
    }
  }
  expect(
    rankShortWordCompletions([{ text: 'seed', tag: 0 }], 1, () => ({
      encodedSeed: Buffer.from('x'),
      rows: rows(),
    }))
  ).toEqual([{ text: '19999', weight: 19_999 }]);
});
