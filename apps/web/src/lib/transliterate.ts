import { TamilEngine } from '@senkanthal/engine';

const engine = new TamilEngine();
export const maxLength = 512;

export function decode(text: string, limit = 5) {
  const tokens = Array.from(text.matchAll(/[A-Za-z]+/g), (match) => {
    const source = match[0];
    const candidates = engine
      .transliterate(source, {
        limit,
        strategy: 'weighted',
        reproducible: true,
      })
      .map((item) => item.text);
    return { source, start: match.index, candidates };
  });
  return {
    decoder: 'experimental-weighted-rules',
    tokens,
    text: renderText(text, tokens, {}),
  };
}

export function renderText(
  text: string,
  tokens: readonly { source: string; start: number; candidates: string[] }[],
  choices: Record<string, string>
) {
  let output = '',
    cursor = 0;
  for (const { source, start, candidates } of tokens) {
    output +=
      text.slice(cursor, start) +
      (choices[start + source] ?? candidates[0] ?? source);
    cursor = start + source.length;
  }
  return output + text.slice(cursor);
}
