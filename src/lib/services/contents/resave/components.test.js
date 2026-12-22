import { beforeEach, describe, expect, test, vi } from 'vitest';

import { customComponentRegistry } from '$lib/services/api/registries';
import { getField } from '$lib/services/contents/entry/fields';
import { rewriteComponents } from '$lib/services/contents/fields/rich-text/components/rewrite';

import { rewriteEntryComponents } from './components';

vi.mock('$lib/services/contents/entry/fields', () => ({
  getDraftFieldArgs: vi.fn((_draft, args) => args),
  getField: vi.fn(),
}));
vi.mock('$lib/services/contents/fields/rich-text/components/rewrite', () => ({
  rewriteComponents: vi.fn((value, { onSkip, onDrop }) => {
    if (value === 'skip') {
      onSkip({ id: 'x-video' });
    }

    if (value === 'drop') {
      onDrop({ id: 'x-video' }, ['autoplay']);
    }

    return value === 'old' ? 'new' : value;
  }),
}));

/** @type {any} */
const FIELDS = {
  body: { name: 'body', widget: 'markdown' },
  intro: { name: 'intro', widget: 'richtext' },
  title: { name: 'title' },
};

/**
 * Create an entry.
 * @param {Record<string, any>} en English content.
 * @param {Record<string, any>} [fr] French content.
 * @returns {any} Entry.
 */
const createEntry = (en, fr) => ({
  id: 'a',
  locales: {
    en: { path: 'en.md', content: en },
    ...(fr ? { fr: { path: 'fr.md', content: fr } } : {}),
  },
});

/**
 * Run the function.
 * @param {any} entry Entry.
 * @param {(path: string, name: string) => void} [onSkip] Skip handler.
 * @param {(path: string, name: string, words: string[]) => void} [onDrop] Drop handler.
 * @returns {any} Result.
 */
const run = (entry, onSkip = vi.fn(), onDrop = vi.fn()) =>
  rewriteEntryComponents({ entry, draft: /** @type {any} */ ({}), onSkip, onDrop });

beforeEach(() => {
  customComponentRegistry.clear();
  customComponentRegistry.set('video', /** @type {any} */ ({ id: 'video' }));
  vi.mocked(getField).mockImplementation(({ keyPath }) => FIELDS[keyPath]);
});

describe('rewriteEntryComponents()', () => {
  test('does nothing without custom components', () => {
    customComponentRegistry.clear();

    const entry = createEntry({ body: 'old' });

    expect(run(entry)).toBe(entry);
    expect(getField).not.toHaveBeenCalled();
  });

  test('rewrites the Markdown values of every locale in a copy', () => {
    const entry = createEntry(
      { body: 'old', intro: 'same', title: 'old', count: 1, empty: '', unknown: 'old' },
      { body: 'old' },
    );

    const original = structuredClone(entry);
    const result = run(entry);

    expect(result).not.toBe(entry);
    expect(result.id).toBe('a');
    expect(result.locales.en.content).toEqual({
      body: 'new',
      intro: 'same',
      title: 'old',
      count: 1,
      empty: '',
      unknown: 'old',
    });
    expect(result.locales.fr.content).toEqual({ body: 'new' });
    expect(entry).toEqual(original);
    expect(rewriteComponents).toHaveBeenCalledTimes(3);
  });

  test('returns the entry itself if nothing changes, reporting skipped instances', () => {
    const onSkip = vi.fn();
    const entry = createEntry({ body: 'skip' });

    expect(run(entry, onSkip)).toBe(entry);
    expect(onSkip).toHaveBeenCalledWith('en.md', 'video');
  });

  test('reports the text dropped from an instance', () => {
    const onDrop = vi.fn();

    run(createEntry({ body: 'drop' }), undefined, onDrop);
    expect(onDrop).toHaveBeenCalledWith('en.md', 'video', ['autoplay']);
  });

  test('accepts a locale without content and a field without a widget', () => {
    const entry = createEntry(/** @type {any} */ (undefined));

    expect(run(entry)).toBe(entry);
  });
});
