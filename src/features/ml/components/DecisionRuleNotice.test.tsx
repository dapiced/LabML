import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { DecisionRuleNotice } from '@/features/ml/components/DecisionRuleNotice';
import type { BatchScore } from '@/features/ml/train/score';
import type { ThresholdMetrics } from '@/features/ml/train/threshold';
import i18n from '@/lib/i18n';

const at = (over: Partial<ThresholdMetrics>): ThresholdMetrics => ({
  threshold: 0.3,
  tp: 0,
  fp: 0,
  fn: 0,
  tn: 0,
  precision: 0.5,
  recall: 0.9,
  f1: 0,
  accuracy: 0,
  cost: 12,
  ...over,
});

const score = (over: Partial<BatchScore>): BatchScore => ({
  fileName: 'june.csv',
  model: 'gbdt',
  rowCount: 200,
  hasTarget: false,
  labeledRows: 0,
  unknownLabels: 0,
  testMetrics: {},
  preview: [],
  csv: '',
  positiveClass: 'fraud',
  ...over,
});

const CUT = { threshold: 0.3, costFp: 1, costFn: 5, rows: 200, positives: 31, changed: 14 };
const QUANTILE = { alpha: 0.1, qHat: 0.6, calibrationRows: 48, testRows: 96, coverage: 0.917 };

describe('DecisionRuleNotice (V75)', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });

  it('renders nothing for a file no rule touched', () => {
    const { container } = render(<DecisionRuleNotice result={score({})} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('counts what the threshold moved, and says it cannot be judged without a target', () => {
    render(<DecisionRuleNotice result={score({ threshold: CUT })} />);
    const note = screen.getByTestId('decision-rule-threshold');
    expect(note).toHaveAttribute('data-changed', '14');
    expect(note).toHaveTextContent(
      "Threshold 0.30 applied: 31 of 200 rows decided “fraud”, 14 decided otherwise than the model's own answer",
    );
    expect(note).toHaveTextContent(
      "“predicted” is the model's answer, “threshold_decision” the decision",
    );
    expect(note).toHaveTextContent('whether the threshold pays here cannot be read');
    expect(screen.queryByTestId('decision-rule-conformal')).toBeNull();
  });

  it('reads the cost on labelled rows and says when the threshold cost more', () => {
    render(
      <DecisionRuleNotice
        result={score({
          metrics: { accuracy: 0.9 },
          threshold: {
            ...CUT,
            labelled: {
              rows: 180,
              atThreshold: at({ cost: 40, recall: 0.9, precision: 0.4 }),
              atDefault: at({ cost: 27, recall: 0.6, precision: 0.75, threshold: 0.5 }),
            },
          },
        })}
      />,
    );
    const note = screen.getByTestId('decision-rule-threshold');
    expect(note).toHaveTextContent(
      "On the 180 labelled rows, with a false alarm at 1 and a missed case at 5: cost 40 at the threshold against 27 for the model's own answer (recall 90 % against 60 %, precision 40 % against 75 %)",
    );
    expect(note).toHaveTextContent("the threshold cost more than the model's own answer");
    expect(note).toHaveTextContent("The table reads the model's own answer");
  });

  it('says when the threshold paid', () => {
    render(
      <DecisionRuleNotice
        result={score({
          threshold: {
            ...CUT,
            labelled: { rows: 180, atThreshold: at({ cost: 9 }), atDefault: at({ cost: 27 }) },
          },
        })}
      />,
    );
    expect(screen.getByTestId('decision-rule-threshold')).toHaveTextContent(
      "the threshold cost less than the model's own answer",
    );
  });

  it('counts the sets and promises nothing on a file with no target', () => {
    render(
      <DecisionRuleNotice
        result={score({
          conformal: { ...QUANTILE, rows: 200, sets: { empty: 3, single: 170, several: 27 } },
        })}
      />,
    );
    const note = screen.getByTestId('decision-rule-conformal');
    expect(note).toHaveTextContent(
      'Sets aimed at 90 % written in “prediction_set”: 170 rows with one class, 27 with several, 3 with none',
    );
    expect(note).toHaveTextContent(
      'It was 91.7 % on the 96 test rows of the run and holds only for rows like those',
    );
  });

  it('calls out a coverage below the target, interval included, in French too', async () => {
    await i18n.changeLanguage('fr');
    render(
      <DecisionRuleNotice
        result={score({
          conformal: {
            ...QUANTILE,
            rows: 200,
            halfWidth: 4.25,
            labelled: { rows: 120, covered: 90, coverage: 0.75, lo: 0.666, hi: 0.819 },
          },
        })}
      />,
    );
    const note = screen.getByTestId('decision-rule-conformal');
    expect(note).toHaveTextContent(
      'Intervalles visant 90 % écrits dans « interval_low » et « interval_high » : la prédiction ± 4,25',
    );
    expect(note).toHaveTextContent(
      'Sur les 120 lignes étiquetées : 75 % couvertes (intervalle à 95 % de 66,6 à 81,9 %), contre 91,7 % mesurés sur le jeu de test du run',
    );
    expect(note).toHaveTextContent("sur ce fichier, la promesse n'a pas tenu");
  });

  it('does not call out a coverage the interval cannot tell from the target', () => {
    render(
      <DecisionRuleNotice
        result={score({
          conformal: {
            ...QUANTILE,
            rows: 30,
            sets: { empty: 0, single: 30, several: 0 },
            labelled: { rows: 30, covered: 25, coverage: 0.833, lo: 0.664, hi: 0.927 },
          },
        })}
      />,
    );
    expect(screen.getByTestId('decision-rule-conformal')).not.toHaveTextContent(
      'the promise did not hold',
    );
  });
});
