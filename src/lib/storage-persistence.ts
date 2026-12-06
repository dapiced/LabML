/**
 * V76: what the browser says of the storage it gives this site.
 *
 * By default that storage is « best effort »: the browser may clear it when
 * the disk fills, without asking. `navigator.storage.persist()` asks for the
 * other kind, which is only cleared by the user. The answer belongs to the
 * browser: measured in the Chromium of the tests, it is « no », at once and
 * without a prompt, because Chromium decides alone from how the site is used
 * (installed, bookmarked, visited often). Firefox asks the user. So the lab
 * asks on a click, never on load, and shows whatever came back.
 *
 * Every call tolerates a browser without the API: `null` means « not said ».
 */
export interface StorageState {
  /** `null` when the browser does not say. */
  persisted: boolean | null;
  /** Bytes this site uses, the application cache included. */
  usage: number | null;
}

function manager(): StorageManager | null {
  return typeof navigator !== 'undefined' && navigator.storage ? navigator.storage : null;
}

export async function readStorageState(): Promise<StorageState> {
  const storage = manager();
  if (!storage) return { persisted: null, usage: null };
  const [persisted, estimate] = await Promise.all([
    typeof storage.persisted === 'function' ? storage.persisted().catch(() => null) : null,
    typeof storage.estimate === 'function' ? storage.estimate().catch(() => null) : null,
  ]);
  return { persisted, usage: estimate?.usage ?? null };
}

/** The browser's answer, or `null` when it cannot be asked. */
export async function requestPersistence(): Promise<boolean | null> {
  const storage = manager();
  if (!storage || typeof storage.persist !== 'function') return null;
  return storage.persist().catch(() => null);
}
