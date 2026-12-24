import { _ } from '@sveltia/i18n';

import { getWorkflowErrorMessage } from '$lib/services/workflow/errors';
import { getUnmovedEntry } from '$lib/services/workflow/recheck';

/**
 * @import { UnpublishedEntry } from '$lib/types/private';
 * @import { ToastMessages } from '$lib/services/workflow/board-page';
 */

/**
 * Create the state behind the actions performed on the Editorial Workflow board: the toast
 * notification reporting them, and the branches with an action in flight. Each page has its own.
 * @returns {{
 * readonly toastStatus: 'info' | 'success' | 'error',
 * readonly toastMessage: string,
 * showToast: boolean,
 * readonly busyBranches: string[],
 * notify: (status: 'info' | 'success' | 'error', message: string) => void,
 * reportRequest: (request: Promise<any>, messages: ToastMessages, onSettled: () => void,
 * getErrorMessage?: (ex: any) => string) => Promise<void>,
 * runAction: (branch: string, request: Promise<any>, messages: ToastMessages,
 * getErrorMessage: (ex: any, fallback: string) => string) => Promise<void>,
 * checkEntry: (args: { entry: UnpublishedEntry, validate: () => Promise<boolean>,
 * blockedKey: string, failureKey: string }) => Promise<UnpublishedEntry | undefined>,
 * }} State and functions. `showToast` can be written, as the toast hides itself.
 */
export const createBoardActions = () => {
  /** @type {'info' | 'success' | 'error'} */
  let toastStatus = $state('info');
  let toastMessage = $state('');
  let showToast = $state(false);
  /**
   * Branches of the entries with an action in flight. `$state.raw` because the list is replaced
   * rather than mutated.
   * @type {string[]}
   */
  let busyBranches = $state.raw([]);
  /**
   * Branches of the entries being validated before an action. Kept apart from the ones above, so an
   * action settling doesn’t end the busy state of a validation of the same entry, or vice versa.
   * @type {string[]}
   */
  let validatingBranches = $state.raw([]);

  /**
   * Show the given message with a toast notification.
   * @param {'info' | 'success' | 'error'} status Status of the message.
   * @param {string} message Localized message.
   */
  const notify = (status, message) => {
    toastStatus = status;
    toastMessage = message;
    showToast = true;
  };

  /**
   * Report the progress and the result of a request with a toast notification.
   * @param {Promise<any>} request Request being performed.
   * @param {ToastMessages} messages I18n string keys for each state.
   * @param {() => void} onSettled Function called once the request has settled.
   * @param {(ex: any) => string} [getErrorMessage] Function returning the localized message for
   * the given failure. The `error` message by default.
   */
  const reportRequest = async (
    request,
    messages,
    onSettled,
    getErrorMessage = () => _(messages.error),
  ) => {
    notify('info', _(messages.info));

    // The toast is shown again with the result in case it has already been dismissed while the
    // request was in flight
    try {
      await request;
      notify('success', _(messages.success));
    } catch (/** @type {any} */ ex) {
      notify('error', getErrorMessage(ex));
      // eslint-disable-next-line no-console
      console.error(ex);
    } finally {
      onSettled();
    }
  };

  /**
   * Report the progress and the result of an action on a pull request with a toast notification.
   * The controls for the pull request stay disabled until the request settles, so a second action
   * can’t be started against it while the first one is still in flight.
   * @param {string} branch Branch of the pull request. The busy state is keyed on it rather than on
   * the entry object, which is replaced in the store once the request completes.
   * @param {Promise<any>} request Request being performed.
   * @param {ToastMessages} messages I18n string keys for each state.
   * @param {(ex: any, fallback: string) => string} getErrorMessage Function returning the message
   * for a failure, which says why when trying again wouldn’t fix it, e.g. a publish refused over
   * what the pull request holds, or another request open from the branch. Entries and asset pull
   * requests have their own.
   */
  const runAction = async (branch, request, messages, getErrorMessage) => {
    busyBranches = [...busyBranches, branch];

    await reportRequest(
      request,
      messages,
      () => {
        busyBranches = busyBranches.filter((_branch) => _branch !== branch);
      },
      (ex) => getErrorMessage(ex, messages.error),
    );
  };

  /**
   * Validate an entry before acting on it, keeping its card busy meanwhile. The entry can be saved
   * as a draft with its required fields left empty, so it has to be checked before it moves towards
   * being published. The action is dropped if the entry has left the board or changed stage by the
   * time the validation is over.
   * @param {object} args Arguments.
   * @param {UnpublishedEntry} args.entry Entry.
   * @param {() => Promise<boolean>} args.validate Validation function.
   * @param {string} args.blockedKey I18n string key of the message for an invalid entry.
   * @param {string} args.failureKey I18n string key of the message for a failed validation.
   * @returns {Promise<UnpublishedEntry | undefined>} Entry to act on, or `undefined` if the action
   * isn’t to be run.
   */
  const checkEntry = async ({ entry, validate, blockedKey, failureKey }) => {
    const { branch } = entry.workflow.pullRequest;

    validatingBranches = [...validatingBranches, branch];

    try {
      const valid = await validate();
      const currentEntry = getUnmovedEntry(entry);

      if (currentEntry && !valid) {
        notify('error', _(blockedKey));

        return undefined;
      }

      return currentEntry;
    } catch (/** @type {any} */ ex) {
      // eslint-disable-next-line no-console
      console.error(ex);
      notify('error', getWorkflowErrorMessage(ex, failureKey));

      return undefined;
    } finally {
      validatingBranches = validatingBranches.filter((_branch) => _branch !== branch);
    }
  };

  return {
    /* eslint-disable jsdoc/require-jsdoc -- described above */
    get toastStatus() {
      return toastStatus;
    },
    get toastMessage() {
      return toastMessage;
    },
    get showToast() {
      return showToast;
    },
    set showToast(value) {
      showToast = value;
    },
    get busyBranches() {
      return [...busyBranches, ...validatingBranches];
    },
    /* eslint-enable jsdoc/require-jsdoc */
    notify,
    reportRequest,
    runAction,
    checkEntry,
  };
};
