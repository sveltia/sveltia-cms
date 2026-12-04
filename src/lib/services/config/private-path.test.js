import { describe, expect, test } from 'vitest';

import { getPrivateConfigFile, parsePrivateConfigPath } from '$lib/services/config/private-path';

describe('config/private-path', () => {
  describe('parsePrivateConfigPath', () => {
    test.each([
      ['.sveltia/config.yml', '.sveltia/config.yml', 'application/yaml'],
      ['config.yaml', 'config.yaml', 'application/yaml'],
      ['cms/config.toml', 'cms/config.toml', 'application/toml'],
      ['cms/config.json', 'cms/config.json', 'application/json'],
      ['./cms/config.YML', 'cms/config.YML', 'application/yaml'],
      ['  cms/config.yml  ', 'cms/config.yml', 'application/yaml'],
    ])('accepts %j', (input, path, type) => {
      expect(parsePrivateConfigPath(input)).toEqual({ path, type });
    });

    test.each([
      '',
      '/cms/config.yml',
      '../config.yml',
      'cms/../../config.yml',
      'cms/./config.yml',
      'cms//config.yml',
      'cms/',
      'cms\\config.yml',
      'cms/config',
      'cms/config.txt',
      'cms/config.constructor',
      'cms/.yml',
      'yml',
    ])('rejects %j', (input) => {
      expect(parsePrivateConfigPath(input)).toBeUndefined();
    });
  });

  describe('getPrivateConfigFile', () => {
    test('returns the file the backend option points to', () => {
      expect(
        getPrivateConfigFile({ backend: { name: 'github', private_config: 'cms/config.yml' } }),
      ).toEqual({ path: 'cms/config.yml', type: 'application/yaml' });
    });

    test.each([
      undefined,
      {},
      { backend: { name: 'github' } },
      { backend: { name: 'github', private_config: 1 } },
      { backend: { name: 'github', private_config: '../config.yml' } },
    ])('returns nothing for %j', (config) => {
      expect(getPrivateConfigFile(config)).toBeUndefined();
    });
  });
});
