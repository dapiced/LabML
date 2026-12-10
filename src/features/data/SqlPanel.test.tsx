import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SqlEngine } from '@/features/data/sql/engine';
import { useDataStore } from '@/features/data/data-store';
import i18n from '@/lib/i18n';

/**
 * V47 — DuckDB lives in its own worker with its own Wasm heap, so an engine
 * that is never closed is a worker that never ends. The real engine needs the
 * Wasm bundle; these tests swap it for one that records `close()`.
 */
const engines: Array<SqlEngine & { closed: boolean }> = [];
let release: (() => void) | null = null;
/** V69: what the fake engine answers, and what it was asked to export. */
const fake = {
  table: { columns: ['a', 'b'], rows: [['1', '2']], totalRows: 1, truncated: false },
  csv: 'a,b\n1,2\n',
  csvAsked: [] as string[],
  parquetAsked: [] as string[],
  failExport: false,
  /** V80: what the engine was asked to run and to hold, and a file it refuses. */
  ran: [] as string[],
  registered: [] as string[],
  dropped: [] as string[],
  unreadable: '',
};

vi.mock('@/features/data/sql/engine', () => ({
  BUNDLE_BYTES: { eh: 18_157_568, mvp: 22_167_552 },
  openEngine: () =>
    new Promise<SqlEngine>((resolve) => {
      const engine = {
        flavour: 'eh' as const,
        closed: false,
        register: async (name: string) => {
          if (name === fake.unreadable) throw new Error('Invalid Input Error: Invalid unicode');
          fake.registered.push(name);
        },
        drop: async (name: string) => void fake.dropped.push(name),
        run: async (sql: string) => {
          fake.ran.push(sql);
          return fake.table;
        },
        toParquet: async (sql: string) => {
          fake.parquetAsked.push(sql);
          return new Uint8Array([1, 2, 3]);
        },
        toCsv: async (sql: string) => {
          fake.csvAsked.push(sql);
          if (fake.failExport) throw new Error('Parser Error: syntax error');
          return fake.csv;
        },
        close: async () => {
          engine.closed = true;
        },
      };
      engines.push(engine as unknown as SqlEngine & { closed: boolean });
      release = () => resolve(engine as unknown as SqlEngine);
    }),
}));

const downloads: { name: string; content: unknown }[] = [];
vi.mock('@/lib/download', () => ({
  downloadFile: (name: string, content: unknown) => void downloads.push({ name, content }),
}));

const { SqlPanel } = await import('@/features/data/SqlPanel');

const realRequest = useDataStore.getState().requestSqlTable;

/** V80: a Studio with a table, whose worker answers a request with `content`. */
function studio(name: string, table: { rows: number; columns: number }) {
  const asked: number[] = [];
  useDataStore.setState({
    status: 'ready',
    applying: false,
    tableVersion: 1,
    sqlSource: { name, file: new File(['a,b\n1,2\n'], name), url: null },
    requestSqlTable: () => {
      const version = useDataStore.getState().tableVersion;
      asked.push(version);
      useDataStore.setState({ sqlTable: { version, content: 'a,b\n1,2\n', ...table } });
    },
  });
  return asked;
}

async function openConsole() {
  const user = userEvent.setup();
  renderPanel();
  await user.click(screen.getByTestId('sql-open'));
  await waitFor(() => expect(release).not.toBeNull());
  await act(async () => release?.());
  await screen.findByTestId('sql-input');
  return user;
}

function renderPanel() {
  return render(
    <MemoryRouter>
      <SqlPanel />
    </MemoryRouter>,
  );
}

beforeEach(async () => {
  engines.length = 0;
  release = null;
  downloads.length = 0;
  fake.csvAsked.length = 0;
  fake.parquetAsked.length = 0;
  fake.failExport = false;
  fake.table = { columns: ['a', 'b'], rows: [['1', '2']], totalRows: 1, truncated: false };
  fake.ran.length = 0;
  fake.registered.length = 0;
  fake.dropped.length = 0;
  fake.unreadable = '';
  useDataStore.setState({
    labHandoff: null,
    status: 'idle',
    applying: false,
    sqlSource: null,
    tableVersion: 0,
    sqlTable: null,
    joinStats: null,
    requestSqlTable: realRequest,
  });
  await i18n.changeLanguage('en');
});

describe('SqlPanel engine lifecycle', () => {
  it('closes the engine when the panel goes away', async () => {
    const user = userEvent.setup();
    const view = renderPanel();
    await user.click(screen.getByTestId('sql-open'));
    await waitFor(() => expect(release).not.toBeNull());
    await act(async () => release?.());
    await waitFor(() => expect(screen.queryByTestId('sql-input')).toBeInTheDocument());

    view.unmount();

    expect(engines).toHaveLength(1);
    expect(engines[0].closed).toBe(true);
  });

  it('closes an engine that finishes starting after the panel is gone', async () => {
    const user = userEvent.setup();
    const view = renderPanel();
    await user.click(screen.getByTestId('sql-open'));
    await waitFor(() => expect(release).not.toBeNull());

    view.unmount();
    await act(async () => release?.());

    await waitFor(() => expect(engines[0].closed).toBe(true));
  });
});

