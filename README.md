# SecurBankDemo.com
SecurBank Demo Site for Adobe Experience Manager with Edge Delivery Services hosted at https://www.securbankdemo.com

## Environments
- Preview: https://main--securbank--aem-showcase.aem.page
- Live: https://main--securbank--aem-showcase.aem.live

## AEM Configuration
Headless GraphQL calls are still being made to the Publish / Dispatcher at this time. 
You will need to the AEM Author and Publish URLs in `scripts/endpointconfig.js`

## Installation

```sh
npm i
```

## Linting

```sh
npm run lint
```

## Local development

1. Clone this repo and update the mountpoint in the `fstab.yaml` to match your own environment
1. Add the [AEM Code Sync GitHub App](https://github.com/apps/aem-code-sync) to the repository
1. Install the [AEM CLI](https://github.com/adobe/helix-cli): `npm install -g @adobe/aem-cli`
1. Start AEM Proxy: `aem up` (opens your browser at `http://localhost:3000`)
1. Open the `{repo}` directory in your favorite IDE and start coding :)

## Brand Concierge forms

The delayed phase adds a fixed desktop question bar or mobile floating launcher.
The dark teal launcher has a static teal-gradient border and assistant icon;
the white chat dialog uses an "Ask SecurBank" header with a beta badge.
AI responses align left with a teal assistant icon, while user messages appear
in light right-aligned bubbles. A full-width outlined composer keeps the AI notice
below its input. Shell styling lives in `styles/brand-concierge.css`; SDK colors,
response icon, welcome copy, and composer styling use the module's configuration.
Focusing the question input preloads the SDK and client without opening chat or
sending the question. Submitting a question or choosing the open-chat button
activates the staging Brand Concierge chatbot in a native modal dialog, with an
independently scrolling conversation and pinned composer. The SDK's privacy notice
is shown inside chat, without a separate blocking confirmation.
Minimizing or clicking the backdrop preserves the conversation and active form;
closing asks for confirmation before clearing history and unfinished forms through
the SDK. Ending a chat does not undo requests already sent.

The dialog stays inside `<main>` so the original form styles apply. Its native
top-layer placement prevents transformed page ancestors from shifting the overlay.
`scripts/brand-concierge.js` configures Alloy, loads
the module `scripts/brand-concierge-config.js`, and registers this repository's `adaptive-form`
provider before bootstrapping the chatbot. The styling
configuration, staging datastream, and SDK URLs are configured in that module.
Staging is enabled only on localhost and `*.aem.page` / `*.hlx.page` hosts.
Production hosts intentionally show no launcher until an approved production
client, edge domain, and Concierge-enabled datastream are configured.
Debug logging, stored transcripts, and voice input are disabled. No page-form
values are automatically copied into chat. Native embedded forms still submit
to their authored endpoints.

An existing Alloy instance is reused without reconfiguration or consent changes;
its owner must configure the correct datastream and integrate with the site's
consent manager. Otherwise this integration creates Alloy with pending consent
and grants consent only when the visitor opens chat or submits a question, not
on input focus. Production consent and
privacy wording must be reviewed with the site's consent-management policy.

The optional Adaptive Form provider renders through this repository's form block,
including its custom components, functions, submission configuration, and authored
themes. After the Brand Concierge Web Client has initialized
`window.adobe.concierge.registerFormProvider`, load:

```html
<script type="module" src="/blocks/form/integrations/brand-concierge.js"></script>
```

The Concierge form widget must use `providerId: "adaptive-form"` and supply the
Adaptive Form definition in `spec.input`, not a form URL.
Brand Concierge replaces the retired `form-chatbot` block. Legacy blocks still in
published pages and fragments are removed before decoration, without loading their
assets or contacting the old chatbot service. The retired block is no longer
available in the authoring component picker.

The provider runs rules on the main thread and observes native submission outcomes;
normal page forms continue to use workers. Select the `securbank` theme on the form
to use the banking styling. If the chat must stay on the page after submission,
configure the form without a redirect, including custom success-handler redirects.
Keep the chatbot and its form mount inside `<main>` so the existing form,
component, and theme styles apply.

Main-thread rendering retains the initialized model and replays changes received
while components render, so asynchronous catalogue responses update the visible
fields rather than a discarded model snapshot.

When embedding on another origin, use the absolute provider URL from this site and
allow its modules, styles, data requests, and submission endpoints in the host's CSP
and the relevant servers' CORS configuration. Relative data URLs resolve against the
host page, so verify prefill and external options for that deployment.

## DA Form Editor integration

DA Layout pages (`?quick-edit`) load `blocks/form/formeditor.js` before form
decoration. The adapter is copied from the
[upstream canvas adapter](https://github.com/adobe-aem-forms/ew-extensions/blob/main/blocks/form/formeditor.js)
and imports only `scripts/aem.js`, not sidebar tools. Form blocks dispatch
`form:rendered` with `{ form, definition }`, keeping an authored snapshot separate
from request context and runtime state. Layout renders without initializing rules;
Preview and published pages retain their existing rules and submission behavior
and do not load the adapter or its styles.

For definitions with `items` arrays, the adapter tags rendered fields and editable
parts, highlights selections, and publishes field clicks without blocking the
normal click. It also handles detached blocks later swapped into the page.
Layout rendering preserves both `items` arrays and ordered AEM `:items` maps.
The external sidebar's parser and the upstream adapter require `items` arrays,
however: AEM `:items` / `:itemsOrder` content can render while the sidebar reports
no items. This site integration does not rewrite authored definitions or fix that
external model-format incompatibility.

Selection transport follows upstream: `BroadcastChannel` is same-origin, with
DA-parent `postMessage` support. Cross-origin Layout/sidebar selection is not
guaranteed; the upstream DA relay/design remains a separate limitation. Verify
end-to-end selection in DA with the sidebar's actual origin before relying on it.

## Form integration tests

```sh
npx playwright install chromium
npm run test:forms
```

Tests serve local repository files through Playwright request interception; they do
not require an AEM server or send submissions to the configured production backend.
