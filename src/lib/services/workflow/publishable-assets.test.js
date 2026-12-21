import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getAssetReferences } from '$lib/services/assets/references';
import {
  getDisplayedAssetPaths,
  getPublishableAssetPaths,
  isSuitableAsset,
  isSVG,
} from '$lib/services/workflow/publishable-assets';

vi.mock('$lib/services/assets/references', () => ({ getAssetReferences: vi.fn() }));

/**
 * Get those of the given file names that suit the given field.
 * @param {object} field Field config.
 * @param {string[]} names File names.
 * @returns {string[]} Suitable ones.
 */
const filter = (field, names) =>
  names.filter((name) => isSuitableAsset(/** @type {any} */ (field), `static/${name}`));

const CODE_FILES = [
  'app.js',
  'APP.JS',
  'app.mjs',
  'index.html',
  'style.css',
  'package.json',
  'feed.xml',
  'module.wasm',
  'netlify.toml',
  'config.yml',
  'requirements.txt',
  'Gemfile',
  'index.php',
  // Served in place of the uncompressed file by a server set up to do so
  'app.js.gz',
  'INDEX.HTML.GZ',
  'style.css.br',
  // Taken for a video by the media type lookup
  'vite.config.ts',
  'vite.config.mts',
  'vite.config.cts',
  'VITE.CONFIG.TS',
];

