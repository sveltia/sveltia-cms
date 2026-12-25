import {
  DEFAULT_TRANSFORMATION_REGEX,
  FIELD_TAG_PREFIX_REGEX,
} from '$lib/services/common/template/constants';
import { getTemplateTags } from '$lib/services/common/template/tags';
import { stripFieldTagPrefix } from '$lib/services/common/template/utils';
import {
  findFields,
  getCanonicalSlugKey,
  hasField,
} from '$lib/services/config/parser/utils/fields';
import { addMessage } from '$lib/services/config/parser/utils/validator';
import { SINGLETONS_COLLECTION_NAME } from '$lib/services/contents/collection/constants';
import { MEDIA_FIELD_TYPES } from '$lib/services/contents/fields';
import { getRelationTargets } from '$lib/services/contents/fields/relation/helpers/targets';

/**
 * @import {
 * ConfigParserCollectors,
 * ConfigParserContext,
 * RelationFieldTarget,
 * } from '$lib/types/private';
 * @import { CmsConfig, Field, FieldKeyPath, RelationField } from '$lib/types/public';
 */

/**
 * Check whether what’s read from the entry a Relation field refers to is defined.
 * @param {RelationFieldTarget} target Relation field target.
 * @param {string} tag What’s read, e.g. `name`.
 * @param {CmsConfig | undefined} cmsConfig Site configuration, to find the related collection.
 * @returns {boolean} Result.
 */
const hasTargetReference = (target, tag, cmsConfig) => {
  const { collection: collectionName, file: fileName } = target;

  const collection =
    collectionName === SINGLETONS_COLLECTION_NAME
      ? { name: collectionName, files: cmsConfig?.singletons }
      : cmsConfig?.collections?.find((c) => 'name' in c && c.name === collectionName);

  const file = fileName
    ? /** @type {any} */ (collection)?.files?.find((/** @type {any} */ f) => f.name === fileName)
    : undefined;

  const refFields = /** @type {any} */ (fileName ? file : collection)?.fields;

  // A missing collection, file or field list is reported with the Relation field itself
  if (!collection || !refFields?.length) {
    return true;
  }

  const key = stripFieldTagPrefix(tag);

  return (
    hasField(refFields, key) ||
    key === getCanonicalSlugKey({ cmsConfig, collection: /** @type {any} */ (collection), file }) ||
    // eslint-disable-next-line no-use-before-define
    hasReference(refFields, key, cmsConfig)
  );
};

/**
 * Check whether a key path reaching into what a Relation or Select field refers to with `.@`, e.g.
 * `author.@name` or `test.@label`, is valid: the field is defined, and so is what’s read from it.
 * @param {Field[]} fields Fields the key path starts from.
 * @param {FieldKeyPath} keyPath Key path.
 * @param {CmsConfig | undefined} cmsConfig Site configuration, to find the related collection.
 * @returns {boolean} Result.
 */
export const hasReference = (fields, keyPath, cmsConfig) => {
  for (let index = keyPath.indexOf('.@'); index !== -1; index = keyPath.indexOf('.@', index + 1)) {
    const tag = keyPath.slice(index + 2);

    const isValid = findFields(fields, keyPath.slice(0, index)).some((field) => {
      const subField = 'field' in field ? field.field : undefined;
      const target = /** @type {Field} */ (subField ?? field);

      if (target.widget === 'select') {
        return tag === 'label' || tag === 'value';
      }

      if (target.widget !== 'relation') {
        return false;
      }

      if (tag === 'slug' || tag === 'locale') {
        return true;
      }

      // With the `collections` option, the field has to be in any of them
      return getRelationTargets(/** @type {RelationField} */ (target)).some((relationTarget) =>
        hasTargetReference(relationTarget, tag, cmsConfig),
      );
    });

    if (isValid) {
      return true;
    }
  }

  return false;
};

