import { useTranslation } from 'react-i18next';
import { ECE_MIN_ROWS } from '@/features/ml/train/metrics';
import type { ModelResult, TrainSummary } from '@/features/ml/train/types';

function format(value: number | undefined): string {
  return value === undefined || !Number.isFinite(value) ? '' : value.toFixed(3);
}

/**
 * V73: how good the probabilities are, family by family, on the test rows.
 * Log loss and Brier judge a model; the calibration error is only read, and
 * the baseline row is kept on purpose: it shows a calibration error near zero
 * on a model that tells every row the same thing.
 *
 * Nothing is rendered for a run stored before V73, which carries no Brier.
 */
export function ProbabilityQuality({
  results,
  summary,
}: {
  results: ModelResult[];
  summary: TrainSummary | null;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? 'en';
  const rows = results
    .filter((r) => r.ok && r.metrics.brier !== undefined)
    .sort((a, b) => (a.metrics.brier ?? 0) - (b.metrics.brier ?? 0) || a.key.localeCompare(b.key));
  if (rows.length === 0) return null;
  const without = results.filter((r) => r.ok && r.metrics.brier === undefined);
  const testRows = summary?.testRows;
  // Without a row count (a run read from elsewhere) the figure is not vouched for.
  const showEce = testRows !== undefined && testRows >= ECE_MIN_ROWS;

  return (
    <details
      className="rounded-2xl border border-line bg-surface px-3 py-2 text-xs"
      data-testid="probability-quality"
    >
      <summary className="cursor-pointer font-medium">{t('ml.lab.probaQuality.title')}</summary>
      <div className="mt-2 flex flex-col gap-2 [&_p]:max-w-3xl">
        <p className="text-muted">{t('ml.lab.probaQuality.intro')}</p>
        <div className="max-w-full overflow-x-auto">
          <table className="text-left tabular-nums" data-testid="probability-quality-table">
            <thead>
              <tr className="border-b border-line text-muted">
                <th className="py-1 pr-4 font-normal">{t('ml.lab.leaderboard.model')}</th>
                <th className="py-1 pr-4 font-normal">{t('ml.lab.leaderboard.logLoss')}</th>
                <th className="py-1 pr-4 font-normal">{t('ml.lab.leaderboard.brier')}</th>
                {showEce && (
                  <th className="py-1 pr-4 font-normal">{t('ml.lab.probaQuality.ece')}</th>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map((result) => (
                <tr
                  key={result.key}
                  className={
                    result.key === 'baseline'
                      ? 'border-b border-line text-muted last:border-b-0'
                      : 'border-b border-line last:border-b-0'
                  }
                >
                  <td className="py-1 pr-4 whitespace-nowrap">
                    {t(`ml.lab.models.${result.key}`)}
                  </td>
                  <td className="py-1 pr-4 font-mono">{format(result.metrics.logLoss)}</td>
                  <td className="py-1 pr-4 font-mono">{format(result.metrics.brier)}</td>
                  {showEce && <td className="py-1 pr-4 font-mono">{format(result.metrics.ece)}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {without.length > 0 && (
          <p data-testid="probability-quality-without">
            {t('ml.lab.probaQuality.without', {
              count: without.length,
              list: without.map((r) => t(`ml.lab.models.${r.key}`)).join(', '),
            })}
          </p>
        )}
        <p data-testid="probability-quality-ece">
          {showEce
            ? t('ml.lab.probaQuality.eceNote', { rows: testRows.toLocaleString(lang) })
            : t('ml.lab.probaQuality.eceHidden', {
                rows: (testRows ?? 0).toLocaleString(lang),
                floor: ECE_MIN_ROWS,
              })}
        </p>
        <p className="text-muted">{t('ml.lab.probaQuality.note')}</p>
      </div>
    </details>
  );
}
