// ── LOGIN OG INVITATION ──
const KODELAENGDE = KONTORSIDE ? 12 : 8; // kontoret kan se alt og har et brugernavn, der er let at gætte
const MAERKE = KONTORSIDE ? 'VTS Kontor' : 'VTS';
const loginTekst = e => ({
  invalid_credentials: 'Brugernavn, mail eller adgangskode er forkert.', email_not_confirmed: 'Mailen er ikke bekræftet. Åbn linket i den mail, du har fået.',
  user_already_exists: 'Der findes allerede en konto med det navn eller den mail.', weak_password: 'Vælg en stærkere adgangskode.',
  email_address_invalid: 'Mailadressen kan ikke bruges.', over_request_rate_limit: 'For mange forsøg. Vent lidt, og prøv igen.',
}[e.kode] || e.message);

const kontoFelt = (id, navn, attr) => `<div class="felt"><label for="${id}">${navn}</label><input id="${id}" required ${attr}></div>`;
function kontoside(titel, tekst, knap, nyKode, handling, udenMail) {
  aktuel = null;
  top_.innerHTML = `<h1 class="maerke">${MAERKE}</h1>`;
  app.innerHTML = `<form id="konto"><h2 class="titel">${titel}</h2>${tekst ? `<p>${esc(tekst)}</p>` : ''}
    ${udenMail ? '' : kontoFelt('mail', nyKode && !KONTORSIDE ? 'Mail' : KONTORSIDE ? 'Brugernavn' : 'Mail eller brugernavn', `type="${nyKode && !KONTORSIDE ? 'email' : 'text'}" autocomplete="username" autocapitalize="off" spellcheck="false"`)}
    ${kontoFelt('kode', nyKode ? `Vælg adgangskode (mindst ${KODELAENGDE} tegn)` : 'Adgangskode', `type="password" autocomplete="${nyKode ? 'new-password' : 'current-password'}" ${nyKode ? `minlength="${KODELAENGDE}"` : ''}`)}
    <div id="mangler" role="alert"></div><button class="stor">${knap}</button></form>`;
  $('#konto').onsubmit = async e => {
    e.preventDefault();
    const b = e.target.querySelector('button'), m = $('#mangler');
    b.disabled = true; m.textContent = '';
    try { await handling($('#mail') && somMail($('#mail').value), $('#kode').value); }
    catch (f) { m.innerHTML = `<p>${esc(loginTekst(f))}</p>`; b.disabled = false; }
  };
  scrollTo(0, 0);
}
function visLogin(besked_) {
  kontoside(KONTORSIDE ? 'Log ind på kontoret' : 'Log ind', besked_, 'Log ind', false, async (m, k) => { await api.logInd(m, k); await visStart(); synk.koer(); });
  $('#konto').insertAdjacentHTML('beforeend', `<p class="note">Har du glemt din adgangskode? ${KONTORSIDE ? 'En anden med kontoradgang kan lave et link til en ny.' : 'Bed kontoret om et link til en ny.'}</p><p class="note">${KONTORSIDE ? '<a href="index.html">Gå til chaufførernes login</a>' : '<a href="kontor.html">Gå til kontorets login</a>'}</p>`);
}
async function visInvitation(kode) {
  let navn;
  try { navn = await api.visInvitation(kode); }
  catch (e) { return visLogin(e.offline ? 'Invitationen kunne ikke hentes. Tjek nettet, og åbn linket igen.' : 'Linket er ikke gyldigt.'); }
  if (!navn) { history.replaceState(null, '', location.pathname); return visLogin('Invitationen er brugt eller udløbet. Log ind, eller bed kontoret om et nyt link.'); }
  kontoside('Opret din adgang', `Invitationen er til ${navn}.`, 'Opret adgang', true, async (m, k) => {
    const p = await api.opret(m, k, kode);
    history.replaceState(null, '', location.pathname);
    if (!p) return visLogin('Kontoen er oprettet. Bekræft den via mailen, og log ind her.');
    await visStart(); synk.koer();
  });
}
async function visNulstilling(kode) {
  let navn;
  try { navn = await api.visNulstilling(kode); }
  catch (e) { return visLogin(e.offline ? 'Linket kunne ikke hentes. Tjek nettet, og åbn linket igen.' : 'Linket er ikke gyldigt.'); }
  if (!navn) { history.replaceState(null, '', location.pathname); return visLogin('Linket er brugt eller udløbet. Bed kontoret om et nyt.'); }
  kontoside('Vælg ny adgangskode', `Linket er til ${navn}.`, 'Gem ny adgangskode', true, async (_, k) => {
    const mail = await api.nulstil(kode, k);
    history.replaceState(null, '', location.pathname);
    try { await api.logInd(mail, k); } catch { return visLogin('Din nye adgangskode er gemt. Log ind med den her.'); }
    await visStart(); synk.koer(); besked('Din nye adgangskode er gemt.');
  }, true);
}
async function logUd() {
  await gemNu();
  const foto = new Set((await ventendeBilleder()).map(b => b.seddel));
  const venter = (await lager.alle()).filter(s => s.synk === 'venter' || s.status !== 'afsluttet' || foto.has(s.id)).length;
  if (!confirm(venter ? `${venter} ${venter === 1 ? 'køreseddel er' : 'køresedler er'} ikke sendt endnu. De bliver på telefonen, til du logger ind igen. Vil du logge ud?` : 'Vil du logge ud?')) return;
  for (const s of await lager.alle()) if (s.status === 'afsluttet' && s.synk === 'ok' && !foto.has(s.id)) await lager.slet(s.id);
  for (const b of await billedlager.mine()) if (b.sendt) await billedlager.slet(b.id);
  samtaler = []; ulaeste = 0; udkast = {}; aabenSamtale = null; navigator.clearAppBadge?.()?.catch?.(() => {});
  for (const u of billedUrler.values()) URL.revokeObjectURL(u); billedUrler.clear();
  await notif.fra(); await api.logUd(); visLogin();
}

