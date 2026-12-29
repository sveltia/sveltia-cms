import { vi } from 'vitest';

import { expandImageField } from '$lib/services/config/image-fields';
import { getField } from '$lib/services/contents/entry/fields';

/**
 * Create a target for an Image or Video field named `cover`, with only what the functions handling
 * its properties need. The test file has to mock `getField()`.
 * @param {object} [args] Arguments.
 * @param {'image' | 'video'} [args.widget] Field type.
 * @param {any[]} [args.fields] `fields` option.
 * @param {any} [args.i18n] `i18n` option.
 * @param {Record<string, Record<string, any>>} [args.values] Values in each locale.
 * @param {Record<string, any>} [args.props] Other properties of the target.
 * @param {Record<string, any>} [args.files] Files not saved yet.
 * @returns {any} Target.
 */
export const createImageTarget = ({
  widget = 'image',
  fields = ['src', 'alt'],
  i18n,
  values = { en: {} },
  props = {},
  files = {},
} = {}) => {
  const field = /** @type {any} */ (expandImageField({ name: 'cover', widget, i18n, fields }));

  vi.mocked(getField).mockImplementation(({ keyPath }) =>
    keyPath === 'cover'
      ? field
      : field.fields.find((/** @type {any} */ { name }) => `cover.${name}` === keyPath),
  );

  return {
    draft: {
      collectionName: 'posts',
      defaultLocale: 'en',
      currentValues: values,
      extraValues: { en: {}, fr: {} },
      files,
    },
    locale: 'en',
    valueStoreKey: 'currentValues',
    keyPath: 'cover.src',
    typedKeyPath: 'cover.src',
    fieldConfig: field.fields[0],
    ...props,
  };
};
