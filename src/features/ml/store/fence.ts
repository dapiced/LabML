import type { WorkerResponse } from '@/features/ml/worker-protocol';
import type { LabState, TrainStatus } from '@/features/ml/store/state';

/**
 * What a worker answer is tied to, which decides when it has gone stale.
 * - `training`: one training stream (V47). Stale outside a run.
 * - `derived`: computed FROM a finished run: insights, analyses, tuning,
 *   exports (V47). Stale as soon as that run is no longer the one on screen.
 * - `free`: tied to no run: reading a file, the dataset, an imported model.
 */
export type ResponseScope = 'training' | 'derived' | 'free';

/**
 * V72: one line per answer the worker can send, and the compiler asks for it.
 * This used to be two hand-kept sets: an answer nobody remembered to add was
 * simply not fenced, which is the very defect V47 fixed (a late result filed
 * under another question). Adding a response to the protocol now fails to
 * compile until its scope is stated here.
 */
export const RESPONSE_SCOPE: Record<WorkerResponse['kind'], ResponseScope> = {
  progress: 'free',
  parsed: 'free',
  'target-analyzed': 'free',
  'model-start': 'training',
  'model-result': 'training',
  'train-complete': 'training',
  'train-cancelled': 'training',
  insights: 'derived',
  'what-if-result': 'derived',
  explanation: 'derived',
  'replay-result': 'derived',
  'counterfactual-result': 'derived',
  'tune-progress': 'derived',
  'tune-complete': 'derived',
  'tune-cancelled': 'derived',
  'curve-progress': 'derived',
  'curve-complete': 'derived',
  'curve-cancelled': 'derived',
  'robust-progress': 'derived',
  'robust-complete': 'derived',
  'robust-cancelled': 'derived',
  'explore-result': 'free',
  'forecast-result': 'free',
  'model-json': 'derived',
  'predictions-csv': 'derived',
  'python-script': 'derived',
  'batch-scored': 'derived',
  'submission-built': 'derived',
  'submission-error': 'derived',
  'dataset-csv': 'free',
  'threshold-result': 'derived',
  'multiclass-decision-result': 'derived',
  'multiclass-decision-tested': 'derived',
  'segments-result': 'derived',
  'uncertainty-result': 'derived',
  'conformal-result': 'derived',
  'group-audit-result': 'derived',
  'batch-error': 'derived',
  'model-loaded': 'free',
  'imported-scored': 'free',
  'import-error': 'free',
  error: 'free',
};

/**
 * V47: a worker answer that no longer matches what the page shows. Changing
 * the target or the feature set resets the training state, but the worker
 * keeps answering requests sent before the reset; without this fence a late
 * `model-result` joined the new leaderboard and the auto-save recorded the
 * NEW target beside the OLD scores. Messages arrive in the order the worker
 * sends them, so the training status alone is enough to tell them apart: a
 * training message outside a run, or a run-derived answer when no run is
 * done, belongs to a state that was already thrown away.
 */
export function isStaleResponse(kind: WorkerResponse['kind'], trainStatus: TrainStatus): boolean {
  const scope = RESPONSE_SCOPE[kind];
  if (scope === 'training') return trainStatus !== 'training';
  if (scope === 'derived') return trainStatus !== 'done';
  return false;
}

/**
 * V47: true while the worker is computing something tied to the current
 * target and feature set. Changing either is refused until it ends or is
 * cancelled, so a result can never be filed under a question it did not answer.
 */
export function isTrainingBusy(
  state: Pick<
    LabState,
    'trainStatus' | 'tuneStatus' | 'curveStatus' | 'robustStatus' | 'batchStatus'
  >,
): boolean {
  return (
    state.trainStatus === 'training' ||
    state.tuneStatus === 'running' ||
    state.curveStatus === 'running' ||
    state.robustStatus === 'running' ||
    state.batchStatus === 'scoring'
  );
}
