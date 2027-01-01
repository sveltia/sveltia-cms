import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';

import {
  additionsSchedules,
  cancelSchedule,
  getScheduleKey,
  scheduleEntry,
} from '$lib/services/additions/schedules.svelte';
import { resetReviews } from '$lib/services/workflow/reviews/state';
import { createMockWorkflowEntry } from '$lib/test/config';
import { createMockDraft, renderWithDraft } from '$lib/test/draft';
import { createReview, setReviews } from '$lib/test/reviews';
import { createEntry, storeSchedule } from '$lib/test/schedules';
import { waitForToastsToHide } from '$lib/test/toast';

import ScheduleDialog from './schedule-dialog.svelte';

vi.mock('$lib/services/additions/schedules.svelte', async (importOriginal) => ({
  ...(await importOriginal()),
  scheduleEntry: vi.fn(async () => ({})),
  cancelSchedule: vi.fn(async () => {}),
}));

const DATE_FIELD = { name: 'date', label: 'Publish Date', widget: 'datetime', picker_utc: true };

/**
 * Render the dialog with a draft of an existing entry, and open it.
 * @param {Record<string, any>} [props] Props.
 * @param {any[]} [fields] Fields of the collection.
 * @param {string} [date] Date the entry has.
 * @returns {Promise<any>} Render result.
 */
const renderDialog = async (props = {}, fields = [], date = '') => {
  const result = await renderWithDraft(ScheduleDialog, {
    draft: createMockDraft({
      fields,
      values: { _default: { date } },
      draft: { isNew: false, originalEntry: /** @type {any} */ ({ id: 'reviewed' }) },
    }),
    props: { entry: createEntry(), ...props },
  });

  /** @type {any} */ (result.component).show();

  return result;
};

/**
 * Get a time an hour or more from now in the input’s format.
 * @param {number} [hours] Hours from now.
 * @returns {string} Value.
 */
const later = (hours = 2) => {
  const date = new Date(Date.now() + hours * 60 * 60 * 1000);

  return new Date(date.getTime() - date.getTimezoneOffset() * 60 * 1000).toISOString().slice(0, 16);
};

beforeEach(() => {
  additionsSchedules.items = {};
});

afterEach(async () => {
  additionsSchedules.items = {};
  await waitForToastsToHide();
});

