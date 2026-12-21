import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { previewResave, resaveContent } from '$lib/services/contents/resave';

import ResaveContentDialog from './resave-content-dialog.svelte';

vi.mock('$lib/services/contents/resave', () => ({
  previewResave: vi.fn(),
  resaveContent: vi.fn(),
}));

/**
 * Create a plan.
 * @param {Partial<import('$lib/services/contents/resave').ResavePlan>} [props] Properties.
 * @returns {any} Plan.
 */
const createPlan = (props = {}) => ({
  changes: [],
  savingEntries: [],
  collections: [{ name: 'posts', label: 'Posts', count: 2 }],
  fileCount: 2,
  failedPaths: [],
  ...props,
});

const dialog = page.getByRole('dialog', { name: 'Re-save All Content' });
const confirmButton = dialog.getByRole('button', { name: 'Re-save', exact: true });

describe('ResaveContentDialog', () => {
  beforeEach(() => {
    vi.mocked(previewResave).mockReset().mockResolvedValue(createPlan());
    vi.mocked(resaveContent).mockReset().mockResolvedValue(2);
  });

  test('shows what would change, then re-saves the content', async () => {
    let resolve = /** @type {(plan: any) => void} */ (vi.fn());

    vi.mocked(previewResave).mockImplementationOnce(
      () =>
        new Promise((_resolve) => {
          resolve = _resolve;
        }),
    );

    await render(ResaveContentDialog, { open: true });

    await expect.element(dialog.getByText('Checking the files…')).toBeVisible();
    await expect.element(confirmButton).toBeDisabled();

    resolve(createPlan());

    await expect.element(dialog.getByText(/^\s*\W?2\W? files will be updated\.\s*$/)).toBeVisible();
    await expect.element(dialog.getByText('Posts: 2')).toBeVisible();
    await confirmButton.click();
    await expect.poll(() => vi.mocked(resaveContent).mock.calls.length).toBe(1);
    await expect.element(dialog).not.toBeInTheDocument();
  });

  test('has nothing to do when every file is up to date', async () => {
    vi.mocked(previewResave).mockResolvedValue(createPlan({ collections: [], fileCount: 0 }));
    await render(ResaveContentDialog, { open: true });

    await expect
      .element(dialog.getByText('All files are already in the current format.'))
      .toBeVisible();
    await expect.element(confirmButton).toBeDisabled();
  });

  test('warns about the files that can’t be re-saved', async () => {
    vi.mocked(previewResave).mockResolvedValue(createPlan({ failedPaths: ['a.md'] }));
    await render(ResaveContentDialog, { open: true });

    await expect.element(dialog.getByRole('alert')).toMatchTextContent('can’t be re-saved');
  });

  test('reports a failed check', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(previewResave).mockRejectedValue(new Error('No'));
    await render(ResaveContentDialog, { open: true });

    await expect
      .element(dialog.getByRole('alert'))
      .toMatchTextContent('The files couldn’t be checked.');
  });

  test('stays open if the content can’t be saved', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(resaveContent).mockRejectedValue(new Error('No'));
    await render(ResaveContentDialog, { open: true });
    await confirmButton.click();

    await expect
      .element(dialog.getByRole('alert'))
      .toMatchTextContent('The content couldn’t be re-saved.');
    await expect.element(dialog).toBeVisible();
  });

  test('checks again if there turns out to be nothing to save', async () => {
    vi.mocked(resaveContent).mockResolvedValue(0);
    await render(ResaveContentDialog, { open: true });
    await confirmButton.click();

    await expect.poll(() => vi.mocked(previewResave).mock.calls.length).toBe(2);
    await expect.element(dialog).toBeVisible();
  });

  test('can’t be closed with Escape while saving', async () => {
    let resolve = /** @type {(count: number) => void} */ (vi.fn());

    vi.mocked(resaveContent).mockImplementation(
      () =>
        new Promise((_resolve) => {
          resolve = _resolve;
        }),
    );
    await render(ResaveContentDialog, { open: true });
    await confirmButton.click();
    await expect.poll(() => vi.mocked(resaveContent).mock.calls.length).toBe(1);
    await userEvent.keyboard('{Escape}');

    await expect.element(dialog).toBeVisible();
    resolve(2);
    await expect.element(dialog).not.toBeInTheDocument();
  });

  test('ignores a check made before the dialog was reopened', async () => {
    let resolveFirst = /** @type {(plan: any) => void} */ (vi.fn());
    let rejectSecond = /** @type {(reason: Error) => void} */ (vi.fn());

    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(previewResave)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveFirst = resolve;
          }),
      )
      .mockImplementationOnce(
        () =>
          new Promise((_resolve, reject) => {
            rejectSecond = reject;
          }),
      )
      .mockResolvedValue(createPlan({ fileCount: 5 }));

    const props = $state({ open: true });

    await render(ResaveContentDialog, props);
    await expect.element(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect.poll(() => props.open).toBe(false);
    props.open = true;
    await expect.poll(() => vi.mocked(previewResave).mock.calls.length).toBe(2);
    props.open = false;
    await expect.element(dialog).not.toBeInTheDocument();
    props.open = true;
    await expect.element(dialog.getByText(/^\s*\W?5\W? files will be updated\.\s*$/)).toBeVisible();

    resolveFirst(createPlan({ fileCount: 1 }));
    rejectSecond(new Error('No'));

    await expect.element(dialog.getByText(/^\s*\W?5\W? files will be updated\.\s*$/)).toBeVisible();
    expect(dialog.getByRole('alert').elements()).toHaveLength(0);
  });
});
