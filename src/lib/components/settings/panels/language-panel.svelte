<script>
  import { _, locale as appLocale, locales as appLocales } from '@sveltia/i18n';
  import { Alert, Divider, Option, Select, Toast } from '@sveltia/ui';

  import { appLocaleLoading } from '$lib/services/app/i18n';
  import { setState } from '$lib/services/app/onboarding';
  import { getLocaleName } from '$lib/services/contents/i18n';
  import { AUTO_PREF_VALUE, prefs } from '$lib/services/user/prefs.svelte';

  /**
   * Locale list sorted by label.
   */
  const locales = $derived(
    appLocales
      .map((code) => {
        const localizedLabel = getLocaleName(code, { displayLocale: appLocale.current });
        const nativeLabel = getLocaleName(code, { displayLocale: code });

        const label =
          localizedLabel === nativeLabel ? localizedLabel : `${localizedLabel} — ${nativeLabel}`;

        return {
          value: code,
          searchValue: `${label} (${code})`,
          label,
        };
      })
      .sort((a, b) => a.label.localeCompare(b.label)),
  );

  /**
   * Selected language preference, which is {@link AUTO_PREF_VALUE} rather than a locale code while
   * the UI follows the site’s locale or the browser’s language settings.
   */
  const selectedLocale = $derived(prefs.locale ?? AUTO_PREF_VALUE);

  /**
   * Locale being switched to. Unlike `appLocaleLoading.current`, this keeps the last value, so the
   * message doesn’t disappear while the toast is fading out.
   */
  let switchingLocale = $state('');
  const switchingLocaleLabel = $derived(getLocaleName(switchingLocale));

  $effect(() => {
    if (appLocaleLoading.current) {
      switchingLocale = appLocaleLoading.current;
    }
  });
</script>

<section>
  <h3>{_('prefs.language.ui_language.title')}</h3>
  <div role="none">
    {#key appLocale.current}
      <Select
        ariaLabel={_('prefs.language.ui_language.select_language')}
        value={selectedLocale}
        onChange={(event) => {
          prefs.locale = event.detail.value;
          // Suppress the new language infobar, which is pointless once the user has explicitly
          // picked a language here
          setState('newLanguageCta', true);
        }}
      >
        <Option
          value={AUTO_PREF_VALUE}
          label={_('automatic')}
          selected={selectedLocale === AUTO_PREF_VALUE}
        />
        <Divider />
        {#each locales as { value, searchValue, label } (value)}
          <Option {value} {searchValue} {label} selected={value === selectedLocale} />
        {/each}
      </Select>
    {/key}
  </div>
</section>

<!-- Hidden automatically once the strings are loaded, hence `duration={0}` -->
<Toast show={!!appLocaleLoading.current} duration={0}>
  <Alert status="info">
    {#if switchingLocaleLabel}
      {_('switching_language', { values: { locale: switchingLocaleLabel } })}
    {/if}
  </Alert>
</Toast>
