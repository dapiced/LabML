import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BackupPanel,
  type BackupIo,
  type BackupSummary,
} from '@/features/ml/components/BackupPanel';
import { buildBackup, type MergeReport } from '@/features/ml/projects/backup';
import i18n from '@/lib/i18n';

const SUMMARY: BackupSummary = { runs: 12, datasets: 2, datasetBytes: 1_000_000, ledger: 31 };

const REPORT: MergeReport = {
  datasetsInFile: true,
  runsAdded: 12,
  runsPresent: 8,
  runsUnlinked: 0,
  datasetsAdded: 2,
  datasetsPresent: 0,
  datasetsRefused: 0,
  ledgerAdded: 31,
  ledgerPresent: 4,
};

function io(over: Partial<BackupIo> = {}): BackupIo {
  return {
    exportBackup: vi.fn().mockResolvedValue({ text: '{"a":1}', runs: 12, datasets: 2, ledger: 31 }),
    restoreBackup: vi.fn().mockResolvedValue(REPORT),
    download: vi.fn(),
    readStorage: vi.fn().mockResolvedValue({ persisted: false, usage: 9_184_792 }),
    askPersistence: vi.fn().mockResolvedValue(false),
    ...over,
  };
}

const backupFile = (text = JSON.stringify(buildBackup([], [], null, 'x', 1))) =>
  new File([text], 'labml-backup-2026-12-06.json', { type: 'application/json' });

