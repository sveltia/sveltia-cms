/**
 * Reruns of the validators registered with the `CMS.registerValidator()` API as a draft is edited.
 */

import {
  applyValidatorErrors,
  getMatchingValidators,
  getSignature,
  isSameSignature,
  runValidators,
} from '$lib/services/contents/draft/validate/validators';
import { ENTRY_KEY, setValidatorMessages } from '$lib/services/contents/draft/validate/validity';

/**
 * @import { EntryDraft } from '$lib/types/private';
 */

/** Time to wait after an edit before the validators are run again, in milliseconds. */
const RERUN_DELAY = 300;
/**
 * Debounce timers and abort controllers of the reruns, keyed by draft. A draft is only in the map
 * while its validators are to be rerun as it’s edited.
 * @type {WeakMap<EntryDraft, { timer?: any, controller?: AbortController }>}
 */
const rerunStates = new WeakMap();

/**
 * Remove the errors reported by validators from a draft, leaving the built-in results alone.
 * @param {EntryDraft} draft Entry draft, modified in place.
 */
const removeValidatorErrors = ({ validities, validationMessages }) => {
  Object.entries(validities).forEach(([locale, localeValidities]) => {
    Object.entries(localeValidities).forEach(([keyPath, validity]) => {
      const { validatorMessages } = validity;

      if (!validatorMessages) {
        return;
      }

      if (keyPath === ENTRY_KEY) {
        delete localeValidities[keyPath];

        return;
      }

      localeValidities[keyPath] = setValidatorMessages(validity);

      const messages = validationMessages[locale]?.[keyPath];

      // The validator messages are the last ones
      if (messages) {
        validationMessages[locale][keyPath] = messages.slice(0, -validatorMessages.length);
      }
    });
  });
};

/**
 * Stop rerunning the validators as a draft is edited, aborting a rerun in flight.
 * @param {EntryDraft} draft Entry draft.
 */
export const stopValidatorReruns = (draft) => {
  const state = rerunStates.get(draft);

  if (state) {
    clearTimeout(state.timer);
    state.controller?.abort();
    rerunStates.delete(draft);
  }
};

/**
 * Rerun the validators as a draft is edited from now on.
 * @param {EntryDraft} draft Entry draft, just validated with validators.
 */
export const enableValidatorReruns = (draft) => {
  stopValidatorReruns(draft);
  rerunStates.set(draft, {});
};

/**
 * Rerun the validators after a while, so the messages reflect an edit. It does nothing unless the
 * last full validation of the draft ran validators, so it’s cheap enough to call on every
 * keystroke.
 * @param {EntryDraft} draft Entry draft.
 */
export const scheduleValidatorRerun = (draft) => {
  const state = rerunStates.get(draft);

  if (!state) {
    return;
  }

  clearTimeout(state.timer);
  // Whatever is in flight is now outdated
  state.controller?.abort();

  state.timer = setTimeout(async () => {
    const controller = new AbortController();
    const signature = getSignature(draft);

    state.controller = controller;

    const errors = await runValidators({
      draft,
      validators: getMatchingValidators(draft),
      signal: controller.signal,
    });

    // Another edit or a full validation has superseded this run
    if (controller.signal.aborted || rerunStates.get(draft) !== state) {
      return;
    }

    // The values can change without an edit to a field, e.g. a locale can be disabled
    if (!isSameSignature(signature, getSignature(draft))) {
      scheduleValidatorRerun(draft);

      return;
    }

    removeValidatorErrors(draft);
    applyValidatorErrors({
      errors,
      validities: draft.validities,
      validationMessages: draft.validationMessages,
    });
  }, RERUN_DELAY);
};
