import { addMessages, init } from '@sveltia/i18n';

import appStrings from '$lib/locales/en-US.yaml';

// Load the English strings, so the validation errors in the report read as the CMS shows them
addMessages('en-US', appStrings);
init({ fallbackLocale: 'en-US', initialLocale: 'en-US' });
