// @vitest-environment happy-dom
import { beforeAll, describe, expect, test } from 'vitest';

import { applyRawConfig } from '$lib/services/config/init';
import { getTestConfig } from '$lib/test/content-check';

import { resolveTarget } from './target';

describe('resolveTarget()', () => {
  beforeAll(async () => {
    const config = getTestConfig([{ name: 'title' }]);

    config.i18n = { structure: 'multiple_files', locales: ['en', 'fr'], default_locale: 'en' };
    config.collections.push({
      name: 'pages',
      i18n: true,
      files: [
        { name: 'about', file: 'about.yml', i18n: true, fields: [{ name: 'title', i18n: true }] },
      ],
    });
    config.singletons = [{ name: 'home', file: 'home.yml', fields: [{ name: 'title' }] }];
    await applyRawConfig(config);
  });

  test('returns the collection, file and locale', () => {
    expect(resolveTarget({ collection: 'posts' })).toMatchObject({
      collectionFile: undefined,
      locale: '_default',
    });
    expect(resolveTarget({ collection: 'pages', file: 'about', locale: 'fr' })).toMatchObject({
      collectionFile: { name: 'about' },
      locale: 'fr',
    });
    expect(resolveTarget({ collection: '_singletons', file: 'home' })).toMatchObject({
      collectionFile: { name: 'home' },
    });
  });

  test.each([
    [{ collection: 'nope' }, 'Unknown collection: "nope"'],
    [{ collection: 'pages', file: 'nope' }, 'Unknown file in the "pages" collection: "nope"'],
    [{ collection: 'posts', file: 'about' }, 'Unknown file in the "posts" collection: "about"'],
    [{ collection: 'pages' }, 'The `file` option is required for the "pages"'],
    [{ collection: '_singletons' }, 'The `file` option is required for the "_singletons"'],
    [
      { collection: 'pages', file: 'about', locale: 'de' },
      'Unknown locale in the "pages" collection: "de"',
    ],
  ])('rejects %o', (args, message) => {
    expect(() => resolveTarget(args)).toThrow(message);
  });
});
