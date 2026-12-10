/**
 * V81: scoring a new file, with the live run or with an imported model, and
 * the submission built from the last file scored. These answer their own
 * failures (`batch-error`, `import-error`, `submission-error`): the panel that
 * asked shows them, and the run on screen is left alone.
 */
import { readTable } from '@/features/ml/data/ingest';
import type { Cell } from '@/features/ml/data/types';
import type { DecisionRule } from '@/features/ml/train/decision-rule';
import { deserializeModel } from '@/features/ml/train/deserialize';
import type { MulticlassDecisionPolicy } from '@/features/ml/train/multiclass-decision';
import { refitOnAllRows } from '@/features/ml/train/refit';
import { predictRows, scoreBatch, scoreRows } from '@/features/ml/train/score';
import { referenceOf } from '@/features/ml/train/serialize';
import { buildSubmission } from '@/features/ml/train/submission';
import type { ModelKey } from '@/features/ml/train/types';
import {
  columnsAsMap,
  fetchText,
  profilesOf,
  type Handler,
  type Post,
  type WorkerState,
} from '@/features/ml/data/worker/state';

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Parses a NEW batch into local structures — the main dataset and the run
 * artifacts stay untouched, whatever is in the file. V38: a batch is read
 * exactly like the training file was — a French batch scored against a model
 * trained on normalised numbers would otherwise be compared against garbage.
 * V54: and under the same memory budget.
 */
async function parseBatch(source: File | string): Promise<{ header: string[]; cols: Cell[][] }> {
  const table = await readTable(source);
  return { header: table.header, cols: table.columns };
}

async function scoreWithRun(
  state: WorkerState,
  post: Post,
  source: File | string,
  name: string,
  model: ModelKey,
  decisionPolicy?: MulticlassDecisionPolicy,
  decisionRule?: DecisionRule,
) {
  try {
    const { artifacts, lastTarget } = state;
    if (!artifacts || !lastTarget) throw new Error('no-run');
    const batch = await parseBatch(source);
    state.lastBatch = null;
    const payload = scoreBatch(
      artifacts,
      model,
      lastTarget,
      name,
      batch.header,
      batch.cols,
      decisionPolicy,
      // V61: a live run builds its reference on the spot, from its own rows.
      {
        reference: referenceOf(artifacts, model, columnsAsMap(state)),
        testRows: artifacts.testY.length,
      },
      decisionRule,
    );
    // Kept only once the file has been scored: a refused file leaves no submission.
    state.lastBatch = { name, header: batch.header, cols: batch.cols, model };
    post({ kind: 'batch-scored', payload });
  } catch (error) {
    post({ kind: 'batch-error', message: messageOf(error) });
  }
}

export const scoreBatchFile: Handler<'score-batch-file'> = (request, state, post) =>
  scoreWithRun(
    state,
    post,
    request.file,
    request.file.name,
    request.model,
    request.decisionPolicy,
    request.decisionRule,
  );

export const scoreBatchUrl: Handler<'score-batch-url'> = async (request, state, post) => {
  // The fetch fails like the file would: in the panel, not on the whole lab.
  let text: string;
  try {
    text = await fetchText(request.url);
  } catch (error) {
    post({ kind: 'batch-error', message: messageOf(error) });
    return;
  }
  await scoreWithRun(
    state,
    post,
    text,
    request.name,
    request.model,
    request.decisionPolicy,
    request.decisionRule,
  );
};

/**
 * V65: the last scored file as an identifier and a prediction. The measured
 * model predicts unless `refit` asks for its sibling fitted on every labelled
 * row, which is used for this file and kept nowhere.
 */
export const buildSubmissionFile: Handler<'build-submission'> = (request, state, post) => {
  try {
    const { artifacts } = state;
    if (!artifacts || !state.lastBatch) throw new Error('no-batch');
    const batch = state.lastBatch;
    const measured = artifacts.models.get(batch.model);
    if (!measured) throw new Error('model-not-found');
    const idAt = request.idColumn === null ? -1 : batch.header.indexOf(request.idColumn);
    if (request.idColumn !== null && idAt < 0) throw new Error('id-not-found');

    let refit: ReturnType<typeof refitOnAllRows> = null;
    if (request.refit) {
      if (!state.lastConfig) throw new Error('no-run');
      refit = refitOnAllRows(columnsAsMap(state), profilesOf(state), state.lastConfig, batch.model);
      if (!refit) throw new Error('model-not-found');
    }
    const pipeline = refit?.pipeline ?? artifacts.pipeline;
    const { predictions, probabilities } = predictRows(
      {
        model: refit?.model ?? measured,
        specs: pipeline.specs,
        transformRow: pipeline.transformRow,
        isClassification: artifacts.isClassification,
      },
      batch.header,
      batch.cols,
    );
    const file = buildSubmission({
      ids: idAt < 0 ? null : batch.cols[idAt],
      idName: request.idName,
      predictionName: request.predictionName,
      form: request.form,
      predictions,
      probabilities,
      classes: artifacts.classes,
      isClassification: artifacts.isClassification,
    });
    post({
      kind: 'submission-built',
      payload: {
        ...file,
        fileName: `${batch.name.replace(/\.[a-z0-9]+$/i, '')}-submission.csv`,
        model: batch.model,
        form: request.form,
        refit: refit ? { rows: refit.rows, fittedRows: refit.fittedRows } : null,
      },
    });
  } catch (error) {
    post({ kind: 'submission-error', message: messageOf(error) });
  }
};

export const loadModel: Handler<'load-model'> = (request, state, post) => {
  try {
    state.imported = deserializeModel(request.text);
    post({ kind: 'model-loaded', manifest: state.imported.manifest });
  } catch (error) {
    state.imported = null;
    post({ kind: 'import-error', message: messageOf(error) });
  }
};

async function scoreWithImported(
  state: WorkerState,
  post: Post,
  source: File | string,
  name: string,
) {
  try {
    const { imported } = state;
    if (!imported) throw new Error('no-model');
    const batch = await parseBatch(source);
    post({
      kind: 'imported-scored',
      payload: scoreRows(
        {
          model: imported.model,
          specs: imported.specs,
          transformRow: imported.transformRow,
          classes: imported.manifest.classes,
          isClassification: imported.manifest.isClassification,
          ...(imported.manifest.decisionPolicy
            ? { decisionPolicy: imported.manifest.decisionPolicy }
            : {}),
          // V75: the rule the export carried decides here as it did there.
          ...(imported.manifest.decisionRule
            ? { decisionRule: imported.manifest.decisionRule }
            : {}),
        },
        imported.manifest.model,
        imported.manifest.testMetrics,
        imported.manifest.target,
        name,
        batch.header,
        batch.cols,
        // V61: the reference the export carried, or none for an older file.
        {
          reference: imported.manifest.reference ?? null,
          testRows: imported.manifest.testRows,
        },
      ),
    });
  } catch (error) {
    post({ kind: 'import-error', message: messageOf(error) });
  }
}

export const scoreImportedFile: Handler<'score-imported-file'> = (request, state, post) =>
  scoreWithImported(state, post, request.file, request.file.name);

export const scoreImportedUrl: Handler<'score-imported-url'> = async (request, state, post) => {
  let text: string;
  try {
    text = await fetchText(request.url);
  } catch (error) {
    post({ kind: 'import-error', message: messageOf(error) });
    return;
  }
  await scoreWithImported(state, post, text, request.name);
};
