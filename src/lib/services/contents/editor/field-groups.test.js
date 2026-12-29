import { describe, expect, test, vi } from 'vitest';

import {
  getFieldGroupOf,
  getFieldGroups,
  getGroupFields,
  getInvalidFieldGroupNames,
  getSelectedFieldGroup,
  getSelectedGroupFields,
  revealFieldGroup,
  revealInvalidFieldGroup,
  selectFieldGroup,
} from './field-groups.svelte';

const { mockGetIndexFile } = vi.hoisted(() => ({ mockGetIndexFile: vi.fn() }));

vi.mock('$lib/services/contents/collection/entries/index-file', () => ({
  getIndexFile: mockGetIndexFile,
}));

const groups = [
  { name: 'content', label: 'Content', hidden: false, readonly: false },
  { name: 'meta', label: 'Metadata', hidden: false, readonly: false },
  { name: 'empty', label: 'Empty', hidden: false, readonly: false },
  { name: 'internal', label: 'Internal', hidden: true, readonly: false },
];

const fields = [
  { name: 'title', _fieldGroup: 'content' },
  { name: 'body', _fieldGroup: 'content' },
  { name: 'author', _fieldGroup: 'meta' },
  { name: 'legacy', _fieldGroup: 'internal', _fieldGroupHidden: true },
];

let draftCount = 0;

/**
 * Create a draft of a collection of its own, so the selection of another test doesn’t apply.
 * @param {Record<string, any>} [props] Draft properties to override.
 * @returns {any} Draft.
 */
const createDraft = (props = {}) => {
  draftCount += 1;

  return {
    collectionName: `posts${draftCount}`,
    collection: { name: `posts${draftCount}`, _fieldGroups: groups },
    isIndexFile: false,
    fields,
    validities: {},
    ...props,
  };
};

describe('getFieldGroups()', () => {
  test('returns the groups that are shown and have a field', () => {
    expect(getFieldGroups(createDraft()).map(({ name }) => name)).toEqual(['content', 'meta']);
  });

  test('returns no groups for a draft without them, or no draft', () => {
    expect(getFieldGroups(createDraft({ collection: { name: 'pages' } }))).toEqual([]);
    expect(getFieldGroups(undefined)).toEqual([]);
  });

  test('reads the groups of a collection file', () => {
    const draft = createDraft({
      fileName: 'about',
      collectionFile: { name: 'about', _fieldGroups: [groups[1]] },
    });

    expect(getFieldGroups(draft).map(({ name }) => name)).toEqual(['meta']);
  });

  test('reads the groups of an index file with fields of its own, or else the collection’s', () => {
    mockGetIndexFile.mockReturnValue({ fields: [], _fieldGroups: [groups[1]] });
    expect(getFieldGroups(createDraft({ isIndexFile: true })).map(({ name }) => name)).toEqual([
      'meta',
    ]);

    mockGetIndexFile.mockReturnValue({ name: '_index' });
    expect(getFieldGroups(createDraft({ isIndexFile: true })).map(({ name }) => name)).toEqual([
      'content',
      'meta',
    ]);
  });
});

describe('getSelectedFieldGroup() and selectFieldGroup()', () => {
  test('selects the first group until another is selected', () => {
    const draft = createDraft();

    expect(getSelectedFieldGroup(draft)?.name).toBe('content');
    selectFieldGroup(draft, 'meta');
    expect(getSelectedFieldGroup(draft)?.name).toBe('meta');
  });

  test('keeps the selection for the next draft of the same collection only', () => {
    const draft = createDraft();

    selectFieldGroup(draft, 'meta');
    expect(getSelectedFieldGroup({ ...draft })?.name).toBe('meta');
    expect(getSelectedFieldGroup({ ...draft, isIndexFile: true })?.name).toBe('content');
    expect(getSelectedFieldGroup(createDraft())?.name).toBe('content');
  });

  test('falls back to the first group when the selected one isn’t shown', () => {
    const draft = createDraft();

    selectFieldGroup(draft, 'internal');
    expect(getSelectedFieldGroup(draft)?.name).toBe('content');
  });

  test('does nothing without a draft', () => {
    selectFieldGroup(undefined, 'meta');
    expect(getSelectedFieldGroup(undefined)).toBeUndefined();
  });
});

describe('getSelectedGroupFields()', () => {
  test('returns the fields of the selected group', () => {
    const draft = createDraft();

    expect(getSelectedGroupFields(draft).map(({ name }) => name)).toEqual(['title', 'body']);
    selectFieldGroup(draft, 'meta');
    expect(getSelectedGroupFields(draft).map(({ name }) => name)).toEqual(['author']);
  });

  test('returns the shown fields when they aren’t grouped', () => {
    const draft = createDraft({
      collection: { name: 'pages' },
      fields: [{ name: 'title' }, { name: 'legacy', _fieldGroupHidden: true }],
    });

    expect(getSelectedGroupFields(draft)).toEqual([{ name: 'title' }]);
    expect(getSelectedGroupFields(undefined)).toEqual([]);
  });
});

