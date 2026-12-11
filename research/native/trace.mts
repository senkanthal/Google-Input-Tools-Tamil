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

const bytes = await new Assets().read(engineDll);
const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
const pe = peMetadata(bytes);
if (pe.architecture !== 'x86' || pe.bits !== 32) {
  throw new Error('Expected an x86 PE32 DLL');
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

const [, , mode, argument, length] = process.argv;

if (mode === 'xref') {
  if (!argument) throw new Error('Provide a literal ASCII substring');
  const refs = relocations();
  for (const match of asciiStrings(bytes)) {
    if (!match.text.toLowerCase().includes(argument.toLowerCase())) continue;
    const address = offsetToAddress(match.offset);
    if (address === undefined) continue;
    console.log(
      JSON.stringify({
        ...match,
        address: hex(address),
        operandAddresses: (refs.get(address) ?? []).map(hex),
      })
    );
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
        'Expected descriptors, xref TEXT, relocs VA, rtti TEXT, disasm VA [BYTES], or callers VA'
      );
    }
  } finally {
    formatter.free();
  }
}
