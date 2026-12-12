import { createHash } from 'node:crypto';
import { mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  compileOfflineMlPack,
  readOfflineMlFiles,
} from '@research/native/offline-ml';

const root = fileURLToPath(new URL('../', import.meta.url));
const web = join(root, 'apps', 'web');
const output = join(web, '.next-native-ml');
const input = join(root, 'resources', 'tamil-native-ml');

async function runWeb(action: 'build' | 'start', args: string[], pack = '') {
  const processHandle = Bun.spawn([process.execPath, 'run', action, ...args], {
    cwd: web,
    env: {
      ...process.env,
      NEXT_TELEMETRY_DISABLED: '1',
      SENKANTHAL_NATIVE_ML_BUILD: '1',
      NEXT_PUBLIC_TAMIL_NATIVE_ML_PACK: pack,
    },
    stdin: 'inherit',
    stdout: 'inherit',
    stderr: 'inherit',
  });
  const code = await processHandle.exited;
  if (code) throw new Error(`Native ML ${action} exited with code ${code}.`);
}

async function build() {
  const files = await readOfflineMlFiles(async (name, maxBytes) => {
    const path = join(input, name);
    const info = await stat(path).catch(() => undefined);
    if (!info?.isFile() || info.size < 1 || info.size > maxBytes) {
      throw new Error(
        `Missing or invalid ${name} in resources/tamil-native-ml/.`
      );
    }
    const bytes = new Uint8Array(await Bun.file(path).arrayBuffer());
    if (bytes.length !== info.size)
      throw new Error(`${name} changed during validation.`);
    return bytes;
  });
  const model = compileOfflineMlPack(files);
  model.dictionary.validate();
  if (
    model.sourceAlphabet.language !== 'en' ||
    model.targetAlphabet.language !== 'ta'
  ) {
    throw new Error('Expected English source and Tamil target alphabets.');
  }
  if (
    !model.lookup.size ||
    !model.segments.size ||
    !model.soundex.hasRulesFor('en') ||
    !model.soundex.hasRulesFor('ta')
  ) {
    throw new Error(
      'Expected lookup and segment entries and English and Tamil Soundex rules.'
    );
  }

  const digest = createHash('sha256');
  for (const [name, bytes] of Object.entries(files)) {
    digest.update(`${name}:${bytes.length}:`).update(bytes);
  }
  const version = digest.digest('hex');
  await runWeb('build', [], version);
  const destination = join(output, 'static', 'native-ml', version);
  await mkdir(destination, { recursive: true });
  await Promise.all(
    Object.entries(files).map(([name, bytes]) =>
      Bun.write(join(destination, name), bytes)
    )
  );
  console.log('Native ML build is ready. Run bun run start:native-ml.');
}

try {
  const [action, ...args] = process.argv.slice(2);
  if (action === 'build' && !args.length) await build();
  else if (action === 'start') await runWeb('start', args);
  else throw new Error('Expected build or start.');
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