/** Opens the console and runs `sql`, leaving a result on screen. */
async function runQuery(sql: string) {
  const user = userEvent.setup();
  renderPanel();
  await user.click(screen.getByTestId('sql-open'));
  await waitFor(() => expect(release).not.toBeNull());
  await act(async () => release?.());
  const input = await screen.findByTestId('sql-input');
  await user.clear(input);
  await user.type(input, sql);
  await user.click(screen.getByTestId('sql-run'));
  await screen.findByTestId('sql-result');
  return user;
}

describe('SqlPanel exports (V69)', () => {
  it('hands the lab the whole result written by the engine, not the painted rows', async () => {
    // The console paints 200 rows of 590; the engine writes all of them.
    fake.table = {
      columns: ['a', 'b'],
      rows: Array.from({ length: 200 }, (_, i) => [String(i), 'x']),
      totalRows: 590,
      truncated: true,
    };
    fake.csv = ['a,b', ...Array.from({ length: 590 }, (_, i) => `${i},`)].join('\n') + '\n';
    const user = await runQuery('SELECT * FROM dataset;');
    expect(screen.getByTestId('sql-export-note')).toHaveTextContent(
      'they carry all 590 rows, written by the engine itself',
    );
    await user.click(screen.getByTestId('sql-to-lab'));
    await waitFor(() => expect(useDataStore.getState().labHandoff).not.toBeNull());
    const handoff = useDataStore.getState().labHandoff!;
    // The trailing semicolon is gone: COPY (…) would refuse it.
    expect(fake.csvAsked).toEqual(['SELECT * FROM dataset']);
    expect(handoff.content.trim().split('\n')).toHaveLength(591);
    expect(handoff.content).not.toContain('∅');
    expect(handoff.name).toMatch(/^query-[0-9a-f]{8}\.csv$/);
  });

  it('exports the query behind the result on screen, even after the box was edited', async () => {
    const user = await runQuery('SELECT 1');
    await user.type(screen.getByTestId('sql-input'), ' FROM nowhere');
    await user.click(screen.getByTestId('sql-export-csv'));
    await waitFor(() => expect(downloads).toHaveLength(1));
    expect(fake.csvAsked).toEqual(['SELECT 1']);
    expect(downloads[0].name).toMatch(/^query-[0-9a-f]{8}\.csv$/);
    expect(downloads[0].content).toBe(fake.csv);
  });

  it('offers the Parquet export the engine always had', async () => {
    const user = await runQuery('SELECT 1');
    await user.click(screen.getByTestId('sql-export-parquet'));
    await waitFor(() => expect(downloads).toHaveLength(1));
    expect(fake.parquetAsked).toEqual(['SELECT 1']);
    expect(downloads[0].name).toMatch(/^query-[0-9a-f]{8}\.parquet$/);
  });

  it('refuses a result past the lab cell budget before building it', async () => {
    fake.table = {
      columns: ['a', 'b', 'c'],
      rows: [['1', '2', '3']],
      totalRows: 7_000_000,
      truncated: true,
    };
    const user = await runQuery('SELECT 1');
    await user.click(screen.getByTestId('sql-to-lab'));
    expect(await screen.findByTestId('sql-export-error')).toHaveTextContent(
      'This result has 7,000,000 rows and 3 columns: more cells than the 20,000,000 the lab reads',
    );
    expect(fake.csvAsked).toEqual([]);
    expect(useDataStore.getState().labHandoff).toBeNull();
  });

  it('reports an export the engine refuses, in the engine own words', async () => {
    fake.failExport = true;
    const user = await runQuery('SELECT 1');
    await user.click(screen.getByTestId('sql-export-csv'));
    expect(await screen.findByTestId('sql-export-error')).toHaveTextContent(
      'The result could not be exported (Parser Error: syntax error).',
    );
    expect(downloads).toHaveLength(0);
  });
});

