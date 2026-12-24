/**
 * A choice of the list of entry templates offered for the `default_template` option.
 * @typedef {object} TemplateChoice
 * @property {string} value Template ID, which is the value of the option.
 * @property {string} label Text to show.
 */

/**
 * @import { EntryTemplate } from '$lib/types/private';
 */

/**
 * Check whether the `default_template` option can be a list to choose from, rather than a text
 * input, which lets an ID be entered ahead of adding the file.
 * @param {EntryTemplate[]} templates Templates of the collection.
 * @param {unknown} value Value of the option.
 * @returns {boolean} Result. A value that isn’t a string can’t be shown in a list.
 */
export const canListTemplates = (templates, value) =>
  !!templates.length && (value === undefined || typeof value === 'string');

/**
 * Get the templates to choose from. A configured ID matching none of them is added as it is, so
 * it stays selected rather than being lost.
 * @param {EntryTemplate[]} templates Templates of the collection.
 * @param {unknown} value Value of the option.
 * @returns {TemplateChoice[]} Choices, without the one leaving the option out.
 */
export const getTemplateChoices = (templates, value) => {
  const choices = templates.map(({ id, label }) => ({
    value: id,
    label: label === id ? id : `${label} (${id})`,
  }));

  if (typeof value === 'string' && value !== '' && !templates.some(({ id }) => id === value)) {
    choices.push({ value, label: value });
  }

  return choices;
};
