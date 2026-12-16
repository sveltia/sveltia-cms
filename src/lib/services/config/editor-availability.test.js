import { beforeEach, describe, expect, test, vi } from 'vitest';

import { locateConfigFile } from '$lib/services/config/locator';
import { addConfigFileSource, resetConfigSource } from '$lib/services/config/source';

import { checkLocalConfigFile, hasLocalConfigFile } from './editor-availability';

vi.mock('$lib/services/config/locator', () => ({
  locateConfigFile: vi.fn(),
}));

const SOURCE = {
  url: 'http://localhost:4321/admin/config.json',
  type: 'application/json',
  text: '{}',
};

const FILE = { path: 'public/admin/config.json', text: '{}', matched: true };
const local = /** @type {any} */ ({ name: 'local', fetchFileText: vi.fn() });

describe('checkLocalConfigFile()', () => {
  beforeEach(() => {
    hasLocalConfigFile.current = false;
    resetConfigSource();
    addConfigFileSource(SOURCE);
    vi.mocked(locateConfigFile).mockResolvedValue(FILE);
  });

  test('finds the file', async () => {
    await checkLocalConfigFile(local);

    expect(hasLocalConfigFile.current).toBe(true);
    expect(locateConfigFile).toHaveBeenCalledWith({
      source: SOURCE,
      fetchFileText: local.fetchFileText,
    });
  });

  test('reports a generated configuration, which is in no file', async () => {
    hasLocalConfigFile.current = true;
    vi.mocked(locateConfigFile).mockResolvedValue(undefined);
    await checkLocalConfigFile(local);

    expect(hasLocalConfigFile.current).toBe(false);
  });

  test('reports a configuration only given with `CMS.init()`', async () => {
    hasLocalConfigFile.current = true;
    resetConfigSource({ manual: true });
    await checkLocalConfigFile(local);

    expect(hasLocalConfigFile.current).toBe(false);
    expect(locateConfigFile).not.toHaveBeenCalled();
  });

  test('ignores a file with another content, unless it was used before', async () => {
    vi.mocked(locateConfigFile).mockResolvedValue({ ...FILE, matched: false });
    await checkLocalConfigFile(local);
    expect(hasLocalConfigFile.current).toBe(false);

    vi.mocked(locateConfigFile).mockResolvedValue({ ...FILE, matched: false, remembered: true });
    await checkLocalConfigFile(local);
    expect(hasLocalConfigFile.current).toBe(true);
  });

  test('takes several files, or a file along with `CMS.init()`, as they are', async () => {
    addConfigFileSource({ ...SOURCE, url: 'http://localhost:4321/admin/more.json' });
    await checkLocalConfigFile(local);
    expect(hasLocalConfigFile.current).toBe(true);

    hasLocalConfigFile.current = false;
    resetConfigSource({ manual: true });
    addConfigFileSource(SOURCE);
    await checkLocalConfigFile(local);
    expect(hasLocalConfigFile.current).toBe(true);
    expect(locateConfigFile).not.toHaveBeenCalled();
  });

  test('drops the result once the user has signed out', async () => {
    await checkLocalConfigFile(local, { isStale: vi.fn(() => true) });

    expect(locateConfigFile).toHaveBeenCalled();
    expect(hasLocalConfigFile.current).toBe(false);
  });

  test('reads nothing with another backend', async () => {
    hasLocalConfigFile.current = true;
    await checkLocalConfigFile({ ...local, name: 'github' });

    expect(hasLocalConfigFile.current).toBe(false);
    expect(locateConfigFile).not.toHaveBeenCalled();
  });
});