// ── TOP OG FANER ──
let fane = 'mine';
function visTop() {
  const k = api.profil()?.rolle === 'kontor';
  top_.innerHTML = `<h1 class="maerke">${MAERKE}</h1><button class="tilbage" id="ud">Log ud</button>`;
  $('#ud').onclick = logUd;
  return `<nav>${[...(k ? [['kontor', 'Køresedler'], ['folk', 'Medarbejdere']] : []), ['mine', k ? 'Min kørsel' : 'Køresedler'], ['beskeder', 'Beskeder' + talMaerke(ulaeste)]].map(([id, n]) =>
    `<button data-fane="${id}" ${fane === id ? 'aria-current="page"' : ''}>${n}</button>`).join('')}</nav><div id="notif" hidden></div>`;
}
const bindFaner = () => { app.querySelectorAll('[data-fane]').forEach(b => b.onclick = () => { fane = b.dataset.fane; visFane(); }); notif.vis(); };
const visFane = () => fane === 'kontor' ? visKontor() : fane === 'folk' ? visFolk() : fane === 'beskeder' ? visSamtaler() : visOversigt();
function visStart() {
  // En kontorkonto hører til på kontorets side. Login flytter med derover.
  if (!KONTORSIDE && api.profil()?.rolle === 'kontor') {
    skrivLs('vts-kontor-session', api.session()); skrivLs('vts-kontor-profil', api.profil()); skrivLs(SESSION, null); skrivLs(PROFIL, null);
    location.replace('kontor.html' + location.hash);
    return new Promise(() => {});
  }
  fane = api.profil()?.rolle === 'kontor' ? 'kontor' : 'mine'; tjekBeskeder(true); return visFane();
}

const LINK = /^#(invitation|nykode)=([0-9a-f-]{36})$/i;
addEventListener('hashchange', () => { if (LINK.test(location.hash)) start(); }); // linket åbnes, mens appen allerede er fremme
async function start() {
  const [, slags, kode] = location.hash.match(LINK) || [];
  if (kode && !api.session()) return slags === 'nykode' ? visNulstilling(kode) : visInvitation(kode);
  if (kode) { history.replaceState(null, '', location.pathname); besked('Du er allerede logget ind. Log ud for at bruge linket.'); }
  if (!api.session() || !api.profil()) return visLogin();
  await visStart(); synk.koer(); notif.forny();
  if (NOTIF_LINK.test(location.hash)) { const h = location.hash; history.replaceState(null, '', location.pathname); await aabnLink(h); }
}
