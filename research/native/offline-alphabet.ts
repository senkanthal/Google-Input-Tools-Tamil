const classNames = [
  'UNDEFINED',
  'CONSONANT',
  'VOWEL',
  'VOWEL_SIGN',
  'NON_VOWEL_SIGN',
  'SPECIAL_SIGN',
  'DIGIT',
  'PUNCTUATION',
  'SEMI_VOWEL',
  'JOINER',
] as const;

export type OfflineAlphabetModel = {
  languageCode: string;
  character: readonly { ch: string; characterClass?: number; label?: string }[];
  validators: readonly {
    regex: string;
    fullMatch?: boolean;
    matchResult?: boolean;
  }[];
  canonicalPatterns: readonly Pattern[];
  normalizationRules: readonly Pattern[];
};

type Pattern = { sourcePattern: string; targetPattern?: string };

function compileRewrites(patterns: readonly Pattern[]) {
  const rules = patterns.map(({ sourcePattern, targetPattern = '' }) => ({
    pattern: new RegExp(sourcePattern, 'gu'),
    replacement: targetPattern,
  }));
  // The Tamil pack's ordered rewrite rules contain literal replacements.
  return (text: string) =>
    rules.reduce(
      (output, { pattern, replacement }) =>
        output.replace(pattern, () => replacement),
      text
    );
}

/** Compiles the recovered alphabet fields used by the offline Tamil decoder. */
export function compileOfflineAlphabet(model: OfflineAlphabetModel) {
  if (!model.languageCode)
    throw new Error('Expected an alphabet language code');
  const classes = new Map<string, number>();
  const groups = new Map<string, Set<string>>();
  for (const { ch, characterClass = 0, label } of model.character) {
    if ([...ch].length !== 1)
      throw new Error('Expected an alphabet code point');
    const className = classNames[characterClass];
    if (className === undefined)
      throw new Error('Unsupported alphabet character class');
    classes.set(ch, characterClass);
    for (const name of label ? [className, label] : [className]) {
      const group = groups.get(name) ?? new Set<string>();
      group.add(ch);
      groups.set(name, group);
    }
  }

  const validators = model.validators.map(
    ({ regex, fullMatch = false, matchResult = false }) => {
      const expanded = regex.replace(/%([^%]+)%/g, (_, label: string) => {
        const group = groups.get(label);
        if (!group)
          throw new Error(`Unknown alphabet validator class ${label}`);
        return (
          '[' +
          Array.from(
            group,
            (ch) => `\\u{${ch.codePointAt(0)!.toString(16)}}`
          ).join('') +
          ']'
        );
      });
      // Use an explicit end assertion so a final newline cannot count as a full match.
      const pattern = new RegExp(
        fullMatch ? `^(?:${expanded})(?![\\s\\S])` : expanded,
        'u'
      );
      return (text: string) => pattern.test(text) === matchResult;
    }
  );

  return {
    language: model.languageCode,
    validate: (text: string) =>
      validators.every((validator) => validator(text)),
    canonicalize: compileRewrites(model.canonicalPatterns),
    normalize: compileRewrites(model.normalizationRules),
    vowelSuppressor:
      groups.get('VOWEL_SUPPRESSOR')?.values().next().value ?? '',
    canJoinBoundary(symbol: string | undefined) {
      const characterClass =
        symbol === undefined ? undefined : classes.get(symbol);
      return characterClass === 1 || characterClass === 8;
    },
  };
}

export type OfflineAlphabet = ReturnType<typeof compileOfflineAlphabet>;
