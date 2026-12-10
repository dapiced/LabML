/**
 * V81: the requests that read a file and look at it before any training.
 */
import Papa from 'papaparse';
import { readTable } from '@/features/ml/data/ingest';
import { analyzeTarget } from '@/features/ml/data/suggest';
import { runForecast } from '@/features/ml/timeseries/run';
import { runExploration } from '@/features/ml/unsupervised/explore';
import {
  buildResult,
  columnsAsMap,
  fetchText,
  profilesOf,
  resetState,
  type Handler,
  type Post,
  type WorkerState,
} from '@/features/ml/data/worker/state';

/**
 * V54: the reading itself lives in `ingest.ts`, shared with the Data Studio
 * and the chat. A refusal (`too-large:rows:cols`, `empty`) is thrown there and
 * posted by the dispatcher; the previous dataset is already gone by then, as
 * it always was.
 */
async function loadDataset(
  state: WorkerState,
  post: Post,
  source: File | string,
  name: string,
  bytes: number,
) {
  resetState(state);
  const table = await readTable(source, {
    onProgress: (rows) => post({ kind: 'progress', rows }),
  });
  state.header = table.header;
  state.columns = table.columns;
  state.rowCount = table.rowCount;
  state.readFormat = table.readFormat;
  state.datasetName = name;
  post({ kind: 'parsed', payload: buildResult(state, name, bytes) });
}

export const parseFile: Handler<'parse-file'> = (request, state, post) =>
  loadDataset(state, post, request.file, request.file.name, request.file.size);

export const parseUrl: Handler<'parse-url'> = async (request, state, post) => {
  const text = await fetchText(request.url);
  await loadDataset(state, post, text, request.name, text.length);
};

export const parseText: Handler<'parse-text'> = (request, state, post) =>
  loadDataset(state, post, request.text, request.name, request.text.length);

export const exportDataset: Handler<'export-dataset'> = (_request, state, post) => {
  const { header, columns, rowCount } = state;
  if (header.length === 0) throw new Error('no-data');
  const rows: string[][] = [header];
  for (let r = 0; r < rowCount; r++) {
    rows.push(header.map((_, c) => columns[c][r] ?? ''));
  }
  post({ kind: 'dataset-csv', csv: Papa.unparse(rows, { newline: '\n' }) });
};

export const analyzeTargetColumn: Handler<'analyze-target'> = (request, state, post) => {
  post({
    kind: 'target-analyzed',
    payload: analyzeTarget(request.target, columnsAsMap(state), profilesOf(state)),
  });
};

export const explore: Handler<'explore'> = (request, state, post) => {
  if (state.header.length === 0) throw new Error('no-data');
  post({
    kind: 'explore-result',
    payload: runExploration(columnsAsMap(state), profilesOf(state), request.features, request.seed),
  });
};

export const forecast: Handler<'forecast'> = (request, state, post) => {
  const { header, columns } = state;
  if (header.length === 0) throw new Error('no-data');
  const dateIndex = header.indexOf(request.dateColumn);
  const valueIndex = header.indexOf(request.valueColumn);
  if (dateIndex < 0 || valueIndex < 0) throw new Error('unknown-column');
  post({
    kind: 'forecast-result',
    payload: runForecast(
      columns[dateIndex],
      columns[valueIndex],
      request.dateColumn,
      request.valueColumn,
    ),
  });
};
