type TrieNode = {
  children: Map<number, TrieNode>;
  output?: string;
};
type Mapping = { source: string; target: string };

const utf8 = new TextDecoder('utf-8', { fatal: true });
const encoder = new TextEncoder();
const maxSchemeBytes = 64 * 1024;
const maxExpandedKeyBytes = 1024 * 1024;

/** Compiles the class-based version 1.0 scheme format used by the Tamil pack. */
export function compileOfflineItrans(bytes: Uint8Array): {
  name: string;
  transliterate(source: string): string;
} {
  if (bytes.length > maxSchemeBytes) {
    throw new RangeError('Canonical scheme exceeds 64 KiB');
  }

  const lines = utf8
    .decode(bytes)
    .split(/\r\n|\n|\r/)
    .map((text, index) => ({ text: text.trim(), number: index + 1 }))
    .filter(({ text }) => text.length > 0);
  const version = /^version\s*:\s*1\.0$/i.test(lines[0]?.text ?? '');
  const name = /^name\s*:\s*(.+)$/i.exec(lines[1]?.text ?? '')?.[1];
  if (!version || !name || !/^using\s+classes$/.test(lines[2]?.text ?? '')) {
    throw new Error('Expected a version 1.0 canonical scheme using classes');
  }

  const classes = new Map<string, Mapping[]>();
  const root: TrieNode = { children: new Map() };
  let keyBytes = 0;
  let activeClass: Mapping[] | undefined;

  function insert(source: string, target: string) {
    const key = encoder.encode(source);
    keyBytes += key.length;
    if (keyBytes > maxExpandedKeyBytes) {
      throw new RangeError('Canonical scheme exceeds its expanded key budget');
    }
    let node = root;
    for (const byte of key) {
      let child = node.children.get(byte);
      if (!child) {
        child = { children: new Map() };
        node.children.set(byte, child);
      }
      node = child;
    }
    node.output = target;
  }

  for (const { text, number } of lines.slice(3)) {
    if (text === '}' && activeClass) {
      activeClass = undefined;
      continue;
    }
    const className = /^class\s+([\w-]+)\s*\{$/.exec(text)?.[1];
    if (className) {
      if (activeClass || classes.has(className)) {
        throw new Error(`Unexpected class declaration on line ${number}`);
      }
      activeClass = [];
      classes.set(className, activeClass);
      continue;
    }

    const [, source, target] = /^(\S+)\s+(\S+)$/.exec(text) ?? [];
    if (!source || !target) {
      throw new Error(`Invalid canonical mapping on line ${number}`);
    }
    if (activeClass) {
      activeClass.push({ source, target });
      continue;
    }

    const expansion = /^([^{}]*)\{([\w-]+)\}([^{}]*)$/.exec(source);
    if (!expansion) {
      if (/[{}]/.test(source)) {
        throw new Error(`Invalid class reference on line ${number}`);
      }
      insert(source, target);
      continue;
    }
    const members = classes.get(expansion[2]!);
    const replacement = /^([^*]*)\*([^*]*)$/.exec(target);
    if (!members || !replacement) {
      throw new Error(`Invalid class expansion on line ${number}`);
    }
    const [, targetPrefix, targetSuffix] = replacement;
    for (const member of members) {
      insert(
        expansion[1]! + member.source + expansion[3]!,
        targetPrefix! + member.target + targetSuffix!
      );
    }
  }

  if (activeClass) throw new Error('Unclosed canonical scheme class');

  return {
    name,
    transliterate(source) {
      const input = encoder.encode(source);
      const outputs: string[] = [];
      let position = 0;
      while (position < input.length) {
        let node = root;
        let end = position;
        while (end < input.length) {
          const child = node.children.get(input[end]!);
          if (!child) break;
          node = child;
          end++;
        }
        if (node.output !== undefined) outputs.push(node.output);
        position = Math.max(position + 1, end);
      }
      return outputs.join('');
    },
  };
}
