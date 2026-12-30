/**
 * How the locales turned off in the main draft of an entry apply to its companion files. With
 * localized slugs, a companion file in a locale is linked to the main file of that locale by its
 * localized slug, so it would be left without one.
 */

import { hasLocalizedSlugs } from '$lib/services/contents/collection/slug';
import { getHostDraft, setHostDraft } from '$lib/services/contents/draft/host-draft';
import { getSlugKey } from '$lib/services/contents/entry/slug-key';

/**
 * @import { EntryDraft, EntrySlugVariants } from '$lib/types/private';
 */

/**
 * Get the locales of a companion file that a save has to turn off along with the main draft: with
 * localized slugs, those the entry had and that have been turned off. With shared slugs, a file
 * stays linked, and a locale the entry didn’t have can be enabled alone.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Main draft.
 * @param {string[]} args.locales Locales of the companion file.
 * @returns {string[]} Locales.
 */
export const getDroppedLocales = ({ draft, locales }) => {
  const { collection, originalLocales, currentLocales } = draft;

  const dropped = locales.filter(
    (locale) => currentLocales[locale] === false && !!originalLocales[locale],
  );

  // With the `slug_field` option, the files of every locale share their name
  if (!dropped.length || !hasLocalizedSlugs(collection) || getSlugKey({ collection })) {
    return [];
  }

  return dropped;
};

/**
 * Get a companion file draft as a save would write it: a locale turned off in the main draft is
 * turned off in it too, so its file is deleted or not written. See {@link getDroppedLocales}.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Main draft.
 * @param {EntryDraft} args.fileDraft Companion file draft.
 * @returns {EntryDraft} The given draft, or a copy with the locales turned off. The given one is
 * left as is, so a failed save can be retried.
 */
export const getSavingFileDraft = ({ draft, fileDraft }) => {
  const enabled = Object.entries(fileDraft.currentLocales ?? {}).flatMap(([locale, value]) =>
    value ? [locale] : [],
  );

  const locales = getDroppedLocales({ draft, locales: enabled });

  if (!locales.length) {
    return fileDraft;
  }

  const savingDraft = {
    ...fileDraft,
    currentLocales: {
      ...fileDraft.currentLocales,
      ...Object.fromEntries(locales.map((locale) => [locale, false])),
    },
  };

  // The link to the main draft isn’t copied along with the properties
  setHostDraft(savingDraft, getHostDraft(fileDraft));

  return savingDraft;
};

/**
 * Get the slugs the companion files of an entry are saved with. A locale the entry doesn’t have and
 * won’t get has no localized slug of its own to link a companion file by, so a companion file in it
 * takes the default locale’s.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Main draft.
 * @param {EntrySlugVariants} args.slugs Slugs of the main entry.
 * @returns {EntrySlugVariants} Slugs.
 */
export const getCompanionSlugs = ({ draft, slugs }) => {
  const { originalLocales, currentLocales } = draft;
  const { defaultLocaleSlug, localizedSlugs } = slugs;

  if (!localizedSlugs) {
    return slugs;
  }

  return {
    ...slugs,
    localizedSlugs: Object.fromEntries(
      Object.entries(localizedSlugs).map(([locale, slug]) => [
        locale,
        originalLocales[locale] || currentLocales[locale] ? slug : defaultLocaleSlug,
      ]),
    ),
  };
};
