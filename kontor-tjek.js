// Har enheden en ældre udgave af VTS gemt, kender den ikke kontorets side. Så hentes siden igen, når den nye udgave er klar.
const aabnetMed = location.href;
navigator.serviceWorker?.addEventListener('controllerchange', () => {
  if (typeof KONTORSIDE !== 'undefined') return;
  history.replaceState(null, '', aabnetMed);
  location.reload();
});
