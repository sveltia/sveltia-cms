import { getAssetMetadataLocales } from '$lib/services/assets/data/metadata';
import { getStoredFocalPoint } from '$lib/services/assets/focal-point';
import { getFocalPointImageURL } from '$lib/services/assets/focal-point-image';
import {
  getAssetMetadataFields,
  getFieldEditValue,
  getFieldValue,
  parseNumberText,
} from '$lib/services/assets/metadata-fields';
import { isHttpURL } from '$lib/services/utils/string';

/**
 * @import { NormalizedAssetMetadataField } from '$lib/services/assets/metadata-fields';
 * @import {
 * Asset,
 * AssetFocalPoint,
 * AssetMetadata,
 * EditableAssetMetadata,
 * } from '$lib/types/private';
 * @import {
 * CombinedImageAnalysisResult,
 * SingleImageAnalysisRequest,
 * } from '$lib/services/integrations/ai/image-analysis';
 */

/**
 * Values of the Edit Metadata dialog, as they’re edited.
 * @typedef {object} AssetMetadataFormValues
 * @property {string} credit Credit HTML.
 * @property {Record<string, string>} alt Alternative text, keyed by locale.
 * @property {Record<string, string>} description Description, keyed by locale.
 * @property {string} licenseName License name.
 * @property {string} licenseURL License URL.
 * @property {Record<string, any>} customFields Values of the custom properties, keyed by name: text
 * for a `string`, `text`, `number` or `select` value, a boolean or `undefined`, or text keyed by
 * locale for a localized value. See {@link getFieldEditValue}.
 * @property {string[]} tags Tags.
 * @property {AssetFocalPoint | undefined} focus Focal point of an image, or `undefined` for the
 * center.
 */

/**
 * Get the text keyed by locale to edit for each of the given locales.
 * @param {Record<string, string> | undefined} text Stored text keyed by locale.
 * @param {string[]} locales Locales.
 * @returns {Record<string, string>} Text, empty for a locale without any.
 */
const getLocalizedEditValues = (text, locales) =>
  Object.fromEntries(locales.map((locale) => [locale, text?.[locale] ?? '']));

/**
 * State of the Edit Metadata dialog of an asset: the values being edited, along with the values the
 * dialog was opened with, to tell whether anything has changed and which custom properties to save.
 */
export class AssetMetadataForm {
  /** Credit HTML. */
  credit = $state('');

  /**
   * Alternative text, keyed by locale.
   * @type {Record<string, string>}
   */
  alt = $state({});

  /**
   * Description, keyed by locale.
   * @type {Record<string, string>}
   */
  description = $state({});

  /** License name. */
  licenseName = $state('');

  /** License URL. */
  licenseURL = $state('');

  /**
   * Values of the custom properties. See {@link AssetMetadataFormValues}.
   * @type {Record<string, any>}
   */
  customFields = $state({});

  /**
   * Tags.
   * @type {string[]}
   */
  tags = $state([]);

  /**
   * Focal point of an image, or `undefined` for the center.
   * @type {AssetFocalPoint | undefined}
   */
  focus = $state();

  /**
   * URL of the image to set the focal point on, if the asset is one. It’s set once the image has
   * been retrieved, which may be after the dialog has opened.
   * @type {string | undefined}
   */
  imageSrc = $state();

  /** Text of the New Tag box. */
  newTag = $state('');

  /**
   * Values the dialog was opened with.
   * @type {AssetMetadataFormValues}
   */
  initialValues;

  /**
   * Custom properties, as they were when the dialog was opened.
   * @type {NormalizedAssetMetadataField[]}
   */
  fields;

  /**
   * Locales the alternative text, the description and the localized custom properties are written
   * in: the site’s locales, or the default locale key.
   * @type {string[]}
   */
  locales;

  /**
   * Create the state of the dialog with the given metadata.
   * @param {object} args Arguments.
   * @param {AssetMetadata | undefined} args.metadata Current metadata of the asset.
   * @param {NormalizedAssetMetadataField[]} [args.fields] Custom properties. Default: those the
   * `fields` media library option defines.
   * @param {string[]} [args.locales] Locales of the site, or the default locale key. Default: those
   * of the configuration.
   */
  constructor({
    metadata,
    fields = getAssetMetadataFields(),
    locales = getAssetMetadataLocales(),
  }) {
    this.fields = fields;
    this.locales = locales;

    this.initialValues = {
      credit: metadata?.credit ?? '',
      alt: getLocalizedEditValues(metadata?.alt, locales),
      description: getLocalizedEditValues(metadata?.description, locales),
      licenseName: metadata?.license?.name ?? '',
      licenseURL: metadata?.license?.url ?? '',
      customFields: Object.fromEntries(
        fields.map((field) => [
          field.name,
          getFieldEditValue(field, getFieldValue(metadata?.fields, field.name), locales),
        ]),
      ),
      tags: metadata?.tags ?? [],
      focus: metadata?.focus,
    };

    this.credit = this.initialValues.credit;
    this.alt = { ...this.initialValues.alt };
    this.description = { ...this.initialValues.description };
    this.licenseName = this.initialValues.licenseName;
    this.licenseURL = this.initialValues.licenseURL;
    this.customFields = structuredClone(this.initialValues.customFields);
    this.tags = [...this.initialValues.tags];
    this.focus = this.initialValues.focus ? { ...this.initialValues.focus } : undefined;
  }

  /**
   * Whether the focal point has been moved. Moving it back to the center, where it is when none is
   * set, isn’t a change for an image without one.
   */
  focusChanged = $derived.by(
    () =>
      JSON.stringify(getStoredFocalPoint(this.focus)) !==
      JSON.stringify(getStoredFocalPoint(this.initialValues.focus)),
  );

