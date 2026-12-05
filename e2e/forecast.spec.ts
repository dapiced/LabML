import { expect, test } from '@playwright/test';

test.use({ locale: 'en-US' });

test('energy demo: the lab forecasts a dated series and beats naive honestly', async ({ page }) => {
  await page.goto('/ml');
  await page.getByRole('button', { name: /energy\.csv/ }).click();
  await expect(page.getByText('240 rows · 3 columns')).toBeVisible();

  const panel = page.getByTestId('forecast');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('rolling-origin backtest');

  await page.getByTestId('forecast-start').click();
  const result = page.getByTestId('forecast-result');
  await expect(result).toBeVisible({ timeout: 30000 });

  // 240 daily points, weekly seasonality detected, a winner with its MAE.
  await expect(result).toContainText('240 points (daily)');
  await expect(result).toContainText('Seasonal period detected: 7');
  await expect(result).toContainText(/winner: .+ with MAE \d/);

  // The methods table ranks the family; Holt-Winters must beat plain naive
  // on this strongly seasonal series.
  const summary = (await result.textContent()) ?? '';
  const winner = /winner: (.+) with MAE ([\d.,]+) \(naive: ([\d.,]+)\)/.exec(summary);
  expect(winner).not.toBeNull();
  expect(Number.parseFloat(winner![2])).toBeLessThan(Number.parseFloat(winner![3]));
  await expect(result.locator('table')).toContainText('Naive (last value)');

  // V74: the band is sized step by step and says what it rests on. 240 points,
  // a holdout of 48, a horizon of 14: every step has its band.
  const band = page.getByTestId('forecast-band');
  await expect(band).toHaveAttribute('data-steps', '14');
  await expect(band).toContainText('48 past errors behind step 1, 35 behind step 14');
  await expect(band).toContainText(/Read on the past: \d+ of \d+ forecasts \(\d+%\) fell inside/);

  // The forecast leaves the tab as a file: a header and one line per step.
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('forecast-download').click(),
  ]);
  expect(download.suggestedFilename()).toBe('forecast-kwh.csv');
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  const lines = Buffer.concat(chunks).toString('utf8').trimEnd().split('\n');
  expect(lines[0]).toBe('date,kwh,low,high');
  expect(lines).toHaveLength(15);
  expect(lines[1]).toMatch(/^\d{4}-\d{2}-\d{2},[\d.]+,[\d.]+,[\d.]+$/);
});
