/**
 * V81: everything computed from a finished run. Each of these refuses by name
 * (`no-run`) when no run is held, and none of them changes the run.
 */
import { analyzeConformal } from '@/features/ml/train/conformal-analysis';
import { counterfactualsFor } from '@/features/ml/train/counterfactual';
import { replayRow } from '@/features/ml/train/glass-box';
import { auditGroups } from '@/features/ml/train/group-audit';
import { computeInsights, computeWhatIf } from '@/features/ml/train/insights';
import {
  analyzeMulticlassDecision,
  testMulticlassDecision,
} from '@/features/ml/train/multiclass-decision-analysis';
import { analyzeSegments } from '@/features/ml/train/segments';
import { explainPrediction } from '@/features/ml/train/shapley';
import { analyzeThresholds } from '@/features/ml/train/threshold-analysis';
import { analyzeUncertainty, type ModelLosses } from '@/features/ml/train/uncertainty';
import { columnsAsMap, type Handler } from '@/features/ml/data/worker/state';

export const modelInsights: Handler<'model-insights'> = (request, state, post) => {
  if (!state.artifacts) throw new Error('no-run');
  post({ kind: 'insights', payload: computeInsights(state.artifacts, request.model) });
};

export const whatIf: Handler<'what-if'> = (request, state, post) => {
  if (!state.artifacts) throw new Error('no-run');
  post({
    kind: 'what-if-result',
    payload: computeWhatIf(state.artifacts, request.model, request.values),
  });
};

export const explain: Handler<'explain'> = (request, state, post) => {
  if (!state.artifacts) throw new Error('no-run');
  post({
    kind: 'explanation',
    payload: explainPrediction(state.artifacts, request.model, request.values),
  });
};

export const replay: Handler<'replay'> = (request, state, post) => {
  if (!state.artifacts || !state.lastTarget) throw new Error('no-run');
  post({
    kind: 'replay-result',
    payload: replayRow(
      state.artifacts,
      request.model,
      request.values,
      columnsAsMap(state),
      state.lastTarget,
      state.glassCache,
    ),
  });
};

export const counterfactual: Handler<'counterfactual'> = (request, state, post) => {
  if (!state.artifacts) throw new Error('no-run');
  post({
    kind: 'counterfactual-result',
    payload: counterfactualsFor(
      state.artifacts,
      request.model,
      request.values,
      request.locked,
      request.target,
      columnsAsMap(state),
      state.counterfactualCache,
    ),
  });
};

export const thresholdAnalysis: Handler<'threshold-analysis'> = (request, state, post) => {
  if (!state.artifacts) throw new Error('no-run');
  post({
    kind: 'threshold-result',
    payload: analyzeThresholds(state.artifacts, request.model, request.focusClass),
  });
};

export const multiclassDecisionAnalysis: Handler<'multiclass-decision-analysis'> = (
  request,
  state,
  post,
) => {
  if (!state.artifacts) throw new Error('no-run');
  post({
    kind: 'multiclass-decision-result',
    payload: analyzeMulticlassDecision(state.artifacts, request.model),
  });
};

export const multiclassDecisionTest: Handler<'multiclass-decision-test'> = (
  request,
  state,
  post,
) => {
  if (!state.artifacts) throw new Error('no-run');
  post({
    kind: 'multiclass-decision-tested',
    model: request.model,
    payload: testMulticlassDecision(
      state.artifacts,
      request.model,
      request.policy,
      request.exploratory,
    ),
  });
};

export const conformalAnalysis: Handler<'conformal-analysis'> = (request, state, post) => {
  if (!state.artifacts) throw new Error('no-run');
  post({
    kind: 'conformal-result',
    payload: analyzeConformal(state.artifacts, request.model, request.alpha),
  });
};

export const uncertaintyAnalysis: Handler<'uncertainty-analysis'> = (_request, state, post) => {
  if (!state.artifacts) throw new Error('no-run');
  const art = state.artifacts;
  const entries: ModelLosses[] = [...art.models.entries()].map(([model, trained]) => {
    const yhat = trained.predict(art.testX);
    const values = art.isClassification
      ? yhat.map((p, i) => (p === art.testY[i] ? 1 : 0))
      : yhat.map((p, i) => (p - art.testY[i]) ** 2);
    return { model, values };
  });
  post({
    kind: 'uncertainty-result',
    payload: analyzeUncertainty(entries, art.isClassification, art.seed),
  });
};

export const segmentAnalysis: Handler<'segment-analysis'> = (request, state, post) => {
  const { artifacts, lastTarget } = state;
  if (!artifacts || !lastTarget) throw new Error('no-run');
  const model = artifacts.models.get(request.model);
  if (!model) throw new Error('model-not-found');
  post({
    kind: 'segments-result',
    payload: analyzeSegments(
      state.header,
      state.columns,
      artifacts.testIndices,
      artifacts.testY,
      model.predict(artifacts.testX),
      artifacts.isClassification,
      lastTarget,
      state.lastFeatureColumns,
      request.model,
    ),
  });
};

export const groupAudit: Handler<'group-audit'> = (request, state, post) => {
  const { artifacts, lastTarget } = state;
  if (!artifacts || !lastTarget) throw new Error('no-run');
  const model = artifacts.models.get(request.model);
  if (!model) throw new Error('model-not-found');
  // V59: the audit reads the decision the user would actually take. With
  // a threshold set on a binary model, that is the cut, not the default.
  const cut =
    request.threshold !== undefined && artifacts.classes.length === 2 && model.predictProba
      ? request.threshold
      : undefined;
  const predictions =
    cut !== undefined
      ? model.predictProba!(artifacts.testX).map((row) => ((row[1] ?? 0) >= cut ? 1 : 0))
      : model.predict(artifacts.testX);
  post({
    kind: 'group-audit-result',
    payload: auditGroups({
      header: state.header,
      columns: state.columns,
      testIndices: artifacts.testIndices,
      testY: artifacts.testY,
      predictions,
      classes: artifacts.classes,
      isClassification: artifacts.isClassification,
      target: lastTarget,
      featureColumns: state.lastFeatureColumns,
      model: request.model,
      column: request.column,
      seed: artifacts.seed,
      ...(cut !== undefined && { threshold: cut }),
    }),
  });
};
