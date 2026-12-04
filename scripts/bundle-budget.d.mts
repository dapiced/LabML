export const BUDGETS: Record<string, number>;
export function initialScripts(dist: string, page: string): { files: string[]; bytes: number };
export function checkBudgets(
  dist: string,
  budgets?: Record<string, number>,
): { ok: boolean; lines: string[] };
