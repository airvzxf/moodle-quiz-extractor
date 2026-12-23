import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readPreference, savePreference } from '@/i18n/preference';

let disk: Record<string, unknown>;
const local = {
  get: vi.fn(async (key: string) => (key in disk ? { [key]: disk[key] } : {})),
  set: vi.fn(async (items: Record<string, unknown>) => void Object.assign(disk, items)),
  remove: vi.fn(async (key: string) => void delete disk[key]),
};

beforeEach(() => {
  disk = {};
  vi.clearAllMocks();
  // Only `local`: touching any other storage would throw.
  vi.stubGlobal('browser', { storage: { local } });
});
afterEach(() => vi.unstubAllGlobals());

describe('preference of language', () => {
  it('without anything saved it is automatic', async () => {
    expect(await readPreference()).toBeNull();
    expect(local.get).toHaveBeenCalledWith('language');
  });

  it.each(['en', 'es'] as const)('saves and reads "%s", and nothing else', async (choice) => {
    await savePreference(choice);
    expect(disk).toEqual({ language: choice });
    expect(await readPreference()).toBe(choice);
  });

  it('back to automatic erases the key instead of saving a value', async () => {
    await savePreference('es');
    await savePreference(null);
    expect(disk).toEqual({});
    expect(local.set).toHaveBeenCalledTimes(1);
    expect(await readPreference()).toBeNull();
  });

  it.each(['auto', 'fr', 'ES', '', 1, null, { es: true }])('a saved value that is not a language counts as automatic (%j)', async (value) => {
    disk = { language: value };
    expect(await readPreference()).toBeNull();
  });

  it('if the storage rejects or is not there, it reads automatic and saving does not throw', async () => {
    for (const method of Object.values(local)) method.mockRejectedValueOnce(new Error('disk'));
    expect(await readPreference()).toBeNull();
    await expect(savePreference('es')).resolves.toBeUndefined();
    await expect(savePreference(null)).resolves.toBeUndefined();

    vi.stubGlobal('browser', { storage: {} });
    expect(await readPreference()).toBeNull();
    await expect(savePreference('es')).resolves.toBeUndefined();
  });
});
