import { describe, expect, it } from 'vitest';
import { bestThresholdByCost } from '@/features/ml/train/threshold';
import {
  analyzeThresholds,
  suggestThreshold,
  theoreticalThreshold,
  thresholdCertainty,
} from '@/features/ml/train/threshold-analysis';
import type { TrainedModel } from '@/features/ml/train/models';
import type { TrainArtifacts } from '@/features/ml/train/trainer';

// V53: the cost-optimal threshold is a choice, and a choice made on the test
// set is no longer measured by it. The suggestion comes from validation; the
// test pairs only ever grade it.

/** A model whose "features" are already the probability of the positive class. */
const echo = {
  predict: (x: number[][]) => x.map((row) => (row[0] >= 0.5 ? 1 : 0)),
  predictProba: (x: number[][]) => x.map((row) => [1 - row[0], row[0]]),
} as unknown as TrainedModel;

function artifacts(
  validation: [number, number][],
  test: [number, number][],
  classes = ['no', 'yes'],
): TrainArtifacts {
  return {
    models: new Map([['gbdt', echo]]),
    pipeline: {} as TrainArtifacts['pipeline'],
    validationX: validation.map(([p]) => [p]),
    validationY: validation.map(([, y]) => y),
    testX: test.map(([p]) => [p]),
    testY: test.map(([, y]) => y),
    testIndices: test.map((_, i) => i),
    classes,
    isClassification: true,
    seed: 42,
  };
}

// Validation separates cleanly at 0.6; the test set happens to separate at 0.3.
const VALIDATION: [number, number][] = [
  [0.1, 0],
  [0.2, 0],
  [0.4, 0],
  [0.55, 0],
  [0.6, 1],
  [0.8, 1],
  [0.9, 1],
];
const TEST: [number, number][] = [
  [0.05, 0],
  [0.15, 0],
  [0.25, 0],
  [0.3, 1],
  [0.45, 1],
  [0.7, 1],
  [0.95, 1],
];

describe('threshold suggestion (V53)', () => {
  it('carries the validation pairs beside the test pairs', () => {
    const analysis = analyzeThresholds(artifacts(VALIDATION, TEST), 'gbdt')!;
    expect(analysis.pairs).toEqual(TEST);
    expect(analysis.validationPairs).toEqual(VALIDATION);
  });

  it('picks the cut on validation, not on the pairs that grade it', () => {
    const analysis = analyzeThresholds(artifacts(VALIDATION, TEST), 'gbdt')!;
    const onTest = bestThresholdByCost(
      TEST.map(([, y]) => y),
      TEST.map(([p]) => p),
      1,
      1,
    );
    // The test-optimal cut is the one the panel used to offer.
    expect(onTest.threshold).toBeCloseTo(0.3, 10);
    expect(suggestThreshold(analysis, 1, 1)).toBeCloseTo(0.6, 10);
  });

  it('follows the cost matrix', () => {
    const analysis = analyzeThresholds(artifacts(VALIDATION, TEST), 'gbdt')!;
    const noisy: [number, number][] = [...VALIDATION, [0.3, 1]];
    const withMiss = analyzeThresholds(artifacts(noisy, TEST), 'gbdt')!;
    // A missed case priced 10× pulls the cut down to catch the stray positive.
    expect(suggestThreshold(withMiss, 1, 10)).toBeCloseTo(0.3, 10);
    expect(suggestThreshold(withMiss, 10, 1)).toBeCloseTo(0.6, 10);
    expect(suggestThreshold(analysis, 1, 10)).toBeCloseTo(0.6, 10);
  });

  it('refuses to suggest without a validation split', () => {
    const analysis = analyzeThresholds(artifacts([], TEST), 'gbdt')!;
    expect(analysis.validationPairs).toBeUndefined();
    expect(suggestThreshold(analysis, 1, 1)).toBeNull();
  });

  it('refuses to suggest when validation holds a single class', () => {
    const onlyNegatives: [number, number][] = [
      [0.1, 0],
      [0.7, 0],
    ];
    const analysis = analyzeThresholds(artifacts(onlyNegatives, TEST), 'gbdt')!;
    expect(suggestThreshold(analysis, 1, 1)).toBeNull();
  });

  it('binarises the validation labels one-vs-rest on a multiclass run', () => {
    const three = {
      predict: (x: number[][]) => x.map(() => 0),
      predictProba: (x: number[][]) => x.map((row) => [row[0], row[1], 1 - row[0] - row[1]]),
    } as unknown as TrainedModel;
    const art = artifacts([], [], ['a', 'b', 'c']);
    art.models = new Map([['gbdt', three]]);
    art.validationX = [
      [0.8, 0.1],
      [0.2, 0.7],
      [0.1, 0.2],
    ];
    art.validationY = [0, 1, 2];
    art.testX = art.validationX;
    art.testY = [0, 1, 2];
    const analysis = analyzeThresholds(art, 'gbdt', 1)!;
    expect(analysis.validationPairs).toEqual([
      [0.1, 0],
      [0.7, 1],
      [0.2, 0],
    ]);
  });
});

