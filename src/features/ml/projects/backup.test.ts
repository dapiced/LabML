import { describe, expect, it } from 'vitest';
import {
  BACKUP_FILE_LIMIT_BYTES,
  BACKUP_FORMAT,
  backupFileName,
  buildBackup,
  checkBackupSize,
  estimateDatasetFileBytes,
  linkRuns,
  parseBackup,
  planMerge,
  runKey,
  type Backup,
  type ExistingState,
} from '@/features/ml/projects/backup';
import { packDataset, type StoredDataset } from '@/features/ml/projects/dataset-storage';
import type { RunRecord } from '@/features/ml/projects/types';
import { readLedger, type LedgerEntry } from '@/features/ml/train/ledger';

const run = (over: Partial<RunRecord> = {}): RunRecord =>
  ({
    id: 1,
    name: 'titanic · survived',
    createdAt: 1_000,
    dataset: { name: 'titanic.csv', rowCount: 891, columnCount: 12 },
    target: 'survived',
    taskType: 'classification',
    seed: 42,
    results: [{ key: 'gbdt', metrics: { accuracy: 0.8 } }],
    summary: {},
    insights: {},
    ...over,
  }) as unknown as RunRecord;

const dataset = (id: number, name: string, text: string, savedAt = 5): StoredDataset => {
  const packed = packDataset(text);
  return { id, name, rowCount: 2, columnCount: 2, savedAt, ...packed };
};

const reading = (config: string, testSet = 'titanic\u001f42', at = 1): LedgerEntry => ({
  file: 'titanic',
  testSet,
  seed: 42,
  config,
  at,
});

const EMPTY: ExistingState = { runs: [], datasets: [], ledger: [] };
const TITANIC = dataset(7, 'titanic.csv', 'a,b\n1,2\n3,4');
const IRIS = dataset(9, 'iris.csv', 'x,y\n5,6\n7,8');

/** What a browser holds after a plan is applied, with ids dealt from `nextId`. */
function apply(existing: ExistingState, backup: Backup, nextId = 100, quota?: number) {
  const plan = planMerge(existing, backup, quota);
  const added = new Map<number, number>();
  const datasets = [...existing.datasets] as StoredDataset[];
  for (const entry of plan.datasetsToAdd) {
    const id = nextId++;
    added.set(entry.id!, id);
    datasets.push({ ...entry, id });
  }
  const runs = [...(existing.runs as RunRecord[]), ...linkRuns(plan, added)];
  const ledger = [...existing.ledger, ...plan.ledgerToAdd];
  return { state: { runs, datasets, ledger }, report: plan.report };
}

const roundTrip = (backup: Backup) => parseBackup(JSON.stringify(backup));

describe('the backup file (V76)', () => {
  it('is named, versioned and dated', () => {
    const backup = buildBackup([run()], [reading('c1')], [TITANIC], '1.76.0', 123);
    expect(backup.format).toBe('labml-backup/1');
    expect(backup.format).toBe(BACKUP_FORMAT);
    expect(backup.app).toBe('1.76.0');
    expect(backup.exportedAt).toBe(123);
    expect(backupFileName(new Date(2026, 11, 6))).toBe('labml-backup-2026-12-06.json');
  });

  it('comes back from its own text exactly as it left', () => {
    const backup = buildBackup(
      [run({ datasetId: 7, ledger: { reads: 2, splits: 1 } })],
      [reading('c1'), reading('c2')],
      [TITANIC],
      '1.76.0',
      123,
    );
    expect(roundTrip(backup)).toEqual(backup);
  });

  it('tells datasets left out from no dataset kept', () => {
    expect(roundTrip(buildBackup([], [], null, 'x', 1)).datasets).toBeNull();
    expect(roundTrip(buildBackup([], [], [], 'x', 1)).datasets).toEqual([]);
  });

  it('announces the file size of the datasets, not their stored size', () => {
    // Measured ratio on the demos: 1.45 to 1.47 bytes of file per stored byte.
    expect(estimateDatasetFileBytes(1_000)).toBe(1_470);
    const big = dataset(
      1,
      'big.csv',
      Array.from({ length: 4000 }, (_, i) => `${i},${i * 7}`).join('\n'),
    );
    const fileBytes = new TextEncoder().encode(JSON.stringify(big.csv)).length;
    const ratio = fileBytes / big.storedBytes;
    expect(ratio).toBeGreaterThan(1.3);
    expect(ratio).toBeLessThan(1.6);
  });
});

