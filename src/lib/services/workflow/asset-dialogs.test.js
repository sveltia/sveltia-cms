import { describe, expect, test, vi } from 'vitest';

import { getAssetChangeLabel, getAssetRequestDialogStrings } from './asset-dialogs.js';

vi.mock('@sveltia/i18n', async () =>
  (await import('$lib/test/i18n')).createI18nMock({ values: true }),
);

/**
 * Create a pull request holding the given files.
 * @param {object[]} files Files.
 * @returns {any} Pull request.
 */
const create = (files) => ({ branch: 'cms/=assets/aaaa1111', files });

describe('workflow/asset-dialogs', () => {
  test('words the discard dialog for what is thrown away', () => {
    expect(getAssetRequestDialogStrings(create([{ path: 'static/a.png' }]), 'discard')).toEqual({
      title: 'asset_discard_confirm_title',
      message: 'asset_discard_confirm_uploads',
    });

    expect(
      getAssetRequestDialogStrings(create([{ path: 'static/a.png', deleted: true }]), 'discard')
        .message,
    ).toBe('asset_discard_confirm_other');
  });

  test('has no strings to word for a missing pull request', () => {
    expect(getAssetRequestDialogStrings(undefined, 'publish').message).toBe('');
    expect(getAssetRequestDialogStrings(undefined, 'discard').message).toBe(
      'asset_discard_confirm_other',
    );
  });

  test('words the publish dialog for every kind of change', () => {
    const files = [
      { path: 'static/a.png' },
      { path: 'static/b.png', deleted: true },
      { path: '.sveltia/media/static/c.png.json' },
    ];

    expect(getAssetRequestDialogStrings(create(files), 'publish')).toEqual({
      title: 'asset_publish_confirm_title',
      message:
        'asset_publish_confirm_upload asset_publish_confirm_delete asset_publish_confirm_metadata',
    });
  });

  test('labels an uploaded file with the text alone', () => {
    expect(getAssetChangeLabel('upload', 'a.png')).toBe('a.png');
  });

  test('says a file is deleted', () => {
    expect(getAssetChangeLabel('delete', 'static/a.png')).toBe(
      'asset_request_file_deleted:{"path":"static/a.png"}',
    );
  });

  test('says the metadata of a file is edited', () => {
    expect(getAssetChangeLabel('metadata', 'a.png')).toBe(
      'asset_request_file_metadata:{"path":"a.png"}',
    );
  });
});
