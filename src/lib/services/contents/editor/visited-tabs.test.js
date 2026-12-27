import { describe, expect, test } from 'vitest';

import { createVisitedTabs } from './visited-tabs';

describe('createVisitedTabs()', () => {
  test('keeps the tabs selected so far', () => {
    const visit = createVisitedTabs();

    expect([...visit('a')]).toEqual(['a']);
    expect([...visit('b')]).toEqual(['a', 'b']);
    expect([...visit('a')]).toEqual(['a', 'b']);
  });

  test('starts over in another scope', () => {
    const visit = createVisitedTabs();

    visit('a', 'draft1');
    expect([...visit('b', 'draft1')]).toEqual(['a', 'b']);
    expect([...visit('b', 'draft2')]).toEqual(['b']);
  });
});
