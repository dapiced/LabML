/**
 * V72: a budget on the JavaScript a page loads before anything is clicked.
 *
 * Nothing watched it: no `manualChunks`, no resource budget in Lighthouse. A
 * heavy dependency imported by mistake on the initial path (DuckDB, the vision
 * runtime, the Excel reader are all lazy on purpose) would have shipped
 * unnoticed until someone opened the site on a phone.
 *
 * The budget follows the rule V49 set for coverage: a measured figure rounded
 * up, not a round number. It exists to catch a jump, and it is to be lowered
 * when a wave brings the measure down. Sizes are raw bytes of the files a
 * prerendered page names in its own HTML, so the figure does not depend on a
 * compression level.
 *
 *   npm run build && npm run bundle:check
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * Raw bytes of JavaScript allowed per entry page.
 * Measured 04/12/2026 (V72): 660,065 / 657,081 / 693,850 / 1,147,293.
 * The docs page carries every article, which is why it is the heaviest.
 * Measured 05/12/2026 (V75): 677,046 / 674,062 / 707,450 / 1,224,956. The docs
 * page went over its 1,210,000: no code joined its initial path, the articles
 * did. V73 to V75 each added sections to the reference, the formats and the
 * limits pages in both languages (1,181,542 before V75, 43,414 more with it).
 * Its budget is raised to keep the same margin as the other pages, about 5 %.
 * Measured 09/12/2026 (V77): 686,899 / 683,915 / 717,432 / 1,300,193. The code
 * of the wave adds 2,493 bytes to each page. The docs page was 8,857 bytes
 * under its 1,290,000 and the date section of the formats page, with its
 * mentions in the two references and the limits, in both languages, adds
 * 16,557: articles again, no code on its initial path. Same rule, about 5 %.
 * Measured 10/12/2026 (V83): 696,005 / 693,062 / 732,569 / 1,369,560. The wave
 * adds 1,335 bytes to each page, the four sentences of the threshold panel in
 * both languages. The docs page was 3,661 bytes under its 1,365,000 and gains
 * 6,886 more than the others: the paragraph on flagging nothing in the two
 * references, a row of the limits and the bounds of a cut on the formats page.
 * Articles, no code. Same rule, about 5 %.
 *
 * @type {Record<string, number>}
 */
export const BUDGETS = {
  'index.html': 700_000,
  'ml/index.html': 700_000,
  'data/index.html': 740_000,
  'docs/index.html': 1_435_000,
};

/**
 * The JavaScript files a built page names, and their total size.
 *
 * @param {string} dist
 * @param {string} page
 * @returns {{ files: string[]; bytes: number }}
 */
export function initialScripts(dist, page) {
  const html = readFileSync(join(dist, page), 'utf8');
  const files = [...new Set([...html.matchAll(/(?:src|href)="(\/[^"]+\.js)"/g)].map((m) => m[1]))];
  let bytes = 0;
  for (const file of files) bytes += statSync(join(dist, file)).size;
  return { files, bytes };
}

/**
 * One line per page, and whether every page is inside its budget.
 *
 * @param {string} dist
 * @param {Record<string, number>} [budgets]
 * @returns {{ ok: boolean; lines: string[] }}
 */
export function checkBudgets(dist, budgets = BUDGETS) {
  const lines = [];
  let ok = true;
  for (const [page, budget] of Object.entries(budgets)) {
    if (!existsSync(join(dist, page))) {
      ok = false;
      lines.push(`${page}: not built`);
      continue;
    }
    const { files, bytes } = initialScripts(dist, page);
    const inside = bytes <= budget;
    ok &&= inside;
    lines.push(
      `${page}: ${bytes.toLocaleString('en')} bytes in ${files.length} files, budget ${budget.toLocaleString('en')}${inside ? '' : ': OVER'}`,
    );
  }
  return { ok, lines };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { ok, lines } = checkBudgets(process.argv[2] ?? 'dist');
  for (const line of lines) console.log(line);
  if (!ok) {
    console.error(
      'A page loads more JavaScript at start than its budget. Find what joined the initial path; raise the budget only for a reason written next to it.',
    );
    process.exit(1);
  }
}
