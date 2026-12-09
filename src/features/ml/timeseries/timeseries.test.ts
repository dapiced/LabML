import { describe, expect, it } from 'vitest';
import {
  backtest,
  BAND_MIN_ERRORS,
  halfWidth,
  holdoutLength,
  horizonBand,
  horizonErrors,
  measuredCoverage,
} from './backtest';
import { candidateForecasters } from './forecast';
import { forecastCsv, runForecast, type ForecastPayload } from './run';
import { buildSeries, extendTimeAxis, parseDate } from './series';
import type { Cell } from '@/features/ml/data/types';

const DAY = 24 * 3600 * 1000;

describe('parseDate / buildSeries', () => {
  it('parses ISO and slash dates (day-first)', () => {
    expect(parseDate('2026-05-03')).toBe(Date.UTC(2026, 4, 3));
    expect(parseDate('2026-05')).toBe(Date.UTC(2026, 4, 1));
    expect(parseDate('03/05/2026')).toBe(Date.UTC(2026, 4, 3));
    expect(parseDate('not a date')).toBeNull();
  });

  it('V77: reads a month-first column in one order, and reports it', () => {
    const days = Array.from({ length: 40 }, (_, i) => new Date(Date.UTC(2026, 0, 1) + i * DAY));
    const dates: Cell[] = days.map(
      (d) => `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()}`,
    );
    const series = buildSeries(
      dates,
      days.map((_, i) => String(i)),
    );
    // Time order is row order: the values come out as they went in.
    expect(series.t).toEqual(days.map((d) => d.getTime()));
    expect(series.y).toEqual(days.map((_, i) => i));
    expect(series.freq).toBe('daily');
    expect(series.dropped).toBe(0);
    expect(series.dates).toMatchObject({ order: 'mdy', contrary: 0 });
    expect(series.dates.proving).toBeGreaterThan(0);
  });

  it('V77: builds a series from instants with a zone, where sixty rows gave zero points', () => {
    const dates: Cell[] = Array.from({ length: 60 }, (_, i) =>
      new Date(Date.UTC(2026, 0, 1) + i * DAY).toISOString(),
    );
    const series = buildSeries(
      dates,
      dates.map((_, i) => String(i)),
    );
    expect(series.t).toHaveLength(60);
    expect(series.dropped).toBe(0);
    expect(series.dates.order).toBeNull();
    const payload = runForecast(
      dates,
      dates.map((_, i) => String(i % 7)),
      'when',
      'value',
    );
    expect(payload.totalPoints).toBe(60);
    // A plain ISO column has nothing to announce.
    expect(payload.dates).toBeUndefined();
  });

  it('V77: a forecast carries the reading of its dates when there is one', () => {
    const dates: Cell[] = Array.from({ length: 40 }, (_, i) => {
      const d = new Date(Date.UTC(2026, 0, 1) + i * DAY);
      return `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()}`;
    });
    dates[5] = '25/01/2026';
    const payload = runForecast(
      dates,
      dates.map((_, i) => String(i % 7)),
      'when',
      'value',
    );
    expect(payload.dropped).toBe(1);
    expect(payload.dates).toMatchObject({ order: 'mdy', contrary: 1 });
  });

  it('sorts, aggregates duplicates by mean, counts drops', () => {
    const dates: Cell[] = ['2026-01-02', '2026-01-01', '2026-01-02', 'oops', '2026-01-03'];
    const values: Cell[] = ['10', '1', '20', '5', null];
    const series = buildSeries(dates, values);
    expect(series.t).toEqual([Date.UTC(2026, 0, 1), Date.UTC(2026, 0, 2)]);
    expect(series.y).toEqual([1, 15]);
    expect(series.dropped).toBe(2);
  });

  it('infers a daily frequency with weekly seasonality when long enough', () => {
    const dates: Cell[] = Array.from({ length: 30 }, (_, i) =>
      new Date(Date.UTC(2026, 0, 1) + i * DAY).toISOString().slice(0, 10),
    );
    const values: Cell[] = dates.map((_, i) => String(i));
    const series = buildSeries(dates, values);
    expect(series.freq).toBe('daily');
    expect(series.seasonalPeriod).toBe(7);
  });

  it('extends the time axis by the median gap', () => {
    const t = [0, DAY, 2 * DAY];
    expect(extendTimeAxis(t, 2)).toEqual([3 * DAY, 4 * DAY]);
  });
});

