/**
 * The trees must come out identical, not merely as good: these tests compare
 * whole exported models, with ml-cart as published and with the repeated
 * candidates dropped.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { DecisionTreeClassifier, DecisionTreeRegression } from 'ml-cart';
import { RandomForestClassifier, RandomForestRegression } from 'ml-random-forest';
import { mulberry32 } from '@/features/ml/train/random';
import { skipRepeatedSplits, withoutRepeats } from '@/features/ml/train/tree-splits';

interface Splitter {
  featureSplit(x: number[], y: number[]): number[];
}

/** Mostly zeros, like the word columns of a text: 80 rows, 12 columns. */
function sparseRows() {
  const rng = mulberry32(42);
  const X = Array.from({ length: 80 }, () =>
    Array.from({ length: 12 }, () => (rng() < 0.15 ? Math.round(rng() * 1000) / 1000 : 0)),
  );
  const amount = X.map((row) => row[0] * 3 - row[1] * 2 + row[2] + rng() * 0.2);
  return { X, amount, label: amount.map((v) => (v > 0.15 ? 1 : 0)) };
}

const { X, amount, label } = sparseRows();

const MODELS = {
  'classification tree': () => {
    const model = new DecisionTreeClassifier({ gainFunction: 'gini', maxDepth: 10 });
    model.train(X, label);
    return model;
  },
  'regression tree': () => {
    const model = new DecisionTreeRegression({ gainFunction: 'regression', maxDepth: 10 });
    model.train(X, amount);
    return model;
  },
  'classification forest': () => {
    const model = new RandomForestClassifier({ nEstimators: 20, seed: 42, useSampleBagging: true });
    model.train(X, label);
    return model;
  },
  'regression forest': () => {
    const model = new RandomForestRegression({ nEstimators: 20, seed: 42, useSampleBagging: true });
    model.train(X, amount);
    return model;
  },
};

/** The candidates a trained tree lists for one column of repeated zeros. */
function candidates(): number[] {
  const tree = new DecisionTreeClassifier();
  tree.train(X, label);
  return (tree.root as Splitter).featureSplit([0, 0, 0, 0, 1], [0, 1, 0, 1, 0]);
}

describe('repeated splits in ml-cart', () => {
  let undo = () => {};
  afterEach(() => {
    undo();
    undo = () => {};
  });

  it('keeps the first of each run of equal candidates', () => {
    expect(withoutRepeats([0, 0, 0, 0.5, 0.5, 2])).toEqual([0, 0.5, 2]);
    expect(withoutRepeats([])).toEqual([]);
  });

  it('reaches the method inside the library, and gives it back', () => {
    // If the first line fails, ml-cart changed: check that it is still needed.
    expect(candidates()).toEqual([0, 0, 0, 0.5]);
    undo = skipRepeatedSplits();
    expect(candidates()).toEqual([0, 0.5]);
    undo();
    expect(candidates()).toEqual([0, 0, 0, 0.5]);
  });

  for (const [name, train] of Object.entries(MODELS)) {
    it(`gives the same ${name}, node for node`, () => {
      const published = JSON.stringify(train());
      undo = skipRepeatedSplits();
      expect(JSON.stringify(train())).toBe(published);
    });
  }

  it('is on as soon as the zoo is loaded', async () => {
    await import('@/features/ml/train/models');
    expect(candidates()).toEqual([0, 0.5]);
  });
});
