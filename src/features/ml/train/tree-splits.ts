/**
 * ml-cart tries every candidate split of a column, and it lists the same one
 * again and again when a column repeats a value.
 *
 * `TreeNode.featureSplit` sorts the rows of a column and adds a candidate
 * each time two neighbours have different labels, even when their values are
 * equal. A TF-IDF column is almost all zeros: on a few hundred rows it lists
 * the split « 0 » hundreds of times, and each copy costs a full pass over the
 * rows. That is where the forest spent its time on a text column.
 *
 * A repeated candidate cannot change a tree: it gives the same two groups,
 * hence the same gain, and ml-cart keeps the first of equal gains. Dropping it
 * gives the same tree, faster; `tree-splits.test.ts` holds the two equal.
 *
 * The class is not exported, so the method is replaced on its prototype,
 * reached through a tree of two rows. The forest builds its trees with the
 * same class. If a later ml-cart renames the method, nothing is replaced: the
 * library runs as published, and the test says so.
 */
import { DecisionTreeClassifier } from 'ml-cart';

type FeatureSplit = (this: unknown, x: number[], y: number[]) => number[];

/** The candidates come sorted, so equal ones are neighbours. */
export function withoutRepeats(candidates: number[]): number[] {
  return candidates.filter((value, i) => i === 0 || value !== candidates[i - 1]);
}

function treeNodePrototype(): { featureSplit?: FeatureSplit } {
  const probe = new DecisionTreeClassifier();
  probe.train([[0], [1]], [0, 1]);
  return Object.getPrototypeOf(probe.root) as { featureSplit?: FeatureSplit };
}

/** Makes ml-cart try each split once. Returns a function that undoes it. */
export function skipRepeatedSplits(): () => void {
  const node = treeNodePrototype();
  const original = node.featureSplit;
  if (typeof original !== 'function') return () => undefined;
  node.featureSplit = function (x, y) {
    return withoutRepeats(original.call(this, x, y));
  };
  return () => {
    node.featureSplit = original;
  };
}
