import type { Candidate } from '@research/native/ranking-replay';
import {
  readUserDATrieEntries,
  type UserDATrieComponents,
} from '@research/native/user-datrie';

const alphabetOrdinalOffset = 0x114;
const encoder = new TextEncoder();

/** Replays the literal exact and forward-prefix readers on decoded dictionaries. */
export function userDATrieHistoryCandidates(
  components: UserDATrieComponents,
  source: string
): { exactHistory: Candidate[]; prefixHistory: Candidate[] } {
  const ordinals = components.trie.header.subarray(
    alphabetOrdinalOffset,
    alphabetOrdinalOffset + 256
  );
  const query = encoder.encode(source);
  if (!query.length || query.some((byte) => !ordinals[byte])) {
    return { exactHistory: [], prefixHistory: [] };
  }

  const rows = readUserDATrieEntries(components);
  const exactHistory = rows
    .filter((row) => row.source === source)
    .map(({ target }) => ({ text: target, score: 1, tag: 4 }));
  const prefixHistory = rows
    .filter((row) => row.source.startsWith(source))
    .map((row) => ({
      row,
      ordinals: encoder.encode(row.source).map((byte) => ordinals[byte]!),
    }))
    .sort((left, right) => {
      const length = Math.min(left.ordinals.length, right.ordinals.length);
      for (let index = 0; index < length; index++) {
        const difference = left.ordinals[index]! - right.ordinals[index]!;
        if (difference) return difference;
      }
      return left.ordinals.length - right.ordinals.length;
    })
    .map(({ row }) => ({ text: row.target, score: 1, tag: 5 }));
  return { exactHistory, prefixHistory };
}
