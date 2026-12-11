import { Assets, engineDll, sha256 } from '@scripts/assets';
import { asciiStrings, peMetadata } from '@senkanthal/binary';
import {
  descriptorReferences,
  recoverDescriptors,
} from '@senkanthal/google-model';

type Decoded = {
  readonly ip: bigint;
  readonly length: number;
  readonly isCallNear: boolean;
  readonly isJmpShortOrNear: boolean;
  readonly nearBranchTarget: bigint;
  free(): void;
};

type Iced = {
  Decoder: new (
    bitness: number,
    bytes: Uint8Array,
    options: number
  ) => {
    ip: bigint;
    readonly canDecode: boolean;
    decode(): Decoded;
    free(): void;
  };
  Formatter: new (syntax: number) => {
    format(instruction: Decoded): string;
    free(): void;
  };
  DecoderOptions: { None: number };
  FormatterSyntax: { Nasm: number };
};

function isIced(value: unknown): value is Iced {
  return (
    typeof value === 'object' &&
    value !== null &&
    'Decoder' in value &&
    typeof value.Decoder === 'function' &&
    'Formatter' in value &&
    typeof value.Formatter === 'function' &&
    'DecoderOptions' in value &&
    typeof value.DecoderOptions === 'object' &&
    value.DecoderOptions !== null &&
    'None' in value.DecoderOptions &&
    typeof value.DecoderOptions.None === 'number' &&
    'FormatterSyntax' in value &&
    typeof value.FormatterSyntax === 'object' &&
    value.FormatterSyntax !== null &&
    'Nasm' in value.FormatterSyntax &&
    typeof value.FormatterSyntax.Nasm === 'number'
  );
}

const image = process.env.TAMIL_NATIVE_IMAGE ?? engineDll;
const bytes = await new Assets().read(image);
const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const pe = peMetadata(bytes);
if (pe.architecture !== 'x86' || pe.bits !== 32) {
  throw new Error('Expected an x86 PE32 image');
}
const imageBase = Number(pe.imageBase);
const text =
  pe.sections.find((section) => section.name === '.text') ?? missingText();
const codeStart = imageBase + text.rva;
const codeEnd = codeStart + text.rawSize;

function missingText(): never {
  throw new Error('Missing .text section');
}

function addressToOffset(address: number) {
  const rva = address - imageBase;
  const section = pe.sections.find(
    ({ rva: start, rawSize }) => rva >= start && rva < start + rawSize
  );
  return section ? section.rawOffset + rva - section.rva : undefined;
}

function offsetToAddress(offset: number) {
  const section = pe.sections.find(
    ({ rawOffset, rawSize }) =>
      offset >= rawOffset && offset < rawOffset + rawSize
  );
  return section
    ? imageBase + section.rva + offset - section.rawOffset
    : undefined;
}

function relocations() {
  const header = view.getUint32(60, true);
  const optionalHeader = header + 24;
  const directory = optionalHeader + 96 + 5 * 8;
  const directoryCount = view.getUint32(optionalHeader + 92, true);
  const optionalSize = view.getUint16(header + 20, true);
  if (directoryCount <= 5 || directory + 8 > optionalHeader + optionalSize) {
    throw new Error('Missing base relocation directory');
  }
  const size = view.getUint32(directory + 4, true);
  const address = imageBase + view.getUint32(directory, true);
  const start = addressToOffset(address);
  const last = addressToOffset(address + size - 1);
  if (start === undefined || !size || last !== start + size - 1) {
    throw new Error('Base relocation directory is not backed by file bytes');
  }

  const refs = new Map<number, number[]>();
  for (let offset = start; offset <= last;) {
    if (offset + 7 > last) throw new Error('Truncated relocation block');
    const page = view.getUint32(offset, true);
    const size = view.getUint32(offset + 4, true);
    if (size < 8 || size % 2 || offset + size - 1 > last) {
      throw new Error('Invalid relocation block size');
    }
    for (let entry = offset + 8; entry < offset + size; entry += 2) {
      const word = view.getUint16(entry, true);
      if (word >>> 12 !== 3) continue; // IMAGE_REL_BASED_HIGHLOW
      const location = imageBase + page + (word & 0xfff);
      const source = addressToOffset(location);
      if (
        source === undefined ||
        addressToOffset(location + 3) !== source + 3
      ) {
        throw new Error(
          'Relocation is not backed by four contiguous file bytes'
        );
      }
      const target = view.getUint32(source, true);
      const existing = refs.get(target);
      if (existing) existing.push(location);
      else refs.set(target, [location]);
    }
    offset += size;
  }
  return refs;
}

