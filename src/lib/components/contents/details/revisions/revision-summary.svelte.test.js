import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import RevisionSummary from './revision-summary.svelte';

/**
 * @import { FileCommit } from '$lib/types/private';
 */

/** @type {FileCommit} */
const commit = {
  sha: 'abc',
  message: 'Update “Hello”',
  body: 'Fix a typo\nand a link',
  authorName: 'Melvin',
  authorLogin: 'melvin',
  authorAvatarURL: 'data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=',
  date: new Date('2024-01-15T10:00:00Z'),
};

describe('RevisionSummary', () => {
  test('shows who saved the revision and when, with the commit message', async () => {
    const { container } = await render(RevisionSummary, { commit });

    await expect.element(page.getByText('Melvin')).toBeVisible();
    expect(container.querySelector('.author bdi')).toHaveTextContent('Melvin');
    expect(container.querySelector('img')).toHaveAttribute('src', commit.authorAvatarURL);

    const time = container.querySelector('time');

    expect(time).toHaveAttribute('datetime', '2024-01-15T10:00:00.000Z');
    expect(time).toHaveTextContent('Jan 15, 2024, 10:00 AM');
    expect(time).toHaveAttribute('title', 'Jan 15, 2024, 10:00 AM');

    expect(container.querySelector('.message bdi')).toHaveTextContent('Update “Hello”');
    // The body keeps its line breaks
    expect(container.querySelector('.body bdi')?.textContent).toBe('Fix a typo\nand a link');
    // Neither a label nor the current flag is shown by default
    expect(container.querySelector('.label')).toBeNull();
    expect(page.getByText('Current revision').query()).toBeNull();
  });

  test('gives the full date of a recent revision in the title', async () => {
    const now = new Date();
    const { container } = await render(RevisionSummary, { commit: { ...commit, date: now } });
    const time = /** @type {HTMLTimeElement} */ (container.querySelector('time'));

    // Today’s date is left out of the text, not of the title
    expect(time.textContent?.trim()).not.toContain(String(now.getFullYear()));
    expect(time.title).toContain(String(now.getFullYear()));
  });

  test('flags an unpublished revision', async () => {
    await render(RevisionSummary, { commit: { ...commit, unpublished: true } });

    await expect.element(page.getByText('Unpublished')).toBeVisible();
  });

  test('flags the current revision and shows a label', async () => {
    const { container } = await render(RevisionSummary, {
      commit: { ...commit, message: '', body: undefined, authorAvatarURL: undefined },
      current: true,
      label: 'From',
    });

    await expect.element(page.getByText('Current revision')).toBeVisible();
    expect(container.querySelector('.label')).toHaveTextContent('From');
    // The label comes first
    expect(container.querySelector('.summary')?.firstElementChild).toHaveClass('label');
    // Without a message or a body, neither is shown
    expect(container.querySelector('.message')).toBeNull();
    expect(container.querySelector('.body')).toBeNull();
    // Without a picture, the initials are shown
    expect(container.querySelector('.initials')).toHaveTextContent('M');
  });
});