  /** Whether nothing has been edited. */
  unchanged = $derived.by(() => {
    const { initialValues } = this;

    return (
      this.credit === initialValues.credit &&
      this.locales.every(
        (locale) =>
          this.alt[locale] === initialValues.alt[locale] &&
          this.description[locale] === initialValues.description[locale],
      ) &&
      this.licenseName === initialValues.licenseName &&
      this.licenseURL === initialValues.licenseURL &&
      JSON.stringify(this.customFields) === JSON.stringify(initialValues.customFields) &&
      this.tags.join('\n') === initialValues.tags.join('\n') &&
      !this.focusChanged
    );
  });

  /**
   * Whether the license URL can’t be saved: one that isn’t a web page, or one without a license
   * name, either of which would be left out.
   */
  licenseURLInvalid = $derived.by(() => {
    const url = this.licenseURL.trim();

    return !!url && (!this.licenseName.trim() || !isHttpURL(url));
  });

  /** Names of the edited `number` properties whose text can’t be read as a number. */
  invalidNumberFields = $derived.by(() =>
    this.fields
      .filter(({ name, widget }) => {
        const value = this.customFields[name];

        // An untouched value isn’t saved, so it doesn’t keep the dialog from being saved
        return (
          widget === 'number' &&
          value !== this.initialValues.customFields[name] &&
          typeof value === 'string' &&
          Number.isNaN(parseNumberText(value))
        );
      })
      .map(({ name }) => name),
  );

  /** Whether the values can be saved: something has been edited, and nothing is invalid. */
  canSave = $derived(
    !this.unchanged && !this.licenseURLInvalid && !this.invalidNumberFields.length,
  );

  /**
   * Retrieve the image to set the focal point on, if the asset being edited is one, and show it in
   * the dialog. It’s called once the dialog has opened, so the dialog doesn’t wait for a download.
   * See {@link getFocalPointImageURL}.
   * @param {object} source Asset or file being edited.
   * @param {Asset} [source.asset] Repository asset.
   * @param {File} [source.file] File selected but not saved yet.
   * @param {string} [source.value] Field value: the blob URL of an unsaved file.
   */
  loadImage = async (source) => {
    this.imageSrc = await getFocalPointImageURL(source);
  };

  /**
   * Add the tag typed in the New Tag box, unless the asset has it already, and clear the box.
   */
  addNewTag = () => {
    this.addTags([this.newTag.trim()]);
    this.newTag = '';
  };

  /**
   * Add the given tags, leaving out any the asset has already.
   * @param {string[]} tags Tags.
   */
  addTags = (tags) => {
    this.tags = [
      ...this.tags,
      ...tags.filter((tag, i) => tag && !this.tags.includes(tag) && tags.indexOf(tag) === i),
    ];
  };

  /**
   * Get the image shown in the dialog, for an AI model to describe.
   * @returns {Promise<Blob>} Image.
   */
  getImage = async () => (await fetch(/** @type {string} */ (this.imageSrc))).blob();

  /**
   * Get what an AI model can fill in: the alternative text and the description in the locales
   * without any, the tags if there are none, and the focal point if it’s at the center.
   * @param {SingleImageAnalysisRequest} [tagRequest] Request for tags, if any can be suggested.
   * @returns {SingleImageAnalysisRequest[]} Requests, which are empty if nothing is missing.
   */
  getMissingRequests = (tagRequest) => [
    .../** @type {const} */ (['alt', 'description']).flatMap((property) => {
      const locales = this.locales.filter((locale) => !this[property][locale].trim());

      return locales.length ? [{ property, locales }] : [];
    }),
    ...(tagRequest && !this.tags.length ? [tagRequest] : []),
    ...(getStoredFocalPoint(this.focus) ? [] : [{ property: /** @type {const} */ ('focus') }]),
  ];

  /**
   * Fill in what an AI model has generated, leaving alone anything entered in the meantime.
   * @param {CombinedImageAnalysisResult} result Result of the {@link getMissingRequests}.
   */
  fillMissing = ({ alt, description, tags, focus }) => {
    Object.entries({ alt, description }).forEach(([property, texts = {}]) => {
      const values = this[/** @type {'alt' | 'description'} */ (property)];

      Object.entries(texts).forEach(([locale, text]) => {
        if (!values[locale].trim()) {
          values[locale] = text;
        }
      });
    });

    if (tags && !this.tags.length) {
      this.addTags(tags);
    }

    if (focus && !getStoredFocalPoint(this.focus)) {
      this.focus = focus;
    }
  };

  /**
   * Get the values to save. Only the custom properties edited in the dialog are included, so a
   * value stored in another shape, e.g. localized text of a property no longer localized, stays as
   * it is until it’s edited. A number is saved as one, and an empty value removes the property.
   * @returns {EditableAssetMetadata} Values.
   */
  getValues = () => ({
    credit: this.credit,
    alt: { ...this.alt },
    description: { ...this.description },
    license: { name: this.licenseName, url: this.licenseURL },
    fields: Object.fromEntries(
      this.fields.flatMap(({ name, widget }) => {
        const value = $state.snapshot(this.customFields[name]);

        if (JSON.stringify(value) === JSON.stringify(this.initialValues.customFields[name])) {
          return [];
        }

        // A number that can’t be read keeps the dialog from being saved
        if (widget === 'number' && typeof value === 'string') {
          return [[name, parseNumberText(value) ?? '']];
        }

        return [[name, value]];
      }),
    ),
    tags: [...this.tags],
    // Only when it has been moved, so a file without one isn’t given the center
    ...(this.focusChanged ? { focus: this.focus ? { ...this.focus } : null } : {}),
  });
}