function hex(address: number) {
  return '0x' + address.toString(16);
}

function readAsciiZ(address: number) {
  const offset = addressToOffset(address);
  if (offset === undefined) throw new Error('Invalid import string address');
  const length = bytes.subarray(offset, offset + 513).indexOf(0);
  if (length === -1 || addressToOffset(address + length) !== offset + length) {
    throw new Error('Invalid import string');
  }
  return new TextDecoder().decode(bytes.subarray(offset, offset + length));
}

function readWordAt(address: number) {
  const offset = addressToOffset(address);
  if (offset === undefined || addressToOffset(address + 3) !== offset + 3) {
    throw new Error(
      'Word is outside file-backed section data at ' + hex(address)
    );
  }
  return { offset, value: view.getUint32(offset, true) };
}

function* importedFunctions() {
  const peHeader = view.getUint32(0x3c, true);
  const optionalHeader = peHeader + 24;
  const optionalSize = view.getUint16(peHeader + 20, true);
  if (optionalSize < 112 || view.getUint32(optionalHeader + 92, true) < 2)
    return;
  const directory = view.getUint32(optionalHeader + 104, true);
  const size = view.getUint32(optionalHeader + 108, true);
  if (!directory || !size) return;
  if (size > 65536)
    throw new Error('Import directory exceeds inspection limit');
  for (let delta = 0; delta + 20 <= size; delta += 20) {
    const descriptor = imageBase + directory + delta;
    const lookup = readWordAt(descriptor).value;
    const dllName = readWordAt(descriptor + 12).value;
    const addressTable = readWordAt(descriptor + 16).value;
    if (!lookup && !dllName && !addressTable) return;
    if (!dllName || !addressTable) throw new Error('Invalid import descriptor');
    const dll = readAsciiZ(imageBase + dllName);
    const lookupTable = imageBase + (lookup || addressTable);
    for (let index = 0; index <= 16384; index++) {
      if (index === 16384)
        throw new Error('Import table exceeds inspection limit');
      const entry = readWordAt(lookupTable + index * 4).value;
      if (entry === 0) break;
      const name =
        entry & 0x80000000
          ? '#' + (entry & 0xffff)
          : readAsciiZ(imageBase + entry + 2);
      yield { dll, name, slot: hex(imageBase + addressTable + index * 4) };
    }
  }
  throw new Error('Missing import directory terminator');
}

const [, , mode, argument, length, pattern] = process.argv;