describe('getGroupFields()', () => {
  test('returns the fields of a group, unless it’s hidden', () => {
    const draft = createDraft();

    expect(getGroupFields(draft, 'meta').map(({ name }) => name)).toEqual(['author']);
    expect(getGroupFields(draft, 'internal')).toEqual([]);
    expect(getGroupFields(undefined, 'meta')).toEqual([]);
  });
});

describe('getFieldGroupOf()', () => {
  test('finds the group of a field at any depth', () => {
    const draft = createDraft();

    expect(getFieldGroupOf(draft, 'author')?.name).toBe('meta');
    expect(getFieldGroupOf(draft, 'body.0.text')?.name).toBe('content');
  });

  test('puts the path editor in the first group', () => {
    expect(getFieldGroupOf(createDraft(), '_path')?.name).toBe('content');
  });

  test('finds no group for anything else', () => {
    const draft = createDraft();

    expect(getFieldGroupOf(draft, '_slug')).toBeUndefined();
    expect(getFieldGroupOf(draft, 'legacy')).toBeUndefined();
    expect(getFieldGroupOf(undefined, 'title')).toBeUndefined();
  });
});

describe('revealFieldGroup()', () => {
  test('selects the group of the field', () => {
    const draft = createDraft();

    revealFieldGroup(draft, 'author');
    expect(getSelectedFieldGroup(draft)?.name).toBe('meta');
    revealFieldGroup(draft, 'author');
    expect(getSelectedFieldGroup(draft)?.name).toBe('meta');
    // A field without a group leaves the selection alone
    revealFieldGroup(draft, '_slug');
    expect(getSelectedFieldGroup(draft)?.name).toBe('meta');
  });
});

describe('getInvalidFieldGroupNames()', () => {
  test('lists the groups with an invalid field, in a locale or any', () => {
    const draft = createDraft({
      validities: {
        en: { title: { valid: false }, author: { valid: true }, _slug: { valid: false } },
        fr: { author: { valid: false } },
      },
    });

    expect(getInvalidFieldGroupNames(draft, 'en')).toEqual(['content']);
    expect(getInvalidFieldGroupNames(draft, 'fr')).toEqual(['meta']);
    expect(getInvalidFieldGroupNames(draft, 'de')).toEqual([]);
    expect(getInvalidFieldGroupNames(draft)).toEqual(['content', 'meta']);
    expect(getInvalidFieldGroupNames(undefined)).toEqual([]);
  });

  test('lists nothing for a draft without groups', () => {
    const draft = createDraft({
      collection: { name: 'pages' },
      validities: { en: { title: { valid: false } } },
    });

    expect(getInvalidFieldGroupNames(draft)).toEqual([]);
  });
});

describe('revealInvalidFieldGroup()', () => {
  test('selects the first group with an error, unless the selected one has one', () => {
    const draft = createDraft({ validities: { fr: { author: { valid: false } } } });

    revealInvalidFieldGroup(draft);
    expect(getSelectedFieldGroup(draft)?.name).toBe('meta');

    draft.validities = { en: { title: { valid: false } }, fr: { author: { valid: false } } };
    revealInvalidFieldGroup(draft);
    expect(getSelectedFieldGroup(draft)?.name).toBe('meta');

    draft.validities = { en: { title: { valid: false } } };
    revealInvalidFieldGroup(draft);
    expect(getSelectedFieldGroup(draft)?.name).toBe('content');
  });

  test('leaves the selection alone without an error in a group, or without groups', () => {
    const draft = createDraft({ validities: { en: { _slug: { valid: false } } } });

    selectFieldGroup(draft, 'meta');
    revealInvalidFieldGroup(draft);
    expect(getSelectedFieldGroup(draft)?.name).toBe('meta');

    const ungrouped = createDraft({ collection: { name: 'pages' } });

    revealInvalidFieldGroup(ungrouped);
    expect(getSelectedFieldGroup(ungrouped)).toBeUndefined();
  });
});

describe('getFieldGroupOf() for a rich text editor component', () => {
  test('returns the group of the field holding the component', () => {
    const draft = createDraft();

    expect(getFieldGroupOf(draft, 'body:c1:image')?.name).toBe('content');
    expect(getFieldGroupOf(draft, 'author:c1:meta.x')?.name).toBe('meta');
  });
});
