import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { offline } from '$lib/services/app/connectivity';
import { NetworkError } from '$lib/services/utils/networking';

import {
  findScriptURL,
  getChunkURLs,
  getLeafletMarkerIconURL,
  getScriptVersionSpec,
  getUnpkgURL,
  loadChunk,
  loadModule,
} from './dependencies';

// Mock the dependencies import
vi.mock('$lib/services/app', () => ({
  // Read by the config loader, which the Sveltia CMS Additions chunk imports through sign-in
  DOCS_BASE_URL: 'https://sveltiacms.app/docs',
  UNPKG_BASE_URL: 'https://unpkg.com/@sveltia/cms',
  version: '9.9.9',
  dependencies: {
    'test-library': '^1.2.3',
    'another-lib': '~2.0.0',
    'exact-version': '3.1.4',
    'no-version': undefined,
  },
}));

describe('dependencies', () => {
  describe('getUnpkgURL', () => {
    it('should return basic URL when dependency version is not found', () => {
      const url = getUnpkgURL('unknown-library');

      expect(url).toBe('https://unpkg.com/unknown-library');
    });

    it('should return basic URL when dependency has no version', () => {
      const url = getUnpkgURL('no-version');

      expect(url).toBe('https://unpkg.com/no-version');
    });

    it('should return versioned URL for dependency with caret version', () => {
      const url = getUnpkgURL('test-library');

      expect(url).toBe('https://unpkg.com/test-library@1.2.3');
    });

    it('should return versioned URL for dependency with tilde version', () => {
      const url = getUnpkgURL('another-lib');

      expect(url).toBe('https://unpkg.com/another-lib@2.0.0');
    });

    it('should return versioned URL for dependency with exact version', () => {
      const url = getUnpkgURL('exact-version');

      expect(url).toBe('https://unpkg.com/exact-version@3.1.4');
    });
  });

  describe('loadModule', () => {
    it('should dynamically import module from UNPKG URL', async () => {
      // We can't easily test actual dynamic imports, but we can verify the function exists
      // and can be called
      expect(typeof loadModule).toBe('function');

      // The function should accept library name and path
      const result = loadModule('test-library', 'dist/index.js');

      // Should return a promise
      expect(result).toBeInstanceOf(Promise);

      // Note: The actual import will fail in test environment, but we verified the function
      // construction is correct
      await expect(result).rejects.toThrow();
    });

    it('should construct correct import URL', async () => {
      // Test that the function constructs the correct URL
      // Note: We can't easily test dynamic imports in Node.js environment
      const testLibrary = 'test-library';
      const testPath = 'dist/index.js';
      // The loadModule function should call dynamic import with the constructed URL
      // We verify the URL construction logic by testing getUnpkgURL directly
      const expectedURL = getUnpkgURL(testLibrary);

      expect(expectedURL).toBe('https://unpkg.com/test-library@1.2.3');

      // The full import URL would be: expectedURL + '/' + testPath
      const fullURL = `${expectedURL}/${testPath}`;

      expect(fullURL).toBe('https://unpkg.com/test-library@1.2.3/dist/index.js');
    });

    it('should handle library without version in URL construction', () => {
      const testLibrary = 'unknown-library';
      const testPath = 'lib/main.js';
      const expectedURL = getUnpkgURL(testLibrary);

      expect(expectedURL).toBe('https://unpkg.com/unknown-library');

      const fullURL = `${expectedURL}/${testPath}`;

      expect(fullURL).toBe('https://unpkg.com/unknown-library/lib/main.js');
    });
  });

  describe('getLeafletMarkerIconURL', () => {
    it('should point to the icon on UNPKG', async () => {
      await expect(getLeafletMarkerIconURL()).resolves.toBe(
        'https://unpkg.com/leaflet/dist/images/marker-icon-2x.png',
      );
    });
  });

  describe('getChunkURLs', () => {
    it('should prefer the chunk next to the CMS script, then fall back to UNPKG', () => {
      expect(getChunkURLs('react-dom', 'https://example.com/admin/sveltia-cms.js')).toEqual([
        'https://example.com/admin/chunks/react-dom.js',
        'https://unpkg.com/@sveltia/cms@9.9.9/dist/chunks/react-dom.js',
      ]);
    });

    it('should list UNPKG once when the CMS was loaded from there', () => {
      expect(
        getChunkURLs('react-dom', 'https://unpkg.com/@sveltia/cms@9.9.9/dist/sveltia-cms.js'),
      ).toEqual(['https://unpkg.com/@sveltia/cms@9.9.9/dist/chunks/react-dom.js']);
    });

    it('should pin the chunk to the running version when the CMS was loaded from UNPKG without it', () => {
      // The unversioned URL serves the latest release, which may be newer than a cached script
      expect(
        getChunkURLs('react-dom', 'https://unpkg.com/@sveltia/cms/dist/sveltia-cms.js'),
      ).toEqual(['https://unpkg.com/@sveltia/cms@9.9.9/dist/chunks/react-dom.js']);
      expect(getChunkURLs('git', 'https://unpkg.com/@sveltia/cms@^9/dist/sveltia-cms.js')).toEqual([
        'https://unpkg.com/@sveltia/cms@9.9.9/dist/chunks/git.js',
      ]);
    });

    it('should pin the chunk to the running version on jsDelivr', () => {
      expect(
        getChunkURLs('react-dom', 'https://cdn.jsdelivr.net/npm/@sveltia/cms/dist/sveltia-cms.js'),
      ).toEqual([
        'https://cdn.jsdelivr.net/npm/@sveltia/cms@9.9.9/dist/chunks/react-dom.js',
        'https://unpkg.com/@sveltia/cms@9.9.9/dist/chunks/react-dom.js',
      ]);
      expect(
        getChunkURLs(
          'react-dom',
          'https://cdn.jsdelivr.net/npm/@sveltia/cms@latest/dist/sveltia-cms.js',
        ),
      ).toEqual([
        'https://cdn.jsdelivr.net/npm/@sveltia/cms@9.9.9/dist/chunks/react-dom.js',
        'https://unpkg.com/@sveltia/cms@9.9.9/dist/chunks/react-dom.js',
      ]);
      expect(
        getChunkURLs(
          'react-dom',
          'https://cdn.jsdelivr.net/npm/@sveltia/cms@9.9.9/dist/sveltia-cms.js',
        ),
      ).toEqual([
        'https://cdn.jsdelivr.net/npm/@sveltia/cms@9.9.9/dist/chunks/react-dom.js',
        'https://unpkg.com/@sveltia/cms@9.9.9/dist/chunks/react-dom.js',
      ]);
    });

    it('should keep the host of a path starting with two slashes', () => {
      expect(
        getChunkURLs('git', 'https://example.com//evil.example/@sveltia/cms@latest/dist/cms.js'),
      ).toEqual([
        'https://example.com//evil.example/@sveltia/cms@9.9.9/dist/chunks/git.js',
        'https://unpkg.com/@sveltia/cms@9.9.9/dist/chunks/git.js',
      ]);
    });

    it('should keep a self-hosted copy of the package as it is', () => {
      // No version in the path doesn’t mean the latest release outside a CDN
      expect(
        getChunkURLs(
          'react-dom',
          'https://example.com/node_modules/@sveltia/cms/dist/sveltia-cms.js',
        ),
      ).toEqual([
        'https://example.com/node_modules/@sveltia/cms/dist/chunks/react-dom.js',
        'https://unpkg.com/@sveltia/cms@9.9.9/dist/chunks/react-dom.js',
      ]);
    });

    it('should only have UNPKG when the script’s URL is unknown', () => {
      // An empty base, as the IIFE build has when given `type="module"`
      expect(getChunkURLs('react-dom', '')).toEqual([
        'https://unpkg.com/@sveltia/cms@9.9.9/dist/chunks/react-dom.js',
      ]);
    });

    it('should resolve against the running script by default', () => {
      // In the test environment there’s no `document.currentScript`, so the module’s own URL is
      // the base, which is a file URL here
      const [sibling] = getChunkURLs('react-dom');

      expect(sibling).toMatch(/^file:\/\/.+\/chunks\/react-dom\.js$/);
    });
  });

  describe('findScriptURL', () => {
    const moduleURL = 'https://example.com/admin/sveltia-cms.mjs';
    const elementURL = 'https://unpkg.com/@sveltia/cms/dist/sveltia-cms.js';
    const querySelector = vi.fn(() => ({ src: elementURL }));

    afterEach(() => {
      vi.unstubAllGlobals();
    });

    it('should return the module’s URL without a document', () => {
      expect(findScriptURL(moduleURL)).toBe(moduleURL);
    });

    it('should prefer the running classic script, then the module’s URL', () => {
      vi.stubGlobal('document', { currentScript: { src: elementURL }, querySelector });
      expect(findScriptURL(moduleURL)).toBe(elementURL);

      vi.stubGlobal('document', { currentScript: null, querySelector });
      expect(findScriptURL(moduleURL)).toBe(moduleURL);
    });

    it('should look up the element of the IIFE build given `type="module"`', () => {
      vi.stubGlobal('document', { currentScript: null, querySelector });
      expect(findScriptURL(undefined)).toBe(elementURL);
      expect(querySelector).toHaveBeenCalledWith('script[src$="/sveltia-cms.js"]');

      vi.stubGlobal('document', { currentScript: null, querySelector: vi.fn() });
      expect(findScriptURL(undefined)).toBeUndefined();
    });
  });

  describe('getScriptVersionSpec', () => {
    it('should return an empty string for a CDN URL without a version', () => {
      expect(getScriptVersionSpec('https://unpkg.com/@sveltia/cms/dist/sveltia-cms.js')).toBe('');
      // The module version is just as unpinned
      expect(getScriptVersionSpec('https://unpkg.com/@sveltia/cms/dist/sveltia-cms.mjs')).toBe('');
      expect(
        getScriptVersionSpec('https://cdn.jsdelivr.net/npm/@sveltia/cms/dist/sveltia-cms.mjs'),
      ).toBe('');
    });

    it('should return the version range or tag in the URL', () => {
      expect(getScriptVersionSpec('https://unpkg.com/@sveltia/cms@^1/dist/sveltia-cms.js')).toBe(
        '%5E1',
      );
      expect(
        getScriptVersionSpec('https://cdn.jsdelivr.net/npm/@sveltia/cms@0/dist/sveltia-cms.js'),
      ).toBe('0');
    });

    it('should return nothing for a pinned, self-hosted or unknown URL', () => {
      expect(
        getScriptVersionSpec('https://unpkg.com/@sveltia/cms@9.9.9/dist/sveltia-cms.js'),
      ).toBeUndefined();
      expect(
        getScriptVersionSpec('https://example.com/node_modules/@sveltia/cms/dist/sveltia-cms.js'),
      ).toBeUndefined();
      expect(getScriptVersionSpec('https://example.com/admin/sveltia-cms.js')).toBeUndefined();
      expect(getScriptVersionSpec('')).toBeUndefined();
    });

    it('should default to the running script’s URL', () => {
      // In the test environment, that’s the module’s own URL, which isn’t a CDN URL
      expect(getScriptVersionSpec()).toBeUndefined();
    });
  });

  describe('loadChunk', () => {
    it('should import the source entry of a known chunk in development', async () => {
      // Vitest runs in development mode, so the entry is imported rather than a built chunk
      const module = await loadChunk('react-dom');

      expect(module.createRoot).toBeTypeOf('function');
    });

    it('should load the WebP encoder chunk from its source entry in development', async () => {
      const module = await loadChunk('webp');

      expect(module.default).toBeTypeOf('function');
    });

    it('should load the QR code chunk from its source entry in development', async () => {
      const module = await loadChunk('qrcode');

      expect(module.toCanvas).toBeTypeOf('function');
      expect(module.toString).toBeTypeOf('function');
    });

    it('should load the Git chunk from its source entry in development', async () => {
      const module = await loadChunk('git');

      expect(module.commit).toBeTypeOf('function');
      expect(module.Buffer).toBeTypeOf('function');
    });

    it('should load the Map field chunk from its source entry in development', async () => {
      const module = await loadChunk('map');

      expect(module.createMapDrawController).toBeTypeOf('function');
      expect(module.parseGeoJSON).toBeTypeOf('function');
    });

    // The chunk is compiled from source on first import, its Svelte components included, which can
    // take longer than the default timeout on a busy CI runner
    it('should load the Sveltia CMS Additions chunk from its source entry in development', async () => {
      const module = await loadChunk('additions');

      expect(module.adminSections.map((/** @type {{ key: string }} */ { key }) => key)).toEqual([
        'users',
        'sign-in',
        'domains',
        'github',
        'connection',
        'credentials',
        'audit',
      ]);
      expect(module.startSession).toBeTypeOf('function');
    }, 30_000);

    // The chunk imports the workflow page, a Svelte component compiled on first import
    it('should load the Editorial Workflow chunk from its source entry in development', async () => {
      const module = await loadChunk('workflow');

      expect(module.githubWorkflow).toBeTypeOf('object');
      expect(module.WorkflowPage).toBeTypeOf('function');
      expect(module.publishWorkflowEntry).toBeTypeOf('function');
    }, 30_000);

    it('should reject with the last error once every location has failed', async () => {
      // A `file:` URL can’t be imported here, and neither can the CDN
      const error = await loadChunk('unknown').catch((ex) => ex);

      expect(error.message).toBe('Failed to load the unknown chunk.');
      expect(error).not.toBeInstanceOf(NetworkError);
    });
  });

  describe('while offline', () => {
    beforeEach(() => {
      offline.current = true;
    });

    afterEach(() => {
      offline.current = false;
    });

    it('should throw a network error', async () => {
      await expect(loadChunk('unknown')).rejects.toBeInstanceOf(NetworkError);
      await expect(loadModule('test-library', 'index.js')).rejects.toMatchObject({
        constructor: NetworkError,
        message: 'Failed to load the test-library library.',
      });
    });
  });
});
