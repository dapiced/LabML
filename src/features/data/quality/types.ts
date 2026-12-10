import type { DateReading } from '@/features/ml/data/dates';
import type { ColumnType } from '@/features/ml/data/types';
import type { ValidityFinding } from '@/features/data/quality/validity';
import type { ConsistencyFinding } from '@/features/data/quality/consistency';
import type { ScoreBreakdown } from '@/features/data/quality/checks';
/** Issue report and cleaning recipe types for the Data Studio. */

export interface MissingColumn {
  column: string;
  count: number;
  /** count / rowCount. */
  ratio: number;
}

export interface OutlierColumn {
  column: string;
  count: number;
  /** Tukey fences: values outside [low, high] are flagged. */
  low: number;
  high: number;
}

export interface MessyGroup {
  /** The most frequent raw spelling — variants are rewritten to it. */
  canonical: string;
  /** Distinct raw spellings observed (canonical included), capped for display. */
  variants: string[];
  /** Cells that are not already the canonical spelling. */
  cellCount: number;
}

export interface MessyColumn {
  column: string;
  groups: MessyGroup[];
  cellCount: number;
}

export type StructuralKind = 'constant' | 'nearEmpty' | 'id';

export interface StructuralIssue {
  column: string;
  kind: StructuralKind;
}

export interface QualityReport {
  rowCount: number;
  columnCount: number;
  cellCount: number;
  missingCells: number;
  /** Columns with at least one missing cell, worst first. */
  missingColumns: MissingColumn[];
  /** Rows identical to an earlier row (the first occurrence is not counted). */
  duplicateRows: number;
  messyColumns: MessyColumn[];
  messyCells: number;
  outlierColumns: OutlierColumn[];
  outlierCells: number;
  structural: StructuralIssue[];
  /**
   * V40: values that are present, correctly typed and still impossible —
   * an age of 200, a date in the future. Reported, never repaired.
   */
  validity: ValidityFinding[];
  invalidCells: number;
  /** V40: rows where two columns contradict each other. */
  consistency: ConsistencyFinding[];
  inconsistentRows: number;
  /** 0–100; deterministic function of the ratios above. */
  score: number;
  /** V40: the score, explained by its parts instead of asserted. */
  breakdown: ScoreBreakdown[];
}

/** Forceable column types — they steer the cleaning, not the "before" report. */
export type ForcedType = 'numeric' | 'categorical' | 'text' | 'date';

/**
 * V39: what to do with the blanks in ONE column.
 *
 * `keep` and `dropRows` were the only whole-file choices before; the rest are
 * new, and they exist because a single global strategy is the kind of default
 * that looks tidy and quietly makes the data worse — a median is right for an
 * age and meaningless for a postcode.
 */
export type MissingStrategy =
  | 'keep'
  /** Drop every row where THIS column is blank. */
  | 'dropRows'
  | 'median'
  | 'mean'
  /** The most frequent value — the only sensible fill for a category. */
  | 'mode'
  /** A value the user typed, used verbatim. */
  | 'constant'
  /** A « MANQUANT » level: absence becomes a category of its own. */
  | 'category';

/** V39: the label `category` fills in with — a level, not a guess. */
export const MISSING_CATEGORY = 'MANQUANT';

/**
 * V39: one column's overrides. Every field is optional: an absent field means
 * « follow the global setting », so the file-wide options become defaults
 * rather than commands, and an untouched column behaves exactly as before.
 */
export interface ColumnStep {
  /** Overrides `missing` for this column. */
  missing?: MissingStrategy;
  /** The value used when `missing` is `constant`. */
  constant?: string;
  /**
   * Add a `<column>_absent` column recording where the blanks were, BEFORE
   * filling them. Imputing without marking destroys information: a blank
   * field is rarely blank at random, and the fact of the blank is frequently
   * predictive in its own right.
   */
  indicator?: boolean;
  /** Overrides `clipOutliers` for this column. */
  clipOutliers?: boolean;
}

export interface RecipeOptions {
  /** Trim leading/trailing whitespace in every cell. */
  trimWhitespace: boolean;
  /** Rewrite case/whitespace variants of a category to the most frequent spelling. */
  mergeVariants: boolean;
  /** Drop rows identical to an earlier row. */
  dropDuplicates: boolean;
  /** Drop constant and near-empty columns (identifiers are kept). */
  dropStructural: boolean;
  missing: 'keep' | 'impute' | 'dropRows';
  /** Clamp numeric values to the Tukey fences of their column. */
  clipOutliers: boolean;
  /** Expand every date column into `_year`, `_month` and `_weekday` columns. */
  deriveDates: boolean;
  /** Drop rows the seeded isolation forest flags as multivariate anomalies. */
  dropAnomalies: boolean;
  /** Per-column type overrides; absent columns keep their inferred type. */
  types: Record<string, ForcedType>;
  /**
   * V39: per-column steps. The global settings above are the defaults a column
   * may override; a column with no entry here is treated exactly as it was
   * before V39, which is what keeps every previously exported recipe valid.
   */
  columns: Record<string, ColumnStep>;
}

