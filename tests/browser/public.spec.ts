import { expect, test } from '@playwright/test';

const path = '/api/v1/transliterate';
test('public typing and HTTP rankings agree on mobile', async ({
  page,
  request,
}) => {
  await page.addInitScript(() => {
    let value = '';
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (text: string) => {
          value = text;
        },
        readText: async () => value,
      },
    });
  });
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/');
  const input = page.getByLabel('Roman Tamil');
  const text = '  enna,  enna!\nதமிழ்';
  await input.fill('vanakkam');
  await input.fill(text);
  const response = await request.post(path, { data: { text, limit: 2 } });
  expect(response.status()).toBe(200);
  const result = await response.json();
  expect(result.decoder).toBe('experimental-weighted-rules');
  expect(result.tokens).toHaveLength(2);
  const [first, second] = result.tokens[0].candidates;
  expect(result.tokens[0].candidates).toHaveLength(2);
  expect(result.text).toBe(`  ${first},  ${first}!\nதமிழ்`);
  const out = page.locator('output');
  await expect(out).toHaveJSProperty('textContent', result.text);
  const options = page.getByRole('button', { name: second, exact: true });
  await options.first().press('Enter');
  await options.last().click();
  const chosen = `  ${second},  ${second}!\nதமிழ்`;
  await expect(out).toHaveJSProperty('textContent', chosen);
  await page.getByRole('button', { name: 'Copy' }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(chosen);
  await page.getByRole('button', { name: 'Clear' }).click();
  await expect(input).toHaveValue('');
  await expect(out).toBeEmpty();
});
test('HTTP validation', async ({ request }) => {
  for (const [data, status, code] of [
    ['{', 400, 'invalid_json'],
    [' '.repeat(8193), 413, 'body_too_large'],
    ...[
      {},
      { text: 1 },
      { text: 'a'.repeat(513) },
      ...[0, 11, 1.5, null, '2'].map((limit) => ({ text: 'a', limit })),
    ].map((body) => [JSON.stringify(body), 400, 'invalid_request'] as const),
  ] as const) {
    const response = await request.post(path, {
      data: Buffer.from(data),
      headers: { 'content-type': 'application/json' },
    });
    expect(response.status()).toBe(status);
    expect(await response.json()).toEqual({ error: { code } });
  }
  expect((await request.post(path, { data: 'hello' })).status()).toBe(415);
});

test('reports experimental rankings on common phrases and names', async ({
  request,
}) => {
  for (const text of ['enna seikiraai', 'sivothayan']) {
    const response = await request.post(path, { data: { text, limit: 10 } });
    expect(response.ok()).toBe(true);
    const result = await response.json();
    expect(
      result.tokens.map((token: { source: string }) => token.source)
    ).toEqual(text.split(' '));
    console.log(
      text,
      result.text,
      result.tokens.map((token: { candidates: string[] }) => token.candidates)
    );
  }
});
