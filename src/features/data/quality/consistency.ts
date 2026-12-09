/**
 * V40: cross-column consistency — rows where two columns contradict each other.
 *
 * A delivery date before its order date, a total that is not quantity × price:
 * every value is present, correctly typed, individually plausible, and the ROW
 * is still impossible. Validity checks one column at a time and cannot see it.
 *
 * **Why this is not SQL.** The plan proposed running these rules through V29's
 * DuckDB, since the file is already registered there. Building it made the cost
 * obvious: DuckDB is an announced, opt-in 18–22 MB download, so routing these
 * checks through it would make a universally applicable check conditional on a
 * large download the user may well decline — a quality panel that is empty for
 * most people. Comparing two columns of a table already in memory is a loop, so
 * it is a loop, and every user gets it. DuckDB keeps the job it is genuinely
 * needed for: arbitrary SQL, and the Parquet export.
 *
 * The rules follow the same two laws as `validity.ts`: they fire on evidence
 * rather than on column names alone, and they report without ever repairing.
 */
import { isMissing, parseNumber } from '@/features/ml/data/infer';
import { readDateColumn } from '@/features/ml/data/dates';
import { MAX_EXAMPLE_ROWS, APPLICABILITY } from '@/features/data/quality/validity';
import type { Cell } from '@/features/ml/data/types';

export type ConsistencyRule =
  /** An "end" date strictly before its matching "start" date. */
  | 'dateOrder'
  /** A total that does not match quantity × unit price. */
  | 'productMismatch';

export interface ConsistencyFinding {
  rule: ConsistencyRule;
  /** The columns the rule compared, in the order it compared them. */
  columns: string[];
  rows: number[];
  count: number;
  /** One rendered example per listed row, e.g. « 2025-01-04 → 2024-12-30 ». */
  examples: string[];
}

/** Relative tolerance on the product rule — money is rounded, not exact. */
export const PRODUCT_TOLERANCE = 0.01;

function normalize(column: string): string {
  return column.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
}

const START_HINTS = ['debut', 'start', 'commande', 'order', 'creation', 'created', 'from'] as const;
const END_HINTS = ['fin', 'end', 'livraison', 'delivery', 'cloture', 'closed', 'to'] as const;
const QUANTITY_HINTS = ['quantity', 'quantite', 'qte', 'qty', 'nombre'] as const;
const UNIT_PRICE_HINTS = [
  'unit_price',
  'prix_unitaire',
  'unitprice',
  'prixunitaire',
  'pu',
] as const;
const TOTAL_HINTS = ['total', 'montant', 'amount', 'sum'] as const;

function findColumn(header: readonly string[], hints: readonly string[]): number {
  return header.findIndex((name) => hints.some((hint) => normalize(name).includes(hint)));
}

/** Parses a whole column as dates, or returns null when it is not one. */
function asDates(values: Cell[]): (number | null)[] | null {
  // V77: each column under its own order, the one its cells prove.
  const parsed = readDateColumn(values, isMissing).values.map((value) => value?.at ?? null);
  let usable = 0;
  let ok = 0;
  for (let row = 0; row < values.length; row++) {
    if (isMissing(values[row])) continue;
    usable += 1;
    if (parsed[row] !== null) ok += 1;
  }
  if (usable === 0 || ok / usable < APPLICABILITY) return null;
  return parsed;
}

function asNumbers(values: Cell[]): (number | null)[] | null {
  const parsed: (number | null)[] = [];
  let usable = 0;
  let ok = 0;
  for (const value of values) {
    if (isMissing(value)) {
      parsed.push(null);
      continue;
    }
    usable += 1;
    const number = parseNumber((value as string).trim());
    parsed.push(number);
    if (number !== null) ok += 1;
  }
  if (usable === 0 || ok / usable < APPLICABILITY) return null;
  return parsed;
}

function build(
  rule: ConsistencyRule,
  columns: string[],
  failures: { row: number; example: string }[],
): ConsistencyFinding | null {
  if (failures.length === 0) return null;
  const capped = failures.slice(0, MAX_EXAMPLE_ROWS);
  return {
    rule,
    columns,
    rows: capped.map((f) => f.row),
    examples: capped.map((f) => f.example),
    count: failures.length,
  };
}

const cell = (values: Cell[], row: number): string | null =>
  isMissing(values[row]) ? null : (values[row] as string).trim();

