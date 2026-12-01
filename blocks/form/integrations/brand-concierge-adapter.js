import { loadCSS } from '../../../scripts/aem.js';
import { renderForm } from '../form.js';
import { createAdaptiveFormSubmissionObserver } from './brand-concierge-submission.js';

const TERMINAL_EVENTS = ['completed', 'cancelled', 'error'];

export const ADAPTIVE_FORM_PROVIDER_ID = 'adaptive-form';
const UNAVAILABLE_MESSAGE = 'This form is currently unavailable. Please try again later.';

function ensureCodeBasePath() {
  globalThis.hlx ??= {};
  if (!globalThis.hlx.codeBasePath) {
    globalThis.hlx.codeBasePath = new URL('../../..', import.meta.url).href.replace(/\/$/, '');
  }
  return globalThis.hlx.codeBasePath;
}

export function createAdaptiveFormProvider() {
  return {
    id: ADAPTIVE_FORM_PROVIDER_ID,
    description: 'Renders AEM Adaptive Forms inside the Brand Concierge chat.',
    render(mount, context) {
      const root = document.createElement('div');
      root.className = 'bc-adaptive-form-provider';
      if (context.theme) {
        Object.entries(context.theme)
          .forEach(([name, value]) => root.style.setProperty(name, value));
      }
      mount.appendChild(root);
      const formHost = document.createElement('div');
      formHost.className = 'form';
      root.appendChild(formHost);
      const staging = document.createElement('div');
      const listeners = new Set();
      const subscriptions = [];
      let latest = { type: 'in-progress', phase: 'initializing' };
      let destroyed = false;
      let settled = false;
      let submission;

      const report = (code) => {
        console.error('[bc-forms] Adaptive Form provider error', { providerId: ADAPTIVE_FORM_PROVIDER_ID, code });
      };
      const releaseSubscriptions = () => {
        subscriptions.splice(0).forEach((subscription) => {
          try {
            subscription.unsubscribe();
          } catch {
            report('ADAPTIVE_FORM_UNSUBSCRIBE_ERROR');
          }
        });
      };
      const notify = (listener, event) => {
        try {
          listener(event);
        } catch {
          report('ADAPTIVE_FORM_LISTENER_ERROR');
        }
      };
      const emit = (event) => {
        if (destroyed || settled) return;
        latest = event;
        if (TERMINAL_EVENTS.includes(event.type)) {
          settled = true;
          root.removeEventListener('input', progress);
          submission?.destroy();
          releaseSubscriptions();
        }
        const snapshot = [...listeners];
        for (let i = 0; i < snapshot.length; i += 1) {
          if (destroyed || latest !== event) break;
          notify(snapshot[i], event);
        }
        if (settled) listeners.clear();
      };
      const progress = () => {
        if (latest.type === 'submitted' || (latest.type === 'in-progress' && latest.phase === 'form')) return;
        emit({ type: 'in-progress', phase: 'form' });
      };
      const fail = (code) => {
        if (destroyed || settled) return;
        report(code);
        const message = document.createElement('p');
        message.setAttribute('role', 'alert');
        message.textContent = UNAVAILABLE_MESSAGE;
        formHost.replaceChildren(message);
        emit({ type: 'error', error: { code, message: UNAVAILABLE_MESSAGE, retryable: false } });
      };
      const instance = {
        onEvent(listener) {
          if (destroyed) return;
          if (!settled) listeners.add(listener);
          notify(listener, latest);
        },
        destroy() {
          if (destroyed) return;
          destroyed = true;
          listeners.clear();
          root.removeEventListener('input', progress);
          submission?.destroy();
          releaseSubscriptions();
          root.remove();
          staging.replaceChildren();
        },
      };

      const initialize = async () => {
        try {
          const { input } = context;
          const codeBasePath = ensureCodeBasePath();
          const [, result] = await Promise.all([
            loadCSS(`${codeBasePath}/blocks/form/form.css`),
            // Cross-origin workers are blocked; the provider also needs the installed model now.
            renderForm(structuredClone(input), staging, { useWorker: false }),
          ]);
          if (destroyed) {
            staging.replaceChildren();
            return;
          }
          const model = result.afbForm;
          if (!model) {
            staging.replaceChildren();
            fail('ADAPTIVE_FORM_MODEL_UNAVAILABLE');
            return;
          }
          const subscribe = (type, listener) => {
            if (destroyed || settled) return;
            const subscription = model.subscribe(listener, type);
            if (destroyed || settled) subscription.unsubscribe();
            else subscriptions.push(subscription);
          };
          result.form.lang = context.locale ?? input.lang ?? '';
          if (input.title && !result.form.hasAttribute('aria-label') && !result.form.hasAttribute('aria-labelledby')) {
            result.form.setAttribute('aria-label', input.title);
          }
          // Theme classes are applied while rendering into the detached staging element.
          formHost.classList.add(...staging.classList);
          formHost.append(...staging.childNodes);
          root.addEventListener('input', progress);
          submission = createAdaptiveFormSubmissionObserver(formHost, input, { emit, report });
          subscribe('scriptError', () => fail('ADAPTIVE_FORM_RULE_EXECUTION_FAILED'));
          subscribe('submitSuccess', (event) => submission?.success(event));
          subscribe('submitFailure', (event) => submission?.failure(event));
          subscribe('submitError', (event) => submission?.failure(event));
          if (destroyed || settled) {
            staging.replaceChildren();
            return;
          }
          emit({ type: 'activated' });
        } catch {
          if (destroyed) {
            staging.replaceChildren();
            return;
          }
          staging.replaceChildren();
          fail('ADAPTIVE_FORM_INITIALIZATION_FAILED');
        }
      };
      initialize();
      return instance;
    },
  };
}

export function installAdaptiveFormProvider() {
  const provider = createAdaptiveFormProvider();
  const registerFormProvider = globalThis.adobe?.concierge?.registerFormProvider;
  if (typeof registerFormProvider !== 'function') {
    console.error('[bc-forms] window.adobe.concierge.registerFormProvider is unavailable; '
      + 'load this script after the web agent\'s main.js');
    return provider;
  }
  registerFormProvider(provider);
  return provider;
}
