import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LeaderboardTable } from '@/features/ml/components/LeaderboardTable';
import type { ModelResult, TrainSummary } from '@/features/ml/train/types';
import i18n from '@/lib/i18n';

const model = (over: Partial<ModelResult>): ModelResult => ({
  key: 'tree',
  ok: true,
  metrics: {},
  primary: 0,
  trainMs: 1,
  inferP50Ms: 1,
  inferP95Ms: 1,
  ...over,
});

// The most accurate family gives no probabilities; the next one is sure of
// itself and wrong; the third says what it knows.
const results: ModelResult[] = [
  model({
    key: 'tree',
    primary: 0.93,
    valPrimary: 0.95,
    metrics: { accuracy: 0.93 },
    valMetrics: { accuracy: 0.95 },
  }),
  model({
    key: 'naiveBayes',
    primary: 0.89,
    valPrimary: 0.9,
    metrics: { accuracy: 0.89, logLoss: 2.875, brier: 0.102, ece: 0.2 },
    valMetrics: { accuracy: 0.9, logLoss: 3.796, brier: 0.11 },
  }),
  model({
    key: 'logistic',
    primary: 0.87,
    valPrimary: 0.88,
    metrics: { accuracy: 0.87, logLoss: 0.5, brier: 0.1, ece: 0.06 },
    valMetrics: { accuracy: 0.88, logLoss: 0.4, brier: 0.09 },
  }),
  model({
    key: 'baseline',
    primary: 0.6,
    valPrimary: 0.6,
    metrics: { accuracy: 0.6, logLoss: 0.665, brier: 0.24, ece: 0.001 },
    valMetrics: { accuracy: 0.6, logLoss: 0.67, brier: 0.24 },
  }),
];

const summary = (testRows: number) =>
  ({
    seed: 42,
    trainRows: 500,
    validationRows: 107,
    testRows,
    featureCount: 9,
    skippedColumns: [],
  }) as unknown as TrainSummary;

const order = () =>
  within(screen.getByTestId('leaderboard'))
    .getAllByRole('row')
    .slice(1, 5)
    .map((row) => row.textContent ?? '');

