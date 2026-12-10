import { describe, expect, it } from 'vitest';
import { profileColumn } from '@/features/ml/data/profile';
import { analyzeConformal, isConformalRefusal } from '@/features/ml/train/conformal-analysis';
import {
  applyThreshold,
  parseDecisionRule,
  type ConformalRule,
  type DecisionRule,
} from '@/features/ml/train/decision-rule';
import { deserializeModel } from '@/features/ml/train/deserialize';
import { mulberry32 } from '@/features/ml/train/random';
import { scoreBatch, scoreRows, type BatchScore } from '@/features/ml/train/score';
import { serializeModel } from '@/features/ml/train/serialize';
import { runTraining, type TrainArtifacts } from '@/features/ml/train/trainer';
import type { Cell } from '@/features/ml/data/types';
import type { ModelKey } from '@/features/ml/train/types';

/**
 * A noisy binary problem and a noisy regression: a separable one would put
 * every probability at 0 or 1, and no threshold would move a single row.
 */
const N = 400;
function rows(seed: number, count: number) {
  const random = mulberry32(seed);
  const x = Array.from({ length: count }, () => random() * 10);
  const z = Array.from({ length: count }, () => random() * 10);
  return {
    x: x.map((v) => v.toFixed(3)),
    z: z.map((v) => v.toFixed(3)),
    label: x.map((v, i) => (v + z[i] * 0.4 + (random() - 0.5) * 8 > 7 ? 'yes' : 'no')),
    amount: x.map((v, i) => (3 * v - z[i] + (random() - 0.5) * 6).toFixed(3)),
  };
}
const TRAIN = rows(9, N);
const BATCH = rows(99, 150);

async function train(target: 'label' | 'amount'): Promise<TrainArtifacts> {
  const source: Record<string, Cell[]> = { x: TRAIN.x, z: TRAIN.z, [target]: TRAIN[target] };
  const columns = new Map(Object.entries(source));
  const profiles = Object.entries(source).map(([name, values]) => profileColumn(name, values));
  const outcome = await runTraining(
    columns,
    profiles,
    { target, features: ['x', 'z'], seed: 42, testRatio: 0.2 },
    { onModelStart: () => undefined, onModelResult: () => undefined, isCancelled: () => false },
  );
  return outcome!.artifacts;
}

const batch = (target: 'label' | 'amount' | null) => ({
  header: target ? ['x', 'z', target] : ['x', 'z'],
  columns: (target ? [BATCH.x, BATCH.z, BATCH[target]] : [BATCH.x, BATCH.z]) as Cell[][],
});

function live(
  arts: TrainArtifacts,
  key: ModelKey,
  target: 'label' | 'amount',
  rule?: DecisionRule,
  labelled = true,
): BatchScore {
  const file = batch(labelled ? target : null);
  return scoreBatch(
    arts,
    key,
    target,
    'b.csv',
    file.header,
    file.columns,
    undefined,
    undefined,
    rule,
  );
}

function reimported(
  arts: TrainArtifacts,
  key: ModelKey,
  target: 'label' | 'amount',
  rule?: DecisionRule,
): BatchScore {
  const json = serializeModel(
    arts,
    key,
    { target, datasetName: 'd.csv', rowCount: N },
    undefined,
    null,
    rule,
  )!;
  const back = deserializeModel(json);
  const file = batch(target);
  return scoreRows(
    {
      model: back.model,
      specs: back.specs,
      transformRow: back.transformRow,
      classes: back.manifest.classes,
      isClassification: back.manifest.isClassification,
      ...(back.manifest.decisionRule ? { decisionRule: back.manifest.decisionRule } : {}),
    },
    back.manifest.model,
    back.manifest.testMetrics,
    back.manifest.target,
    'b.csv',
    file.header,
    file.columns,
    { reference: null, testRows: back.manifest.testRows },
  );
}

function conformalRule(arts: TrainArtifacts, key: ModelKey, alpha = 0.1): ConformalRule {
  const outcome = analyzeConformal(arts, key, alpha);
  if (!outcome || isConformalRefusal(outcome)) throw new Error('no conformal analysis');
  return {
    alpha,
    qHat: outcome.qHat,
    calibrationRows: outcome.calibrationRows,
    testRows: outcome.testRows,
    coverage: outcome.coverage,
  };
}

const column = (csv: string, name: string): string[] => {
  const [head, ...lines] = csv.split('\n');
  const at = head.split(',').indexOf(name);
  return lines.map((line) => line.split(',')[at]);
};