describe('restoring into an empty browser', () => {
  const backup = roundTrip(
    buildBackup(
      [run({ id: 3, datasetId: 7 }), run({ id: 4, createdAt: 2_000, datasetId: 9 })],
      [reading('c1'), reading('c2')],
      [TITANIC, IRIS],
      '1.76.0',
      1,
    ),
  );

  it('brings everything back and counts it', () => {
    const { state, report } = apply(EMPTY, backup);
    expect(report).toEqual({
      datasetsInFile: true,
      runsAdded: 2,
      runsPresent: 0,
      runsUnlinked: 0,
      datasetsAdded: 2,
      datasetsPresent: 0,
      datasetsRefused: 0,
      ledgerAdded: 2,
      ledgerPresent: 0,
    });
    expect(state.runs).toHaveLength(2);
    expect(state.ledger).toEqual(backup.ledger);
  });

  it('points each run at the new local id of its dataset, not at the id of the file', () => {
    const { state } = apply(EMPTY, backup, 100);
    const byName = new Map(state.datasets.map((d) => [d.name, d.id]));
    expect(byName.get('titanic.csv')).toBe(100);
    expect(byName.get('iris.csv')).toBe(101);
    expect(state.runs.map((r) => r.datasetId)).toEqual([100, 101]);
    // The ids the runs had in the other browser are gone with it.
    expect(state.runs.every((r) => r.id === undefined)).toBe(true);
  });

  it('restores the ledger level, not a first reading', () => {
    const worn = Array.from({ length: 5 }, (_, i) => reading(`c${i}`));
    const { state } = apply(EMPTY, roundTrip(buildBackup([], worn, null, 'x', 1)));
    expect(readLedger(state.ledger, 'titanic\u001f42').level).toBe('worn');
  });
});

describe('merging into a browser that already holds things', () => {
  const file = roundTrip(
    buildBackup(
      [run({ id: 3, datasetId: 7 }), run({ id: 4, createdAt: 2_000 })],
      [reading('c1'), reading('c2')],
      [TITANIC],
      '1.76.0',
      1,
    ),
  );

  it('changes nothing the second time the same file is restored', () => {
    const first = apply(EMPTY, file);
    const second = apply(first.state, file);
    expect(second.state).toEqual(first.state);
    expect(second.report).toMatchObject({
      runsAdded: 0,
      runsPresent: 2,
      datasetsAdded: 0,
      datasetsPresent: 1,
      ledgerAdded: 0,
      ledgerPresent: 2,
    });
  });

  it('adds what is missing and leaves what is here exactly as it is', () => {
    const mine = run({ id: 50, name: 'renamed by me', datasetId: 12 });
    const existing: ExistingState = {
      runs: [mine],
      datasets: [{ ...TITANIC, id: 12 }],
      ledger: [reading('c1'), reading('mine')],
    };
    const { state, report } = apply(existing, file);
    expect(report).toMatchObject({ runsAdded: 1, runsPresent: 1, datasetsPresent: 1 });
    // A run is recognised by when and on what it was trained, not by its name.
    expect(state.runs[0]).toBe(mine);
    expect(state.runs).toHaveLength(2);
    expect(state.datasets).toHaveLength(1);
  });

  it('never shrinks the ledger and never counts a reading twice', () => {
    const existing: ExistingState = { ...EMPTY, ledger: [reading('c1'), reading('mine')] };
    const { state, report } = apply(existing, file);
    expect(report).toMatchObject({ ledgerAdded: 1, ledgerPresent: 1 });
    expect(state.ledger).toHaveLength(3);
    expect(state.ledger.slice(0, 2)).toEqual(existing.ledger);
    expect(readLedger(state.ledger, 'titanic\u001f42').reads).toBe(3);
  });

  it('links a restored run to the copy of its dataset this browser already has', () => {
    // Kept here at another moment: the content is what makes it the same dataset.
    const mine: StoredDataset = { ...TITANIC, id: 12, savedAt: 999 };
    const existing: ExistingState = { ...EMPTY, datasets: [mine] };
    const { state, report } = apply(existing, file);
    expect(report).toMatchObject({ datasetsAdded: 0, datasetsPresent: 1, runsUnlinked: 0 });
    expect(state.runs[0].datasetId).toBe(12);
  });

  it('keeps two files of the same name apart when their content differs', () => {
    const existing: ExistingState = {
      ...EMPTY,
      datasets: [dataset(12, 'titanic.csv', 'a,b\n9,9\n9,9')],
    };
    const { state, report } = apply(existing, file);
    expect(report).toMatchObject({ datasetsAdded: 1, datasetsPresent: 0 });
    expect(state.datasets).toHaveLength(2);
    expect(state.runs[0].datasetId).toBe(100);
  });

  it('counts a run or a dataset repeated inside the file once', () => {
    const doubled = roundTrip(
      buildBackup(
        [run({ id: 1, datasetId: 7 }), run({ id: 2, datasetId: 8 })],
        [reading('c1'), reading('c1')],
        [TITANIC, { ...TITANIC, id: 8 }],
        'x',
        1,
      ),
    );
    const { state, report } = apply(EMPTY, doubled);
    expect(report).toMatchObject({
      runsAdded: 1,
      runsPresent: 1,
      datasetsAdded: 1,
      datasetsPresent: 1,
      ledgerAdded: 1,
      ledgerPresent: 1,
    });
    expect(state.runs[0].datasetId).toBe(100);
  });
});

