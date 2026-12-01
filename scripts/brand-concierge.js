/* eslint no-underscore-dangle: ["error", { "allow": ["__alloyNS"] }] */
import { loadCSS, loadScript } from './aem.js';

export default async function loadBrandConcierge() {
  if (document.getElementById('brand-concierge-mount')) return;

  const mount = document.createElement('div');
  mount.id = 'brand-concierge-mount';
  mount.className = 'securbank-concierge';
  const offersHeading = window.location.pathname === '/'
    ? document.getElementById('popular-offers-and-services-for-your-business') : null;
  const footer = document.querySelector('footer');
  if (offersHeading) offersHeading.before(mount);
  else if (footer) footer.before(mount);
  else document.body.append(mount);

  loadCSS('/styles/brand-concierge.css');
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
  await window.adobe.concierge.bootstrap({
    instanceName: 'alloy',
    stylingConfigurations: window.styleConfiguration,
    selector: '#brand-concierge-mount',
    stickySession: false,
  });
}
