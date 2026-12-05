import type { GroupAuditOutcome } from '@/features/ml/train/group-audit';
import type { Cell, ParseResultPayload, TargetAnalysis } from '@/features/ml/data/types';
import type { ImportedManifest } from '@/features/ml/train/deserialize';
import type { ExplorationPayload } from '@/features/ml/unsupervised/explore';
import type { ForecastPayload } from '@/features/ml/timeseries/run';
import type { BatchScore } from '@/features/ml/train/score';
import type { Submission, SubmissionForm } from '@/features/ml/train/submission';
import type { SegmentAnalysis } from '@/features/ml/train/segments';
import type { TunableKey, TuneOutcome } from '@/features/ml/train/search';
import type { LearningCurveOutcome } from '@/features/ml/train/learning-curve';
import type { RobustRankResult } from '@/features/ml/train/robust';
import type { ThresholdAnalysis } from '@/features/ml/train/threshold-analysis';
import type { ConformalOutcome } from '@/features/ml/train/conformal-analysis';
import type {
  MulticlassDecisionAnalysis,
  MulticlassDecisionTestResult,
} from '@/features/ml/train/multiclass-decision-analysis';
import type { MulticlassDecisionPolicy } from '@/features/ml/train/multiclass-decision';
import type { DecisionRule } from '@/features/ml/train/decision-rule';
import type { UncertaintyAnalysis } from '@/features/ml/train/uncertainty';
import type { ShapleyExplanation } from '@/features/ml/train/shapley';
import type { GlassBoxPayload } from '@/features/ml/train/glass-box';
import type { CounterfactualPayload } from '@/features/ml/train/counterfactual';
import type {
  InsightsPayload,
  MetricMap,
  ModelKey,
  ModelResult,
  TrainConfig,
  TrainSummary,
  WhatIfResult,
} from '@/features/ml/train/types';

/** Messages accepted by the data/training worker. */
export type WorkerRequest =
  | { kind: 'parse-file'; file: File }
  | { kind: 'parse-url'; url: string; name: string }
  // Reopening a dataset stored in the browser (v19 persistent projects).
  | { kind: 'parse-text'; text: string; name: string }
  | { kind: 'export-dataset' }
  | { kind: 'analyze-target'; target: string }
  | { kind: 'train'; config: TrainConfig }
  | { kind: 'cancel-train' }
  | { kind: 'model-insights'; model: ModelKey }
  | { kind: 'what-if'; model: ModelKey; values: Record<string, Cell> }
  | { kind: 'explain'; model: ModelKey; values: Record<string, Cell> }
  /** V66: the same row, replayed step by step through the inspected model. */
  | { kind: 'replay'; model: ModelKey; values: Record<string, Cell> }
  /** V68: the smallest change of that row that makes the model answer another class. */
  | {
      kind: 'counterfactual';
      model: ModelKey;
      values: Record<string, string>;
      locked: string[];
      target: number | null;
    }
  | { kind: 'tune'; model: TunableKey; config: TrainConfig }
  | { kind: 'cancel-tune' }
  // v26: learning curve — retrain on growing seeded prefixes of the train split.
  | { kind: 'learning-curve'; model: ModelKey; config: TrainConfig }
  | { kind: 'cancel-curve' }
  // v35: robust ranking — 5×2 CV on train+validation; the test set stays out.
  | { kind: 'robust-rank'; config: TrainConfig }
  | { kind: 'cancel-robust' }
  | { kind: 'explore'; features: string[]; seed: number }
  | { kind: 'forecast'; dateColumn: string; valueColumn: string }
  | {
      kind: 'export-model';
      model: ModelKey;
      decisionPolicy?: MulticlassDecisionPolicy;
      /** V75: the binary threshold and the conformal quantile in force. */
      decisionRule?: DecisionRule;
    }
  | { kind: 'export-predictions'; model: ModelKey }
  /** V64: the run as a scikit-learn script. The store sends what the worker does not keep. */
  | {
      kind: 'export-python';
      appVersion: string;
      classWeighting: boolean;
      models: { key: ModelKey; metrics: MetricMap; trainedRows?: number }[];
    }
  | {
      kind: 'score-batch-file';
      file: File;
      model: ModelKey;
      decisionPolicy?: MulticlassDecisionPolicy;
      /** V75: the binary threshold and the conformal quantile in force. */
      decisionRule?: DecisionRule;
    }
  | {
      kind: 'score-batch-url';
      url: string;
      name: string;
      model: ModelKey;
      decisionPolicy?: MulticlassDecisionPolicy;
      /** V75: the binary threshold and the conformal quantile in force. */
      decisionRule?: DecisionRule;
    }
  /**
   * V65: the last file scored by the live run, as a file a platform accepts.
   * `idColumn` null numbers the rows from 1; `refit` fits the family again on
   * every labelled row first.
   */
  | {
      kind: 'build-submission';
      idColumn: string | null;
      idName: string;
      predictionName: string;
      form: SubmissionForm;
      refit: boolean;
    }
  | { kind: 'threshold-analysis'; model: ModelKey; focusClass?: number }
  | { kind: 'multiclass-decision-analysis'; model: ModelKey }
  | {
      kind: 'multiclass-decision-test';
      model: ModelKey;
      policy: MulticlassDecisionPolicy;
      exploratory: boolean;
    }
  | { kind: 'segment-analysis'; model: ModelKey }
  | { kind: 'uncertainty-analysis' }
  /** V57: prediction sets or intervals of one model, at miscoverage `alpha`. */
  | { kind: 'conformal-analysis'; model: ModelKey; alpha: number }
  /** V59: one column the user designates, audited group by group. */
  | { kind: 'group-audit'; model: ModelKey; column: string; threshold?: number }
  // v22: an exported model comes back to score files, no retraining.
  | { kind: 'load-model'; text: string }
  | { kind: 'score-imported-file'; file: File }
  | { kind: 'score-imported-url'; url: string; name: string };

