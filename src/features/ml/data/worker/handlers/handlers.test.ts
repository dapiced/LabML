import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { dispatch, HANDLERS } from '@/features/ml/data/worker/handlers';
import { createState, type WorkerState } from '@/features/ml/data/worker/state';
import type { TrainConfig } from '@/features/ml/train/types';
import type { WorkerRequest, WorkerResponse } from '@/features/ml/worker-protocol';

/**
 * V81: the ML worker's requests, called as functions. Until this wave they
 * lived in a `self.onmessage` that only a running worker could reach, and no
 * test executed any of them. One small file, one run, and every request asked
 * the way the store asks it.
 */

/** 480 people: the label follows age and income, with a little noise; a city for the groups. */
function people(rows = 480): string {
  const lines = ['id,age,income,city,label'];
  for (let i = 0; i < rows; i++) {
    const age = 20 + ((i * 7) % 45);
    const income = 20 + ((i * 13) % 80);
    const noisy = i % 11 === 0;
    const yes = age + income > 95 !== noisy;
    lines.push(
      `${i + 1},${age},${income},${['Paris', 'Lyon', 'Nice'][i % 3]},${yes ? 'yes' : 'no'}`,
    );
  }
  return lines.join('\n') + '\n';
}

const CONFIG: TrainConfig = {
  target: 'label',
  features: ['age', 'income', 'city'],
  seed: 7,
  testRatio: 0.25,
};
const ROW = { age: '41', income: '70', city: 'Lyon' };

/** Sends one request and returns what the worker would have posted for it. */
async function ask(state: WorkerState, request: WorkerRequest): Promise<WorkerResponse[]> {
  const posted: WorkerResponse[] = [];
  await dispatch(request, state, (message) => posted.push(message));
  return posted;
}

function kinds(messages: WorkerResponse[]): string[] {
  return messages.map((message) => message.kind);
}

