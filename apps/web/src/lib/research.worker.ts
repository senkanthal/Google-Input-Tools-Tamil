import { detectFormat, hex, wireTree } from '@senkanthal/binary';
import {
  decodeRecoveredModel,
  dictionaryIndex,
  lookupEntries,
  recoverDescriptors,
  segmentEntries,
} from '@senkanthal/google-model';
import { IndexedDictionary } from '@senkanthal/google-model/dictionary';

import type { ResearchRequest, ResearchResponse } from '@/lib/research-types';

let cache:
  | {
      version: number;
      bytes: Uint8Array<ArrayBuffer>;
      response: ResearchResponse;
    }
  | undefined;
let indexed:
  | {
      version: number;
      model: string;
      rows: (string | number)[][];
      columns: string[];
    }
  | undefined;
let schemas:
  | { version: number; values: ReturnType<typeof recoverDescriptors> }
  | undefined;
const unit = 64;
let dictionary:
  | {
      version: number;
      reader: IndexedDictionary;
      header: ReturnType<typeof dictionaryIndex>;
    }
  | undefined;

async function inspect(request: ResearchRequest): Promise<ResearchResponse> {
  const { file, page, mode, query, fileVersion, model, nativeImage, exact } =
    request;
  if (file.size > 32 * 1024 * 1024)
    throw new RangeError('Choose a file of 32 MiB or smaller');
  if (!cache || fileVersion !== cache.version) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    cache = {
      version: fileVersion,
      bytes,
      response: {
        bytes: bytes.length,
        sha256: hex(new Uint8Array(digest)).replaceAll(' ', ''),
      },
    };
  }
  const { bytes, response } = cache;
  if (mode === 'hex') {
    const offset = page * 16 * unit;
    const rows = [];
    for (
      let i = offset;
      i < Math.min(bytes.length, offset + 16 * unit);
      i += 16
    ) {
      const chunk = bytes.subarray(i, i + 16);
      rows.push([
        i.toString(16).padStart(8, '0'),
        hex(chunk),
        Array.from(chunk, (byte) =>
          byte >= 32 && byte < 127 ? String.fromCharCode(byte) : '.'
        ).join(''),
        new TextDecoder().decode(chunk),
      ]);
    }
    return {
      ...response,
      detail: detectFormat(bytes),
      records: Math.ceil(bytes.length / 16),
      columns: ['Offset', 'Hex', 'ASCII', 'UTF-8 preview'],
      rows,
    };
  }
  if (mode === 'wire') return { ...response, detail: wireTree(bytes) };
  if (mode === 'dictionary') {
    if (dictionary?.version !== fileVersion)
      dictionary = {
        version: fileVersion,
        reader: new IndexedDictionary(bytes),
        header: dictionaryIndex(bytes),
      };
    const { reader, header } = dictionary;
    const word = query.trim();
    const match = word && exact ? reader.lookup(word) : null;
    const entries = !word
      ? reader.entries(page * unit, unit)
      : exact
        ? match
          ? [match]
          : []
        : reader.prefix(word, unit);
    return {
      ...response,
      detail: header,
      columns: ['Tamil key', 'Raw stored value'],
      rows: entries.map(({ word, value }) => [word, value]),
      records: word ? entries.length : reader.size,
      prefixLimited: Boolean(word && !exact && entries.length === unit),
    };
  }
  if (mode === 'descriptors') {
    const sources = recoverDescriptors(bytes);
    return {
      ...response,
      detail: sources.map(({ offset, length, descriptor }) => ({
        offset,
        length,
        path: descriptor.name,
        package: descriptor.package,
        messages: descriptor.messageType.map(({ name }) => name),
      })),
      descriptors: sources.map(({ descriptor }) => descriptor),
    };
  }
  if (model !== 'lookups_dictionary' && model !== 'segment_mappings') {
    if (!nativeImage || nativeImage.file.size > 32 * 1024 * 1024)
      throw new Error('Choose a DLL of 32 MiB or smaller');
    if (schemas?.version !== nativeImage.version) {
      schemas = {
        version: nativeImage.version,
        values: recoverDescriptors(
          new Uint8Array(await nativeImage.file.arrayBuffer())
        ),
      };
    }
    return {
      ...response,
      detail: decodeRecoveredModel(
        model,
        bytes,
        schemas.values.map(({ descriptor }) => descriptor)
      ),
    };
  }
  if (!indexed || indexed.version !== fileVersion || indexed.model !== model) {
    const rows =
      model === 'segment_mappings'
        ? Array.from(
            segmentEntries(bytes),
            ({ offset, source, candidates, context, weight }) => [
              offset,
              source,
              context ?? '',
              weight ?? '',
              candidates
                .map(
                  ({ target, probability }) =>
                    target + ' (' + probability.toPrecision(4) + ')'
                )
                .join(' · '),
            ]
          )
        : Array.from(
            lookupEntries(bytes),
            ({ offset, source, target, weight }) => [
              offset,
              source,
              target,
              weight,
            ]
          );
    indexed = {
      version: fileVersion,
      model,
      rows,
      columns:
        model === 'segment_mappings'
          ? [
              'Offset',
              'Source',
              'Segment type',
              'Raw source value',
              'Targets (stored probability)',
            ]
          : ['Offset', 'Source', 'Target', 'Raw weight'],
    };
  }
  const filter = query.normalize('NFC').toLowerCase();
  const rows = filter
    ? indexed.rows.filter((row) =>
        row.slice(1).some((cell) => String(cell).toLowerCase().includes(filter))
      )
    : indexed.rows;
  return {
    ...response,
    columns: indexed.columns,
    records: rows.length,
    rows: rows.slice(page * unit, (page + 1) * unit),
  };
}

let queue = Promise.resolve();
self.addEventListener(
  'message',
  (event: MessageEvent<{ id: number; request: ResearchRequest }>) => {
    const { id, request } = event.data;
    queue = queue.then(async () => {
      try {
        self.postMessage({ id, result: await inspect(request) });
      } catch (error) {
        self.postMessage({
          id,
          result: {
            error: error instanceof Error ? error.message : String(error),
          },
        });
      }
    });
  }
);
