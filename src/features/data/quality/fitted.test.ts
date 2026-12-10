import { describe, expect, it } from 'vitest';
import { applyRecipe } from './clean';
import type { Cell } from '@/features/ml/data/types';
import { DEFAULT_RECIPE, parseRecipeFile, type RecipeOptions } from './types';

/**
 * V78: a recipe is fitted once and replayed as it was fitted. These tests hold
 * the contract on a small file; the figures on the demos are in PLAN.md.
 */
const RECIPE: RecipeOptions = {
  ...DEFAULT_RECIPE,
  trimWhitespace: true,
  mergeVariants: true,
  dropDuplicates: false,
  dropStructural: true,
  missing: 'impute',
  clipOutliers: true,
  dropAnomalies: false,
  deriveDates: false,
};

/** Forty rows: ages 20..59 with two blanks, a city spelled three ways, a constant column. */
function reference(): { header: string[]; columns: Cell[][] } {
  const age: Cell[] = Array.from({ length: 40 }, (_, i) => String(20 + i));
  age[3] = null;
  age[17] = null;
  const city: Cell[] = Array.from({ length: 40 }, (_, i) => (i % 2 === 0 ? 'Paris' : 'Lyon'));
  city[4] = 'paris';
  city[6] = 'PARIS';
  const country: Cell[] = Array.from({ length: 40 }, () => 'FR');
  const spend: Cell[] = Array.from({ length: 40 }, (_, i) => String(100 + i));
  spend[39] = '9000';
  return { header: ['age', 'city', 'country', 'spend'], columns: [age, city, country, spend] };
}

/** Four rows a batch could hold: old people, one class of city, a blank and a huge spend. */
function batch(): { header: string[]; columns: Cell[][] } {
  return {
    header: ['age', 'city', 'country', 'spend'],
    columns: [
      ['81', null, '85', '90'],
      ['paris', 'paris', 'paris', 'paris'],
      ['FR', 'FR', 'FR', 'FR'],
      ['120', '130', '50000', '110'],
    ],
  };
}

