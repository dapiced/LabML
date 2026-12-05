// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { activeDecisionRule } from '@/features/ml/lab-store';
import type { LabState } from '@/features/ml/store/state';
import type { ConformalAnalysis } from '@/features/ml/train/conformal-analysis';
import type { ThresholdAnalysis } from '@/features/ml/train/threshold-analysis';

type RuleState = Parameters<typeof activeDecisionRule>[0];

const threshold = (over: Partial<ThresholdAnalysis> = {}) =>
  ({ model: 'gbdt', positiveClass: 'fraud', pairs: [], ...over }) as unknown as ThresholdAnalysis;

const conformal: ConformalAnalysis = {
  model: 'gbdt',
  alpha: 0.1,
  isClassification: true,
  testRows: 96,
  calibrationRows: 48,
  qHat: 0.6,
  coverage: 0.917,
  coverageLo: 0.84,
  coverageHi: 0.96,
};

const state = (over: Partial<RuleState> = {}): RuleState => ({
  insights: { model: 'gbdt' } as LabState['insights'],
  thresholdAnalysis: threshold(),
  thresholdChoice: { threshold: 0.5, costFp: 1, costFn: 1 },
  conformalAnalysis: conformal,
  conformalAlpha: 0.1,
  conformalApplied: false,
  ...over,
});

describe('activeDecisionRule (V75)', () => {
  it('is no rule at all with the defaults, though the conformal analysis ran', () => {
    expect(activeDecisionRule(state())).toBeUndefined();
    expect(activeDecisionRule(state({ insights: null }))).toBeUndefined();
  });

  it('takes the threshold once it leaves 0.5, with the costs beside it', () => {
    const choice = { threshold: 0.3, costFp: 1, costFn: 5 };
    expect(activeDecisionRule(state({ thresholdChoice: choice }))).toEqual({ threshold: choice });
  });

  it('never sends a one-against-the-rest threshold: the multiclass policy owns that', () => {
    const choice = { threshold: 0.3, costFp: 1, costFn: 5 };
    const oneVsRest = threshold({ oneVsRest: { classIndex: 1, classes: ['a', 'b', 'c'] } });
    expect(
      activeDecisionRule(state({ thresholdChoice: choice, thresholdAnalysis: oneVsRest })),
    ).toBeUndefined();
  });

  it('drops a threshold analysed for another model', () => {
    const choice = { threshold: 0.3, costFp: 1, costFn: 5 };
    expect(
      activeDecisionRule(
        state({ thresholdChoice: choice, thresholdAnalysis: threshold({ model: 'logistic' }) }),
      ),
    ).toBeUndefined();
  });

  it('takes the quantile only once asked, with where it was measured', () => {
    expect(activeDecisionRule(state({ conformalApplied: true }))).toEqual({
      conformal: { alpha: 0.1, qHat: 0.6, calibrationRows: 48, testRows: 96, coverage: 0.917 },
    });
  });

  it('does not apply a refusal, another model’s quantile, or one at a level being replaced', () => {
    const refusal = {
      model: 'gbdt',
      alpha: 0.05,
      refused: 'calibration-too-small',
      needed: 19,
      available: 12,
    } as const;
    for (const over of [
      { conformalAnalysis: refusal },
      { conformalAnalysis: { ...conformal, model: 'logistic' as const } },
      { conformalAlpha: 0.2 },
      { conformalAnalysis: null },
    ]) {
      expect(activeDecisionRule(state({ conformalApplied: true, ...over }))).toBeUndefined();
    }
  });
});
