const EPSILON = 1e-15;

/*
 * V50: every metric over an EMPTY set is NaN, not a number that reads as a
 * result. Before, an empty set scored RMSE 0, MAE 0 and R² 1: a perfect
 * model, measured on nothing. No caller passes an empty set today (the test
 * split keeps at least one row, batch scoring skips files with no label), so
 * this is a contract for the next caller rather than a visible fix.
 */

export function accuracy(yTrue: number[], yPred: number[]): number {
  let correct = 0;
  for (let i = 0; i < yTrue.length; i++) if (yTrue[i] === yPred[i]) correct += 1;
  return yTrue.length === 0 ? Number.NaN : correct / yTrue.length;
}

/**
 * Macro-averaged precision, recall and F1.
 *
 * V50: averaged over the classes PRESENT in `yTrue` or `yPred`, as
 * scikit-learn does, not over every class the task knows. A class that
 * appears on neither side has nothing to be right or wrong about; counting
 * it as a zero made a perfect score on a batch holding two of three classes
 * read 0.667. A class that is predicted but never true still counts, as a
 * zero, because those predictions are all wrong.
 */
export function macroPrf(
  yTrue: number[],
  yPred: number[],
  classCount: number,
): { precision: number; recall: number; f1: number } {
  let precisionSum = 0;
  let recallSum = 0;
  let f1Sum = 0;
  let present = 0;
  for (let c = 0; c < classCount; c++) {
    let tp = 0;
    let fp = 0;
    let fn = 0;
    for (let i = 0; i < yTrue.length; i++) {
      const isTrue = yTrue[i] === c;
      const isPred = yPred[i] === c;
      if (isTrue && isPred) tp += 1;
      else if (!isTrue && isPred) fp += 1;
      else if (isTrue && !isPred) fn += 1;
    }
    if (tp + fp + fn === 0) continue;
    present += 1;
    const precision = tp + fp === 0 ? 0 : tp / (tp + fp);
    const recall = tp + fn === 0 ? 0 : tp / (tp + fn);
    const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
    precisionSum += precision;
    recallSum += recall;
    f1Sum += f1;
  }
  if (present === 0) return { precision: Number.NaN, recall: Number.NaN, f1: Number.NaN };
  return {
    precision: precisionSum / present,
    recall: recallSum / present,
    f1: f1Sum / present,
  };
}

/** Cross-entropy over predicted class probabilities (n × k), clipped for stability. */
export function logLoss(yTrue: number[], probabilities: number[][]): number {
  let sum = 0;
  for (let i = 0; i < yTrue.length; i++) {
    const p = Math.min(1 - EPSILON, Math.max(EPSILON, probabilities[i][yTrue[i]] ?? EPSILON));
    sum += -Math.log(p);
  }
  return yTrue.length === 0 ? Number.NaN : sum / yTrue.length;
}

/**
 * V73: the Brier score, half the squared distance between the probabilities a
 * model gives (n × k) and what happened. Halved so that on two classes it is
 * the familiar (p − y)² of the positive class, the figure `calibrationCurve`
 * already reports: one model must not carry two Brier scores. 0 is perfect, 1
 * is certain and wrong every time.
 *
 * Like the log loss it is a proper score: no model improves it by announcing
 * another probability than the one it believes. Unlike the log loss it is
 * bounded, so one confident mistake does not decide a ranking.
 */
export function brierScore(yTrue: number[], probabilities: number[][]): number {
  let sum = 0;
  for (let i = 0; i < yTrue.length; i++) {
    const row = probabilities[i];
    let squared = 0;
    for (let c = 0; c < row.length; c++) {
      squared += (row[c] - (c === yTrue[i] ? 1 : 0)) ** 2;
    }
    sum += squared / 2;
  }
  return yTrue.length === 0 ? Number.NaN : sum / yTrue.length;
}

