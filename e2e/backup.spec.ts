import { expect, test, type Page } from '@playwright/test';

test.use({ locale: 'en-US' });

async function train(page: Page, button: 'train-button' | 'train-again') {
  await page.getByTestId(button).click();
  await expect(page.getByTestId('train-again')).toBeVisible({ timeout: 60000 });
}

/** Trains iris with its dataset kept, and waits for the run to reach the history. */
async function trainIrisKept(page: Page) {
  await page.goto('/ml?demo=iris&target=species');
  await expect(page.getByTestId('train-button')).toBeVisible({ timeout: 30000 });
  await page.getByTestId('dataset-keep').click();
  await expect(page.getByTestId('dataset-kept')).toBeVisible();
  await train(page, 'train-button');
  await expect(
    page.getByTestId('runs-history').getByRole('link', { name: 'iris · species' }),
  ).toHaveCount(1, { timeout: 15000 });
}

async function downloadBackup(page: Page, path: string) {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('backup-download').click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^labml-backup-\d{4}-\d{2}-\d{2}\.json$/);
  await download.saveAs(path);
}

test('iris: a backup brings the history, the dataset and the ledger to another browser', async ({
  page,
  browser,
}, testInfo) => {
  await trainIrisKept(page);
  // A second configuration on the same test rows: the ledger now holds two readings.
  await page
    .getByTestId('column-card-sepal_width')
    .getByRole('button', { name: 'Exclude' })
    .click();
  await train(page, 'train-button');
  await expect(page.getByTestId('ledger-reads')).toHaveText('2 distinct runs scored');
  await expect(
    page.getByTestId('runs-history').getByRole('link', { name: 'iris · species' }),
  ).toHaveCount(2, { timeout: 15000 });

  const panel = page.getByTestId('backup-panel');
  await expect(panel.getByTestId('backup-holds')).toHaveText(
    'The file will hold 2 runs and 2 ledger readings.',
  );
  await expect(panel.getByTestId('backup-include-datasets')).toBeChecked();
  await expect(panel.getByTestId('backup-datasets-note')).toContainText('contain the data itself');

  const file = testInfo.outputPath('backup.json');
  await downloadBackup(page, file);
  await expect(panel.getByTestId('backup-written')).toContainText(
    'Backup written: 2 runs, 1 dataset, 2 ledger readings',
  );

  // Another browser profile: nothing of the first one is there.
  const context = await browser.newContext({ locale: 'en-US' });
  const other = await context.newPage();
  await other.goto('/ml');
  const history = other.getByTestId('runs-history');
  await expect(history).toContainText('No runs yet');
  await expect(other.getByTestId('backup-download')).toBeDisabled();

  await other.getByTestId('backup-file').setInputFiles(file);
  await expect(other.getByTestId('backup-report-runs')).toHaveText(
    'Runs: 2 added, 0 already here.',
  );
  await expect(other.getByTestId('backup-report-datasets')).toHaveText(
    'Datasets: 1 added, 0 already here, 0 refused.',
  );
  await expect(other.getByTestId('backup-report-ledger')).toHaveText(
    'Ledger readings: 2 added, 0 already here.',
  );
  await expect(other.getByTestId('backup-report-unlinked')).toHaveCount(0);

  // The history and the kept dataset are back, live, without a reload.
  await expect(history.getByRole('link', { name: 'iris · species' })).toHaveCount(2);
  await expect(other.getByTestId('saved-datasets')).toContainText('iris.csv');

  // The same file a second time changes nothing, and says so.
  await other.getByTestId('backup-file').setInputFiles(file);
  await expect(other.getByTestId('backup-report-runs')).toHaveText(
    'Runs: 0 added, 2 already here.',
  );
  await expect(other.getByTestId('backup-report-nothing')).toBeVisible();
  await expect(history.getByRole('link', { name: 'iris · species' })).toHaveCount(2);

  // A restored run still knows its data: the link points at the new local copy.
  await history.getByRole('link', { name: 'iris · species' }).first().click();
  await expect(other.getByTestId('run-ledger')).toContainText('distinct configuration no. 2');
  await other.getByTestId('run-reopen-dataset').click();
  await expect(other.getByText('150 rows · 5 columns')).toBeVisible();

  // The ledger came back worn as it was: this test set has two readings, not none.
  await other.selectOption('#target-select', 'species');
  await train(other, 'train-button');
  await expect(other.getByTestId('ledger-reads')).toHaveText('2 distinct runs scored');
  await context.close();
});