/**
 * V63: one rule applied to its columns WITHOUT asking whether it applies.
 * `cells` holds the rule's columns in the rule's own order. A row is tested
 * when every value it needs can be read; a missing endpoint is a MISSING
 * value, already reported as one.
 */
export function applyConsistency(
  rule: ConsistencyRule,
  cells: Cell[][],
): { failures: { row: number; example: string }[]; tested: number } {
  const rows = cells[0]?.length ?? 0;
  const failures: { row: number; example: string }[] = [];
  let tested = 0;
  if (rule === 'dateOrder') {
    const [start, end] = cells;
    // A start written day first and an end written month first are each read
    // their own way: the order belongs to the column, not to the pair.
    const starts = readDateColumn(start, isMissing).values;
    const ends = readDateColumn(end, isMissing).values;
    for (let row = 0; row < rows; row++) {
      const from = starts[row]?.at ?? null;
      const to = ends[row]?.at ?? null;
      if (from === null || to === null) continue;
      tested += 1;
      if (to < from) failures.push({ row, example: `${String(start[row])} → ${String(end[row])}` });
    }
    return { failures, tested };
  }
  const [qty, unit, total] = cells;
  for (let row = 0; row < rows; row++) {
    const number = (values: Cell[]) => {
      const text = cell(values, row);
      return text === null ? null : parseNumber(text);
    };
    const q = number(qty);
    const u = number(unit);
    const t = number(total);
    if (q === null || u === null || t === null) continue;
    tested += 1;
    const expected = q * u;
    // Relative tolerance, because a rounded total is not a wrong total.
    const slack = Math.max(Math.abs(expected) * PRODUCT_TOLERANCE, 0.01);
    if (Math.abs(t - expected) > slack) failures.push({ row, example: `${q} × ${u} ≠ ${t}` });
  }
  return { failures, tested };
}

/**
 * The rules that apply to a file, with the columns each one reads: names make
 * a rule a candidate, the values decide. Exactly the guards `checkConsistency`
 * has always used.
 */
export function applicableConsistency(
  header: readonly string[],
  columns: Cell[][],
): { rule: ConsistencyRule; columns: string[] }[] {
  const rules: { rule: ConsistencyRule; columns: string[] }[] = [];

  const startAt = findColumn(header, START_HINTS);
  const endAt = findColumn(header, END_HINTS);
  if (startAt >= 0 && endAt >= 0 && startAt !== endAt) {
    if (asDates(columns[startAt] ?? []) && asDates(columns[endAt] ?? [])) {
      rules.push({ rule: 'dateOrder', columns: [header[startAt], header[endAt]] });
    }
  }

  const qtyAt = findColumn(header, QUANTITY_HINTS);
  const unitAt = findColumn(header, UNIT_PRICE_HINTS);
  const totalAt = findColumn(header, TOTAL_HINTS);
  if (qtyAt >= 0 && unitAt >= 0 && totalAt >= 0 && totalAt !== unitAt) {
    const cells = [columns[qtyAt] ?? [], columns[unitAt] ?? [], columns[totalAt] ?? []];
    if (asNumbers(cells[0]) && asNumbers(cells[1]) && asNumbers(cells[2])) {
      const { failures, tested } = applyConsistency('productMismatch', cells);
      // If most rows disagree, these three columns are not quantity, price and
      // total — the rule has misread the file and says nothing rather than
      // flagging every row of it.
      if (tested > 0 && failures.length / tested <= 1 - APPLICABILITY) {
        rules.push({
          rule: 'productMismatch',
          columns: [header[qtyAt], header[unitAt], header[totalAt]],
        });
      }
    }
  }
  return rules;
}

export function checkConsistency(
  header: readonly string[],
  columns: Cell[][],
): ConsistencyFinding[] {
  const found: ConsistencyFinding[] = [];
  for (const { rule, columns: names } of applicableConsistency(header, columns)) {
    const cells = names.map((name) => columns[header.indexOf(name)] ?? []);
    const finding = build(rule, names, applyConsistency(rule, cells).failures);
    if (finding) found.push(finding);
  }
  return found.sort((a, b) => b.count - a.count);
}

/** Impossible rows across every consistency rule — what the score charges for. */
export function inconsistentRowCount(findings: readonly ConsistencyFinding[]): number {
  return findings.reduce((total, finding) => total + finding.count, 0);
}
