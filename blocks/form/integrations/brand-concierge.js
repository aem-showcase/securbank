import { installAdaptiveFormProvider } from './brand-concierge-adapter.js';

// Load after the Brand Concierge Web Client installs registerFormProvider.
if (globalThis.window) {
  installAdaptiveFormProvider();
}

export {
  installAdaptiveFormProvider,
  createAdaptiveFormProvider,
  ADAPTIVE_FORM_PROVIDER_ID,
} from './brand-concierge-adapter.js';