const CUT = { threshold: 0.3, costFp: 1, costFn: 5 };

describe('V75: the chosen threshold decides a scored file', () => {
  it('leaves a file scored with no rule exactly as it was', async () => {
    const arts = await train('label');
    const plain = live(arts, 'logistic', 'label');
    expect(plain.csv.split('\n')[0]).toBe('x,z,label,predicted,p_no,p_yes');
    expect(plain.threshold).toBeUndefined();
    expect(plain.conformal).toBeUndefined();
    // An empty rule is no rule: same file, character for character.
    expect(live(arts, 'logistic', 'label', {}).csv).toBe(plain.csv);
  });

  it('decides every row at the cut, beside the model’s own answer, and counts', async () => {
    const arts = await train('label');
    const plain = live(arts, 'logistic', 'label');
    const cut = live(arts, 'logistic', 'label', { threshold: CUT });
    // `predicted` did not move: it stays the model's answer in every file.
    expect(column(cut.csv, 'predicted')).toEqual(column(plain.csv, 'predicted'));
    const p = column(cut.csv, 'p_yes').map(Number);
    const decided = column(cut.csv, 'threshold_decision');
    const raw = column(cut.csv, 'predicted');
    // Read back from the file, at the four decimals the file prints.
    decided.forEach((value, row) => {
      if (Math.abs(p[row] - 0.3) > 1e-4)
        expect(value, `row ${row}`).toBe(p[row] >= 0.3 ? 'yes' : 'no');
    });
    const changed = decided.filter((value, row) => value !== raw[row]).length;
    expect(changed).toBeGreaterThan(0);
    expect(cut.threshold).toMatchObject({
      ...CUT,
      rows: 150,
      changed,
      positives: decided.filter((value) => value === 'yes').length,
    });
    expect(cut.preview[0].thresholdPredicted).toBe(decided[0]);
  });

  it('reads the cut against the model’s answer on the labelled rows', async () => {
    const arts = await train('label');
    const cut = live(arts, 'logistic', 'label', { threshold: CUT });
    const labelled = cut.threshold!.labelled!;
    expect(labelled.rows).toBe(150);
    const truth = BATCH.label;
    const cost = (decisions: string[]) =>
      decisions.reduce(
        (sum, value, row) =>
          sum +
          (value === 'yes' && truth[row] === 'no' ? 1 : 0) +
          (value === 'no' && truth[row] === 'yes' ? 5 : 0),
        0,
      );
    expect(labelled.atThreshold.cost).toBe(cost(column(cut.csv, 'threshold_decision')));
    expect(labelled.atDefault.cost).toBe(cost(column(cut.csv, 'predicted')));
    // A lower cut flags more rows: recall cannot go down.
    expect(labelled.atThreshold.recall).toBeGreaterThanOrEqual(labelled.atDefault.recall);
    // No target in the file: the counts stay, the reading goes.
    const blind = live(arts, 'logistic', 'label', { threshold: CUT }, false);
    expect(blind.threshold!.changed).toBe(cut.threshold!.changed);
    expect(blind.threshold!.labelled).toBeUndefined();
  });

  it('decides the same rows live and after the export came back', async () => {
    const arts = await train('label');
    for (const key of ['logistic', 'naiveBayes', 'gbdt', 'mlp'] as const) {
      const rule = { threshold: CUT, conformal: conformalRule(arts, key) };
      const here = live(arts, key, 'label', rule);
      const there = reimported(arts, key, 'label', rule);
      for (const name of ['predicted', 'threshold_decision', 'prediction_set', 'set_size']) {
        expect(column(there.csv, name), `${key} ${name}`).toEqual(column(here.csv, name));
      }
      expect(there.threshold, key).toEqual(here.threshold);
      expect(there.conformal, key).toEqual(here.conformal);
    }
  });

  it('refuses a threshold on a model that cannot follow it, by name', async () => {
    const arts = await train('label');
    // A tree gives a class and no probability: there is nothing to cut.
    expect(() => live(arts, 'tree', 'label', { threshold: CUT })).toThrow('bad-policy');
    const regression = await train('amount');
    expect(() => live(regression, 'linear', 'amount', { threshold: CUT })).toThrow('bad-policy');
  });

  it('counts the rows a cut moves', () => {
    expect(applyThreshold([0.1, 0.3, 0.45, 0.9], [0, 0, 0, 1], CUT)).toEqual({
      decisions: [0, 1, 1, 1],
      positives: 3,
      changed: 2,
    });
  });
});

