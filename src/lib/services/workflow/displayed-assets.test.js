import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getAssetReferences } from '$lib/services/assets/references';
import {
  getDisplayedAssetPaths,
  getPublishableAssetPaths,
} from '$lib/services/workflow/displayed-assets';

vi.mock('$lib/services/assets/references', () => ({ getAssetReferences: vi.fn() }));

describe('workflow/displayed-assets', () => {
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
