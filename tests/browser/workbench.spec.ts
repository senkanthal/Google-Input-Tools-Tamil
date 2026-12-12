import {
  createIndexedDictionaryFixture,
  createLookupFixture,
} from '@fixtures/binary';
import { expect, test } from '@playwright/test';
import { exampleModel } from '@senkanthal/engine/resources';

test('transliterates without network requests and renders an explanation', async ({
  page,
  context,
}) => {
  const external: string[] = [];
  page.on('request', (request) => {
    if (!request.url().startsWith('http://127.0.0.1:3799/'))
      external.push(request.url());
  });
  await page.goto('/playground');
  const input = page.getByRole('textbox', { name: 'Roman input' });
  await expect(input).toHaveValue('vanakkam');
  await page.getByRole('combobox', { name: 'Theme' }).click();
  await page.getByRole('option', { name: 'Dark', exact: true }).click();
  await context.setOffline(true);
  await input.fill('tamizh, தமிழ்!');
  await expect(page.locator('output')).toHaveText('தமிழ், தமிழ்!');
  await expect(
    page.getByRole('columnheader', { name: 'Score contribution' })
  ).toBeVisible();
  await input.press('Alt+ArrowDown');
  await expect(page.getByRole('button', { pressed: true })).toHaveCount(1);
  expect(external).toEqual([]);
});

test('reads browser-local synthetic lookup records in a worker', async ({
  page,
}) => {
  await page.goto('/playground');
  await page.getByRole('tab', { name: 'Models', exact: true }).click();
  await page.getByLabel('Research file').setInputFiles({
    name: 'lookup.bin',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(createLookupFixture()),
  });
  await expect(
    page.getByRole('cell', { name: 'b', exact: true })
  ).toBeVisible();
  await page.getByLabel('Filter records').fill('unmatched');
  await expect(page.getByRole('status', { name: 'Record range' })).toHaveText(
    'No matching records'
  );
});

test('validates a local model, applies it, and selects a Base UI decoder by keyboard', async ({
  page,
}) => {
  await page.goto('/playground');
  await page.getByText('Model · Senkanthal rules').click();
  const model = page.getByLabel('Import independent model JSON');
  await model.setInputFiles({
    name: 'invalid.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        mappings: [{ source: 'ka', target: 'கா', probability: 2 }],
      })
    ),
  });
  await expect(page.getByText(/Too big/)).toBeVisible();
  await model.setInputFiles({
    name: 'example.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(exampleModel)),
  });
  await expect(page.getByText('Model · example.json')).toBeVisible();
  await page.getByRole('textbox', { name: 'Roman input' }).fill('ka');
  await expect(page.locator('output')).toHaveText('கா');
  const decoder = page.getByRole('combobox', { name: 'Decoder' });
  await decoder.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('listbox')).toBeVisible();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await expect(decoder).toContainText('ITRANS rules');
  await expect(page.locator('output')).toHaveText('க');
});

test('loads the authored example model in the playground while offline', async ({
  page,
  context,
}) => {
  await page.goto('/playground');
  const input = page.getByRole('textbox', { name: 'Roman input' });
  await input.fill('ka');
  await page.getByRole('button', { name: 'Model · Senkanthal rules' }).click();
  await context.setOffline(true);
  await page.getByRole('button', { name: 'Load example model' }).click();
  await expect(
    page.getByRole('button', { name: 'Model · example-model.json' })
  ).toBeVisible();
  await expect(page.locator('output')).toHaveText('கா');
});

test('performs browser-local dictionary prefix and exact lookups', async ({
  page,
}) => {
  await page.goto('/playground');
  await page.getByRole('tab', { name: 'Dictionary', exact: true }).click();
  const bytes = createIndexedDictionaryFixture({
    alphabet: ['அ', 'க'],
    blocks: [[0, 1, 0, 1, 5, 0, 1, 1, 1, 7, 1, 1, 0, 1, 9]],
    blockStride: 16,
    recordCount: 3,
  });
  await page.getByLabel('Research file').setInputFiles({
    name: 'dictionary.raw',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(bytes),
  });
  await expect(
    page.getByRole('cell', { name: 'அ', exact: true })
  ).toBeVisible();
  await page.getByLabel('Tamil lookup').fill('க');
  await expect(
    page.getByRole('cell', { name: 'கஅ', exact: true })
  ).toBeVisible();
  await page.getByLabel('Whole word').check();
  await expect(page.getByRole('cell', { name: 'கஅ', exact: true })).toHaveCount(
    0
  );
  await expect(
    page.getByRole('cell', { name: '7', exact: true })
  ).toBeVisible();
});

test('holds the playground layout through typing, status changes, and theme switching', async ({
  page,
  context,
}) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/playground');
  const input = page.getByRole('textbox', { name: 'Roman input' });
  const explanation = page.getByRole('button', {
    name: 'Candidate explanation',
  });
  const y = async () =>
    explanation.evaluate(
      (element) => element.getBoundingClientRect().top + scrollY
    );
  const before = await y();
  await input.fill('tamizh');
  await expect(page.locator('output')).toHaveText('தமிழ்');
  await page.getByRole('button', { name: 'Copy output' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Copied Tamil output.' })
  ).toBeVisible();
  expect(await y()).toBeCloseTo(before, 0);
  await input.fill('');
  await expect(
    page.getByText('Enter Roman text to see candidates.')
  ).toBeVisible();
  expect(await y()).toBeCloseTo(before, 0);
  const theme = page.getByRole('combobox', { name: 'Theme' });
  await theme.click();
  await page.getByRole('option', { name: 'Dark', exact: true }).click();
  await expect(theme).toContainText('Dark');
  expect(await y()).toBeCloseTo(before, 0);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth)
  ).toBeLessThanOrEqual(390);
});

test('keeps research results in place and supports keyboard tab navigation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.goto('/playground');
  const playground = page.getByRole('tab', { name: 'Playground' });
  await playground.focus();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { name: 'Model explorer' })
  ).toBeVisible();
  const results = page.getByRole('heading', { name: 'Results' });
  const top = async () =>
    results.evaluate(
      (element) => element.getBoundingClientRect().top + scrollY
    );
  const before = await top();
  await page.getByLabel('Research file').setInputFiles({
    name: 'lookup.bin',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(createLookupFixture()),
  });
  await expect(
    page.getByRole('cell', { name: 'b', exact: true })
  ).toBeVisible();
  expect(await top()).toBeCloseTo(before, 0);
  await page.getByRole('textbox', { name: 'Filter records' }).fill('unmatched');
  await expect(page.getByRole('status', { name: 'Record range' })).toHaveText(
    'No matching records'
  );
  expect(await top()).toBeCloseTo(before, 0);
  await playground.click();
  await expect(page.getByRole('textbox', { name: 'Roman input' })).toHaveValue(
    'vanakkam'
  );
});
