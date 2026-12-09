import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

test.use({ locale: 'en-US' });
test.setTimeout(120_000);

// V77: a date column is read one way. Two files the lab used to get wrong in
// silence: the energy demo written month first, where the days 1 to 12 of each
// month went backwards, and the same demo written as instants with a `Z`,
// offered for the split then refused cell by cell.

const energy = readFileSync('public/datasets/energy.csv', 'utf8').trim().split('\n');

function rewritten(name: string, write: (year: string, month: string, day: string) => string) {
  const [header, ...rows] = energy;
  const body = rows.map((row) => {
    const [date, ...rest] = row.split(',');
    const [year, month, day] = date.split('-');
    return [write(year, month, day), ...rest].join(',');
  });
  return { name, mimeType: 'text/csv', buffer: Buffer.from([header, ...body].join('\n')) };
}

async function trainChronological(page: Page, file: ReturnType<typeof rewritten>) {
  await page.goto('/ml');
  await page.getByTestId('dataset-file-input').setInputFiles(file);
  await expect(page.getByText('240 rows · 3 columns')).toBeVisible();
  await page.selectOption('#target-select', 'kwh');
  await page.getByTestId('split-mode').selectOption('chronological:date');
  await page.getByTestId('train-button').click();
  await expect(page.getByTestId('train-again')).toBeVisible({ timeout: 60_000 });
}

test('a month-first file is split in one order, and the lab says which', async ({ page }) => {
  await trainChronological(
    page,
    rewritten('energy-us.csv', (year, month, day) => `${month}/${day}/${year}`),
  );
  const leaderboard = page.getByTestId('leaderboard');
  await expect(leaderboard).toContainText(
    'chronological split on date (oldest rows train, newest test)',
  );
  await expect(page.getByTestId('split-dates')).toHaveText(
    /Dates read month first \(12\/31\): \d+ cells prove it\./,
  );
  // No row is set aside: every cell is read under the proven order.
  await expect(leaderboard).not.toContainText('rows dropped');

  // The forecast reads the same column the same way.
  await page.getByTestId('forecast-start').click();
  await expect(page.getByTestId('forecast-dates')).toHaveText(
    /Dates read month first \(12\/31\): \d+ cells prove it\./,
    { timeout: 60_000 },
  );
});

test('instants written with a Z are split, where every cell used to fail', async ({ page }) => {
  await trainChronological(
    page,
    rewritten('energy-utc.csv', (year, month, day) => `${year}-${month}-${day}T06:00:00Z`),
  );
  const leaderboard = page.getByTestId('leaderboard');
  await expect(leaderboard).toContainText(
    'chronological split on date (oldest rows train, newest test)',
  );
  await expect(leaderboard).not.toContainText('rows dropped');
  // An ISO column needs no order: nothing to announce.
  await expect(page.getByTestId('split-dates')).toHaveCount(0);
});