describe('workflow/publishable-assets', () => {
  describe('isSuitableAsset', () => {
    test('never takes code or configuration for an asset by default', () => {
      ['image', 'file', 'richtext', 'markdown', 'string', undefined].forEach((widget) => {
        expect(filter({ widget }, CODE_FILES)).toEqual([]);
      });
    });

    test('takes an image for an Image field', () => {
      expect(
        filter({ widget: 'image' }, ['a.png', 'b.JPG', 'c.webp', 'd.heic', 'e.mp4', 'f.pdf']),
      ).toEqual(['a.png', 'b.JPG', 'c.webp', 'd.heic']);
    });

    test('takes an SVG image, which can carry a script, only when `accept` names it', () => {
      const names = ['a.svg', 'B.SVG', 'c.svgz'];

      ['image', 'file', 'richtext', 'markdown', 'string', undefined].forEach((widget) => {
        expect(filter({ widget }, names)).toEqual([]);
        expect(filter({ widget, accept: 'image/*' }, names)).toEqual([]);
      });

      expect(filter({ widget: 'image', accept: '.svg, .png' }, [...names, 'd.png'])).toEqual([
        'a.svg',
        'B.SVG',
        'd.png',
      ]);
      expect(filter({ widget: 'file', accept: 'image/svg+xml' }, names)).toEqual(names);
      // Only a File or Image field has the option
      expect(filter({ widget: 'richtext', accept: '.svg' }, names)).toEqual([]);
    });

    test('takes a media file for a rich text field', () => {
      const names = ['a.png', 'b.mp4', 'c.mp3', 'd.pdf', 'e.zip'];

      expect(filter({ widget: 'richtext' }, names)).toEqual(['a.png', 'b.mp4', 'c.mp3']);
      expect(filter({ widget: 'markdown' }, names)).toEqual(['a.png', 'b.mp4', 'c.mp3']);
    });

    test('takes a document or an archive as well for a File field', () => {
      const names = ['a.png', 'b.mp4', 'c.pdf', 'd.DOCX', 'e.zip', 'f.epub', 'g.tar.gz'];

      expect(filter({ widget: 'file' }, names)).toEqual(names);
    });

    test('takes what the `accept` option names', () => {
      expect(
        filter({ widget: 'file', accept: '.json, model/stl' }, ['a.json', 'b.stl', 'c.js']),
      ).toEqual(['a.json', 'b.stl']);
      expect(filter({ widget: 'file', accept: '.ts' }, ['a.ts', 'b.js'])).toEqual(['a.ts']);
      // Only a File or Image field has the option
      expect(filter({ widget: 'richtext', accept: '.js' }, ['a.js'])).toEqual([]);
    });

    test('doesn’t take a wildcard for an explicit permission', () => {
      ['*', '*/*', 'text/*, application/*', 'video/*', '', ' , ', null].forEach((accept) => {
        expect(filter({ widget: 'file', accept }, CODE_FILES)).toEqual([]);
      });
      // A wildcard along with an extension doesn’t add anything to it either
      expect(filter({ widget: 'file', accept: '*/*,.json' }, ['a.js', 'b.json'])).toEqual([
        'b.json',
      ]);
    });
  });

  describe('getPublishableAssetPaths', () => {
    const entry = /** @type {any} */ ({ id: 'hello' });
    const companion = /** @type {any} */ ({ id: 'author' });

    beforeEach(() => {
      vi.mocked(getAssetReferences).mockResolvedValue([]);
    });

    test('looks nothing up without paths', async () => {
      expect(await getPublishableAssetPaths(entry, [], [])).toEqual(new Set());
      expect(getAssetReferences).not.toHaveBeenCalled();
    });

    test('keeps the files displayed in a field their type suits', async () => {
      vi.mocked(getAssetReferences).mockResolvedValue(
        /** @type {any} */ ([
          { targetIndexes: [0, 1], fieldConfig: { widget: 'richtext' } },
          { targetIndexes: [2], fieldConfig: { widget: 'image' } },
          // The same file can be used in a field it suits and in one it doesn’t
          { targetIndexes: [2], fieldConfig: { widget: 'file' } },
        ]),
      );

      expect(
        await getPublishableAssetPaths(
          entry,
          [/** @type {any} */ ({ entry: companion })],
          ['static/a.png', 'static/app.js', 'static/b.pdf', 'static/unused.png'],
        ),
      ).toEqual(new Set(['static/a.png', 'static/b.pdf']));
      expect(getAssetReferences).toHaveBeenCalledWith(
        [
          { asset: { path: 'static/a.png' } },
          { asset: { path: 'static/app.js' } },
          { asset: { path: 'static/b.pdf' } },
          { asset: { path: 'static/unused.png' } },
        ],
        { entries: [entry, companion], displayedOnly: true },
      );
    });

    test('keeps an SVG image used in an Image field out unless `accept` names it', async () => {
      const paths = ['static/images/logo.svg'];

      vi.mocked(getAssetReferences).mockResolvedValue(
        /** @type {any} */ ([{ targetIndexes: [0], fieldConfig: { widget: 'image' } }]),
      );
      expect(await getPublishableAssetPaths(entry, [], paths)).toEqual(new Set());

      vi.mocked(getAssetReferences).mockResolvedValue(
        /** @type {any} */ ([
          { targetIndexes: [0], fieldConfig: { widget: 'image', accept: '.svg' } },
        ]),
      );
      expect(await getPublishableAssetPaths(entry, [], paths)).toEqual(new Set(paths));
    });
  });

  describe('isSVG', () => {
    test('tells an SVG image by its extension', () => {
      expect(['a.svg', 'B.SVG', 'c.svgz', 'd.png', 'svg', 'e.svg.png'].filter(isSVG)).toEqual([
        'a.svg',
        'B.SVG',
        'c.svgz',
      ]);
    });
  });

  describe('getDisplayedAssetPaths', () => {
    const entry = /** @type {any} */ ({ id: 'hello' });
    const companion = /** @type {any} */ ({ id: 'author' });

    test('finds the files displayed in any field by default', async () => {
      vi.mocked(getAssetReferences).mockResolvedValue(
        /** @type {any} */ ([
          { targetIndexes: [0], fieldConfig: { widget: 'image' } },
          { targetIndexes: [1], fieldConfig: { widget: 'string' } },
        ]),
      );

      expect(
        await getDisplayedAssetPaths(
          entry,
          [/** @type {any} */ ({ entry: companion })],
          ['static/a.svg', 'src/app.js', 'static/unused.svg'],
        ),
      ).toEqual(new Set(['static/a.svg', 'src/app.js']));
      expect(getAssetReferences).toHaveBeenCalledWith(
        [
          { asset: { path: 'static/a.svg' } },
          { asset: { path: 'src/app.js' } },
          { asset: { path: 'static/unused.svg' } },
        ],
        { entries: [entry, companion], displayedOnly: true },
      );
    });
  });
});
