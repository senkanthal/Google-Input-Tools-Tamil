import { Reader } from '@senkanthal/binary';
import { dictionaryIndex } from '@senkanthal/google-model';

export interface DictionaryEntry {
  readonly word: string;
  readonly value: number;
}

export interface DictionaryValidation {
  records: number;
  blocks: number;
  minKeyLength: number;
  maxKeyLength: number;
  maxPrefixLength: number;
  maxSuffixLength: number;
  minValue: number;
  maxValue: number;
  payloadLengths: Record<number, number>;
}

interface BlockRecord {
  key: number[];
  value: number;
  prefixLength: number;
  suffixLength: number;
  payloadLength: number;
  end: number;
}

function readUnsigned(reader: Reader, offset: number) {
  const { value, end } = reader.varint(offset);
  if (
    value > 0xffff_ffffn ||
    (end - offset > 1 && reader.bytes[end - 1] === 0)
  ) {
    throw new RangeError('Non-canonical or out-of-range dictionary integer');
  }
  return { value: Number(value), end };
}

function compareKeys(left: number[], right: number[]) {
  for (const [index, token] of left.entries()) {
    const other = right[index];
    if (other === undefined) return 1;
    if (token !== other) return token - other;
  }
  return left.length - right.length;
}

function requireNonnegativeInteger(value: number, label: string) {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(label + ' must be a nonnegative safe integer');
  }
}

export class IndexedDictionary {
  readonly alphabet: readonly string[];
  readonly size: number;
  readonly #tokenId = new Map<string, number>();
  readonly #reader: Reader;
  readonly #index: ReturnType<typeof dictionaryIndex>;
  readonly #stride: number;

