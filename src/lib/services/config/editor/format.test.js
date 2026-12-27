import { beforeAll, describe, expect, test } from 'vitest';
import { parse } from 'yaml';

import { tomlLibrary } from '$lib/services/contents/file/toml';

import { hasComments, hasYAMLAliases, orderConfigOptions, serializeConfig } from './format';

const YAML_SCHEMA_LINE =
  '# yaml-language-server: $schema=https://unpkg.com/@sveltia/cms/schema/sveltia-cms.json';

const TOML_SCHEMA_LINE = '#:schema https://unpkg.com/@sveltia/cms/schema/sveltia-cms.json';

beforeAll(async () => {
  await tomlLibrary.load();
});

describe('hasYAMLAliases()', () => {
  test('finds an alias or a merge key', () => {
    expect(hasYAMLAliases('a: &x 1\nb: *x\n')).toBe(true);
    expect(hasYAMLAliases('a: &x { c: 1 }\nb:\n  <<: *x\n')).toBe(true);
  });

  test('ignores an anchor alone and a file that can’t be parsed', () => {
    expect(hasYAMLAliases('a: &x 1\n')).toBe(false);
    expect(hasYAMLAliases('a: [\n')).toBe(false);
  });
});

describe('hasComments()', () => {
  test('finds comments in a YAML file', () => {
    expect(hasComments('# Comment\n\na: 1\n', 'application/yaml')).toBe(true);
    expect(hasComments('a: 1 # Comment\n', 'application/yaml')).toBe(true);
    expect(hasComments('a:\n  # Comment\n  b: 1\n', 'application/yaml')).toBe(true);
    expect(hasComments('a:\n  - b # Comment\n', 'application/yaml')).toBe(true);
    expect(hasComments('a: 1\n# Comment\n', 'application/yaml')).toBe(true);
  });

  test('ignores the schema line and a hash in a YAML string', () => {
    expect(hasComments(`${YAML_SCHEMA_LINE}\na: 1\n`, 'application/yaml')).toBe(false);
    expect(hasComments('a: "#1"\nb: c#d\n', 'application/yaml')).toBe(false);
    expect(hasComments('a: [\n', 'text/yaml')).toBe(false);
  });

  test('counts a schema line below the first line as a comment', () => {
    expect(hasComments(`a: 1\n${YAML_SCHEMA_LINE}\n`, 'application/yaml')).toBe(true);
    expect(hasComments(`a = 1\n${TOML_SCHEMA_LINE}\n`, 'application/toml')).toBe(true);
  });

  test('finds comments in a TOML file', () => {
    expect(hasComments('# Comment\na = 1\n', 'application/toml')).toBe(true);
    expect(hasComments('a = "b" # Comment\n', 'application/toml')).toBe(true);
  });

  test('ignores the schema line and a hash in a TOML string', () => {
    expect(
      hasComments(
        `${TOML_SCHEMA_LINE}\na = "#1"\nb = 'c#d'\nc = "say \\"#\\""\n`,
        'application/toml',
      ),
    ).toBe(false);
  });

  test('never finds comments in a JSON file', () => {
    expect(hasComments('{ "a": "# 1" }', 'application/json')).toBe(false);
  });
});

