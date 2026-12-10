import { expect, test, type Page } from '@playwright/test';

test.use({ locale: 'en-US' });

// One engine per test: about 18 MB of WebAssembly to download and instantiate.
test.describe.configure({ timeout: 180_000 });

// V80: the console reads two tables. `dataset` is the file as DuckDB reads it,
// `cleaned` the table the Data Studio holds. Measured on the demos, they differ
// exactly where these tests look.

async function openConsole(page: Page) {
  await page.getByTestId('sql-open').click();
  await expect(page.getByTestId('sql-input')).toBeVisible({ timeout: 150_000 });
}

async function run(page: Page, sql: string) {
  await page.getByTestId('sql-input').fill(sql);
  await page.getByTestId('sql-run').click();
}

test('a query the original file refuses is answered on the cleaned table', async ({ page }) => {
  await page.goto('/data');
  await page.getByRole('button', { name: /cafe-sales\.csv/ }).click();
  await openConsole(page);
  await expect(page.getByTestId('sql-original')).toContainText('dataset: cafe-sales.csv');
  await expect(page.getByTestId('sql-cleaned')).toContainText('cleaned: 112 rows and 8 columns', {
    timeout: 60_000,
  });

  // Two cells of `quantity` hold a « ? »: text for DuckDB, missing for the app.
  await run(page, 'SELECT SUM(quantity) AS total FROM dataset');
  await expect(page.getByTestId('sql-error')).toContainText('sum', { timeout: 60_000 });

  await run(
    page,
    'SELECT (SELECT COUNT(*) FROM dataset) AS raw_rows, COUNT(*) AS rows, SUM(quantity) AS total, COUNT(DISTINCT product) AS products FROM cleaned',
  );
  const cells = page.getByTestId('sql-result').locator('tbody td');
  // 118 rows as dropped; 112 once the duplicates are gone, 287 units, 4 products for 7 spellings.
  await expect(cells).toHaveText(['118', '112', '287', '4'], { timeout: 60_000 });
  await expect(page.getByTestId('sql-stale')).toHaveCount(0);

  // The recipe moves: the table is loaded again and the result on screen is marked.
  await page.getByRole('checkbox', { name: /duplicate/i }).uncheck();
  await expect(page.getByTestId('sql-cleaned')).toContainText('cleaned: 118 rows', {
    timeout: 60_000,
  });
  await expect(page.getByTestId('sql-stale')).toContainText('has changed since this result');
  await page.getByTestId('sql-run').click();
  await expect(cells.nth(1)).toHaveText('118', { timeout: 60_000 });
  await expect(page.getByTestId('sql-stale')).toHaveCount(0);
});

test('a file DuckDB cannot read opens the console on the cleaned table alone', async ({ page }) => {
  // Semicolons, decimal commas and windows-1252: a French export from Excel.
  const lines = ['ville;prix;quantité'];
  for (let i = 0; i < 30; i++) {
    lines.push(
      `${i % 2 ? 'Montréal' : 'Québec'};${(10 + i * 1.5).toFixed(2).replace('.', ',')};${i}`,
    );
  }
  await page.goto('/data');
  await page.getByTestId('data-file-input').setInputFiles({
    name: 'ventes.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(lines.join('\n') + '\n', 'latin1'),
  });
  await expect(page.getByTestId('recipe-result')).toBeVisible();
  await openConsole(page);

  await expect(page.getByTestId('sql-original-unread')).toContainText(
    'DuckDB could not read ventes.csv as it was dropped',
  );
  await expect(page.getByTestId('sql-original')).toHaveCount(0);
  await expect(page.getByTestId('sql-cleaned')).toContainText('cleaned: 30 rows and 3 columns', {
    timeout: 60_000,
  });
  await expect(page.getByTestId('sql-input')).toHaveValue('SELECT * FROM cleaned LIMIT 20');

  // The accents and the decimal comma are the app's reading: a number and a city.
  await run(page, 'SELECT ville, AVG(prix) AS moyenne FROM cleaned GROUP BY ville ORDER BY ville');
  await expect(page.getByTestId('sql-result').locator('tbody td')).toHaveText(
    ['Montréal', '32.5', 'Québec', '31'],
    { timeout: 60_000 },
  );
});
