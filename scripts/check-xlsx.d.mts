export const LATEST_URL: string;
export function pinnedVersion(specifier: string | undefined): string;
export function compareVersions(a: string, b: string): number;
export function verdict(pinned: string, latest: string): { ok: boolean; message: string };
