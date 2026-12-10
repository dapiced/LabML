import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DataWorkerRequest, DataWorkerResponse } from '@/features/data/data-protocol';

/**
 * V80: the SQL console reads the table the Studio holds. The store counts the
 * versions of that table and stamps the copy it hands over; these tests hold
 * that count with a worker that only records what it is sent.
 */
class FakeWorker {
  static last: FakeWorker | null = null;
  sent: DataWorkerRequest[] = [];
  onmessage: ((event: MessageEvent<DataWorkerResponse>) => void) | null = null;
  onerror: (() => void) | null = null;
  constructor() {
    FakeWorker.last = this;
  }
  postMessage(request: DataWorkerRequest) {
    this.sent.push(request);
  }
  terminate() {}
  answer(message: DataWorkerResponse) {
    this.onmessage?.({ data: message } as MessageEvent<DataWorkerResponse>);
  }
}
vi.stubGlobal('Worker', FakeWorker);

const { useDataStore } = await import('@/features/data/data-store');

const parsed = {
  kind: 'parsed',
  payload: {
    meta: { name: 'cafe-sales.csv', rowCount: 118, columnCount: 6, bytes: 5098 },
    preview: [],
    report: {},
    columnTypes: {},
  },
} as unknown as DataWorkerResponse;
const applied = {
  kind: 'applied',
  payload: { report: {}, preview: [], stats: {}, fitted: {} },
} as unknown as DataWorkerResponse;

function worker(): FakeWorker {
  return FakeWorker.last!;
}

beforeEach(() => {
  useDataStore.getState().reset();
});

describe('the table handed to the SQL console (V80)', () => {
  it('asks for nothing before a file is read', () => {
    FakeWorker.last = null;
    useDataStore.getState().requestSqlTable();
    expect(FakeWorker.last).toBeNull();
  });

  it('counts a version each time the recipe has run, and stamps the copy with it', () => {
    useDataStore.getState().loadDemo('cafe-sales.csv');
    worker().answer(parsed);
    // The table is not the one on screen until the recipe has answered.
    expect(useDataStore.getState().applying).toBe(true);
    const before = useDataStore.getState().tableVersion;
    worker().answer(applied);
    const first = useDataStore.getState().tableVersion;
    expect(first).toBe(before + 1);

    useDataStore.getState().requestSqlTable();
    expect(worker().sent.at(-1)).toEqual({ kind: 'export-csv', purpose: 'sql' });
    worker().answer({
      kind: 'csv',
      purpose: 'sql',
      name: 'cafe-sales-clean.csv',
      content: 'a\n1\n',
      rows: 112,
      columns: 6,
    });
    expect(useDataStore.getState().sqlTable).toEqual({
      version: first,
      content: 'a\n1\n',
      rows: 112,
      columns: 6,
    });
    // Neither a download nor a handoff to the lab.
    expect(useDataStore.getState().exportedFile).toBeNull();
    expect(useDataStore.getState().labHandoff).toBeNull();

    useDataStore.getState().setOptions({ dropDuplicates: false });
    worker().answer(applied);
    expect(useDataStore.getState().tableVersion).toBe(first + 1);

    useDataStore.getState().clearSqlTable();
    expect(useDataStore.getState().sqlTable).toBeNull();
  });

  it('never gives the table of a new file the version of the previous one', () => {
    useDataStore.getState().loadDemo('cafe-sales.csv');
    worker().answer(parsed);
    worker().answer(applied);
    const first = useDataStore.getState().tableVersion;

    useDataStore.getState().loadDemo('titanic.csv');
    expect(useDataStore.getState().sqlTable).toBeNull();
    worker().answer(parsed);
    worker().answer(applied);
    expect(useDataStore.getState().tableVersion).toBeGreaterThan(first);
  });
});

/**
 * A second file that fails is refused in its own panel. The generic `error`
 * replaces the whole page: a bad drift batch used to cost the dataset that was
 * loaded, and « restart » the recipe set on it.
 */
describe('a second file that cannot be read', () => {
  function loaded() {
    useDataStore.getState().loadDemo('cafe-sales.csv');
    worker().answer(parsed);
    worker().answer(applied);
    useDataStore.getState().setOptions({ dropDuplicates: false });
    worker().answer(applied);
  }

  it('refuses a drift batch without touching the dataset or the recipe', () => {
    loaded();
    useDataStore.getState().loadCompareDemo('empty.csv');
    expect(useDataStore.getState().driftStatus).toBe('parsing');
    worker().answer({ kind: 'secondary-error', purpose: 'drift', message: 'empty' });

    const state = useDataStore.getState();
    expect(state.status).toBe('ready');
    expect(state.meta?.name).toBe('cafe-sales.csv');
    expect(state.options.dropDuplicates).toBe(false);
    expect(state.driftStatus).toBe('idle');
    expect(state.driftError).toBe('empty');
    expect(state.error).toBeNull();
  });

  it('refuses a file to join the same way, and offers no key', () => {
    loaded();
    useDataStore.getState().loadJoinDemo('empty.csv');
    worker().answer({ kind: 'secondary-error', purpose: 'join', message: 'too-large:9:9' });

    const state = useDataStore.getState();
    expect(state.status).toBe('ready');
    expect(state.joinStatus).toBe('idle');
    expect(state.joinCandidate).toBeNull();
    expect(state.joinError).toBe('too-large:9:9');
  });

  it('forgets the refusal as soon as another file is tried', () => {
    loaded();
    useDataStore.getState().loadCompareDemo('empty.csv');
    worker().answer({ kind: 'secondary-error', purpose: 'drift', message: 'empty' });
    useDataStore.getState().loadJoinDemo('empty.csv');
    worker().answer({ kind: 'secondary-error', purpose: 'join', message: 'empty' });

    useDataStore.getState().loadCompareDemo('cafe-sales-june.csv');
    expect(useDataStore.getState().driftError).toBeNull();
    expect(useDataStore.getState().joinError).toBeNull();
    useDataStore.getState().loadJoinDemo('cafe-products.csv');
    expect(useDataStore.getState().joinError).toBeNull();
  });

  it('still takes the page to its error for the main file', () => {
    useDataStore.getState().loadDemo('cafe-sales.csv');
    worker().answer({ kind: 'error', message: 'empty' });
    expect(useDataStore.getState().status).toBe('error');
  });
});
