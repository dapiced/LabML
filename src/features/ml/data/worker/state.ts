/**
 * V81: what the ML worker holds between two requests, as one object.
 *
 * It was seventeen module-level variables of `parse.worker.ts`, which only a
 * running worker could reach: 300 statements and 234 branches that no test
 * executed. Handed to each handler as a parameter, the same state can be built
 * by a test under Node.
 *
 * The parsed dataset stays in the worker: the UI only receives profiles and a
 * small preview, and models are trained here without ever moving the data back
 * to the main thread (or anywhere else).
 */
import { profileColumn } from '@/features/ml/data/profile';
import { baselineSuggestions, redundancySuggestions } from '@/features/ml/data/suggest';
import type { ReadFormat } from '@/features/ml/data/locale';
import type { Cell, ColumnProfile, ParseResultPayload } from '@/features/ml/data/types';
import type { CounterfactualCache } from '@/features/ml/train/counterfactual';
import type { ImportedModel } from '@/features/ml/train/deserialize';
import type { GlassBoxCache } from '@/features/ml/train/glass-box';
import type { TrainArtifacts } from '@/features/ml/train/trainer';
import type { ModelKey, TrainConfig } from '@/features/ml/train/types';
import type { WorkerRequest, WorkerResponse } from '@/features/ml/worker-protocol';

export const PREVIEW_ROWS = 50;

export interface WorkerState {
  header: string[];
  columns: Cell[][];
  rowCount: number;
  cancelTraining: boolean;
  cancelTuning: boolean;
  cancelCurve: boolean;
  cancelRobust: boolean;
  artifacts: TrainArtifacts | null;
  /** Target column of the last training — batch metrics need it by name. */
  lastTarget: string | null;
  /** Feature columns of the last training — segment analysis flags them. */
  lastFeatureColumns: string[];
  /** Name of the parsed dataset — the model export manifest carries it. */
  datasetName: string;
  /** v22: a model rebuilt from an export — fully independent of any run. */
  imported: ImportedModel | null;
  /** V68: the observed values and the cloud of training rows, once per run. */
  counterfactualCache: CounterfactualCache;
  /** V66: what a replay computes once per run. Emptied with every training. */
  glassCache: GlassBoxCache;
  /** V65: the last file the live run scored, kept for its submission. Never leaves the worker. */
  lastBatch: { name: string; header: string[]; cols: Cell[][]; model: ModelKey } | null;
  /** V65: the configuration the artifacts were trained with: a refit repeats it. */
  lastConfig: TrainConfig | null;
  /** V38: how the current file was actually read — announced, never assumed. */
  readFormat: ReadFormat | null;
}

export type Post = (message: WorkerResponse) => void;

/** One request of the protocol, by its kind. */
export type RequestOf<K extends WorkerRequest['kind']> = Extract<WorkerRequest, { kind: K }>;

export type Handler<K extends WorkerRequest['kind']> = (
  request: RequestOf<K>,
  state: WorkerState,
  post: Post,
) => void | Promise<void>;

export function createState(): WorkerState {
  return {
    header: [],
    columns: [],
    rowCount: 0,
    cancelTraining: false,
    cancelTuning: false,
    cancelCurve: false,
    cancelRobust: false,
    artifacts: null,
    lastTarget: null,
    lastFeatureColumns: [],
    datasetName: '',
    imported: null,
    counterfactualCache: {},
    glassCache: {},
    lastBatch: null,
    lastConfig: null,
    readFormat: null,
  };
}

/** What a new file forgets. The imported model and the caches are not part of it. */
export function resetState(state: WorkerState): void {
  state.header = [];
  state.columns = [];
  state.rowCount = 0;
  state.artifacts = null;
  state.lastBatch = null;
  state.lastConfig = null;
  state.readFormat = null;
}

export function columnsAsMap(state: WorkerState): Map<string, Cell[]> {
  return new Map(state.header.map((name, i) => [name, state.columns[i]]));
}

export function profilesOf(state: WorkerState): ColumnProfile[] {
  return state.header.map((column, i) => profileColumn(column, state.columns[i]));
}

export function buildResult(state: WorkerState, name: string, bytes: number): ParseResultPayload {
  const { header, columns, rowCount, readFormat } = state;
  const profiles = profilesOf(state);
  const preview: Record<string, string>[] = [];
  for (let r = 0; r < Math.min(PREVIEW_ROWS, rowCount); r++) {
    const row: Record<string, string> = {};
    for (let c = 0; c < header.length; c++) {
      row[header[c]] = columns[c][r] ?? '';
    }
    preview.push(row);
  }
  return {
    meta: { name, rowCount, columnCount: header.length, bytes },
    profiles,
    preview,
    suggestions: baselineSuggestions(profiles),
    redundancies: redundancySuggestions(columnsAsMap(state), profiles),
    ...(readFormat !== null && { readFormat }),
  };
}

/** The text behind a URL, or the HTTP status as an error. */
export async function fetchText(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}
