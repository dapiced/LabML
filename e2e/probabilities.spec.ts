import { expect, test } from '@playwright/test';

test.use({ locale: 'en-US' });
test.setTimeout(120_000);

// V73: the leaderboard can crown the model whose probabilities are best, and
// says what it does with the families that give none.

test('titanic: ranking on log loss puts the families without probabilities last, and says so', async ({
  page,
}) => {
  await page.goto('/ml');
  await page.getByRole('button', { name: /titanic\.csv/ }).click();
  await page.selectOption('#target-select', 'survived');
  await page.getByTestId('train-button').click();
  await expect(page.getByTestId('train-again')).toBeVisible({ timeout: 90_000 });

  const leaderboard = page.getByTestId('leaderboard');
  const rows = leaderboard.locator('table').first().locator('tbody tr');
  const names = async () =>
    // The cell also carries the « best » and « baseline » badges: drop them.
    (await rows.locator('td:nth-child(2)').allTextContents()).map((text) =>
      text.trim().replace(/(best|baseline)$/, ''),
    );

  // On accuracy nothing is said of probabilities.
  await expect(page.getByTestId('rank-unranked')).toHaveCount(0);
  const onAccuracy = await names();

  await page.getByTestId('rank-metric').selectOption('logLoss');
  await expect(leaderboard.locator('thead').first()).toContainText('Log loss (val)');
  const onLogLoss = await names();
  // The same models, in another order: re-ranked, not relabelled.
  expect([...onLogLoss].sort()).toEqual([...onAccuracy].sort());
  expect(onLogLoss).not.toEqual(onAccuracy);
  // The tree and the forest close the table, whatever their accuracy.
  expect(onLogLoss.slice(-2).sort()).toEqual(['Decision tree', 'Random forest']);
  await expect(page.getByTestId('rank-unranked')).toContainText(
    /Decision tree, Random forest give no probabilities here, so Log loss cannot judge them/,
  );
  await expect(leaderboard).not.toContainText('Infinity');
  await expect(page.getByTestId('rank-proba-hint')).toContainText('Brier is steadier');
  // The champion line reads in the chosen metric, validation then test.
  await expect(page.getByTestId('champion-gap')).toContainText(
    /selected on validation at 0\.\d{3}/,
  );

  await page.getByTestId('rank-metric').selectOption('brier');
  await expect(leaderboard.locator('thead').first()).toContainText('Brier (val)');
  expect((await names()).slice(-2).sort()).toEqual(['Decision tree', 'Random forest']);

  // The table of probabilities: folded, and the baseline is the warning.
  const quality = page.getByTestId('probability-quality');
  await quality.locator('summary').click();
  const table = page.getByTestId('probability-quality-table');
  await expect(table.locator('thead th')).toHaveCount(4);
  const baseline = table.locator('tbody tr', { hasText: 'Naive baseline' });
  const ece = Number(await baseline.locator('td').nth(3).textContent());
  expect(ece).toBeLessThan(0.02);
  await expect(page.getByTestId('probability-quality-ece')).toContainText(
    'A low calibration error does not make a model useful',
  );
});

test('iris: too few test rows, the calibration error is not shown', async ({ page }) => {
  await page.goto('/ml');
  await page.getByRole('button', { name: /iris\.csv/ }).click();
  await page.selectOption('#target-select', 'species');
  await page.getByTestId('train-button').click();
  await expect(page.getByTestId('train-again')).toBeVisible({ timeout: 90_000 });

  await page.getByTestId('probability-quality').locator('summary').click();
  await expect(page.getByTestId('probability-quality-table').locator('thead th')).toHaveCount(3);
  await expect(page.getByTestId('probability-quality-ece')).toContainText(
    /The calibration error is not shown: \d+ test rows, fewer than 100/,
  );
});
