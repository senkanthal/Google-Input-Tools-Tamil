import { createIndexedDictionaryFixture } from '@fixtures/binary';
import { expect, type Page, test } from '@playwright/test';

const encoder = new TextEncoder();
const field = (tag: number, value: readonly number[]) => [
  tag,
  value.length,
  ...value,
];
const text = (tag: number, value: string) =>
  field(tag, [...encoder.encode(value)]);

function segment(source: string, targets: readonly string[]) {
  const rows = targets.flatMap((target, index) => {
    const weight = new Uint8Array(4);
    new DataView(weight.buffer).setFloat32(0, targets.length - index, true);
    return field(18, [...text(10, target), 21, ...weight]);
  });
  return field(10, [...text(10, source), ...rows, 24, 1, 37, 0, 0, 128, 63]);
}

function fixturePack() {
  const files = {
    'lookups_dictionary.bin': [10, 11, 10, 1, 97, 18, 1, 98, 29, 0, 0, 128, 63],
    'segment_mappings.bin': [
      ...segment('enna', ['என்ன', 'எனா']),
      ...segment('seikiraai', ['செய்கிறாய்']),
    ],
    'source_alphabet.bin': text(10, 'en'),
    'target_alphabet.bin': text(10, 'ta'),
    'soundex_rules.bin': field(10, text(10, 'A')),
    'dictionary.raw': createIndexedDictionaryFixture({
      alphabet: ['ழ'],
      blocks: [[0, 1, 0, 1, 1]],
      recordCount: 1,
      blockStride: 1,
    }),
  };
  return Object.entries(files).map(([name, data]) => ({
    name,
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(data),
  }));
}

async function chooseDecoder(page: Page, name: string) {
  await page.getByRole('combobox', { name: 'Decoder' }).click();
  await page.getByRole('option', { name, exact: true }).click();
}

test('Native ML reads a local pack, preserves literal text and keeps token candidate order', async ({
  page,
  context,
}) => {
  const external: string[] = [];
  page.on('request', (request) => {
    if (!request.url().startsWith('http://127.0.0.1:3799/'))
      external.push(request.url());
  });
  await page.goto('/playground');
  const roman = page.getByRole('textbox', { name: 'Roman input' });
  const output = page.locator('output');
  await chooseDecoder(page, 'Native ML');
  await expect(
    page.getByText('Select the six Tamil pack files to use Native ML.')
  ).toBeVisible();
  await expect(output).toBeEmpty();
  const picker = page.getByLabel('Select Native ML pack files');
  const pack = fixturePack();
  await picker.setInputFiles(pack.slice(0, 1));
  await expect(
    page.getByText('Native ML pack unavailable. Missing segment_mappings.bin.')
  ).toBeVisible();
  await picker.setInputFiles(
    pack.map((file) =>
      file.name === 'target_alphabet.bin'
        ? { ...file, buffer: Buffer.from([0]) }
        : file
    )
  );
  await expect(
    page.getByText(/Native ML pack unavailable.*Invalid field number/)
  ).toBeVisible();
  await picker.setInputFiles(pack);
  await expect(page.getByText('Tamil pack loaded locally.')).toBeVisible();

  await context.setOffline(true);
  await roman.fill('enna seikiraai');
  await expect(output).toHaveText('என்ன செய்கிறாய்');
  await roman.fill('enna,  seikiraai!\nதமிழ். ennaé');
  await expect
    .poll(() => output.textContent())
    .toBe('என்ன,  செய்கிறாய்!\nதமிழ். ennaé');
  await roman.fill('enna');
  await expect(page.locator('ol [lang="ta"]')).toHaveText(['என்ன', 'எனா']);

  await chooseDecoder(page, 'Deterministic phonetic');
  await roman.fill('vanakkam');
  await expect(output).toHaveText('வனக்கம்');
  expect(external).toEqual([]);
});
