// Count this public page once per load, without sending visitor identifiers.
(() => {
  if (location.pathname !== '/' && location.pathname !== '/index.html') return;
  if (navigator.globalPrivacyControl || navigator.doNotTrack === '1') return;
  let sent = false;
  function track() {
    if (sent || document.visibilityState !== 'visible') return;
    sent = true;
    fetch('/api/traffic', { method: 'POST', credentials: 'omit', keepalive: true }).catch(() => {});
    document.removeEventListener('visibilitychange', track);
  }
  document.addEventListener('visibilitychange', track);
  track();
})();
