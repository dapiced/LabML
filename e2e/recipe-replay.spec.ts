import { expect, test } from '@playwright/test';

// V78: a recipe carries the values it was fitted on, and a replay uses them.
// Six passengers, all old, one with no age: read on its own, this batch would
// fill the blank with its own median (64). Replayed, it gets titanic's: 28.25, the
// median of the file once its duplicate rows are gone.
const BATCH = [
  'survived,pclass,sex,age,sibsp,parch,fare,embarked,class,who,adult_male,deck,embark_town,alive,alone',
  '0,1,male,61,0,0,30.5,S,First,man,True,C,Southampton,no,True',
  '0,1,male,62,0,0,26.55,S,First,man,True,,Southampton,no,True',
  '0,3,male,,0,0,7.75,Q,Third,man,True,,Queenstown,no,True',
  '1,1,female,64,1,0,77.9,S,First,woman,False,D,Southampton,yes,False',
  '0,2,male,70,0,0,10.5,S,Second,man,True,,Southampton,no,True',
  '0,1,male,71,0,0,34.65,C,First,man,True,A,Cherbourg,no,True',
].join('\n');

test('an imported recipe replays the values of the file it was fitted on', async ({ page }) => {
  await page.goto('/data');
  await page.getByRole('button', { name: /titanic\.csv/ }).click();
  await expect(page.getByTestId('recipe-result')).toBeVisible();

  // Clamping is announced per column before the hand-off: the Studio does not
  // know that `fare` may be the column someone predicts.
  await page.getByRole('checkbox', { name: /outliers/i }).check();
  await expect(page.getByTestId('export-notice')).toContainText('fare (102)');
  await page.getByRole('checkbox', { name: /outliers/i }).uncheck();
  await expect(page.getByTestId('export-notice')).toHaveCount(0);

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download the recipe (JSON)' }).click();
  const recipePath = await (await download).path();

  // A fresh page, and the small batch instead of the file.
  await page.goto('/data');
  await page.getByTestId('data-file-input').setInputFiles({
    name: 'batch.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(BATCH),
  });
  await expect(page.getByTestId('recipe-result')).toContainText('6 rows');
  const age = page.getByTestId('data-preview').locator('tbody tr').nth(2).locator('td').nth(3);
  await expect(age).toHaveText('64');

  await page.getByTestId('recipe-input').setInputFiles(recipePath!);
  await expect(page.getByTestId('recipe-imported')).toContainText('titanic.csv');
  const replay = page.getByTestId('recipe-replay');
  await expect(replay).toContainText('values of titanic.csv (891 rows)');
  await expect(replay).toContainText('cleaned with a frozen value');
  await expect(age).toHaveText('28.25');
});
