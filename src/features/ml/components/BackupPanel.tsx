import { useLiveQuery } from 'dexie-react-hooks';
import { Download, ShieldCheck, Upload } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Eyebrow } from '@/components/ui/eyebrow';
import {
  BACKUP_FILE_LIMIT_BYTES,
  backupFileName,
  checkBackupSize,
  estimateDatasetFileBytes,
  parseBackup,
  type Backup,
  type MergeReport,
} from '@/features/ml/projects/backup';
import type { WrittenBackup } from '@/features/ml/projects/backup-db';
import { formatSize } from '@/features/ml/projects/dataset-storage';
import { db } from '@/features/ml/projects/db';
import { downloadFile } from '@/lib/download';
import { readStorageState, requestPersistence, type StorageState } from '@/lib/storage-persistence';

/** What the browser holds, as the panel needs it: counts and one size. */
export interface BackupSummary {
  runs: number;
  datasets: number;
  datasetBytes: number;
  ledger: number;
}

/** Everything the panel does outside React, so a test can stand in for the browser. */
export interface BackupIo {
  exportBackup: (includeDatasets: boolean) => Promise<WrittenBackup>;
  restoreBackup: (backup: Backup) => Promise<MergeReport>;
  download: (name: string, text: string) => void;
  readStorage: () => Promise<StorageState>;
  askPersistence: () => Promise<boolean | null>;
}

const browserIo: BackupIo = {
  exportBackup: async (includeDatasets) => {
    const { exportBackup } = await import('@/features/ml/projects/backup-db');
    return exportBackup(includeDatasets, __APP_VERSION__);
  },
  restoreBackup: async (backup) => {
    const { restoreBackup } = await import('@/features/ml/projects/backup-db');
    return restoreBackup(backup);
  },
  download: (name, text) => downloadFile(name, text, 'application/json'),
  readStorage: readStorageState,
  askPersistence: requestPersistence,
};

type Outcome =
  | { kind: 'written'; file: WrittenBackup; bytes: number }
  | { kind: 'restored'; name: string; report: MergeReport }
  | { kind: 'refused'; code: string; detail: string };

const KNOWN_REFUSALS = [
  'backup-not-json',
  'backup-not-a-backup',
  'backup-newer-version',
  'backup-bad-entry',
  'backup-too-large',
];

/** `backup-bad-entry:runs:3` → the code, and what follows it. */
function refusalOf(error: unknown): { code: string; detail: string } {
  const message = error instanceof Error ? error.message : String(error);
  const [code, ...rest] = message.split(':');
  if (KNOWN_REFUSALS.includes(code)) return { code, detail: rest.join(':') };
  return { code: 'unexpected', detail: message };
}

/**
 * V76: one file out, one file in. The panel announces what the file will
 * hold before it is written, and what a restore added, left alone or refused
 * after it ran. The browser's own promise about this storage is shown next to
 * it, and asked for on a click only.
 */
