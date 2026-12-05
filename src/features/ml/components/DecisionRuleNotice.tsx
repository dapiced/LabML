import { useTranslation } from 'react-i18next';
import { conformalAppliedLines, thresholdLines } from '@/features/ml/train/decision-rule-text';
import type { BatchScore } from '@/features/ml/train/score';

/**
 * V75: what the chosen threshold and the conformal quantile did to a scored
 * file, counted. Renders nothing when no rule applied, which is every file
 * scored before this wave and every file scored with the defaults since.
 */
export function DecisionRuleNotice({ result }: { result: BatchScore }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? 'en';
  const threshold = thresholdLines(result, t, lang);
  const conformal = conformalAppliedLines(result, t, lang);
  if (threshold.length === 0 && conformal.length === 0) return null;

  return (
    <div
      data-testid="decision-rule"
      className="flex max-w-3xl flex-col gap-2 rounded-xl border border-line bg-surface-2 p-3 text-xs"
    >
      {threshold.length > 0 && (
        <div
          className="flex flex-col gap-1"
          data-testid="decision-rule-threshold"
          data-changed={result.threshold?.changed}
        >
          {threshold.map((line, index) => (
            <p key={index} className={index === 0 ? 'font-medium' : 'text-muted'}>
              {line}
            </p>
          ))}
          {result.metrics && <p className="text-muted">{t('ml.lab.rule.tableNote')}</p>}
        </div>
      )}
      {conformal.length > 0 && (
        <div className="flex flex-col gap-1" data-testid="decision-rule-conformal">
          {conformal.map((line, index) => (
            <p key={index} className={index === 0 ? 'font-medium' : 'text-muted'}>
              {line}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}
