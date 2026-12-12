import type { Candidate } from '@research/native/ranking-replay';
import {
  readUserDATrieEntries,
  type UserDATrieComponents,
} from '@research/native/user-datrie';

const alphabetOrdinalOffset = 0x114;
const encoder = new TextEncoder();

/** Replays forward literal, wildcard-exact and prefix ordering on validated stored rows. */
export function userDATrieHistoryCandidates(
  components: UserDATrieComponents,
  source: string
): { exactHistory: Candidate[]; prefixHistory: Candidate[] } {
  const header = components.trie.header;
  const wildcard = new DataView(
    header.buffer,
    header.byteOffset,
    header.byteLength
  ).getUint32(4, true);
  const ordinals = header.subarray(
    alphabetOrdinalOffset,
    alphabetOrdinalOffset + 256
  );
  const query = encoder.encode(source);
  if (
    !query.length ||
    query.some((byte) => !ordinals[byte] && byte !== wildcard)
  ) {
    return { exactHistory: [], prefixHistory: [] };
  }

  const rows = readUserDATrieEntries(components);
  function inAlphabetOrder(matches: typeof rows, tag: 4 | 5): Candidate[] {
    return matches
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
      .map(({ row }) => ({ text: row.target, score: 1, tag }));
  }

  if (query.some((byte) => !ordinals[byte])) {
    const matching = rows.filter((row) => {
      const key = encoder.encode(row.source);
      return (
        key.length === query.length &&
        query.every((byte, index) => byte === wildcard || byte === key[index])
      );
    });
    return { exactHistory: inAlphabetOrder(matching, 4), prefixHistory: [] };
  }

  return {
    exactHistory: rows
      .filter((row) => row.source === source)
      .map(({ target }) => ({ text: target, score: 1, tag: 4 })),
    prefixHistory: inAlphabetOrder(
      rows.filter((row) => row.source.startsWith(source)),
      5
    ),
  };
}
