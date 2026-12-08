import { normalizeEmail, emailError } from './email-validation.js';

(() => {
  const form = document.querySelector('#contact-form');
  const status = document.querySelector('#contact-status');
  const submit = document.querySelector('#contact-submit');
  const interest = form.elements.interest;
  const updates = document.querySelector('#updates-permission');
  const email = form.elements.email;
  const emailFeedback = document.querySelector('#contact-email-error');
  let emailTouched = false;
  // Validate explicitly so a malformed email gets a field-level message and focus.
  // Without JavaScript, the input's required/type=email validation remains available.
  form.noValidate = true;
  function validateEmail(reveal = false) {
    const error = emailError(email.value);
    email.setCustomValidity(error);
    const visible = Boolean(error && (reveal || emailTouched));
    emailFeedback.hidden = !visible;
    emailFeedback.textContent = visible ? error : '';
    email.setAttribute('aria-invalid', String(visible));
    return !error;
  }
  email.addEventListener('input', () => validateEmail());
  email.addEventListener('blur', () => {
    emailTouched = true;
    const normalized = normalizeEmail(email.value);
    if (normalized) email.value = normalized;
    validateEmail(true);
  });
  let widget, token = '', busy = false, loading;
  const labels = { concern: 'Send concern', volunteer: 'Send volunteer request', updates: 'Request updates' };
  function updateButton() { submit.disabled = busy || !token; submit.textContent = busy ? 'Sending…' : labels[interest.value]; }
  function selectionChanged() {
    const isUpdates = interest.value === 'updates';
    updates.hidden = !isUpdates; form.elements.updatesConsent.required = isUpdates;
    if (!isUpdates) form.elements.updatesConsent.checked = false;
    form.elements.message.required = interest.value === 'concern';
    document.querySelector('#message-requirement').textContent = interest.value === 'concern' ? '(required)' : '(optional)';
    updateButton();
  }
  interest.addEventListener('change', selectionChanged);
  selectionChanged();
  function loadTurnstile() {
    return new Promise((resolve, reject) => {
      window.contactTurnstileReady = resolve;
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?onload=contactTurnstileReady&render=explicit';
      script.async = true; script.onerror = reject;
      document.head.append(script);
    });
  }
  async function initialize() {
    try {
      const response = await fetch('/api/contact/config', { signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error('configuration');
      const config = await response.json();
      if (!config.available || !config.siteKey) throw new Error('configuration');
      interest.querySelector('[value="updates"]').disabled = !config.updatesAvailable;
      await loadTurnstile();
      form.hidden = false;
      widget = window.turnstile.render('#contact-challenge', {
        sitekey: config.siteKey, action: 'contact', size: 'flexible',
        callback(value) { token = value; if (/security check/i.test(status.textContent)) status.textContent = 'Ready to send your request.'; updateButton(); },
        'expired-callback'() { token = ''; updateButton(); status.textContent = 'Please complete the security check again.'; },
        'error-callback'() { token = ''; updateButton(); status.textContent = 'The security check could not load. Please reload the page and try again.'; },
      });
      status.textContent = 'Complete the security check to send your request.';
    } catch {
      status.textContent = 'The form is temporarily unavailable. Please try again later.';
    }
  }
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy) return;
    emailTouched = true;
    if (!validateEmail(true)) { email.focus(); return; }
    email.value = normalizeEmail(email.value);
    if (!form.reportValidity()) return;
    if (!token) { status.textContent = 'Please complete the security check before sending.'; return; }
    busy = true; updateButton(); status.textContent = 'Sending your request…';
    const fields = new FormData(form);
    try {
      const response = await fetch('/api/contact', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: fields.get('name'), email: fields.get('email'), interest: fields.get('interest'), message: fields.get('message'), website: fields.get('website'), consent: fields.has('consent'), updatesConsent: fields.has('updatesConsent'), token }),
        signal: AbortSignal.timeout(40000),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.ok) {
        if (result?.field === 'email') {
          emailFeedback.textContent = result.error || 'Enter a valid email address, such as name@example.com.';
          emailFeedback.hidden = false; email.setAttribute('aria-invalid', 'true'); email.focus();
        }
        throw new Error(result?.error || 'We could not confirm your submission. Please try again later.');
      }
      form.reset(); selectionChanged();
      emailTouched = false; email.setCustomValidity(''); email.removeAttribute('aria-invalid'); emailFeedback.hidden = true; emailFeedback.textContent = '';
      status.textContent = result.subscribed ? 'Thank you. You are subscribed to campaign updates. Use the unsubscribe link in your confirmation email at any time to stop receiving them.' : result.autoReplySent ? 'Thank you. Your request has been sent to the campaign, and a confirmation email is on its way. Please check your spam folder too.' : 'Thank you. Your request has been sent to the campaign, but the confirmation email could not be sent. You do not need to submit again.';
    } catch (error) {
      status.textContent = error.name === 'TimeoutError' || error instanceof TypeError ? 'We could not confirm whether your request was received. Please wait before trying again to avoid sending a duplicate.' : error.message;
    } finally {
      busy = false; token = ''; updateButton();
      if (widget !== undefined) window.turnstile.reset(widget);
    }
  });
  // Load the third-party security widget only when the contact section is near view.
  const observer = new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting) && !loading) { loading = initialize(); observer.disconnect(); }
  }, { rootMargin: '300px' });
  observer.observe(document.querySelector('#join'));
})();
