import { describe, expect, test } from 'vitest';

import { isSuitableAsset, isSVG } from '$lib/services/workflow/publishable-assets';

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

    test('takes a video for a Video field', () => {
      expect(filter({ widget: 'video' }, ['a.mp4', 'b.MOV', 'c.webm', 'd.png', 'e.pdf'])).toEqual([
        'a.mp4',
        'b.MOV',
        'c.webm',
      ]);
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

  describe('isSVG', () => {
    test('tells an SVG image by its extension', () => {
      expect(['a.svg', 'B.SVG', 'c.svgz', 'd.png', 'svg', 'e.svg.png'].filter(isSVG)).toEqual([
        'a.svg',
        'B.SVG',
        'c.svgz',
      ]);
    });
  });
});
