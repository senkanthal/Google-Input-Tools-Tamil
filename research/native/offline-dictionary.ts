import {
  type Candidate,
  sumMlPrefixWeights,
} from '@research/native/ranking-replay';
import { rankWordCompletions } from '@research/native/word-completion';
import { IndexedDictionary } from '@senkanthal/google-model/dictionary';

const scanLimit = 20_000;

export class OfflineWordDictionary {
  readonly #dictionary: IndexedDictionary;

  constructor(
    bytes: Uint8Array,
    private readonly normalize = (text: string) => text
  ) {
    this.#dictionary = new IndexedDictionary(bytes);
  }

  validate() {
    return this.#dictionary.validate();
  }

  reweight(text: string): { text: string; weight: number } | undefined {
    text = this.normalize(text);
    if (!text) return undefined;
    const exact = this.#dictionary.lookup(text);
    if (exact) return { text, weight: exact.value | 0 };

    const prefix = this.#dictionary.prefix(text, scanLimit);
    if (!prefix.length) return undefined;
    const encodedLength = this.#dictionary.encodeKey(text)!.length;
    const weight = sumMlPrefixWeights(
      prefix.map(({ word, value }) => ({
        weight: value,
        encodedByteGap:
          this.#dictionary.encodeKey(word)!.length - encodedLength,
      }))
    );
    return { text, weight };
  }

  complete(
    candidates: readonly Pick<Candidate, 'text' | 'tag'>[],
    count: number,
    penalize = true
  ): Candidate[] {
    const dictionary = this.#dictionary;
    return rankWordCompletions(
      candidates,
      count,
      (seed) => {
        const encodedSeed = dictionary.encodeKey(seed);
        if (!encodedSeed?.length) return undefined;
        return {
          encodedSeed,
          rows: (function* () {
            for (const { word, value } of dictionary.prefix(
              seed,
              scanLimit + 1
            )) {
              yield {
                encodedKey: dictionary.encodeKey(word)!,
                text: word,
                weight: value,
              };
            }
          })(),
        };
      },
      penalize
    ).map(({ text, weight }) => ({ text, score: Math.fround(weight), tag: 1 }));
  }
}
