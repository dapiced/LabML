/**
 * V76: a backup of what the browser keeps.
 *
 * Runs, kept datasets and the test-set ledger live in IndexedDB, and nowhere
 * else. A browser may evict that storage under disk pressure, a profile can
 * be wiped, a laptop replaced. The ledger then starts again at « first
 * reading » on a test set that ten runs already chose with, and nothing says
 * so. This module builds one file the user holds, and merges such a file back.
 *
 * Measured before building, in the Chromium of the tests, on four demos:
 *
 *   one stored run            9 to 18 KB of JSON, its analyses included
 *   500 runs                  7.2 MB, written in 24 ms, read back in 26 ms
 *   2,000 runs                28.6 MB, 70 ms and 83 ms
 *   50 MB of kept datasets    a 76.7 MB file: 132 ms to write, 74 ms to read
 *
 * So the file is plain JSON, built on the page: no compression and no worker,
 * neither would be noticed. The one surprise is the datasets. Their text is
 * already compressed into UTF-16 code units (lz-string), and a code unit that
 * costs two bytes in IndexedDB costs about three in a UTF-8 file: 1.45 to
 * 1.47 times the stored size on the four demos. The panel announces that
 * size, not the stored one.
 *
 * Restoring merges and never deletes. What the file holds and the browser
 * lacks is added; what both hold is recognised, left as it is and counted.
 * The ledger can therefore only grow, and restoring the same file twice
 * changes nothing.
 *
 * Pure functions only. The tables are read and written in `backup-db.ts`.
 */
import { DATASET_QUOTA_BYTES, type StoredDataset } from '@/features/ml/projects/dataset-storage';
import { isLedger, isObject, isRenderable } from '@/features/ml/projects/share';
import type { RunRecord } from '@/features/ml/projects/types';
import { alreadyRead, type LedgerEntry } from '@/features/ml/train/ledger';
import { fingerprint } from '@/lib/fingerprint';

const FORMAT_PREFIX = 'labml-backup/';
export const BACKUP_VERSION = 1;
export const BACKUP_FORMAT = `${FORMAT_PREFIX}${BACKUP_VERSION}`;

/**
 * A file past this is not read at all. The largest honest backup is the
 * dataset quota at its measured 1.47 ratio (77 MB) plus the runs, and 2,000
 * runs weigh 29 MB: 256 MB leaves room and still stops a file that would
 * freeze the tab before it could be refused for what it is.
 */
export const BACKUP_FILE_LIMIT_BYTES = 256 * 1024 * 1024;

/** Refuses a file by its size alone, before it is read into memory. */
export function checkBackupSize(bytes: number): void {
  if (bytes > BACKUP_FILE_LIMIT_BYTES) throw new Error('backup-too-large');
}

/** Bytes of UTF-8 file per byte of dataset stored: measured 1.45 to 1.47. */
export const DATASET_FILE_RATIO = 1.47;

export interface Backup {
  format: string;
  /** Version of the app that wrote the file. */
  app: string;
  exportedAt: number;
  runs: RunRecord[];
  ledger: LedgerEntry[];
  /** `null`: the datasets were left out on purpose. An empty list: none was kept. */
  datasets: StoredDataset[] | null;
}

export function buildBackup(
  runs: readonly RunRecord[],
  ledger: readonly LedgerEntry[],
  datasets: readonly StoredDataset[] | null,
  app: string,
  now: number,
): Backup {
  return {
    format: BACKUP_FORMAT,
    app,
    exportedAt: now,
    runs: [...runs],
    ledger: [...ledger],
    datasets: datasets === null ? null : [...datasets],
  };
}

