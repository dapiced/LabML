import { describe, expect, it } from 'vitest';
import {
  dateReadingLines,
  isDateLike,
  isNoteworthy,
  parseDate,
  parseDateValue,
  readDateColumn,
} from '@/features/ml/data/dates';
import { inferColumnType, isMissing } from '@/features/ml/data/infer';
import type { Cell } from '@/features/ml/data/types';

// V77: one grammar, one order per column, nothing invented.

const at = (cells: Cell[]) => readDateColumn(cells, isMissing).values.map((v) => v?.at ?? null);

describe('the grammar', () => {
  it('reads every year-first form, with or without a time', () => {
    expect(parseDate('2025-03-01')).toBe(Date.UTC(2025, 2, 1));
    expect(parseDate('2025/03/01')).toBe(Date.UTC(2025, 2, 1));
    expect(parseDate('2025-03')).toBe(Date.UTC(2025, 2, 1));
    expect(parseDate('2025-03-01 10:30')).toBe(Date.UTC(2025, 2, 1, 10, 30));
    expect(parseDate('2025-03-01T10:30:15')).toBe(Date.UTC(2025, 2, 1, 10, 30, 15));
    expect(parseDate('2025-03-01T10:30:15.5')).toBe(Date.UTC(2025, 2, 1, 10, 30, 15, 500));
    expect(parseDate('  2025-03-01  ')).toBe(Date.UTC(2025, 2, 1));
  });

  it('reads a zone as an instant: Z, +02:00, +0200, and a fraction before it', () => {
    expect(parseDate('2025-03-01T10:30:00Z')).toBe(Date.UTC(2025, 2, 1, 10, 30));
    expect(parseDate('2025-03-01T10:30:00.123Z')).toBe(Date.UTC(2025, 2, 1, 10, 30, 0, 123));
    expect(parseDate('2025-03-01T10:30:00+02:00')).toBe(Date.UTC(2025, 2, 1, 8, 30));
    expect(parseDate('2025-03-01T10:30:00+0200')).toBe(Date.UTC(2025, 2, 1, 8, 30));
    expect(parseDate('2025-03-01T10:30:00-05:00')).toBe(Date.UTC(2025, 2, 1, 15, 30));
  });

  it('reads year-last forms under the order it is given, day first by default', () => {
    expect(parseDate('03/05/2026')).toBe(Date.UTC(2026, 4, 3));
    expect(parseDate('03/05/2026', 'mdy')).toBe(Date.UTC(2026, 2, 5));
    expect(parseDate('3.5.2026')).toBe(Date.UTC(2026, 4, 3));
    expect(parseDate('31-12-2025')).toBe(Date.UTC(2025, 11, 31));
    expect(parseDate('01/03/2025 10:30')).toBe(Date.UTC(2025, 2, 1, 10, 30));
  });

  it('refuses what is not a date', () => {
    for (const text of ['', '12', '1.5', '2025', '3/4', '12/25', '01/02-2025', 'not a date']) {
      expect(parseDate(text), text).toBeNull();
      expect(isDateLike(text), text).toBe(false);
    }
  });

  it('invents no date: an impossible day is unreadable, not moved to the next month', () => {
    // Before this wave: the 2nd and 3rd of March, the 1st of May, the 31st of December.
    for (const text of ['2025-02-30', '31/02/2025', '31/04/2025', '00/01/2025', '2025-13-01']) {
      expect(parseDate(text), text).toBeNull();
      expect(parseDate(text, 'mdy'), text).toBeNull();
      expect(isDateLike(text), text).toBe(false);
    }
    expect(parseDate('29/02/2024')).toBe(Date.UTC(2024, 1, 29));
    expect(parseDate('29/02/2025')).toBeNull();
    expect(parseDate('2025-03-01T24:00')).toBeNull();
    expect(parseDate('2025-03-01T10:30:00+25:00')).toBeNull();
  });

  it('reads a two-digit year by the written pivot, not by today', () => {
    expect(parseDate('01/02/98')).toBe(Date.UTC(1998, 1, 1));
    expect(parseDate('01/02/69')).toBe(Date.UTC(1969, 1, 1));
    expect(parseDate('01/02/68')).toBe(Date.UTC(2068, 1, 1));
    expect(parseDate('01/02/05')).toBe(Date.UTC(2005, 1, 1));
  });

  it('keeps the instant and the written day apart around midnight', () => {
    const value = parseDateValue('2025-03-01T23:30:00-05:00');
    expect(value?.at).toBe(Date.UTC(2025, 2, 2, 4, 30));
    expect(value?.written).toBe(Date.UTC(2025, 2, 1, 23, 30));
    // Without a zone the two are the same moment.
    const plain = parseDateValue('2025-03-01T23:30:00');
    expect(plain?.at).toBe(plain?.written);
  });
});

