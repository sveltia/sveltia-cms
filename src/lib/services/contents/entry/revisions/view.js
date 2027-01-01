import { toRaw } from '@sveltia/utils/object';
import equal from 'fast-deep-equal';

import { filterRealValues } from '$lib/services/contents/draft';
import { getVisibleValues } from '$lib/services/contents/draft/conditions';
import { normalizeContentMap } from '$lib/services/contents/draft/create/normalize';
import { getDraftFieldArgs } from '$lib/services/contents/entry/fields';
import { getEntryContentMap } from '$lib/services/contents/entry/revisions/adapt';
import { diffContent, diffText } from '$lib/services/contents/entry/revisions/diff';
import { getDraftI18nConfig } from '$lib/services/contents/i18n/config';
import { getFieldLabel } from '$lib/services/contents/i18n/options';
import { getSnapshot } from '$lib/services/utils/state.svelte';

/**
 * @import { Entry, EntryDraft, InternalLocaleCode } from '$lib/types/private';
 * @import { Field } from '$lib/types/public';
 * @import { DiffRow, ValueDiff } from '$lib/services/contents/entry/revisions/diff';
 * @import { Revision } from '$lib/services/contents/entry/revisions/fetch';
 * @import { RevisionAdaptation } from '$lib/services/contents/entry/revisions/adapt';
 */

/**
 * The differences between two revisions in a locale.
 * @typedef {object} LocaleDiff
 * @property {InternalLocaleCode} locale Locale.
 * @property {ValueDiff[]} values Differences of the values the fields hold.
 * @property {ValueDiff[]} others Differences of the values no field holds now.
 */

/**
 * A notice about what restoring a revision does where the configuration has changed since.
 * @typedef {object} AdaptationNotice
 * @property {'kept_notice' | 'unconverted_notice' | 'dropped_notice'} key Message key.
 * @property {string} fields Names of the fields or properties concerned, separated by commas.
 */

/**
 * Check if a revision holds the same content as the given entry, which tells the revision that’s
 * current: typically the newest one, but not if the history is out of date, or if the entry being
 * edited is an unpublished one, whose content comes from its pull request rather than the history.
 * @param {Revision | undefined} revision Revision.
 * @param {Entry | undefined} entry Entry as it’s saved now.
 * @returns {boolean} Result.
 */
export const isSameContent = (revision, entry) =>
  !!revision?.entry &&
  !!entry &&
  equal(getEntryContentMap(revision.entry), getEntryContentMap(entry));

/**
 * Create a revision holding the unsaved draft, so the user’s edits can be compared with the saved
 * revisions. It has the content of the locales enabled in the draft, without the values of fields
 * hidden by their `condition` option, which aren’t going to be saved.
 * @param {EntryDraft} draft Entry draft of an existing entry.
 * @returns {Revision} Revision.
 */
export const createDraftRevision = (draft) => {
  const { originalEntry, currentLocales, currentValues } = draft;
  const entry = /** @type {Entry} */ (originalEntry);

  return {
    entry: {
      ...entry,
      locales: Object.fromEntries(
        Object.entries(currentValues)
          .filter(([locale]) => currentLocales[locale])
          .map(([locale, content]) => [
            locale,
            // The value map is wrapped in a proxy, which can’t be cloned
            {
              ...entry.locales[locale],
              content: getVisibleValues(draft, locale, toRaw(content)),
            },
          ]),
      ),
    },
    files: {},
    deleted: false,
    unparsable: false,
    unsaved: true,
  };
};

/**
 * Get the names of the files uploaded in the draft but not saved yet.
 * @param {EntryDraft} draft Entry draft.
 * @returns {Record<string, string>} Names, keyed by the blob URL the draft refers to each with.
 */
const getFileNames = (draft) =>
  Object.fromEntries(
    Object.entries(draft.files).map(([blobURL, { file }]) => [blobURL, file.name]),
  );

/**
 * Get the content of each locale of a revision, as it would be in the draft: with the values a
 * field added since lacks filled in, so they don’t show up as changes next to the draft, which has
 * them.
 * @param {Revision | undefined} revision Revision.
 * @param {EntryDraft} draft Entry draft.
 * @returns {Record<InternalLocaleCode, Record<string, any>>} Content.
 */
const getNormalizedContentMap = (revision, draft) =>
  normalizeContentMap({
    fields: draft.fields,
    // A copy, as it’s normalized in place. A revision kept in a state is a proxy
    contentMap: getSnapshot(getEntryContentMap(revision?.entry)),
    defaultLocale: draft.defaultLocale,
  });

/**
 * Get the content of a revision in a locale, as it’s to be compared. The internal properties the
 * editor adds to a draft aren’t part of the content, but whatever a file holds is, even a property
 * named like one, which has to be seen before it’s published.
 * @param {Revision | undefined} revision Revision.
 * @param {Record<InternalLocaleCode, Record<string, any>> | undefined} normalizedContentMap
 * Normalized content of the revision, if it’s to be compared normalized.
 * @param {InternalLocaleCode} locale Locale.
 * @returns {Record<string, any>} Content.
 */
