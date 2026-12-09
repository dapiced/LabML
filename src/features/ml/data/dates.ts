/**
 * V77: one way to read a date.
 *
 * Until this wave two patterns disagreed. The one that TYPES a column
 * (`infer.ts`) knew `2025-03-01T10:30:00Z`, offsets and fractions of a second;
 * the one that READS a cell did not. Such a column was offered for the
 * chronological split and the forecast, then every cell of it failed: a
 * refusal « not dated », or a series of zero points with sixty rows dropped.
 *
 * And `03/04/2025` was decided cell by cell: day first, unless the second
 * number was above 12. Measured before building, on a file that writes the
 * month first:
 *
 *   a year of days      132 of 365 cells read backwards (36 %)
 *                       20 of the 73 newest-rows test set are not the newest
 *   two years of weeks  40 of 104 cells, 5 of 21 test rows
 *   the energy demo     23 of 48 test rows are not the newest, and the test
 *                       RMSE of the ensemble reads 17.82 where the honest
 *                       split gives 19.25: a score flattered by 7 %
 *
 * A chronological split promises that the test rows are the newest. A date
 * read backwards breaks that promise in silence, and the score that comes out
 * has seen the future.
 *
 * So a column has ONE order, decided on the whole column by the cells that
 * prove something: a number above 12 cannot be a month. No cell decides: day
 * first, and said to be unproven (twelve months dated on the 1st never
 * decide; ten random days of a year always did, over 200,000 draws). Both
 * orders proven: the majority holds, and the cells proving the other are not
 * dates any more. They are counted, like every cell that cannot be read.
 *
 * Three more things the old reader did in silence, measured the same day:
 * `31/02/2025` became the 3rd of March, `2025-02-30` the 2nd; `01/02/98`
 * became 2098. An impossible day is now unreadable, and a two-digit year
 * follows one written rule.
 *
 * A date with an offset is two things. `2025-03-01T23:30:00-05:00` is an
 * instant, the 2nd of March at 04:30 UTC, and a day as its author wrote it,
 * Saturday the 1st. The instant orders the rows; the written day names the
 * year, the month and the weekday.
 *
 * Pure functions, and the only place a date pattern lives.
 */

/** `dmy`: 31/12/2025. `mdy`: 12/31/2025. */
export type DayMonthOrder = 'dmy' | 'mdy';

export interface DateValue {
  /** The instant, in milliseconds since the epoch, UTC. Orders the rows. */
  at: number;
  /**
   * The moment as written, read as if it were UTC: its `getUTC*` fields are
   * the year, month, day and hour the cell shows, whatever its offset.
   */
  written: number;
}

/** What a column said about its own dates: enough to announce, no cell kept. */
export interface DateReading {
  /** The order of the `03/04/2025` cells; `null` when the column has none. */
  order: DayMonthOrder | null;
  /** Cells that prove that order. Zero: read day first, unproven. */
  proving: number;
  /** Cells that prove the other order: not read as dates. */
  contrary: number;
  /** Cells shaped like a date that name a day which does not exist. */
  impossible: number;
  /** Cells whose year has two digits, read by the pivot below. */
  twoDigitYears: number;
}

/**
 * A two-digit year: 00 to 68 is 2000 to 2068, 69 to 99 is 1969 to 1999. The
 * POSIX rule. It does not depend on today's date, so a file reads the same
 * next year.
 */
export const TWO_DIGIT_PIVOT = 69;

const TIME = String.raw`(?:[ T](\d{1,2}):(\d{2})(?::(\d{2})(?:[.,](\d+))?)?)?`;
const ZONE = String.raw`(?:\s?(Z|[+-]\d{2}(?::?\d{2})?))?`;
/** Year first: `2025-03-01`, `2025/03/01`, with or without a time and a zone. */
const YEAR_FIRST = new RegExp(String.raw`^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})${TIME}${ZONE}$`, 'i');
/** `2025-03`: a month, read as its first day. */
const YEAR_MONTH = /^(\d{4})-(\d{2})$/;
/** Year last: `31/12/2025`, `12.31.25`. The order of the first two is the column's. */
const YEAR_LAST = new RegExp(String.raw`^(\d{1,2})([-/.])(\d{1,2})\2(\d{2}|\d{4})${TIME}$`);

