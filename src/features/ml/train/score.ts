/**
 * Batch scoring — the production gesture: after a run, a NEW file is scored by
 * a trained model, entirely in the browser. Predictions for every row, and
 * when the file carries the target column, an honest metrics comparison
 * against the held-out test set. Rows whose label was never seen in training
 * are predicted but excluded from the metrics (and counted).
 */
import { isMissing, parseNumber } from '@/features/ml/data/infer';
import { scoreModel, type TrainArtifacts } from '@/features/ml/train/trainer';
import type { TrainedModel } from '@/features/ml/train/models';
import { countFilled, type FilledColumn, type FittedPipeline } from '@/features/ml/train/pipeline';
import type { Cell } from '@/features/ml/data/types';
import type { MetricMap, ModelKey } from '@/features/ml/train/types';
import { csvCell } from '@/lib/csv';
import {
  checkProduction,
  type ProductionCheck,
  type ProductionReference,
} from '@/features/ml/train/production-check';
import {
  applyMulticlassPolicy,
  evaluateMulticlassPolicy,
  type MulticlassDecisionMetrics,
  type MulticlassDecisionPolicy,
} from '@/features/ml/train/multiclass-decision';
import {
  applyThreshold,
  decisionMetrics,
  labelledCoverage,
  setsFor,
  summarizeSets,
  type AppliedConformal,
  type DecisionRule,
  type AppliedThreshold,
} from '@/features/ml/train/decision-rule';

const PREVIEW_ROWS = 8;

/** V61: what a batch is read against, beyond the test metrics. */
export interface ProductionContext {
  /** Null when the export predates format 5, or the run cannot build one. */
  reference: ProductionReference | null;
  /** Test rows behind the reference metrics, for an export with no reference. */
  testRows?: number | null;
}

export interface BatchScore {
  fileName: string;
  model: ModelKey;
  rowCount: number;
  hasTarget: boolean;
  /** Labeled rows actually used for the metrics (target present only). */
  labeledRows: number;
  /** Rows whose target label was never seen in training (classification). */
  unknownLabels: number;
  /** Metrics on the new batch's labeled rows (target present only). */
  metrics?: MetricMap;
  /** The same model's held-out test metrics, recomputed for the comparison. */
  testMetrics: MetricMap;
  /** Label-independent policy coverage over every scored row. */
  decisionSummary?: { rows: number; decided: number; abstained: number; coverage: number };
  /** Policy metrics on known labeled rows; absent when labels are unavailable. */
  decision?: MulticlassDecisionMetrics;
  /** V75: what the chosen threshold of a binary model did to this file. */
  threshold?: AppliedThreshold;
  /** V75: the prediction sets or intervals written, and their coverage here. */
  conformal?: AppliedConformal;
  /** V61: the three production signals and their verdict. */
  check?: ProductionCheck;
  /** V71: the cells the encoder filled in this file, per column. */
  filled?: FilledColumn[];
  preview: {
    predicted: string;
    actual?: string;
    proba?: number;
    rawPredicted?: string;
    policyPredicted?: string | null;
    decisionStatus?: 'decided' | 'abstained';
    /** V75: the decision at the chosen threshold, when one applies. */
    thresholdPredicted?: string;
  }[];
  /** Full predictions: every original column + predicted (+ probabilities). */
  csv: string;
  /** V65: the columns of the scored file, for the submission to pick its identifier. */
  header?: string[];
  /** V65: whether the model gives probabilities, which decides the forms offered. */
  hasProbabilities?: boolean;
  classCount?: number;
  /** V65: the class a binary probability speaks of: the second one. */
  positiveClass?: string;
  isClassification?: boolean;
}

/**
 * Everything needed to score raw rows — built from a live run's artifacts,
 * or rebuilt from an imported export (v22). Same code path either way.
 */
export interface RowScorer {
  model: TrainedModel;
  specs: FittedPipeline['specs'];
  transformRow(record: Record<string, Cell>): number[];
  classes: string[];
  isClassification: boolean;
  decisionPolicy?: MulticlassDecisionPolicy;
  /** V75: the binary threshold and the conformal quantile, when chosen. */
  decisionRule?: DecisionRule;
}

