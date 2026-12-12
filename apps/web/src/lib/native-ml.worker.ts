import {
  compileOfflineMlPack,
  decodeOfflineMlText,
  decodeOfflineMlToken,
  readOfflineMlFiles,
} from '@research/native/offline-ml';

import type { NativeMlRequest, NativeMlResponse } from '@/lib/native-ml-types';

let model: ReturnType<typeof compileOfflineMlPack> | undefined;

function respond(message: NativeMlResponse) {
  self.postMessage(message);
}

self.addEventListener(
  'message',
  async ({ data }: MessageEvent<NativeMlRequest>) => {
    if (data.kind === 'load' || data.kind === 'load-bundled') {
      try {
        const bytes = await readOfflineMlFiles(async (name, maxBytes) => {
          if (data.kind === 'load-bundled') {
            if (!/^[a-f0-9]{64}$/.test(data.version)) {
              throw new Error('Invalid bundled pack version.');
            }
            const response = await fetch(
              `/_next/static/native-ml/${data.version}/${name}`,
              {
                mode: 'same-origin',
                redirect: 'error',
              }
            );
            if (
              !response.ok ||
              Number(response.headers.get('Content-Length')) > maxBytes
            ) {
              throw new Error(`Bundled ${name} is missing or invalid.`);
            }
            const bytes = new Uint8Array(await response.arrayBuffer());
            if (!bytes.length || bytes.length > maxBytes) {
              throw new Error(`Invalid size for bundled ${name}.`);
            }
            return bytes;
          }
          const matches = data.files.filter((file) => file.name === name);
          const file = matches[0];
          if (!file) throw new Error(`Missing ${name}.`);
          if (matches.length > 1) throw new Error(`Select only one ${name}.`);
          if (!file.size || file.size > maxBytes)
            throw new Error(`Invalid size for ${name}.`);
          return new Uint8Array(await file.arrayBuffer());
        });
        model = compileOfflineMlPack(bytes);
        respond({ kind: 'ready' });
      } catch (error) {
        respond({
          kind: 'invalid',
          error: error instanceof Error ? error.message : String(error),
        });
      }
      return;
    }
    try {
      const pack = model;
      if (!pack) throw new Error('Load a Native ML pack first.');
      const start = performance.now();
      const ranked = new Map<string, ReturnType<typeof decodeOfflineMlToken>>();
      const rows = decodeOfflineMlText(data.text, (token) => {
        const matches = decodeOfflineMlToken(token, pack, data.limit);
        ranked.set(token, matches);
        return matches;
      });
      const tokens = Array.from(
        data.text.matchAll(/\p{Script=Latin}[\p{Script=Latin}\p{Mark}]*/gu),
        (match) => ({
          source: match[0],
          start: match.index,
          candidates: ranked.get(match[0])?.map((item) => item.text) ?? [],
        })
      ).filter((token) => token.candidates.length);
      respond({
        kind: 'decoded',
        id: data.id,
        rows,
        tokens,
        ms: performance.now() - start,
      });
    } catch (error) {
      respond({
        kind: 'decode-error',
        id: data.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
);