// V79: a suggested threshold says how sure it is, and the costs imply one too.
describe('threshold certainty (V79)', () => {
  const analysisOf = (validation: [number, number][]) =>
    analyzeThresholds(artifacts(validation, TEST), 'gbdt')!;

  /** A model that knows: positives near 0.9, negatives near 0.1, with `n` rows. */
  const separated = (n: number): [number, number][] =>
    Array.from({ length: n }, (_, i) => {
      const positive = i % 3 === 0;
      const jitter = ((i * 37) % 20) / 100;
      return [positive ? 0.45 - jitter / 2 : 0.05 + jitter / 2, positive ? 1 : 0];
    });

  it('reads the theoretical threshold off the two costs', () => {
    expect(theoreticalThreshold(1, 5)).toBeCloseTo(1 / 6, 10);
    expect(theoreticalThreshold(5, 1)).toBeCloseTo(5 / 6, 10);
    expect(theoreticalThreshold(1, 1)).toBe(0.5);
    // Every cut costs the same when nothing costs anything.
    expect(theoreticalThreshold(0, 0)).toBeNull();
    expect(theoreticalThreshold(Number.NaN, 1)).toBeNull();
  });

  it('is the same on every call: the resampling is seeded', () => {
    const analysis = analysisOf(separated(120));
    expect(thresholdCertainty(analysis, 1, 5)).toEqual(thresholdCertainty(analysis, 1, 5));
  });

  it('says « pays » when every resample saves', () => {
    // Every positive sits under 0.5: the model's own answer misses them all,
    // and a cut near 1/6 catches them for a handful of false alarms.
    const certainty = thresholdCertainty(analysisOf(separated(300)), 1, 5)!;
    expect(certainty.rows).toBe(300);
    expect(certainty.resamples).toBe(200);
    expect(certainty.theoretical?.verdict).toBe('pays');
    expect(certainty.theoretical!.low).toBeGreaterThan(0);
    expect(certainty.suggested?.verdict).toBe('pays');
    expect(certainty.suggested!.rangeLow!).toBeLessThanOrEqual(certainty.suggested!.rangeHigh!);
    expect(certainty.suggested!.rangeHigh!).toBeLessThan(0.5);
    // V83: every resample picked a cut, none preferred to flag nothing.
    expect(certainty.suggested!.noAlarmResamples).toBe(0);
    expect(certainty.suggested!.pickedResamples).toBe(200);
  });

  it('says « cannot tell » on a handful of rows, and never anything else', () => {
    const certainty = thresholdCertainty(analysisOf(VALIDATION), 1, 5)!;
    expect(certainty.suggested?.verdict).toBe('cannot-tell');
    // A cut that loses on every resample is not announced as a loss either.
    const losing: [number, number][] = Array.from({ length: 200 }, (_, i) => [
      i % 2 === 0 ? 0.3 : 0.7,
      i % 2 === 0 ? 0 : 1,
    ]);
    const lost = thresholdCertainty(analysisOf(losing), 1, 5)!;
    expect(lost.theoretical!.high).toBeLessThan(0);
    expect(lost.theoretical!.verdict).toBe('cannot-tell');
  });

  it('gives the theoretical cut no interval to lean on when both costs are zero', () => {
    expect(thresholdCertainty(analysisOf(separated(60)), 0, 0)?.theoretical).toBeNull();
  });

  it('refuses where the suggestion refuses: no validation, or one class in it', () => {
    expect(thresholdCertainty(analysisOf([]), 1, 5)).toBeNull();
    const oneClass: [number, number][] = [
      [0.2, 0],
      [0.7, 0],
    ];
    expect(thresholdCertainty(analysisOf(oneClass), 1, 5)).toBeNull();
  });

  it('resamples less on a large validation, and says how many times', () => {
    const certainty = thresholdCertainty(analysisOf(separated(8000)), 1, 5)!;
    expect(certainty.resamples).toBe(50);
  });
});

