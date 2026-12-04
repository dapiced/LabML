import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BUDGETS, checkBudgets, initialScripts } from '../../scripts/bundle-budget.mjs';

// V72: the budget counts the scripts a built page names, once each, and fails
// by name. The real `dist` is checked after the build, not here.

function site() {
  const dist = mkdtempSync(join(tmpdir(), 'labml-budget-'));
  mkdirSync(join(dist, 'assets'));
  mkdirSync(join(dist, 'ml'));
  writeFileSync(join(dist, 'assets', 'main.js'), 'x'.repeat(1000));
  writeFileSync(join(dist, 'assets', 'page.js'), 'x'.repeat(500));
  writeFileSync(join(dist, 'assets', 'lazy.js'), 'x'.repeat(9000));
  writeFileSync(
    join(dist, 'index.html'),
    '<script type="module" src="/assets/main.js"></script><link rel="modulepreload" href="/assets/page.js"><link rel="modulepreload" href="/assets/main.js"><link rel="stylesheet" href="/assets/app.css">',
  );
  writeFileSync(
    join(dist, 'ml', 'index.html'),
    '<script type="module" src="/assets/main.js"></script>',
  );
  return dist;
}

describe('bundle budget', () => {
  it('counts each script a page names once, and leaves out what it does not name', () => {
    const { files, bytes } = initialScripts(site(), 'index.html');
    expect(files.sort()).toEqual(['/assets/main.js', '/assets/page.js']);
    expect(bytes).toBe(1500);
  });

  it('passes inside the budget and fails over it, naming the page', () => {
    const dist = site();
    expect(checkBudgets(dist, { 'index.html': 1500, 'ml/index.html': 1000 }).ok).toBe(true);
    const over = checkBudgets(dist, { 'index.html': 1499, 'ml/index.html': 1000 });
    expect(over.ok).toBe(false);
    expect(over.lines[0]).toContain('index.html: 1,500 bytes in 2 files, budget 1,499: OVER');
    expect(over.lines[1]).not.toContain('OVER');
  });

  it('fails on a page that was not built', () => {
    const result = checkBudgets(site(), { 'docs/index.html': 10 });
    expect(result.ok).toBe(false);
    expect(result.lines).toEqual(['docs/index.html: not built']);
  });

  it('keeps a budget for the four entry pages', () => {
    expect(Object.keys(BUDGETS)).toEqual([
      'index.html',
      'ml/index.html',
      'data/index.html',
      'docs/index.html',
    ]);
    for (const budget of Object.values(BUDGETS)) expect(budget).toBeGreaterThan(100_000);
  });
});