  constructor(bytes: Uint8Array) {
    this.#reader = new Reader(bytes);
    this.#index = dictionaryIndex(bytes);
    const [, , stride, size] = this.#index.words;
    if (stride === undefined || size === undefined) {
      throw new RangeError('Missing dictionary record count or stride');
    }
    this.#stride = stride;
    this.size = size;
    this.alphabet = Object.freeze(this.#index.alphabet);
    this.alphabet.forEach((token, id) => {
      if (Array.from(token).length !== 1) {
        throw new RangeError(
          'Expected one Unicode code point per dictionary token'
        );
      }
      this.#tokenId.set(token, id);
    });
  }

  lookup(word: string): DictionaryEntry | null {
    const key = this.#encode(word);
    if (!key?.length) return null;

    for (const record of this.#readBlock(this.#findBlock(key))) {
      const order = compareKeys(record.key, key);
      if (order === 0) return { word, value: record.value };
      if (order > 0) break;
    }
    return null;
  }

  encodeKey(word: string): Uint8Array | null {
    const key = this.#encode(word);
    return key && Uint8Array.from(key);
  }

  prefix(prefix: string, limit: number): DictionaryEntry[] {
    requireNonnegativeInteger(limit, 'Limit');
    if (limit === 0) return [];
    if (prefix.length === 0) return this.entries(0, limit);
    const key = this.#encode(prefix);
    if (key === null) return [];

    const entries: DictionaryEntry[] = [];
    for (
      let block = this.#findBlock(key);
      block < this.#index.offsetCount;
      block++
    ) {
      for (const record of this.#readBlock(block)) {
        if (key.every((token, index) => record.key[index] === token)) {
          entries.push(this.#decode(record));
          if (entries.length === limit) return entries;
        } else if (compareKeys(record.key, key) > 0) {
          return entries;
        }
      }
    }
    return entries;
  }

  entries(start: number, limit: number): DictionaryEntry[] {
    requireNonnegativeInteger(start, 'Start');
    requireNonnegativeInteger(limit, 'Limit');
    if (start >= this.size || limit === 0) return [];

    const end = start + Math.min(limit, this.size - start);
    const entries: DictionaryEntry[] = [];
    for (
      let block = Math.floor(start / this.#stride);
      block * this.#stride < end;
      block++
    ) {
      const base = block * this.#stride;
      const records = this.#readBlock(block).slice(
        Math.max(start - base, 0),
        end - base
      );
      for (const record of records) {
        entries.push(this.#decode(record));
      }
    }
    return entries;
  }

  validate(): DictionaryValidation {
    const summary: DictionaryValidation = {
      records: 0,
      blocks: this.#index.offsetCount,
      minKeyLength: Infinity,
      maxKeyLength: 0,
      maxPrefixLength: 0,
      maxSuffixLength: 0,
      minValue: Infinity,
      maxValue: 0,
      payloadLengths: {},
    };

    let previous: number[] = [];
    for (let block = 0; block < this.#index.offsetCount; block++) {
      for (const [index, record] of this.#readBlock(block).entries()) {
        const { key, value, prefixLength, suffixLength, payloadLength } =
          record;
        if (index === 0 && compareKeys(previous, key) >= 0) {
          throw new RangeError(
            'Dictionary block keys are out of order at block ' + block
          );
        }
        previous = key;
        summary.records++;
        summary.minKeyLength = Math.min(summary.minKeyLength, key.length);
        summary.maxKeyLength = Math.max(summary.maxKeyLength, key.length);
        summary.maxPrefixLength = Math.max(
          summary.maxPrefixLength,
          prefixLength
        );
        summary.maxSuffixLength = Math.max(
          summary.maxSuffixLength,
          suffixLength
        );
        summary.minValue = Math.min(summary.minValue, value);
        summary.maxValue = Math.max(summary.maxValue, value);
        summary.payloadLengths[payloadLength] =
          (summary.payloadLengths[payloadLength] ?? 0) + 1;
      }
    }
    return summary;
  }

  #encode(word: string): number[] | null {
    const key: number[] = [];
    for (const token of word) {
      const id = this.#tokenId.get(token);
      if (id === undefined) return null;
      key.push(id);
    }
    return key;
  }

  #decode({ key, value }: BlockRecord): DictionaryEntry {
    return { word: key.map((token) => this.alphabet[token]).join(''), value };
  }

  #findBlock(key: number[]): number {
    let low = 0;
    let high = this.#index.offsetCount;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      const first = this.#readRecord(this.#blockReader(middle), 0, []);
      if (compareKeys(first.key, key) <= 0) low = middle + 1;
      else high = middle;
    }
    return Math.max(0, low - 1);
  }

  #blockReader(block: number): Reader {
    const { indexOffset, dataOffset, offsetCount } = this.#index;
    const index = indexOffset + block * 4;
    const start = dataOffset + this.#reader.view.getUint32(index, true);
    const end =
      block + 1 < offsetCount
        ? dataOffset + this.#reader.view.getUint32(index + 4, true)
        : this.#reader.bytes.length;
    return new Reader(this.#reader.slice(start, end - start));
  }

  #readBlock(block: number): BlockRecord[] {
    const reader = this.#blockReader(block);
    const count = Math.min(this.#stride, this.size - block * this.#stride);
    const records: BlockRecord[] = [];
    let cursor = 0;
    let previous: number[] = [];
    for (let index = 0; index < count; index++) {
      const record = this.#readRecord(reader, cursor, previous);
      cursor = record.end;
      previous = record.key;
      records.push(record);
    }
    if (cursor !== reader.bytes.length) {
      throw new RangeError(
        'Unexpected trailing bytes at dictionary block ' + block
      );
    }
    return records;
  }

  #readRecord(reader: Reader, offset: number, previous: number[]): BlockRecord {
    const prefix = readUnsigned(reader, offset);
    const suffix = readUnsigned(reader, prefix.end);
    if (prefix.value > previous.length) {
      throw new RangeError('Invalid dictionary key lengths');
    }

    const tokens = reader.slice(suffix.end, suffix.value);
    const firstToken = tokens[0];
    const nextPreviousToken = previous[prefix.value];
    if (firstToken === undefined) {
      throw new RangeError('Empty dictionary key suffix');
    }
    if (nextPreviousToken !== undefined && firstToken <= nextPreviousToken) {
      throw new RangeError(
        'Dictionary keys are out of order or the shared prefix is incomplete'
      );
    }

    const key = previous.slice(0, prefix.value);
    for (const token of tokens) {
      if (token >= this.alphabet.length) {
        throw new RangeError('Token lies outside the dictionary alphabet');
      }
      key.push(token);
    }
    const payload = readUnsigned(reader, suffix.end + suffix.value);
    if (
      payload.value < 1 ||
      payload.value > 5 ||
      payload.value > reader.bytes.length - payload.end
    ) {
      throw new RangeError('Invalid dictionary value length');
    }
    const value = readUnsigned(reader, payload.end);
    if (value.end - payload.end !== payload.value) {
      throw new RangeError('Invalid dictionary value length');
    }
    return {
      key,
      value: value.value,
      prefixLength: prefix.value,
      suffixLength: suffix.value,
      payloadLength: payload.value,
      end: value.end,
    };
  }
}
