import { assembleStatisticalBatches } from '@research/native/ranking-replay';
import { createSyntheticUserDATrie } from '@research/native/user-datrie';
import {
  decodeUserDATrieFile,
  encodeUserDATrieFile,
} from '@research/native/user-datrie-envelope';
import { userDATrieHistoryCandidates } from '@research/native/user-datrie-history';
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
  for (const prefix of ['', '*', 'ka*', 'kaz', 'ka\0']) {
    expect(userDATrieHistoryCandidates(fixture, prefix)).toEqual({
      exactHistory: [],
      prefixHistory: [],
    });
  }
});
