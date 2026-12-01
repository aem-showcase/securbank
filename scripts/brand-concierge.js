/* eslint no-underscore-dangle: ["error", { "allow": ["__alloyNS"] }] */
import { loadCSS, loadScript } from './aem.js';
import createChatShell from './brand-concierge-shell.js';

async function prepareConcierge() {
  await loadScript('/scripts/styleConfigurations.js');

  if (!window.alloy) {
    window.__alloyNS = window.__alloyNS || [];
    window.__alloyNS.push('alloy');
    window.alloy = (...args) => new Promise((resolve, reject) => {
      window.alloy.q.push([resolve, reject, args]);
    });
    window.alloy.q = [];
  }

  await loadScript('https://cdn1.adoberesources.net/alloy/2.35.1/alloy.min.js');
  await window.alloy('configure', {
    defaultConsent: 'in',
    edgeDomain: 'edge-int.adobedc.net',
    edgeBasePath: 'ee',
    datastreamId: 'eb784865-6e69-4a9c-8c5a-ff41aba4da77',
    orgId: '23271F2D68EE8F4A0A49402D@AdobeOrg',
    debugEnabled: true,
    idMigrationEnabled: false,
    thirdPartyCookiesEnabled: false,
    prehidingStyle: '.personalization-container { opacity: 0 !important }',
    conversation: { region: 'va7' },
  });
  await loadScript('https://experience-stage.adobe.net/solutions/experience-platform-brand-concierge-web-agent/static-assets/main.js');
  await import('../blocks/form/integrations/brand-concierge.js');
  window.alloy('sendEvent', {}).catch(console.error);
}

export default async function loadBrandConcierge() {
  const main = document.querySelector('main');
  if (!main || document.getElementById('securbank-concierge')) return;
  await loadCSS('/styles/brand-concierge.css');
  if (document.getElementById('securbank-concierge')) return;
  let sdkReady;
  createChatShell(main, {
    initialize: async (mount, message, cancelled) => {
      if (!sdkReady) {
        sdkReady = prepareConcierge().catch((error) => {
          sdkReady = undefined;
          throw error;
        });
      }
      await sdkReady;
      if (cancelled()) return;
      if (message) mount.setAttribute('data-initial-message', message);
      else mount.removeAttribute('data-initial-message');
      try {
        await window.adobe.concierge.bootstrap({
          instanceName: 'alloy',
          stylingConfigurations: window.styleConfiguration,
          selector: '#brand-concierge-mount',
          stickySession: false,
        });
      } finally {
        mount.removeAttribute('data-initial-message');
      }
      if (!mount.classList.contains('initialized')) throw new Error('Chat initialization failed');
    },
    clearHistory: () => window.adobe?.concierge?.clearHistory(),
  });
}