if (mode === 'xref') {
  if (!argument) throw new Error('Provide a literal ASCII substring');
  const refs = relocations();
  for (const match of asciiStrings(bytes, Math.min(5, argument.length))) {
    if (!match.text.toLowerCase().includes(argument.toLowerCase())) continue;
    const address = offsetToAddress(match.offset);
    if (address === undefined) continue;
    const interiorReferences = [];
    for (let delta = 1; delta < match.text.length; delta++) {
      const target = offsetToAddress(match.offset + delta);
      if (target === undefined) continue;
      const operands = refs.get(target);
      if (operands?.length) {
        interiorReferences.push({
          byteIndex: delta,
          address: hex(target),
          operandAddresses: operands.map(hex),
        });
      }
    }
    console.log(
      JSON.stringify({
        ...match,
        address: hex(address),
        operandAddresses: (refs.get(address) ?? []).map(hex),
        ...(interiorReferences.length ? { interiorReferences } : {}),
      })
    );
  }
} else if (mode === 'xref-utf16') {
  if (!argument || argument.length > 256) {
    throw new Error('Provide a UTF-16LE substring of 1–256 code units');
  }
  const needle = Buffer.from(argument, 'utf16le');
  const image = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const refs = relocations();
  for (
    let offset = image.indexOf(needle);
    offset !== -1;
    offset = image.indexOf(needle, offset + 1)
  ) {
    const address = offsetToAddress(offset);
    if (
      address === undefined ||
      offsetToAddress(offset + needle.length - 1) !==
        address + needle.length - 1
    )
      continue;
    console.log(
      JSON.stringify({
        offset,
        text: argument,
        address: hex(address),
        operandAddresses: (refs.get(address) ?? []).map(hex),
      })
    );
  }
} else if (mode === 'imports') {
  const query = (argument ?? '').toLowerCase();
  for (const entry of importedFunctions()) {
    if (
      [entry.dll, entry.name, entry.slot].some((value) =>
        value.toLowerCase().includes(query)
      )
    ) {
      console.log(JSON.stringify(entry));
    }
  }
} else if (mode === 'relocs') {
  const target = Number(argument);
  if (!Number.isInteger(target)) throw new Error('Provide a virtual address');
  console.log(
    JSON.stringify({
      target: hex(target),
      operandAddresses: (relocations().get(target) ?? []).map(hex),
    })
  );
} else if (mode === 'schema') {
  if (!argument) throw new Error('Provide the original descriptor path');
  const recovered = recoverDescriptors(bytes, [argument]);
  if (!recovered.length) throw new Error('No matching embedded descriptor');
  for (const { offset, length: size, descriptor } of recovered) {
    console.log(
      JSON.stringify({
        offset,
        size,
        name: descriptor.name,
        package: descriptor.package,
        messages: descriptor.messageType
          .filter(({ name }) => !length || name === length)
          .map(({ name, field }) => ({
            name,
            fields: field.map(({ name, number, type, label }) => ({
              name,
              number,
              type,
              label,
            })),
          })),
      })
    );
  }
} else if (mode === 'words') {
  const address = Number(argument);
  const count = length === undefined ? 8 : Number(length);
  if (
    !Number.isSafeInteger(address) ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > 256
  ) {
    throw new Error('Expected a virtual address and a count between 1 and 256');
  }
  const refs = relocations();
  const relocated = new Set(Array.from(refs.values()).flat());
  for (let index = 0; index < count; index++) {
    const location = address + 4 * index;
    const { offset, value } = readWordAt(location);
    console.log(
      JSON.stringify({
        address: hex(location),
        offset,
        value,
        hexValue: hex(value),
        relocated: relocated.has(location),
        pointsIntoCode: value >= codeStart && value < codeEnd,
      })
    );
  }
} else if (mode === 'rtti') {
  if (!argument) throw new Error('Provide a decorated type name substring');
  const refs = relocations();
  const locations = new Set(Array.from(refs.values()).flat());
  for (const match of asciiStrings(bytes)) {
    if (!match.text.startsWith('.?A') || !match.text.includes(argument))
      continue;
    const address = offsetToAddress(match.offset);
    if (address === undefined) continue;
    const typeDescriptor = address - 8;
    for (const location of refs.get(typeDescriptor) ?? []) {
      const locator = location - 12;
      const start = addressToOffset(locator);
      if (start === undefined || view.getUint32(start, true) !== 0) continue;
      if (!locations.has(locator + 16)) continue; // The class hierarchy descriptor pointer.
      for (const pointer of refs.get(locator) ?? []) {
        const vtable = pointer + 4;
        const slots = [];
        for (let slot = vtable; locations.has(slot); slot += 4) {
          const offset = addressToOffset(slot);
          if (offset === undefined) break;
          const target = view.getUint32(offset, true);
          if (target < codeStart || target >= codeEnd) break;
          slots.push(hex(target));
        }
        if (!slots.length) continue;
        console.log(
          JSON.stringify({
            name: match.text,
            typeDescriptor: hex(typeDescriptor),
            locator: hex(locator),
            vtable: hex(vtable),
            slots,
            operandAddresses: (refs.get(vtable) ?? []).map(hex),
          })
        );
      }
    }
  }
} else {
  // Resolve the separately obtained analysis tool without treating it as a runtime dependency.
  const icedPath = new URL(
    '../local/native/iced-x86/iced_x86.js',
    import.meta.url
  ).href;
  const iced: unknown = await import(icedPath);
  if (!isIced(iced))
    throw new Error('Unexpected iced-x86 analysis module exports');
  const { Decoder, DecoderOptions, Formatter, FormatterSyntax } = iced;
  const formatter = new Formatter(FormatterSyntax.Nasm);

  function* decode(address: number, size: number) {
    if (
      !Number.isInteger(address) ||
      address < codeStart ||
      address >= codeEnd
    ) {
      throw new Error('Expected a start address inside .text');
    }
    const offset = text.rawOffset + address - codeStart;
    const maximum = Math.min(size, codeEnd - address);
    const decoder = new Decoder(
      32,
      bytes.subarray(offset, offset + maximum),
      DecoderOptions.None
    );
    decoder.ip = BigInt(address);
    try {
      while (decoder.canDecode) {
        const instruction = decoder.decode();
        try {
          yield instruction;
        } finally {
          instruction.free();
        }
      }
    } finally {
      decoder.free();
    }
  }

  function dump(address: number, size: number) {
    for (const instruction of decode(address, size)) {
      console.log(
        `${hex(Number(instruction.ip))} ${formatter.format(instruction)}`
      );
    }
  }

  try {
    if (mode === 'descriptors') {
      console.log(`SHA-256 ${sha256(bytes)}`);
      const refs = relocations();
      for (const record of descriptorReferences(bytes)) {
        const firstPush = imageBase + record.instructionRva;
        const operandAddress = firstPush + 6;
        if (!(refs.get(record.address) ?? []).includes(operandAddress)) {
          throw new Error(`Missing relocation for ${record.name}`);
        }
        console.log(`${record.name} (operand ${hex(operandAddress)})`);
        dump(firstPush, 30);
      }
      const ancillary = [
        'google/protobuf/descriptor.proto',
        'ime/goopy/ipc/protos/ipc.protodevel',
      ];
      for (const { offset, length, descriptor } of recoverDescriptors(
        bytes,
        ancillary
      )) {
        const target = offsetToAddress(offset);
        if (target === undefined) continue;
        for (const operand of refs.get(target) ?? []) {
          const firstPush = addressToOffset(operand - 6);
          if (
            firstPush === undefined ||
            bytes[firstPush] !== 0x68 ||
            bytes[firstPush + 5] !== 0x68
          )
            continue;
          if (view.getUint32(firstPush + 1, true) !== length) continue;
          console.log(`${descriptor.name} (operand ${hex(operand)})`);
          dump(operand - 6, 30);
        }
      }
    } else if (mode === 'disasm') {
      const size = length === undefined ? 96 : Number(length);
      if (!Number.isInteger(size) || size < 1 || size > 8192) {
        throw new Error('Expected a length between 1 and 8192 bytes');
      }
      dump(Number(argument), size);
    } else if (mode === 'find') {
      const size = Number(length);
      if (!Number.isInteger(size) || size < 1 || size > 65536 || !pattern) {
        throw new Error(
          'Expected a range of 1–65536 bytes and an instruction substring'
        );
      }
      const query = pattern.toLowerCase();
      for (const instruction of decode(Number(argument), size)) {
        const decoded = formatter.format(instruction);
        if (decoded.toLowerCase().includes(query)) {
          console.log(`${hex(Number(instruction.ip))} ${decoded}`);
        }
      }
    } else if (mode === 'callers') {
      const target = Number(argument);
      if (!Number.isInteger(target))
        throw new Error('Provide a virtual address');
      // .text has embedded data and padding, so confirm candidate callers locally.
      for (const instruction of decode(codeStart, text.rawSize)) {
        if (!(instruction.isCallNear || instruction.isJmpShortOrNear)) continue;
        if (Number(instruction.nearBranchTarget) !== target) continue;
        console.log(
          `${hex(Number(instruction.ip))} ${formatter.format(instruction)}`
        );
      }
    } else {
      throw new Error(
        'Expected descriptors, schema PATH [MESSAGE], xref TEXT, xref-utf16 TEXT, imports [TEXT], relocs VA, words VA [COUNT], rtti TEXT, disasm VA [BYTES], find VA BYTES TEXT, or callers VA'
      );
    }
  } finally {
    formatter.free();
  }
}
