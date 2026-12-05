import { useTranslation } from 'react-i18next';
import { bandSentences } from '@/features/ml/timeseries/band-text';
import type { ForecastPayload } from '@/features/ml/timeseries/run';

/** V74: what the band of a forecast rests on, under the chart and in a stored run. */
export function ForecastBandNote({ payload }: { payload: ForecastPayload }) {
  const { t, i18n } = useTranslation();
  const lines = bandSentences(payload, t, i18n.resolvedLanguage ?? 'en');
  return (
    <div
      className="flex flex-col gap-1 text-xs [&_p]:max-w-3xl"
      data-testid="forecast-band"
      data-steps={payload.band?.steps ?? ''}
    >
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  );
}
