import { createFileRegistry, fromBinary } from '@bufbuild/protobuf';
import {
  isReflectMessage,
  reflect,
  type ReflectMessage,
} from '@bufbuild/protobuf/reflect';
import {
  FeatureSet_FieldPresence,
  type FileDescriptorProto,
  FileDescriptorProtoSchema,
} from '@bufbuild/protobuf/wkt';
import { peMetadata, Reader, readUtf8, wireFields } from '@senkanthal/binary';

export const descriptorNames = [
  'i18n/input/engine/t13n/proto/alphabet.proto',
  'i18n/input/engine/t13n/proto/segment_mappings.proto',
  'i18n/input/engine/t13n/proto/soundex_rule.proto',
  'i18n/input/engine/t13n/proto/block_rule.proto',
  'i18n/input/engine/t13n/proto/ruleset.proto',
  'i18n/input/engine/lib/proto/user_dictionary_entry.proto',
  'ime/goopy/components/t13n_ime/proto/language_pack.proto',
];

export function recoverDescriptors(bytes: Uint8Array, names = descriptorNames) {
  if (bytes.length > 64 * 1024 * 1024)
    throw new RangeError('Descriptor scan exceeds 64 MiB');
  return names.flatMap((name) => {
    const key = new TextEncoder().encode(name);
    if (key.length < 1 || key.length > 127)
      throw new RangeError('Expected a short descriptor path');
    const results: {
      offset: number;
      length: number;
      descriptor: FileDescriptorProto;
    }[] = [];
    for (
      let offset = bytes.indexOf(10);
      offset !== -1;
      offset = bytes.indexOf(10, offset + 1)
    ) {
      if (
        bytes[offset + 1] !== key.length ||
        !key.every((byte, index) => bytes[offset + 2 + index] === byte)
      )
        continue;
      const tail = bytes.subarray(offset, offset + 32_768);
      let end = 0;
      try {
        for (const field of wireFields(tail, 512)) {
          if (
            field.wire !== 2 ||
            ![1, 2, 3, 4, 5, 6, 7, 8, 9, 12].includes(field.number) ||
            (field.number === 1 && end > 0)
          )
            break;
          end = field.end;
        }
      } catch {
        // Linker padding and unrelated adjacent data terminate the candidate.
      }
      try {
        const descriptor = fromBinary(
          FileDescriptorProtoSchema,
          tail.subarray(0, end),
          { recursionLimit: 32 }
        );
        if (
          descriptor.name !== name ||
          !descriptor.package ||
          (!descriptor.messageType.length && !descriptor.enumType.length)
        )
          continue;
        results.push({ offset, length: end, descriptor });
      } catch {
        // A tagged path in the image does not by itself identify a descriptor.
      }
    }
    return results;
  });
}

export function descriptorReferences(bytes: Uint8Array) {
  const pe = peMetadata(bytes);
  if (pe.architecture !== 'x86')
    throw new Error('This reference scan expects an x86 image');
  const text = pe.sections.find(({ name }) => name === '.text');
  if (!text) throw new Error('Image has no .text section');
  const addresses = new Map(
    recoverDescriptors(bytes).flatMap((item) => {
      const section = pe.sections.find(
        ({ rawOffset, rawSize }) =>
          item.offset >= rawOffset && item.offset < rawOffset + rawSize
      );
      if (!section) return [];
      const rva = section.rva + item.offset - section.rawOffset;
      return [
        [
          Number(pe.imageBase) + rva,
          {
            name: item.descriptor.name,
            offset: item.offset,
            length: item.length,
            rva,
          },
        ],
      ];
    })
  );
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const results = [];
  for (
    let offset = text.rawOffset;
    offset + 10 <= text.rawOffset + text.rawSize;
    offset++
  ) {
    if (bytes[offset] !== 0x68 || bytes[offset + 5] !== 0x68) continue;
    const size = view.getUint32(offset + 1, true);
    const address = view.getUint32(offset + 6, true);
    const descriptor = addresses.get(address);
    if (descriptor && descriptor.length === size) {
      results.push({
        ...descriptor,
        instructionOffset: offset,
        instructionRva: text.rva + offset - text.rawOffset,
        size,
        address,
      });
    }
  }
  return results;
}

const maxModelBytes = 16 * 1024 * 1024;