describe('LeaderboardTable, ranking on the probabilities (V73)', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('keeps the default order and says nothing of probabilities', () => {
    render(<LeaderboardTable results={results} summary={summary(133)} taskType="binary" />);
    expect(order()[0]).toContain('Decision tree');
    expect(screen.queryByTestId('rank-unranked')).toBeNull();
    expect(screen.queryByTestId('rank-proba-hint')).toBeNull();
  });

  it('offers log loss and Brier, and reports the choice', () => {
    const onRankMetric = vi.fn();
    render(
      <LeaderboardTable
        results={results}
        summary={summary(133)}
        taskType="binary"
        onRankMetric={onRankMetric}
      />,
    );
    const select = screen.getByTestId('rank-metric');
    expect(within(select).getByRole('option', { name: 'Log loss' })).toBeInTheDocument();
    expect(within(select).getByRole('option', { name: 'Brier' })).toBeInTheDocument();
    fireEvent.change(select, { target: { value: 'brier' } });
    expect(onRankMetric).toHaveBeenCalledWith('brier');
  });

  it('on log loss: lower wins, the family without probabilities is last and named', () => {
    render(
      <LeaderboardTable
        results={results}
        summary={summary(133)}
        taskType="binary"
        rankMetric="logLoss"
      />,
    );
    const rows = order();
    expect(rows[0]).toContain('Logistic regression');
    expect(rows[3]).toContain('Decision tree');
    // The ranking column and the test column both carry the chosen metric.
    expect(rows[0]).toContain('0.400');
    expect(rows[0]).toContain('0.500');
    // No infinity on screen for the family that has no value.
    expect(rows[3]).not.toContain('Infinity');
    expect(screen.getByTestId('rank-unranked')).toHaveTextContent(
      'Decision tree gives no probabilities here, so Log loss cannot judge it: it is placed last, not found worse.',
    );
    expect(screen.getByTestId('rank-proba-hint')).toHaveTextContent('Brier is steadier');
    // The champion's gap reads in the chosen metric: 0.400 on validation, 0.500 on test.
    expect(screen.getByTestId('champion-gap')).toHaveTextContent('+0.100');
  });

  it('shows the calibration error with its warning on enough test rows', () => {
    render(<LeaderboardTable results={results} summary={summary(133)} taskType="binary" />);
    const table = screen.getByTestId('probability-quality-table');
    expect(within(table).getAllByRole('columnheader')).toHaveLength(4);
    // Ordered by Brier, and the baseline keeps its row: it is the warning.
    const names = within(table)
      .getAllByRole('row')
      .slice(1)
      .map((row) => row.textContent ?? '');
    expect(names[0]).toContain('Logistic regression');
    expect(names[2]).toContain('Naive baseline');
    expect(names[2]).toContain('0.001');
    expect(screen.getByTestId('probability-quality-ece')).toHaveTextContent('133 test rows');
    expect(screen.getByTestId('probability-quality-without')).toHaveTextContent(
      'Decision tree gives no probabilities here',
    );
  });

  it('does not show the calibration error on a small test set, in French too', async () => {
    await i18n.changeLanguage('fr');
    render(<LeaderboardTable results={results} summary={summary(36)} taskType="binary" />);
    const table = screen.getByTestId('probability-quality-table');
    expect(within(table).getAllByRole('columnheader')).toHaveLength(3);
    expect(screen.getByTestId('probability-quality-ece')).toHaveTextContent(
      "L'erreur de calibration n'est pas affichée : 36 lignes de test, moins de 100.",
    );
  });

  it('shows no probability table for a run stored before V73, or in regression', () => {
    const old = results.map((r) => ({ ...r, metrics: { accuracy: r.metrics.accuracy } }));
    const { rerender } = render(
      <LeaderboardTable results={old} summary={summary(133)} taskType="binary" />,
    );
    expect(screen.queryByTestId('probability-quality')).toBeNull();
    rerender(
      <LeaderboardTable
        results={[model({ key: 'linear', primary: 2, metrics: { rmse: 2 } })]}
        summary={summary(133)}
        taskType="regression"
      />,
    );
    expect(screen.queryByTestId('probability-quality')).toBeNull();
  });
});

describe('LeaderboardTable: how the dates of a chronological split were read (V77)', () => {
  const dated = (dates: NonNullable<TrainSummary['split']>['dates']) =>
    ({ ...summary(133), split: { mode: 'chronological', column: 'when', dates } }) as TrainSummary;
  const lines = () => screen.getAllByTestId('split-dates').map((node) => node.textContent?.trim());

  it('says the proven order and each count, in English', async () => {
    await i18n.changeLanguage('en');
    render(
      <LeaderboardTable
        results={results}
        summary={dated({
          order: 'mdy',
          proving: 116,
          contrary: 1,
          impossible: 2,
          twoDigitYears: 0,
        })}
        taskType="binary"
      />,
    );
    expect(lines()).toEqual([
      'Dates read month first (12/31): 116 cells prove it.',
      '1 cell written the other way round is not read as a date.',
      '2 cells name a day that does not exist and are not read.',
    ]);
  });

  it('says an unproven order, in French', async () => {
    await i18n.changeLanguage('fr');
    render(
      <LeaderboardTable
        results={results}
        summary={dated({ order: 'dmy', proving: 0, contrary: 0, impossible: 0, twoDigitYears: 3 })}
        taskType="binary"
      />,
    );
    expect(lines()).toEqual([
      "Dates lues jour d'abord (31/12), sans preuve : aucune cellule n'a de nombre supérieur à 12 pour distinguer le jour du mois.",
      '3 années sur deux chiffres, lues selon une seule règle : 00 à 68 vaut 2000 à 2068, 69 à 99 vaut 1969 à 1999.',
    ]);
    await i18n.changeLanguage('en');
  });

  it('says nothing when the split has no reading to report', () => {
    render(<LeaderboardTable results={results} summary={dated(undefined)} taskType="binary" />);
    expect(screen.queryByTestId('split-dates')).toBeNull();
  });
});
