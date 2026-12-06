/**
 * V76: the backup's reads and writes. Everything that decides is in
 * `backup.ts`; this file only touches IndexedDB, loaded on demand like the
 * rest of Dexie so `/ml` renders without it.
 */
import {
  buildBackup,
  linkRuns,
  planMerge,
  type Backup,
  type MergeReport,
} from '@/features/ml/projects/backup';
import type { StoredDataset } from '@/features/ml/projects/dataset-storage';

export interface WrittenBackup {
  text: string;
  runs: number;
  datasets: number;
  ledger: number;
}

/** Reads the three tables at one instant and writes them as one text. */
export async function exportBackup(
  includeDatasets: boolean,
  app: string,
  now = Date.now(),
): Promise<WrittenBackup> {
  const { db } = await import('@/features/ml/projects/db');
  const backup = await db.transaction('r', db.runs, db.datasets, db.ledger, async () => {
    const [runs, ledger, datasets] = await Promise.all([
      db.runs.toArray(),
      db.ledger.toArray(),
      includeDatasets ? db.datasets.toArray() : Promise.resolve(null),
    ]);
    return buildBackup(runs, ledger, datasets, app, now);
  });
  return {
    text: JSON.stringify(backup),
    runs: backup.runs.length,
    datasets: backup.datasets?.length ?? 0,
    ledger: backup.ledger.length,
  };
}

/**
 * Merges a parsed backup in ONE transaction: the plan is made on the tables
 * as they stand inside it, and a failure half-way leaves them untouched.
 */
export async function restoreBackup(backup: Backup): Promise<MergeReport> {
  const { db } = await import('@/features/ml/projects/db');
  return db.transaction('rw', db.runs, db.datasets, db.ledger, async () => {
    const [runs, datasets, ledger] = await Promise.all([
      db.runs.toArray(),
      db.datasets.toArray(),
      db.ledger.toArray(),
    ]);
    const plan = planMerge({ runs, datasets, ledger }, backup);

    // The datasets go first: their new ids are what the runs point at.
    const added = new Map<number, number>();
    for (const dataset of plan.datasetsToAdd) {
      const fresh: StoredDataset = { ...dataset };
      delete fresh.id;
      added.set(dataset.id!, (await db.datasets.add(fresh)) as number);
    }
    await db.runs.bulkAdd(linkRuns(plan, added));
    await db.ledger.bulkAdd(plan.ledgerToAdd);
    return plan.report;
  });
}