describe('V75: the conformal quantile writes a set or an interval per row', () => {
  it('writes the set of each row and measures its coverage on the file', async () => {
    const arts = await train('label');
    const rule = conformalRule(arts, 'logistic');
    const scored = live(arts, 'logistic', 'label', { conformal: rule });
    const sets = column(scored.csv, 'prediction_set').map((cell) =>
      cell === '' ? [] : cell.split(' | '),
    );
    expect(column(scored.csv, 'set_size').map(Number)).toEqual(sets.map((set) => set.length));
    const outcome = scored.conformal!;
    expect(outcome.sets).toEqual({
      empty: sets.filter((set) => set.length === 0).length,
      single: sets.filter((set) => set.length === 1).length,
      several: sets.filter((set) => set.length > 1).length,
    });
    const covered = sets.filter((set, row) => set.includes(BATCH.label[row])).length;
    expect(outcome.labelled).toMatchObject({ rows: 150, covered, coverage: covered / 150 });
    expect(outcome.labelled!.lo).toBeLessThan(outcome.labelled!.coverage);
    expect(outcome.labelled!.hi).toBeGreaterThan(outcome.labelled!.coverage);
    // The provenance travels with the figure.
    expect(outcome).toMatchObject(rule);
    // Rows drawn like the training ones. One quantile from 80 test rows does
    // not cover exactly 90 % of new rows: measured on 2,000 fresh rows, three
    // training draws gave 82, 89 and 90 %. This draw is the third, and the
    // interval of 150 rows holds the target.
    expect(outcome.labelled!.lo).toBeLessThan(0.9);
    expect(outcome.labelled!.hi).toBeGreaterThan(0.9);
  });

  it('writes the prediction ± the same margin for a regression', async () => {
    const arts = await train('amount');
    const rule = conformalRule(arts, 'linear');
    const scored = live(arts, 'linear', 'amount', { conformal: rule });
    const predicted = column(scored.csv, 'predicted').map(Number);
    const low = column(scored.csv, 'interval_low').map(Number);
    const high = column(scored.csv, 'interval_high').map(Number);
    predicted.forEach((value, row) => {
      expect(low[row]).toBeCloseTo(value - rule.qHat, 9);
      expect(high[row]).toBeCloseTo(value + rule.qHat, 9);
    });
    const covered = BATCH.amount.filter(
      (value, row) => Number(value) >= low[row] && Number(value) <= high[row],
    ).length;
    expect(scored.conformal).toMatchObject({ halfWidth: rule.qHat, rows: 150 });
    expect(scored.conformal!.labelled!.covered).toBe(covered);
    expect(scored.conformal!.sets).toBeUndefined();
    // And the same file from the export.
    const there = reimported(arts, 'linear', 'amount', { conformal: rule });
    expect(column(there.csv, 'interval_low')).toEqual(column(scored.csv, 'interval_low'));
    expect(there.conformal).toEqual(scored.conformal);
  });

  it('refuses sets on a classifier with no probabilities', async () => {
    const arts = await train('label');
    const rule = conformalRule(arts, 'logistic');
    expect(() => live(arts, 'tree', 'label', { conformal: rule })).toThrow('bad-policy');
  });
});

