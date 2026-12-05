/**
 * Rolling-origin (expanding window) one-step backtest: every point of the
 * holdout is forecast using only the observations that precede it — the
 * future is never seen. Winner by MAE. The band of the forecast comes from
 * the winner's errors at each step of the horizon (V74, below).
 */
import type { Forecaster, MethodKey } from '@/features/ml/timeseries/forecast';

/** Backtest length: last 20% of the series, clamped to [8, 60] points. */
export function holdoutLength(n: number): number {
  return Math.max(8, Math.min(60, Math.floor(n * 0.2)));
}

export interface BacktestScore {
  key: MethodKey;
  params: Record<string, number>;
  mae: number;
  rmse: number;
  residuals: number[];
}

export function backtest(
  y: number[],
  forecaster: Forecaster,
  holdout: number,
): BacktestScore | null {
  const start = y.length - holdout;
  if (start < forecaster.minLength) return null;
  const residuals: number[] = [];
  let absSum = 0;
  let squaredSum = 0;
  for (let i = start; i < y.length; i++) {
    const [prediction] = forecaster.forecast(y.slice(0, i), 1);
    const error = y[i] - prediction;
    residuals.push(error);
    absSum += Math.abs(error);
    squaredSum += error * error;
  }
  return {
    key: forecaster.key,
    params: forecaster.params,
    mae: absSum / holdout,
    rmse: Math.sqrt(squaredSum / holdout),
    residuals,
  };
}

/**
 * V74: the band of a forecast, one width per step of the horizon.
 *
 * Until V74 the band was the 10th and 90th percentiles of the ONE-step errors,
 * applied flat to every step. Measured on rows kept away from everything, for
 * 80 % announced: on a random walk it covered 22 to 28 % at steps 9 to 14, on
 * an autoregressive series 41 to 55 %, on the energy demo 67 %. An error grows
 * with the distance, and a flat band says it does not.
 *
 * Widening it as √h was measured too and set aside: right on a random walk by
 * construction, it covered 96 to 100 % on a seasonal series or on plain noise,
 * where the error does not grow.
 *
 * What is kept is what was observed: from each origin of the holdout the
 * winner forecasts several steps, and the errors are kept per step.
 */
export const BAND_LEVEL = 0.8;

/**
 * Below this many past errors at a step, no band is drawn there. At step h the
 * holdout gives `holdout − h + 1` errors, so a short series has a band for its
 * first steps only. Measured: with 5 to 9 errors the band below covered 67 to
 * 85 % on rows kept away; with fewer than 5, 56 to 79 %.
 */
export const BAND_MIN_ERRORS = 5;

/** Below this many past forecasts read, the coverage of the band is not stated. */
export const COVERAGE_MIN_POINTS = 20;

/**
 * Errors of the forecaster per step of the horizon: `errors[k − 1]` holds, for
 * every origin of the holdout that leaves room for it, the error k steps ahead.
 * Each forecast only sees what precedes its origin. Origins are in time order.
 */
export function horizonErrors(
  y: number[],
  forecaster: Forecaster,
  holdout: number,
  horizon: number,
): number[][] {
  const errors: number[][] = Array.from({ length: horizon }, () => []);
  for (let origin = y.length - holdout; origin < y.length; origin++) {
    const steps = Math.min(horizon, y.length - origin);
    const predictions = forecaster.forecast(y.slice(0, origin), steps);
    for (let k = 0; k < steps; k++) errors[k].push(y[origin + k] - predictions[k]);
  }
  return errors;
}

/**
 * The half-width that should hold `level` of the errors to come: the
 * ⌈(n + 1) · level⌉-th smallest absolute error, the rank split conformal
 * prediction uses (V57). The plain percentile of a few errors is too narrow:
 * measured, it covered 35 to 55 % with 5 to 9 errors where this rank covered
 * 67 to 85 %. Null when the errors are too few for the rank to exist.
 *
 * It is not a guarantee here: successive errors of a series are correlated,
 * and the coverage is measured, not promised.
 */
export function halfWidth(errors: number[], level = BAND_LEVEL): number | null {
  const rank = Math.ceil((errors.length + 1) * level);
  if (errors.length === 0 || rank > errors.length) return null;
  const sorted = errors.map(Math.abs).sort((a, b) => a - b);
  return sorted[rank - 1];
}

/**
 * One half-width per step, null where fewer than `minErrors` errors were
 * observed. A band never narrows with the distance: a step keeps at least the
 * width of the steps before it. Measured, that costs 6 to 12 % of width and
 * moves the coverage on rows kept away from 71 to 84 % up to 74 to 88 %.
 */
export function horizonBand(errors: number[][], minErrors = BAND_MIN_ERRORS): (number | null)[] {
  let widest = 0;
  return errors.map((stepErrors) => {
    const width = stepErrors.length >= minErrors ? halfWidth(stepErrors) : null;
    if (width === null) return null;
    widest = Math.max(widest, width);
    return widest;
  });
}

/**
 * A reading of the band on forecasts that did not size it: at each step the
 * earlier half of the origins sets a width, and the later half is read against
 * it. `inside` of `points` past forecasts fell in. Null under
 * COVERAGE_MIN_POINTS.
 *
 * Measured against rows kept away from everything: on average over many
 * series it reads 0 to 12 points above the truth, and from one series to the
 * next it moves by 8 to 20 points. The points overlap (one origin feeds every
 * step), so no interval is put around it. A reading, not a verdict.
 */
export function measuredCoverage(errors: number[][]): { inside: number; points: number } | null {
  let inside = 0;
  let points = 0;
  let widest = 0;
  for (const stepErrors of errors) {
    const cut = Math.floor(stepErrors.length / 2);
    const width = halfWidth(stepErrors.slice(0, cut));
    if (width === null) continue;
    widest = Math.max(widest, width);
    for (const error of stepErrors.slice(cut)) {
      points += 1;
      if (Math.abs(error) <= widest) inside += 1;
    }
  }
  return points >= COVERAGE_MIN_POINTS ? { inside, points } : null;
}