/**
 * V78: what a recipe learned from the file it was fitted on.
 *
 * A cleaning step is a small model. Its median, its fences, the spelling it
 * keeps and the columns it drops are parameters, read off one file. Until this
 * wave a recipe stored the strategy alone and read them again off every file
 * it was replayed on. Measured on batches of 20 rows drawn from the demos: the
 * median of titanic's `age` ran from 16 to 45 (28 on the file), the upper
 * fence of `fare` from 11.6 to 273.8 (65.6), and the target of fraud was
 * dropped as a constant column in 37 batches of 200.
 *
 * Values and names only. Never a row.
 */
export interface FittedColumn {
  /** How the column read on the reference: it picks the fill strategy. */
  type?: ColumnType;
  /** What a blank is filled with (median, mean or most frequent value). Null: nothing to fill with. */
  fill?: string | null;
  /** The strategy that produced `fill`. A column that asks for another one is fitted again. */
  fillStrategy?: MissingStrategy;
  /** The Tukey fences values are clamped to. Null: the reference had none, so nothing is clamped. */
  fences?: { low: number; high: number } | null;
  /** Lower-cased spelling → the spelling kept, for the variants that were merged. */
  spellings?: Record<string, string>;
}

export interface FittedRecipe {
  /** The file the values were read from, and how many rows it had. */
  source: string;
  rows: number;
  columns: Record<string, FittedColumn>;
  /**
   * Constant or near-empty columns that were dropped. No other is dropped on
   * replay. Absent when the step was off on the reference.
   */
  droppedColumns?: string[];
}

/** V78: how a replay went. Present only when fitted values were supplied. */
export interface ReplayStats {
  source: string;
  rows: number;
  /** Columns cleaned with at least one value of the reference. */
  frozen: string[];
  /** Columns where a value had to be read off the current file: unknown to the reference. */
  refitted: string[];
  /** The isolation forest is not frozen: anomalies were searched in the current file. */
  anomaliesHere: boolean;
}

export interface CleanStats {
  trimmedCells: number;
  mergedCells: number;
  droppedDuplicateRows: number;
  droppedColumns: string[];
  imputedCells: number;
  droppedMissingRows: number;
  clippedCells: number;
  /** V78: clamped cells per column. The Data Studio does not know which one will be predicted. */
  clippedByColumn: Record<string, number>;
  /** V78: set when the recipe ran on values fitted on another file. */
  replay?: ReplayStats;
  derivedColumns: string[];
  /** V77: how each derived date column was read, when there is something to say. */
  dateReadings: { column: string; reading: DateReading }[];
  /** V39: `<column>_absent` columns added, in the order they were added. */
  indicatorColumns: string[];
  /**
   * V39: columns that were imputed WITHOUT an indicator. Not an error — just
   * the thing the UI must say out loud, because filling a blank silently
   * erases the fact that it was blank.
   */
  imputedWithoutIndicator: string[];
  /** V39: how many rows each per-column `dropRows` removed, by column. */
  droppedByColumn: Record<string, number>;
  droppedAnomalyRows: number;
  /** Shape after cleaning. */
  rowCount: number;
  columnCount: number;
}

export const DEFAULT_RECIPE: RecipeOptions = {
  trimWhitespace: true,
  mergeVariants: true,
  dropDuplicates: true,
  dropStructural: false,
  missing: 'impute',
  clipOutliers: false,
  deriveDates: false,
  dropAnomalies: false,
  types: {},
  columns: {},
};

const FORCED_TYPES: ForcedType[] = ['numeric', 'categorical', 'text', 'date'];
const MISSING_STRATEGIES: MissingStrategy[] = [
  'keep',
  'dropRows',
  'median',
  'mean',
  'mode',
  'constant',
  'category',
];
const MISSING_MODES = ['keep', 'impute', 'dropRows'] as const;
const BOOLEAN_KEYS = [
  'trimWhitespace',
  'mergeVariants',
  'dropDuplicates',
  'dropStructural',
  'clipOutliers',
  'deriveDates',
  'dropAnomalies',
] as const;

/**
 * V78: the fitted values of a recipe file. Same contract as the options: what
 * is not understood is left out, never guessed. A recipe written before V78
 * has no such key, and replays by reading the current file, as it always did.
 */
const COLUMN_TYPES: ColumnType[] = ['numeric', 'categorical', 'boolean', 'date', 'text', 'id'];

