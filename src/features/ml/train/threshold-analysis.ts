/**
 * Assembles the V16 imbalance bundle for one probabilistic model: the held-out
 * (probability, label) pairs plus the PR and calibration curves computed from
 * them. The UI re-derives threshold metrics locally from the pairs with the
 * pure functions — no worker round-trip per slider move.
 *
 * V36 opened the multiclass case V16 set aside. The generalisation that is
 * actually defensible is ONE-VS-REST: pick a class, score it against all the
 * others, and read the same curves. What it is NOT is a complete multiclass
 * decision rule — two classes can both clear their thresholds, and nothing
 * here says which wins. The panel states that rather than implying a rule it
 * does not provide.
 *
 * V53: the cost-optimal threshold is a choice, and the panel used to make it
 * on the very pairs that then graded it. Measured over ten seeds and the six
 * probabilistic models: the cost shown at that cut was 33 to 60 % below what a cut picked
 * on validation costs on test (fraud demo), 12 to 16 % on titanic. The bundle
 * now carries the validation pairs too, and `suggestThreshold` reads only
 * those: validation chooses, test measures, the rule V45 already follows for
 * multiclass decisions.
 */
import {
  NO_ALARM_CUT,
  bestThresholdByCost,
  calibrationCurve,
  prCurve,
  type CalibrationCurve,
  type PrCurve,
} from '@/features/ml/train/threshold';
import { mulberry32 } from '@/features/ml/train/random';
import type { TrainArtifacts } from '@/features/ml/train/trainer';
import type { ModelKey } from '@/features/ml/train/types';

export interface ThresholdAnalysis {
  model: ModelKey;
  /** The class whose probability is thresholded. */
  positiveClass: string;
  /** Test-set pairs: [probability of the positive class, actual 0/1]. */
  pairs: [number, number][];
  /**
   * V53: the same pairs on the validation split, the only ones a threshold
   * may be picked on. Absent when the run has no validation split.
   */
  validationPairs?: [number, number][];
  pr: PrCurve;
  calibration: CalibrationCurve;
  /**
   * V36: index of the analysed class, and the full class list, so the UI can
   * offer the choice. Present on multiclass runs; absent on binary, where
   * there is exactly one meaningful positive class.
   */
  oneVsRest?: { classIndex: number; classes: string[] };
}

export function analyzeThresholds(
  artifacts: TrainArtifacts,
  modelKey: ModelKey,
  /** V36: which class to read one-vs-rest. Ignored on binary runs. */
  focusClass?: number,
): ThresholdAnalysis | null {
  const model = artifacts.models.get(modelKey);
  if (!model?.predictProba) return null;
  if (!artifacts.isClassification || artifacts.classes.length < 2) return null;

  const multiclass = artifacts.classes.length > 2;
  // Binary keeps its historical reading: classes[1] is the positive class.
  const index = multiclass
    ? Math.min(Math.max(focusClass ?? 0, 0), artifacts.classes.length - 1)
    : 1;

  const binarise = (labels: number[]) =>
    multiclass ? labels.map((label) => (label === index ? 1 : 0)) : labels;

  const p = model.predictProba(artifacts.testX).map((row) => row[index] ?? 0);
  const y = binarise(artifacts.testY);

  const pr = prCurve(y, p);
  if (!pr) return null;

  const validationY = binarise(artifacts.validationY);
  const validationPairs: [number, number][] | null =
    artifacts.validationX.length > 0
      ? model.predictProba(artifacts.validationX).map((row, i) => [row[index] ?? 0, validationY[i]])
      : null;

  return {
    model: modelKey,
    positiveClass: artifacts.classes[index],
    pairs: y.map((label, i) => [p[i], label]),
    ...(validationPairs !== null && { validationPairs }),
    pr,
    calibration: calibrationCurve(y, p),
    ...(multiclass && { oneVsRest: { classIndex: index, classes: artifacts.classes } }),
  };
}

