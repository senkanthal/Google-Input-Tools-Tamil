import { expect, test } from '@playwright/test';

test('follows the system theme and preserves an explicit theme across reloads', async ({
  page,
}) => {
  const hydrationErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' && /hydrat/i.test(message.text())) {
      hydrationErrors.push(message.text());
    }
  });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/playground');

  const root = page.locator('html');
  const theme = page.getByRole('combobox', { name: 'Theme' });
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await expect(root).toHaveCSS('color-scheme', 'dark');
  await expect(theme).toContainText('System');

  await theme.click();
  await page.getByRole('option', { name: 'Light', exact: true }).click();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await page.reload();
  await expect(root).toHaveAttribute('data-theme', 'light');
  await expect(theme).toContainText('Light');

  await theme.click();
  await page.getByRole('option', { name: 'System', exact: true }).click();
  await expect(root).toHaveAttribute('data-theme', 'dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(root).toHaveAttribute('data-theme', 'light');
  expect(hydrationErrors).toEqual([]);
});
