<!--
  @component
  The red asterisk shown after the label of a field or option that has to be filled in. It’s hidden
  from screen readers, which learn it from the input itself, e.g. with `aria-required`.
-->
<span class="required" aria-hidden="true">*</span>

<style>
  .required {
    margin-block: 2px 0;
    margin-inline: 2px 0;
    color: var(--sui-error-foreground-color);
    font-size: var(--sui-font-size-large);
  }
</style>
