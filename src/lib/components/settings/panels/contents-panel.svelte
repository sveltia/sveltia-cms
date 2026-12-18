<script>
  import { _ } from '@sveltia/i18n';

  import ModelPreferenceSelector from '$lib/components/settings/controls/model-preference-selector.svelte';
  import PrefSwitch from '$lib/components/settings/controls/pref-switch.svelte';
  import { seoModelPreference } from '$lib/services/integrations/ai/seo-model';
</script>

<section>
  <h3>{_('prefs.contents.editor.title')}</h3>
  <div role="none">
    <PrefSwitch
      key="useDraftBackup"
      label={_('prefs.contents.editor.use_draft_backup.switch_label')}
    />
  </div>
  <div role="none">
    <PrefSwitch key="closeOnSave" label={_('prefs.contents.editor.close_on_save.switch_label')} />
  </div>
  <div role="none">
    <PrefSwitch
      key="closeWithEscape"
      label={_('prefs.contents.editor.close_with_escape.switch_label')}
    />
  </div>
</section>

<section>
  <h3>{_('prefs.contents.seo.title')}</h3>
  <p>{_('prefs.contents.seo.hint')}</p>
  <div role="none">
    <ModelPreferenceSelector
      ariaLabel={_('prefs.contents.seo.select_model')}
      preference={seoModelPreference}
    />
  </div>
</section>
