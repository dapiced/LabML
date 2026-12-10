/**
 * V81: the four long computations a run can start, and their cancellations.
 * A cancellation is a flag the running computation reads between two steps.
 */
import { createJournal } from '@/features/ml/train/journal';
import { runLearningCurve } from '@/features/ml/train/learning-curve';
import { trainInParallel } from '@/features/ml/train/parallel-run';
import { robustRank } from '@/features/ml/train/robust';
import { runSearch } from '@/features/ml/train/search';
import { detectTaskType, runTraining } from '@/features/ml/train/trainer';
import { columnsAsMap, profilesOf, type Handler } from '@/features/ml/data/worker/state';

export const cancelTrain: Handler<'cancel-train'> = (_request, state) => {
  state.cancelTraining = true;
};

export const train: Handler<'train'> = async (request, state, post) => {
  state.cancelTraining = false;
  state.artifacts = null;
  state.lastBatch = null;
  state.lastConfig = null;
  state.lastTarget = request.config.target;
  const profiles = profilesOf(state);
  // V37: the heavy families first, on other cores. Best-effort — anything
  // that does not come back is fitted by the sequential loop below. An
  // undetectable task skips the parallel phase entirely so that runTraining
  // stays the code that raises the named error.
  const taskType = detectTaskType(columnsAsMap(state), profiles, request.config);
  // V55: one journal for the whole run, parallel phase included.
  const journal = createJournal();
  const parallel =
    taskType === null
      ? { pretrained: undefined, report: null }
      : await trainInParallel(
          state.header,
          state.columns,
          request.config,
          taskType === 'classification',
          () => undefined,
          () => state.cancelTraining,
          journal,
        );

  const outcome = await runTraining(
    columnsAsMap(state),
    profiles,
    request.config,
    {
      onModelStart: (key, index, total) => post({ kind: 'model-start', key, index, total }),
      onModelResult: (result) => post({ kind: 'model-result', result }),
      isCancelled: () => state.cancelTraining,
    },
    parallel.pretrained,
    journal,
  );
  if (outcome) {
    state.artifacts = outcome.artifacts;
    state.glassCache = {};
    state.counterfactualCache = {};
    state.lastConfig = request.config;
    state.lastFeatureColumns = outcome.summary.featureColumns;
    post({
      kind: 'train-complete',
      summary:
        parallel.report === null
          ? outcome.summary
          : {
              ...outcome.summary,
              parallel: {
                helpers: parallel.report.helpers,
                families: parallel.report.families,
              },
            },
    });
  } else {
    post({ kind: 'train-cancelled' });
  }
};

export const cancelCurve: Handler<'cancel-curve'> = (_request, state) => {
  state.cancelCurve = true;
};

export const learningCurve: Handler<'learning-curve'> = async (request, state, post) => {
  state.cancelCurve = false;
  if (!state.artifacts) throw new Error('no-run');
  const outcome = await runLearningCurve(
    columnsAsMap(state),
    profilesOf(state),
    request.config,
    request.model,
    {
      onProgress: (done, total) => post({ kind: 'curve-progress', done, total }),
      isCancelled: () => state.cancelCurve,
    },
  );
  if (state.cancelCurve) post({ kind: 'curve-cancelled' });
  else post({ kind: 'curve-complete', payload: outcome });
};

export const cancelRobust: Handler<'cancel-robust'> = (_request, state) => {
  state.cancelRobust = true;
};

export const robust: Handler<'robust-rank'> = async (request, state, post) => {
  state.cancelRobust = false;
  if (!state.artifacts) throw new Error('no-run');
  // V35: ten fits per family on train+validation halves. The test rows
  // never enter the folds — this reranks, it does not re-test.
  const payload = await robustRank(columnsAsMap(state), profilesOf(state), request.config, {
    onProgress: (done, total) => post({ kind: 'robust-progress', done, total }),
    isCancelled: () => state.cancelRobust,
  });
  if (payload === null) post({ kind: 'robust-cancelled' });
  else post({ kind: 'robust-complete', payload });
};

export const cancelTune: Handler<'cancel-tune'> = (_request, state) => {
  state.cancelTuning = true;
};

export const tune: Handler<'tune'> = async (request, state, post) => {
  state.cancelTuning = false;
  if (!state.artifacts) throw new Error('no-run');
  const outcome = await runSearch(
    columnsAsMap(state),
    profilesOf(state),
    request.config,
    request.model,
    state.artifacts.models.get(request.model) ?? null,
    {
      onProgress: (done, total, bestCv) => post({ kind: 'tune-progress', done, total, bestCv }),
      isCancelled: () => state.cancelTuning,
    },
  );
  if (outcome) post({ kind: 'tune-complete', payload: outcome });
  else post({ kind: 'tune-cancelled' });
};
