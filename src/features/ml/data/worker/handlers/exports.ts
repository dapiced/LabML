/**
 * V81: what a finished run writes out: a model, a Python script, predictions.
 */
import { buildPythonScript } from '@/features/ml/train/python-export';
import { buildPredictionsCsv, referenceOf, serializeModel } from '@/features/ml/train/serialize';
import { columnsAsMap, type Handler } from '@/features/ml/data/worker/state';

export const exportModel: Handler<'export-model'> = (request, state, post) => {
  const { artifacts, lastTarget } = state;
  if (!artifacts || !lastTarget) throw new Error('no-run');
  post({
    kind: 'model-json',
    model: request.model,
    json: serializeModel(
      artifacts,
      request.model,
      {
        target: lastTarget,
        datasetName: state.datasetName,
        rowCount: state.rowCount,
      },
      request.decisionPolicy,
      referenceOf(artifacts, request.model, columnsAsMap(state)),
      request.decisionRule,
    ),
  });
};

export const exportPython: Handler<'export-python'> = (request, state, post) => {
  const { artifacts, lastTarget, readFormat, datasetName } = state;
  if (!artifacts || !lastTarget || !artifacts.trainIndices) throw new Error('no-run');
  post({
    kind: 'python-script',
    name: `labml-${datasetName.replace(/\.[a-z0-9]+$/i, '')}.py`,
    content: buildPythonScript({
      appVersion: request.appVersion,
      source: datasetName,
      rowCount: state.rowCount,
      header: state.header,
      delimiter: readFormat?.delimiter ?? ',',
      encoding: readFormat?.encoding.encoding ?? 'utf-8',
      decimalColumns: (readFormat?.decimalColumns ?? []).map((format) => format.column),
      malformedRows: readFormat?.malformedRows ?? 0,
      target: lastTarget,
      isClassification: artifacts.isClassification,
      classes: artifacts.classes,
      seed: artifacts.seed,
      classWeighting: request.classWeighting,
      specs: artifacts.pipeline.specs,
      featureCount: artifacts.pipeline.featureNames.length,
      split: {
        train: artifacts.trainIndices,
        validation: artifacts.validationIndices ?? [],
        test: artifacts.testIndices,
      },
      models: request.models,
    }),
  });
};

export const exportPredictions: Handler<'export-predictions'> = (request, state, post) => {
  if (!state.artifacts) throw new Error('no-run');
  post({
    kind: 'predictions-csv',
    model: request.model,
    csv: buildPredictionsCsv(state.artifacts, request.model),
  });
};