describe('what a restore cannot bring back, and says so', () => {
  it('restores a run without its link when the file was written without datasets', () => {
    const file = roundTrip(buildBackup([run({ datasetId: 7 })], [], null, 'x', 1));
    const { state, report } = apply(EMPTY, file);
    expect(report).toMatchObject({ datasetsInFile: false, runsAdded: 1, runsUnlinked: 1 });
    expect(state.runs[0]).not.toHaveProperty('datasetId');
  });

  it('never trusts an id of another browser, even when one like it exists here', () => {
    const existing: ExistingState = { ...EMPTY, datasets: [{ ...IRIS, id: 7 }] };
    const file = roundTrip(buildBackup([run({ datasetId: 7 })], [], null, 'x', 1));
    const { state } = apply(existing, file);
    expect(state.runs[0]).not.toHaveProperty('datasetId');
  });

  it('refuses a dataset that does not fit the budget, and still restores its run', () => {
    const file = roundTrip(
      buildBackup(
        [run({ id: 1, datasetId: 7 }), run({ id: 2, createdAt: 2_000, datasetId: 9 })],
        [],
        [TITANIC, IRIS],
        'x',
        1,
      ),
    );
    // Room for the first only.
    const { state, report } = apply(EMPTY, file, 100, TITANIC.storedBytes);
    expect(report).toMatchObject({
      datasetsAdded: 1,
      datasetsRefused: 1,
      runsAdded: 2,
      runsUnlinked: 1,
    });
    expect(state.runs[0].datasetId).toBe(100);
    expect(state.runs[1]).not.toHaveProperty('datasetId');
  });

  it('counts what is already stored against the budget', () => {
    const existing: ExistingState = { ...EMPTY, datasets: [{ ...IRIS, id: 1 }] };
    const file = roundTrip(buildBackup([], [], [TITANIC], 'x', 1));
    const quota = IRIS.storedBytes + TITANIC.storedBytes - 1;
    expect(planMerge(existing, file, quota).report.datasetsRefused).toBe(1);
    expect(planMerge(existing, file, quota + 1).report.datasetsAdded).toBe(1);
  });
});