describe('BackupPanel (V76)', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('says what the file will hold, datasets included by default with their file size', async () => {
    render(<BackupPanel summary={SUMMARY} io={io()} />);
    expect(screen.getByTestId('backup-holds')).toHaveTextContent(
      'The file will hold 12 runs and 31 ledger readings.',
    );
    expect(screen.getByTestId('backup-include-datasets')).toBeChecked();
    // 1,000,000 stored bytes at the measured 1.47 ratio.
    expect(screen.getByText('2 datasets, about 1.4 MB in the file')).toBeInTheDocument();
    expect(screen.getByTestId('backup-datasets-note')).toHaveTextContent('contain the data itself');
    await waitFor(() =>
      expect(screen.getByTestId('storage-state')).toHaveAttribute('data-state', 'best-effort'),
    );
  });

  it('writes the file with the datasets, or without them once the box is cleared', async () => {
    const deps = io();
    render(<BackupPanel summary={SUMMARY} io={deps} />);
    await userEvent.click(screen.getByTestId('backup-download'));
    expect(deps.exportBackup).toHaveBeenLastCalledWith(true);
    expect(deps.download).toHaveBeenCalledWith(
      expect.stringMatching(/^labml-backup-\d{4}-\d{2}-\d{2}\.json$/),
      '{"a":1}',
    );
    expect(await screen.findByTestId('backup-written')).toHaveTextContent(
      'Backup written: 12 runs, 2 datasets, 31 ledger readings, 1 KB.',
    );

    await userEvent.click(screen.getByTestId('backup-include-datasets'));
    expect(screen.getByTestId('backup-datasets-note')).toHaveTextContent(
      'without the link to their data',
    );
    await userEvent.click(screen.getByTestId('backup-download'));
    expect(deps.exportBackup).toHaveBeenLastCalledWith(false);
  });

  it('offers no box when no dataset is kept, and no download when nothing is stored', () => {
    const { rerender } = render(
      <BackupPanel summary={{ ...SUMMARY, datasets: 0, datasetBytes: 0 }} io={io()} />,
    );
    expect(screen.queryByTestId('backup-include-datasets')).not.toBeInTheDocument();
    expect(screen.getByText(/figures only, never your data/)).toBeInTheDocument();
    expect(screen.getByTestId('backup-download')).toBeEnabled();

    rerender(
      <BackupPanel summary={{ runs: 0, datasets: 0, datasetBytes: 0, ledger: 0 }} io={io()} />,
    );
    expect(screen.getByTestId('backup-download')).toBeDisabled();
    // An empty browser is exactly where a restore is needed.
    expect(screen.getByTestId('backup-restore')).toBeEnabled();
  });

  it('reports a restore with its counts', async () => {
    const deps = io();
    render(<BackupPanel summary={SUMMARY} io={deps} />);
    await userEvent.upload(screen.getByTestId('backup-file'), backupFile());
    expect(await screen.findByTestId('backup-report')).toHaveTextContent(
      'Restored from labml-backup-2026-12-06.json',
    );
    expect(screen.getByTestId('backup-report-runs')).toHaveTextContent(
      'Runs: 12 added, 8 already here.',
    );
    expect(screen.getByTestId('backup-report-datasets')).toHaveTextContent(
      'Datasets: 2 added, 0 already here, 0 refused.',
    );
    expect(screen.getByTestId('backup-report-ledger')).toHaveTextContent(
      'Ledger readings: 31 added, 4 already here.',
    );
    expect(screen.queryByTestId('backup-report-nothing')).not.toBeInTheDocument();
    expect(deps.restoreBackup).toHaveBeenCalledTimes(1);
  });

  it('says what came back without its data, what was refused, and when nothing was new', async () => {
    const deps = io({
      restoreBackup: vi
        .fn()
        .mockResolvedValueOnce({
          ...REPORT,
          datasetsInFile: false,
          datasetsAdded: 0,
          runsUnlinked: 3,
        })
        .mockResolvedValueOnce({ ...REPORT, datasetsAdded: 1, datasetsRefused: 1, runsUnlinked: 1 })
        .mockResolvedValueOnce({ ...REPORT, runsAdded: 0, datasetsAdded: 0, ledgerAdded: 0 }),
    });
    render(<BackupPanel summary={SUMMARY} io={deps} />);

    await userEvent.upload(screen.getByTestId('backup-file'), backupFile());
    expect(await screen.findByTestId('backup-report-datasets')).toHaveTextContent(
      'the file was written without them',
    );
    expect(screen.getByTestId('backup-report-unlinked')).toHaveTextContent('3 runs came back');

    await userEvent.upload(screen.getByTestId('backup-file'), backupFile());
    expect(await screen.findByTestId('backup-report-refused')).toHaveTextContent(
      '1 dataset does not fit the browser budget',
    );
    expect(screen.getByTestId('backup-report-unlinked')).toHaveTextContent('1 run came back');

    await userEvent.upload(screen.getByTestId('backup-file'), backupFile());
    expect(await screen.findByTestId('backup-report-nothing')).toHaveTextContent('Nothing new');
  });

  it.each([
    ['a,b\n1,2', 'backup-not-json', 'not JSON'],
    ['{"formatVersion":6}', 'backup-not-a-backup', 'not a LabML backup'],
    ['{"format":"labml-backup/3"}', 'backup-newer-version', 'later version of LabML (format 3)'],
    [
      '{"format":"labml-backup/1","runs":[{}],"ledger":[],"datasets":null}',
      'backup-bad-entry',
      'malformed entry (runs:1)',
    ],
  ])('refuses %s by name and writes nothing', async (text, code, words) => {
    const deps = io();
    render(<BackupPanel summary={SUMMARY} io={deps} />);
    await userEvent.upload(screen.getByTestId('backup-file'), backupFile(text));
    const refusal = await screen.findByTestId('backup-refused');
    expect(refusal).toHaveAttribute('data-code', code);
    expect(refusal).toHaveTextContent(words);
    expect(deps.restoreBackup).not.toHaveBeenCalled();
  });

  it('refuses a file too large to be a backup without reading it', async () => {
    const deps = io();
    render(<BackupPanel summary={SUMMARY} io={deps} />);
    const huge = backupFile();
    Object.defineProperty(huge, 'size', { value: 300 * 1024 * 1024 });
    const text = vi.spyOn(huge, 'text');
    await userEvent.upload(screen.getByTestId('backup-file'), huge);
    expect(await screen.findByTestId('backup-refused')).toHaveAttribute(
      'data-code',
      'backup-too-large',
    );
    expect(text).not.toHaveBeenCalled();
  });

  it('shows a failure of the browser as a failure, not as a success', async () => {
    const deps = io({ restoreBackup: vi.fn().mockRejectedValue(new Error('QuotaExceededError')) });
    render(<BackupPanel summary={SUMMARY} io={deps} />);
    await userEvent.upload(screen.getByTestId('backup-file'), backupFile());
    const refusal = await screen.findByTestId('backup-refused');
    expect(refusal).toHaveAttribute('data-code', 'unexpected');
    expect(refusal).toHaveTextContent('QuotaExceededError');
  });

  it('asks the browser to keep the storage on a click only, and shows its answer', async () => {
    const deps = io();
    render(<BackupPanel summary={SUMMARY} io={deps} />);
    const ask = await screen.findByTestId('storage-ask');
    expect(deps.askPersistence).not.toHaveBeenCalled();
    await userEvent.click(ask);
    expect(await screen.findByTestId('storage-answer')).toHaveAttribute('data-answer', 'declined');
    expect(screen.getByTestId('storage-answer')).toHaveTextContent('The browser said no');
    // Asked once: the button does not stay to be pressed against a « no ».
    expect(screen.queryByTestId('storage-ask')).not.toBeInTheDocument();
  });

  it('shows a granted storage, and offers nothing to ask where it already is', async () => {
    const readStorage = vi
      .fn()
      .mockResolvedValueOnce({ persisted: false, usage: null })
      .mockResolvedValue({ persisted: true, usage: null });
    const deps = io({ readStorage, askPersistence: vi.fn().mockResolvedValue(true) });
    render(<BackupPanel summary={SUMMARY} io={deps} />);
    await userEvent.click(await screen.findByTestId('storage-ask'));
    expect(await screen.findByTestId('storage-answer')).toHaveAttribute('data-answer', 'granted');
    expect(screen.getByTestId('storage-state')).toHaveAttribute('data-state', 'persistent');
  });

  it('says so when the browser does not say', async () => {
    render(
      <BackupPanel
        summary={SUMMARY}
        io={io({ readStorage: vi.fn().mockResolvedValue({ persisted: null, usage: null }) })}
      />,
    );
    expect(screen.getByTestId('storage-state')).toHaveAttribute('data-state', 'unknown');
    expect(screen.queryByTestId('storage-ask')).not.toBeInTheDocument();
  });

  it('speaks French', async () => {
    await i18n.changeLanguage('fr');
    const deps = io();
    render(<BackupPanel summary={SUMMARY} io={deps} />);
    expect(screen.getByTestId('backup-holds')).toHaveTextContent(
      'Le fichier contiendra 12 runs et 31 lectures du registre.',
    );
    expect(screen.getByText(/2 jeux, environ 1,4 Mo dans le fichier/)).toBeInTheDocument();
    await userEvent.upload(screen.getByTestId('backup-file'), backupFile());
    expect(await screen.findByTestId('backup-report-runs')).toHaveTextContent(
      'Runs : 12 ajoutés, 8 déjà présents.',
    );
    await userEvent.upload(screen.getByTestId('backup-file'), backupFile('nope'));
    expect(await screen.findByTestId('backup-refused')).toHaveTextContent(
      "Ce fichier n'est pas du JSON",
    );
  });
});
