// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readStorageState, requestPersistence } from '@/lib/storage-persistence';

function withStorage(storage: unknown) {
  Object.defineProperty(navigator, 'storage', { value: storage, configurable: true });
}

describe('what the browser says of its storage (V76)', () => {
  afterEach(() => withStorage(undefined));

  it('says nothing where the browser has no storage manager', async () => {
    withStorage(undefined);
    expect(await readStorageState()).toEqual({ persisted: null, usage: null });
    expect(await requestPersistence()).toBeNull();
  });

  it('reads the state and the usage', async () => {
    withStorage({
      persisted: () => Promise.resolve(false),
      estimate: () => Promise.resolve({ usage: 9_000, quota: 1e9 }),
    });
    expect(await readStorageState()).toEqual({ persisted: false, usage: 9_000 });
  });

  it('tolerates a manager with half the API, and one that throws', async () => {
    withStorage({ persisted: () => Promise.reject(new Error('blocked')) });
    expect(await readStorageState()).toEqual({ persisted: null, usage: null });
    expect(await requestPersistence()).toBeNull();
    withStorage({ persist: () => Promise.reject(new Error('blocked')) });
    expect(await requestPersistence()).toBeNull();
  });

  it('returns the answer of the browser, whichever it is', async () => {
    const persist = vi.fn().mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    withStorage({ persist });
    expect(await requestPersistence()).toBe(true);
    expect(await requestPersistence()).toBe(false);
    expect(persist).toHaveBeenCalledTimes(2);
  });
});