describe('SqlPanel reads the table the Studio holds (V80)', () => {
  it('loads `cleaned` as a table next to `dataset`, and frees the bytes it came from', async () => {
    const asked = studio('cafe-sales.csv', { rows: 112, columns: 6 });
    await openConsole();
    expect(await screen.findByTestId('sql-cleaned')).toHaveTextContent(
      'cleaned: 112 rows and 6 columns, the table the Data Studio holds now, as the app read it and after the recipe.',
    );
    expect(screen.getByTestId('sql-original')).toHaveTextContent(
      'dataset: cafe-sales.csv, the original file as DuckDB reads it, before the recipe.',
    );
    expect(asked).toEqual([1]);
    expect(fake.registered).toEqual(['cafe-sales.csv', 'labml-cleaned.csv']);
    expect(fake.dropped).toEqual(['labml-cleaned.csv']);
    expect(fake.ran.at(-1)).toBe(
      `CREATE OR REPLACE TABLE "cleaned" AS SELECT * FROM read_csv_auto('labml-cleaned.csv', header=true)`,
    );
    // The CSV was handed over once: the store does not keep a second copy of the table.
    expect(useDataStore.getState().sqlTable).toBeNull();
    // The default query still reads the original file.
    expect(screen.getByTestId('sql-input')).toHaveValue('SELECT * FROM dataset LIMIT 20');
  });

  it('opens on `cleaned` alone when DuckDB cannot read the original file', async () => {
    fake.unreadable = 'latin1.csv';
    studio('latin1.csv', { rows: 30, columns: 3 });
    await openConsole();
    expect(await screen.findByTestId('sql-original-unread')).toHaveTextContent(
      "DuckDB could not read latin1.csv as it was dropped, so there is no table dataset. The app did read it: query cleaned. In DuckDB's words: Invalid Input Error: Invalid unicode",
    );
    expect(screen.queryByTestId('sql-original')).not.toBeInTheDocument();
    expect(await screen.findByTestId('sql-cleaned')).toHaveTextContent('cleaned: 30 rows');
    expect(screen.getByTestId('sql-input')).toHaveValue('SELECT * FROM cleaned LIMIT 20');
  });

  it('opens on `cleaned` alone for a spreadsheet, which the console used to refuse', async () => {
    studio('pets.xlsx', { rows: 8, columns: 4 });
    await openConsole();
    expect(await screen.findByTestId('sql-original-unread')).toHaveTextContent(
      'sql-unsupported-file:pets.xlsx',
    );
    expect(await screen.findByTestId('sql-cleaned')).toHaveTextContent('cleaned: 8 rows');
  });

  it('reloads `cleaned` when the recipe moves, and marks the result that read the old one', async () => {
    const asked = studio('cafe-sales.csv', { rows: 112, columns: 6 });
    const user = await openConsole();
    await screen.findByTestId('sql-cleaned');
    const input = screen.getByTestId('sql-input');
    await user.clear(input);
    await user.type(input, 'SELECT COUNT(*) FROM cleaned');
    await user.click(screen.getByTestId('sql-run'));
    await screen.findByTestId('sql-result');
    expect(screen.queryByTestId('sql-stale')).not.toBeInTheDocument();

    // A recipe is running: the table on its way is not asked for yet.
    act(() => useDataStore.setState({ applying: true }));
    expect(asked).toEqual([1]);
    useDataStore.setState({
      requestSqlTable: () => {
        asked.push(2);
        useDataStore.setState({
          sqlTable: { version: 2, content: 'a,b\n1,2\n', rows: 118, columns: 6 },
        });
      },
    });
    act(() => useDataStore.setState({ applying: false, tableVersion: 2 }));

    await waitFor(() => expect(screen.getByTestId('sql-cleaned')).toHaveTextContent('118 rows'));
    expect(asked).toEqual([1, 2]);
    expect(await screen.findByTestId('sql-stale')).toHaveTextContent(
      'The table cleaned has changed since this result was computed. Run the query again to read the new one.',
    );
    // Running again reads the new table: the mark goes.
    await user.click(screen.getByTestId('sql-run'));
    await waitFor(() => expect(screen.queryByTestId('sql-stale')).not.toBeInTheDocument());
  });

  it('leaves a result on `dataset` unmarked, and says after a join that the join is in', async () => {
    studio('cafe-sales.csv', { rows: 112, columns: 6 });
    const user = await openConsole();
    await screen.findByTestId('sql-cleaned');
    await user.click(screen.getByTestId('sql-run'));
    await screen.findByTestId('sql-result');
    useDataStore.setState({
      requestSqlTable: () =>
        useDataStore.setState({
          sqlTable: { version: 2, content: 'a,b\n1,2\n', rows: 112, columns: 8 },
        }),
    });
    act(() =>
      useDataStore.setState({
        tableVersion: 2,
        joinStats: {} as NonNullable<ReturnType<typeof useDataStore.getState>['joinStats']>,
      }),
    );
    await waitFor(() =>
      expect(screen.getByTestId('sql-cleaned')).toHaveTextContent(
        'cleaned: 112 rows and 8 columns, the table the Data Studio holds now, as the app read it, after the join and the recipe.',
      ),
    );
    expect(screen.queryByTestId('sql-stale')).not.toBeInTheDocument();
  });

  it('drops a table that moved again while it travelled', async () => {
    studio('cafe-sales.csv', { rows: 112, columns: 6 });
    useDataStore.setState({
      requestSqlTable: () =>
        useDataStore.setState({
          sqlTable: { version: 0, content: 'a,b\n1,2\n', rows: 1, columns: 2 },
        }),
    });
    await openConsole();
    await waitFor(() => expect(useDataStore.getState().sqlTable).toBeNull());
    expect(fake.registered).toEqual(['cafe-sales.csv']);
    expect(screen.getByTestId('sql-cleaned-loading')).toBeInTheDocument();
  });

  it('says so in French', async () => {
    await i18n.changeLanguage('fr');
    studio('cafe-sales.csv', { rows: 112, columns: 6 });
    await openConsole();
    expect(await screen.findByTestId('sql-cleaned')).toHaveTextContent(
      "cleaned : 112 lignes et 6 colonnes, la table que le Data Studio tient en ce moment, telle que l'application l'a lue et après la recette.",
    );
  });
});