describe('serializeConfig()', () => {
  const config = { backend: { name: 'github' }, collections: [{ name: 'posts' }] };

  test('writes JSON with the indentation of the file', () => {
    expect(
      serializeConfig(config, { type: 'application/json', originalText: '{\n    "a": 1\n}\n' }),
    ).toBe(`${JSON.stringify(config, null, 4)}\n`);
    expect(
      serializeConfig(config, { type: 'application/json', originalText: '{\n\t"a": 1\n}' }),
    ).toBe(JSON.stringify(config, null, '\t'));
    expect(serializeConfig(config, { type: 'application/json', originalText: '{}' })).toBe(
      JSON.stringify(config, null, 2),
    );
  });

  test('writes YAML, keeping the schema line and how lists are indented', () => {
    expect(
      serializeConfig(config, {
        type: 'application/yaml',
        originalText: `${YAML_SCHEMA_LINE}\n# Comment\nbackend:\n  name: github\nlist:\n  - a\n`,
      }),
    ).toBe(`${YAML_SCHEMA_LINE}\nbackend:\n  name: github\ncollections:\n  - name: posts\n`);
    expect(
      serializeConfig(config, {
        type: 'application/yaml',
        originalText: 'collections:\n- name: posts\n',
      }),
    ).toBe('backend:\n  name: github\ncollections:\n- name: posts\n');
  });

  test('keeps the schema line only when it’s the first line', () => {
    expect(
      serializeConfig(
        { a: 1 },
        { type: 'application/yaml', originalText: `a: 1\n${YAML_SCHEMA_LINE}\n` },
      ),
    ).toBe('a: 1\n');
  });

  test('keeps Windows line breaks', () => {
    expect(
      serializeConfig(config, {
        type: 'application/yaml',
        originalText: `${YAML_SCHEMA_LINE}\r\ncollections:\r\n- name: posts\r\n`,
      }),
    ).toBe(
      `${YAML_SCHEMA_LINE}\r\nbackend:\r\n  name: github\r\ncollections:\r\n- name: posts\r\n`,
    );
    expect(
      serializeConfig({ a: 1 }, { type: 'application/json', originalText: '{\r\n  "a": 0\r\n}' }),
    ).toBe('{\r\n  "a": 1\r\n}');
  });

  test('writes a new YAML file with a final newline', () => {
    expect(serializeConfig({ a: 1 }, { type: 'application/yaml', originalText: '' })).toBe(
      'a: 1\n',
    );
  });

  test('doesn’t fold long YAML strings', () => {
    const text = 'word '.repeat(40).trim();

    expect(serializeConfig({ a: text }, { type: 'application/yaml', originalText: '' })).toBe(
      `a: ${text}\n`,
    );
  });

  test('writes TOML, keeping the schema line', () => {
    expect(
      serializeConfig(
        { backend: { name: 'github' } },
        { type: 'application/toml', originalText: `${TOML_SCHEMA_LINE}\n[backend]\n` },
      ),
    ).toBe(`${TOML_SCHEMA_LINE}\n[backend]\nname = "github"\n`);
  });
});

describe('serializeConfig() with companion files', () => {
  test('writes a file read with them back as it was', () => {
    const originalText = [
      'backend:',
      '  name: github',
      'collections:',
      '  - name: application',
      '    folder: content/application',
      "    path: '{{slug}}/index'",
      '    fields:',
      '      - name: title',
      '    companion_files:',
      '      - name: validity',
      '        label: Validity',
      "        path: '{{slug}}/validity'",
      '        extension: yaml',
      '        i18n: false',
      '        field_groups:',
      '          - name: main',
      '            fields:',
      '              - name: note',
      '',
    ].join('\n');

    const text = serializeConfig(parse(originalText), { type: 'application/yaml', originalText });

    // Quoting can differ, as the file is written anew, like with any other option
    expect(parse(text)).toEqual(parse(originalText));
    expect(serializeConfig(parse(text), { type: 'application/yaml', originalText: text })).toBe(
      text,
    );
    expect(text).toContain('    companion_files:\n      - name: validity\n');
  });
});

describe('orderConfigOptions()', () => {
  test('keeps the order of the file, adds new options, and puts the collections last', () => {
    const config = {
      collections: [],
      app_title: 'Acme',
      backend: { name: 'github' },
      singletons: [],
      site_url: 'https://example.com',
    };

    expect(
      Object.keys(orderConfigOptions(config, ['backend', 'app_title', 'collections', 'removed'])),
    ).toEqual(['backend', 'app_title', 'site_url', 'singletons', 'collections']);
    expect(Object.keys(orderConfigOptions({ b: 1, a: 2 }, []))).toEqual(['b', 'a']);
    expect(
      Object.keys(orderConfigOptions({ collection_groups: [], collections: [], a: 1 }, [])),
    ).toEqual(['a', 'collections', 'collection_groups']);
  });
});

describe('serializeConfig() option order', () => {
  test('writes an option added again where it was, and the collections last', () => {
    const originalText = 'backend:\n  name: github\napp_title: Old\ncollections: []\nsite_url: x\n';

    // `app_title` emptied and typed again, which adds it at the end
    const config = {
      backend: { name: 'github' },
      collections: [],
      site_url: 'x',
      app_title: 'New',
    };

    expect(serializeConfig(config, { type: 'application/yaml', originalText })).toBe(
      'backend:\n  name: github\napp_title: New\nsite_url: x\ncollections: []\n',
    );
    // A file that can’t be read keeps the order of the configuration, the collections last
    expect(
      serializeConfig({ collections: [], a: 1 }, { type: 'application/json', originalText: '{' }),
    ).toBe('{\n  "a": 1,\n  "collections": []\n}');
  });
});
