import { create } from 'zustand';
import { DEFAULT_RECIPE, parseRecipeFile } from '@/features/data/quality/types';
import type {
  CleanStats,
  FittedRecipe,
  QualityReport,
  RecipeOptions,
} from '@/features/data/quality/types';
import type { DriftReport } from '@/features/data/quality/drift';
import type { ContractCheck } from '@/features/data/quality/contract';
import type { JoinStats } from '@/features/data/quality/join';
import type { DatasetMeta } from '@/features/ml/data/types';
import type { DataWorkerRequest, DataWorkerResponse } from '@/features/data/data-protocol';

export type DataStatus = 'idle' | 'parsing' | 'ready' | 'error';

interface ExportedFile {
  name: string;
  mime: string;
  content: string;
}

interface DataState {
  status: DataStatus;
  error: string | null;
  rowsParsed: number;
  meta: DatasetMeta | null;
  /** Report and preview of the ORIGINAL data — the "before" side. */
  report: QualityReport | null;
  preview: Record<string, string>[];
  /** Inferred type per column, the baseline for the type overrides. */
  columnTypes: Record<string, string>;
  /** Provenance of an imported recipe, for the confirmation line. */
  recipeSource: { name: string; exportedAt?: string } | null;
  /** V78: the values of the file the imported recipe was fitted on; replayed as they are. */
  recipeFitted: FittedRecipe | null;
  /** V78: the values the last run used, written into an exported recipe. */
  fitted: FittedRecipe | null;
  recipeImportError: boolean;
  options: RecipeOptions;
  /** Report, preview and counters of the cleaned data — the "after" side. */
  cleanedReport: QualityReport | null;
  cleanedPreview: Record<string, string>[];
  stats: CleanStats | null;
  applying: boolean;
  /** File produced by an export action, consumed once by the download effect. */
  exportedFile: ExportedFile | null;
  /** Cleaned CSV handed to the ML Lab, consumed once by the page. */
  labHandoff: { name: string; content: string } | null;
  /**
   * V29 — where the SQL console can re-read the CURRENT file's raw bytes, as
   * the view `dataset`: the file as it was dropped, read by DuckDB, so a
   * result on it traces to something the user can reopen.
   */
  sqlSource: { name: string; file: File | null; url: string | null } | null;
  /**
   * V80: the console also reads the table the Studio holds, as `cleaned`. The
   * version moves each time that table does (a file, a join, a recipe), so the
   * console knows when the one it loaded is no longer the one on screen.
   */
  tableVersion: number;
  /** The current table as CSV, stamped with its version; consumed once by the console. */
  sqlTable: { version: number; content: string; rows: number; columns: number } | null;
  requestSqlTable: () => void;
  clearSqlTable: () => void;
  driftStatus: 'idle' | 'parsing' | 'done';
  driftReport: DriftReport | null;
  compareMeta: DatasetMeta | null;
  /** Why the last drift batch was refused. The dataset on screen is untouched. */
  driftError: string | null;
  /** V63: the loaded file read against a contract. `refused`: the text was not a contract. */
  contractStatus: 'idle' | 'checking' | 'done' | 'refused';
  contractCheck: ContractCheck | null;
  /** The contract that was applied: its file name, and where and when it was drawn. */
  contractInfo: { name: string; source: string; createdAt: string } | null;
  exportContract: () => void;
  checkContract: (file: File) => void;
  joinStatus: 'idle' | 'parsing' | 'ready' | 'done';
  /** Second file parsed and waiting for a key: name, rows, candidate keys. */
  joinCandidate: { name: string; rows: number; candidates: string[] } | null;
  joinStats: JoinStats | null;
  /** Why the last file to join was refused. The dataset on screen is untouched. */
  joinError: string | null;
  loadJoinFile: (file: File) => void;
  loadJoinDemo: (fileName: string) => void;
  applyJoin: (key: string) => void;
  loadFile: (file: File) => void;
  loadDemo: (fileName: string) => void;
  setOptions: (partial: Partial<RecipeOptions>) => void;
  importRecipe: (file: File) => void;
  loadCompareFile: (file: File) => void;
  loadCompareDemo: (fileName: string) => void;
  exportCsv: () => void;
  exportRecipe: () => void;
  openInLab: () => void;
  clearExportedFile: () => void;
  clearLabHandoff: () => void;
  /** V29: hands a query result to the ML Lab, through the existing path. */
  sendSqlToLab: (name: string, content: string) => void;
  reset: () => void;
}

let worker: Worker | null = null;
/** V80: never reset, so the table of a new file is never taken for the previous one. */
let tableSerial = 0;

function terminateWorker() {
  worker?.terminate();
  worker = null;
}

