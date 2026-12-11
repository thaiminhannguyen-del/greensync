/* PWA: register the service worker and offer a one-tap install button where Chrome allows it. */
(() => {
  'use strict';
  let deferred = null;
  const buttons = () => document.querySelectorAll('[data-pwa-install]');
  const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const show = (on) => buttons().forEach((b) => { b.hidden = !on || standalone(); });
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferred = event;
    show(true);
  });
  window.addEventListener('appinstalled', () => { deferred = null; show(false); });
  document.addEventListener('click', async (event) => {
    const button = event.target.closest('[data-pwa-install]');
    if (!button || !deferred) return;
    const prompt = deferred; deferred = null; show(false);
    try { await prompt.prompt(); await prompt.userChoice; } catch (_) {}
  });
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', async () => {
      if (!window.isSecureContext) return;
      // A new service worker takes over after a deploy: reload once so the newest scripts run.
      const hadController = !!navigator.serviceWorker.controller;
      let reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || reloaded) return;
        reloaded = true;
        location.reload();
      });
      try { const reg = await navigator.serviceWorker.register('/service-worker.js', {scope:'/'}); reg.update(); }
      catch (error) { console.warn('GreenSync service worker:', error); }
    });
  }
})();