/**
 * V53: the threshold minimising the user's costs, picked on VALIDATION so the
 * test metrics shown beside it stay a measurement. Null is a refusal, not a
 * fallback: with no validation split, or one holding a single class, any cut
 * would have to come from the test pairs, and the panel then offers none.
 *
 * V83: « no-alarm » when flagging nothing costs least on validation. It used
 * to come back as the threshold 1, which flags every row whose probability is
 * exactly 1: another decision than the one picked (160 cases of 2,940 on the
 * demos). It is a state the panel says, not a number the slider can reach.
 */
export type ThresholdSuggestion = number | 'no-alarm' | null;

export function suggestThreshold(
  analysis: ThresholdAnalysis,
  costFp: number,
  costFn: number,
): ThresholdSuggestion {
  const pairs = analysis.validationPairs;
  if (!pairs || pairs.length === 0) return null;
  const y = pairs.map(([, label]) => label);
  const positives = y.reduce((a, v) => a + v, 0);
  if (positives === 0 || positives === y.length) return null;
  const p = pairs.map(([proba]) => proba);
  const best = bestThresholdByCost(y, p, costFp, costFn);
  return best.noAlarm ? 'no-alarm' : best.threshold;
}

/**
 * V79: the cut the costs alone imply. With calibrated probabilities, flagging
 * a row as soon as p ≥ costFp / (costFp + costFn) minimises the expected cost
 * (the Bayes rule), and nothing is picked on any row. Measured over 20 seeds
 * on the three binary demos and three cost ratios, it cost as little as the
 * cut picked on validation, or less, in 8 cases of 9. Null when both costs
 * are zero: every cut then costs the same.
 */
export function theoreticalThreshold(costFp: number, costFn: number): number | null {
  if (!(costFp >= 0) || !(costFn >= 0) || costFp + costFn === 0) return null;
  return costFp / (costFp + costFn);
}

/**
 * V79: what the validation rows can say about a cut. `saving` is the cost of
 * the model's own answer (a cut at 0.5) minus the cost of this cut, per row;
 * `low` and `high` are the 5th and 95th percentiles over the resamples.
 *
 * Two verdicts and no third. « Pays » when the whole interval is a saving:
 * measured, the cut then cost less on test 29 times in 30. « Cannot tell »
 * otherwise. An interval wholly on the losing side is not announced as a
 * loss: on the fraud demo, 8 positives in validation, that reading was wrong
 * 7 times in 9.
 */
export interface CutCertainty {
  saving: number;
  low: number;
  high: number;
  verdict: 'pays' | 'cannot-tell';
}

export interface ThresholdCertainty {
  /** Validation rows resampled, and how many times. */
  rows: number;
  resamples: number;
  /**
   * The cut picked on validation. It is a draw: `rangeLow` to `rangeHigh` is
   * where it lands on resampled validations. Its saving is read OUT OF BAG,
   * on the rows absent from the resample that picked the cut, because a
   * saving read on the rows that chose it is optimistic.
   */
  suggested:
    | (CutCertainty & {
        /**
         * V83: where the cut lands on the resamples that picked one. Null when
         * every resample preferred to flag nothing.
         */
        rangeLow: number | null;
        rangeHigh: number | null;
        /** V83: resamples that picked a cut or no alarm, and how many picked no alarm. */
        pickedResamples: number;
        noAlarmResamples: number;
      })
    | null;
  /** The cut the costs imply: fixed in advance, so its saving is read on every row. */
  theoretical: CutCertainty | null;
}

/** Resamples are capped so that a large validation split costs no more than a small one. */
export const CERTAINTY_RESAMPLES = 200;
const CERTAINTY_ROW_BUDGET = 400_000;
const CERTAINTY_SEED = 42;

function percentile(sorted: number[], share: number): number {
  return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))];
}

