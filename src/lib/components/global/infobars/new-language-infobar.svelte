<script>
  import { _, locales as availableLocales } from '@sveltia/i18n';
  import { Button, Infobar } from '@sveltia/ui';
  import { untrack } from 'svelte';

  import { getOfferForPickedLocale, getOfferForSiteLocale } from '$lib/services/app/locales';
  import { getState, setState } from '$lib/services/app/onboarding';
  import { getLocaleLabel } from '$lib/services/contents/i18n';
  import {
    AUTO_PREF_VALUE,
    navigatorLocale,
    prefs,
    siteLocale,
  } from '$lib/services/user/prefs.svelte';

  let newLocale = $state('');
  let showInfobar = $state(false);
  /** Whether the check below has already been made, so it’s not repeated on a preference change. */
  let checked = false;

  /**
   * Show the infobar if the user has not seen it yet, and there’s a language to offer.
   * @param {string} localePref Language preference.
   */
  const showInfobarIfNeeded = async (localePref) => {
    if (await getState('newLanguageCta')) {
      return;
    }

    newLocale =
      localePref === AUTO_PREF_VALUE
        ? getOfferForSiteLocale({
            navigatorLocale: navigatorLocale.current,
            siteLocale: siteLocale.current,
          })
        : getOfferForPickedLocale({
            browserLanguage: navigator.language,
            pickedLocale: localePref,
            availableLocales,
          });

    if (newLocale) {
      showInfobar = true;
    }
  };

  /**
   * Hide the infobar and set the state to indicate that the user has seen it.
   */
  const hideInfobar = () => {
    showInfobar = false;
    setState('newLanguageCta', true);
  };

  $effect(() => {
    const { locale } = prefs;

    untrack(() => {
      // Wait for the preferences to be loaded
      if (checked || !locale) {
        return;
      }

      // Make the check only once, when the preferences are loaded, so that the infobar never shows
      // up right after the user has picked a language on the Settings dialog
      checked = true;

      showInfobarIfNeeded(locale);
    });
  });
</script>

<!-- The offer is moot once the user has picked the offered language on the Settings dialog -->
<Infobar
  show={showInfobar && prefs.locale !== newLocale}
  dismissible={false}
  --sui-infobar-message-justify-content="center"
>
  {_('new_language_available', {
    locale: newLocale,
    values: { locale: getLocaleLabel(newLocale, { displayLocale: newLocale }) },
  })}
  <Button
    variant="link"
    label={_('change_language', { locale: newLocale })}
    onclick={() => {
      prefs.locale = newLocale;
      hideInfobar();
    }}
  />
  <Button
    variant="link"
    label={_('later', { locale: newLocale })}
    onclick={() => {
      hideInfobar();
    }}
  />
</Infobar>
