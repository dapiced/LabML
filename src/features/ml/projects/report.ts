import { groupAuditLines, MAX_GROUPS } from '@/features/ml/train/group-audit';
import { filledLines, readFilled } from '@/features/ml/train/filled';
import { conformalLines } from '@/features/ml/train/conformal-analysis';
import { noteText } from '@/features/ml/train/journal';
import { METRIC_ROWS, metricDelta } from '@/features/ml/train/score-view';
import { bandSentences } from '@/features/ml/timeseries/band-text';
import type { RunRecord } from '@/features/ml/projects/types';
import type { ClusterTrait } from '@/features/ml/unsupervised/explore';
import { championGap, sortResults } from '@/features/ml/train/ranking';
import { ledgerLines } from '@/features/ml/train/ledger';

type Translate = (key: string, options?: Record<string, unknown>) => string;

/**
 * The rule-generated plain-language summary — shared by the in-app card and
 * the exported report so both always tell the same story.
 */
export function buildPlainRead(record: RunRecord, t: Translate, lang: string): string {
  const { results, summary, insights } = record;
  const result = results.find((r) => r.key === insights.model);
  const baseline = results.find((r) => r.key === 'baseline');
  if (!result?.ok) return '';

  const pct = (v: number) => (v * 100).toLocaleString(lang, { maximumFractionDigits: 1 });
  const num = (v: number) => v.toLocaleString(lang, { maximumFractionDigits: 2 });
  const modelName = t(`ml.lab.models.${insights.model}`);
  const isClassification = summary.taskType !== 'regression';
  const sentences: string[] = [];

  if (isClassification) {
    sentences.push(
      t('ml.lab.insights.readAccuracy', {
        model: modelName,
        accuracy: pct(result.metrics.accuracy ?? 0),
        rows: summary.testRows,
      }),
    );
    if (baseline?.ok && baseline.key !== result.key) {
      sentences.push(
        t('ml.lab.insights.readBaseline', {
          delta: pct((result.metrics.accuracy ?? 0) - (baseline.metrics.accuracy ?? 0)),
          baseline: pct(baseline.metrics.accuracy ?? 0),
        }),
      );
    }
    if (insights.classes?.length === 2 && insights.confusion) {
      const positiveRow = insights.confusion[1];
      const total = positiveRow.reduce((a, v) => a + v, 0);
      if (total > 0) {
        sentences.push(
          t('ml.lab.insights.readRecall', {
            recall: pct(positiveRow[1] / total),
            label: insights.classes[1],
          }),
        );
      }
    }
  } else {
    sentences.push(
      t('ml.lab.insights.readRegression', {
        model: modelName,
        mae: num(result.metrics.mae ?? 0),
        rows: summary.testRows,
      }),
    );
    sentences.push(
      t('ml.lab.insights.readVariance', { r2: pct(Math.max(0, result.metrics.r2 ?? 0)) }),
    );
  }

  const drivers = insights.importance
    .filter((entry) => entry.value > 0)
    .slice(0, 3)
    .map((entry) => entry.column);
  if (drivers.length > 0) {
    sentences.push(t('ml.lab.insights.readDrivers', { columns: drivers.join(', ') }));
  }
  return sentences.join(' ');
}

