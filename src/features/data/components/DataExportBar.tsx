import { Download, FileJson, FlaskConical } from 'lucide-react';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { useDataStore } from '@/features/data/data-store';
import { useLabStore } from '@/features/ml/lab-store';
import { downloadFile } from '@/lib/download';

/** Exports of the cleaned dataset — generated locally, like everything else. */
export function DataExportBar() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const stats = useDataStore((s) => s.stats);
  const exportedFile = useDataStore((s) => s.exportedFile);
  const labHandoff = useDataStore((s) => s.labHandoff);
  const exportCsv = useDataStore((s) => s.exportCsv);
  const exportRecipe = useDataStore((s) => s.exportRecipe);
  const openInLab = useDataStore((s) => s.openInLab);
  const clearExportedFile = useDataStore((s) => s.clearExportedFile);
  const clearLabHandoff = useDataStore((s) => s.clearLabHandoff);

  useEffect(() => {
    if (!exportedFile) return;
    downloadFile(exportedFile.name, exportedFile.content, exportedFile.mime);
    clearExportedFile();
  }, [exportedFile, clearExportedFile]);

  // The cleaned CSV becomes a File the ML Lab parses as if it had been dropped.
  useEffect(() => {
    if (!labHandoff) return;
    const file = new File([labHandoff.content], labHandoff.name, { type: 'text/csv' });
    clearLabHandoff();
    useLabStore.getState().loadFile(file);
    void navigate('/ml');
  }, [labHandoff, clearLabHandoff, navigate]);

  if (!stats) return null;

  const clipped = Object.entries(stats.clippedByColumn);

  return (
    <section className="flex flex-col gap-3 pb-12">
      {/* V78: said before the hand-off, where it matters. Measured on the
          demos, the rows an isolation forest removes are the ones a model
          gets wrong most often, so a score measured without them is better
          than the one the whole file would give. */}
      {(stats.droppedAnomalyRows > 0 || clipped.length > 0) && (
        <div className="flex flex-col gap-1 text-xs text-muted" data-testid="export-notice">
          {stats.droppedAnomalyRows > 0 && (
            <p>{t('data.export.anomalyNote', { count: stats.droppedAnomalyRows })}</p>
          )}
          {clipped.length > 0 && (
            <p>
              {t('data.export.clipNote', {
                columns: clipped.map(([column, cells]) => `${column} (${cells})`).join(', '),
              })}
            </p>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={openInLab}>
          <FlaskConical className="h-4 w-4" aria-hidden="true" />
          {t('data.export.lab')}
        </Button>
        <Button variant="outline" onClick={exportCsv}>
          <Download className="h-4 w-4" aria-hidden="true" />
          {t('data.export.csv')}
        </Button>
        <Button variant="outline" onClick={exportRecipe}>
          <FileJson className="h-4 w-4" aria-hidden="true" />
          {t('data.export.recipe')}
        </Button>
      </div>
    </section>
  );
}