export const modelNames = [
  'configure',
  'lookups_dictionary',
  'segment_mappings',
  'soundex_rules',
  'source_alphabet',
  'target_alphabet',
] as const;
export type ModelName = (typeof modelNames)[number];
export function isModelName(value: string): value is ModelName {
  return modelNames.some((name) => name === value);
}

export const messageNames: Partial<Record<ModelName, string>> = {
  configure: 'ime_goopy.components.proto.LanguagePackDescription',
  lookups_dictionary: 'i18n_input.engine.t13n.T13NRuleSetProto',
  segment_mappings: 'i18n_input.engine.t13n.SegmentMappingsTableProto',
  soundex_rules: 'i18n_input.engine.t13n.SoundexRuleProto',
  source_alphabet: 'i18n_input.engine.t13n.Alphabet',
  target_alphabet: 'i18n_input.engine.t13n.Alphabet',
};

export function decodeRecoveredModel(
  name: ModelName,
  bytes: Uint8Array,
  descriptors: readonly FileDescriptorProto[]
) {
  if (bytes.length > maxModelBytes)
    throw new RangeError('Model exceeds 16 MiB');
  const typeName = messageNames[name];
  const file = descriptors.find((item) =>
    item.messageType.some(
      (message) => item.package + '.' + message.name === typeName
    )
  );
  if (!file || !typeName) throw new Error('No original descriptor for ' + name);
  const registry = createFileRegistry(file, (dependency) =>
    descriptors.find((item) => item.name === dependency)
  );
  const schema = registry.getMessage(typeName);
  if (!schema) throw new Error('Message missing from descriptor registry');
  const message = fromBinary(schema, bytes, { recursionLimit: 32 });
  validateFields(reflect(schema, message));
  return message;
}

function validateFields(message: ReflectMessage): void {
  for (const field of message.fields) {
    if (!message.isSet(field)) {
      if (field.presence === FeatureSet_FieldPresence.LEGACY_REQUIRED)
        throw new Error(
          'Missing required field ' + field.parent.typeName + '.' + field.name
        );
      continue;
    }
    if (field.fieldKind === 'message') validateFields(message.get(field));
    if (field.fieldKind === 'list') {
      for (const item of message.get(field)) {
        if (isReflectMessage(item)) validateFields(item);
        else if (typeof item === 'number' && !Number.isFinite(item))
          throw new Error('Non-finite value in ' + field.name);
      }
    }
    if (field.fieldKind === 'scalar') {
      const value = message.get(field);
      if (typeof value === 'number' && !Number.isFinite(value))
        throw new Error('Non-finite ' + field.name);
    }
  }
}

export interface LookupEntry {
  offset: number;
  source: string;
  target: string;
  weight: number;
}

export interface SegmentEntry {
  offset: number;
  source: string;
  candidates: readonly { target: string; probability: number }[];
  context: number | undefined;
  weight: number | undefined;
}

function* records(bytes: Uint8Array) {
  if (bytes.length > maxModelBytes)
    throw new RangeError('Model exceeds 16 MiB');
  for (const field of wireFields(bytes, 100_000)) {
    if (field.number !== 1 || field.wire !== 2)
      throw new Error('Unexpected record at ' + field.offset);
    yield field;
  }
}

function* singularFields(bytes: Uint8Array) {
  const seen = new Set<number>();
  for (const field of wireFields(bytes, 16)) {
    if (seen.has(field.number)) throw new Error('Duplicate singular field');
    seen.add(field.number);
    yield field;
  }
}

export function* lookupEntries(bytes: Uint8Array): Generator<LookupEntry> {
  for (const record of records(bytes)) {
    let source: string | undefined;
    let target: string | undefined;
    let weight: number | undefined;
    for (const field of singularFields(record.value)) {
      if (field.number === 1 && field.wire === 2)
        source = readUtf8(field.value);
      else if (field.number === 2 && field.wire === 2)
        target = readUtf8(field.value);
      else if (
        field.number === 3 &&
        field.wire === 5 &&
        Number.isFinite(field.float)
      )
        weight = field.float;
      else
        throw new Error(
          'Unexpected lookup field at ' + (record.dataOffset + field.offset)
        );
    }
    if (source === undefined || target === undefined || weight === undefined)
      throw new Error('Incomplete lookup at ' + record.offset);
    yield { offset: record.offset, source, target, weight };
  }
}

