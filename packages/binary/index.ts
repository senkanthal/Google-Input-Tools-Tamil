export class Reader {
  readonly view: DataView;

  constructor(readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  slice(offset: number, length: number): Uint8Array {
    if (
      !Number.isSafeInteger(offset) ||
      !Number.isSafeInteger(length) ||
      offset < 0 ||
      length < 0 ||
      length > this.bytes.length - offset
    ) {
      throw new RangeError('Read outside file at ' + offset);
    }
    return this.bytes.subarray(offset, offset + length);
  }

  varint(offset: number): { value: bigint; end: number } {
    let value = 0n;
    for (let index = 0; index < 10; index++) {
      const byte = this.view.getUint8(offset + index);
      if (index === 9 && byte > 1)
        throw new RangeError('Varint exceeds 64 bits at ' + offset);
      value |= BigInt(byte & 127) << BigInt(index * 7);
      if (byte < 128) return { value, end: offset + index + 1 };
    }
    throw new RangeError('Invalid varint at ' + offset);
  }
}

export type Field = {
  number: number;
  offset: number;
  end: number;
  raw: Uint8Array;
} & (
  | { wire: 0; value: bigint }
  | { wire: 1 | 5; value: bigint; float: number }
  | { wire: 2; value: Uint8Array; dataOffset: number }
);

export function* wireFields(
  bytes: Uint8Array,
  maxFields = 1_000_000
): Generator<Field> {
  const reader = new Reader(bytes);
  let cursor = 0;
  let count = 0;
  while (cursor < bytes.length) {
    if (++count > maxFields) throw new RangeError('Field budget exceeded');
    const offset = cursor;
    const key = reader.varint(cursor);
    const number = Number(key.value >> 3n);
    const wire = Number(key.value & 7n);
    if (number < 1 || number > 0x1fffffff)
      throw new RangeError('Invalid field number at ' + offset);
    cursor = key.end;
    if (wire === 0) {
      const { value, end } = reader.varint(cursor);
      cursor = end;
      yield {
        number,
        wire,
        value,
        offset,
        end,
        raw: bytes.subarray(offset, end),
      };
    } else if (wire === 2) {
      const length = reader.varint(cursor);
      if (length.value > BigInt(bytes.length - length.end))
        throw new RangeError('Truncated field at ' + offset);
      const dataOffset = length.end;
      const value = reader.slice(dataOffset, Number(length.value));
      cursor = dataOffset + value.length;
      yield {
        number,
        wire,
        value,
        dataOffset,
        offset,
        end: cursor,
        raw: bytes.subarray(offset, cursor),
      };
    } else if (wire === 1 || wire === 5) {
      const value =
        wire === 1
          ? reader.view.getBigUint64(cursor, true)
          : BigInt(reader.view.getUint32(cursor, true));
      const float =
        wire === 1
          ? reader.view.getFloat64(cursor, true)
          : reader.view.getFloat32(cursor, true);
      cursor += wire === 1 ? 8 : 4;
      yield {
        number,
        wire,
        value,
        float,
        offset,
        end: cursor,
        raw: bytes.subarray(offset, cursor),
      };
    } else {
      throw new RangeError('Unsupported wire type ' + wire + ' at ' + offset);
    }
  }
}

export function zigzag(value: bigint): bigint {
  return (value >> 1n) ^ -(value & 1n);
}

export function* packedVarints(bytes: Uint8Array): Generator<bigint> {
  const reader = new Reader(bytes);
  for (let cursor = 0; cursor < bytes.length;) {
    const item = reader.varint(cursor);
    yield item.value;
    cursor = item.end;
  }
}

const utf8 = new TextDecoder('utf-8', { fatal: true });

export function readUtf8(bytes: Uint8Array): string {
  return utf8.decode(bytes);
}

function attempt<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

export function wireTree(bytes: Uint8Array, depth = 1, base = 0): object[] {
  if (!Number.isInteger(depth) || depth < 0 || depth > 4)
    throw new RangeError('Depth must be 0–4');
  if (bytes.length > 262144)
    throw new RangeError('Tree preview accepts up to 256 KiB');
  return Array.from(wireFields(bytes, 8192), (field) => {
    const location = {
      number: field.number,
      wire: field.wire,
      offset: base + field.offset,
      end: base + field.end,
      hex: hex(field.raw.subarray(0, 64)),
    };
    if (field.wire !== 2)
      return {
        ...location,
        integer: String(field.value),
        ...(field.wire === 0
          ? { zigzag: String(zigzag(field.value)) }
          : { float: field.float }),
      };
    const preview = field.value.length <= 256;
    return {
      ...location,
      length: field.value.length,
      utf8: preview ? attempt(() => readUtf8(field.value)) : undefined,
      packedVarints: preview
        ? attempt(() => Array.from(packedVarints(field.value), String))
        : undefined,
      nested:
        depth > 0 && field.value.length > 0 && preview
          ? attempt(() =>
              wireTree(field.value, depth - 1, base + field.dataOffset)
            )
          : undefined,
    };
  });
}

export function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join(
    ' '
  );
}

export function entropy(bytes: Uint8Array): number {
  const counts = new Uint32Array(256);
  for (const byte of bytes) counts[byte] = (counts[byte] ?? 0) + 1;
  return counts.reduce((sum, count) => {
    const probability = count / bytes.length;
    return count ? sum - probability * Math.log2(probability) : sum;
  }, 0);
}