/** `labml-backup-2026-12-06.json`, dated in the user's own day. */
export function backupFileName(now: Date): string {
  const two = (value: number) => String(value).padStart(2, '0');
  const day = `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
  return `labml-backup-${day}.json`;
}

/** What the file will weigh, before it is built. */
export function estimateDatasetFileBytes(storedBytes: number): number {
  return Math.round(storedBytes * DATASET_FILE_RATIO);
}

const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);
const optionalId = (value: unknown): boolean =>
  value === undefined || (finite(value) && Number.isInteger(value));

function isRun(value: unknown): boolean {
  if (!isObject(value) || !isRenderable(value)) return false;
  if (!optionalId(value.id) || !optionalId(value.datasetId)) return false;
  return value.ledger === undefined || isLedger(value.ledger);
}

function isLedgerEntry(value: unknown): boolean {
  return (
    isObject(value) &&
    typeof value.file === 'string' &&
    typeof value.testSet === 'string' &&
    typeof value.config === 'string' &&
    finite(value.seed) &&
    finite(value.at)
  );
}

/**
 * The shape, and one cheap proof that the text was not cut: the stored size
 * is the length of the text, two bytes a code unit. The text is not
 * decompressed here (that would cost as much as reopening every dataset); a
 * copy that will not decompress is refused by name when it is reopened, as
 * for any kept dataset.
 */
function isDataset(value: unknown): boolean {
  return (
    isObject(value) &&
    finite(value.id) &&
    Number.isInteger(value.id) &&
    typeof value.name === 'string' &&
    finite(value.rowCount) &&
    finite(value.columnCount) &&
    finite(value.originalBytes) &&
    finite(value.savedAt) &&
    typeof value.csv === 'string' &&
    value.csv.length > 0 &&
    value.storedBytes === value.csv.length * 2
  );
}

function checkEntries(list: unknown, table: string, valid: (value: unknown) => boolean): void {
  if (!Array.isArray(list)) throw new Error(`backup-bad-entry:${table}`);
  list.forEach((entry, index) => {
    // The position is one-based: it is read by a person.
    if (!valid(entry)) throw new Error(`backup-bad-entry:${table}:${index + 1}`);
  });
}

/**
 * Reads a backup file. Anything short of a whole backup is refused by name
 * before a single row is written: half a history restored in silence would
 * be worse than none.
 */
export function parseBackup(text: string): Backup {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('backup-not-json');
  }
  if (!isObject(raw) || typeof raw.format !== 'string' || !raw.format.startsWith(FORMAT_PREFIX)) {
    throw new Error('backup-not-a-backup');
  }
  const version = Number(raw.format.slice(FORMAT_PREFIX.length));
  if (!Number.isInteger(version) || version < 1) throw new Error('backup-not-a-backup');
  // A later format may hold tables this version does not know: reading the
  // three it knows would restore part of a history and call it the whole.
  if (version > BACKUP_VERSION) throw new Error(`backup-newer-version:${version}`);

  checkEntries(raw.runs, 'runs', isRun);
  checkEntries(raw.ledger, 'ledger', isLedgerEntry);
  if (raw.datasets !== null) checkEntries(raw.datasets, 'datasets', isDataset);

  return {
    format: raw.format,
    app: typeof raw.app === 'string' ? raw.app : '',
    exportedAt: finite(raw.exportedAt) ? raw.exportedAt : 0,
    runs: raw.runs as RunRecord[],
    ledger: raw.ledger as LedgerEntry[],
    datasets: raw.datasets as StoredDataset[] | null,
  };
}

/**
 * The same run, in two browsers or twice in one. Not its name, which the
 * user can change; the instant it was saved, to the millisecond, with the
 * file, the target and the seed it was trained on.
 */
export function runKey(run: Pick<RunRecord, 'createdAt' | 'dataset' | 'target' | 'seed'>): string {
  return [
    run.createdAt,
    run.dataset.name,
    run.dataset.rowCount,
    run.dataset.columnCount,
    run.target,
    run.seed,
  ].join('\u001f');
}

/** A first sieve for « the same dataset »; the texts are then compared in full. */
function datasetKey(dataset: Pick<StoredDataset, 'name' | 'csv'>): string {
  return [dataset.name, dataset.csv.length, fingerprint(dataset.csv)].join('\u001f');
}

export interface MergeReport {
  /** False when the file was written without the datasets. */
  datasetsInFile: boolean;
  runsAdded: number;
  runsPresent: number;
  /** Runs added without the link to their data: the dataset is not restored here. */
  runsUnlinked: number;
  datasetsAdded: number;
  datasetsPresent: number;
  /** Datasets left out because the browser budget is full. */
  datasetsRefused: number;
  ledgerAdded: number;
  ledgerPresent: number;
}

export interface MergePlan {
  /** Still carrying the id they had in the file, to resolve the links. */
  datasetsToAdd: StoredDataset[];
  /** File id → local id, for the datasets this browser already holds. */
  datasetLinks: Map<number, number>;
  /** Without an id; `datasetId` is still the one of the file. */
  runsToAdd: RunRecord[];
  ledgerToAdd: Omit<LedgerEntry, 'id'>[];
  report: MergeReport;
}

export interface ExistingState {
  runs: readonly Pick<RunRecord, 'createdAt' | 'dataset' | 'target' | 'seed'>[];
  datasets: readonly Pick<StoredDataset, 'id' | 'name' | 'csv' | 'storedBytes'>[];
  ledger: readonly LedgerEntry[];
}

/**
 * Decides what a restore adds, and nothing else. No existing row is touched:
 * a run already here keeps its name, its notes and its link as they are.
 */
export function planMerge(
  existing: ExistingState,
  backup: Backup,
  quota = DATASET_QUOTA_BYTES,
): MergePlan {
  // --- Datasets first: the runs need to know which of them will be here. ---
  const known = new Map<string, { id: number | undefined; csv: string }[]>();
  let usedBytes = 0;
  for (const dataset of existing.datasets) {
    usedBytes += dataset.storedBytes;
    const key = datasetKey(dataset);
    known.set(key, [...(known.get(key) ?? []), { id: dataset.id, csv: dataset.csv }]);
  }
  const datasetsToAdd: StoredDataset[] = [];
  const datasetLinks = new Map<number, number>();
  /** File ids that resolve to a dataset about to be added (twins in the file included). */
  const arriving = new Map<number, number>();
  let datasetsPresent = 0;
  let datasetsRefused = 0;
  for (const dataset of backup.datasets ?? []) {
    const fileId = dataset.id!;
    const key = datasetKey(dataset);
    const twin = known.get(key)?.find((candidate) => candidate.csv === dataset.csv);
    if (twin) {
      datasetsPresent += 1;
      if (twin.id !== undefined) datasetLinks.set(fileId, twin.id);
      continue;
    }
    const twinInFile = datasetsToAdd.find(
      (candidate) => candidate.name === dataset.name && candidate.csv === dataset.csv,
    );
    if (twinInFile) {
      datasetsPresent += 1;
      arriving.set(fileId, twinInFile.id!);
      continue;
    }
    // Same rule as keeping a dataset by hand: what does not fit is refused, never trimmed.
    if (usedBytes + dataset.storedBytes > quota) {
      datasetsRefused += 1;
      continue;
    }
    usedBytes += dataset.storedBytes;
    datasetsToAdd.push(dataset);
    arriving.set(fileId, fileId);
  }

  // --- Runs. ---
  const seen = new Set(existing.runs.map(runKey));
  const runsToAdd: RunRecord[] = [];
  let runsPresent = 0;
  let runsUnlinked = 0;
  for (const run of backup.runs) {
    const key = runKey(run);
    if (seen.has(key)) {
      runsPresent += 1;
      continue;
    }
    seen.add(key);
    const rest: RunRecord = { ...run };
    delete rest.id;
    if (rest.datasetId !== undefined) {
      const viaTwin = arriving.get(rest.datasetId);
      if (viaTwin !== undefined) rest.datasetId = viaTwin;
      else if (!datasetLinks.has(rest.datasetId)) {
        // An id of another browser means nothing here: better no link than a wrong one.
        delete rest.datasetId;
        runsUnlinked += 1;
      }
    }
    runsToAdd.push(rest);
  }

  // --- The ledger: a reading is never removed and never counted twice. ---
  const readings: LedgerEntry[] = [...existing.ledger];
  const ledgerToAdd: Omit<LedgerEntry, 'id'>[] = [];
  let ledgerPresent = 0;
  for (const entry of backup.ledger) {
    if (alreadyRead(readings, entry.testSet, entry.config)) {
      ledgerPresent += 1;
      continue;
    }
    const fresh = {
      file: entry.file,
      testSet: entry.testSet,
      seed: entry.seed,
      config: entry.config,
      at: entry.at,
    };
    readings.push(fresh);
    ledgerToAdd.push(fresh);
  }

  return {
    datasetsToAdd,
    datasetLinks,
    runsToAdd,
    ledgerToAdd,
    report: {
      datasetsInFile: backup.datasets !== null,
      runsAdded: runsToAdd.length,
      runsPresent,
      runsUnlinked,
      datasetsAdded: datasetsToAdd.length,
      datasetsPresent,
      datasetsRefused,
      ledgerAdded: ledgerToAdd.length,
      ledgerPresent,
    },
  };
}

/**
 * Once the datasets are written and have their local ids: points each run at
 * the copy it was trained on. `added` maps the id a dataset had in the file
 * to the id it has just been given.
 */
export function linkRuns(plan: MergePlan, added: ReadonlyMap<number, number>): RunRecord[] {
  return plan.runsToAdd.map((run) => {
    if (run.datasetId === undefined) return run;
    const local = added.get(run.datasetId) ?? plan.datasetLinks.get(run.datasetId);
    // Every id left on a planned run resolves to one of the two maps.
    return { ...run, datasetId: local };
  });
}
