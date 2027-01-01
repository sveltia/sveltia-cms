<!--
  @component
  Dialog to schedule the unpublished entry being edited to be published, or its pending deletion to
  be carried out, at a set time with Sveltia CMS Additions, and to reschedule or unschedule it. It’s
  opened from the menu of the Publish button in the editor toolbar.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, Checkbox, DateTimeInput, Dialog } from '@sveltia/ui';

  import ErrorMessage from '$lib/components/common/error-message.svelte';
  import AttachedFiles from '$lib/components/workflow/attached-files.svelte';
  import ReviewWarning from '$lib/components/workflow/review-warning.svelte';
  import UndescribedValues from '$lib/components/workflow/undescribed-values.svelte';
  import {
    formatPublishTime,
    parsePublishTime,
    toDateTimeInputValue,
  } from '$lib/services/additions/schedule-time';
  import {
    cancelSchedule,
    getMatchingSchedule,
    getScheduleBadge,
    isSchedulePending,
    scheduleEntry,
  } from '$lib/services/additions/schedules.svelte';
  import { TaskRunner } from '$lib/services/additions/task.svelte';
  import { getEntryDateField, setEntryDate } from '$lib/services/contents/draft/entry-date';
  import { getEntryDraftContext } from '$lib/services/contents/draft/state.svelte';
  import { getFieldLabel } from '$lib/services/contents/i18n/options';

  /**
   * @import { UnpublishedEntry } from '$lib/types/private';
   */

  /**
   * @typedef {object} Props
   * @property {UnpublishedEntry} entry Unpublished entry being edited.
   * @property {() => Promise<boolean>} [save] Function that saves the draft as the Save button
   * does, once the entry’s date has been set to the publish time, resolving to whether it was
   * saved. The schedule follows the entry to the commit saved.
   */

  const entryDraft = getEntryDraftContext();

  /** @type {Props} */
  let { entry, save = undefined } = $props();

  let open = $state(false);
  /** Time picked, in the input’s format. */
  let value = $state('');
  /** Whether to set the entry’s date to the publish time. */
  let setDate = $state(true);

  const runner = new TaskRunner({ fallbackMessageKey: 'workflow.publishing_entry_failed' });
  const schedule = $derived(getMatchingSchedule(entry));
  const pending = $derived(isSchedulePending(entry));
  const publishing = $derived(schedule?.status === 'publishing');
  const badge = $derived(getScheduleBadge(entry));
  // Publishing a removal is what deletes the entry
  const deletion = $derived(entry.workflow.status === 'pending_deletion');
  const dialogTitle = $derived(
    _(deletion ? 'additions.schedules.deletion_dialog_title' : 'additions.schedules.dialog_title'),
  );
  const publishAt = $derived(value ? new Date(value) : undefined);
  // The field the entry’s date can be set in, if it has one
  const dateField = $derived(
    save && entryDraft.current && !deletion ? getEntryDateField(entryDraft.current) : undefined,
  );
  const inPast = $derived(!!publishAt && publishAt.getTime() <= Date.now());

  /**
   * Open the dialog with the time the entry is scheduled for, or an hour from now.
   */
  export const show = () => {
    runner.error = '';
    value = toDateTimeInputValue(
      schedule && pending ? parsePublishTime(schedule) : new Date(Date.now() + 60 * 60 * 1000),
    );
    open = true;
  };

  /**
   * Run a task from the dialog, keeping it open if it fails.
   * @param {() => Promise<void>} task Task.
   * @returns {Promise<boolean>} Whether it succeeded.
   */
  const runFromDialog = async (task) => {
    await runner.run(task);

    return !runner.error;
  };
</script>

<Dialog
  bind:open
  title={dialogTitle}
  okLabel={_(pending ? 'additions.schedules.reschedule' : 'additions.schedules.schedule')}
  okDisabled={!publishAt || inPast || publishing || runner.busy}
  cancelDisabled={runner.busy}
  onBeforeOk={() =>
    runFromDialog(async () => {
      const date = /** @type {Date} */ (publishAt);
      const draft = entryDraft.current;

      await scheduleEntry(entry, draft?.originalEntry, date, { draft });

      // Saved after it’s scheduled, so a save that fails leaves the schedule as checked. A
      // successful one moves it to the new commit
      if (dateField && setDate && draft && save) {
        setEntryDate(draft, dateField, date);

        // Nothing to save if the entry has that date already. After a failure, the toolbar has said
        // why, e.g. a field to fill in; the schedule stays as checked
        if (entryDraft.modified && !(await save())) {
          throw new Error('The entry’s date wasn’t saved.', {
            cause: { message: _('additions.schedules.date_not_saved') },
          });
        }
      }
    })}
>
  <div role="none" class="form">
    <ErrorMessage message={runner.error} />
    {#if badge && badge.state !== 'scheduled'}
      <p role="alert">{badge.title}</p>
    {/if}
    <p>
      {_(
        deletion
          ? 'additions.schedules.deletion_dialog_description'
          : 'additions.schedules.dialog_description',
      )}
    </p>
    <ReviewWarning pullRequest={entry.workflow.pullRequest} />
    <AttachedFiles {entry} />
    <UndescribedValues {entry} />
    <label>
      <span>{_('additions.schedules.publish_at')}</span>
      <DateTimeInput type="datetime-local" bind:value invalid={inPast} />
    </label>
    {#if inPast}
      <p role="alert">{_('additions.schedules.time_in_past')}</p>
    {/if}
    {#if dateField}
      <Checkbox
        bind:checked={setDate}
        label={_('additions.schedules.set_date', {
          values: { field: getFieldLabel({ config: dateField }) },
        })}
      />
    {/if}
    {#if schedule?.user}
      <p>{_('additions.schedules.scheduled_by', { values: { name: schedule.user.name } })}</p>
    {/if}
    {#if schedule && pending}
      <p>
        {_('additions.schedules.scheduled_for', { values: { date: formatPublishTime(schedule) } })}
      </p>
    {/if}
    <p class="note">
      {_(deletion ? 'additions.schedules.deletion_no_hooks' : 'additions.schedules.no_hooks')}
    </p>
  </div>
  {#snippet footerExtra()}
    {#if schedule}
      <Button
        variant="tertiary"
        label={_('additions.schedules.unschedule')}
        disabled={runner.busy || publishing}
        onclick={async () => {
          if (await runFromDialog(() => cancelSchedule(entry))) {
            open = false;
          }
        }}
      />
    {/if}
  {/snippet}
</Dialog>

<style>
  .form {
    display: flex;
    flex-direction: column;
    gap: 12px;
    max-width: 480px;

    p {
      margin: 0;
    }

    label {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }

    .note {
      color: var(--sui-color-text-secondary);
      font-size: var(--sui-font-size-sm);
    }
  }
</style>
