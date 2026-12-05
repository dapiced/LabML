import { describe, expect, it } from 'vitest';
import {
  accuracy,
  brierScore,
  expectedCalibrationError,
  logLoss,
  macroPrf,
  mae,
  r2,
  rmse,
  rocAuc,
} from '@/features/ml/train/metrics';
import { calibrationCurve } from '@/features/ml/train/threshold';

describe('classification metrics', () => {
  it('accuracy counts exact matches', () => {
    expect(accuracy([0, 1, 1, 0], [0, 1, 0, 0])).toBe(0.75);
  });

  it('macro precision/recall/F1 on a hand-computed case', () => {
    // class 0: P=0.5 R=0.5 F1=0.5 · class 1: P=2/3 R=2/3 F1=2/3 → macro 7/12
    const { precision, recall, f1 } = macroPrf([0, 0, 1, 1, 1], [0, 1, 1, 1, 0], 2);
    expect(precision).toBeCloseTo(7 / 12, 10);
    expect(recall).toBeCloseTo(7 / 12, 10);
    expect(f1).toBeCloseTo(7 / 12, 10);
  });

  it('log-loss matches the hand-computed cross-entropy', () => {
    const value = logLoss(
      [0, 1],
      [
        [0.8, 0.2],
        [0.3, 0.7],
      ],
    );
    expect(value).toBeCloseTo(-(Math.log(0.8) + Math.log(0.7)) / 2, 12);
  });

  it('ROC-AUC matches the classic reference case', () => {
    // Same example as scikit-learn's roc_auc_score docstring: 0.75.
    expect(rocAuc([0, 0, 1, 1], [0.1, 0.4, 0.35, 0.8])).toBeCloseTo(0.75, 12);
    expect(rocAuc([0, 0, 1, 1], [0.1, 0.2, 0.8, 0.9])).toBe(1);
    expect(rocAuc([0, 1, 0, 1], [0.5, 0.5, 0.5, 0.5])).toBeCloseTo(0.5, 12);
    expect(rocAuc([0, 0], [0.1, 0.2])).toBeNull();
  });
});

describe('quality of the probabilities (V73)', () => {
  const y = [1, 0, 1, 0];
  const perfect = y.map((c) => (c === 1 ? [0, 1] : [1, 0]));
  const inverted = y.map((c) => (c === 1 ? [1, 0] : [0, 1]));
  const constant = y.map(() => [0.5, 0.5]);

  it('Brier is 0 when certain and right, 1 when certain and wrong, 0.25 on a coin', () => {
    expect(brierScore(y, perfect)).toBe(0);
    expect(brierScore(y, inverted)).toBe(1);
    expect(brierScore(y, constant)).toBe(0.25);
    expect(brierScore([], [])).toBeNaN();
  });

  it("gives one model one Brier: on two classes it is the calibration curve's", () => {
    const positive = [0.9, 0.2, 0.6, 0.55];
    const probabilities = positive.map((p) => [1 - p, p]);
    expect(brierScore(y, probabilities)).toBeCloseTo(calibrationCurve(y, positive).brier, 12);
  });

  it('Brier on three classes is half the squared distance, by hand', () => {
    // Row 1: (0.7−1)² + 0.2² + 0.1² = 0.14 → 0.07. Row 2: 0.1² + 0.1² + (0.8−1)² = 0.06 → 0.03.
    const value = brierScore(
      [0, 2],
      [
        [0.7, 0.2, 0.1],
        [0.1, 0.1, 0.8],
      ],
    );
    expect(value).toBeCloseTo(0.05, 12);
  });

  it('calibration error is 0 when certain and right, 1 when certain and wrong', () => {
    expect(expectedCalibrationError(y, perfect)).toBe(0);
    expect(expectedCalibrationError(y, inverted)).toBe(1);
    expect(expectedCalibrationError([], [])).toBeNaN();
  });

  it('calibration error, by hand: one band at 80 % that is right 3 times in 4', () => {
    const rows = [
      [0.2, 0.8],
      [0.2, 0.8],
      [0.2, 0.8],
      [0.2, 0.8],
    ];
    expect(expectedCalibrationError([1, 1, 1, 0], rows)).toBeCloseTo(0.05, 12);
  });

  it('the trap: always announcing the base rate is perfectly calibrated and useless', () => {
    // Three rows in four are class 0, and the model says 75 % to every row.
    const truth = [0, 0, 0, 1, 0, 0, 0, 1];
    const baseRate = truth.map(() => [0.75, 0.25]);
    expect(expectedCalibrationError(truth, baseRate)).toBeCloseTo(0, 12);
    // The proper scores are not fooled: a model that tells the rows apart wins.
    const sharp = truth.map((c) => (c === 1 ? [0.2, 0.8] : [0.9, 0.1]));
    expect(brierScore(truth, sharp)).toBeLessThan(brierScore(truth, baseRate));
    expect(logLoss(truth, sharp)).toBeLessThan(logLoss(truth, baseRate));
    expect(expectedCalibrationError(truth, sharp)).toBeGreaterThan(0);
  });
});

describe('regression metrics', () => {
  it('rmse, mae and r2 on a hand-computed case', () => {
    expect(rmse([1, 2, 3], [2, 2, 2])).toBeCloseTo(Math.sqrt(2 / 3), 12);
    expect(mae([1, 2, 3], [2, 2, 2])).toBeCloseTo(2 / 3, 12);
    // Predicting the mean gives exactly R² = 0; a perfect fit gives 1.
    expect(r2([1, 2, 3], [2, 2, 2])).toBeCloseTo(0, 12);
    expect(r2([1, 2, 3], [1, 2, 3])).toBe(1);
  });
});