const getComparedContent = (revision, normalizedContentMap, locale) => {
  const content = (normalizedContentMap ?? getEntryContentMap(revision?.entry))[locale] ?? {};

  return revision?.unsaved ? filterRealValues(content) : content;
};

/**
 * Get the text of a revision’s files, one after another, each under its path, which is compared
 * when the files can’t be parsed.
 * @param {Revision | undefined} revision Revision.
 * @returns {string} Text.
 */
export const getFilesText = (revision) =>
  Object.entries(revision?.files ?? {})
    .map(([path, text]) => `${path}\n\n${text}`)
    .join('\n\n');

/**
 * Get the paths of the files of two revisions.
 * @param {Revision | undefined} from Older revision.
 * @param {Revision | undefined} to Newer revision.
 * @returns {string} Paths, separated by commas.
 */
export const getFilePaths = (from, to) =>
  [...new Set([...Object.keys(from?.files ?? {}), ...Object.keys(to?.files ?? {})])].join(', ');

/**
 * Compare the text of the files of two revisions, if either can’t be parsed as an entry.
 * @param {Revision | undefined} from Older revision.
 * @param {Revision | undefined} to Newer revision.
 * @returns {DiffRow[]} Rows, or an empty array if both revisions have been parsed.
 */
export const getRawDiffRows = (from, to) =>
  from?.unparsable || to?.unparsable
    ? diffText(getFilesText(from), getFilesText(to), { multiline: true })
    : [];

/**
 * Compare two revisions field by field, in each locale either has.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft, which gives the fields.
 * @param {Revision | undefined} args.from Older revision, or `undefined` if the newer one is the
 * first.
 * @param {Revision | undefined} args.to Newer revision.
 * @param {boolean} [args.showUnchanged] Whether to include the values that haven’t changed.
 * @returns {LocaleDiff[]} Differences.
 */
export const getLocaleDiffs = ({ draft, from, to, showUnchanged = false }) => {
  if (from?.unparsable || to?.unparsable) {
    return [];
  }

  const { allLocales } = getDraftI18nConfig(draft);
  // Compared with the draft, a revision is normalized like the draft is
  const normalize = !!from?.unsaved || !!to?.unsaved;
  const fromContent = normalize ? getNormalizedContentMap(from, draft) : undefined;
  const toContent = normalize ? getNormalizedContentMap(to, draft) : undefined;

  return allLocales
    .filter((locale) => !!from?.entry?.locales[locale] || !!to?.entry?.locales[locale])
    .map((locale) => {
      const diffs = diffContent({
        ...getDraftFieldArgs(draft),
        from: getComparedContent(from, fromContent, locale),
        to: getComparedContent(to, toContent, locale),
        fields: draft.fields,
        locale,
        fileNames: normalize ? getFileNames(draft) : undefined,
        // The draft has an empty value for a field the file lacks, which isn’t a change to show
        exact: !normalize,
      }).filter(({ changed }) => showUnchanged || changed);

      return {
        locale,
        values: diffs.filter(({ known }) => known),
        others: diffs.filter(({ known }) => !known),
      };
    });
};

/**
 * Check if any value differs between the revisions.
 * @param {LocaleDiff[]} localeDiffs Differences.
 * @returns {boolean} Result.
 */
export const hasChanges = (localeDiffs) =>
  localeDiffs.some(({ values, others }) => [...values, ...others].some(({ changed }) => changed));

/**
 * List the names of the given fields or properties, with the labels of the fields.
 * @param {Record<InternalLocaleCode, string[]>} map Names, for each locale.
 * @param {Field[]} [fields] Field list to take the labels from. Omit it for properties no field
 * describes.
 * @returns {string} Names, separated by commas, or an empty string if there are none.
 */
const listNames = (map, fields = []) =>
  [...new Set(Object.values(map).flat())]
    .map((name) => {
      const field = fields.find((f) => f.name === name);

      return field ? getFieldLabel({ config: field }) : name;
    })
    .join(', ');

/**
 * Get the notices about what restoring a revision does where the configuration has changed since.
 * @param {RevisionAdaptation | undefined} adaptation What restoring the revision does.
 * @param {Field[]} fields Field list of the entry.
 * @returns {AdaptationNotice[]} Notices.
 */
export const getAdaptationNotices = (adaptation, fields) => {
  if (!adaptation) {
    return [];
  }

  /** @type {AdaptationNotice[]} */
  const notices = [
    { key: 'kept_notice', fields: listNames(adaptation.kept, fields) },
    { key: 'unconverted_notice', fields: listNames(adaptation.unconverted, fields) },
    { key: 'dropped_notice', fields: listNames(adaptation.dropped) },
  ];

  return notices.filter(({ fields: names }) => !!names);
};
