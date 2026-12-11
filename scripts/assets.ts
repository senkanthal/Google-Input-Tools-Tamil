import { createHash } from 'node:crypto';
import { readdir, realpath, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { asciiStrings, detectFormat, entropy, hex } from '@senkanthal/binary';
import { modelNames } from '@senkanthal/google-model';

const root = fileURLToPath(new URL('../', import.meta.url));
export const localReports = join(root, 'research', 'local');
export const languagePack = 'GoogleInputTamil';
export const engineDll = 'GoogleInputTools/t13n_ime_plugin.dll';
export const modelFiles = [
  ...modelNames.map((name) => languagePack + '/' + name + '.bin'),
  languagePack + '/dictionary.raw',
];
const defaultAssets = join(root, 'GoogleInputTamil');

export function sha256(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex');
}

export class Assets {
  constructor(
    readonly base: string = process.env.TAMIL_ASSET_ROOT
      ? resolve(process.env.TAMIL_ASSET_ROOT)
      : defaultAssets
  ) {}

  async read(path: string, maxBytes = 64 * 1024 * 1024) {
    const base = await realpath(this.base);
    if (
      !path ||
      isAbsolute(path) ||
      path.split(/[\\/]/).some((part) => part === '..' || part.includes(':'))
    )
      throw new Error('Expected a path relative to the research asset root');
    const file = await realpath(join(base, path));
    const key = relative(base, file);
    if (!key || key === '..' || key.startsWith('..' + sep) || isAbsolute(key))
      throw new Error('Asset path resolves outside the research asset root');
    const meta = await stat(file);
    if (!meta.isFile() || meta.size > maxBytes)
      throw new RangeError('Asset is not a regular file within the read limit');
    const bytes = new Uint8Array(await Bun.file(file).arrayBuffer());
    if (bytes.length > maxBytes || bytes.length !== meta.size)
      throw new Error('Asset size changed during read');
    return bytes;
  }

  async *paths(directory = ''): AsyncGenerator<string> {
    const entries = await readdir(join(this.base, directory), {
      withFileTypes: true,
    });
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const path = directory ? directory + '/' + entry.name : entry.name;
      if (entry.isDirectory()) yield* this.paths(path);
      if (entry.isFile()) yield path;
    }
  }

  async inventory() {
    const entries = [];
    for await (const path of this.paths()) {
      const bytes = await this.read(path);
      entries.push({
        path,
        bytes: bytes.length,
        sha256: sha256(bytes),
        signature: hex(bytes.subarray(0, 16)),
        ...detectFormat(bytes),
        entropy: entropy(bytes),
        asciiStrings: Array.from(asciiStrings(bytes)).length,
        component: path.split('/')[0],
      });
    }
    return entries;
  }
}
