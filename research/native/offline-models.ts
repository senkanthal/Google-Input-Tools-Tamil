import { type Field, readUtf8, wireFields } from '@senkanthal/binary';

function message(bytes: Uint8Array) {
  const fields = new Map<number, Field[]>();
  for (const field of wireFields(bytes, 20_000)) {
    const items = fields.get(field.number);
    if (items) items.push(field);
    else fields.set(field.number, [field]);
  }

  function single(number: number) {
    const items = fields.get(number) ?? [];
    if (items.length > 1) throw new Error(`Repeated singular field ${number}`);
    return items[0];
  }

  function payload(field: Field) {
    if (field.wire !== 2)
      throw new Error(`Expected bytes at field ${field.number}`);
    return field.value;
  }

  return {
    text(number: number, fallback?: string) {
      const field = single(number);
      if (field) return readUtf8(payload(field));
      if (fallback !== undefined) return fallback;
      throw new Error(`Missing required text field ${number}`);
    },
    integer(number: number) {
      const field = single(number);
      if (!field) return 0;
      if (field.wire !== 0 || field.value > 0xffffffffn) {
        throw new Error(`Expected a 32-bit unsigned field ${number}`);
      }
      return Number(field.value);
    },
    list(number: number) {
      return (fields.get(number) ?? []).map(payload);
    },
  };
}

function rewrite(bytes: Uint8Array) {
  const row = message(bytes);
  return { sourcePattern: row.text(1), targetPattern: row.text(2, '') };
}

/** Reads the Alphabet fields used by the traced offline stages. */
export function readOfflineAlphabetModel(bytes: Uint8Array) {
  const model = message(bytes);
  return {
    languageCode: model.text(1),
    character: model.list(2).map((bytes) => {
      const row = message(bytes);
      return {
        ch: row.text(1),
        characterClass: row.integer(3),
        label: row.text(8, ''),
      };
    }),
    validators: model.list(5).map((bytes) => {
      const row = message(bytes);
      return {
        regex: row.text(1),
        fullMatch: row.integer(2) !== 0,
        matchResult: row.integer(3) !== 0,
      };
    }),
    canonicalPatterns: model.list(6).map(rewrite),
    normalizationRules: model.list(7).map(rewrite),
  };
}

/** Reads Soundex classes and rule sets in their serialized order. */
export function readOfflineSoundexModel(bytes: Uint8Array) {
  const model = message(bytes);
  return {
    soundexClass: model.list(1).map((bytes) => ({
      soundLabel: message(bytes).list(1).map(readUtf8),
    })),
    ruleSet: model.list(2).map((bytes) => {
      const row = message(bytes);
      return {
        language: row.text(1),
        rule: row.list(2).map((bytes) => {
          const rule = message(bytes);
          return { token: rule.text(1), soundLabel: rule.text(2) };
        }),
      };
    }),
  };
}
