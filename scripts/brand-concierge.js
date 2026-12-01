/* eslint no-underscore-dangle: ["error", { "allow": ["__alloyNS"] }] */
import { loadCSS, loadScript } from './aem.js';
import createChatShell from './brand-concierge-shell.js';
import { getConciergeConfig, stylingConfigurations } from './brand-concierge-config.js';

let alloyReady;
let clientReady;
let ownsAlloy = false;
let consentGranted = false;

async function loadDependency(src) {
  try {
    await loadScript(src);
  } catch (error) {
    document.querySelector(`head > script[src="${src}"]`)?.remove();
    throw new Error(`Unable to load Concierge dependency: ${src}`, { cause: error });
  }
}

async function prepareAlloy(config) {
  if (!window.alloy) {
    window.__alloyNS = window.__alloyNS || [];
    window.__alloyNS.push('alloy');
    window.alloy = (...args) => new Promise((resolve, reject) => {
      window.alloy.q.push([resolve, reject, args]);
    });
    window.alloy.q = [];
    try {
      await loadDependency(config.sdkUrl);
    } catch (error) {
      delete window.alloy;
      window.__alloyNS = window.__alloyNS.filter((name) => name !== 'alloy');
      alloyReady = undefined;
      throw error;
    }
    await window.alloy('configure', config.sdk);
    ownsAlloy = true;
  }
  // An existing SDK instance remains under the site's consent manager.
}

async function prepareClient(config) {
  await loadDependency(config.clientUrl);
  await import('../blocks/form/integrations/brand-concierge.js');
}

export default async function loadBrandConcierge() {
  const config = getConciergeConfig(window.location.hostname);
  if (!config) return;
  const main = document.querySelector('main');
  if (!main || document.getElementById('securbank-concierge')) return;
  await loadCSS(`${window.hlx?.codeBasePath || ''}/styles/brand-concierge.css`);
  if (document.getElementById('securbank-concierge')) return;
  const preload = async () => {
    alloyReady ||= prepareAlloy(config);
    await alloyReady;
    if (!clientReady) {
      clientReady = prepareClient(config).catch((error) => {
        clientReady = undefined;
        throw error;
      });
    }
    await clientReady;
  };
  createChatShell(main, {
    preload,
    initialize: async (mount, message, cancelled) => {
      await preload();
      if (cancelled()) return;
      if (ownsAlloy && !consentGranted) {
        await window.alloy('setConsent', {
          consent: [{ standard: 'Adobe', version: '1.0', value: { general: 'in' } }],
        });
        consentGranted = true;
      }
      if (cancelled()) return;
      if (message) mount.setAttribute('data-initial-message', message);
      else mount.removeAttribute('data-initial-message');
      let timeout;
      try {
        await new Promise((resolve, reject) => {
          timeout = window.setTimeout(() => reject(new Error('Concierge initialization timed out')), 20000);
          window.alloy('sendEvent', {}).then(() => {
            if (cancelled()) {
              resolve();
              return;
            }
            window.adobe.concierge.bootstrap({
              instanceName: 'alloy',
              stylingConfigurations,
              selector: '#brand-concierge-mount',
              onEvent: (event) => {
                if (event.eventType === 'webclient:initialized') resolve();
                if (event.eventType === 'error:occurred') {
                  const error = new Error(event.data?.errorMessage || 'Concierge runtime error');
                  console.error('Brand Concierge:', error);
                  mount.dispatchEvent(new CustomEvent('concierge:error', { detail: error }));
                  reject(error);
                }
              },
            }).catch(reject);
          }).catch(reject);
        });
      } finally {
        window.clearTimeout(timeout);
        mount.removeAttribute('data-initial-message');
      }
    },
    clearHistory: () => window.adobe?.concierge?.clearHistory(),
  });
}
