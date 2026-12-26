<!--
  @component
  A button that generates an admin secret in the browser, for the operator to set on Sveltia CMS
  Additions. The secret only lives as long as the component, and isn’t filled into any field, as the
  service doesn’t accept it until it’s set there.
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { Button, CopyButton, TextInput } from '@sveltia/ui';

  import ErrorMessage from '$lib/components/additions/common/error-message.svelte';
  import { generateAdminSecret } from '$lib/services/additions/admin-secret';

  let secret = $state('');
  /** Whether the clipboard has refused to copy the secret. */
  let copyFailed = $state(false);
</script>

<div role="none" class="secret-generator">
  <Button
    variant="tertiary"
    label={_('additions.setup.generate_secret')}
    onclick={() => {
      secret = generateAdminSecret();
      copyFailed = false;
    }}
  />
  {#if secret}
    <div role="none" class="secret">
      <TextInput
        value={secret}
        ariaLabel={_('additions.setup.generated_secret')}
        showLabelAbove
        readonly
        monospace
        spellcheck="false"
      />
      <CopyButton
        text={secret}
        ariaLabel={_('additions.setup.copy_secret')}
        onCopy={() => {
          copyFailed = false;
        }}
        onError={() => {
          copyFailed = true;
        }}
      />
    </div>
    <p>{_('additions.setup.generate_secret_description')}</p>
  {/if}
  <ErrorMessage message={copyFailed ? _('clipboard_error') : ''} />
</div>

<style>
  .secret-generator {
    display: flex;
    flex-direction: column;
    gap: 12px;

    & > :global(.button) {
      width: 100%;
    }
  }

  .secret {
    display: flex;
    align-items: flex-end;
    gap: 4px;

    & > :global(.text-input) {
      flex: auto;
      min-width: 0;
    }
  }

  p {
    margin: 0;
    color: var(--sui-color-text-secondary);
    font-size: var(--sui-font-size-sm);
  }
</style>
