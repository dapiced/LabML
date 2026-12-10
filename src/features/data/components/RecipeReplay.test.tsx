import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { DataExportBar } from '@/features/data/components/DataExportBar';
import { RecipePanel } from '@/features/data/components/RecipePanel';
import { useDataStore } from '@/features/data/data-store';
import type { CleanStats, FittedRecipe } from '@/features/data/quality/types';
import i18n from '@/lib/i18n';

// V78: a replay says whose values it used, and the hand-off to the lab says
// what the cleaning took out of the score.

const stats: CleanStats = {
  trimmedCells: 0,
  mergedCells: 0,
  droppedDuplicateRows: 0,
  droppedColumns: [],
  imputedCells: 3,
  indicatorColumns: [],
  imputedWithoutIndicator: ['age'],
  droppedByColumn: {},
  droppedMissingRows: 0,
  clippedCells: 0,
  clippedByColumn: {},
  derivedColumns: [],
  dateReadings: [],
  droppedAnomalyRows: 0,
  rowCount: 20,
  columnCount: 12,
};

const fitted: FittedRecipe = { source: 'titanic.csv', rows: 891, columns: {} };

const replay = {
  source: 'titanic.csv',
  rows: 891,
  frozen: ['age', 'fare'],
  refitted: ['score'],
  anomaliesHere: true,
};

describe('the replay of an imported recipe (V78)', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    useDataStore.setState({
      stats: { ...stats, replay },
      recipeSource: { name: 'titanic.csv' },
      recipeFitted: fitted,
      recipeImportError: false,
    });
  });

  it('names the file the values come from, and counts frozen and fitted columns', () => {
    render(<RecipePanel />);
    const line = screen.getByTestId('recipe-replay').textContent;
    expect(line).toContain('values of titanic.csv (891 rows)');
    expect(line).toContain('2 columns cleaned with a frozen value');
    expect(line).toContain('1 column with no value in the recipe, fitted on this file: score');
    expect(line).toContain('Anomalies are not frozen');
  });

  it('says the same in French', async () => {
    await i18n.changeLanguage('fr');
    render(<RecipePanel />);
    const line = screen.getByTestId('recipe-replay').textContent;
    expect(line).toContain('valeurs de titanic.csv (891 lignes)');
    expect(line).toContain('2 colonnes nettoyées avec une valeur figée');
    expect(line).toContain('1 colonne sans valeur dans la recette, ajustée sur ce fichier : score');
  });

  it('says an older recipe is recalculated on this file', () => {
    useDataStore.setState({ stats, recipeFitted: null });
    render(<RecipePanel />);
    expect(screen.getByTestId('recipe-replay').textContent).toContain('recalculated on this file');
  });

  it('says nothing when no recipe was imported', () => {
    useDataStore.setState({ stats, recipeSource: null, recipeFitted: null });
    render(<RecipePanel />);
    expect(screen.queryByTestId('recipe-replay')).toBeNull();
  });
});

describe('the note before the hand-off to the lab (V78)', () => {
  const show = () =>
    render(
      <MemoryRouter>
        <DataExportBar />
      </MemoryRouter>,
    );

  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('counts the rows removed as anomalies and names the clamped columns', () => {
    useDataStore.setState({
      stats: {
        ...stats,
        droppedAnomalyRows: 49,
        clippedCells: 124,
        clippedByColumn: { fare: 116, age: 8 },
      },
    });
    show();
    const note = screen.getByTestId('export-notice').textContent;
    expect(note).toContain('49 rows were removed as anomalies');
    expect(note).toContain('measured without them');
    expect(note).toContain('fare (116), age (8)');
  });

  it('says the same in French', async () => {
    await i18n.changeLanguage('fr');
    useDataStore.setState({
      stats: { ...stats, droppedAnomalyRows: 1, clippedCells: 116, clippedByColumn: { fare: 116 } },
    });
    show();
    const note = screen.getByTestId('export-notice').textContent;
    expect(note).toContain('1 ligne a été retirée comme anomalie');
    expect(note).toContain('écrêtées dans : fare (116)');
  });

  it('stays silent when nothing was removed or clamped', () => {
    useDataStore.setState({ stats });
    show();
    expect(screen.queryByTestId('export-notice')).toBeNull();
  });
});
