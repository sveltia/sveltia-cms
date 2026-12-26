import { afterEach, describe, expect, test } from 'vitest';

import { defaultValueProviderRegistry } from '$lib/services/api/registries';

import { registerDefaultValueProvider } from './register-default-value-provider';

/**
 * A provider that gives nothing.
 * @returns {undefined} Nothing.
 */
const getValues = () => undefined;

describe('registerDefaultValueProvider()', () => {
  afterEach(() => {
    defaultValueProviderRegistry.clear();
  });

  test('registers a provider for all collections', () => {
    registerDefaultValueProvider({ getValues });

    expect([...defaultValueProviderRegistry]).toEqual([
      { collection: undefined, file: undefined, getValues },
    ]);
  });

  test('registers several providers for a collection and a file', () => {
    registerDefaultValueProvider({ collection: 'events', getValues });
    registerDefaultValueProvider({ collection: '_singletons', file: 'about', getValues });

    expect([...defaultValueProviderRegistry]).toEqual([
      { collection: 'events', file: undefined, getValues },
      { collection: '_singletons', file: 'about', getValues },
    ]);
  });

  test('rejects anything but an object', () => {
    [undefined, null, 'x', getValues, []].forEach((arg) => {
      expect(() => registerDefaultValueProvider(/** @type {any} */ (arg))).toThrow(TypeError);
    });

    expect(defaultValueProviderRegistry.size).toBe(0);
  });

  test('rejects invalid options', () => {
    expect(() => registerDefaultValueProvider(/** @type {any} */ ({}))).toThrow('`getValues`');
    expect(() => registerDefaultValueProvider({ collection: '', getValues })).toThrow(
      '`collection`',
    );
    expect(() =>
      registerDefaultValueProvider(/** @type {any} */ ({ collection: 1, getValues })),
    ).toThrow('`collection`');
    expect(() => registerDefaultValueProvider({ collection: 'a', file: '', getValues })).toThrow(
      '`file`',
    );
    expect(() => registerDefaultValueProvider({ file: 'about', getValues })).toThrow(
      'requires the `collection` option',
    );
    expect(defaultValueProviderRegistry.size).toBe(0);
  });
});