interface Shape {
  /** Year-last cells are the ones whose order must be decided. */
  yearLast: boolean;
  first: number;
  second: number;
  year: number;
  twoDigitYear: boolean;
  hour: number;
  minute: number;
  second2: number;
  millis: number;
  /** Minutes east of UTC; `null` when the cell names no zone. */
  offset: number | null;
}

function offsetMinutes(zone: string | undefined): number | null {
  if (zone === undefined) return null;
  if (zone.toUpperCase() === 'Z') return 0;
  const sign = zone.startsWith('-') ? -1 : 1;
  const digits = zone.slice(1).replace(':', '');
  const hours = Number(digits.slice(0, 2));
  const minutes = digits.length > 2 ? Number(digits.slice(2)) : 0;
  if (hours > 23 || minutes > 59) return Number.NaN;
  return sign * (hours * 60 + minutes);
}

/** `.5` is 500 ms, `.123456` is 123: what follows the third digit is below a millisecond. */
function millisOf(fraction: string | undefined): number {
  return fraction === undefined ? 0 : Number(fraction.slice(0, 3).padEnd(3, '0'));
}

function shapeOf(text: string): Shape | null {
  const month = YEAR_MONTH.exec(text);
  if (month) {
    return {
      yearLast: false,
      year: Number(month[1]),
      first: Number(month[2]),
      second: 1,
      twoDigitYear: false,
      hour: 0,
      minute: 0,
      second2: 0,
      millis: 0,
      offset: null,
    };
  }
  const yearFirst = YEAR_FIRST.exec(text);
  if (yearFirst) {
    return {
      yearLast: false,
      year: Number(yearFirst[1]),
      first: Number(yearFirst[3]),
      second: Number(yearFirst[4]),
      twoDigitYear: false,
      hour: Number(yearFirst[5] ?? 0),
      minute: Number(yearFirst[6] ?? 0),
      second2: Number(yearFirst[7] ?? 0),
      millis: millisOf(yearFirst[8]),
      offset: offsetMinutes(yearFirst[9]),
    };
  }
  const yearLast = YEAR_LAST.exec(text);
  if (yearLast) {
    const short = yearLast[4].length === 2;
    const year = Number(yearLast[4]);
    return {
      yearLast: true,
      first: Number(yearLast[1]),
      second: Number(yearLast[3]),
      year: short ? (year < TWO_DIGIT_PIVOT ? 2000 + year : 1900 + year) : year,
      twoDigitYear: short,
      hour: Number(yearLast[5] ?? 0),
      minute: Number(yearLast[6] ?? 0),
      second2: Number(yearLast[7] ?? 0),
      millis: millisOf(yearLast[8]),
      offset: null,
    };
  }
  return null;
}