function serve(text: string, status = 200) {
  vi.stubGlobal('fetch', () =>
    Promise.resolve({ ok: status === 200, status, text: () => Promise.resolve(text) }),
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('the worker before any file', () => {
  it('has one handler for each request of the protocol', () => {
    expect(Object.keys(HANDLERS)).toHaveLength(36);
  });

  it('refuses by name what needs a file', async () => {
    const state = createState();
    for (const request of [
      { kind: 'export-dataset' },
      { kind: 'explore', features: ['age'], seed: 1 },
      { kind: 'forecast', dateColumn: 'd', valueColumn: 'v' },
    ] satisfies WorkerRequest[]) {
      expect(await ask(state, request)).toEqual([{ kind: 'error', message: 'no-data' }]);
    }
  });

  it.each([
    { kind: 'model-insights', model: 'tree' },
    { kind: 'what-if', model: 'tree', values: ROW },
    { kind: 'explain', model: 'tree', values: ROW },
    { kind: 'replay', model: 'tree', values: ROW },
    { kind: 'counterfactual', model: 'tree', values: ROW, locked: [], target: null },
    { kind: 'threshold-analysis', model: 'tree' },
    { kind: 'multiclass-decision-analysis', model: 'tree' },
    { kind: 'conformal-analysis', model: 'tree', alpha: 0.1 },
    { kind: 'uncertainty-analysis' },
    { kind: 'segment-analysis', model: 'tree' },
    { kind: 'group-audit', model: 'tree', column: 'city' },
    { kind: 'export-model', model: 'tree' },
    { kind: 'export-predictions', model: 'tree' },
    { kind: 'export-python', appVersion: '1.81.0', classWeighting: false, models: [] },
    { kind: 'learning-curve', model: 'tree', config: CONFIG },
    { kind: 'robust-rank', config: CONFIG },
    { kind: 'tune', model: 'knn', config: CONFIG },
  ] satisfies WorkerRequest[])('refuses $kind with no run', async (request) => {
    expect(await ask(createState(), request)).toEqual([{ kind: 'error', message: 'no-run' }]);
  });

  it('answers a scoring, a submission and an import in their own words', async () => {
    const state = createState();
    serve(people(5));
    expect(
      await ask(state, { kind: 'score-batch-url', url: '/b.csv', name: 'b.csv', model: 'tree' }),
    ).toEqual([{ kind: 'batch-error', message: 'no-run' }]);
    expect(
      await ask(state, {
        kind: 'build-submission',
        idColumn: null,
        idName: 'id',
        predictionName: 'label',
        form: 'label',
        refit: false,
      }),
    ).toEqual([{ kind: 'submission-error', message: 'no-batch' }]);
    expect(await ask(state, { kind: 'score-imported-url', url: '/b.csv', name: 'b.csv' })).toEqual([
      { kind: 'import-error', message: 'no-model' },
    ]);
    const refused = await ask(state, { kind: 'load-model', text: 'not a model' });
    expect(kinds(refused)).toEqual(['import-error']);
    expect(state.imported).toBeNull();
  });

  it('reports the status of a file it could not fetch, and a request it does not know', async () => {
    const state = createState();
    serve('', 404);
    expect(await ask(state, { kind: 'parse-url', url: '/x.csv', name: 'x.csv' })).toEqual([
      { kind: 'error', message: 'HTTP 404' },
    ]);
    // A batch that cannot be fetched fails like a file would: in the panel
    // that asked, with the run on screen left alone.
    expect(
      await ask(state, { kind: 'score-batch-url', url: '/b.csv', name: 'b.csv', model: 'tree' }),
    ).toEqual([{ kind: 'batch-error', message: 'HTTP 404' }]);
    expect(await ask(state, { kind: 'score-imported-url', url: '/b.csv', name: 'b.csv' })).toEqual([
      { kind: 'import-error', message: 'HTTP 404' },
    ]);
    expect(await ask(state, { kind: 'nope' } as unknown as WorkerRequest)).toEqual([
      { kind: 'error', message: 'unhandled-request:nope' },
    ]);
  });
});

describe('the worker through one run', () => {
  const state = createState();
  let trained: WorkerResponse[] = [];
  let exported = '';

  beforeAll(async () => {
    serve(people());
    const parsed = await ask(state, { kind: 'parse-url', url: '/people.csv', name: 'people.csv' });
    expect(kinds(parsed).at(-1)).toBe('parsed');
    trained = await ask(state, { kind: 'train', config: CONFIG });
    vi.unstubAllGlobals();
  }, 60_000);

  it('reads the file into the state and posts what the page shows', async () => {
    expect(state.header).toEqual(['id', 'age', 'income', 'city', 'label']);
    expect(state.rowCount).toBe(480);
    expect(state.datasetName).toBe('people.csv');
    const again = await ask(state, { kind: 'analyze-target', target: 'label' });
    expect(kinds(again)).toEqual(['target-analyzed']);
    const csv = await ask(state, { kind: 'export-dataset' });
    expect(csv[0]).toMatchObject({ kind: 'dataset-csv' });
    expect((csv[0] as { csv: string }).csv.split('\n')).toHaveLength(481);
    expect(await ask(state, { kind: 'forecast', dateColumn: 'nope', valueColumn: 'age' })).toEqual([
      { kind: 'error', message: 'unknown-column' },
    ]);
    expect(
      kinds(await ask(state, { kind: 'explore', features: ['age', 'income'], seed: 3 })),
    ).toEqual(['explore-result']);
  });

  it('trains every family, one start and one result each, and keeps the run', () => {
    const starts = trained.filter((message) => message.kind === 'model-start');
    const results = trained.filter((message) => message.kind === 'model-result');
    expect(starts.length).toBeGreaterThan(0);
    // The ensemble is built from the others: it has a result and no start of its own.
    expect(results).toHaveLength(starts.length + 1);
    expect(results.at(-1)).toMatchObject({ result: { key: 'ensemble' } });
    expect(trained.at(-1)?.kind).toBe('train-complete');
    expect(state.artifacts).not.toBeNull();
    expect(state.lastTarget).toBe('label');
    expect(state.lastConfig).toEqual(CONFIG);
    expect(state.lastFeatureColumns).toEqual(['age', 'income', 'city']);
  });

  it.each([
    [{ kind: 'model-insights', model: 'tree' }, 'insights'],
    [{ kind: 'what-if', model: 'tree', values: ROW }, 'what-if-result'],
    [{ kind: 'explain', model: 'tree', values: ROW }, 'explanation'],
    [{ kind: 'replay', model: 'tree', values: ROW }, 'replay-result'],
    [
      { kind: 'counterfactual', model: 'tree', values: ROW, locked: [], target: null },
      'counterfactual-result',
    ],
    [{ kind: 'threshold-analysis', model: 'logistic' }, 'threshold-result'],
    [{ kind: 'conformal-analysis', model: 'logistic', alpha: 0.1 }, 'conformal-result'],
    [{ kind: 'uncertainty-analysis' }, 'uncertainty-result'],
    [{ kind: 'segment-analysis', model: 'tree' }, 'segments-result'],
    [{ kind: 'group-audit', model: 'logistic', column: 'city' }, 'group-audit-result'],
    [
      { kind: 'group-audit', model: 'logistic', column: 'city', threshold: 0.3 },
      'group-audit-result',
    ],
    [{ kind: 'export-predictions', model: 'tree' }, 'predictions-csv'],
    [
      { kind: 'export-python', appVersion: '1.81.0', classWeighting: false, models: [] },
      'python-script',
    ],
  ] satisfies [WorkerRequest, string][])('answers %o', async (request, answer) => {
    expect(kinds(await ask(state, request))).toEqual([answer]);
  });

  it('names a model the run does not hold', async () => {
    const request = { kind: 'segment-analysis', model: 'nope' } as unknown as WorkerRequest;
    expect(await ask(state, request)).toEqual([{ kind: 'error', message: 'model-not-found' }]);
  });

  it('audits the decision at the threshold, not the default one', async () => {
    const at = async (threshold?: number) => {
      const [message] = await ask(state, {
        kind: 'group-audit',
        model: 'logistic',
        column: 'city',
        ...(threshold !== undefined && { threshold }),
      });
      return (message as { payload: { threshold?: number } }).payload.threshold;
    };
    expect(await at()).toBeUndefined();
    expect(await at(0.3)).toBe(0.3);
  });

  it('scores a new file, keeps it for a submission, and builds that submission', async () => {
    serve(people(12));
    const scored = await ask(state, {
      kind: 'score-batch-url',
      url: '/batch.csv',
      name: 'batch.csv',
      model: 'tree',
    });
    expect(kinds(scored)).toEqual(['batch-scored']);
    expect(state.lastBatch).toMatchObject({ name: 'batch.csv', model: 'tree' });

    const built = await ask(state, {
      kind: 'build-submission',
      idColumn: 'id',
      idName: 'id',
      predictionName: 'label',
      form: 'label',
      refit: true,
    });
    expect(built[0]).toMatchObject({
      kind: 'submission-built',
      payload: { fileName: 'batch-submission.csv', model: 'tree', refit: { rows: 480 } },
    });
    expect(
      await ask(state, {
        kind: 'build-submission',
        idColumn: 'nope',
        idName: 'id',
        predictionName: 'label',
        form: 'label',
        refit: false,
      }),
    ).toEqual([{ kind: 'submission-error', message: 'id-not-found' }]);
  });

  it('a file that cannot be scored leaves no submission behind', async () => {
    serve('a,b\n1,2\n');
    const refused = await ask(state, {
      kind: 'score-batch-url',
      url: '/other.csv',
      name: 'other.csv',
      model: 'tree',
    });
    expect(kinds(refused)).toEqual(['batch-error']);
    expect(state.lastBatch).toBeNull();
  });

  it('exports a model that loads again and scores on its own', async () => {
    const [message] = await ask(state, { kind: 'export-model', model: 'tree' });
    expect(message.kind).toBe('model-json');
    exported = (message as { json: string }).json;

    const fresh = createState();
    expect(kinds(await ask(fresh, { kind: 'load-model', text: exported }))).toEqual([
      'model-loaded',
    ]);
    expect(fresh.imported?.manifest.target).toBe('label');
    serve(people(12));
    expect(
      kinds(await ask(fresh, { kind: 'score-imported-url', url: '/b.csv', name: 'b.csv' })),
    ).toEqual(['imported-scored']);
  });

  it('stops a tuning, a curve and a robust ranking that were cancelled', async () => {
    const stopped = async (request: WorkerRequest, cancel: WorkerRequest) => {
      const posted: WorkerResponse[] = [];
      const running = dispatch(request, state, (message) => posted.push(message));
      // The flag is raised while the computation waits between two steps.
      await ask(state, cancel);
      await running;
      return posted.at(-1)?.kind;
    };
    expect(
      await stopped({ kind: 'tune', model: 'knn', config: CONFIG }, { kind: 'cancel-tune' }),
    ).toBe('tune-cancelled');
    expect(
      await stopped(
        { kind: 'learning-curve', model: 'tree', config: CONFIG },
        { kind: 'cancel-curve' },
      ),
    ).toBe('curve-cancelled');
    expect(await stopped({ kind: 'robust-rank', config: CONFIG }, { kind: 'cancel-robust' })).toBe(
      'robust-cancelled',
    );
  });

  it('a training that is cancelled keeps no run, and a new file forgets the run but not the import', async () => {
    const other = createState();
    await ask(other, { kind: 'parse-text', text: people(), name: 'people.csv' });
    await ask(other, { kind: 'load-model', text: exported });
    const posted: WorkerResponse[] = [];
    const running = dispatch({ kind: 'train', config: CONFIG }, other, (m) => posted.push(m));
    await ask(other, { kind: 'cancel-train' });
    await running;
    expect(posted.at(-1)?.kind).toBe('train-cancelled');
    expect(other.artifacts).toBeNull();

    await ask(other, { kind: 'train', config: CONFIG });
    expect(other.artifacts).not.toBeNull();
    await ask(other, { kind: 'parse-text', text: people(40), name: 'small.csv' });
    expect(other.artifacts).toBeNull();
    expect(other.lastConfig).toBeNull();
    expect(other.rowCount).toBe(40);
    expect(other.imported).not.toBeNull();
  }, 60_000);
});
