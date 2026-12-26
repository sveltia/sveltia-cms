import { describe, expect, test, vi } from 'vitest';

import { expandDateTimeField } from '$lib/services/config/date-time-fields';
import {
  deleteKeysByPrefix,
  deleteOwnKeysByPrefix,
  flattenWithPrefix,
  getInitialComponentValues,
  getValuesByPrefix,
  reconcileComponentValues,
} from '$lib/services/contents/fields/rich-text/components/values';

describe('contents/fields/rich-text/components/values', () => {
  describe('deleteKeysByPrefix()', () => {
    test('removes the keys starting with the prefix in place', () => {
      const valueMap = {
        title: 'Title',
        'body:c1:src': 'a.jpg',
        'body:c1:alt': 'A',
        'body:c2:src': 'b.jpg',
      };

      deleteKeysByPrefix(valueMap, 'body:c1:');

      expect(valueMap).toEqual({ title: 'Title', 'body:c2:src': 'b.jpg' });
    });

    test('does nothing without a map', () => {
      expect(() => deleteKeysByPrefix(undefined, 'body:c1:')).not.toThrow();
    });
  });

  describe('deleteOwnKeysByPrefix()', () => {
    test('removes the keys of the component’s own fields, keeping nested components’', () => {
      const valueMap = {
        title: 'Title',
        'body:c1:src': 'a.jpg',
        'body:c1:tags.0': 'x',
        'body:c1:text:c3:alt': 'Nested',
        'body:c2:src': 'b.jpg',
      };

      deleteOwnKeysByPrefix(valueMap, 'body:c1:');

      expect(valueMap).toEqual({
        title: 'Title',
        'body:c1:text:c3:alt': 'Nested',
        'body:c2:src': 'b.jpg',
      });
    });
  });

  describe('flattenWithPrefix()', () => {
    test('flattens the values and prefixes the keys', () => {
      expect(
        flattenWithPrefix({ src: 'a.jpg', meta: { alt: 'A' }, tags: ['x'] }, 'body:c1:'),
      ).toEqual({
        'body:c1:src': 'a.jpg',
        'body:c1:meta.alt': 'A',
        'body:c1:tags.0': 'x',
      });
    });
  });

  describe('flattenWithPrefix() and getValuesByPrefix()', () => {
    test('keep the keys with a dot as they are', () => {
      const values = { kv: { 'example.com': 'a' } };
      const valueMap = flattenWithPrefix(values, 'body:c1:');

      expect(valueMap).toEqual({ 'body:c1:kv.example\uE000com': 'a' });
      expect(getValuesByPrefix(valueMap, 'body:c1:')).toEqual(values);
    });
  });

  describe('getValuesByPrefix()', () => {
    test('returns the values of the component without the prefix', () => {
      expect(
        getValuesByPrefix(
          {
            title: 'Title',
            'body:c1:src': 'a.jpg',
            'body:c1:tags.0': 'x',
            'body:c1:tags.1': 'y',
            'body:c2:src': 'b.jpg',
          },
          'body:c1:',
        ),
      ).toEqual({ src: 'a.jpg', tags: ['x', 'y'] });
    });

    test('returns an empty object when the component has no values', () => {
      expect(getValuesByPrefix({ title: 'Title' }, 'body:c1:')).toEqual({});
    });
  });

  describe('reconcileComponentValues()', () => {
    /** @type {import('$lib/types/public').Field[]} */
    const fields = [
      { name: 'src', widget: 'string', default: 'default.jpg' },
      { name: 'alt', widget: 'string' },
    ];

    const args = { fields, componentName: 'image', locale: '_default', defaultLocale: '_default' };

    test('gives a new component the default values', () => {
      expect(reconcileComponentValues({ ...args, values: undefined })).toEqual({
        src: 'default.jpg',
        alt: '',
        __sc_component_name: 'image',
      });
    });

    test('converts an image saved as a string for a field holding an object', () => {
      const imageFields = /** @type {any[]} */ ([
        {
          name: 'cover',
          widget: 'object',
          fields: [{ name: 'url', widget: 'image', _imageProperty: 'src' }],
          _imageFields: [{ name: 'url', property: 'src' }],
        },
      ]);

      expect(
        reconcileComponentValues({ ...args, fields: imageFields, values: { cover: '/a.jpg' } }),
      ).toEqual({ cover: { url: '/a.jpg' }, __sc_component_name: 'image' });
    });

    test('keeps a date left empty, saved as a string, without the default value', () => {
      const dateFields = /** @type {any[]} */ ([
        expandDateTimeField({
          name: 'start',
          widget: 'datetime',
          default: '{{now}}',
          fields: ['datetime', 'timezone'],
        }),
      ]);

      expect(
        reconcileComponentValues({ ...args, fields: dateFields, values: { start: '' } }),
      ).toEqual({ start: { datetime: '' }, __sc_component_name: 'image' });
    });

    test('gives a new component the initial values over the default values', () => {
      expect(
        reconcileComponentValues({ ...args, values: undefined, initialValues: { alt: 'Text' } }),
      ).toEqual({ src: 'default.jpg', alt: 'Text', __sc_component_name: 'image' });
    });

    test('ignores the initial values of a component that has values', () => {
      const values = { src: 'a.jpg', alt: 'A' };

      expect(reconcileComponentValues({ ...args, values, initialValues: { alt: 'B' } })).toBe(
        values,
      );
    });

    test('gives a new component the default values in a non-default locale as well', () => {
      expect(
        reconcileComponentValues({
          ...args,
          fields: [...fields, { name: 'autoplay', widget: 'boolean', default: true }],
          values: undefined,
          locale: 'fr',
          defaultLocale: 'en',
        }),
      ).toEqual({
        src: 'default.jpg',
        alt: '',
        autoplay: true,
        __sc_component_name: 'image',
      });
    });

    test('keeps the values as they are when nothing has changed', () => {
      const values = { src: 'a.jpg', alt: 'A' };
      const result = reconcileComponentValues({ ...args, values });

      expect(result).toBe(values);
      // The component name is added in place
      expect(values).toEqual({ src: 'a.jpg', alt: 'A', __sc_component_name: 'image' });
    });

    test('reconciles a value that doesn’t match the field', () => {
      const values = { src: 'a.jpg', count: '5' };

      const result = reconcileComponentValues({
        ...args,
        fields: [...fields, { name: 'count', widget: 'number' }],
        values,
      });

      expect(result).not.toBe(values);
      expect(result).toEqual({ src: 'a.jpg', count: 5, __sc_component_name: 'image' });
    });

    test('doesn’t fill in missing values', () => {
      const values = { src: 'a.jpg' };

      expect(reconcileComponentValues({ ...args, values })).toBe(values);
    });
  });

  describe('getInitialComponentValues()', () => {
    const context = { selectedText: 'Hello', selectedMarkdown: '**Hello**' };
    /**
     * Call the function with a function of any type, as a site may give one.
     * @param {any} onInsert Function.
     * @returns {Record<string, any> | undefined} Values.
     */
    const getValues = (onInsert) => getInitialComponentValues(onInsert, context);

    test('calls the function with the selected content and returns the object it returns', () => {
      const onInsert = vi.fn(({ selectedText }) => ({ text: selectedText }));

      expect(getInitialComponentValues(onInsert, context)).toEqual({ text: 'Hello' });
      expect(onInsert).toHaveBeenCalledExactlyOnceWith(context);
    });

    test('returns `undefined` without a function or a plain object', () => {
      expect(getInitialComponentValues(undefined, context)).toBeUndefined();
      expect(getInitialComponentValues(() => null, context)).toBeUndefined();
      expect(getInitialComponentValues(() => undefined, context)).toBeUndefined();
      expect(getValues(() => ['a'])).toBeUndefined();
      expect(getValues(() => new Map())).toBeUndefined();
      expect(getInitialComponentValues(() => Object.create(null), context)).toEqual({});
    });

    test('returns `undefined` and logs an error if the function throws', () => {
      const error = new Error('Failed');
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      expect(
        getInitialComponentValues(() => {
          throw error;
        }, context),
      ).toBeUndefined();
      expect(consoleError).toHaveBeenCalledExactlyOnceWith(error);
      consoleError.mockRestore();
    });

    test('returns `undefined` and logs an error if the function is asynchronous', () => {
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);

      expect(getValues(async () => ({ text: 'A' }))).toBeUndefined();
      // Vitest fails the run if the rejection is left unhandled
      expect(getValues(() => Promise.reject(new Error('Offline')))).toBeUndefined();
      // Any thenable, not only a native promise
      expect(
        getValues(() => ({
          /**
           * Never settle.
           * @returns {void}
           */
          // oxlint-disable-next-line unicorn/no-thenable -- a thenable is what the test is about
          then: () => undefined,
        })),
      ).toBeUndefined();
      expect(consoleError).toHaveBeenCalledTimes(3);
      consoleError.mock.calls.forEach(([error]) => {
        expect(error).toMatchObject({ message: expect.stringContaining('must be synchronous') });
      });
      consoleError.mockRestore();
    });
  });
});