describe('a recipe fitted once and replayed (V78)', () => {
  it('returns what it learned: the fill, the fences, the spelling kept, the columns dropped', () => {
    const { header, columns } = reference();
    const { fitted, stats } = applyRecipe(header, columns, RECIPE, undefined, 'people.csv');
    expect(fitted.source).toBe('people.csv');
    expect(fitted.rows).toBe(40);
    expect(fitted.droppedColumns).toEqual(['country']);
    expect(fitted.columns.age.fill).toBe('40.5');
    expect(fitted.columns.age.fillStrategy).toBe('median');
    expect(fitted.columns.age.type).toBe('numeric');
    expect(fitted.columns.city.spellings).toEqual({ paris: 'Paris' });
    expect(fitted.columns.spend.fences).not.toBeNull();
    // A fill is fitted even where nothing is blank, for the batch that has one.
    expect(fitted.columns.spend.fill).toBe('119.5');
    expect(stats.replay).toBeUndefined();
    expect(stats.clippedByColumn).toEqual({ spend: 1 });
  });

  it('replayed on the reference itself, changes nothing', () => {
    const { header, columns } = reference();
    const first = applyRecipe(header, columns, RECIPE);
    const again = applyRecipe(header, columns, RECIPE, first.fitted);
    expect(again.header).toEqual(first.header);
    expect(again.columns).toEqual(first.columns);
    expect(again.stats.replay?.refitted).toEqual([]);
  });

  it('on a batch, uses the values of the reference and not those of the batch', () => {
    const { fitted } = applyRecipe(reference().header, reference().columns, RECIPE);
    const frozen = applyRecipe(batch().header, batch().columns, RECIPE, fitted);
    const refit = applyRecipe(batch().header, batch().columns, RECIPE);

    // Refitted, the batch drops its two constant columns and fills with its own median.
    expect(refit.header).toEqual(['age', 'spend']);
    expect(refit.columns[0][1]).toBe('85');

    // Frozen: the schema of the reference, its median, its spelling, its fences.
    expect(frozen.header).toEqual(['age', 'city', 'spend']);
    expect(frozen.columns[0][1]).toBe('40.5');
    expect(frozen.columns[1]).toEqual(['Paris', 'Paris', 'Paris', 'Paris']);
    const high = fitted.columns.spend.fences?.high;
    expect(Number(frozen.columns[2][2])).toBe(high);
    expect(frozen.stats.replay).toEqual({
      source: '',
      rows: 40,
      frozen: ['city', 'age', 'spend'],
      refitted: [],
      anomaliesHere: false,
    });
  });

  it('a column the reference never had is fitted on the current file, and named', () => {
    const { fitted } = applyRecipe(reference().header, reference().columns, RECIPE);
    const { header, columns } = batch();
    const out = applyRecipe(
      [...header, 'score'],
      [...columns, ['1', null, '3', '5']],
      RECIPE,
      fitted,
    );
    expect(out.columns[out.header.indexOf('score')][1]).toBe('3');
    expect(out.stats.replay?.refitted).toEqual(['score']);
  });

  it('a column with no fences on the reference is not clamped on a batch that would find some', () => {
    const flat: Cell[] = Array.from({ length: 40 }, (_, i) => (i < 36 ? '0' : '1'));
    const { fitted } = applyRecipe(['n'], [flat], RECIPE);
    expect(fitted.columns.n.fences).toBeNull();
    const values: Cell[] = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '400'];
    expect(applyRecipe(['n'], [[...values]], RECIPE).stats.clippedCells).toBe(1);
    const out = applyRecipe(['n'], [[...values]], RECIPE, fitted);
    expect(out.stats.clippedCells).toBe(0);
    expect(out.columns[0]).toEqual(values);
  });

  it('a frozen fill answers the strategy that produced it, not another one', () => {
    const { fitted } = applyRecipe(reference().header, reference().columns, RECIPE);
    // Clamping off, or the frozen fences of `age` would clamp the value just filled.
    const mean = {
      ...RECIPE,
      clipOutliers: false,
      columns: { age: { missing: 'mean' as const } },
    };
    const out = applyRecipe(batch().header, batch().columns, mean, fitted);
    // (81 + 85 + 90) / 3: the mean of the batch, and the column says it was read here.
    expect(Number(out.columns[0][1])).toBeCloseTo(85.333333, 5);
    expect(out.stats.replay?.refitted).toEqual(['age']);

    // A typed constant is neither frozen nor fitted.
    const constant = {
      ...mean,
      columns: { age: { missing: 'constant' as const, constant: '0' } },
    };
    const typed = applyRecipe(batch().header, batch().columns, constant, fitted);
    expect(typed.columns[0][1]).toBe('0');
    expect(typed.stats.replay?.refitted).toEqual([]);
  });

  it('says that the anomalies of a replay are searched in the current file', () => {
    const { fitted } = applyRecipe(reference().header, reference().columns, RECIPE);
    const out = applyRecipe(
      batch().header,
      batch().columns,
      { ...RECIPE, dropAnomalies: true },
      fitted,
    );
    expect(out.stats.replay?.anomaliesHere).toBe(true);
  });

  it('survives the round trip through a recipe file', () => {
    const { header, columns } = reference();
    const { fitted } = applyRecipe(header, columns, RECIPE, undefined, 'people.csv');
    const parsed = parseRecipeFile(JSON.stringify({ options: RECIPE, fitted }));
    expect(parsed?.fitted).toEqual(fitted);
  });

  it('reads a recipe written before V78 as it always did: no fitted values', () => {
    expect(parseRecipeFile(JSON.stringify({ options: RECIPE }))?.fitted).toBeUndefined();
  });

  it('leaves out of the fitted values what it does not understand', () => {
    const parsed = parseRecipeFile(
      JSON.stringify({
        options: RECIPE,
        fitted: {
          source: 7,
          rows: 'many',
          droppedColumns: ['a', 3],
          columns: {
            a: { type: 'matrix', fill: 12, fences: { low: 9, high: 1 }, spellings: { x: 4 } },
            b: 'nope',
            c: { type: 'numeric', fill: null, fillStrategy: 'guess', fences: null },
          },
        },
      }),
    );
    expect(parsed?.fitted).toEqual({
      source: '',
      rows: 0,
      droppedColumns: ['a'],
      columns: { a: {}, c: { type: 'numeric', fill: null, fences: null } },
    });
  });
});
