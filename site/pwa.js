/* Simple PWA registration. Installing is done through the browser menu. */
(() => {
  'use strict';
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', async () => {
      if (!window.isSecureContext) return;
      try { await navigator.serviceWorker.register('./service-worker.js', {scope:'./'}); }
      catch (error) { console.warn('GreenSync service worker:', error); }
    });
  }
})();