/**
 * V73: below this many scored rows the calibration error is not shown.
 * Measured on the demos over ten seeds: on 22 to 36 test rows its spread from
 * one seed to the next (0.02 to 0.08) is as large as the figure itself, and on
 * 96 rows one family still read 0.14 ± 0.16. On 133 rows the spread falls to
 * 0.02 to 0.04. A floor, not a guarantee.
 */
export const ECE_MIN_ROWS = 100;

/**
 * V73: expected calibration error. The rows are grouped by the confidence the
 * model gave its own answer; in each group, how far is that confidence from
 * the share of answers that were right? The gaps are averaged, weighted by
 * the size of the groups. 0 means « when it says 80 %, it is right 80 % of
 * the time ».
 *
 * It says nothing of how useful the model is: one that always announces the
 * base rate is perfectly calibrated and tells every row the same thing. That
 * is why it is read and never ranked on.
 */
export function expectedCalibrationError(
  yTrue: number[],
  probabilities: number[][],
  binCount = 10,
): number {
  const confidence = new Array<number>(binCount).fill(0);
  const correct = new Array<number>(binCount).fill(0);
  const counts = new Array<number>(binCount).fill(0);
  for (let i = 0; i < yTrue.length; i++) {
    const row = probabilities[i];
    let top = 0;
    for (let c = 1; c < row.length; c++) if (row[c] > row[top]) top = c;
    const bin = Math.min(binCount - 1, Math.floor(row[top] * binCount));
    confidence[bin] += row[top];
    correct[bin] += top === yTrue[i] ? 1 : 0;
    counts[bin] += 1;
  }
  if (yTrue.length === 0) return Number.NaN;
  let gap = 0;
  for (let b = 0; b < binCount; b++) {
    if (counts[b] > 0) gap += Math.abs(correct[b] - confidence[b]);
  }
  return gap / yTrue.length;
}

/**
 * Binary ROC-AUC from positive-class scores, computed rank-based
 * (Mann–Whitney U) with average ranks on ties.
 */
export function rocAuc(yTrue: number[], scores: number[]): number | null {
  const order = yTrue.map((_, i) => i).sort((a, b) => scores[a] - scores[b]);
  const ranks = new Array<number>(yTrue.length);
  let i = 0;
  while (i < order.length) {
    let j = i;
    while (j + 1 < order.length && scores[order[j + 1]] === scores[order[i]]) j += 1;
    const averageRank = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) ranks[order[k]] = averageRank;
    i = j + 1;
  }
  let positives = 0;
  let rankSum = 0;
  for (let k = 0; k < yTrue.length; k++) {
    if (yTrue[k] === 1) {
      positives += 1;
      rankSum += ranks[k];
    }
  }
  const negatives = yTrue.length - positives;
  if (positives === 0 || negatives === 0) return null;
  return (rankSum - (positives * (positives + 1)) / 2) / (positives * negatives);
}

export function rmse(yTrue: number[], yPred: number[]): number {
  let sum = 0;
  for (let i = 0; i < yTrue.length; i++) sum += (yTrue[i] - yPred[i]) ** 2;
  return yTrue.length === 0 ? Number.NaN : Math.sqrt(sum / yTrue.length);
}

export function mae(yTrue: number[], yPred: number[]): number {
  let sum = 0;
  for (let i = 0; i < yTrue.length; i++) sum += Math.abs(yTrue[i] - yPred[i]);
  return yTrue.length === 0 ? Number.NaN : sum / yTrue.length;
}

export function r2(yTrue: number[], yPred: number[]): number {
  if (yTrue.length === 0) return Number.NaN;
  const mean = yTrue.reduce((a, v) => a + v, 0) / (yTrue.length || 1);
  let ssRes = 0;
  let ssTot = 0;
  for (let i = 0; i < yTrue.length; i++) {
    ssRes += (yTrue[i] - yPred[i]) ** 2;
    ssTot += (yTrue[i] - mean) ** 2;
  }
  if (ssTot === 0) return ssRes === 0 ? 1 : 0;
  return 1 - ssRes / ssTot;
}
