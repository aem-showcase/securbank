function button(label, icon) {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = 'bc-shell-button';
  element.setAttribute('aria-label', label);
  const paths = {
    chat: 'm9 4 2.5 6.5L18 13l-6.5 2.5L9 22l-2.5-6.5L0 13l6.5-2.5L9 4zM19 2v6m-3-3h6',
    send: 'm3 3 18 9-18 9 4-9-4-9zM7 12h14',
    minimize: 'M5 16h14',
    close: 'm6 6 12 12M6 18 18 6',
  };
  element.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[icon]}"/></svg>`;
  return element;
}

export default function createChatShell(main, { preload, initialize, clearHistory }) {
  const shell = document.createElement('section');
  shell.id = 'securbank-concierge';
  shell.setAttribute('aria-label', 'SecurBank assistant');
  shell.innerHTML = `
    <form class="bc-launcher">
      <input aria-label="Ask SecurBank" placeholder="Ask a question about our accounts, cards and services" autocomplete="off">
    </form>
    <dialog class="bc-chat-dialog" aria-labelledby="bc-chat-title">
      <header class="bc-shell-header">
        <div>
          <div class="bc-shell-heading">
            <h2 id="bc-chat-title">Ask SecurBank</h2>
            <span class="bc-beta-badge" title="This AI experience is in beta. Check answers and sources.">Beta</span>
          </div>
          <p>Your AI banking assistant</p>
        </div>
      </header>
      <div class="bc-shell-status" role="status" hidden>
        <p>Loading your assistant...</p>
        <button type="button" hidden>Retry loading chat</button>
      </div>
      <div id="brand-concierge-mount" class="securbank-concierge"></div>
    </dialog>
    <dialog class="bc-end-dialog" aria-labelledby="bc-end-title" aria-describedby="bc-end-description">
      <h2 id="bc-end-title">End this conversation?</h2>
      <p id="bc-end-description">This clears the chat and any unfinished form. Requests already sent may still finish.</p>
      <div class="bc-end-actions">
        <button type="button" autofocus>Keep chatting</button>
        <button type="button">End chat</button>
      </div>
    </dialog>`;
  const launcher = shell.querySelector('.bc-launcher');
  const input = launcher.querySelector('input');
  const openButton = button('Open SecurBank assistant', 'chat');
  const send = button('Send question', 'send');
  send.type = 'submit';
  send.disabled = true;
  const hide = button('Hide question bar', 'minimize');
  launcher.prepend(openButton);
  launcher.append(send, hide);
  const floating = button('Open SecurBank assistant', 'chat');
  floating.classList.add('bc-floating-launcher');
  shell.append(floating);
  const dialog = shell.querySelector('.bc-chat-dialog');
  const confirmation = shell.querySelector('.bc-end-dialog');
  const minimize = button('Minimize chat', 'minimize');
  const close = button('Close chat', 'close');
  dialog.querySelector('header').append(minimize, close);
  const mount = shell.querySelector('#brand-concierge-mount');
  const status = shell.querySelector('.bc-shell-status');
  const retry = status.querySelector('button');
  let generation = 0;
  let initialized = false;
  let pending;
  let initialMessage = '';

  const initializeChat = async (message) => {
    const current = generation;
    if (pending) {
      await pending;
      if (!initialized && current === generation) await initializeChat(message);
      return;
    }
    if (initialized || current !== generation) return;
    status.hidden = false;
    status.setAttribute('role', 'status');
    status.querySelector('p').textContent = 'Loading your assistant...';
    retry.hidden = true;
    mount.setAttribute('aria-busy', 'true');
    pending = (async () => {
      try {
        await initialize(mount, message, () => current !== generation);
        if (current !== generation) clearHistory();
        else initialized = true;
        status.hidden = true;
      } catch (error) {
        console.error('Brand Concierge initialization failed:', error);
        if (current === generation) {
          status.setAttribute('role', 'alert');
          status.querySelector('p').textContent = 'Your assistant could not load. Please try again.';
          retry.hidden = false;
        }
      } finally {
        mount.removeAttribute('aria-busy');
      }
    })();
    await pending;
    pending = undefined;
  };

  const open = (message = '') => {
    if (dialog.open) return;
    if (!initialized) initialMessage = message;
    shell.dataset.open = 'true';
    document.documentElement.classList.add('securbank-chat-open');
    dialog.showModal();
    initializeChat(message);
  };
  input.addEventListener('focus', () => {
    preload().catch((error) => {
      console.error('Brand Concierge preload failed:', error);
    });
  });
  mount.addEventListener('concierge:error', () => {
    status.hidden = false;
    status.setAttribute('role', 'alert');
    status.querySelector('p').textContent = 'Your assistant is unavailable. Please try again later.';
  });
  const minimizeChat = () => {
    shell.dataset.minimized = 'true';
    dialog.close();
    delete shell.dataset.open;
    document.documentElement.classList.remove('securbank-chat-open');
    floating.focus();
  };
  input.addEventListener('input', () => { send.disabled = !input.value.trim(); });
  launcher.addEventListener('submit', (event) => {
    event.preventDefault();
    const message = input.value.trim();
    if (!message) return;
    input.value = '';
    send.disabled = true;
    open(message);
  });
  openButton.addEventListener('click', () => {
    const message = input.value.trim();
    input.value = '';
    send.disabled = true;
    open(message);
  });
  floating.addEventListener('click', () => open());
  hide.addEventListener('click', () => {
    shell.dataset.minimized = 'true';
    floating.focus();
  });
  minimize.addEventListener('click', minimizeChat);
  close.addEventListener('click', () => confirmation.showModal());
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    if (!confirmation.open) confirmation.showModal();
  });
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const bounds = dialog.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right
      || event.clientY < bounds.top || event.clientY > bounds.bottom) minimizeChat();
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    delete shell.dataset.open;
    document.documentElement.classList.remove('securbank-chat-open');
  });
  confirmation.querySelector('button').addEventListener('click', () => confirmation.close());
  confirmation.querySelector('button:last-child').addEventListener('click', () => {
    generation += 1;
    initialized = false;
    initialMessage = '';
    mount.removeAttribute('data-initial-message');
    clearHistory();
    confirmation.close();
    minimizeChat();
  });
  retry.addEventListener('click', () => initializeChat(initialMessage));
  main.append(shell);
  return shell;
}