/** Source columns the fitted pipeline needs, in fitting order. */
export function requiredColumnsOf(specs: FittedPipeline['specs']): string[] {
  return [...new Set(specs.map((spec) => spec.name))];
}

export function requiredColumns(artifacts: TrainArtifacts): string[] {
  return requiredColumnsOf(artifacts.pipeline.specs);
}

export function scoreBatch(
  artifacts: TrainArtifacts,
  modelKey: ModelKey,
  target: string,
  fileName: string,
  header: string[],
  columns: Cell[][],
  decisionPolicy?: MulticlassDecisionPolicy,
  production?: ProductionContext,
  decisionRule?: DecisionRule,
): BatchScore {
  const model = artifacts.models.get(modelKey);
  if (!model) throw new Error('model-not-found');
  const referenceMetrics = scoreModel(
    model,
    artifacts.testX,
    artifacts.testY,
    artifacts.isClassification,
    artifacts.classes.length,
  ).metrics;
  return scoreRows(
    {
      model,
      specs: artifacts.pipeline.specs,
      transformRow: artifacts.pipeline.transformRow,
      classes: artifacts.classes,
      isClassification: artifacts.isClassification,
      ...(decisionPolicy ? { decisionPolicy } : {}),
      ...(decisionRule ? { decisionRule } : {}),
    },
    modelKey,
    referenceMetrics,
    target,
    fileName,
    header,
    columns,
    production ?? { reference: null, testRows: artifacts.testY.length },
  );
}

/**
 * The rows of a parsed file through a scorer: the encoded matrix, the
 * predictions, and the probabilities when the family gives them. Shared by
 * the batch score and the submission (V65), so both read a file the same way.
 */
export function predictRows(
  scorer: Pick<RowScorer, 'model' | 'specs' | 'transformRow' | 'isClassification'>,
  header: string[],
  columns: Cell[][],
): {
  index: Map<string, number>;
  required: string[];
  rowCount: number;
  X: number[][];
  predictions: number[];
  probabilities: number[][] | null;
} {
  const { model, isClassification } = scorer;
  const index = new Map(header.map((name, i) => [name, i]));
  const missing = requiredColumnsOf(scorer.specs).filter((name) => !index.has(name));
  if (missing.length > 0) throw new Error(`missing-columns:${missing.join(', ')}`);

  const rowCount = columns[0]?.length ?? 0;
  if (rowCount === 0) throw new Error('empty');

  const required = requiredColumnsOf(scorer.specs);
  const X: number[][] = [];
  for (let r = 0; r < rowCount; r++) {
    const record: Record<string, Cell> = {};
    for (const name of required) {
      record[name] = columns[index.get(name)!][r];
    }
    X.push(scorer.transformRow(record));
  }

  // V37: one pass where the family offers one (k-NN) — same numbers, half the
  // neighbour searches. See `predictWithProba` on TrainedModel.
  const both = model.predictWithProba?.(X) ?? null;
  const predictions = both?.labels ?? model.predict(X);
  const probabilities =
    isClassification && model.predictProba ? (both?.proba ?? model.predictProba(X)) : null;
  return { index, required, rowCount, X, predictions, probabilities };
}

/** Scores a parsed file with any RowScorer; `referenceMetrics` fills the
 * honest comparison column (held-out test of the live or exporting run). */