describe('V75: the rule in the export (format 6)', () => {
  const META = { target: 'label', datasetName: 'd.csv', rowCount: N };

  it('writes the rule with its provenance, and nothing when there is none', async () => {
    const arts = await train('label');
    const rule = { threshold: CUT, conformal: conformalRule(arts, 'logistic') };
    const parsed = JSON.parse(serializeModel(arts, 'logistic', META, undefined, null, rule)!);
    expect(parsed.formatVersion).toBe(6);
    expect(parsed.decisionRule).toEqual(rule);
    expect(deserializeModel(JSON.stringify(parsed)).manifest).toMatchObject({
      formatVersion: 6,
      decisionRule: rule,
    });
    for (const none of [undefined, {}]) {
      const bare = JSON.parse(serializeModel(arts, 'logistic', META, undefined, null, none)!);
      expect('decisionRule' in bare).toBe(false);
      expect(deserializeModel(JSON.stringify(bare)).manifest.decisionRule).toBeUndefined();
    }
  });

  it('still reads formats 2 to 5, which carry no rule', async () => {
    const arts = await train('label');
    const current = JSON.parse(serializeModel(arts, 'logistic', META)!);
    for (const formatVersion of [2, 3, 4, 5]) {
      const back = deserializeModel(JSON.stringify({ ...current, formatVersion }));
      expect(back.manifest.formatVersion).toBe(formatVersion);
      expect(back.manifest.decisionRule).toBeUndefined();
    }
    // A rule in a file that says it predates rules was put there by hand.
    expect(() =>
      deserializeModel(
        JSON.stringify({ ...current, formatVersion: 5, decisionRule: { threshold: CUT } }),
      ),
    ).toThrow('bad-manifest');
  });

  // V83: the panel can suggest a cut of exactly 1 (flag only the rows the
  // model is certain of) or 0 (flag every row). Measured on the binary demos:
  // 172 suggestions of 2,940 at exactly 1 and 12 at exactly 0, all on
  // k-nearest neighbours and naive Bayes. The export wrote such a rule and the
  // import refused it: the lab could not read its own file.
  it('reads back a cut of exactly 1 or 0, which the panel can suggest', async () => {
    const arts = await train('label');
    for (const threshold of [1, 0]) {
      const rule = { threshold: { threshold, costFp: 5, costFn: 1 } };
      const here = live(arts, 'naiveBayes', 'label', rule);
      const there = reimported(arts, 'naiveBayes', 'label', rule);
      expect(there.threshold, String(threshold)).toEqual(here.threshold);
      expect(column(there.csv, 'threshold_decision')).toEqual(
        column(here.csv, 'threshold_decision'),
      );
    }
    // At 0 every row is flagged: the rule is a decision, however blunt.
    const all = live(arts, 'naiveBayes', 'label', {
      threshold: { threshold: 0, costFp: 5, costFn: 1 },
    });
    expect(all.threshold!.positives).toBe(all.threshold!.rows);
  });

  it('refuses a rule that is not whole, instead of deciding rows on it', async () => {
    const arts = await train('label');
    const current = JSON.parse(serializeModel(arts, 'logistic', META)!);
    const good = conformalRule(arts, 'logistic');
    const broken: unknown[] = [
      null,
      'threshold',
      [],
      { threshold: null },
      { threshold: { threshold: -0.1, costFp: 1, costFn: 1 } },
      { threshold: { threshold: 1.01, costFp: 1, costFn: 1 } },
      { threshold: { threshold: '0.3', costFp: 1, costFn: 1 } },
      { threshold: { threshold: 0.3, costFp: -1, costFn: 1 } },
      { threshold: { threshold: 0.3, costFp: 1 } },
      { conformal: { ...good, alpha: 0 } },
      { conformal: { ...good, qHat: 1.2 } },
      { conformal: { ...good, qHat: -0.1 } },
      { conformal: { ...good, calibrationRows: 0 } },
      { conformal: { ...good, testRows: 12.5 } },
      { conformal: { ...good, coverage: 1.4 } },
      { conformal: { alpha: 0.1, qHat: 0.4 } },
    ];
    for (const decisionRule of broken) {
      expect(
        () => deserializeModel(JSON.stringify({ ...current, decisionRule })),
        JSON.stringify(decisionRule),
      ).toThrow('bad-manifest');
    }
  });

  it('refuses a rule the model of the file cannot follow', async () => {
    const arts = await train('label');
    const tree = JSON.parse(serializeModel(arts, 'tree', META)!);
    expect(() =>
      deserializeModel(JSON.stringify({ ...tree, decisionRule: { threshold: CUT } })),
    ).toThrow('bad-manifest');
    const regression = await train('amount');
    const linear = JSON.parse(serializeModel(regression, 'linear', { ...META, target: 'amount' })!);
    expect(() =>
      deserializeModel(JSON.stringify({ ...linear, decisionRule: { threshold: CUT } })),
    ).toThrow('bad-manifest');
    // A regression interval is not bounded by 1: a wide margin is a rule.
    const wide = { ...conformalRule(regression, 'linear'), qHat: 12.5 };
    expect(
      deserializeModel(JSON.stringify({ ...linear, decisionRule: { conformal: wide } })).manifest
        .decisionRule,
    ).toEqual({ conformal: wide });
  });

  it('reads an absent block as no rule', () => {
    const context = { isClassification: true, classCount: 2, hasProbabilities: true };
    expect(parseDecisionRule(undefined, context)).toBeUndefined();
    expect(parseDecisionRule({}, context)).toBeUndefined();
  });
});
