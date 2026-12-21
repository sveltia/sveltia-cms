/**
 * Answers of the AI Assistant, where the model writes the changes it proposes in a code block.
 */

import { isObject } from '@sveltia/utils/object';

/**
 * @import { InternalLocaleCode } from '$lib/types/private';
 * @import { FieldKeyPath } from '$lib/types/public';
 */

/**
 * Change proposed by the model.
 * @typedef {object} EditProposal
 * @property {InternalLocaleCode} [locale] Locale. Default: the one being edited.
 * @property {FieldKeyPath} keyPath Key path of the field.
 * @property {any} value New value, as the model has written it.
 */

/**
 * Language of the code block the model writes its changes in.
 */
export const EDITS_LANGUAGE = 'sveltia-edits';

/**
 * Regular expression matching a code block with changes in a complete answer. A line in it can’t
 * end with a fence before the closing one, as a line break in a JSON string is escaped. A model can
 * put the closing fence right after the JSON, or leave it out at the end of the answer.
 */
const EDITS_BLOCK_REGEX = new RegExp(
  `^[ \\t]*\`{3,}${EDITS_LANGUAGE}[ \\t]*\\n(?<json>[\\s\\S]*?)(?:\`{3,}[ \\t]*$|(?![\\s\\S]))`,
  'gm',
);

/**
 * Regular expression matching a finished code block with changes in an answer that is still coming,
 * where a fence anywhere but on a line of its own may turn out to be in the middle of a value.
 */
const FINISHED_EDITS_BLOCK_REGEX = new RegExp(
  `^[ \\t]*\`{3,}${EDITS_LANGUAGE}[ \\t]*\\n(?<json>[\\s\\S]*?)^[ \\t]*\`{3,}[ \\t]*$`,
  'gm',
);

/**
 * Check whether a value is a change the model has proposed.
 * @param {unknown} value Value.
 * @returns {value is EditProposal} Result.
 */
const isEditProposal = (value) =>
  isObject(value) &&
  typeof value.keyPath === 'string' &&
  'value' in value &&
  (value.locale === undefined || typeof value.locale === 'string');

/**
 * Split an answer of the model into what to show and the changes proposed in it.
 * @param {string} answer Answer.
 * @param {RegExp} [blockRegex] Regular expression matching the code blocks.
 * @returns {{ text: string, proposals: EditProposal[], unreadable: boolean }} Text without the code
 * blocks, the changes, and whether any of them couldn’t be read.
 */
export const parseAnswer = (answer, blockRegex = EDITS_BLOCK_REGEX) => {
  /** @type {EditProposal[]} */
  const proposals = [];
  let unreadable = false;

  const text = answer.replaceAll('\r\n', '\n').replace(blockRegex, (_match, json) => {
    try {
      const items = JSON.parse(json);

      (Array.isArray(items) ? items : [items]).forEach((item) => {
        if (isEditProposal(item)) {
          proposals.push(item);
        } else {
          unreadable = true;
        }
      });
    } catch {
      unreadable = true;
    }

    return '';
  });

  return { text: text.trim(), proposals, unreadable };
};

/**
 * Regular expression matching an unfinished code block with changes at the end of an answer that
 * is still coming, or the beginning of a fence that may turn out to be one.
 */
const PARTIAL_EDITS_BLOCK_REGEX = new RegExp(
  `^[ \\t]*(?:\`{1,2}|\`{3,}(?:${EDITS_LANGUAGE}[ \\t]*\\n[\\s\\S]*|[\\w-]*))$(?![\\s\\S])`,
  'm',
);

/**
 * Get what to show of an answer that is still coming. The changes are only shown once all of them
 * are there.
 * @param {string} answer Answer so far.
 * @returns {{ text: string, editing: boolean }} Text, and whether the model is writing changes.
 */
export const parsePartialAnswer = (answer) => {
  const { text, proposals } = parseAnswer(answer, FINISHED_EDITS_BLOCK_REGEX);
  const visibleText = text.replace(PARTIAL_EDITS_BLOCK_REGEX, '').trim();

  return {
    text: visibleText,
    editing: proposals.length > 0 || text.slice(visibleText.length).includes(EDITS_LANGUAGE),
  };
};
