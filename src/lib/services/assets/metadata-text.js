import { isObject } from '@sveltia/utils/object';
import { sanitize } from 'isomorphic-dompurify';

import { getStoredFocalPoint, normalizeFocalPoint } from '$lib/services/assets/focal-point';
import { serializeAssetMetadata } from '$lib/services/assets/metadata';
import { isHttpURL, LINK_SANITIZE_OPTIONS } from '$lib/services/utils/string';

/**
 * @import { EditableAssetMetadata } from '$lib/types/private';
 */

/**
 * Set the text keyed by locale at the given key of the given metadata, such as the alternative
 * text, keeping the text in a locale the site no longer has. Empty text is left out, and so is the
 * key once nothing is left.
 * @param {Record<string, any>} data Metadata, changed in place.
 * @param {string} key Key, e.g. `alt`.
 * @param {Record<string, string>} values New text keyed by locale.
 */
const setLocalizedText = (data, key, values) => {
  const entries = Object.entries({ ...(isObject(data[key]) ? data[key] : {}), ...values }).filter(
    ([, value]) => typeof value === 'string' && !!value.trim(),
  );

  if (entries.length) {
    data[key] = Object.fromEntries(entries.map(([locale, value]) => [locale, value.trim()]));
  } else {
    delete data[key];
  }
};

/**
 * Set the values of the custom properties in the given metadata, keeping the other properties. A
 * string is trimmed, and an empty one removes the value, and so does a localized value with no text
 * left. The `fields` object goes once nothing is left in it.
 * @param {Record<string, any>} data Metadata, changed in place.
 * @param {Record<string, any>} values Values keyed by property name.
 */
const setCustomFieldValues = (data, values) => {
  /** @type {Record<string, any>} */
  const fields = isObject(data.fields) ? { ...data.fields } : {};

  Object.entries(values).forEach(([name, value]) => {
    if (typeof value === 'number' || typeof value === 'boolean') {
      fields[name] = value;

      return;
    }

    if (isObject(value)) {
      setLocalizedText(fields, name, value);

      return;
    }

    const text = typeof value === 'string' ? value.trim() : '';

    if (text) {
      fields[name] = text;
    } else {
      delete fields[name];
    }
  });

  if (Object.keys(fields).length) {
    data.fields = fields;
  } else {
    delete data.fields;
  }
};

/**
 * Create the text of an asset metadata file with the given values. The properties of the file the
 * CMS doesn’t edit, such as the source of a stock photo, or anything added outside the CMS, are
 * kept as they are, and so is the alternative text in a locale the site no longer has.
 * @param {object} args Arguments.
 * @param {string} [args.text] Text of the current file, if any.
 * @param {EditableAssetMetadata} args.values New values. Empty values are left out.
 * @returns {string | undefined} Text of the file, or `undefined` if there’s nothing left to keep.
 */
export const createAssetMetadataText = ({
  text,
  values: { credit, alt, description, license, fields, tags, focus },
}) => {
  /** @type {Record<string, any>} */
  let data = {};

  try {
    const parsed = text ? JSON.parse(text) : {};

    if (isObject(parsed)) {
      data = parsed;
    }
  } catch {
    // A file that can’t be read is written anew
  }

  if (credit !== undefined) {
    const sanitizedCredit = sanitize(credit.trim(), LINK_SANITIZE_OPTIONS).trim();

    if (sanitizedCredit) {
      data.credit = sanitizedCredit;
    } else {
      delete data.credit;
    }
  }

  if (alt) {
    setLocalizedText(data, 'alt', alt);
  }

  if (description) {
    setLocalizedText(data, 'description', description);
  }

  if (license) {
    const name = license.name.trim();
    const url = license.url.trim();

    if (name) {
      // Only a web page can be linked to
      data.license = { name, ...(isHttpURL(url) ? { url } : {}) };
    } else {
      delete data.license;
    }
  }

  if (fields) {
    setCustomFieldValues(data, fields);
  }

  if (tags) {
    // A tag from a collection can be a number, e.g. an entry ID
    const tagList = [...new Set(tags.map((tag) => String(tag).trim()).filter(Boolean))];

    if (tagList.length) {
      data.tags = tagList;
    } else {
      delete data.tags;
    }
  }

  if (focus !== undefined) {
    // The center is where the focal point is when none is set, so it isn’t written
    const point = focus ? getStoredFocalPoint(normalizeFocalPoint(focus)) : undefined;

    if (point) {
      data.focus = point;
    } else {
      delete data.focus;
    }
  }

  return Object.keys(data).length ? serializeAssetMetadata(data) : undefined;
};
