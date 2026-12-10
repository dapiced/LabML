/**
 * V81: the engineering log is two files. `PLAN.md` holds the cap in progress
 * and what is proposed; `docs/PLAN-archive.md` holds the closed chapters, moved
 * there verbatim. Everything that reads « the plan » (the changelog, and the
 * tests that trace a public claim back to its record) reads both through this
 * one function, oldest first, so a row means the same wherever it lives.
 */
import { readFileSync } from 'node:fs';

/** Oldest first: the order the chapters were written in. */
export const PLAN_FILES = ['docs/PLAN-archive.md', 'PLAN.md'];

/** @returns {string} the whole log, archive then current plan */
export function readPlan() {
  return PLAN_FILES.map((path) => readFileSync(path, 'utf8')).join('\n');
}