export function* asciiStrings(bytes: Uint8Array, minimum = 5) {
  const decoder = new TextDecoder('windows-1252');
  let start = 0;
  for (let i = 0; i <= bytes.length; i++) {
    const byte = bytes[i];
    if (byte !== undefined && byte >= 32 && byte <= 126) continue;
    if (i - start >= minimum)
      yield { offset: start, text: decoder.decode(bytes.subarray(start, i)) };
    start = i + 1;
  }
}

export function peMetadata(bytes: Uint8Array) {
  const reader = new Reader(bytes);
  const { view } = reader;
  if (view.getUint16(0) !== 0x4d5a)
    throw new RangeError('Missing MZ signature');
  const offset = view.getUint32(60, true);
  if (view.getUint32(offset, true) !== 0x4550)
    throw new RangeError('Missing PE signature');
  const machine = view.getUint16(offset + 4, true);
  const sectionCount = view.getUint16(offset + 6, true);
  const size = view.getUint16(offset + 20, true);
  const optional = offset + 24;
  const magic = view.getUint16(optional, true);
  if (
    (magic !== 0x10b && magic !== 0x20b) ||
    sectionCount > 96 ||
    size < (magic === 0x10b ? 96 : 112)
  )
    throw new RangeError('Invalid PE layout');
  const imageBase =
    magic === 0x10b
      ? BigInt(view.getUint32(optional + 28, true))
      : view.getBigUint64(optional + 24, true);
  const directories = optional + (magic === 0x10b ? 96 : 112);
  const certificate =
    view.getUint32(directories - 4, true) > 4 &&
    directories + 40 <= optional + size
      ? {
          offset: view.getUint32(directories + 32, true),
          length: view.getUint32(directories + 36, true),
        }
      : undefined;
  if (certificate?.length) reader.slice(certificate.offset, certificate.length);
  const sections = Array.from({ length: sectionCount }, (_, index) => {
    const section = optional + size + index * 40;
    const rawOffset = view.getUint32(section + 20, true);
    const rawSize = view.getUint32(section + 16, true);
    if (rawSize) reader.slice(rawOffset, rawSize);
    reader.slice(section, 40);
    return {
      name: readUtf8(reader.slice(section, 8)).split('\0')[0],
      rva: view.getUint32(section + 12, true),
      rawSize,
      rawOffset,
    };
  });
  return {
    architecture:
      { 332: 'x86', 34404: 'x86-64', 43620: 'ARM64' }[machine] ?? 'unknown',
    machine,
    bits: magic === 0x10b ? 32 : 64,
    timestamp: view.getUint32(offset + 8, true),
    imageBase: '0x' + imageBase.toString(16),
    certificate: certificate?.length ? certificate : undefined,
    sections,
  };
}

function dataPack(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false;
  const { view } = new Reader(bytes);
  const version = view.getUint32(0, true);
  if (version !== 4 && version !== 5) return false;
  const start = version === 4 ? 9 : 12;
  const count =
    version === 4 ? view.getUint32(4, true) : view.getUint16(8, true);
  const aliases = version === 5 ? view.getUint16(10, true) : 0;
  let previous = start + (count + 1) * 6 + aliases * 4;
  if (
    previous > bytes.length ||
    bytes[version === 4 ? 8 : 4] === undefined ||
    view.getUint8(version === 4 ? 8 : 4) > 2
  )
    return false;
  let lastId = -1;
  for (let index = 0; index <= count; index++) {
    const entry = start + index * 6;
    const id = view.getUint16(entry, true);
    const offset = view.getUint32(entry + 2, true);
    if (
      offset < previous ||
      offset > bytes.length ||
      (index < count && id <= lastId)
    )
      return false;
    previous = offset;
    lastId = id;
  }
  return previous === bytes.length;
}

export function detectFormat(bytes: Uint8Array): {
  format: string;
  encoding?: string;
  pe?: ReturnType<typeof peMetadata>;
  compression?: string;
} {
  const signature = hex(bytes.subarray(0, 8));
  if (signature.startsWith('4d 5a')) {
    const pe = attempt(() => peMetadata(bytes));
    return pe ? { format: 'PE', pe } : { format: 'Invalid PE' };
  }
  if (signature === '89 50 4e 47 0d 0a 1a 0a')
    return { format: 'PNG', compression: 'DEFLATE' };
  if (/^50 4b (03 04|05 06|07 08)/.test(signature))
    return { format: 'ZIP signature', compression: 'Entry-dependent' };
  if (signature.startsWith('1f 8b 08'))
    return { format: 'gzip signature', compression: 'DEFLATE' };
  if (dataPack(bytes)) return { format: 'Chromium DataPack' };
  if (bytes.length % 2 === 0 && /^(ff fe|fe ff)/.test(signature)) {
    const encoding = signature.startsWith('ff fe') ? 'utf-16le' : 'utf-16be';
    if (
      attempt(() =>
        new TextDecoder(encoding, { fatal: true }).decode(bytes)
      ) !== undefined
    )
      return { format: 'Text', encoding };
  }
  if (bytes.length <= 4 * 1024 * 1024) {
    const decoded = attempt(() => readUtf8(bytes));
    if (decoded && !/[\x00-\x08\x0b\x0e-\x1f\x7f]/.test(decoded)) {
      return {
        format:
          attempt(() => JSON.parse(decoded)) === undefined ? 'Text' : 'JSON',
        encoding: 'utf-8',
      };
    }
    if (
      bytes.length &&
      attempt(() => {
        for (const field of wireFields(bytes)) {
          void field;
        }
        return true;
      })
    ) {
      return { format: 'Protobuf-compatible wire stream' };
    }
  }
  return { format: 'Unidentified binary' };
}
