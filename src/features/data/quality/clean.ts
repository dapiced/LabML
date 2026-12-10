import { ANOMALY_THRESHOLD, isolationScores } from '@/features/data/quality/isolation';
import { inferColumnType, isMissing, parseNumber } from '@/features/ml/data/infer';
import { isNoteworthy, readDateColumn } from '@/features/ml/data/dates';
import { duplicateRowIndices, messyGroups, outlierFences } from '@/features/data/quality/checks';
import type { Cell } from '@/features/ml/data/types';
import {
  MISSING_CATEGORY,
  type CleanStats,
  type ColumnStep,
  type FittedColumn,
  type FittedRecipe,
  type ForcedType,
  type MissingStrategy,
  type RecipeOptions,
} from '@/features/data/quality/types';

/** Same threshold as the quality report. */
const NEAR_EMPTY_RATIO = 0.95;

/** Compact decimal formatting for imputed/clipped values. */
export function formatNumber(value: number): string {
  const rounded = Number(value.toFixed(6));
  return String(rounded);
}

function medianOf(values: Cell[]): number | null {
  const numbers: number[] = [];
  for (const value of values) {
    if (isMissing(value)) continue;
    const parsed = parseNumber(value as string);
    if (parsed !== null) numbers.push(parsed);
  }
  if (numbers.length === 0) return null;
  numbers.sort((a, b) => a - b);
  const mid = Math.floor(numbers.length / 2);
  return numbers.length % 2 === 1 ? numbers[mid] : (numbers[mid - 1] + numbers[mid]) / 2;
}

function meanOf(values: Cell[]): number | null {
  let sum = 0;
  let count = 0;
  for (const value of values) {
    if (isMissing(value)) continue;
    const parsed = parseNumber(value as string);
    if (parsed !== null) {
      sum += parsed;
      count += 1;
    }
  }
  return count === 0 ? null : sum / count;
}