const initialData = {
  status: 'idle' as DataStatus,
  error: null,
  rowsParsed: 0,
  meta: null,
  report: null,
  preview: [],
  columnTypes: {},
  recipeSource: null,
  recipeFitted: null,
  fitted: null,
  recipeImportError: false,
  options: DEFAULT_RECIPE,
  cleanedReport: null,
  cleanedPreview: [],
  stats: null,
  applying: false,
  exportedFile: null,
  labHandoff: null,
  sqlSource: null,
  tableVersion: 0,
  sqlTable: null,
  driftStatus: 'idle' as const,
  driftReport: null,
  compareMeta: null,
  driftError: null,
  joinStatus: 'idle' as const,
  joinCandidate: null,
  joinStats: null,
  joinError: null,
  contractStatus: 'idle' as const,
  contractCheck: null,
  contractInfo: null,
};

export const useDataStore = create<DataState>((set, get) => {
  /** Every run goes through here, so a replay never forgets its frozen values. */
  function apply(options: RecipeOptions) {
    send({ kind: 'apply', options, fitted: get().recipeFitted ?? undefined });
  }

  function send(request: DataWorkerRequest) {
    if (!worker) {
      worker = new Worker(new URL('./data.worker.ts', import.meta.url), { type: 'module' });
      worker.onmessage = (event: MessageEvent<DataWorkerResponse>) => {
        const message = event.data;
        if (message.kind === 'progress') {
          set({ rowsParsed: message.rows });
        } else if (message.kind === 'parsed') {
          set({
            status: 'ready',
            meta: message.payload.meta,
            report: message.payload.report,
            preview: message.payload.preview,
            columnTypes: message.payload.columnTypes,
            rowsParsed: message.payload.meta.rowCount,
            applying: true,
          });
          // The recipe preview is live from the start.
          apply(get().options);
        } else if (message.kind === 'applied') {
          set({
            applying: false,
            // Every change to the table ends here: a parse and a join both replay the recipe.
            tableVersion: ++tableSerial,
            cleanedReport: message.payload.report,
            cleanedPreview: message.payload.preview,
            stats: message.payload.stats,
            fitted: message.payload.fitted,
          });
        } else if (message.kind === 'contract') {
          set({
            exportedFile: {
              name: message.name,
              mime: 'application/json',
              content: message.content,
            },
          });
        } else if (message.kind === 'contract-checked') {
          set({
            contractStatus: 'done',
            contractCheck: message.payload,
            contractInfo: {
              name: get().contractInfo?.name ?? '',
              source: message.source,
              createdAt: message.createdAt,
            },
          });
        } else if (message.kind === 'contract-refused') {
          set({ contractStatus: 'refused', contractCheck: null });
        } else if (message.kind === 'drift') {
          set({ driftStatus: 'done', driftReport: message.payload, compareMeta: message.meta });
        } else if (message.kind === 'secondary-error') {
          // Refused in the panel that asked. The page status does not move:
          // the loaded dataset, its recipe and its report all stay.
          if (message.purpose === 'drift') {
            set({ driftStatus: 'idle', driftError: message.message });
          } else {
            set({ joinStatus: 'idle', joinCandidate: null, joinError: message.message });
          }
        } else if (message.kind === 'join-ready') {
          set({
            joinStatus: 'ready',
            joinCandidate: {
              name: message.name,
              rows: message.rows,
              candidates: message.candidates,
            },
          });
        } else if (message.kind === 'joined') {
          // The joined data IS the dataset now: report, recipe and drift all
          // restart from it — same handler shape as a fresh parse.
          set({
            status: 'ready',
            meta: message.payload.meta,
            report: message.payload.report,
            preview: message.payload.preview,
            columnTypes: message.payload.columnTypes,
            rowsParsed: message.payload.meta.rowCount,
            applying: true,
            joinStatus: 'done',
            joinCandidate: null,
            joinStats: message.stats,
            driftStatus: 'idle',
            driftReport: null,
            compareMeta: null,
            // A check read the file as it was before the join.
            contractStatus: 'idle',
            contractCheck: null,
            contractInfo: null,
          });
          apply(get().options);
        } else if (message.kind === 'csv') {
          if (message.purpose === 'lab') {
            set({ labHandoff: { name: message.name, content: message.content } });
          } else if (message.purpose === 'sql') {
            // The worker answers in order: a recipe sent after this request has
            // not been counted yet, so the version read here is the table's own.
            set({
              sqlTable: {
                version: get().tableVersion,
                content: message.content,
                rows: message.rows,
                columns: message.columns,
              },
            });
          } else {
            set({
              exportedFile: { name: message.name, mime: 'text/csv', content: message.content },
            });
          }
        } else {
          set({ status: 'error', error: message.message, applying: false });
        }
      };
      worker.onerror = () => {
        set({ status: 'error', error: 'worker' });
      };
    }
    worker.postMessage(request);
  }

  return {
    ...initialData,

    loadFile(file) {
      terminateWorker();
      set({
        ...initialData,
        options: get().options,
        // V78: the options already survived a new file; their provenance and
        // their frozen values now do too, or the replay would silently refit.
        recipeSource: get().recipeSource,
        recipeFitted: get().recipeFitted,
        status: 'parsing',
        sqlSource: { name: file.name, file, url: null },
      });
      send({ kind: 'parse-file', file });
    },

    loadDemo(fileName) {
      terminateWorker();
      set({
        ...initialData,
        options: get().options,
        // V78: the options already survived a new file; their provenance and
        // their frozen values now do too, or the replay would silently refit.
        recipeSource: get().recipeSource,
        recipeFitted: get().recipeFitted,
        status: 'parsing',
        sqlSource: { name: fileName, file: null, url: `/datasets/${fileName}` },
      });
      send({ kind: 'parse-url', url: `/datasets/${fileName}`, name: fileName });
    },

    setOptions(partial) {
      const options = { ...get().options, ...partial };
      set({ options, applying: true, recipeImportError: false });
      apply(options);
    },

    loadJoinFile(file) {
      if (get().status !== 'ready') return;
      set({ joinStatus: 'parsing', joinCandidate: null, joinStats: null, joinError: null });
      send({ kind: 'parse-join-file', file });
    },

    loadJoinDemo(fileName) {
      if (get().status !== 'ready') return;
      set({ joinStatus: 'parsing', joinCandidate: null, joinStats: null, joinError: null });
      send({ kind: 'parse-join-url', url: `/datasets/${fileName}`, name: fileName });
    },

    applyJoin(key) {
      if (get().joinStatus !== 'ready') return;
      send({ kind: 'apply-join', key });
    },

    loadCompareFile(file) {
      if (get().status !== 'ready') return;
      // A drift compare cancels any join waiting for its key (worker too).
      set({
        driftStatus: 'parsing',
        driftReport: null,
        compareMeta: null,
        driftError: null,
        joinStatus: 'idle',
        joinCandidate: null,
        joinError: null,
      });
      send({ kind: 'parse-compare-file', file });
    },

    loadCompareDemo(fileName) {
      if (get().status !== 'ready') return;
      set({
        driftStatus: 'parsing',
        driftReport: null,
        compareMeta: null,
        driftError: null,
        joinStatus: 'idle',
        joinCandidate: null,
        joinError: null,
      });
      send({ kind: 'parse-compare-url', url: `/datasets/${fileName}`, name: fileName });
    },

    importRecipe(file) {
      void file.text().then((text) => {
        const parsed = parseRecipeFile(text);
        if (!parsed) {
          set({ recipeImportError: true });
          return;
        }
        set({
          options: parsed.options,
          applying: true,
          recipeImportError: false,
          recipeSource: { name: parsed.source ?? file.name, exportedAt: parsed.exportedAt },
          recipeFitted: parsed.fitted ?? null,
        });
        apply(parsed.options);
      });
    },

    exportCsv() {
      send({ kind: 'export-csv', purpose: 'download' });
    },

    exportContract() {
      if (get().status !== 'ready') return;
      send({ kind: 'export-contract' });
    },

    checkContract(file) {
      if (get().status !== 'ready') return;
      set({
        contractStatus: 'checking',
        contractCheck: null,
        contractInfo: { name: file.name, source: '', createdAt: '' },
      });
      void file.text().then((text) => send({ kind: 'check-contract', text }));
    },

    exportRecipe() {
      const { meta, options, stats, fitted } = get();
      if (!meta) return;
      const recipe = {
        tool: 'LabML Data Studio',
        source: meta.name,
        exportedAt: new Date().toISOString(),
        options,
        // V78: what the recipe learned, so a replay uses these values and not
        // the ones another file would give. Values and names, never a row.
        fitted,
        effect: stats,
      };
      set({
        exportedFile: {
          name: `${meta.name.replace(/\.[a-z]+$/i, '')}-recipe.json`,
          mime: 'application/json',
          content: JSON.stringify(recipe, null, 2),
        },
      });
    },

    openInLab() {
      send({ kind: 'export-csv', purpose: 'lab' });
    },

    clearExportedFile() {
      set({ exportedFile: null });
    },

    clearLabHandoff() {
      set({ labHandoff: null });
    },

    requestSqlTable() {
      if (get().status !== 'ready') return;
      send({ kind: 'export-csv', purpose: 'sql' });
    },

    clearSqlTable() {
      set({ sqlTable: null });
    },

    sendSqlToLab(name, content) {
      set({ labHandoff: { name, content } });
    },

    reset() {
      terminateWorker();
      set({ ...initialData });
    },
  };
});
