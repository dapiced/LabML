/**
 * V81: `xlsx` is the one dependency Dependabot cannot watch. SheetJS left the
 * npm registry, so the package is pinned to a tarball on the publisher's own
 * host, and a new release changes nothing here: no pull request, no alert.
 *
 * This script is the alert. It reads the pinned version from `package.json`,
 * asks the publisher which version is the latest, and exits non-zero when the
 * two differ. It never updates anything: moving the pin is a human decision,
 * made after reading the release notes and running the spreadsheet tests.
 *
 * It runs on a weekly schedule (`.github/workflows/xlsx-watch.yml`), outside
 * the main CI: a pull request must not turn red because a third party
 * published.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { fetchWithRetry } from './fetch-retry.mjs';

/** The publisher's own description of its latest release. */
export const LATEST_URL = 'https://cdn.sheetjs.com/xlsx-latest/package/package.json';

const PIN = /^https:\/\/cdn\.sheetjs\.com\/xlsx-(\d+\.\d+\.\d+)\/xlsx-\1\.tgz$/;

/**
 * The version a tarball URL pins, or an error that says what was expected.
 * The folder and the file name must agree: a URL where they differ is a typo.
 * @param {string | undefined} specifier the `xlsx` entry of `dependencies`
 */
export function pinnedVersion(specifier) {
  const match = PIN.exec(specifier ?? '');
  if (!match) throw new Error(`xlsx-pin-unreadable: ${String(specifier)}`);
  return match[1];
}

/**
 * Compare two `major.minor.patch` versions: negative when `a` is older, zero
 * when equal, positive when newer. Numeric, so 0.20.10 is newer than 0.20.9.
 * @param {string} a
 * @param {string} b
 */
export function compareVersions(a, b) {
  const parts = (version) => {
    const fields = version.split('.').map(Number);
    if (fields.length !== 3 || fields.some((n) => !Number.isInteger(n) || n < 0)) {
      throw new Error(`xlsx-version-unreadable: ${version}`);
    }
    return fields;
  };
  const [left, right] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i++) if (left[i] !== right[i]) return left[i] - right[i];
  return 0;
}

/**
 * The verdict, as data: the script prints it and the test reads it.
 * A pin NEWER than what the publisher lists is reported too. It cannot happen
 * by itself, so it means the list was misread or the pin mistyped.
 * @param {string} pinned
 * @param {string} latest
 */
export function verdict(pinned, latest) {
  const order = compareVersions(pinned, latest);
  if (order === 0) return { ok: true, message: `xlsx ${pinned} is the latest published.` };
  if (order < 0) {
    return {
      ok: false,
      message:
        `xlsx ${latest} is published, ${pinned} is pinned. Read the release notes, then ` +
        `move the tarball URL in package.json and run the spreadsheet tests.`,
    };
  }
  return {
    ok: false,
    message: `xlsx ${pinned} is pinned but the publisher lists ${latest} as latest: check both.`,
  };
}

async function main() {
  const manifest = JSON.parse(readFileSync('package.json', 'utf8'));
  const pinned = pinnedVersion(manifest.dependencies?.xlsx);
  const response = await fetchWithRetry(LATEST_URL, {}, { attempts: 4 });
  if (!response.ok) throw new Error(`xlsx-list-unreachable: HTTP ${response.status}`);
  const latest = String((await response.json()).version);
  const result = verdict(pinned, latest);
  console.log(result.message);
  if (!result.ok) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(String(error?.message ?? error));
    process.exitCode = 1;
  });
}