function esc(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

const fmt = (v: number | undefined) => (v === undefined || Number.isNaN(v) ? '—' : v.toFixed(3));

function traitText(trait: ClusterTrait, t: Translate, lang: string): string {
  const num = (v: number) => v.toLocaleString(lang, { maximumFractionDigits: 2 });
  const pct = (v: number) => (v * 100).toLocaleString(lang, { maximumFractionDigits: 0 });
  return trait.kind === 'numeric'
    ? t('ml.lab.explore.traitNumeric', {
        column: trait.column,
        clusterMean: num(trait.clusterMean),
        overallMean: num(trait.overallMean),
      })
    : t('ml.lab.explore.traitCategorical', {
        column: trait.column,
        value: trait.value,
        share: pct(trait.share),
        overallShare: pct(trait.overallShare),
      });
}

/**
 * The analyses that joined the run after training — same numbers as the
 * in-app panels, rendered as print-friendly tables.
 */
function artifactSections(record: RunRecord, t: Translate, lang: string): string {
  const { artifacts } = record;
  if (!artifacts) return '';
  const sections: string[] = [];

  if (artifacts.tuning) {
    const tuning = artifacts.tuning;
    const params = Object.entries(tuning.bestParams)
      .map(([name, value]) => `${name} = ${value}`)
      .join(' · ');
    const delta = Number.isFinite(tuning.defaultPrimary)
      ? tuning.isClassification
        ? tuning.tunedPrimary - tuning.defaultPrimary
        : tuning.defaultPrimary - tuning.tunedPrimary
      : null;
    sections.push(`<h2>${esc(t('ml.lab.tuning.title'))} — ${esc(t(`ml.lab.models.${tuning.model}`))}</h2>
    <p class="meta">${esc(params)}</p>
    <table><tr><th>${esc(t('ml.lab.tuning.cvScore'))}</th><th>${esc(
      t('ml.lab.tuning.testScore', { metric: tuning.isClassification ? 'accuracy' : 'RMSE' }),
    )}</th><th>${esc(t('ml.lab.tuning.delta'))}</th></tr>
    <tr><td>${fmt(tuning.bestCv)}</td><td>${fmt(tuning.tunedPrimary)}</td>
    <td>${delta === null ? '—' : `${delta >= 0 ? '+' : ''}${delta.toFixed(3)}`}</td></tr></table>`);
  }

  if (artifacts.explanation) {
    const explanation = artifacts.explanation;
    const title = explanation.targetClass
      ? t('ml.lab.insights.explainTitleClass', { class: explanation.targetClass })
      : t('ml.lab.insights.explainTitle');
    sections.push(`<h2>${esc(title)}</h2>
    <p class="meta">${fmt(explanation.baseline)} → ${fmt(explanation.prediction)} (${esc(
      t(`ml.lab.models.${explanation.model}`),
    )})</p>
    <table><tr><th>${esc(t('ml.lab.leaderboard.model'))}</th><th>Δ</th></tr>
    ${explanation.contributions
      .slice(0, 8)
      .map(
        (entry) =>
          `<tr><td>${esc(entry.column)}</td><td>${entry.value >= 0 ? '+' : ''}${entry.value.toFixed(3)}</td></tr>`,
      )
      .join('\n')}</table>`);
  }

  if (artifacts.exploration) {
    const exploration = artifacts.exploration;
    sections.push(`<h2>${esc(t('ml.lab.explore.title'))}</h2>
    <p class="meta">${esc(
      t('ml.lab.explore.summary', {
        k: exploration.k,
        silhouette: exploration.silhouette.toLocaleString(lang, { maximumFractionDigits: 2 }),
        tried: exploration.tried.map((entry) => entry.k).join(', '),
        rows: exploration.rowsUsed.toLocaleString(lang),
        p1: (exploration.explained[0] * 100).toLocaleString(lang, { maximumFractionDigits: 0 }),
        p2: (exploration.explained[1] * 100).toLocaleString(lang, { maximumFractionDigits: 0 }),
      }),
    )}</p>
    <table>${exploration.clusters
      .map(
        (
          cluster,
        ) => `<tr><th>${esc(t('ml.lab.explore.clusterName', { id: cluster.id + 1 }))}<br>${esc(
          t('ml.lab.explore.clusterSize', {
            count: cluster.size,
            share: (cluster.share * 100).toLocaleString(lang, { maximumFractionDigits: 0 }),
          }),
        )}</th>
        <td>${cluster.traits.map((trait) => esc(traitText(trait, t, lang))).join('<br>')}</td></tr>`,
      )
      .join('\n')}</table>`);
  }

  if (artifacts.threshold) {
    const th = artifacts.threshold;
    sections.push(`<h2>${esc(t('ml.lab.threshold.title'))} — ${esc(t(`ml.lab.models.${th.model}`))}</h2>
    <p class="meta">${esc(
      t('ml.lab.threshold.hint', {
        positive: th.positiveClass,
        rate: (th.positiveRate * 100).toLocaleString(lang, { maximumFractionDigits: 1 }),
      }),
    )}</p>
    <table><tr><th>AP</th><th>Brier</th><th>${esc(t('ml.lab.threshold.threshold'))}</th><th>FP/FN</th>
    <th>${esc(t('ml.lab.threshold.precision'))}</th><th>${esc(t('ml.lab.threshold.recall'))}</th><th>F1</th><th>${esc(
      t('ml.lab.threshold.cost'),
    )}</th></tr>
    <tr><td>${fmt(th.averagePrecision)}</td><td>${fmt(th.brier)}</td><td>${th.chosen.threshold.toFixed(2)}</td>
    <td>${th.chosen.costFp} / ${th.chosen.costFn}</td><td>${fmt(th.chosen.precision)}</td><td>${fmt(
      th.chosen.recall,
    )}</td><td>${fmt(th.chosen.f1)}</td><td>${th.chosen.cost}</td></tr></table>`);
  }

  if (artifacts.multiclassDecision) {
    const decision = artifacts.multiclassDecision;
    const thresholds = decision.classes
      .map((label, index) => `${esc(label)} ≥ ${decision.policy.thresholds[index].toFixed(2)}`)
      .join(' · ');
    const row = (key: 'coverage' | 'accuracy' | 'decidedAccuracy' | 'macroF1') =>
      `<tr><td>${esc(t(`ml.lab.multiclassDecision.metrics.${key}`))}</td><td>${fmt(
        decision.validation[key],
      )}</td><td>${fmt(decision.test[key])}</td></tr>`;
    sections.push(`<h2>${esc(t('ml.lab.multiclassDecision.title'))} — ${esc(
      t(`ml.lab.models.${decision.model}`),
    )}</h2>
    <p class="meta">${thresholds}</p>
    <table><tr><th></th><th>Validation</th><th>Test</th></tr>
    ${row('coverage')}${row('accuracy')}${row('decidedAccuracy')}${row('macroF1')}</table>
    ${
      decision.exploratory
        ? `<p class="meta">${esc(t('ml.lab.multiclassDecision.exploratoryNote'))}</p>`
        : ''
    }`);
  }

  if (artifacts.conformal) {
    // V57: the same sentences as the panel, escaped like the rest of the page.
    const conformal = artifacts.conformal;
    sections.push(`<h2>${esc(t('ml.lab.conformal.title'))}: ${esc(
      t(`ml.lab.models.${conformal.model}`),
    )}</h2>
    ${conformalLines(conformal, t, lang)
      .map((line) => `<p>${esc(line)}</p>`)
      .join('\n')}
    <p class="meta">${esc(t('ml.lab.conformal.note'))}</p>`);
  }

  if (artifacts.groupAudit) {
    // V59: the same sentences as the stored run, escaped like the rest.
    const audit = artifacts.groupAudit;
    sections.push(`<h2>${esc(t('ml.lab.groupAudit.title'))}: ${esc(
      t(`ml.lab.models.${audit.model}`),
    )}</h2>
    ${groupAuditLines(audit, t, lang)
      .map((line) => `<p>${esc(line)}</p>`)
      .join('\n')}
    <p class="meta">${esc(t('ml.lab.groupAudit.note', { max: MAX_GROUPS }))}</p>`);
  }

  if (artifacts.uncertainty) {
    const unc = artifacts.uncertainty;
    const metricName = t(`ml.lab.leaderboard.${unc.metricLabel}`);
    const sg = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(3)}`;
    const verdictLine = unc.verdict
      ? `<p class="meta">${esc(
          t(
            unc.verdict.decisive
              ? 'ml.lab.uncertainty.verdictReal'
              : 'ml.lab.uncertainty.verdictNoise',
            {
              winner: t(`ml.lab.models.${unc.verdict.winner}`),
              against: t(`ml.lab.models.${unc.verdict.against}`),
              metric: metricName,
              delta: sg(unc.verdict.delta),
              lo: sg(unc.verdict.lo),
              hi: sg(unc.verdict.hi),
              share: (unc.verdict.winShare * 100).toLocaleString(lang, {
                maximumFractionDigits: 1,
              }),
            },
          ),
        )}</p>`
      : '';
    sections.push(`<h2>${esc(t('ml.lab.uncertainty.title'))}</h2>
    <p class="meta">${esc(
      t('ml.lab.uncertainty.hint', { metric: metricName, rows: unc.testRows.toLocaleString(lang) }),
    )}</p>
    <table><tr><th>${esc(t('ml.lab.leaderboard.model'))}</th><th>${esc(metricName)}</th><th>${esc(
      t('ml.lab.uncertainty.interval'),
    )}</th></tr>
    ${unc.intervals
      .map(
        (interval, index) =>
          `<tr${index === 0 ? ' class="best"' : ''}><td>${esc(t(`ml.lab.models.${interval.model}`))}</td>` +
          `<td>${fmt(interval.point)}</td><td>[${fmt(interval.lo)} ; ${fmt(interval.hi)}]</td></tr>`,
      )
      .join('\n')}</table>
    ${verdictLine}`);
  }

  if (artifacts.learningCurve) {
    const curve = artifacts.learningCurve;
    const metricName = t(`ml.lab.leaderboard.${curve.metricLabel}`);
    const last = curve.points[curve.points.length - 1];
    const previous = curve.points[curve.points.length - 2];
    const verdictText =
      curve.verdict.kind === 'climbing'
        ? t('ml.lab.curve.climbing', {
            from: previous.rows.toLocaleString(lang),
            to: last.rows.toLocaleString(lang),
            gain: fmt(curve.verdict.gain),
            lo: fmt(curve.verdict.lo),
            hi: fmt(curve.verdict.hi),
          })
        : t('ml.lab.curve.plateau', {
            from: previous.rows.toLocaleString(lang),
            to: last.rows.toLocaleString(lang),
            gain: fmt(curve.verdict.gain),
          });
    const capText =
      curve.cappedAt !== undefined
        ? ` ${t(curve.verdict.kind === 'climbing' ? 'ml.lab.curve.capCost' : 'ml.lab.curve.capFree', { cap: curve.cappedAt.toLocaleString(lang) })}`
        : '';
    sections.push(`<h2>${esc(t('ml.lab.curve.title'))}</h2>
    <p class="meta">${esc(
      t('ml.lab.curve.axis', {
        model: t(`ml.lab.models.${curve.model}`),
        metric: metricName,
        test: curve.testRows.toLocaleString(lang),
      }),
    )}</p>
    <table><tr><th>${esc(t('ml.lab.curve.colRows'))}</th><th>${esc(metricName)}</th><th>${esc(
      t('ml.lab.uncertainty.interval'),
    )}</th></tr>
    ${curve.points
      .map(
        (point, index) =>
          `<tr${index === curve.points.length - 1 ? ' class="best"' : ''}><td>${point.rows.toLocaleString(lang)}</td>` +
          `<td>${fmt(point.metric)}</td><td>[${fmt(point.lo)} ; ${fmt(point.hi)}]</td></tr>`,
      )
      .join('\n')}</table>
    <p class="meta">${esc(verdictText + capText)}</p>`);
  }

  if (artifacts.segments) {
    const seg = artifacts.segments;
    const metricName = t(`ml.lab.leaderboard.${seg.metricLabel}`);
    const rows = seg.columns
      .flatMap((column) =>
        column.segments.map(
          (segment) =>
            `<tr><td>${esc(column.column)}</td><td>${esc(segment.value)}</td><td>${segment.rows}</td>` +
            `<td>${fmt(segment.metric)}</td><td>${segment.delta >= 0 ? '+' : ''}${segment.delta.toFixed(3)}</td></tr>`,
        ),
      )
      .join('\n');
    sections.push(`<h2>${esc(t('ml.lab.segments.title'))} — ${esc(t(`ml.lab.models.${seg.model}`))}</h2>
    <p class="meta">${esc(
      t('ml.lab.segments.hint', {
        rows: seg.testRows.toLocaleString(lang),
        min: seg.minRows,
      }),
    )} ${esc(metricName)} ${fmt(seg.overall)}.</p>
    <table><tr><th>${esc(t('ml.lab.segments.colColumn'))}</th><th>${esc(
      t('ml.lab.segments.colSegment'),
    )}</th><th>${esc(t('ml.lab.segments.colRows'))}</th><th>${esc(metricName)}</th><th>${esc(
      t('ml.lab.segments.colDelta'),
    )}</th></tr>
    ${rows}</table>`);
  }

  if (artifacts.batchScore) {
    const batch = artifacts.batchScore;
    const rows = batch.metrics
      ? METRIC_ROWS.filter(
          ({ key }) => batch.metrics![key] !== undefined && batch.testMetrics[key] !== undefined,
        )
      : [];
    sections.push(`<h2>${esc(t('ml.lab.batch.title'))} — ${esc(batch.fileName)}</h2>
    <p class="meta">${esc(
      t('ml.lab.batch.verdict', {
        name: batch.fileName,
        rows: batch.rowCount.toLocaleString(lang),
        model: t(`ml.lab.models.${batch.model}`),
      }),
    )}</p>
    ${
      rows.length > 0
        ? `<table><tr><th>${esc(t('ml.lab.batch.colMetric'))}</th><th>${esc(
            t('ml.lab.batch.colTest'),
          )}</th><th>${esc(t('ml.lab.batch.colBatch'))}</th><th>${esc(t('ml.lab.batch.colDelta'))}</th></tr>
    ${rows
      .map(({ key }) => {
        const delta = metricDelta(key, batch.testMetrics[key]!, batch.metrics![key]!);
        return `<tr><td>${esc(t(`ml.lab.leaderboard.${key}`))}</td><td>${fmt(batch.testMetrics[key])}</td><td>${fmt(
          batch.metrics![key],
        )}</td><td>${delta.value >= 0 ? '+' : ''}${delta.value.toFixed(3)}</td></tr>`;
      })
      .join('\n')}</table>`
        : `<p class="meta">${esc(t('ml.lab.batch.noTarget'))}</p>`
    }`);
  }

  if (artifacts.forecast) {
    const forecast = artifacts.forecast;
    sections.push(`<h2>${esc(t('ml.lab.forecast.title'))} — ${esc(forecast.valueColumn)}</h2>
    <p class="meta">${esc(
      t('ml.lab.forecast.summary', {
        points: forecast.totalPoints.toLocaleString(lang),
        freq: t(`ml.lab.forecast.freq.${forecast.freq}`),
        holdout: forecast.holdout,
        winner: t(`ml.lab.forecast.methods.${forecast.winner.key}`),
        mae: fmt(forecast.winner.mae),
        naive: fmt(forecast.naiveMae),
      }),
    )}</p>
    <table><tr><th>${esc(t('ml.lab.forecast.methodHeader'))}</th><th>MAE</th><th>RMSE</th></tr>
    ${forecast.methods
      .map(
        (method) =>
          `<tr${method.key === forecast.winner.key ? ' class="best"' : ''}><td>${esc(
            t(`ml.lab.forecast.methods.${method.key}`),
          )}</td><td>${fmt(method.mae)}</td><td>${fmt(method.rmse)}</td></tr>`,
      )
      .join('\n')}</table>
    ${bandSentences(forecast, t, lang)
      .map((line) => `<p class="meta">${esc(line)}</p>`)
      .join('\n')}`);
  }

  return sections.join('\n');
}

/**
 * Fully self-contained HTML report (inline CSS, no scripts, print-friendly) —
 * generated locally, downloadable, and convertible to PDF via the browser.
 */
export function buildReportHtml(record: RunRecord, t: Translate, lang: string): string {
  const isClassification = record.taskType !== 'regression';
  // V35: ranked through the shared rule — validation when the run has it.
  const sorted = sortResults(record.results, record.taskType);
  const champion = championGap(record.results, record.taskType);
  const metricKeys = isClassification
    ? (['accuracy', 'f1', 'auc', 'logLoss', 'brier'] as const)
    : (['rmse', 'mae', 'r2'] as const);

  const summary = record.summary;
  const leaderboardRows = sorted
    .map((r, i) => {
      // V25: a capped family's announced sample rides along in the report too.
      const capped =
        r.trainedRows !== undefined && r.trainedRows < summary.trainRows
          ? ` <small>(${esc(t('ml.lab.leaderboard.trainedOn', { rows: r.trainedRows.toLocaleString(lang) }))})</small>`
          : '';
      return `<tr${i === 0 ? ' class="best"' : ''}>
        <td>${i + 1}</td><td>${esc(t(`ml.lab.models.${r.key}`))}</td>
        ${metricKeys.map((k) => `<td>${fmt(r.metrics[k])}</td>`).join('')}
        <td>${r.trainMs.toFixed(1)} ms${capped}</td></tr>`;
    })
    .join('\n');

  const sampledNote =
    summary.sampledFrom !== undefined
      ? `<p class="meta">${esc(
          t('ml.lab.leaderboard.sampledFrom', {
            cap: (
              summary.trainRows +
              (summary.validationRows ?? 0) +
              summary.testRows
            ).toLocaleString(lang),
            from: summary.sampledFrom.toLocaleString(lang),
          }),
        )}</p>`
      : '';

  // V35: the report carries the same two honesty lines the lab shows —
  // the champion's selection-vs-test gap, and any suspected target leak.
  const championNote = champion
    ? `<p class="meta">${esc(
        t('ml.lab.leaderboard.championLine', {
          model: t(`ml.lab.models.${champion.model.key}`),
          val: fmt(champion.val),
          test: fmt(champion.test),
          gap: `${champion.gap > 0 ? '+' : ''}${champion.gap.toFixed(3)}`,
        }),
      )} ${esc(t('ml.lab.leaderboard.championWhy'))}</p>`
    : '';

  const leakNote =
    summary.leakWarnings && summary.leakWarnings.length > 0
      ? `<p class="warn">${summary.leakWarnings
          .map((w) =>
            esc(
              t('ml.lab.leaderboard.leakWarning', {
                column: w.column,
                score: (w.score * 100).toFixed(1),
              }),
            ),
          )
          .join(' ')} ${esc(t('ml.lab.leaderboard.leakAdvice'))}</p>`
      : '';

  // V71: the cells the encoder filled. Column names and fill values can come
  // from a share link: escaped like everything else here.
  const filledNote = (() => {
    const lines = filledLines(readFilled(summary.filled), t, lang);
    return lines.length > 0
      ? `<p class="warn">${esc(t('ml.lab.filled.title.run'))}</p><ul>${lines
          .map((line) => `<li>${esc(line.text)}</li>`)
          .join('')}</ul>`
      : '';
  })();

  // V55: what the run fell back from. `detail` can come from a share link, so
  // every sentence is escaped like the rest of this page.
  const notes = Array.isArray(summary.notes) ? summary.notes : [];
  const journalNote =
    notes.length > 0
      ? `<p class="warn">${esc(t('ml.lab.journal.title'))}</p><ul>${notes
          .map((note) => `<li>${esc(noteText(note, t))}</li>`)
          .join('')}</ul>`
      : '';

  const confusion =
    record.insights.confusion && record.insights.classes
      ? `<h2>${esc(t('ml.lab.insights.confusionTitle'))} — ${esc(t(`ml.lab.models.${record.insights.model}`))}</h2>
      <table><tr><th></th>${record.insights.classes.map((c) => `<th>${esc(t('ml.lab.insights.predicted'))} ${esc(c)}</th>`).join('')}</tr>
      ${record.insights.confusion
        .map(
          (row, i) =>
            `<tr><th>${esc(t('ml.lab.insights.actual'))} ${esc(record.insights.classes![i])}</th>${row
              .map((v) => `<td>${v}</td>`)
              .join('')}</tr>`,
        )
        .join('\n')}</table>`
      : '';

  const importance = `<h2>${esc(t('ml.lab.insights.importanceTitle'))}</h2>
    <table><tr><th>${esc(t('ml.lab.leaderboard.model'))}</th><th>Δ</th></tr>
    ${record.insights.importance
      .slice(0, 8)
      .map(
        (e) =>
          `<tr><td>${esc(e.column)}</td><td>${e.value >= 0 ? '+' : ''}${e.value.toFixed(3)}</td></tr>`,
      )
      .join('\n')}</table>`;

  // V24: the words the model leans on, when the run has a text column.
  const words = record.insights.words?.length
    ? `<h2>${esc(t('ml.lab.insights.wordsTitle'))}</h2>
    <table><tr><th>${esc(t('ml.lab.type.text'))}</th><th>Δ</th></tr>
    ${record.insights.words
      .slice(0, 12)
      .map(
        (w) =>
          `<tr><td>${esc(w.term)}</td><td>${w.effect >= 0 ? '+' : '−'}${Math.abs(w.effect).toFixed(3)}</td></tr>`,
      )
      .join('\n')}</table>`
    : '';

  const read = buildPlainRead(record, t, lang);

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<title>LabML — ${esc(record.name)}</title>
<style>
  body { font-family: system-ui, sans-serif; color: #17221f; margin: 2rem auto; max-width: 52rem; padding: 0 1rem; }
  h1 { font-size: 1.6rem; } h2 { font-size: 1.1rem; margin-top: 2rem; }
  .meta { color: #5a6a65; font-size: .9rem; font-family: ui-monospace, monospace; }
  .warn { background: #f3e6da; color: #8f4c1f; padding: .6rem .8rem; border-radius: 8px; font-size: .9rem; }
  .read { background: #ebf1ef; border-radius: 12px; padding: 1rem 1.25rem; margin-top: 1.5rem; }
  table { border-collapse: collapse; margin-top: .75rem; font-size: .9rem; }
  th, td { border: 1px solid #d6e0dc; padding: .4rem .7rem; text-align: left; font-variant-numeric: tabular-nums; }
  th { background: #ebf1ef; font-weight: 600; }
  tr.best td { background: #dcebe6; font-weight: 600; }
  footer { margin-top: 3rem; color: #5a6a65; font-size: .8rem; border-top: 1px solid #d6e0dc; padding-top: 1rem; }
  @media print { body { margin: 0 auto; } }
</style>
</head>
<body>
<h1>LabML — ${esc(record.name)}</h1>
<p class="meta">${esc(record.dataset.name)} · ${record.dataset.rowCount.toLocaleString(lang)} × ${record.dataset.columnCount}
 · ${esc(t('ml.lab.targetLabel'))}: ${esc(record.target)}
 · ${esc(t(`ml.lab.task.${record.taskType}`, { count: record.insights.classes?.length ?? 0 }))}
 · seed ${record.seed} · ${new Date(record.createdAt).toLocaleString(lang)}</p>
${read ? `<div class="read">${esc(read)}</div>` : ''}
${ledgerLines(record.ledger, t)
  .map((line) => `<p class="meta">${esc(line)}</p>`)
  .join('\n')}
<h2>Leaderboard</h2>
<table>
<tr><th>#</th><th>${esc(t('ml.lab.leaderboard.model'))}</th>${metricKeys
    .map((k) => `<th>${esc(t(`ml.lab.leaderboard.${k}`))}</th>`)
    .join('')}<th>${esc(t('ml.lab.leaderboard.trainTime'))}</th></tr>
${leaderboardRows}
</table>
${leakNote}
${filledNote}${journalNote}
${championNote}
${sampledNote}
${confusion}
${importance}
${words}
${artifactSections(record, t, lang)}
<footer>${esc(t('ml.lab.reportFooter'))} — https://app.dominicdapice.com/ml</footer>
</body>
</html>`;
}