describe('ScheduleDialog', () => {
  test('lists values the editor doesn’t show before scheduling', async () => {
    await renderDialog({
      entry: createMockWorkflowEntry({
        status: 'pending_publish',
        slug: 'hello',
        content: { _default: { layout: 'evil' } },
      }),
    });

    await expect
      .element(page.getByRole('dialog').getByRole('listitem'))
      .toMatchTextContent('layout: "evil"');
  });

  test('warns about a reviewer asking for changes', async () => {
    setReviews(7, [createReview('Jane', 'changes_requested')]);
    await renderDialog();

    await expect.element(page.getByText(/requested changes/)).toBeVisible();
    resetReviews();
  });

  test('schedules a pending deletion, with no date to set', async () => {
    await renderDialog({ entry: createEntry({}, 'pending_deletion'), save: vi.fn() }, [DATE_FIELD]);

    const dialog = page.getByRole('dialog', { name: 'Schedule Deletion' });

    await expect
      .element(dialog.getByText(/^The entry will be deleted at the time you choose/))
      .toBeVisible();
    await expect.element(dialog.getByText(/^Event hooks for unpublishing/)).toBeVisible();
    expect(dialog.getByRole('checkbox').elements()).toHaveLength(0);
    await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();

    await vi.waitFor(() =>
      expect(scheduleEntry).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'e1' }),
        { id: 'reviewed' },
        expect.any(Date),
        { draft: expect.anything() },
      ),
    );
  });

  test('schedules the entry as reviewed, at the time picked', async () => {
    await renderDialog();

    const dialog = page.getByRole('dialog', { name: 'Schedule Publishing' });
    const input = dialog.getByLabelText('Publish at');
    const value = later();

    await expect.element(dialog).toBeVisible();
    await input.fill(value);
    await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();

    await vi.waitFor(() =>
      expect(scheduleEntry).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'e1' }),
        { id: 'reviewed' },
        new Date(value),
        { draft: expect.anything() },
      ),
    );
    await expect.element(dialog).not.toBeInTheDocument();
  });

  test('refuses a time in the past', async () => {
    await renderDialog();

    const dialog = page.getByRole('dialog', { name: 'Schedule Publishing' });

    await dialog.getByLabelText('Publish at').fill(later(-2));

    await expect.element(dialog.getByText('Choose a time in the future.')).toBeVisible();
    await expect
      .element(dialog.getByRole('button', { name: 'Schedule', exact: true }))
      .toBeDisabled();
  });

  test('keeps the dialog open with the error when scheduling fails', async () => {
    vi.mocked(scheduleEntry).mockRejectedValueOnce(
      new Error('Refused', { cause: { message: 'The entry has changed.' } }),
    );
    await renderDialog();

    const dialog = page.getByRole('dialog', { name: 'Schedule Publishing' });

    await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();

    await expect.element(dialog.getByText('The entry has changed.')).toBeVisible();
  });

  test('sets the entry’s date to the publish time and saves it, when asked', async () => {
    const save = vi.fn(async () => true);
    const { entryDraft } = await renderDialog({ save }, [DATE_FIELD]);
    const dialog = page.getByRole('dialog', { name: 'Schedule Publishing' });
    const value = later();

    await dialog.getByLabelText('Publish at').fill(value);
    await expect
      .element(
        dialog.getByRole('checkbox', { name: 'Set \u2068Publish Date\u2069 to the publish time' }),
      )
      .toBeChecked();
    await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();

    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(scheduleEntry).toHaveBeenCalledBefore(save);
    expect(entryDraft.current.currentValues._default.date).toBe(
      new Date(value).toISOString().replace('.000', ''),
    );
  });

  test('keeps the dialog open when the date couldn’t be saved', async () => {
    const save = vi.fn(async () => false);

    await renderDialog({ save }, [DATE_FIELD]);

    const dialog = page.getByRole('dialog', { name: 'Schedule Publishing' });

    await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();

    await expect
      .element(dialog.getByText(/^The entry is scheduled, but its date couldn’t be saved/))
      .toBeVisible();
  });

  test('saves nothing when the entry has that date already', async () => {
    const save = vi.fn(async () => false);
    const value = later();

    await renderDialog({ save }, [DATE_FIELD], new Date(value).toISOString().replace('.000', ''));

    const dialog = page.getByRole('dialog', { name: 'Schedule Publishing' });

    await dialog.getByLabelText('Publish at').fill(value);
    await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();

    await expect.element(dialog).not.toBeInTheDocument();
    expect(scheduleEntry).toHaveBeenCalledOnce();
    expect(save).not.toHaveBeenCalled();
  });

  test('leaves the date alone when unticked', async () => {
    const save = vi.fn(async () => true);

    await renderDialog({ save }, [DATE_FIELD]);

    const dialog = page.getByRole('dialog', { name: 'Schedule Publishing' });

    await dialog
      .getByRole('checkbox', { name: 'Set \u2068Publish Date\u2069 to the publish time' })
      .click();
    await dialog.getByRole('button', { name: 'Schedule', exact: true }).click();

    await vi.waitFor(() => expect(scheduleEntry).toHaveBeenCalled());
    expect(save).not.toHaveBeenCalled();
  });

  test('offers no date option without a way to save', async () => {
    await renderDialog({}, [DATE_FIELD]);

    const dialog = page.getByRole('dialog', { name: 'Schedule Publishing' });

    await expect.element(dialog).toBeVisible();
    expect(dialog.getByRole('checkbox').elements()).toHaveLength(0);
  });

  describe('with a schedule', () => {
    beforeEach(() => {
      storeSchedule({ publish_at: new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString() });
    });

    test('offers to reschedule, showing the time and who scheduled it', async () => {
      await renderDialog();

      const dialog = page.getByRole('dialog', { name: 'Schedule Publishing' });

      await expect.element(dialog.getByText(/^Scheduled for /)).toBeVisible();
      await expect.element(dialog.getByText(/^Scheduled by /)).toBeVisible();
      await expect.element(dialog.getByRole('button', { name: 'Reschedule' })).toBeVisible();
    });

    test('unschedules the entry', async () => {
      await renderDialog();

      const dialog = page.getByRole('dialog', { name: 'Schedule Publishing' });

      await dialog.getByRole('button', { name: 'Unschedule' }).click();

      await vi.waitFor(() =>
        expect(cancelSchedule).toHaveBeenCalledWith(expect.objectContaining({ id: 'e1' })),
      );
      await expect.element(dialog).not.toBeInTheDocument();
    });

    test('keeps the dialog open when unscheduling fails', async () => {
      vi.mocked(cancelSchedule).mockRejectedValueOnce(
        new Error('Busy', { cause: { message: 'The entry is being published right now.' } }),
      );
      await renderDialog();

      const dialog = page.getByRole('dialog', { name: 'Schedule Publishing' });

      await dialog.getByRole('button', { name: 'Unschedule' }).click();

      await expect
        .element(dialog.getByText('The entry is being published right now.'))
        .toBeVisible();
    });

    test('can’t be changed while it’s being published', async () => {
      Object.assign(additionsSchedules.items[getScheduleKey(7)], { status: 'publishing' });
      await renderDialog();

      const dialog = page.getByRole('dialog', { name: 'Schedule Publishing' });

      await expect.element(dialog.getByRole('button', { name: 'Unschedule' })).toBeDisabled();
      await expect.element(dialog.getByRole('button', { name: 'Reschedule' })).toBeDisabled();
    });

    test('says why a failed schedule needs attention', async () => {
      Object.assign(additionsSchedules.items[getScheduleKey(7)], { status: 'failed' });
      await renderDialog();

      await expect
        .element(page.getByRole('alert').filter({ hasText: 'couldn’t be published on schedule' }))
        .toBeVisible();
    });
  });
});
