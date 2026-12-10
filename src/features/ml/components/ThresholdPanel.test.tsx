import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { ThresholdPanel } from '@/features/ml/components/ThresholdPanel';
import { useLabStore } from '@/features/ml/lab-store';
import { calibrationCurve, prCurve } from '@/features/ml/train/threshold';
import type { ThresholdAnalysis } from '@/features/ml/train/threshold-analysis';
import i18n from '@/lib/i18n';

// V79: each suggested threshold says how sure the validation rows are of it.

/** Every positive sits under 0.5: a lower cut pays on every resample. */
const pairs: [number, number][] = Array.from({ length: 300 }, (_, i) => {
  const positive = i % 3 === 0;
  const jitter = ((i * 37) % 20) / 100;
  return [positive ? 0.45 - jitter / 2 : 0.05 + jitter / 2, positive ? 1 : 0];
});

function analysis(validationPairs?: [number, number][]): ThresholdAnalysis {
  const y = pairs.map(([, label]) => label);
  const p = pairs.map(([proba]) => proba);
  return {
    model: 'gbdt',
    positiveClass: 'fraud',
    pairs,
    ...(validationPairs && { validationPairs }),
    pr: prCurve(y, p)!,
    calibration: calibrationCurve(y, p),
  };
}

describe('ThresholdPanel, how sure a suggestion is (V79)', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    useLabStore.setState({
      thresholdAnalysis: analysis(pairs),
      thresholdChoice: { threshold: 0.5, costFp: 1, costFn: 5 },
    });
  });

  it('shows where the validation threshold lands, its saving and its verdict', () => {
    render(<ThresholdPanel />);
    const line = screen.getByTestId('threshold-certainty-suggested').textContent;
    expect(line).toMatch(/lands between 0\.\d\d and 0\.\d\d/);
    expect(line).toMatch(/Estimated saving against the model's own answer: [\d.]+ per 100 rows/);
    expect(line).toContain('The validation says it pays.');
    expect(screen.getByTestId('threshold-certainty-method').textContent).toContain(
      '200 resamples of 300 validation rows',
    );
  });

  it('offers the threshold the costs imply, and applies it', () => {
    render(<ThresholdPanel />);
    const line = screen.getByTestId('threshold-certainty-theory').textContent;
    expect(line).toContain('Implied by the costs alone: 0.17');
    expect(line).toContain('The validation says it pays.');
    expect(line).toContain('calibrated');
    fireEvent.click(screen.getByTestId('threshold-theory'));
    expect(useLabStore.getState().thresholdChoice.threshold).toBeCloseTo(1 / 6, 10);
  });

  it('says the same in French', async () => {
    await i18n.changeLanguage('fr');
    render(<ThresholdPanel />);
    expect(screen.getByTestId('threshold-certainty-suggested').textContent).toContain(
      'La validation dit que ça paie.',
    );
    expect(screen.getByTestId('threshold-certainty-theory').textContent).toContain(
      'Impliqué par les seuls coûts : 0.17',
    );
    expect(screen.getByTestId('threshold-certainty-method').textContent).toContain(
      '200 rééchantillonnages de 300 lignes de validation',
    );
  });

  it('says « cannot tell » with the number of rows that could not', () => {
    // One positive among eleven negatives, all at 0.3: a lower cut catches the
    // one and raises eleven false alarms, or catches nothing on a resample.
    const few: [number, number][] = Array.from({ length: 12 }, (_, i) => [0.3, i === 0 ? 1 : 0]);
    useLabStore.setState({ thresholdAnalysis: analysis(few) });
    render(<ThresholdPanel />);
    expect(screen.getByTestId('threshold-certainty-theory').textContent).toContain(
      'With 12 validation rows, it cannot tell.',
    );
  });

  it('without a validation split, still offers the costs threshold and says what is missing', () => {
    useLabStore.setState({ thresholdAnalysis: analysis() });
    render(<ThresholdPanel />);
    expect(screen.queryByTestId('threshold-certainty-suggested')).toBeNull();
    expect(screen.queryByTestId('threshold-certainty-method')).toBeNull();
    expect(screen.getByTestId('threshold-certainty-theory').textContent).toContain(
      'cannot be estimated',
    );
  });

  it('offers no costs threshold when nothing costs anything', () => {
    useLabStore.setState({ thresholdChoice: { threshold: 0.5, costFp: 0, costFn: 0 } });
    render(<ThresholdPanel />);
    expect(screen.queryByTestId('threshold-theory')).toBeNull();
    expect(screen.queryByTestId('threshold-certainty-theory')).toBeNull();
  });
});

// V83: when flagging nothing costs least, the panel says so and offers no
// button: it is not a threshold the slider can reach.
describe('ThresholdPanel, flagging nothing (V83)', () => {
  /** A third of the rows at exactly 1, most of them negatives. */
  const saturated: [number, number][] = Array.from({ length: 120 }, (_, i) => {
    if (i % 3 === 0) return [1, i % 12 === 0 ? 1 : 0];
    return [0.1 + ((i * 7) % 10) / 100, i % 10 === 1 ? 1 : 0];
  });

  beforeEach(async () => {
    await i18n.changeLanguage('en');
    useLabStore.setState({
      thresholdAnalysis: analysis(saturated),
      thresholdChoice: { threshold: 0.5, costFp: 100, costFn: 1 },
    });
  });

  it('says it in place of the button, with its saving and the resamples counted', () => {
    render(<ThresholdPanel />);
    expect(screen.queryByTestId('threshold-best')).toBeNull();
    expect(screen.queryByTestId('threshold-certainty-suggested')).toBeNull();
    const line = screen.getByTestId('threshold-no-alarm').textContent;
    expect(line).toContain('the validation prefers to flag nothing');
    expect(line).toContain('On 200 of 200 resampled validations, flagging nothing was best.');
    expect(line).toContain('The validation says it pays.');
    expect(line).not.toContain('lands between');
    expect(screen.getByTestId('threshold-suggestion-note').textContent).toContain(
      'Flagging nothing is not a threshold',
    );
    // The costs still imply a threshold of their own, and it stays offered.
    expect(screen.getByTestId('threshold-theory')).toBeTruthy();
  });

  it('says the same in French', async () => {
    await i18n.changeLanguage('fr');
    render(<ThresholdPanel />);
    const line = screen.getByTestId('threshold-no-alarm').textContent;
    expect(line).toContain('la validation préfère ne rien signaler');
    expect(line).toContain('Sur 200 des 200 validations rééchantillonnées');
  });

  it('brings the button back when the costs make a threshold worth it', () => {
    useLabStore.setState({ thresholdChoice: { threshold: 0.5, costFp: 1, costFn: 100 } });
    render(<ThresholdPanel />);
    expect(screen.getByTestId('threshold-best')).toBeTruthy();
    expect(screen.queryByTestId('threshold-no-alarm')).toBeNull();
  });
});
