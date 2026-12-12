import { assembleStatisticalBatches } from '@research/native/ranking-replay';
import { createSyntheticUserDATrie } from '@research/native/user-datrie';
import {
  decodeUserDATrieFile,
  encodeUserDATrieFile,
} from '@research/native/user-datrie-envelope';
import {
  createUserDATrieWildcardCursor,
  userDATrieHistoryCandidates,
} from '@research/native/user-datrie-history';
import { expect, test } from 'bun:test';

const entry = (source: string, target: string, count: number) => ({
  source,
  target,
  count,
  isModified: true,
});

test('feeds saved exact and prefix rows into ranking in their distinct native orders', () => {
  const fixture = createSyntheticUserDATrie([
    entry('kan', 'கண்', 50),
    null,
    entry('ka', 'கா', 7),
    entry('ka', 'க', 3),
    entry('kai', 'கை', 1),
  ]);
  const { components } = decodeUserDATrieFile(
    encodeUserDATrieFile(100n, fixture)
  );
  const history = userDATrieHistoryCandidates(components, 'ka');
  expect(history.exactHistory.map(({ text }) => text)).toEqual(['கா', 'க']);
  expect(history.prefixHistory.map(({ text }) => text)).toEqual([
    'கா',
    'க',
    'கை',
    'கண்',
  ]);
  const merged = assembleStatisticalBatches({
    ...history,
    lookup: [{ text: 'க', score: 200, tag: 0 }],
    statistical: [{ text: 'கு', score: 5, tag: 0 }],
    limit: 5,
    completionCount: 2,
    historyEnabled: true,
  });
  expect(merged.map(({ text, tag }) => [text, tag])).toEqual([
    ['கா', 4],
    ['க', 4],
    ['கு', 0],
    ['கை', 5],
    ['கண்', 5],
  ]);
});

test('uses the serialized alphabet ordinal and handles invalid or empty literal prefixes', () => {
  const fixture = createSyntheticUserDATrie([
    entry('ka', 'க', 2),
    entry('kai', 'கை', 1),
    entry('kan', 'கண்', 3),
  ]);
  const header = fixture.trie.header;
  const i = 'i'.charCodeAt(0);
  const n = 'n'.charCodeAt(0);
  const iOrdinal = header[0x114 + i]!;
  const nOrdinal = header[0x114 + n]!;
  header[0x14 + iOrdinal] = n;
  header[0x14 + nOrdinal] = i;
  header[0x114 + i] = nOrdinal;
  header[0x114 + n] = iOrdinal;

  expect(
    userDATrieHistoryCandidates(fixture, 'ka').prefixHistory.map(
      ({ text }) => text
    )
  ).toEqual(['க', 'கண்', 'கை']);
  for (const prefix of ['', '*', 'kaz*', 'kaz', 'ka\0']) {
    expect(userDATrieHistoryCandidates(fixture, prefix)).toEqual({
      exactHistory: [],
      prefixHistory: [],
    });
  }
});

test('wildcard exact lookup uses the stored wildcard and alphabet order before slot order', () => {
  const fixture = createSyntheticUserDATrie([
    entry('cat', 'cat first slot', 1),
    entry('cat', 'cat second slot', 9),
    entry('car', 'car', 3),
    entry('can', 'can', 20),
    entry('ca', 'too short', 30),
    entry('cats', 'too long', 40),
  ]);
  const header = fixture.trie.header;
  new DataView(header.buffer).setUint32(4, '%'.charCodeAt(0), true);
  const n = 'n'.charCodeAt(0);
  const t = 't'.charCodeAt(0);
  const nOrdinal = header[0x114 + n]!;
  const tOrdinal = header[0x114 + t]!;
  header[0x14 + nOrdinal] = t;
  header[0x14 + tOrdinal] = n;
  header[0x114 + n] = tOrdinal;
  header[0x114 + t] = nOrdinal;
  const { components } = decodeUserDATrieFile(
    encodeUserDATrieFile(42n, fixture)
  );

  const expected = ['cat first slot', 'cat second slot', 'car', 'can'];
  const history = userDATrieHistoryCandidates(components, 'ca%');
  expect(history.exactHistory).toEqual(
    expected.map((text) => ({ text, score: 1, tag: 4 }))
  );
  expect(history.prefixHistory).toEqual([]);
  expect(userDATrieHistoryCandidates(components, 'ca*').exactHistory).toEqual(
    []
  );
  expect(
    assembleStatisticalBatches({
      ...history,
      lookup: [{ text: 'can', score: 100, tag: 0 }],
      limit: 5,
      completionCount: 2,
      historyEnabled: true,
    }).map(({ text, tag }) => [text, tag])
  ).toEqual(expected.map((text) => [text, 4]));
});

