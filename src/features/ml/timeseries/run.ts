import { isNoteworthy, type DateReading } from '@/features/ml/data/dates';
import {
  backtest,
  BAND_LEVEL,
  holdoutLength,
  horizonBand,
  horizonErrors,
  measuredCoverage,
  type BacktestScore,
} from '@/features/ml/timeseries/backtest';
import { candidateForecasters, type MethodKey } from '@/features/ml/timeseries/forecast';
import { buildSeries, extendTimeAxis, type Frequency } from '@/features/ml/timeseries/series';
import type { Cell } from '@/features/ml/data/types';
import { csvCell } from '@/lib/csv';

const CHART_POINTS = 120;
const METHODS_SHOWN = 6;

export interface MethodScore {
  key: MethodKey;
  params: Record<string, number>;
  mae: number;
  rmse: number;
}

export interface ForecastPoint {
  t: number;
  yhat: number;
  /** V74: absent at a step where too few past errors exist to size a band. */
  lo?: number;
  hi?: number;
}

/** V74: how the band was sized. Absent on a forecast stored before V74, whose band is flat. */
export interface ForecastBand {
  level: number;
  /** Steps of the horizon that carry a band: always the first ones. */
  steps: number;
  /** Past errors behind the first and the last step that carry a band. */
  errorsFirst: number;
  errorsLast: number;
  /** Past forecasts read against a band they did not size; absent when too few. */
  coverage?: { inside: number; points: number };
}

export interface ForecastPayload {
  dateColumn: string;
  valueColumn: string;
  freq: Frequency;
  seasonalPeriod?: number;
  /** Chart tail of the observed series. */
  points: { t: number; y: number }[];
  totalPoints: number;
  dropped: number;
  /** V77: how the date column was read. Absent on a forecast saved before, or with nothing to say. */
  dates?: DateReading;
  holdout: number;
  /** Best backtest per method family, best first. */
  methods: MethodScore[];
  winner: MethodScore;
  naiveMae: number;
  forecast: ForecastPoint[];
  band?: ForecastBand;
}

export function runForecast(
  dates: Cell[],
  values: Cell[],
  dateColumn: string,
  valueColumn: string,
): ForecastPayload {
  const series = buildSeries(dates, values);
  const n = series.t.length;
  if (n < 12) throw new Error('too-few-points');

  const holdout = holdoutLength(n);
  const candidates = candidateForecasters(n, series.seasonalPeriod);
  const scores: BacktestScore[] = [];
  for (const candidate of candidates) {
    const score = backtest(series.y, candidate, holdout);
    if (score) scores.push(score);
  }
  if (scores.length === 0) throw new Error('too-few-points');
  scores.sort((a, b) => a.mae - b.mae);
  const winner = scores[0];
  const naiveMae = scores.find((score) => score.key === 'naive')?.mae ?? Number.NaN;

  // Best configuration per method family, for the comparison table.
  const seen = new Set<MethodKey>();
  const methods: MethodScore[] = [];
  for (const score of scores) {
    if (seen.has(score.key)) continue;
    seen.add(score.key);
    methods.push({ key: score.key, params: score.params, mae: score.mae, rmse: score.rmse });
    if (methods.length >= METHODS_SHOWN) break;
  }

  // Refit the winner on the full series and forecast ahead.
  const m = series.seasonalPeriod;
  const h = Math.min(m !== undefined ? 2 * m : 12, 28, Math.floor(n / 2));
  const forecaster = candidates.find(
    (candidate) =>
      candidate.key === winner.key &&
      JSON.stringify(candidate.params) === JSON.stringify(winner.params),
  )!;
  const yhat = forecaster.forecast(series.y, h);
  // V74: the band is sized step by step, from what the winner missed at that
  // distance on the holdout. The winner itself is still chosen on one step.
  const errors = horizonErrors(series.y, forecaster, holdout, h);
  const widths = horizonBand(errors);
  const round = (value: number) => Math.round(value * 1000) / 1000;
  const futureT = extendTimeAxis(series.t, h);
  const forecast: ForecastPoint[] = yhat.map((value, i) => {
    const width = widths[i];
    return width === null
      ? { t: futureT[i], yhat: round(value) }
      : { t: futureT[i], yhat: round(value), lo: round(value - width), hi: round(value + width) };
  });
  const steps = widths.filter((width) => width !== null).length;
  const coverage = measuredCoverage(errors);
  const band: ForecastBand = {
    level: BAND_LEVEL,
    steps,
    errorsFirst: errors[0]?.length ?? 0,
    errorsLast: steps > 0 ? errors[steps - 1].length : 0,
    ...(coverage ? { coverage } : {}),
  };

  const tail = Math.max(0, n - CHART_POINTS);
  return {
    dateColumn,
    valueColumn,
    freq: series.freq,
    seasonalPeriod: series.seasonalPeriod,
    points: series.t.slice(tail).map((t, i) => ({ t, y: series.y[tail + i] })),
    totalPoints: n,
    dropped: series.dropped,
    ...(isNoteworthy(series.dates) && { dates: series.dates }),
    holdout,
    methods,
    winner: { key: winner.key, params: winner.params, mae: winner.mae, rmse: winner.rmse },
    naiveMae,
    forecast,
    band,
  };
}

/**
 * V74: the forecast as a file. One line per step; the two bounds stay empty
 * where no band could be sized, never filled with a guess.
 */
export function forecastCsv(payload: ForecastPayload): string {
  const lines = [
    [payload.dateColumn, payload.valueColumn, 'low', 'high'].map(csvCell).join(','),
    ...payload.forecast.map((point) =>
      [
        new Date(point.t).toISOString().slice(0, 10),
        String(point.yhat),
        point.lo === undefined ? '' : String(point.lo),
        point.hi === undefined ? '' : String(point.hi),
      ].join(','),
    ),
  ];
  return `${lines.join('\n')}\n`;
}
