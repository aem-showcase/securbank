export function createAdaptiveFormSubmissionObserver(root, input, callbacks) {
  const feedback = document.createElement('p');
  feedback.setAttribute('role', 'alert');
  feedback.hidden = true;
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.textContent = 'Cancel';
  root.append(feedback, cancel);
  let stopped = false;

  const finish = (type, message) => {
    if (stopped) return;
    stopped = true;
    const outcome = document.createElement('div');
    outcome.setAttribute('role', 'status');
    // Authored thank-you messages are HTML; rendered like blocks/form/submit.js does.
    outcome.innerHTML = message;
    root.replaceChildren(outcome);
    const transcript = outcome.textContent.replace(/\s+/g, ' ').trim();
    callbacks.emit(transcript ? { type, transcript } : { type });
  };
  const onCancel = () => finish('cancelled', 'Form closed. Any submission already sent may still complete.');
  cancel.addEventListener('click', onCancel);

  return {
    success(event) {
      if (stopped) return;
      const { payload } = event;
      const body = typeof payload === 'object' && payload !== null && 'body' in payload ? payload.body : undefined;
      const message = typeof body === 'object' && body !== null && 'thankYouMessage' in body ? body.thankYouMessage : undefined;
      finish('completed', input.thankYouMsg?.trim()
        || (typeof message === 'string' && message.trim() ? message : 'Thank you for your submission.'));
    },
    failure(event) {
      if (stopped) return;
      feedback.hidden = false;
      feedback.textContent = "We couldn't submit this form. Please review your answers and try again.";
      callbacks.report(event.type === 'submitError' ? 'ADAPTIVE_FORM_NATIVE_SUBMIT_ERROR' : 'ADAPTIVE_FORM_NATIVE_SUBMIT_FAILURE');
      callbacks.emit({ type: 'in-progress', phase: 'submission-failed' });
    },
    destroy() {
      stopped = true;
      cancel.removeEventListener('click', onCancel);
    },
  };
}