test('iris: a backup written without the datasets restores the runs and says what is missing', async ({
  page,
  browser,
}, testInfo) => {
  await trainIrisKept(page);
  await page.getByTestId('backup-include-datasets').uncheck();
  await expect(page.getByTestId('backup-datasets-note')).toContainText(
    'without the link to their data',
  );
  const file = testInfo.outputPath('backup-figures.json');
  await downloadBackup(page, file);
  await expect(page.getByTestId('backup-written')).toContainText('1 run, 0 datasets');

  const context = await browser.newContext({ locale: 'en-US' });
  const other = await context.newPage();
  await other.goto('/ml');
  await other.getByTestId('backup-file').setInputFiles(file);
  await expect(other.getByTestId('backup-report-datasets')).toHaveText(
    'Datasets: the file was written without them.',
  );
  await expect(other.getByTestId('backup-report-unlinked')).toContainText(
    '1 run came back without the link to its data',
  );
  await expect(other.getByTestId('saved-datasets')).toHaveCount(0);
  await other.getByTestId('runs-history').getByRole('link', { name: 'iris · species' }).click();
  await expect(other.getByTestId('run-reopen-dataset')).toHaveCount(0);
  await context.close();
});

test('a file that is not a backup is refused by name and nothing is written', async ({ page }) => {
  await page.goto('/ml');
  await expect(page.getByTestId('runs-history')).toContainText('No runs yet');
  const refused = page.getByTestId('backup-refused');

  await page.getByTestId('backup-file').setInputFiles({
    name: 'iris.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('sepal,petal\n1,2\n'),
  });
  await expect(refused).toHaveAttribute('data-code', 'backup-not-json');

  await page.getByTestId('backup-file').setInputFiles({
    name: 'model.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify({ formatVersion: 6, kind: 'gbdt' })),
  });
  await expect(refused).toHaveAttribute('data-code', 'backup-not-a-backup');

  // One good run and one broken: the good one is not restored either.
  const good = {
    name: 'x',
    createdAt: 1,
    seed: 42,
    target: 't',
    taskType: 'classification',
    dataset: { name: 'f.csv', rowCount: 10, columnCount: 2 },
    summary: {},
    insights: {},
    results: [],
  };
  await page.getByTestId('backup-file').setInputFiles({
    name: 'half.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({
        format: 'labml-backup/1',
        runs: [good, { name: 'broken' }],
        ledger: [],
        datasets: null,
      }),
    ),
  });
  await expect(refused).toHaveAttribute('data-code', 'backup-bad-entry');
  await expect(refused).toContainText('runs:2');
  await expect(page.getByTestId('runs-history')).toContainText('No runs yet');
});

test('the storage promise of the browser is shown, and asked for on a click only', async ({
  page,
}) => {
  await page.goto('/ml');
  const state = page.getByTestId('storage-state');
  await expect(state).toHaveAttribute('data-state', /^(persistent|best-effort)$/);
  // Whatever this browser answers, the panel shows that answer and not a hope.
  if ((await state.getAttribute('data-state')) === 'best-effort') {
    await expect(page.getByTestId('storage-answer')).toHaveCount(0);
    await page.getByTestId('storage-ask').click();
    await expect(page.getByTestId('storage-answer')).toHaveAttribute(
      'data-answer',
      /^(granted|declined)$/,
    );
    await expect(page.getByTestId('storage-ask')).toHaveCount(0);
  }
});