function parseFitted(raw: unknown): FittedRecipe | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const record = raw as Record<string, unknown>;
  if (typeof record.columns !== 'object' || record.columns === null) return undefined;
  const fitted: FittedRecipe = {
    source: typeof record.source === 'string' ? record.source : '',
    rows: typeof record.rows === 'number' && Number.isFinite(record.rows) ? record.rows : 0,
    columns: {},
  };
  if (Array.isArray(record.droppedColumns)) {
    fitted.droppedColumns = record.droppedColumns.filter(
      (name): name is string => typeof name === 'string',
    );
  }
  for (const [name, value] of Object.entries(record.columns as Record<string, unknown>)) {
    if (typeof value !== 'object' || value === null) continue;
    const entry = value as Record<string, unknown>;
    const column: FittedColumn = {};
    if (COLUMN_TYPES.includes(entry.type as ColumnType)) column.type = entry.type as ColumnType;
    if (typeof entry.fill === 'string' || entry.fill === null) column.fill = entry.fill;
    if (entry.fences === null) column.fences = null;
    if (MISSING_STRATEGIES.includes(entry.fillStrategy as MissingStrategy)) {
      column.fillStrategy = entry.fillStrategy as MissingStrategy;
    }
    const fences = entry.fences as { low?: unknown; high?: unknown } | null | undefined;
    if (
      typeof fences === 'object' &&
      fences !== null &&
      typeof fences.low === 'number' &&
      typeof fences.high === 'number' &&
      Number.isFinite(fences.low) &&
      Number.isFinite(fences.high) &&
      fences.low <= fences.high
    ) {
      column.fences = { low: fences.low, high: fences.high };
    }
    if (typeof entry.spellings === 'object' && entry.spellings !== null) {
      const spellings: Record<string, string> = {};
      for (const [key, kept] of Object.entries(entry.spellings as Record<string, unknown>)) {
        if (typeof kept === 'string') spellings[key] = kept;
      }
      if (Object.keys(spellings).length > 0) column.spellings = spellings;
    }
    fitted.columns[name] = column;
  }
  return fitted;
}

/**
 * Parses an exported recipe file back into options: strict on the fields it
 * knows, silent on the ones it does not — a recipe exported by a future
 * version still replays what this version understands. Returns null when the
 * payload is not a LabML recipe at all.
 */
export function parseRecipeFile(
  json: string,
): { options: RecipeOptions; source?: string; exportedAt?: string; fitted?: FittedRecipe } | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;
  const record = parsed as Record<string, unknown>;
  if (typeof record.options !== 'object' || record.options === null) return null;
  const raw = record.options as Record<string, unknown>;

  const options: RecipeOptions = { ...DEFAULT_RECIPE, types: {}, columns: {} };
  const flags = options as Record<(typeof BOOLEAN_KEYS)[number], boolean>;
  for (const key of BOOLEAN_KEYS) {
    if (typeof raw[key] === 'boolean') flags[key] = raw[key];
  }
  if (MISSING_MODES.includes(raw.missing as (typeof MISSING_MODES)[number])) {
    options.missing = raw.missing as RecipeOptions['missing'];
  }
  if (typeof raw.types === 'object' && raw.types !== null) {
    for (const [column, type] of Object.entries(raw.types as Record<string, unknown>)) {
      if (FORCED_TYPES.includes(type as ForcedType)) options.types[column] = type as ForcedType;
    }
  }
  // V39: per-column steps. Same contract as everything above — a step whose
  // strategy this version does not know is skipped rather than guessed at, and
  // a recipe exported before V39 simply has no `columns` key and replays as it
  // always did.
  if (typeof raw.columns === 'object' && raw.columns !== null) {
    for (const [column, value] of Object.entries(raw.columns as Record<string, unknown>)) {
      if (typeof value !== 'object' || value === null) continue;
      const entry = value as Record<string, unknown>;
      const step: ColumnStep = {};
      if (MISSING_STRATEGIES.includes(entry.missing as MissingStrategy)) {
        step.missing = entry.missing as MissingStrategy;
      }
      if (typeof entry.constant === 'string') step.constant = entry.constant;
      if (typeof entry.indicator === 'boolean') step.indicator = entry.indicator;
      if (typeof entry.clipOutliers === 'boolean') step.clipOutliers = entry.clipOutliers;
      // A step that survived nothing is not a step: keeping it would put an
      // empty override in the recipe and make the list of decisions lie.
      if (Object.keys(step).length > 0) options.columns[column] = step;
    }
  }
  return {
    options,
    fitted: parseFitted(record.fitted),
    source: typeof record.source === 'string' ? record.source : undefined,
    exportedAt: typeof record.exportedAt === 'string' ? record.exportedAt : undefined,
  };
}
