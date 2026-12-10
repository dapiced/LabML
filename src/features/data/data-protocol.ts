import type { DatasetMeta } from '@/features/ml/data/types';
import type {
  CleanStats,
  FittedRecipe,
  QualityReport,
  RecipeOptions,
} from '@/features/data/quality/types';
import type { DriftReport } from '@/features/data/quality/drift';
import type { JoinStats } from '@/features/data/quality/join';
import type { ContractCheck } from '@/features/data/quality/contract';

export type DataWorkerRequest =
  | { kind: 'parse-file'; file: File }
  | { kind: 'parse-url'; url: string; name: string }
  /** V78: `fitted` replays the values of the file an imported recipe was fitted on. */
  | { kind: 'apply'; options: RecipeOptions; fitted?: FittedRecipe }
  // V80: `sql` hands the same table to the SQL console, as the table `cleaned`.
  | { kind: 'export-csv'; purpose: 'download' | 'lab' | 'sql' }
  | { kind: 'parse-compare-file'; file: File }
  | { kind: 'parse-compare-url'; url: string; name: string }
  | { kind: 'parse-join-file'; file: File }
  | { kind: 'parse-join-url'; url: string; name: string }
  | { kind: 'apply-join'; key: string }
  /** V63: freeze what the loaded file looks like, as a contract to download. */
  | { kind: 'export-contract' }
  /** V63: read the loaded file against a contract, given as its JSON text. */
  | { kind: 'check-contract'; text: string };

export interface DataParsePayload {
  meta: DatasetMeta;
  preview: Record<string, string>[];
  report: QualityReport;
  /** Inferred type per column — the baseline the user can override. */
  columnTypes: Record<string, string>;
}

export interface DataApplyPayload {
  report: QualityReport;
  preview: Record<string, string>[];
  stats: CleanStats;
  /** V78: the values this run used, written into an exported recipe. */
  fitted: FittedRecipe;
}

export type DataWorkerResponse =
  | { kind: 'progress'; rows: number }
  | { kind: 'parsed'; payload: DataParsePayload }
  | { kind: 'applied'; payload: DataApplyPayload }
  | {
      kind: 'csv';
      purpose: 'download' | 'lab' | 'sql';
      name: string;
      content: string;
      /** V80: the shape of what was written, so the console can say what it holds. */
      rows: number;
      columns: number;
    }
  | { kind: 'drift'; meta: DatasetMeta; payload: DriftReport }
  /**
   * A second file that could not be read or joined. It is its own answer: the
   * generic `error` replaces the whole page, and a bad drift batch must not
   * cost the dataset that was loaded, nor the recipe set on it.
   */
  | { kind: 'secondary-error'; purpose: 'drift' | 'join'; message: string }
  // The second file is parsed; the UI can now offer the candidate keys.
  | { kind: 'join-ready'; name: string; rows: number; candidates: string[] }
  // The merge happened: the joined data IS the dataset now.
  | { kind: 'joined'; stats: JoinStats; payload: DataParsePayload }
  | { kind: 'contract'; name: string; content: string }
  | {
      kind: 'contract-checked';
      /** The file the contract was drawn from, and when. */
      source: string;
      createdAt: string;
      payload: ContractCheck;
    }
  // Not an error of the page: the text given is not a contract, and says so.
  | { kind: 'contract-refused' }
  | { kind: 'error'; message: string };