describe('what types a column is what reads it', () => {
  const forms: Record<string, (day: Date) => string> = {
    iso: (d) => d.toISOString().slice(0, 10),
    isoZ: (d) => d.toISOString(),
    isoOffset: (d) => `${d.toISOString().slice(0, 19)}+02:00`,
    isoCompactOffset: (d) => `${d.toISOString().slice(0, 19)}-0500`,
    isoFraction: (d) => `${d.toISOString().slice(0, 19)}.25`,
    isoSpaceTime: (d) => `${d.toISOString().slice(0, 10)} 08:15`,
    yearSlash: (d) => d.toISOString().slice(0, 10).replaceAll('-', '/'),
    yearMonth: (d) => d.toISOString().slice(0, 7),
    dayFirst: (d) =>
      `${String(d.getUTCDate()).padStart(2, '0')}/${String(d.getUTCMonth() + 1).padStart(2, '0')}/${d.getUTCFullYear()}`,
    monthFirst: (d) => `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()}`,
    dotted: (d) => `${d.getUTCDate()}.${d.getUTCMonth() + 1}.${d.getUTCFullYear()}`,
    dayFirstTime: (d) => `${d.getUTCDate()}/${d.getUTCMonth() + 1}/${d.getUTCFullYear()} 10:30`,
  };
  const days = Array.from(
    { length: 60 },
    (_, i) => new Date(Date.UTC(2025, 0, 1) + i * 86_400_000),
  );

  for (const [name, write] of Object.entries(forms)) {
    it(`${name}: typed « date », and every cell read`, () => {
      const cells: Cell[] = days.map(write);
      expect(inferColumnType('when', cells)).toBe('date');
      const column = readDateColumn(cells, isMissing);
      expect(column.values.every((value) => value !== null)).toBe(true);
      expect(column.reading.impossible).toBe(0);
      expect(column.reading.contrary).toBe(0);
    });
  }
});

describe('one order per column, decided on proof', () => {
  it('day first when the cells prove it', () => {
    const column = readDateColumn(['02/01/2025', '13/01/2025', '03/02/2025']);
    expect(column.reading).toEqual({
      order: 'dmy',
      proving: 1,
      contrary: 0,
      impossible: 0,
      twoDigitYears: 0,
    });
    expect(column.values.map((v) => v?.at)).toEqual([
      Date.UTC(2025, 0, 2),
      Date.UTC(2025, 0, 13),
      Date.UTC(2025, 1, 3),
    ]);
  });

  it('month first when the cells prove it: the whole column follows one cell', () => {
    // Cell by cell this read the 1st of February, the 13th of January, the 2nd of March.
    const column = readDateColumn(['01/02/2025', '01/13/2025', '02/03/2025']);
    expect(column.reading.order).toBe('mdy');
    expect(column.reading.proving).toBe(1);
    expect(column.values.map((v) => v?.at)).toEqual([
      Date.UTC(2025, 0, 2),
      Date.UTC(2025, 0, 13),
      Date.UTC(2025, 1, 3),
    ]);
  });

  it('day first and said to be unproven when no cell decides', () => {
    // Twelve months dated on the 1st: no number above 12 anywhere.
    const cells = Array.from({ length: 12 }, (_, m) => `01/${String(m + 1).padStart(2, '0')}/2025`);
    const column = readDateColumn(cells);
    expect(column.reading.order).toBe('dmy');
    expect(column.reading.proving).toBe(0);
    expect(column.values[1]?.at).toBe(Date.UTC(2025, 1, 1));
  });

  it('the majority holds when both orders are proven, and the contrary cells are counted', () => {
    const cells = ['01/13/2025', '01/14/2025', '01/15/2025', '16/01/2025', '02/03/2025'];
    const column = readDateColumn(cells);
    expect(column.reading).toMatchObject({ order: 'mdy', proving: 3, contrary: 1, impossible: 0 });
    expect(column.values[3]).toBeNull();
    expect(column.values[4]?.at).toBe(Date.UTC(2025, 1, 3));
  });

  it('a tie stays day first', () => {
    const column = readDateColumn(['13/01/2025', '01/13/2025']);
    expect(column.reading).toMatchObject({ order: 'dmy', proving: 1, contrary: 1 });
    expect(column.values[1]).toBeNull();
  });

  it('a column with no year-last cell has no order, and nothing to say', () => {
    const column = readDateColumn(['2025-01-02', '2025-01-03T10:00:00Z']);
    expect(column.reading.order).toBeNull();
    expect(isNoteworthy(column.reading)).toBe(false);
  });

  it('counts impossible days and two-digit years, and skips missing cells', () => {
    const cells: Cell[] = ['2025-02-30', '31/02/25', '14/02/25', null, '', 'hello', '2025-02-01'];
    const column = readDateColumn(cells, isMissing);
    expect(column.reading).toEqual({
      order: 'dmy',
      proving: 1,
      contrary: 0,
      impossible: 2,
      twoDigitYears: 1,
    });
    expect(at(cells)).toEqual([
      null,
      null,
      Date.UTC(2025, 1, 14),
      null,
      null,
      null,
      Date.UTC(2025, 1, 1),
    ]);
  });
});

describe('the announcement', () => {
  const t = (key: string, options?: Record<string, unknown>) =>
    options?.count === undefined ? key : `${key}:${String(options.count)}`;

  it('says the order and its proof, then each count that is not zero', () => {
    expect(
      dateReadingLines(
        { order: 'mdy', proving: 116, contrary: 2, impossible: 1, twoDigitYears: 4 },
        t,
      ),
    ).toEqual([
      'ml.lab.dates.proven.mdy:116',
      'ml.lab.dates.contrary:2',
      'ml.lab.dates.impossible:1',
      'ml.lab.dates.twoDigitYears:4',
    ]);
  });

  it('says « unproven » when no cell decided, and nothing for a plain ISO column', () => {
    expect(
      dateReadingLines(
        { order: 'dmy', proving: 0, contrary: 0, impossible: 0, twoDigitYears: 0 },
        t,
      ),
    ).toEqual(['ml.lab.dates.unproven']);
    expect(
      dateReadingLines(
        { order: null, proving: 0, contrary: 0, impossible: 0, twoDigitYears: 0 },
        t,
      ),
    ).toEqual([]);
    expect(dateReadingLines(undefined, t)).toEqual([]);
  });
});
