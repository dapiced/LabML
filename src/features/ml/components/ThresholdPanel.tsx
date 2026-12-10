import { Scale } from 'lucide-react';
import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Eyebrow } from '@/components/ui/eyebrow';
import { useLabStore } from '@/features/ml/lab-store';
import { thresholdMetrics } from '@/features/ml/train/threshold';
import {
  suggestThreshold,
  theoreticalThreshold,
  thresholdCertainty,
  type CutCertainty,
} from '@/features/ml/train/threshold-analysis';

/**
 * Imbalance tools for binary runs: a probability is not a decision — the
 * threshold is, and it belongs to the user's costs, not to the model.
 */
export function ThresholdPanel() {
  const { t, i18n } = useTranslation();
  const analysis = useLabStore((s) => s.thresholdAnalysis);
  const setThresholdClass = useLabStore((s) => s.setThresholdClass);
  const choice = useLabStore((s) => s.thresholdChoice);
  const chooseThreshold = useLabStore((s) => s.chooseThreshold);
  // V79: resampling the validation rows is not free, and only the costs and
  // the pairs change it: the slider must not pay for it on every move.
  const costFp = choice.costFp;
  const costFn = choice.costFn;
  const certainty = useMemo(
    () => (analysis ? thresholdCertainty(analysis, costFp, costFn) : null),
    [analysis, costFp, costFn],
  );
  if (!analysis) return null;

  const lang = i18n.resolvedLanguage ?? 'en';
  const y = analysis.pairs.map(([, label]) => label);
  const p = analysis.pairs.map(([proba]) => proba);
  const at = thresholdMetrics(y, p, choice.threshold, choice.costFp, choice.costFn);
  const atDefault = thresholdMetrics(y, p, 0.5, choice.costFp, choice.costFn);
  // V53: picked on validation; the table below then measures it on test.
  const suggested = suggestThreshold(analysis, choice.costFp, choice.costFn);
  // V79: the cut the two costs imply, picked on no row at all.
  const theory = theoreticalThreshold(choice.costFp, choice.costFn);
  const per100 = (v: number) =>
    (v * 100).toLocaleString(lang, { maximumFractionDigits: 1, signDisplay: 'negative' });
  /** What the validation can say of one cut: an estimate, its interval, and one of two verdicts. */
  const sayCertainty = (cut: CutCertainty, rows: number) =>
    [
      t('ml.lab.threshold.certaintySaving', {
        saving: per100(cut.saving),
        low: per100(cut.low),
        high: per100(cut.high),
      }),
      cut.verdict === 'pays'
        ? t('ml.lab.threshold.certaintyPays')
        : t('ml.lab.threshold.certaintyCannotTell', { count: rows }),
    ].join(' ');
  const pct = (v: number) => (v * 100).toLocaleString(lang, { maximumFractionDigits: 1 });

  const prPath = analysis.pr.points
    .map((pt) => `${(pt.recall * 100).toFixed(2)},${(100 - pt.precision * 100).toFixed(2)}`)
    .join(' ');
  const baselineY = 100 - analysis.pr.positiveRate * 100;

  const metricRows = [
    ['precision', at.precision, atDefault.precision],
    ['recall', at.recall, atDefault.recall],
    ['f1', at.f1, atDefault.f1],
    ['accuracy', at.accuracy, atDefault.accuracy],
  ] as const;

  return (
    <section
      data-testid="threshold-panel"
      className="flex flex-col gap-4 rounded-2xl border border-line bg-surface p-4"
    >
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <Scale className="h-4 w-4 text-accent" aria-hidden="true" />
          <Eyebrow>{t('ml.lab.threshold.title')}</Eyebrow>
          <Badge variant="outline">AP {analysis.pr.averagePrecision.toFixed(3)}</Badge>
          <Badge variant="outline">Brier {analysis.calibration.brier.toFixed(3)}</Badge>
        </div>
        <p className="mt-1 max-w-3xl text-xs text-muted">
          {t('ml.lab.threshold.hint', {
            positive: analysis.positiveClass,
            rate: pct(analysis.pr.positiveRate),
          })}
        </p>
        {analysis.oneVsRest && (
          <div className="mt-2 flex flex-col gap-1.5">
            <label className="flex items-center gap-2 text-xs">
              {t('ml.lab.threshold.focusClass')}
              <select
                data-testid="threshold-class"
                className="rounded-lg border border-line bg-surface px-2 py-1 text-xs"
                value={analysis.oneVsRest.classIndex}
                onChange={(event) => setThresholdClass(Number(event.target.value))}
              >
                {analysis.oneVsRest.classes.map((label, index) => (
                  <option key={label} value={index}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <p className="max-w-3xl text-xs text-muted">
              {t('ml.lab.threshold.oneVsRestNote', { class: analysis.positiveClass })}
            </p>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-6">
        <figure className="flex flex-col gap-1">
          <figcaption className="text-xs text-muted">{t('ml.lab.threshold.prTitle')}</figcaption>
          <svg
            viewBox="-8 -4 116 116"
            className="w-52"
            role="img"
            aria-label={t('ml.lab.threshold.prTitle')}
          >
            <rect x="0" y="0" width="100" height="100" fill="var(--surface-2)" rx="4" />
            <line
              x1="0"
              y1={baselineY}
              x2="100"
              y2={baselineY}
              stroke="var(--muted)"
              strokeWidth="0.8"
              strokeDasharray="3 3"
              opacity="0.5"
            />
            <polyline
              points={prPath}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            <circle
              cx={at.recall * 100}
              cy={100 - at.precision * 100}
              r="3.4"
              fill="var(--copper, #c65a1a)"
              stroke="var(--surface)"
              strokeWidth="1.2"
            />
            <text x="50" y="112" textAnchor="middle" fontSize="6" fill="var(--muted)">
              {t('ml.lab.threshold.recall')}
            </text>
            <text
              x="-4"
              y="50"
              textAnchor="middle"
              fontSize="6"
              fill="var(--muted)"
              transform="rotate(-90 -4 50)"
            >
              {t('ml.lab.threshold.precision')}
            </text>
          </svg>
        </figure>

        <figure className="flex flex-col gap-1">
          <figcaption className="text-xs text-muted">
            {t('ml.lab.threshold.calibrationTitle')}
          </figcaption>
          <svg
            viewBox="-8 -4 116 116"
            className="w-52"
            role="img"
            aria-label={t('ml.lab.threshold.calibrationTitle')}
          >
            <rect x="0" y="0" width="100" height="100" fill="var(--surface-2)" rx="4" />
            <line
              x1="0"
              y1="100"
              x2="100"
              y2="0"
              stroke="var(--muted)"
              strokeWidth="0.8"
              strokeDasharray="3 3"
              opacity="0.5"
            />
            <polyline
              points={analysis.calibration.bins
                .map(
                  (bin) =>
                    `${(bin.meanPredicted * 100).toFixed(2)},${(100 - bin.observedRate * 100).toFixed(2)}`,
                )
                .join(' ')}
              fill="none"
              stroke="var(--accent)"
              strokeWidth="1.4"
              opacity="0.7"
            />
            {analysis.calibration.bins.map((bin, i) => (
              <circle
                key={i}
                cx={bin.meanPredicted * 100}
                cy={100 - bin.observedRate * 100}
                r="2.6"
                fill="var(--accent)"
              />
            ))}
            <text x="50" y="112" textAnchor="middle" fontSize="6" fill="var(--muted)">
              {t('ml.lab.threshold.predictedProb')}
            </text>
            <text
              x="-4"
              y="50"
              textAnchor="middle"
              fontSize="6"
              fill="var(--muted)"
              transform="rotate(-90 -4 50)"
            >
              {t('ml.lab.threshold.observedRate')}
            </text>
          </svg>
        </figure>

        <div className="flex min-w-64 flex-1 flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">
            <span className="flex items-baseline justify-between">
              {t('ml.lab.threshold.threshold')}
              <span className="font-mono text-xs" data-testid="threshold-value">
                {choice.threshold.toFixed(2)}
              </span>
            </span>
            <input
              type="range"
              min={0.01}
              max={0.99}
              step={0.01}
              value={choice.threshold}
              onChange={(e) => chooseThreshold({ threshold: Number(e.target.value) })}
              className="accent-(--accent)"
              data-testid="threshold-slider"
            />
          </label>

          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-xs text-muted">
              {t('ml.lab.threshold.costFp')}
              <input
                type="number"
                min={0}
                step={1}
                value={choice.costFp}
                onChange={(e) => chooseThreshold({ costFp: Math.max(0, Number(e.target.value)) })}
                className="h-8 w-20 rounded-lg border border-line bg-surface px-2 font-mono text-sm text-ink"
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted">
              {t('ml.lab.threshold.costFn')}
              <input
                type="number"
                min={0}
                step={1}
                value={choice.costFn}
                onChange={(e) => chooseThreshold({ costFn: Math.max(0, Number(e.target.value)) })}
                className="h-8 w-20 rounded-lg border border-line bg-surface px-2 font-mono text-sm text-ink"
              />
            </label>
            {typeof suggested === 'number' && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => chooseThreshold({ threshold: suggested })}
                data-testid="threshold-best"
              >
                {t('ml.lab.threshold.bestForCosts', { threshold: suggested.toFixed(2) })}
              </Button>
            )}
            {theory !== null && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => chooseThreshold({ threshold: theory })}
                data-testid="threshold-theory"
              >
                {t('ml.lab.threshold.theoryForCosts', { threshold: theory.toFixed(2) })}
              </Button>
            )}
          </div>
          <p className="max-w-sm text-xs text-muted" data-testid="threshold-suggestion-note">
            {t(
              suggested === null
                ? 'ml.lab.threshold.noSuggestion'
                : suggested === 'no-alarm'
                  ? 'ml.lab.threshold.noAlarmNote'
                  : 'ml.lab.threshold.suggestionSource',
            )}
          </p>

          {/* V79: how sure each suggestion is. The one picked on validation is a
              draw, shown with where it lands on resampled rows; the one the costs
              imply is fixed, and says what it rests on. */}
          {/* V83: « flag nothing » is said as such, with no button: it is not a
              threshold, and the resamples that preferred it are counted. */}
          {suggested === 'no-alarm' && !certainty?.suggested && (
            <p className="max-w-sm text-xs text-muted" data-testid="threshold-no-alarm">
              {t('ml.lab.threshold.noAlarmForCosts')}.
            </p>
          )}
          {certainty?.suggested && suggested !== null && (
            <p
              className="max-w-sm text-xs text-muted"
              data-testid={
                suggested === 'no-alarm' ? 'threshold-no-alarm' : 'threshold-certainty-suggested'
              }
            >
              {suggested === 'no-alarm'
                ? t('ml.lab.threshold.noAlarmForCosts')
                : t('ml.lab.threshold.bestForCosts', { threshold: suggested.toFixed(2) })}
              {'. '}
              {suggested !== 'no-alarm' &&
                certainty.suggested.rangeLow !== null &&
                certainty.suggested.rangeHigh !== null &&
                `${t('ml.lab.threshold.certaintyRange', {
                  low: certainty.suggested.rangeLow.toFixed(2),
                  high: certainty.suggested.rangeHigh.toFixed(2),
                })} `}
              {certainty.suggested.noAlarmResamples > 0 &&
                `${t('ml.lab.threshold.certaintyNoAlarm', {
                  count: certainty.suggested.noAlarmResamples,
                  resamples: certainty.suggested.pickedResamples,
                })} `}
              {sayCertainty(certainty.suggested, certainty.rows)}
            </p>
          )}
          {theory !== null && (
            <p className="max-w-sm text-xs text-muted" data-testid="threshold-certainty-theory">
              {t('ml.lab.threshold.theoryForCosts', { threshold: theory.toFixed(2) })}
              {'. '}
              {certainty?.theoretical
                ? sayCertainty(certainty.theoretical, certainty.rows)
                : t('ml.lab.threshold.theoryNoValidation')}{' '}
              {t('ml.lab.threshold.theoryNote')}
            </p>
          )}
          {certainty && (
            <p className="max-w-sm text-xs text-muted" data-testid="threshold-certainty-method">
              {t('ml.lab.threshold.certaintyMethod', {
                count: certainty.rows,
                resamples: certainty.resamples,
              })}
            </p>
          )}
          <table className="w-full max-w-sm text-left text-xs" data-testid="threshold-metrics">
            <thead>
              <tr className="border-b border-line text-muted">
                <th className="py-1 pr-3 font-normal">{t('ml.lab.batch.colMetric')}</th>
                <th className="py-1 pr-3 font-normal">
                  {t('ml.lab.threshold.atChosen', { threshold: choice.threshold.toFixed(2) })}
                </th>
                <th className="py-1 font-normal">{t('ml.lab.threshold.atDefault')}</th>
              </tr>
            </thead>
            <tbody>
              {metricRows.map(([key, chosen, fallback]) => (
                <tr key={key} className="border-b border-line last:border-b-0">
                  <td className="py-1 pr-3">{t(`ml.lab.threshold.${key}`)}</td>
                  <td className="py-1 pr-3 font-mono tabular-nums">{chosen.toFixed(3)}</td>
                  <td className="py-1 font-mono tabular-nums text-muted">{fallback.toFixed(3)}</td>
                </tr>
              ))}
              <tr>
                <td className="py-1 pr-3">{t('ml.lab.threshold.cost')}</td>
                <td className="py-1 pr-3 font-mono tabular-nums">{at.cost.toLocaleString(lang)}</td>
                <td className="py-1 font-mono tabular-nums text-muted">
                  {atDefault.cost.toLocaleString(lang)}
                </td>
              </tr>
            </tbody>
          </table>

          <p className="font-mono text-[0.68rem] text-muted">
            TP {at.tp} · FP {at.fp} · FN {at.fn} · TN {at.tn}
          </p>
        </div>
      </div>

      <p className="text-xs text-muted">{t('ml.lab.threshold.note')}</p>
      {/* V75: the slider used to stay in this panel; it now decides elsewhere too. */}
      {!analysis.oneVsRest && (
        <p
          className="text-xs"
          data-testid="threshold-applies"
          data-applied={choice.threshold !== 0.5}
        >
          {t(choice.threshold !== 0.5 ? 'ml.lab.rule.panelApplies' : 'ml.lab.rule.panelDefault')}
        </p>
      )}
    </section>
  );
}
