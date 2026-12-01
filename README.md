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

The site loads the staging Brand Concierge chatbot during its delayed phase,
mounting it above the homepage's popular offers heading (before the footer on
other pages). `scripts/brand-concierge.js` configures Alloy,
loads `scripts/styleConfigurations.js`, and registers this repository's
`adaptive-form` provider before bootstrapping the chatbot. The styling
configuration is supplied by the customer; the staging datastream and SDK URLs
are configured in the loader.

The optional Adaptive Form provider renders through this repository's form block,
including its custom components, functions, submission configuration, and authored
themes. After the Brand Concierge Web Client has initialized
`window.adobe.concierge.registerFormProvider`, load:

```html
<script type="module" src="/blocks/form/integrations/brand-concierge.js"></script>
```

The Concierge form widget must use `providerId: "adaptive-form"` and supply the
Adaptive Form definition in `spec.input`, not a form URL. This is separate from the
existing `form-chatbot` block and its service.

The provider runs rules on the main thread and observes native submission outcomes;
normal page forms continue to use workers. Select the `securbank` theme on the form
to use the banking styling. If the chat must stay on the page after submission,
configure the form without a redirect, including custom success-handler redirects.

Main-thread rendering retains the initialized model and replays changes received
while components render, so asynchronous catalogue responses update the visible
fields rather than a discarded model snapshot.

When embedding on another origin, use the absolute provider URL from this site and
allow its modules, styles, data requests, and submission endpoints in the host's CSP
and the relevant servers' CORS configuration. Relative data URLs resolve against the
host page, so verify prefill and external options for that deployment.

## Form integration tests

```sh
npx playwright install chromium
npm run test:forms
```

Tests serve local repository files through Playwright request interception; they do
not require an AEM server or send submissions to the configured production backend.
