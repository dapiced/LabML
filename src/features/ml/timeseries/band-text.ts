import { BAND_MIN_ERRORS } from '@/features/ml/timeseries/backtest';
import type { ForecastPayload } from '@/features/ml/timeseries/run';

type Translate = (key: string, options?: Record<string, unknown>) => string;

/**
 * V74: what the band of a forecast rests on, as sentences. Shared by the panel,
 * the stored run and the report, so the three say the same thing.
 */
export function bandSentences(payload: ForecastPayload, t: Translate, lang: string): string[] {
  const band = payload.band;
  // A forecast stored before V74 carries a flat band and says so.
  if (!band) return [t('ml.lab.forecast.band.legacy')];
  const level = Math.round(band.level * 100);
  const horizon = payload.forecast.length;
  const lines: string[] = [];
  if (band.steps === 0) {
    lines.push(t('ml.lab.forecast.band.none', { floor: BAND_MIN_ERRORS }));
  } else {
    lines.push(
      t('ml.lab.forecast.band.sized', {
        level,
        winner: t(`ml.lab.forecast.methods.${payload.winner.key}`),
        holdout: payload.holdout,
        first: band.errorsFirst,
        last: band.errorsLast,
        steps: band.steps,
      }),
    );
    if (band.steps < horizon) {
      lines.push(
        t('ml.lab.forecast.band.short', { steps: band.steps, horizon, floor: BAND_MIN_ERRORS }),
      );
    }
  }
  lines.push(
    band.coverage
      ? t('ml.lab.forecast.band.coverage', {
          inside: band.coverage.inside.toLocaleString(lang),
          points: band.coverage.points.toLocaleString(lang),
          percent: Math.round((100 * band.coverage.inside) / band.coverage.points),
          level,
        })
      : t('ml.lab.forecast.band.noCoverage'),
  );
  return lines;
}