function certaintyOf(savings: number[], saving: number): CutCertainty {
  const sorted = [...savings].sort((a, b) => a - b);
  const low = percentile(sorted, 0.05);
  return { saving, low, high: percentile(sorted, 0.95), verdict: low > 0 ? 'pays' : 'cannot-tell' };
}

export function thresholdCertainty(
  analysis: ThresholdAnalysis,
  costFp: number,
  costFn: number,
): ThresholdCertainty | null {
  const pairs = analysis.validationPairs;
  if (!pairs || pairs.length === 0) return null;
  const y = pairs.map(([, label]) => label);
  const p = pairs.map(([proba]) => proba);
  const n = y.length;
  const positives = y.reduce((a, v) => a + v, 0);
  if (positives === 0 || positives === n) return null;

  /** Cost of the model's own answer minus cost of `cut`, per row. */
  const savingOf = (labels: number[], probas: number[], cut: number): number => {
    let saved = 0;
    for (let i = 0; i < labels.length; i++) {
      const own = probas[i] >= 0.5 ? 1 : 0;
      const here = probas[i] >= cut ? 1 : 0;
      if (own === here) continue;
      // The two answers differ: one of them is right, the other pays its cost.
      if (labels[i] === 1) saved += here === 1 ? costFn : -costFn;
      else saved += here === 1 ? -costFp : costFp;
    }
    return labels.length === 0 ? 0 : saved / labels.length;
  };

  const theory = theoreticalThreshold(costFp, costFn);
  const resamples = Math.max(
    20,
    Math.min(CERTAINTY_RESAMPLES, Math.floor(CERTAINTY_ROW_BUDGET / n)),
  );
  const random = mulberry32(CERTAINTY_SEED);
  const cuts: number[] = [];
  let picked = 0;
  let noAlarm = 0;
  const outOfBag: number[] = [];
  const fixed: number[] = [];
  const inBag = new Uint8Array(n);
  const by = new Array<number>(n);
  const bp = new Array<number>(n);
  for (let b = 0; b < resamples; b++) {
    inBag.fill(0);
    let drawnPositives = 0;
    for (let i = 0; i < n; i++) {
      const k = Math.floor(random() * n);
      inBag[k] = 1;
      by[i] = y[k];
      bp[i] = p[k];
      drawnPositives += y[k];
    }
    if (theory !== null) fixed.push(savingOf(by, bp, theory));
    // A resample holding one class has no cut to pick.
    if (drawnPositives === 0 || drawnPositives === n) continue;
    const best = bestThresholdByCost(by, bp, costFp, costFn);
    // V83: « flag nothing » is priced as such out of bag. Its reported
    // threshold of 1 would flag the left-out rows whose probability is 1.
    const cut = best.noAlarm ? NO_ALARM_CUT : best.threshold;
    picked += 1;
    if (best.noAlarm) noAlarm += 1;
    else cuts.push(cut);
    const oy: number[] = [];
    const op: number[] = [];
    for (let i = 0; i < n; i++) {
      if (inBag[i] === 1) continue;
      oy.push(y[i]);
      op.push(p[i]);
    }
    if (oy.length > 0) outOfBag.push(savingOf(oy, op, cut));
  }

  let suggested: ThresholdCertainty['suggested'] = null;
  if (picked > 0 && outOfBag.length > 0) {
    const sorted = [...cuts].sort((a, b) => a - b);
    const mean = outOfBag.reduce((a, v) => a + v, 0) / outOfBag.length;
    suggested = {
      ...certaintyOf(outOfBag, mean),
      rangeLow: sorted.length > 0 ? percentile(sorted, 0.05) : null,
      rangeHigh: sorted.length > 0 ? percentile(sorted, 0.95) : null,
      pickedResamples: picked,
      noAlarmResamples: noAlarm,
    };
  }
  return {
    rows: n,
    resamples,
    suggested,
    theoretical: theory === null ? null : certaintyOf(fixed, savingOf(y, p, theory)),
  };
}
