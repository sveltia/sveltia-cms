import { beforeEach, describe, expect, test } from 'vitest';

import {
  addConfigFileSource,
  configSource,
  getSingleConfigFileSource,
  resetConfigSource,
} from './source';

const FILE = { url: 'https://example.com/admin/config.yml', type: 'application/yaml', text: '' };

describe('config source', () => {
  beforeEach(() => {
    resetConfigSource();
  });

  test('resetConfigSource() forgets the files and records a manual config', () => {
    addConfigFileSource(FILE);
    resetConfigSource({ manual: true });

    expect(configSource).toEqual({ files: [], manual: true });
  });

  test('getSingleConfigFileSource() returns the only file', () => {
    addConfigFileSource(FILE);

    expect(getSingleConfigFileSource()).toBe(FILE);
  });

  test('getSingleConfigFileSource() returns nothing for several files or a manual config', () => {
    expect(getSingleConfigFileSource()).toBeUndefined();

    addConfigFileSource(FILE);
    addConfigFileSource({ ...FILE, url: 'https://example.com/admin/more.yml' });

    expect(getSingleConfigFileSource()).toBeUndefined();

    resetConfigSource({ manual: true });
    addConfigFileSource(FILE);

    expect(getSingleConfigFileSource()).toBeUndefined();
  });
});
