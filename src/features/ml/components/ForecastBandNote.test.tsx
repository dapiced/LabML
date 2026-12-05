import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { ForecastBandNote } from '@/features/ml/components/ForecastBandNote';
import type { ForecastPayload } from '@/features/ml/timeseries/run';
import i18n from '@/lib/i18n';

const payload = (over: Partial<ForecastPayload>): ForecastPayload => ({
  dateColumn: 'date',
  valueColumn: 'kwh',
  freq: 'daily',
  points: [{ t: 0, y: 1 }],
  totalPoints: 84,
  dropped: 0,
  holdout: 16,
  methods: [],
  winner: { key: 'holtWinters', params: {}, mae: 1, rmse: 1 },
  naiveMae: 2,
  forecast: Array.from({ length: 14 }, (_, i) => ({ t: i + 1, yhat: 1 })),
  ...over,
});

describe('ForecastBandNote (V74)', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('says what the band rests on, where it stops, and what the past read', () => {
    render(
      <ForecastBandNote
        payload={payload({
          band: {
            level: 0.8,
            steps: 12,
            errorsFirst: 16,
            errorsLast: 5,
            coverage: { inside: 41, points: 50 },
          },
        })}
      />,
    );
    const note = screen.getByTestId('forecast-band');
    expect(note).toHaveAttribute('data-steps', '12');
    expect(note).toHaveTextContent(
      'wide enough to have held 80% of what Holt-Winters (trend + season) missed at that distance over the last 16 points (16 past errors behind step 1, 5 behind step 12)',
    );
    expect(note).toHaveTextContent('No band beyond step 12 of 14: fewer than 5 past errors');
    expect(note).toHaveTextContent(
      '41 of 50 forecasts (82%) fell inside a band sized without them, for 80% aimed at',
    );
  });

  it('does not state a coverage it could not read, in French too', async () => {
    await i18n.changeLanguage('fr');
    render(
      <ForecastBandNote
        payload={payload({ band: { level: 0.8, steps: 4, errorsFirst: 8, errorsLast: 5 } })}
      />,
    );
    const note = screen.getByTestId('forecast-band');
    expect(note).toHaveTextContent('Pas de bande au-delà du pas 4 sur 14');
    expect(note).toHaveTextContent('La série est trop courte pour lire la bande');
    expect(note).not.toHaveTextContent('Lu sur le passé');
  });

  it('draws no band at all when even one step has too few errors', () => {
    render(
      <ForecastBandNote
        payload={payload({ band: { level: 0.8, steps: 0, errorsFirst: 4, errorsLast: 0 } })}
      />,
    );
    expect(screen.getByTestId('forecast-band')).toHaveTextContent('No band is drawn');
  });

  it('tells a forecast stored before V74 that its band is flat', () => {
    render(<ForecastBandNote payload={payload({})} />);
    expect(screen.getByTestId('forecast-band')).toHaveTextContent(
      'its band has the same width at every step',
    );
  });
});