/** Messages emitted by the data/training worker. */
export type WorkerResponse =
  | { kind: 'progress'; rows: number }
  | { kind: 'parsed'; payload: ParseResultPayload }
  | { kind: 'target-analyzed'; payload: TargetAnalysis }
  | { kind: 'model-start'; key: ModelKey; index: number; total: number }
  | { kind: 'model-result'; result: ModelResult }
  | { kind: 'train-complete'; summary: TrainSummary }
  | { kind: 'train-cancelled' }
  | { kind: 'insights'; payload: InsightsPayload }
  | { kind: 'what-if-result'; payload: WhatIfResult }
  | { kind: 'explanation'; payload: ShapleyExplanation }
  | { kind: 'replay-result'; payload: GlassBoxPayload }
  // null = a regression: there is no other class to reach.
  | { kind: 'counterfactual-result'; payload: CounterfactualPayload | null }
  | { kind: 'tune-progress'; done: number; total: number; bestCv: number | null }
  | { kind: 'tune-complete'; payload: TuneOutcome }
  | { kind: 'tune-cancelled' }
  | { kind: 'curve-progress'; done: number; total: number }
  // null = refused by name (baseline, or a ladder with a single rung).
  | { kind: 'curve-complete'; payload: LearningCurveOutcome | null }
  | { kind: 'curve-cancelled' }
  | { kind: 'robust-progress'; done: number; total: number }
  | { kind: 'robust-complete'; payload: RobustRankResult }
  | { kind: 'robust-cancelled' }
  | { kind: 'explore-result'; payload: ExplorationPayload }
  | { kind: 'forecast-result'; payload: ForecastPayload }
  | { kind: 'model-json'; model: ModelKey; json: string | null }
  | { kind: 'predictions-csv'; model: ModelKey; csv: string }
  | { kind: 'python-script'; name: string; content: string }
  | { kind: 'batch-scored'; payload: BatchScore }
  | { kind: 'submission-built'; payload: Submission }
  // Dedicated channel: a refused submission leaves the scored batch in place.
  | { kind: 'submission-error'; message: string }
  // The current dataset rebuilt as CSV, for local persistence.
  | { kind: 'dataset-csv'; csv: string }
  // null = not applicable (multiclass, regression, or no probabilities).
  | { kind: 'threshold-result'; payload: ThresholdAnalysis | null }
  // null = no validation split, binary/regression, or no probabilities.
  | { kind: 'multiclass-decision-result'; payload: MulticlassDecisionAnalysis | null }
  // Test probabilities stay private; only aggregate metrics cross the worker boundary.
  | {
      kind: 'multiclass-decision-tested';
      model: ModelKey;
      payload: MulticlassDecisionTestResult;
    }
  // null = nothing sliceable (no categorical column, tiny test set).
  | { kind: 'segments-result'; payload: SegmentAnalysis | null }
  // null = tiny test set — no interval theater.
  | { kind: 'uncertainty-result'; payload: UncertaintyAnalysis | null }
  | { kind: 'conformal-result'; payload: ConformalOutcome | null }
  | { kind: 'group-audit-result'; payload: GroupAuditOutcome | null }
  // Dedicated channel: a bad batch file must not tear down the run state.
  | { kind: 'batch-error'; message: string }
  // v22 import flow — its errors never touch the run or dataset state.
  | { kind: 'model-loaded'; manifest: ImportedManifest }
  | { kind: 'imported-scored'; payload: BatchScore }
  | { kind: 'import-error'; message: string }
  | { kind: 'error'; message: string };
