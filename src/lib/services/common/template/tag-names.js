import { processNestedTemplates } from '$lib/services/common/template/nested';
import { splitTemplateTags } from '$lib/services/common/template/tags';
import { parseTransformations } from '$lib/services/common/transformations';

/**
 * Get the names of the template tags in the given template, including the ones in transformation
 * arguments, e.g. both `fields.title` and `author-name` for
 * `{{fields.title | default('{{author-name}}')}}`. An escaped tag isn’t one.
 * @param {string} template Template.
 * @returns {string[]} Tag names without transformations, in the order they appear, each tag
 * followed by those in its arguments. A name can appear more than once.
 */
export const getAllTagNames = (template) =>
  splitTemplateTags(template).tags.flatMap((placeholder) => {
    const { value, transformations } = parseTransformations(placeholder);
    /** @type {string[]} */
    const names = [value];

    processNestedTemplates(transformations, (innerTag) => {
      names.push(...getAllTagNames(`{{${innerTag}}}`));

      return '';
    });

    return names;
  });