test('adjacent wildcards consume one UTF-8 byte each', () => {
  const fixture = createSyntheticUserDATrie([
    entry('a', 'one byte', 1),
    entry('ab', 'two bytes', 1),
    entry('abc', 'three ASCII bytes', 1),
    entry('அ', 'one Tamil scalar', 1),
    entry('அa', 'four bytes', 1),
  ]);
  const matches = (pattern: string) =>
    userDATrieHistoryCandidates(fixture, pattern).exactHistory.map(
      ({ text }) => text
    );
  expect(matches('*')).toEqual(['one byte']);
  expect(matches('**')).toEqual(['two bytes']);
  expect(matches('***')).toEqual(['three ASCII bytes', 'one Tamil scalar']);
  expect(matches('அ*')).toEqual(['four bytes']);
  expect(matches('*z')).toEqual([]);
  expect(matches('*\0')).toEqual([]);
});

test('wildcard result order crosses the initial buffer and both refill boundaries', () => {
  const ka = Array.from({ length: 23 }, (_, i) => entry('ka', `a${i}`, 23 - i));
  const kb = Array.from({ length: 12 }, (_, i) => entry('kb', `b${i}`, 12 - i));
  const fixture = createSyntheticUserDATrie([...kb, ...ka]);
  const { exactHistory } = userDATrieHistoryCandidates(fixture, 'k*');
  expect(exactHistory.map(({ text }) => text)).toEqual(
    [...ka, ...kb].map(({ target }) => target)
  );
});

test('seeks to the last wildcard result and walks backward across terminals and refills', () => {
  const ka = Array.from({ length: 23 }, (_, i) =>
    entry('kan', `a${i}`, 23 - i)
  );
  const kb = Array.from({ length: 12 }, (_, i) =>
    entry('kit', `b${i}`, 12 - i)
  );
  const fixture = createSyntheticUserDATrie([
    ...kb,
    ...ka,
    entry('ka', 'wrong length', 1),
  ]);
  const cursor = createUserDATrieWildcardCursor(fixture, 'k**');
  expect(cursor.current()?.text).toBe('a0');
  const backward: string[] = [];
  for (let row = cursor.last(); row; row = cursor.previous())
    backward.push(row.text);
  expect(backward).toEqual(
    [...kb.slice().reverse(), ...ka.slice().reverse()].map(
      ({ target }) => target
    )
  );
  expect(cursor.previous()).toBeUndefined();
  expect(cursor.next()?.text).toBe('a0');
  expect(cursor.first()?.text).toBe('a0');
  expect(cursor.last()?.text).toBe('b11');
  expect(cursor.next()).toBeUndefined();
  expect(cursor.previous()?.text).toBe('b11');
});

test('backtracks the rightmost wildcard first using stored ordinals', () => {
  const fixture = createSyntheticUserDATrie([
    entry('ka1', 'a1', 40),
    entry('kb1', 'b1', 30),
    entry('ka2', 'a2', 20),
    entry('kb2', 'b2', 10),
  ]);
  const header = fixture.trie.header;
  const one = '1'.charCodeAt(0);
  const two = '2'.charCodeAt(0);
  const oneOrdinal = header[0x114 + one]!;
  const twoOrdinal = header[0x114 + two]!;
  header[0x14 + oneOrdinal] = two;
  header[0x14 + twoOrdinal] = one;
  header[0x114 + one] = twoOrdinal;
  header[0x114 + two] = oneOrdinal;
  const cursor = createUserDATrieWildcardCursor(fixture, 'k**');
  expect([
    cursor.last()?.text,
    cursor.previous()?.text,
    cursor.previous()?.text,
    cursor.previous()?.text,
  ]).toEqual(['b1', 'b2', 'a1', 'a2']);
  expect(cursor.previous()).toBeUndefined();
  const empty = createUserDATrieWildcardCursor(fixture, 'k***');
  expect([
    empty.current(),
    empty.last(),
    empty.previous(),
    empty.next(),
  ]).toEqual([undefined, undefined, undefined, undefined]);
});
