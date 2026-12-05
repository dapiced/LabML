/**
 * V75: the decision rule as sentences, shared by the live batch panel and the
 * imported one so the two cannot describe the same file differently.
 */
import type { DecisionRule } from '@/features/ml/train/decision-rule';
import type { BatchScore } from '@/features/ml/train/score';

type Translate = (key: string, options?: Record<string, unknown>) => string;

const pct = (share: number, lang: string, digits = 1) =>
  (share * 100).toLocaleString(lang, { maximumFractionDigits: digits });
const num = (value: number, lang: string, digits = 3) =>
  value.toLocaleString(lang, { maximumFractionDigits: digits });
/**
 * Four decimals at most: a threshold suggested for costs is a probability of
 * a validation row (0.3937), and printing it as 0.39 would name a cut that is
 * not the one applied.
 */
const cut = (threshold: number, lang: string) =>
  threshold.toLocaleString(lang, { minimumFractionDigits: 2, maximumFractionDigits: 4 });

/** What the threshold did to a scored file. Empty when none applied. */
export function thresholdLines(result: BatchScore, t: Translate, lang: string): string[] {
  const applied = result.threshold;
  if (!applied) return [];
  const lines = [
    t('ml.lab.rule.thresholdApplied', {
      threshold: cut(applied.threshold, lang),
      positives: applied.positives.toLocaleString(lang),
      rows: applied.rows.toLocaleString(lang),
      positive: result.positiveClass ?? '',
      changed: applied.changed.toLocaleString(lang),
    }),
  ];
  const labelled = applied.labelled;
  if (!labelled) return [...lines, t('ml.lab.rule.thresholdUnlabelled')];
  const { atThreshold, atDefault } = labelled;
  lines.push(
    t('ml.lab.rule.thresholdLabelled', {
      rows: labelled.rows.toLocaleString(lang),
      costFp: num(applied.costFp, lang),
      costFn: num(applied.costFn, lang),
      cost: num(atThreshold.cost, lang),
      costDefault: num(atDefault.cost, lang),
      recall: pct(atThreshold.recall, lang),
      recallDefault: pct(atDefault.recall, lang),
      precision: pct(atThreshold.precision, lang),
      precisionDefault: pct(atDefault.precision, lang),
    }),
    t(
      atThreshold.cost < atDefault.cost
        ? 'ml.lab.rule.thresholdPaid'
        : atThreshold.cost > atDefault.cost
          ? 'ml.lab.rule.thresholdCostMore'
          : 'ml.lab.rule.thresholdEven',
    ),
  );
  return lines;
}

/** The sets or intervals written into a scored file. Empty when none applied. */
export function conformalAppliedLines(result: BatchScore, t: Translate, lang: string): string[] {
  const applied = result.conformal;
  if (!applied) return [];
  const target = pct(1 - applied.alpha, lang, 0);
  const lines = [
    applied.sets
      ? t('ml.lab.rule.setsApplied', {
          target,
          single: applied.sets.single.toLocaleString(lang),
          several: applied.sets.several.toLocaleString(lang),
          empty: applied.sets.empty.toLocaleString(lang),
        })
      : t('ml.lab.rule.intervalsApplied', {
          target,
          half: num(applied.halfWidth ?? applied.qHat, lang),
        }),
  ];
  const labelled = applied.labelled;
  if (!labelled) {
    return [
      ...lines,
      t('ml.lab.rule.coverageUnlabelled', {
        announced: pct(applied.coverage, lang),
        testRows: applied.testRows.toLocaleString(lang),
      }),
    ];
  }
  lines.push(
    t('ml.lab.rule.coverageLabelled', {
      rows: labelled.rows.toLocaleString(lang),
      coverage: pct(labelled.coverage, lang),
      lo: pct(labelled.lo, lang),
      hi: pct(labelled.hi, lang),
      announced: pct(applied.coverage, lang),
    }),
  );
  // Only the reading that breaks the promise is called out: above the target
  // the sets are wider than needed, which costs nothing to whoever reads them.
  if (labelled.hi < 1 - applied.alpha) lines.push(t('ml.lab.rule.coverageBelow'));
  return lines;
}

/** What an export carries, for the import panel. */
export function manifestRuleLines(rule: DecisionRule, t: Translate, lang: string): string[] {
  const lines: string[] = [];
  if (rule.threshold) {
    lines.push(
      t('ml.lab.rule.manifestThreshold', {
        threshold: cut(rule.threshold.threshold, lang),
        costFp: num(rule.threshold.costFp, lang),
        costFn: num(rule.threshold.costFn, lang),
      }),
    );
  }
  if (rule.conformal) {
    lines.push(
      t('ml.lab.rule.manifestConformal', {
        target: pct(1 - rule.conformal.alpha, lang, 0),
        coverage: pct(rule.conformal.coverage, lang),
        testRows: rule.conformal.testRows.toLocaleString(lang),
      }),
    );
  }
  return lines;
}

/** The short form the export bar shows: what the next export will carry. */
export function exportRuleParts(rule: DecisionRule, t: Translate, lang: string): string[] {
  return [
    ...(rule.threshold
      ? [t('ml.lab.rule.exportThreshold', { threshold: cut(rule.threshold.threshold, lang) })]
      : []),
    ...(rule.conformal
      ? [t('ml.lab.rule.exportConformal', { target: pct(1 - rule.conformal.alpha, lang, 0) })]
      : []),
  ];
}