function modeOf(values: Cell[]): string | null {
  const counts = new Map<string, number>();
  for (const value of values) {
    if (isMissing(value)) continue;
    const trimmed = (value as string).trim();
    counts.set(trimmed, (counts.get(trimmed) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [value, count] of [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  return best;
}

/**
 * V39: the strategy that actually applies to one column — its own override if
 * it has one, otherwise the file-wide default translated into the per-column
 * vocabulary. `impute` was never a strategy, only an instruction to pick one;
 * it becomes the median on a numeric column and the mode everywhere else,
 * which is exactly what the global path did before V39.
 */
export function strategyFor(
  step: ColumnStep | undefined,
  globalMissing: RecipeOptions['missing'],
  type: string,
): MissingStrategy {
  if (step?.missing !== undefined) return step.missing;
  if (globalMissing === 'keep') return 'keep';
  if (globalMissing === 'dropRows') return 'dropRows';
  return type === 'numeric' ? 'median' : 'mode';
}

/** V39: the name of the indicator column added beside `column`. */
export function indicatorName(column: string): string {
  return `${column}_absent`;
}

/**
 * V39: the single value one strategy fills a column's blanks with, or null
 * when the column cannot support it — a median over a column holding no
 * parseable number returns nothing, and returning nothing is the honest
 * answer. `constant` is used verbatim, including an empty string, because the
 * user typed it on purpose.
 */
function fillValueFor(
  strategy: MissingStrategy,
  step: ColumnStep | undefined,
  column: Cell[],
): string | null {
  switch (strategy) {
    case 'median': {
      const median = medianOf(column);
      return median === null ? null : formatNumber(median);
    }
    case 'mean': {
      const mean = meanOf(column);
      return mean === null ? null : formatNumber(mean);
    }
    case 'mode':
      return modeOf(column);
    case 'constant':
      return step?.constant ?? null;
    case 'category':
      return MISSING_CATEGORY;
    default:
      return null;
  }
}

function dropRows(columns: Cell[][], toDrop: Set<number>): Cell[][] {
  return columns.map((column) => column.filter((_, index) => !toDrop.has(index)));
}

/**
 * Applies the cleaning recipe to a copy of the dataset, in a fixed order:
 * trim → merge variants → drop structural columns → drop duplicate rows →
 * missing values → clip outliers. Always starts from the data it is given
 * (the caller keeps the original), so toggling options never compounds.
 *
 * V78: fit, then transform. Without `frozen` the recipe reads its values off
 * this file and returns them (`fitted`). With `frozen` it uses those values
 * instead: the fill value, the fences, the spelling kept and the columns
 * dropped are the reference's, whatever this file would have said. What the
 * reference never saw (a column it did not have) is read off this file, and
 * the column is named in `stats.replay.refitted`.
 */
export function applyRecipe(
  header: string[],
  source: Cell[][],
  options: RecipeOptions,
  frozen?: FittedRecipe,
  sourceName = '',
): {
  header: string[];
  columns: Cell[][];
  stats: CleanStats;
  survivingRows: number[];
  fitted: FittedRecipe;
} {
  // The values this run used: the reference's on a replay, this file's otherwise.
  const fitted: FittedRecipe = frozen ?? {
    source: sourceName,
    rows: source[0]?.length ?? 0,
    columns: {},
  };
  const learn = (name: string): FittedColumn => (fitted.columns[name] ??= {});
  const known = (name: string): FittedColumn | undefined =>
    frozen === undefined ? undefined : frozen.columns[name];
  const usedFrozen = new Set<string>();
  const readHere = new Set<string>();
  let outHeader = [...header];
  let columns = source.map((column) => [...column]);
  // V40: the index in `source` that each current row came from. Every step
  // that drops rows filters this alongside the data, so the diff can attribute
  // a change to the row it actually came from.
  let surviving = Array.from({ length: source[0]?.length ?? 0 }, (_, index) => index);
  // Forced types steer every type-sensitive step; inference is the fallback.
  const typeOf = (name: string, values: Cell[]) => {
    const overrides = options.types as Partial<Record<string, ForcedType>> | undefined;
    // On a replay the column reads as it did on the reference: twenty rows of
    // a category can look like free text, and the strategy would change.
    const type = overrides?.[name] ?? known(name)?.type ?? inferColumnType(name, values);
    // The last reading wins: a column of messy spellings can read as text
    // before they are merged and as a category after, and the later reading
    // is the one that picked the fill.
    if (frozen === undefined) learn(name).type = type;
    return type;
  };
  const stats: CleanStats = {
    trimmedCells: 0,
    mergedCells: 0,
    droppedDuplicateRows: 0,
    droppedColumns: [],
    imputedCells: 0,
    indicatorColumns: [],
    imputedWithoutIndicator: [],
    droppedByColumn: {},
    droppedMissingRows: 0,
    clippedCells: 0,
    clippedByColumn: {},
    derivedColumns: [],
    dateReadings: [],
    droppedAnomalyRows: 0,
    rowCount: 0,
    columnCount: 0,
  };

  if (options.trimWhitespace) {
    for (const column of columns) {
      for (let r = 0; r < column.length; r++) {
        const raw = column[r];
        if (raw === null) continue;
        const trimmed = raw.trim();
        if (trimmed !== raw) {
          column[r] = trimmed;
          stats.trimmedCells += 1;
        }
      }
    }
  }

  if (options.mergeVariants) {
    for (let i = 0; i < outHeader.length; i++) {
      const type = typeOf(outHeader[i], columns[i]);
      if (type !== 'categorical' && type !== 'boolean' && type !== 'text') continue;
      const column = columns[i];
      const keptBefore = known(outHeader[i])?.spellings;
      if (keptBefore !== undefined) {
        // The spelling the reference kept, for every variant it had merged.
        for (let r = 0; r < column.length; r++) {
          const raw = column[r];
          if (raw === null) continue;
          const kept = keptBefore[raw.trim().toLowerCase()];
          if (kept !== undefined && raw !== kept) {
            column[r] = kept;
            stats.mergedCells += 1;
            usedFrozen.add(outHeader[i]);
          }
        }
      }
      for (const group of messyGroups(column)) {
        const variants = new Set(group.variants);
        if (frozen === undefined) {
          (learn(outHeader[i]).spellings ??= {})[group.canonical.trim().toLowerCase()] =
            group.canonical;
        } else {
          // Variants the reference never met are merged as this file spells
          // them most often, and the column says it was read here.
          readHere.add(outHeader[i]);
        }
        for (let r = 0; r < column.length; r++) {
          const raw = column[r];
          if (raw === null || raw === group.canonical) continue;
          if (
            variants.has(raw) ||
            raw.trim().toLowerCase() === group.canonical.trim().toLowerCase()
          ) {
            column[r] = group.canonical;
            stats.mergedCells += 1;
          }
        }
      }
    }
  }

  if (options.deriveDates) {
    const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
    const baseCount = outHeader.length;
    for (let i = 0; i < baseCount; i++) {
      if (typeOf(outHeader[i], columns[i]) !== 'date') continue;
      const year: Cell[] = [];
      const month: Cell[] = [];
      const weekday: Cell[] = [];
      // V77: one order for the column, and the day AS WRITTEN. With an
      // offset, `2025-03-01T23:30-05:00` is a Saturday for whoever wrote it,
      // though the instant falls on Sunday in UTC.
      const read = readDateColumn(columns[i], isMissing);
      if (isNoteworthy(read.reading)) {
        stats.dateReadings.push({ column: outHeader[i], reading: read.reading });
      }
      for (const value of read.values) {
        if (value === null) {
          year.push(null);
          month.push(null);
          weekday.push(null);
          continue;
        }
        const date = new Date(value.written);
        year.push(String(date.getUTCFullYear()));
        month.push(String(date.getUTCMonth() + 1).padStart(2, '0'));
        weekday.push(WEEKDAYS[date.getUTCDay()]);
      }
      const derived = [`${outHeader[i]}_year`, `${outHeader[i]}_month`, `${outHeader[i]}_weekday`];
      outHeader = [...outHeader, ...derived];
      columns.push(year, month, weekday);
      stats.derivedColumns.push(...derived);
    }
  }

  if (options.dropStructural && frozen?.droppedColumns !== undefined) {
    // A replay drops what the reference dropped and nothing else. Twenty rows
    // of one class make a constant column out of the target: measured, 37
    // batches of 200 on the fraud demo.
    const gone = new Set(frozen.droppedColumns);
    const keep: number[] = [];
    for (let i = 0; i < outHeader.length; i++) {
      if (gone.has(outHeader[i])) stats.droppedColumns.push(outHeader[i]);
      else keep.push(i);
    }
    outHeader = keep.map((i) => outHeader[i]);
    columns = keep.map((i) => columns[i]);
  } else if (options.dropStructural) {
    const keep: number[] = [];
    for (let i = 0; i < outHeader.length; i++) {
      const values = columns[i];
      const rowCount = values.length;
      let missing = 0;
      const distinct = new Set<string>();
      for (const value of values) {
        if (isMissing(value)) missing += 1;
        else distinct.add((value as string).trim());
      }
      const nearEmpty = rowCount > 0 && missing / rowCount >= NEAR_EMPTY_RATIO;
      const constant = distinct.size <= 1;
      if (nearEmpty || constant) stats.droppedColumns.push(outHeader[i]);
      else keep.push(i);
    }
    if (frozen === undefined) fitted.droppedColumns = [...stats.droppedColumns];
    // A reference that never ran this step says nothing: decided here, and said.
    else for (const name of stats.droppedColumns) readHere.add(name);
    outHeader = keep.map((i) => outHeader[i]);
    columns = keep.map((i) => columns[i]);
  }

  if (options.dropDuplicates && columns.length > 0) {
    const duplicates = new Set(duplicateRowIndices(columns, columns[0].length));
    stats.droppedDuplicateRows = duplicates.size;
    if (duplicates.size > 0) {
      columns = dropRows(columns, duplicates);
      surviving = surviving.filter((_, index) => !duplicates.has(index));
    }
  }

  // V39: missing values, column by column. Two passes, and the order between
  // them is the whole point: every indicator is written BEFORE any blank is
  // filled, so an indicator always records where the blanks really were —
  // never where they were left after some other column's rule ran.
  if (columns.length > 0) {
    const indicators: { at: number; name: string; values: Cell[] }[] = [];
    for (let i = 0; i < outHeader.length; i++) {
      const step = options.columns[outHeader[i]];
      if (step?.indicator !== true) continue;
      const column = columns[i];
      if (!column.some((value) => isMissing(value))) continue; // nothing to mark
      indicators.push({
        at: i,
        name: indicatorName(outHeader[i]),
        values: column.map((value) => (isMissing(value) ? '1' : '0')),
      });
    }

    // Pass 2: rows to drop, gathered across every column that asked, then
    // applied once — dropping per column in sequence would shift the indices
    // the next column is about to use.
    const toDrop = new Set<number>();
    const dropSources: { column: string; rows: number[] }[] = [];
    for (let i = 0; i < outHeader.length; i++) {
      const name = outHeader[i];
      const column = columns[i];
      if (
        strategyFor(options.columns[name], options.missing, typeOf(name, column)) !== 'dropRows'
      ) {
        continue;
      }
      const rows: number[] = [];
      for (let r = 0; r < column.length; r++) {
        if (isMissing(column[r])) {
          rows.push(r);
          toDrop.add(r);
        }
      }
      if (rows.length > 0) dropSources.push({ column: name, rows });
    }

    // Pass 3: fill what stays. Computed on the pre-drop column, which is the
    // same set of values the report described.
    for (let i = 0; i < outHeader.length; i++) {
      const name = outHeader[i];
      const column = columns[i];
      const type = typeOf(name, column);
      const step = options.columns[name];
      const strategy = strategyFor(step, options.missing, type);
      if (strategy === 'keep' || strategy === 'dropRows') continue;

      // V78: the reference's value when it has one, even if this file would
      // give another. It is read here only when the reference has none (a
      // column it never had, a step switched on since), and fitted even when
      // nothing is blank today, so a later batch that has a blank is filled.
      // A frozen value answers the strategy that produced it: a median is not
      // reused once the column asks for a mean. A constant and the « MISSING »
      // category are typed, not fitted, so there is nothing to freeze.
      const typed = strategy === 'constant' || strategy === 'category';
      const seen = known(name);
      const frozenFill = !typed && seen?.fillStrategy === strategy ? seen.fill : undefined;
      const replacement =
        frozenFill === undefined ? fillValueFor(strategy, step, column) : frozenFill;
      // Null is written too: the reference looked and had nothing to fill with.
      if (frozen === undefined && !typed) {
        learn(name).fill = replacement;
        learn(name).fillStrategy = strategy;
      }
      // A refusal by name rather than a silent no-op: a mean over a column
      // with no parseable number has nothing to return, so the blanks stay
      // blank and the column is not counted as imputed.
      if (replacement === null) continue;

      let filled = 0;
      for (let r = 0; r < column.length; r++) {
        if (isMissing(column[r])) {
          column[r] = replacement;
          filled += 1;
        }
      }
      if (filled === 0) continue;
      if (frozenFill !== undefined) usedFrozen.add(name);
      else if (frozen !== undefined && !typed) readHere.add(name);
      stats.imputedCells += filled;
      if (step?.indicator !== true) stats.imputedWithoutIndicator.push(name);
    }

    if (toDrop.size > 0) {
      stats.droppedMissingRows = toDrop.size;
      for (const source of dropSources) {
        stats.droppedByColumn[source.column] = source.rows.length;
      }
      columns = dropRows(columns, toDrop);
      surviving = surviving.filter((_, index) => !toDrop.has(index));
      for (const indicator of indicators) {
        indicator.values = indicator.values.filter((_, index) => !toDrop.has(index));
      }
    }

    // Indicators are spliced in right after the column they describe, walking
    // from the right so the earlier insertion points stay valid.
    for (const indicator of [...indicators].sort((a, b) => b.at - a.at)) {
      outHeader.splice(indicator.at + 1, 0, indicator.name);
      columns.splice(indicator.at + 1, 0, indicator.values);
      stats.indicatorColumns.unshift(indicator.name);
    }
  }

  // V39: clipping is a per-column decision too — the global flag is the
  // default, and a column may opt in or out of it on its own.
  for (let i = 0; i < outHeader.length; i++) {
    const column = columns[i];
    const clip = options.columns[outHeader[i]]?.clipOutliers ?? options.clipOutliers;
    if (!clip) continue;
    const name = outHeader[i];
    if (typeOf(name, column) !== 'numeric') continue;
    // V78: the reference's fences when it has some for this column.
    const frozenFences = known(name)?.fences;
    const fences = frozenFences === undefined ? outlierFences(column) : frozenFences;
    // Null is written too. Measured: `parch` of titanic has no fences on the
    // file (three quarters of it is 0) and found some in 51 batches of 200,
    // so a replay that fitted whatever was absent clipped it there.
    if (frozen === undefined) learn(name).fences = fences;
    if (!fences) continue;
    let clipped = 0;
    for (let r = 0; r < column.length; r++) {
      const raw = column[r];
      if (raw === null || isMissing(raw)) continue;
      const parsed = parseNumber(raw);
      if (parsed === null) continue;
      if (parsed < fences.low) {
        column[r] = formatNumber(fences.low);
        clipped += 1;
      } else if (parsed > fences.high) {
        column[r] = formatNumber(fences.high);
        clipped += 1;
      }
    }
    if (clipped === 0) continue;
    stats.clippedCells += clipped;
    stats.clippedByColumn[name] = clipped;
    if (frozenFences !== undefined) usedFrozen.add(name);
    else if (frozen !== undefined) readHere.add(name);
  }

  // Last step, on the CLEANED data: the seeded isolation forest sees complete
  // numeric rows (imputed, clipped) and flags multivariate anomalies — the odd
  // COMBINATIONS the univariate Tukey fences cannot see. Seeded, so replaying
  // the recipe on the same file drops the same rows, always.
  if (options.dropAnomalies) {
    const anomalies = isolationScores(outHeader, columns);
    if (anomalies) {
      const keep: number[] = [];
      for (let r = 0; r < anomalies.scores.length; r++) {
        if (anomalies.scores[r] > ANOMALY_THRESHOLD) stats.droppedAnomalyRows += 1;
        else keep.push(r);
      }
      if (stats.droppedAnomalyRows > 0) {
        columns = columns.map((column) => keep.map((r) => column[r]));
        surviving = keep.map((r) => surviving[r]);
      }
    }
  }

  stats.rowCount = columns[0]?.length ?? 0;
  stats.columnCount = outHeader.length;
  if (frozen !== undefined) {
    stats.replay = {
      source: frozen.source,
      rows: frozen.rows,
      frozen: [...usedFrozen].filter((name) => !readHere.has(name)),
      refitted: [...readHere],
      // The forest is not frozen: it scores the rows of the file it is given.
      anomaliesHere: options.dropAnomalies,
    };
  }
  // V40: which SOURCE row each surviving row came from. Without this the diff
  // would pair row 7 with a different row 7 the moment anything was dropped,
  // and report every subsequent row as changed.
  return { header: outHeader, columns, stats, survivingRows: surviving, fitted };
}
