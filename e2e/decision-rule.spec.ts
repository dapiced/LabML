import { readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test.use({ locale: 'en-US' });
// Train, score, export, re-import and score again: more than the default 30 s.
test.setTimeout(120_000);

/** One column of a scored CSV whose cells hold no comma. */
function column(csv: string, name: string): string[] {
  const [head, ...lines] = csv.trim().split('\n');
  const at = head.split(',').indexOf(name);
  expect(at, `column ${name}`).toBeGreaterThanOrEqual(0);
  return lines.map((line) => line.split(',')[at]);
}

// NOTE: keep this title ASCII-only: it names the test-results directory, and
// Chromium's setInputFiles silently drops files whose path is non-ASCII.
test('decision rule: threshold and sets decide a batch, live and re-imported alike', async ({
  page,
}, testInfo) => {
  await page.goto('/ml?demo=fraud&target=status');
  await page.getByTestId('train-button').click();
  await expect(page.getByTestId('train-again')).toBeVisible({ timeout: 60000 });
  await page.getByRole('cell', { name: /Gradient boosting/ }).click();
  await expect(page.getByTestId('threshold-panel')).toBeVisible({ timeout: 30000 });

  // The defaults are no rule: the panel says so and the export bar is silent.
  const applies = page.getByTestId('threshold-applies');
  await expect(applies).toHaveAttribute('data-applied', 'false');
  await expect(page.getByTestId('export-rule')).toHaveCount(0);
  await expect(page.getByTestId('conformal-apply')).not.toBeChecked();

  // A missed fraud costs ten false alarms: the cut drops, and now decides.
  await page.getByLabel('Missed case cost (FN)').fill('10');
  await page.getByTestId('threshold-best').click();
  const chosen = (await page.getByTestId('threshold-value').textContent()) ?? '';
  expect(Number.parseFloat(chosen)).toBeLessThan(0.5);
  await expect(applies).toHaveAttribute('data-applied', 'true');
  await expect(applies).toContainText('decides scored files and leaves with the model export');
  await page.getByTestId('conformal-apply').check();
  // The suggested cut is a probability of a validation row: the sentences
  // print it to four decimals, where the slider label rounds to two.
  await expect(page.getByTestId('export-rule')).toContainText(
    /threshold 0\.\d{2,4} · sets or intervals at 90 %/,
  );

  // A labelled batch: every fourth row of the demo file.
  const fraud = (await (await page.request.get('/datasets/fraud.csv')).text()).trim().split('\n');
  const batchPath = testInfo.outputPath('batch.csv');
  writeFileSync(
    batchPath,
    [fraud[0], ...fraud.slice(1).filter((_, row) => row % 4 === 0)].join('\n'),
  );
  await page.getByTestId('batch-score').locator('input[type=file]').setInputFiles(batchPath);
  const live = page.getByTestId('batch-result');
  await expect(live).toBeVisible({ timeout: 30000 });
  const liveCut = live.getByTestId('decision-rule-threshold');
  await expect(liveCut).toContainText(/Threshold 0\.\d{2,4} applied/);
  await expect(liveCut).toContainText('On the 160 labelled rows, with a false alarm at 1');
  await expect(live.getByTestId('decision-rule-conformal')).toContainText(
    'Sets aimed at 90 % written in “prediction_set”',
  );
  await expect(live.getByTestId('decision-rule-conformal')).toContainText(
    'On the 160 labelled rows',
  );
  const changed = await liveCut.getAttribute('data-changed');

  let download = page.waitForEvent('download');
  await live.getByRole('button', { name: 'Download the predictions (CSV)' }).click();
  const liveCsv = testInfo.outputPath('live.csv');
  await (await download).saveAs(liveCsv);

  // The export carries both figures, with where they come from.
  download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Model (JSON)' }).click();
  const modelPath = testInfo.outputPath('model.json');
  await (await download).saveAs(modelPath);
  const exported = JSON.parse(readFileSync(modelPath, 'utf8')) as {
    formatVersion: number;
    decisionRule: {
      threshold: { threshold: number; costFn: number };
      conformal: { alpha: number; testRows: number; coverage: number };
    };
  };
  expect(exported.formatVersion).toBe(6);
  const cut = exported.decisionRule.threshold.threshold;
  expect(cut).toBeCloseTo(Number.parseFloat(chosen), 2);
  const printed = cut.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });
  await expect(liveCut).toContainText(`Threshold ${printed} applied`);
  expect(exported.decisionRule.threshold.costFn).toBe(10);
  expect(exported.decisionRule.conformal.alpha).toBe(0.1);
  expect(exported.decisionRule.conformal.testRows).toBeGreaterThan(0);

  // The run is gone; only the file remains, and it says what it carries.
  await page.getByRole('button', { name: 'Change dataset' }).click();
  await page.getByTestId('import-model-input').setInputFiles(modelPath);
  await expect(page.getByTestId('imported-manifest')).toBeVisible({ timeout: 15000 });
  const carried = page.getByTestId('imported-rule');
  await expect(carried).toContainText(
    `Carries a threshold of ${printed} (false alarm 1, missed case 10)`,
  );
  await expect(carried).toContainText('Carries a quantile for a 90 % target');
  await expect(page.getByTestId('imported-rule-legacy')).toHaveCount(0);

  await page.getByTestId('imported-score-input').setInputFiles(batchPath);
  const again = page.getByTestId('imported-result');
  await expect(again).toBeVisible({ timeout: 30000 });
  await expect(again.getByTestId('decision-rule-threshold')).toHaveAttribute(
    'data-changed',
    changed ?? '',
  );
  download = page.waitForEvent('download');
  await again.getByRole('button', { name: 'Download the predictions (CSV)' }).click();
  const againCsv = testInfo.outputPath('again.csv');
  await (await download).saveAs(againCsv);

  // Row for row, the same answers on both sides.
  const before = readFileSync(liveCsv, 'utf8');
  const after = readFileSync(againCsv, 'utf8');
  for (const name of ['predicted', 'threshold_decision', 'prediction_set', 'set_size']) {
    expect(column(after, name), name).toEqual(column(before, name));
  }
  const decided = column(before, 'threshold_decision');
  const raw = column(before, 'predicted');
  expect(String(decided.filter((value, row) => value !== raw[row]).length)).toBe(changed);

  // An export written before format 6 loads, and says what it lacks.
  const older = { ...exported, formatVersion: 5 } as Record<string, unknown>;
  delete older.decisionRule;
  const olderPath = testInfo.outputPath('older.json');
  writeFileSync(olderPath, JSON.stringify(older));
  await page
    .getByTestId('import-model-panel')
    .getByRole('button', { name: 'Remove the imported model' })
    .click();
  await expect(page.getByTestId('imported-manifest')).toHaveCount(0);
  await page.getByTestId('import-model-input').setInputFiles(olderPath);
  await expect(page.getByTestId('imported-rule-legacy')).toContainText(
    'carries no threshold and no quantile',
  );
  await expect(page.getByTestId('imported-rule')).toHaveCount(0);
});
