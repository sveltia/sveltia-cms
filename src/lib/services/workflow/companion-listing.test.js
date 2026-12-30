// @ts-nocheck
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { isReadonly } from '$lib/services/config/readonly';
import { getCollection } from '$lib/services/contents/collection';
import { isEntryEditableAlong } from '$lib/services/contents/entry/editable';
import { isCompanionListable } from '$lib/services/workflow/companion-listing';

vi.mock('$lib/services/config/readonly');
vi.mock('$lib/services/contents/collection');
vi.mock('$lib/services/contents/entry/editable');

describe('isCompanionListable()', () => {
  beforeEach(() => {
    vi.mocked(getCollection).mockReturnValue({ name: 'posts', _type: 'entry' });
    vi.mocked(isReadonly).mockReturnValue(false);
    vi.mocked(isEntryEditableAlong).mockReturnValue(true);
  });

  test('lists new and editable entries of an entry collection', () => {
    expect(isCompanionListable('posts')).toBe(true);
    expect(isCompanionListable('posts', {})).toBe(true);
  });

  test('leaves out entries the CMS can’t write that way', () => {
    vi.mocked(isEntryEditableAlong).mockReturnValue(false);
    expect(isCompanionListable('posts', {})).toBe(false);

    vi.mocked(isReadonly).mockReturnValue(true);
    expect(isCompanionListable('posts')).toBe(false);

    vi.mocked(getCollection).mockReturnValue({ name: 'pages', _type: 'file' });
    expect(isCompanionListable('pages')).toBe(false);

    vi.mocked(getCollection).mockReturnValue(undefined);
    expect(isCompanionListable('unknown')).toBe(false);
  });
});