/**
 * Check that the fields an option refers to are defined, and report each one that isn’t. The
 * option is either a template, whose `{{tags}}` are checked, or a list of key paths.
 * @param {object} args Arguments.
 * @param {string} args.option Name of the option, for the message.
 * @param {any} [args.template] Template to check, e.g. `{{year}}-{{title}}`. A value of another
 * type is reported against the JSON schema, so it’s ignored here.
 * @param {any} [args.keyPaths] Key path or key paths to check instead of a template.
 * @param {string[]} [args.specialTags] Template tags that the runtime handles without reading a
 * field, such as `slug`. A tag with the `fields.` prefix always refers to a field, so `slug` can be
 * special while `fields.slug` is the field of that name.
 * @param {boolean} [args.prefixedOnly] Whether only the tags with the explicit `fields.` prefix
 * refer to fields, as in a template whose bare tags mean something else.
 * @param {'error' | 'warning'} [args.type] Type of the message reported for a missing field.
 * Defaults to an error.
 * @param {boolean} [args.allowReferences] Whether the template can reach into what a Relation or
 * Select field refers to with `.@`, which only a template for display can.
 * @param {string} [args.strKey] Key of the message reported for a missing field. The message can
 * use the `option` and `name` values.
 * @param {Field[]} args.fields Fields the option can refer to.
 * @param {ConfigParserContext} args.context Context.
 * @param {ConfigParserCollectors} args.collectors Collectors.
 */
export const checkFieldReferences = ({
  option,
  template,
  keyPaths,
  specialTags = [],
  prefixedOnly = false,
  type,
  allowReferences = false,
  strKey = 'option_field_not_found',
  fields,
  context,
  collectors,
}) => {
  /** @type {string[]} */
  const references = [];

  if (typeof template === 'string') {
    getTemplateTags(template).forEach(({ content: tag, name: keyPath }) => {
      if (
        DEFAULT_TRANSFORMATION_REGEX.test(tag) ||
        (prefixedOnly && !FIELD_TAG_PREFIX_REGEX.test(keyPath)) ||
        specialTags.includes(keyPath)
      ) {
        return;
      }

      references.push(keyPath);
    });
  } else {
    /** @type {any[]} */ (Array.isArray(keyPaths) ? keyPaths : [keyPaths]).forEach((keyPath) => {
      if (typeof keyPath === 'string' && keyPath) {
        references.push(keyPath);
      }
    });
  }

  references.forEach((keyPath) => {
    const key = stripFieldTagPrefix(keyPath);

    if (
      !hasField(fields, key) &&
      !(allowReferences && hasReference(fields, key, context.cmsConfig))
    ) {
      addMessage({
        type,
        strKey,
        values: { option, name: keyPath },
        context,
        collectors,
      });
    }
  });
};

/**
 * Check that the `thumbnail` option of a List or Object field names an Image or File subfield. Any
 * other field type is skipped at runtime, so no thumbnail is shown.
 * @param {object} args Arguments.
 * @param {any} args.thumbnail The `thumbnail` option. A value of another type is reported against
 * the JSON schema, so it’s ignored here.
 * @param {Field[]} args.fields Subfields the option can refer to.
 * @param {ConfigParserContext} args.context Context.
 * @param {ConfigParserCollectors} args.collectors Collectors.
 */
export const checkThumbnailField = ({ thumbnail, fields, context, collectors }) => {
  checkFieldReferences({ option: 'thumbnail', keyPaths: thumbnail, fields, context, collectors });

  if (typeof thumbnail !== 'string' || !thumbnail) {
    return;
  }

  // A name shared by the subfields of several variable types resolves to each of them, and the
  // runtime looks the field up per item type, so any Image or File field among them will do
  const fieldTypes = findFields(fields, stripFieldTagPrefix(thumbnail)).map(
    ({ widget: fieldType = 'string' }) => fieldType,
  );

  // A missing field is reported above
  if (fieldTypes.length && !fieldTypes.some((fieldType) => MEDIA_FIELD_TYPES.includes(fieldType))) {
    addMessage({
      strKey: 'thumbnail_field_not_media',
      values: { name: thumbnail, widget: fieldTypes[0] },
      context,
      collectors,
    });
  }
};
