import { describe, expect, it } from 'vitest';

import { buildPathByStructure } from './structure-path';

describe('contents/i18n/structure-path', () => {
  describe('buildPathByStructure', () => {
    it('should fill in the locale placeholder in basePath regardless of the structure', () => {
      expect(
        buildPathByStructure({
          basePath: 'content/{{locale}}/posts',
          path: '2026/hello/index',
          extension: 'md',
          locale: 'fr',
          omitLocale: false,
          structure: 'multiple_folders',
        }),
      ).toBe('content/fr/posts/2026/hello/index.md');

      expect(
        buildPathByStructure({
          basePath: '{{locale}}/posts',
          path: 'hello',
          extension: 'md',
          locale: 'fr',
          omitLocale: false,
          structure: 'multiple_root_folders',
        }),
      ).toBe('fr/posts/hello.md');
    });

    it('should leave out the locale placeholder folder with omitLocale=true', () => {
      expect(
        buildPathByStructure({
          basePath: 'content/{{locale}}/posts',
          path: 'hello',
          extension: 'md',
          locale: 'en',
          omitLocale: true,
          structure: 'multiple_folders',
        }),
      ).toBe('content/posts/hello.md');

      // The leading slash left behind by a bare placeholder is removed by `createEntryPath()`
      expect(
        buildPathByStructure({
          basePath: '{{locale}}',
          path: 'hello',
          extension: 'md',
          locale: 'en',
          omitLocale: true,
          structure: 'multiple_folders',
        }),
      ).toBe('/hello.md');
    });

    it('should handle multiple_folders structure with omitLocale=false', async () => {
      const result = buildPathByStructure({
        basePath: 'content',
        path: 'products',
        extension: 'md',
        locale: 'fr',
        omitLocale: false,
        structure: 'multiple_folders',
      });

      expect(result).toBe('content/fr/products.md');
    });

    it('should handle multiple_folders structure with omitLocale=true', async () => {
      const result = buildPathByStructure({
        basePath: 'content',
        path: 'products',
        extension: 'md',
        locale: 'en',
        omitLocale: true,
        structure: 'multiple_folders',
      });

      expect(result).toBe('content/products.md');
    });

    it('should handle multiple_root_folders structure with omitLocale=false', async () => {
      const result = buildPathByStructure({
        basePath: 'content',
        path: 'settings',
        extension: 'yaml',
        locale: 'fr',
        omitLocale: false,
        structure: 'multiple_root_folders',
      });

      expect(result).toBe('fr/content/settings.yaml');
    });

    it('should handle multiple_root_folders structure with omitLocale=true', async () => {
      const result = buildPathByStructure({
        basePath: 'content',
        path: 'settings',
        extension: 'yaml',
        locale: 'en',
        omitLocale: true,
        structure: 'multiple_root_folders',
      });

      expect(result).toBe('content/settings.yaml');
    });

    it('should handle multiple_files structure with omitLocale=false', async () => {
      const result = buildPathByStructure({
        basePath: 'posts',
        path: 'hello',
        extension: 'md',
        locale: 'fr',
        omitLocale: false,
        structure: 'multiple_files',
      });

      expect(result).toBe('posts/hello.fr.md');
    });

    it('should handle multiple_files structure with omitLocale=true', async () => {
      const result = buildPathByStructure({
        basePath: 'posts',
        path: 'hello',
        extension: 'md',
        locale: 'en',
        omitLocale: true,
        structure: 'multiple_files',
      });

      expect(result).toBe('posts/hello.md');
    });

    it('should handle default structure (single_file)', async () => {
      const result = buildPathByStructure({
        basePath: 'content',
        path: 'about',
        extension: 'md',
        locale: 'en',
        omitLocale: false,
        structure: 'single_file',
      });

      expect(result).toBe('content/about.md');
    });

    it('should handle empty basePath', async () => {
      const result = buildPathByStructure({
        basePath: '',
        path: 'settings',
        extension: 'yaml',
        locale: 'en',
        omitLocale: true,
        structure: 'multiple_folders',
      });

      expect(result).toBe('/settings.yaml');
    });
  });
});
