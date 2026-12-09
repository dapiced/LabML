import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ForecastPanel } from '@/features/ml/components/ForecastPanel';
import { profileColumn } from '@/features/ml/data/profile';
import { useLabStore } from '@/features/ml/lab-store';
import { runForecast, type ForecastPayload } from '@/features/ml/timeseries/run';
import i18n from '@/lib/i18n';

// V77: the forecast counted the rows it set aside since its first day and
// never showed the count. It is shown now, with the order the dates were read in.

const DAY = 86_400_000;
const days = Array.from({ length: 40 }, (_, i) => new Date(Date.UTC(2026, 0, 1) + i * DAY));
const values = days.map((_, i) => String(50 + (i % 7)));

function show(dates: string[]): ForecastPayload {
  const payload = runForecast(dates, values, 'when', 'kwh');
  useLabStore.setState({
    status: 'ready',
    profiles: [profileColumn('when', dates), profileColumn('kwh', values)],
    forecastStatus: 'done',
    forecastPayload: payload,
  });
  render(<ForecastPanel />);
  return payload;
}

describe('ForecastPanel: rows set aside and the order of the dates (V77)', () => {
  afterEach(async () => {
    useLabStore.setState({
      status: 'idle',
      profiles: [],
      forecastStatus: 'idle',
      forecastPayload: null,
    });
    await i18n.changeLanguage('en');
  });

  const monthFirst = days.map(
    (d) => `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()}`,
  );

  it('shows the count that was never shown, and the proven order, in English', async () => {
    await i18n.changeLanguage('en');
    const dates = [...monthFirst];
    dates[5] = '25/01/2026';
    const payload = show(dates);
    expect(payload.dropped).toBe(1);
    const note = screen.getByTestId('forecast-dates').textContent;
    expect(note).toContain('1 row set aside: no readable date or value.');
    expect(note).toContain(
      `Dates read month first (12/31): ${payload.dates?.proving} cells prove it.`,
    );
    expect(note).toContain('1 cell written the other way round is not read as a date.');
  });

  it('says the same in French', async () => {
    await i18n.changeLanguage('fr');
    const payload = show(monthFirst);
    expect(screen.getByTestId('forecast-dates').textContent).toBe(
      `Dates lues mois d'abord (12/31) : ${payload.dates?.proving} cellules le prouvent.`,
    );
  });

  it('adds no line for an ISO column read whole', () => {
    show(days.map((d) => d.toISOString().slice(0, 10)));
    expect(screen.getByTestId('forecast-result')).toBeInTheDocument();
    expect(screen.queryByTestId('forecast-dates')).toBeNull();
  });
});