export function BackupPanel({
  summary,
  io = browserIo,
}: {
  summary: BackupSummary;
  io?: BackupIo;
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.resolvedLanguage ?? 'en';
  const [includeDatasets, setIncludeDatasets] = useState(true);
  const [storage, setStorage] = useState<StorageState | null>(null);
  const [answer, setAnswer] = useState<'granted' | 'declined' | null>(null);
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const size = (bytes: number) =>
    formatSize(bytes, lang, t('ml.lab.datasets.unitKb'), t('ml.lab.datasets.unitMb'));

  useEffect(() => {
    let alive = true;
    void io.readStorage().then((state) => {
      if (alive) setStorage(state);
    });
    return () => {
      alive = false;
    };
  }, [io]);

  async function ask() {
    const granted = await io.askPersistence();
    if (granted === null) return;
    setAnswer(granted ? 'granted' : 'declined');
    setStorage(await io.readStorage());
  }

  async function write() {
    setBusy(true);
    try {
      const file = await io.exportBackup(includeDatasets && summary.datasets > 0);
      io.download(backupFileName(new Date()), file.text);
      setOutcome({ kind: 'written', file, bytes: new Blob([file.text]).size });
    } catch (error) {
      setOutcome({ kind: 'refused', ...refusalOf(error) });
    } finally {
      setBusy(false);
    }
  }

  async function restore(file: File) {
    setBusy(true);
    try {
      checkBackupSize(file.size);
      const report = await io.restoreBackup(parseBackup(await file.text()));
      setOutcome({ kind: 'restored', name: file.name, report });
    } catch (error) {
      setOutcome({ kind: 'refused', ...refusalOf(error) });
    } finally {
      setBusy(false);
      // The same file can be chosen again: a second restore must change nothing.
      if (input.current) input.current.value = '';
    }
  }

  const persisted = storage?.persisted ?? null;
  const state = persisted === null ? 'unknown' : persisted ? 'persistent' : 'best-effort';
  const nothingToSave = summary.runs + summary.datasets + summary.ledger === 0;

  return (
    <Card data-testid="backup-panel">
      <div className="flex flex-wrap items-baseline gap-3">
        <Eyebrow>{t('ml.lab.backup.title')}</Eyebrow>
        <span className="text-xs text-muted">{t('ml.lab.backup.note')}</span>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
        <p data-testid="storage-state" data-state={state}>
          {t(`ml.lab.backup.storage.${state}`)}
          {storage?.usage != null && (
            <span className="text-muted">
              {' '}
              {t('ml.lab.backup.storage.usage', { size: size(storage.usage) })}
            </span>
          )}
        </p>
        {state === 'best-effort' && answer === null && (
          <Button variant="outline" size="sm" onClick={() => void ask()} data-testid="storage-ask">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            {t('ml.lab.backup.storage.ask')}
          </Button>
        )}
      </div>
      {answer !== null && (
        <p
          className="mt-2 text-xs text-muted"
          role="status"
          data-testid="storage-answer"
          data-answer={answer}
        >
          {t(`ml.lab.backup.storage.${answer}`)}
        </p>
      )}

      <div className="mt-4 border-t border-line pt-4 text-sm">
        <p data-testid="backup-holds">
          {t('ml.lab.backup.holds', {
            runs: t('ml.lab.backup.count.runs', { count: summary.runs }),
            readings: t('ml.lab.backup.count.readings', { count: summary.ledger }),
          })}
        </p>
        {summary.datasets > 0 ? (
          <>
            <label className="mt-2 flex flex-wrap items-center gap-2">
              <input
                type="checkbox"
                checked={includeDatasets}
                onChange={(event) => setIncludeDatasets(event.target.checked)}
                className="accent-(--accent)"
                data-testid="backup-include-datasets"
              />
              <span>{t('ml.lab.backup.include')}</span>
              <span className="font-mono text-xs text-muted tabular-nums">
                {t('ml.lab.backup.includeDetail', {
                  count: summary.datasets,
                  size: size(estimateDatasetFileBytes(summary.datasetBytes)),
                })}
              </span>
            </label>
            <p className="mt-1 text-xs text-muted" data-testid="backup-datasets-note">
              {t(includeDatasets ? 'ml.lab.backup.includeWarning' : 'ml.lab.backup.excludedNote')}
            </p>
          </>
        ) : (
          <p className="mt-1 text-xs text-muted">{t('ml.lab.backup.noDatasets')}</p>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            onClick={() => void write()}
            disabled={busy || nothingToSave}
            data-testid="backup-download"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            {t('ml.lab.backup.download')}
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => input.current?.click()}
            disabled={busy}
            data-testid="backup-restore"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
            {t('ml.lab.backup.restore')}
          </Button>
          <input
            ref={input}
            type="file"
            accept=".json,application/json"
            className="sr-only"
            tabIndex={-1}
            aria-label={t('ml.lab.backup.restore')}
            data-testid="backup-file"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void restore(file);
            }}
          />
        </div>
        <p className="mt-2 text-xs text-muted">{t('ml.lab.backup.mergeRule')}</p>
      </div>

      {outcome?.kind === 'written' && (
        <p className="mt-4 text-sm" role="status" data-testid="backup-written">
          {t('ml.lab.backup.written', {
            runs: t('ml.lab.backup.count.runs', { count: outcome.file.runs }),
            datasets: t('ml.lab.backup.count.datasets', { count: outcome.file.datasets }),
            readings: t('ml.lab.backup.count.readings', { count: outcome.file.ledger }),
            size: size(outcome.bytes),
          })}
        </p>
      )}

      {outcome?.kind === 'restored' && (
        <div className="mt-4 text-sm" role="status" data-testid="backup-report">
          <p className="font-medium">{t('ml.lab.backup.report.title', { name: outcome.name })}</p>
          <ul className="mt-1 list-disc pl-5">
            <li data-testid="backup-report-runs">
              {t('ml.lab.backup.report.runs', {
                added: outcome.report.runsAdded,
                present: outcome.report.runsPresent,
              })}
            </li>
            <li data-testid="backup-report-datasets">
              {outcome.report.datasetsInFile
                ? t('ml.lab.backup.report.datasets', {
                    added: outcome.report.datasetsAdded,
                    present: outcome.report.datasetsPresent,
                    refused: outcome.report.datasetsRefused,
                  })
                : t('ml.lab.backup.report.datasetsAbsent')}
            </li>
            <li data-testid="backup-report-ledger">
              {t('ml.lab.backup.report.ledger', {
                added: outcome.report.ledgerAdded,
                present: outcome.report.ledgerPresent,
              })}
            </li>
          </ul>
          {outcome.report.runsUnlinked > 0 && (
            <p className="mt-1 text-xs text-copper" data-testid="backup-report-unlinked">
              {t('ml.lab.backup.report.unlinked', { count: outcome.report.runsUnlinked })}
            </p>
          )}
          {outcome.report.datasetsRefused > 0 && (
            <p className="mt-1 text-xs text-copper" data-testid="backup-report-refused">
              {t('ml.lab.backup.report.refusedNote', { count: outcome.report.datasetsRefused })}
            </p>
          )}
          {outcome.report.runsAdded + outcome.report.datasetsAdded + outcome.report.ledgerAdded ===
            0 && (
            <p className="mt-1 text-xs text-muted" data-testid="backup-report-nothing">
              {t('ml.lab.backup.report.nothingNew')}
            </p>
          )}
        </div>
      )}

      {outcome?.kind === 'refused' && (
        <p
          className="mt-4 text-sm text-copper"
          role="alert"
          data-testid="backup-refused"
          data-code={outcome.code}
        >
          {t(`ml.lab.backup.error.${outcome.code}`, {
            detail: outcome.detail,
            limit: size(BACKUP_FILE_LIMIT_BYTES),
          })}
        </p>
      )}
    </Card>
  );
}

/** The panel, fed by the tables as they change. */
export function LiveBackupPanel() {
  const summary = useLiveQuery(async (): Promise<BackupSummary> => {
    let datasets = 0;
    let datasetBytes = 0;
    // Counted row by row so the texts are never held together in memory.
    await db.datasets.each((dataset) => {
      datasets += 1;
      datasetBytes += dataset.storedBytes;
    });
    return { runs: await db.runs.count(), datasets, datasetBytes, ledger: await db.ledger.count() };
  }, []);
  if (!summary) return null;
  return <BackupPanel summary={summary} />;
}