export function scoreRows(
  scorer: RowScorer,
  modelKey: ModelKey,
  referenceMetrics: MetricMap,
  target: string,
  fileName: string,
  header: string[],
  columns: Cell[][],
  production?: ProductionContext,
): BatchScore {
  const { model, classes, isClassification } = scorer;

  const { index, required, rowCount, X, predictions, probabilities } = predictRows(
    scorer,
    header,
    columns,
  );
  const label = (value: number): string =>
    isClassification ? (classes[value] ?? String(value)) : String(value);

  // Metrics on the labeled subset, when the file carries the target column.
  const targetAt = index.get(target);
  const hasTarget = targetAt !== undefined;
  let labeledRows = 0;
  let unknownLabels = 0;
  let metrics: MetricMap | undefined;
  const actuals: (string | null)[] = [];
  const labelledAt: number[] = [];
  let labelledTruth: number[] = [];
  if (hasTarget) {
    const classIndex = new Map(classes.map((name, i) => [name, i]));
    const subX: number[][] = [];
    const subY: number[] = [];
    for (let r = 0; r < rowCount; r++) {
      labelledAt.push(-1);
      const raw = columns[targetAt!][r];
      actuals.push(isMissing(raw) ? null : (raw as string).trim());
      if (isMissing(raw)) continue;
      const value = (raw as string).trim();
      if (isClassification) {
        const encoded = classIndex.get(value);
        if (encoded === undefined) {
          unknownLabels += 1;
          continue;
        }
        subX.push(X[r]);
        subY.push(encoded);
        labelledAt[r] = r;
      } else {
        const parsed = parseNumber(value);
        if (parsed === null) continue;
        subX.push(X[r]);
        subY.push(parsed);
        labelledAt[r] = r;
      }
    }
    labeledRows = subY.length;
    labelledTruth = subY;
    if (labeledRows > 0) {
      metrics = scoreModel(model, subX, subY, isClassification, classes.length).metrics;
    }
  }

  // V61: the batch read against what the model was exported with.
  const check = production
    ? checkProduction(production.reference, {
        header: required,
        columns: required.map((name) => columns[index.get(name)!]),
        predictions,
        ...(labelledTruth.length > 0 && {
          labelled: {
            predictions: labelledAt.filter((row) => row >= 0).map((row) => predictions[row]),
            truth: labelledTruth,
          },
        }),
        isClassification,
        fallback: {
          rows: production.testRows ?? null,
          ...(referenceMetrics.accuracy !== undefined && { accuracy: referenceMetrics.accuracy }),
        },
      })
    : undefined;

  // V71: a scored file is filled like the training rows were, and says so.
  const filled = countFilled(scorer.specs, (column) => columns[index.get(column) ?? -1], null);

  const testMetrics = referenceMetrics;
  const policyDecisions =
    scorer.decisionPolicy && probabilities
      ? probabilities.map((row) => applyMulticlassPolicy(row, scorer.decisionPolicy!))
      : null;
  const decisionSummary = policyDecisions
    ? {
        rows: policyDecisions.length,
        decided: policyDecisions.filter((item) => item.status === 'decided').length,
        abstained: policyDecisions.filter((item) => item.status === 'abstained').length,
        coverage:
          policyDecisions.length === 0
            ? 0
            : policyDecisions.filter((item) => item.status === 'decided').length /
              policyDecisions.length,
      }
    : undefined;
  const decision =
    scorer.decisionPolicy && probabilities && hasTarget && labeledRows > 0
      ? evaluateMulticlassPolicy(
          actuals.flatMap((actual) =>
            actual === null ? [] : [classes.indexOf(actual)].filter((value) => value >= 0),
          ),
          probabilities.filter(
            (_, row) => actuals[row] !== null && classes.includes(actuals[row]!),
          ),
          scorer.decisionPolicy,
        )
      : undefined;

  // V75: the threshold and the quantile the user chose, applied and counted.
  // A rule that cannot apply to this model is a refusal, never a silent skip:
  // the caller would believe its file was decided at the cut.
  const rule = scorer.decisionRule;
  if (rule?.threshold && !(isClassification && classes.length === 2 && probabilities)) {
    throw new Error('bad-policy');
  }
  if (rule?.conformal && isClassification && !probabilities) throw new Error('bad-policy');
  const labelledRows = labelledAt.filter((row) => row >= 0);

  const cut = rule?.threshold && probabilities ? rule.threshold : null;
  const cutDecisions = cut
    ? applyThreshold(
        probabilities!.map((row) => row[1] ?? 0),
        predictions,
        cut,
      )
    : null;
  const threshold: AppliedThreshold | undefined =
    cut && cutDecisions
      ? {
          ...cut,
          rows: rowCount,
          positives: cutDecisions.positives,
          changed: cutDecisions.changed,
          ...(labelledRows.length > 0 && {
            labelled: {
              rows: labelledRows.length,
              atThreshold: decisionMetrics(
                labelledTruth,
                labelledRows.map((row) => cutDecisions.decisions[row]),
                cut,
                cut.threshold,
              ),
              atDefault: decisionMetrics(
                labelledTruth,
                labelledRows.map((row) => predictions[row]),
                cut,
                0.5,
              ),
            },
          }),
        }
      : undefined;

  const quantile = rule?.conformal ?? null;
  const sets = quantile && probabilities ? setsFor(probabilities, quantile) : null;
  let conformal: AppliedConformal | undefined;
  if (quantile) {
    const covered = labelledRows.filter((row, k) =>
      sets
        ? sets[row].includes(labelledTruth[k])
        : Math.abs(labelledTruth[k] - predictions[row]) <= quantile.qHat + 1e-12,
    ).length;
    conformal = {
      ...quantile,
      rows: rowCount,
      ...(sets ? { sets: summarizeSets(sets) } : { halfWidth: quantile.qHat }),
      ...(labelledRows.length > 0 && { labelled: labelledCoverage(covered, labelledRows.length) }),
    };
  }

  const preview = predictions.slice(0, PREVIEW_ROWS).map((value, r) => ({
    predicted: label(value),
    ...(hasTarget && actuals[r] !== null ? { actual: actuals[r]! } : {}),
    ...(probabilities ? { proba: probabilities[r][value] ?? 0 } : {}),
    ...(policyDecisions
      ? {
          rawPredicted: label(policyDecisions[r].rawClass),
          policyPredicted:
            policyDecisions[r].policyClass === null ? null : label(policyDecisions[r].policyClass),
          decisionStatus: policyDecisions[r].status,
        }
      : {}),
    ...(cutDecisions ? { thresholdPredicted: label(cutDecisions.decisions[r]) } : {}),
  }));

  // The exportable file keeps every original column so it re-joins cleanly.
  const csvHeader = [
    ...header,
    'predicted',
    ...(probabilities ? classes.map((name) => `p_${name}`) : []),
    ...(policyDecisions ? ['policy_decision', 'decision_status'] : []),
    // V75: `predicted` stays the model's own answer in every scored file; the
    // decision at the cut sits beside it, so a default file is unchanged and
    // the rows a threshold moved can be filtered.
    ...(cutDecisions ? ['threshold_decision'] : []),
    ...(quantile
      ? sets
        ? ['prediction_set', 'set_size']
        : ['interval_low', 'interval_high']
      : []),
  ];
  const lines = [csvHeader.map(csvCell).join(',')];
  for (let r = 0; r < rowCount; r++) {
    const cells = header.map((_, c) => csvCell(columns[c][r] ?? ''));
    cells.push(csvCell(label(predictions[r])));
    if (probabilities) cells.push(...probabilities[r].map((p) => p.toFixed(4)));
    if (policyDecisions) {
      const policyClass = policyDecisions[r].policyClass;
      cells.push(csvCell(policyClass === null ? '' : label(policyClass)));
      cells.push(policyDecisions[r].status);
    }
    if (cutDecisions) cells.push(csvCell(label(cutDecisions.decisions[r])));
    if (quantile && sets) {
      cells.push(csvCell(sets[r].map(label).join(' | ')));
      cells.push(String(sets[r].length));
    } else if (quantile) {
      cells.push(String(predictions[r] - quantile.qHat), String(predictions[r] + quantile.qHat));
    }
    lines.push(cells.join(','));
  }

  return {
    fileName,
    model: modelKey,
    rowCount,
    hasTarget,
    labeledRows,
    unknownLabels,
    metrics,
    testMetrics,
    ...(decisionSummary ? { decisionSummary } : {}),
    ...(decision ? { decision } : {}),
    ...(threshold ? { threshold } : {}),
    ...(conformal ? { conformal } : {}),
    ...(check ? { check } : {}),
    ...(filled.length > 0 ? { filled } : {}),
    preview,
    csv: lines.join('\n'),
    header,
    hasProbabilities: probabilities !== null,
    classCount: classes.length,
    ...(isClassification && classes.length === 2 && { positiveClass: classes[1] }),
    isClassification,
  };
}