function daysIn(year: number, month: number): number {
  // Day 0 of the next month is the last day of this one.
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** The value of a shape under one order, or `null` when that day does not exist. */
function valueOf(shape: Shape, order: DayMonthOrder): DateValue | null {
  const month = !shape.yearLast || order === 'mdy' ? shape.first : shape.second;
  const day = !shape.yearLast || order === 'mdy' ? shape.second : shape.first;
  if (month < 1 || month > 12 || day < 1 || day > daysIn(shape.year, month)) return null;
  if (shape.hour > 23 || shape.minute > 59 || shape.second2 > 59) return null;
  if (Number.isNaN(shape.offset)) return null;
  const written = Date.UTC(
    shape.year,
    month - 1,
    day,
    shape.hour,
    shape.minute,
    shape.second2,
    shape.millis,
  );
  return { at: written - (shape.offset ?? 0) * 60_000, written };
}

/** What one cell proves about the order of its column, if anything. */
function proofOf(shape: Shape): DayMonthOrder | null {
  if (!shape.yearLast) return null;
  const asDmy = valueOf(shape, 'dmy') !== null;
  const asMdy = valueOf(shape, 'mdy') !== null;
  if (asDmy && !asMdy) return 'dmy';
  if (asMdy && !asDmy) return 'mdy';
  return null;
}

/**
 * Whether a cell is a date under SOME order: what types a column. It uses the
 * reader itself, so a column typed « date » is a column that can be read.
 */
export function isDateLike(text: string): boolean {
  const shape = shapeOf(text.trim());
  return shape !== null && (valueOf(shape, 'dmy') !== null || valueOf(shape, 'mdy') !== null);
}

/** Reads one cell under a given order. A whole column goes through `readDateColumn`. */
export function parseDateValue(raw: string, order: DayMonthOrder = 'dmy'): DateValue | null {
  const shape = shapeOf(raw.trim());
  return shape === null ? null : valueOf(shape, order);
}

/** The instant of one cell under a given order, or `null`. */
export function parseDate(raw: string, order: DayMonthOrder = 'dmy'): number | null {
  return parseDateValue(raw, order)?.at ?? null;
}

export interface DateColumn {
  /** One entry per cell: `null` where nothing was read. */
  values: (DateValue | null)[];
  reading: DateReading;
}

/**
 * Reads a column in two passes: what the cells prove, then every cell under
 * the order they proved. `missing` says which cells hold no value at all;
 * those are neither read nor counted as unreadable.
 */
export function readDateColumn(
  cells: readonly (string | null | undefined)[],
  missing: (cell: string | null | undefined) => boolean = (cell) => cell == null,
): DateColumn {
  const shapes: (Shape | null)[] = cells.map((cell) =>
    missing(cell) ? null : shapeOf((cell as string).trim()),
  );
  let dmy = 0;
  let mdy = 0;
  let yearLast = 0;
  for (const shape of shapes) {
    if (shape === null || !shape.yearLast) continue;
    yearLast += 1;
    const proof = proofOf(shape);
    if (proof === 'dmy') dmy += 1;
    else if (proof === 'mdy') mdy += 1;
  }
  // A tie, like no proof at all, stays day first: the reading this lab always had.
  const order: DayMonthOrder = mdy > dmy ? 'mdy' : 'dmy';

  let impossible = 0;
  let twoDigitYears = 0;
  const values = shapes.map((shape) => {
    if (shape === null) return null;
    const value = valueOf(shape, order);
    if (value === null) {
      // Readable the other way round: counted as contrary, not as impossible.
      const other = proofOf(shape);
      if (other === null || other === order) impossible += 1;
      return null;
    }
    if (shape.twoDigitYear) twoDigitYears += 1;
    return value;
  });

  return {
    values,
    reading: {
      order: yearLast > 0 ? order : null,
      proving: order === 'mdy' ? mdy : dmy,
      contrary: order === 'mdy' ? dmy : mdy,
      impossible,
      twoDigitYears,
    },
  };
}

/** True when a reading has something a person should be told. */
export function isNoteworthy(reading: DateReading | undefined): reading is DateReading {
  return (
    reading !== undefined &&
    (reading.order !== null || reading.impossible > 0 || reading.twoDigitYears > 0)
  );
}

/**
 * A reading as sentences, for the leaderboard, the forecast, the recipe and
 * the report. A plain ISO column has nothing to say and gives no line.
 */
export function dateReadingLines(
  reading: DateReading | undefined,
  t: (key: string, options?: Record<string, unknown>) => string,
): string[] {
  if (!isNoteworthy(reading)) return [];
  const lines: string[] = [];
  if (reading.order !== null) {
    lines.push(
      reading.proving > 0
        ? t(`ml.lab.dates.proven.${reading.order}`, { count: reading.proving })
        : t('ml.lab.dates.unproven'),
    );
  }
  if (reading.contrary > 0) lines.push(t('ml.lab.dates.contrary', { count: reading.contrary }));
  if (reading.impossible > 0) {
    lines.push(t('ml.lab.dates.impossible', { count: reading.impossible }));
  }
  if (reading.twoDigitYears > 0) {
    lines.push(t('ml.lab.dates.twoDigitYears', { count: reading.twoDigitYears }));
  }
  return lines;
}