describe('a file that is not a whole backup is refused by name', () => {
  const good = () =>
    JSON.parse(
      JSON.stringify(buildBackup([run({ datasetId: 7 })], [reading('c1')], [TITANIC], 'x', 1)),
    ) as Record<string, unknown> & {
      runs: Record<string, unknown>[];
      ledger: Record<string, unknown>[];
      datasets: Record<string, unknown>[];
    };
  const refusal = (value: unknown) => {
    try {
      parseBackup(typeof value === 'string' ? value : JSON.stringify(value));
    } catch (error) {
      return (error as Error).message;
    }
    return 'accepted';
  };

  it('accepts the file it was built from', () => {
    expect(refusal(good())).toBe('accepted');
  });

  it.each([
    ['a CSV', 'a,b\n1,2', 'backup-not-json'],
    ['a truncated file', '{"format":"labml-backup/1","runs":[', 'backup-not-json'],
    ['a list', [], 'backup-not-a-backup'],
    ['a model export', { formatVersion: 6, kind: 'gbdt' }, 'backup-not-a-backup'],
    ['a share payload', { v: 2, name: 'x' }, 'backup-not-a-backup'],
    ['a format that is not ours', { format: 'other/1' }, 'backup-not-a-backup'],
    ['a version that is not a number', { format: 'labml-backup/x' }, 'backup-not-a-backup'],
    ['a version zero', { format: 'labml-backup/0' }, 'backup-not-a-backup'],
  ])('%s', (_, value, code) => {
    expect(refusal(value)).toBe(code);
  });

  it('refuses a later format instead of restoring the part it understands', () => {
    expect(refusal({ ...good(), format: 'labml-backup/2' })).toBe('backup-newer-version:2');
  });

  it('names the table and the position of a malformed entry', () => {
    const noRuns: Record<string, unknown> = good();
    delete noRuns.runs;
    expect(refusal(noRuns)).toBe('backup-bad-entry:runs');
    expect(refusal({ ...good(), ledger: 'none' })).toBe('backup-bad-entry:ledger');
    expect(refusal({ ...good(), datasets: undefined })).toBe('backup-bad-entry:datasets');

    const badRun = good();
    badRun.runs.push({ name: 'half a run' });
    expect(refusal(badRun)).toBe('backup-bad-entry:runs:2');

    const badLink = good();
    badLink.runs[0].datasetId = 'seven';
    expect(refusal(badLink)).toBe('backup-bad-entry:runs:1');

    const badCounts = good();
    badCounts.runs[0].ledger = { reads: 0, splits: 1 };
    expect(refusal(badCounts)).toBe('backup-bad-entry:runs:1');

    const badReading = good();
    badReading.ledger[0].seed = '42';
    expect(refusal(badReading)).toBe('backup-bad-entry:ledger:1');
  });

  it('refuses a dataset whose text was cut or swapped', () => {
    const cut = good();
    cut.datasets[0].csv = (cut.datasets[0].csv as string).slice(0, -1);
    expect(refusal(cut)).toBe('backup-bad-entry:datasets:1');

    const empty = good();
    empty.datasets[0].csv = '';
    empty.datasets[0].storedBytes = 0;
    expect(refusal(empty)).toBe('backup-bad-entry:datasets:1');

    const noId = good();
    noId.datasets[0].id = undefined;
    expect(refusal(noId)).toBe('backup-bad-entry:datasets:1');
  });

  it('does not let a crafted key reach a prototype', () => {
    const text = JSON.stringify(good()).replace('"format"', '"__proto__":{"pwned":true},"format"');
    parseBackup(text);
    expect(({} as { pwned?: boolean }).pwned).toBeUndefined();
  });

  it('refuses by its size alone a file larger than any backup', () => {
    expect(() => checkBackupSize(BACKUP_FILE_LIMIT_BYTES)).not.toThrow();
    expect(() => checkBackupSize(BACKUP_FILE_LIMIT_BYTES + 1)).toThrow('backup-too-large');
  });
});

describe('the identity of a run', () => {
  it('ignores the name and the local id, and tells two instants apart', () => {
    expect(runKey(run({ id: 1, name: 'a' }))).toBe(runKey(run({ id: 99, name: 'b' })));
    expect(runKey(run())).not.toBe(runKey(run({ createdAt: 1_001 })));
    expect(runKey(run())).not.toBe(runKey(run({ seed: 43 })));
    expect(runKey(run())).not.toBe(runKey(run({ target: 'age' })));
  });
});