describe('forecasters', () => {
  it('all forecast a constant series as constant', () => {
    const y = Array.from({ length: 40 }, () => 5);
    for (const forecaster of candidateForecasters(y.length, 7)) {
      for (const value of forecaster.forecast(y, 3)) {
        expect(value).toBeCloseTo(5, 6);
      }
    }
  });

  it('Holt extrapolates a perfect linear trend', () => {
    const y = Array.from({ length: 40 }, (_, i) => 3 + 2 * i);
    const holt = candidateForecasters(y.length).find((c) => c.key === 'holt')!;
    const [next1, , next3] = holt.forecast(y, 3);
    expect(next1).toBeCloseTo(3 + 2 * 40, 1);
    expect(next3).toBeCloseTo(3 + 2 * 42, 1);
  });

  it('Holt-Winters beats naive on a strongly seasonal series', () => {
    const pattern = [0, 8, 3, -4, -7, 1, 6];
    const y = Array.from({ length: 70 }, (_, i) => 50 + 0.1 * i + pattern[i % 7]);
    const holdout = holdoutLength(y.length);
    const candidates = candidateForecasters(y.length, 7);
    const naive = backtest(
      y,
      candidates.find((c) => c.key === 'naive')!,
      holdout,
    )!;
    const hwScores = candidates
      .filter((c) => c.key === 'holtWinters')
      .map((c) => backtest(y, c, holdout)!)
      .sort((a, b) => a.mae - b.mae);
    expect(hwScores[0].mae).toBeLessThan(naive.mae / 2);
  });
});

describe('backtest / residualBand', () => {
  it('scores a known one-step naive backtest by hand', () => {
    // y: 1..10 → naive one-step error is always 1 on the holdout.
    const y = Array.from({ length: 10 }, (_, i) => i + 1);
    const naive = candidateForecasters(y.length).find((c) => c.key === 'naive')!;
    const score = backtest(y, naive, 8)!;
    expect(score.mae).toBeCloseTo(1, 10);
    expect(score.rmse).toBeCloseTo(1, 10);
  });
});

describe('the band, step by step (V74)', () => {
  const naive = candidateForecasters(40).find((c) => c.key === 'naive')!;

  it('keeps the errors per step of the horizon, by hand', () => {
    // Naive forecasts the last value at every step. Holdout: the last 3 points.
    const y = [1, 2, 4, 7, 11];
    const errors = horizonErrors(y, naive, 3, 2);
    // Origins 2, 3, 4. One step: 4−2, 7−4, 11−7. Two steps: 7−2, 11−4; the
    // last origin has no room for a second step.
    expect(errors).toEqual([
      [2, 3, 4],
      [5, 7],
    ]);
  });

  it('sizes a width by the conformal rank, and refuses when the errors are too few', () => {
    // Nine errors: rank ⌈10 × 0.8⌉ = 8, the eighth smallest absolute error.
    expect(halfWidth([-1, 2, -3, 4, -5, 6, -7, 8, -9])).toBe(8);
    // Four errors: rank ⌈5 × 0.8⌉ = 4, the largest.
    expect(halfWidth([1, -4, 2, 3])).toBe(4);
    // Three errors: rank 4 does not exist.
    expect(halfWidth([1, 2, 3])).toBeNull();
    expect(halfWidth([])).toBeNull();
  });

  it('leaves a step without a band under the floor, and never narrows', () => {
    const many = [1, 1, 1, 1, 9, 1, 1, 1, 1];
    const smaller = [2, 2, 2, 2, 2, 2];
    const few = [5, 5, 5, 5];
    expect(few.length).toBeLessThan(BAND_MIN_ERRORS);
    // A step keeps at least the width of the steps before it.
    expect(horizonBand([smaller, many, few])).toEqual([2, 2, null]);
    expect(horizonBand([[3, 3, 3, 3, 3], smaller])).toEqual([3, 3]);
  });

  it('widens with the distance on a random walk', () => {
    // A seeded walk: the error k steps ahead is the sum of k steps.
    let seed = 7;
    const next = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648 - 0.5;
    };
    const y: number[] = [0];
    for (let i = 1; i < 400; i++) y.push(y[i - 1] + next());
    const widths = horizonBand(horizonErrors(y, naive, 60, 12)) as number[];
    expect(widths.every((width) => width !== null)).toBe(true);
    expect(widths[11]).toBeGreaterThan(2 * widths[0]);
  });

  it('reads the band on forecasts that did not size it, and says nothing on too few', () => {
    // One step, 40 errors of size 1 then 2: the first 20 set a width of 1, and
    // of the 20 read, the ten of size 1 are inside.
    const step = [...Array.from({ length: 30 }, () => 1), ...Array.from({ length: 10 }, () => 2)];
    expect(measuredCoverage([step])).toEqual({ inside: 10, points: 20 });
    expect(measuredCoverage([step.slice(0, 20)])).toBeNull();
  });
});

