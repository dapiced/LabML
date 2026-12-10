/**
 * V81: one handler per request of the protocol.
 *
 * The table is typed over every `kind`: a request declared in the protocol and
 * given no handler does not compile, which is the guarantee the final `never`
 * of V72 gave the `if / else if` chain this replaces.
 */
import type { WorkerRequest } from '@/features/ml/worker-protocol';
import type { Handler, Post, WorkerState } from '@/features/ml/data/worker/state';
import * as analysis from '@/features/ml/data/worker/handlers/analysis';
import * as dataset from '@/features/ml/data/worker/handlers/dataset';
import * as exportsOf from '@/features/ml/data/worker/handlers/exports';
import * as scoring from '@/features/ml/data/worker/handlers/scoring';
import * as training from '@/features/ml/data/worker/handlers/training';

export const HANDLERS: { [K in WorkerRequest['kind']]: Handler<K> } = {
  'parse-file': dataset.parseFile,
  'parse-url': dataset.parseUrl,
  'parse-text': dataset.parseText,
  'export-dataset': dataset.exportDataset,
  'analyze-target': dataset.analyzeTargetColumn,
  explore: dataset.explore,
  forecast: dataset.forecast,
  'cancel-train': training.cancelTrain,
  train: training.train,
  'cancel-curve': training.cancelCurve,
  'learning-curve': training.learningCurve,
  'cancel-robust': training.cancelRobust,
  'robust-rank': training.robust,
  'cancel-tune': training.cancelTune,
  tune: training.tune,
  'model-insights': analysis.modelInsights,
  'what-if': analysis.whatIf,
  explain: analysis.explain,
  replay: analysis.replay,
  counterfactual: analysis.counterfactual,
  'threshold-analysis': analysis.thresholdAnalysis,
  'multiclass-decision-analysis': analysis.multiclassDecisionAnalysis,
  'multiclass-decision-test': analysis.multiclassDecisionTest,
  'conformal-analysis': analysis.conformalAnalysis,
  'uncertainty-analysis': analysis.uncertaintyAnalysis,
  'segment-analysis': analysis.segmentAnalysis,
  'group-audit': analysis.groupAudit,
  'export-model': exportsOf.exportModel,
  'export-python': exportsOf.exportPython,
  'export-predictions': exportsOf.exportPredictions,
  'load-model': scoring.loadModel,
  'build-submission': scoring.buildSubmissionFile,
  'score-imported-file': scoring.scoreImportedFile,
  'score-imported-url': scoring.scoreImportedUrl,
  'score-batch-file': scoring.scoreBatchFile,
  'score-batch-url': scoring.scoreBatchUrl,
};

/**
 * Runs the handler of a request and posts whatever it throws as an `error`.
 * A kind with no handler cannot be written in TypeScript; one that arrives all
 * the same is refused by name, where it used to be dropped in silence and the
 * page waited for an answer that never came (V72).
 */
export async function dispatch(
  request: WorkerRequest,
  state: WorkerState,
  post: Post,
): Promise<void> {
  try {
    const handler = HANDLERS[request.kind] as Handler<WorkerRequest['kind']> | undefined;
    if (!handler) throw new Error(`unhandled-request:${(request as { kind: string }).kind}`);
    await handler(request, state, post);
  } catch (error) {
    post({ kind: 'error', message: error instanceof Error ? error.message : String(error) });
  }
}
