/**
 * V75: the decision that travels with the model.
 *
 * A model gives a probability; a decision is a probability plus a rule. Until
 * this wave, two rules set in the lab stayed in their panels: the threshold of
 * a binary model (V53) and the conformal quantile (V57). A scored file was
 * decided at 0.5 whatever the slider said, and carried no set and no interval.
 * The multiclass policy (thresholds per class, abstention) already travelled;
 * this module does the same for the other two, and nothing else: no new
 * statistics, only the application of figures the lab already computed.
 *
 * What is carried is the figure AND where it comes from. A threshold leaves
 * with the costs that were beside it. A quantile leaves with its level, the
 * rows that calibrated it and the coverage measured when it was exported. On
 * other rows that coverage is a reading, never a promise: the guarantee needs
 * rows exchangeable with the calibration ones, and a later batch need not be.
 */
import { classificationSets, wilsonInterval } from '@/features/ml/train/conformal';
import { thresholdMetrics, type ThresholdMetrics } from '@/features/ml/train/threshold';

/** The cut of a binary model, with the costs that were set beside it. */
export interface ThresholdRule {
  threshold: number;
  costFp: number;
  costFn: number;
}

/** The conformal quantile, with what an honest reading of it needs. */
export interface ConformalRule {
  /** Miscoverage rate: the sets aim at 1 − alpha. */
  alpha: number;
  qHat: number;
  /** Rows of the smaller test half, which calibrated the measured coverage. */
  calibrationRows: number;
  testRows: number;
  /** Coverage measured on the test split when the rule was taken. */
  coverage: number;
}

export interface DecisionRule {
  threshold?: ThresholdRule;
  conformal?: ConformalRule;
}

export function isEmptyRule(rule: DecisionRule | undefined): boolean {
  return !rule || (!rule.threshold && !rule.conformal);
}

const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);
const share = (value: unknown): value is number => finite(value) && value >= 0 && value <= 1;
const count = (value: unknown): value is number =>
  finite(value) && Number.isInteger(value) && value > 0;

/** What a rule is checked against: the model it claims to belong to. */
export interface RuleContext {
  isClassification: boolean;
  classCount: number;
  hasProbabilities: boolean;
}

/**
 * Reads a rule out of an export. Anything that is not a complete rule for
 * this model is refused by name: a half-read rule would decide rows on a
 * figure nobody chose. An absent or empty block is no rule at all.
 */
export function parseDecisionRule(raw: unknown, context: RuleContext): DecisionRule | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new Error('bad-manifest');
  }
  const data = raw as { threshold?: unknown; conformal?: unknown };
  const rule: DecisionRule = {};

  if (data.threshold !== undefined) {
    const t = data.threshold as Partial<ThresholdRule> | null;
    if (
      typeof t !== 'object' ||
      t === null ||
      !context.isClassification ||
      context.classCount !== 2 ||
      !context.hasProbabilities ||
      !finite(t.threshold) ||
      // V83: 0 and 1 are cuts the panel can suggest (flag every row, flag
      // only the rows scored at exactly 1), so the export writes them.
      t.threshold < 0 ||
      t.threshold > 1 ||
      !finite(t.costFp) ||
      t.costFp < 0 ||
      !finite(t.costFn) ||
      t.costFn < 0
    ) {
      throw new Error('bad-manifest');
    }
    rule.threshold = { threshold: t.threshold, costFp: t.costFp, costFn: t.costFn };
  }

  if (data.conformal !== undefined) {
    const c = data.conformal as Partial<ConformalRule> | null;
    if (
      typeof c !== 'object' ||
      c === null ||
      (context.isClassification && !context.hasProbabilities) ||
      !finite(c.alpha) ||
      c.alpha <= 0 ||
      c.alpha >= 1 ||
      !finite(c.qHat) ||
      c.qHat < 0 ||
      // A classifier's score is 1 − p: it cannot leave [0, 1].
      (context.isClassification && c.qHat > 1) ||
      !count(c.calibrationRows) ||
      !count(c.testRows) ||
      !share(c.coverage)
    ) {
      throw new Error('bad-manifest');
    }
    rule.conformal = {
      alpha: c.alpha,
      qHat: c.qHat,
      calibrationRows: c.calibrationRows,
      testRows: c.testRows,
      coverage: c.coverage,
    };
  }

  return isEmptyRule(rule) ? undefined : rule;
}

/** What the threshold did to one scored file. */
export interface AppliedThreshold extends ThresholdRule {
  rows: number;
  /** Rows decided as the positive class at the threshold. */
  positives: number;
  /** Rows whose decision is not the model's own answer. */
  changed: number;
  /** On the labelled rows of the file: the cut and the model's answer, side by side. */
  labelled?: { rows: number; atThreshold: ThresholdMetrics; atDefault: ThresholdMetrics };
}

/**
 * Decides each row at the cut. `raw` is the model's own answer (the class of
 * highest probability), kept so the rows the threshold moved can be counted
 * rather than guessed.
 */
export function applyThreshold(
  positiveProbabilities: readonly number[],
  raw: readonly number[],
  rule: ThresholdRule,
): { decisions: number[]; positives: number; changed: number } {
  const decisions = positiveProbabilities.map((p) => (p >= rule.threshold ? 1 : 0));
  let positives = 0;
  let changed = 0;
  decisions.forEach((decision, row) => {
    positives += decision;
    if (decision !== raw[row]) changed += 1;
  });
  return { decisions, positives, changed };
}

/**
 * Errors and cost of decisions already taken, in the shape the threshold
 * panel uses. A decision is 0 or 1, so reading it « at 0.5 » is reading it.
 */
export function decisionMetrics(
  truth: number[],
  decisions: number[],
  rule: ThresholdRule,
  threshold: number,
): ThresholdMetrics {
  return { ...thresholdMetrics(truth, decisions, 0.5, rule.costFp, rule.costFn), threshold };
}

/** What the quantile gave on one scored file. */
export interface AppliedConformal extends ConformalRule {
  rows: number;
  /** Classification: rows by size of their set. Absent for a regression. */
  sets?: { empty: number; single: number; several: number };
  /** Regression: every interval is the prediction ± this. */
  halfWidth?: number;
  /** On the labelled rows: the coverage observed, with how far it could move. */
  labelled?: { rows: number; covered: number; coverage: number; lo: number; hi: number };
}

/** The classes of each row's set, as indices. Same rule as the panel's. */
export function setsFor(probabilities: readonly number[][], rule: ConformalRule): number[][] {
  return classificationSets(probabilities, rule.qHat);
}

export function summarizeSets(sets: readonly number[][]): {
  empty: number;
  single: number;
  several: number;
} {
  let empty = 0;
  let single = 0;
  let several = 0;
  for (const set of sets) {
    if (set.length === 0) empty += 1;
    else if (set.length === 1) single += 1;
    else several += 1;
  }
  return { empty, single, several };
}

/** Coverage on labelled rows, with the interval a small batch deserves. */
export function labelledCoverage(covered: number, rows: number) {
  const coverage = covered / rows;
  const interval = wilsonInterval(coverage, rows);
  return { rows, covered, coverage, lo: interval.lo, hi: interval.hi };
}