describe('runForecast', () => {
  const dates: Cell[] = Array.from({ length: 84 }, (_, i) =>
    new Date(Date.UTC(2026, 0, 1) + i * DAY).toISOString().slice(0, 10),
  );
  const pattern = [0, 8, 3, -4, -7, 1, 6];
  const values: Cell[] = dates.map((_, i) => String(50 + 0.1 * i + pattern[i % 7]));

  it('selects a seasonal winner, beats naive, and forecasts with a band', () => {
    const payload = runForecast(dates, values, 'date', 'kwh');
    expect(payload.freq).toBe('daily');
    expect(payload.seasonalPeriod).toBe(7);
    expect(['holtWinters', 'seasonalNaive']).toContain(payload.winner.key);
    expect(payload.winner.mae).toBeLessThan(payload.naiveMae);
    expect(payload.forecast).toHaveLength(14);
    // V74: a step carries a band or none; where it does, it brackets the forecast.
    for (const point of payload.forecast.filter((p) => p.lo !== undefined)) {
      expect(point.lo).toBeLessThanOrEqual(point.yhat);
      expect(point.hi).toBeGreaterThanOrEqual(point.yhat);
    }
    // The forecast continues the weekly pattern: the max of a future week
    // falls on the same weekday as the max of the last observed week.
    const week = payload.forecast.slice(0, 7).map((p) => p.yhat);
    expect(week.indexOf(Math.max(...week))).toBe(1); // pattern peaks at offset 1
  });

  it('is deterministic', () => {
    expect(runForecast(dates, values, 'date', 'kwh')).toEqual(
      runForecast(dates, values, 'date', 'kwh'),
    );
  });

  it('V74: stops the band where the past errors run out, and says how many steps have one', () => {
    const payload = runForecast(dates, values, 'date', 'kwh');
    // Holdout 16, horizon 14: step k has 17 − k errors, so 5 or more up to step 12.
    expect(payload.band).toMatchObject({ level: 0.8, steps: 12, errorsFirst: 16, errorsLast: 5 });
    expect(payload.forecast.slice(0, 12).every((p) => p.lo !== undefined)).toBe(true);
    expect(payload.forecast.slice(12).every((p) => p.lo === undefined && p.hi === undefined)).toBe(
      true,
    );
    // The band never narrows, to the rounding of the bounds (a thousandth each).
    const widths = payload.forecast.slice(0, 12).map((p) => p.hi! - p.lo!);
    widths.forEach((width, i) => {
      if (i > 0) expect(width).toBeGreaterThanOrEqual(widths[i - 1] - 0.0021);
    });
    expect(payload.band?.coverage?.points).toBeGreaterThanOrEqual(20);
  });

  it('V74: writes the forecast as a file, bounds left empty where there is no band', () => {
    const payload = runForecast(dates, values, 'date', 'kwh');
    const lines = forecastCsv(payload).trimEnd().split('\n');
    expect(lines[0]).toBe('date,kwh,low,high');
    expect(lines).toHaveLength(15);
    expect(lines[1]).toMatch(/^2026-03-26,[\d.]+,[\d.]+,[\d.]+$/);
    expect(lines[14]).toMatch(/^2026-04-08,[\d.]+,,$/);
    // A forecast stored before V74 still writes: it has bounds and no `band`.
    const old: ForecastPayload = {
      ...payload,
      band: undefined,
      forecast: payload.forecast.map((p) => ({ ...p, lo: p.yhat - 1, hi: p.yhat + 1 })),
    };
    expect(forecastCsv(old).trimEnd().split('\n')).toHaveLength(15);
  });

  it('refuses a series that is too short', () => {
    expect(() => runForecast(dates.slice(0, 8), values.slice(0, 8), 'd', 'v')).toThrow(
      'too-few-points',
    );
  });
});