// V83: « flag nothing » is a decision of its own. It used to come back as the
// threshold 1, which flags every row whose probability is exactly 1.
describe('flagging nothing (V83)', () => {
  const analysisOf = (validation: [number, number][]) =>
    analyzeThresholds(artifacts(validation, TEST), 'gbdt')!;

  /**
   * A saturated model, the kind k-nearest neighbours and naive Bayes give: a
   * third of the rows sit at exactly 1, and most of those are negatives.
   */
  const saturated: [number, number][] = Array.from({ length: 120 }, (_, i) => {
    if (i % 3 === 0) return [1, i % 12 === 0 ? 1 : 0];
    return [0.1 + ((i * 7) % 10) / 100, i % 10 === 1 ? 1 : 0];
  });

  it('says « no-alarm » rather than a threshold of 1', () => {
    // A false alarm at 100 against a missed case at 1: flagging the rows at 1
    // costs 30 false alarms, flagging nothing a handful of missed cases.
    expect(suggestThreshold(analysisOf(saturated), 100, 1)).toBe('no-alarm');
    // The same rows with a missed case priced high: a real cut again.
    expect(typeof suggestThreshold(analysisOf(saturated), 1, 100)).toBe('number');
  });

  it('keeps a cut of exactly 1 when flagging the surest rows is best', () => {
    const sure: [number, number][] = [
      [1, 1],
      [1, 1],
      [0.6, 0],
      [0.4, 0],
      [0.2, 1],
    ];
    expect(suggestThreshold(analysisOf(sure), 5, 1)).toBe(1);
  });

  it('prices « flag nothing » out of bag as no alarm, not as a cut at 1', () => {
    const certainty = thresholdCertainty(analysisOf(saturated), 100, 1)!;
    const suggested = certainty.suggested!;
    expect(suggested.pickedResamples).toBe(200);
    expect(suggested.noAlarmResamples).toBe(200);
    // No resample picked a cut: there is no range to show.
    expect(suggested.rangeLow).toBeNull();
    expect(suggested.rangeHigh).toBeNull();
    // The model's own answer flags the 40 rows at 1, 30 of them wrongly:
    // flagging nothing saves about (30 × 100 − 10 × 1) / 120 per row. Read as
    // a cut at 1, the same rows stayed flagged and the saving was 0 [0, 0].
    expect(suggested.saving).toBeGreaterThan(15);
    expect(suggested.low).toBeGreaterThan(0);
    expect(suggested.verdict).toBe('pays');
  });

  it('counts the resamples that preferred to flag nothing beside the others', () => {
    // Costs near the tipping point: some resamples pick a cut, some do not.
    const mixed: [number, number][] = Array.from({ length: 60 }, (_, i) => [
      i % 4 === 0 ? 0.8 : 0.2,
      i % 8 === 0 || i % 15 === 1 ? 1 : 0,
    ]);
    const suggested = thresholdCertainty(analysisOf(mixed), 1, 1)!.suggested!;
    expect(suggested.noAlarmResamples).toBeGreaterThan(0);
    expect(suggested.noAlarmResamples).toBeLessThan(suggested.pickedResamples);
    expect(suggested.rangeLow).not.toBeNull();
  });
});