export function* segmentEntries(bytes: Uint8Array): Generator<SegmentEntry> {
  for (const record of records(bytes)) {
    let source: string | undefined;
    let context: number | undefined;
    let weight: number | undefined;
    const candidates: { target: string; probability: number }[] = [];
    for (const field of wireFields(record.value, 1024)) {
      if (field.number === 1 && field.wire === 2 && source === undefined)
        source = readUtf8(field.value);
      else if (
        field.number === 3 &&
        field.wire === 0 &&
        field.value <= 0xffffffffn &&
        context === undefined
      )
        context = Number(field.value);
      else if (
        field.number === 4 &&
        field.wire === 5 &&
        Number.isFinite(field.float) &&
        weight === undefined
      )
        weight = field.float;
      else if (field.number === 2 && field.wire === 2) {
        let target: string | undefined;
        let probability: number | undefined;
        for (const child of singularFields(field.value)) {
          if (child.number === 1 && child.wire === 2)
            target = readUtf8(child.value);
          else if (
            child.number === 2 &&
            child.wire === 5 &&
            Number.isFinite(child.float)
          )
            probability = child.float;
          else
            throw new Error(
              'Unexpected candidate field at ' +
                (record.dataOffset + field.dataOffset + child.offset)
            );
        }
        if (target === undefined || probability === undefined)
          throw new Error('Incomplete segment candidate at ' + record.offset);
        candidates.push({ target, probability });
      } else
        throw new Error(
          'Unexpected segment field at ' + (record.dataOffset + field.offset)
        );
    }
    if (source === undefined)
      throw new Error('Missing segment source at ' + record.offset);
    yield { offset: record.offset, source, candidates, context, weight };
  }
}

export function dictionaryHeader(bytes: Uint8Array) {
  const reader = new Reader(bytes);
  const count = reader.varint(0);
  if (count.value < 1n || count.value > 256n)
    throw new RangeError('Invalid number of dictionary tokens');
  let cursor = count.end;
  const alphabet = Array.from({ length: Number(count.value) }, () => {
    const length = reader.varint(cursor);
    if (length.value < 1n || length.value > BigInt(bytes.length - length.end))
      throw new RangeError('Invalid dictionary token length');
    const token = readUtf8(reader.slice(length.end, Number(length.value)));
    cursor = length.end + Number(length.value);
    return token;
  });
  if (new Set(alphabet).size !== alphabet.length)
    throw new RangeError('Duplicate dictionary token');
  const words = Array.from({ length: 4 }, (_, index) =>
    reader.view.getUint32(cursor + index * 4, true)
  );
  return {
    alphabet,
    offset: cursor,
    words,
    byteLengthMatchesRemainder: words[0] === bytes.length - cursor,
  };
}

export function dictionaryIndex(bytes: Uint8Array) {
  const header = dictionaryHeader(bytes);
  const { view } = new Reader(bytes);
  const [, count, stride, countValue] = header.words;
  if (
    !header.byteLengthMatchesRemainder ||
    !count ||
    !stride ||
    !countValue ||
    count !== Math.ceil(countValue / stride) ||
    view.getInt32(header.offset + 16, true) !== -1
  ) {
    throw new RangeError(
      'Dictionary header does not match the observed indexed variant'
    );
  }
  const indexOffset = header.offset + 20;
  const dataOffset = indexOffset + count * 4;
  if (dataOffset >= bytes.length || view.getUint32(indexOffset, true) !== 0)
    throw new RangeError('Invalid dictionary index');
  let previous = -1;
  let minGap = Infinity;
  let maxGap = 0;
  for (let index = 0; index < count; index++) {
    const current = view.getUint32(indexOffset + index * 4, true);
    if (
      current <= previous ||
      current >= bytes.length - dataOffset ||
      bytes[dataOffset + current] !== 0
    )
      throw new RangeError('Invalid block offset at index ' + index);
    if (previous >= 0) {
      minGap = Math.min(minGap, current - previous);
      maxGap = Math.max(maxGap, current - previous);
    }
    previous = current;
  }
  return {
    ...header,
    indexOffset,
    dataOffset,
    offsetCount: count,
    firstBlockOffset: dataOffset,
    lastBlockOffset: dataOffset + previous,
    gapBytes: count > 1 ? [minGap, maxGap] : null,
    lastBlockBytes: bytes.length - dataOffset - previous,
  };
}
