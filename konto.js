// ── LOGIN OG INVITATION ──
const loginTekst = e => ({
  invalid_credentials: 'Mail eller adgangskode er forkert.', email_not_confirmed: 'Mailen er ikke bekræftet. Åbn linket i den mail, du har fået.',
  user_already_exists: 'Der findes allerede en konto med den mail.', weak_password: 'Vælg en stærkere adgangskode.',
  email_address_invalid: 'Mailadressen kan ikke bruges.', over_request_rate_limit: 'For mange forsøg. Vent lidt, og prøv igen.',
}[e.kode] || e.message);

const kontoFelt = (id, navn, attr) => `<div class="felt"><label for="${id}">${navn}</label><input id="${id}" required ${attr}></div>`;
function kontoside(titel, tekst, knap, nyKode, handling) {
  aktuel = null;
  top_.innerHTML = '<h1 class="maerke">VTS</h1>';
  app.innerHTML = `<form id="konto"><h2 class="titel">${titel}</h2>${tekst ? `<p>${esc(tekst)}</p>` : ''}
    ${kontoFelt('mail', 'Mail', 'type="email" autocomplete="username" autocapitalize="off" spellcheck="false"')}
    ${kontoFelt('kode', nyKode ? 'Vælg adgangskode (mindst 8 tegn)' : 'Adgangskode', `type="password" autocomplete="${nyKode ? 'new-password' : 'current-password'}" ${nyKode ? 'minlength="8"' : ''}`)}
    <div id="mangler" role="alert"></div><button class="stor">${knap}</button></form>`;
  $('#konto').onsubmit = async e => {
    e.preventDefault();
    const b = e.target.querySelector('button'), m = $('#mangler');
    b.disabled = true; m.textContent = '';
    try { await handling($('#mail').value.trim().toLowerCase(), $('#kode').value); }
    catch (f) { m.innerHTML = `<p>${esc(loginTekst(f))}</p>`; b.disabled = false; }
  };
  scrollTo(0, 0);
}
function visLogin(besked_) {
  kontoside('Log ind', besked_, 'Log ind', false, async (m, k) => { await api.logInd(m, k); await visStart(); synk.koer(); });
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
async function logUd() {
  await gemNu();
  const venter = (await lager.alle()).filter(s => s.synk === 'venter' || s.status !== 'afsluttet').length;
  if (!confirm(venter ? `${venter} ${venter === 1 ? 'køreseddel er' : 'køresedler er'} ikke sendt endnu. De bliver på telefonen, til du logger ind igen. Vil du logge ud?` : 'Vil du logge ud?')) return;
  for (const s of await lager.alle()) if (s.status === 'afsluttet' && s.synk === 'ok') await lager.slet(s.id);
  await api.logUd(); visLogin();
}

// ── TOP OG FANER ──
let fane = 'mine';
function visTop() {
  const p = api.profil(), k = p?.rolle === 'kontor';
  top_.innerHTML = `<h1 class="maerke">VTS</h1><button class="tilbage" id="ud">Log ud</button>`;
  $('#ud').onclick = logUd;
  return k ? `<nav>${[['kontor', 'Alle køresedler'], ['folk', 'Medarbejdere'], ['mine', 'Min kørsel']].map(([id, n]) =>
    `<button data-fane="${id}" ${fane === id ? 'aria-current="page"' : ''}>${n}</button>`).join('')}</nav>` : '';
}
const bindFaner = () => app.querySelectorAll('[data-fane]').forEach(b => b.onclick = () => { fane = b.dataset.fane; visFane(); });
const visFane = () => fane === 'kontor' ? visKontor() : fane === 'folk' ? visFolk() : visOversigt();
function visStart() { fane = api.profil()?.rolle === 'kontor' ? 'kontor' : 'mine'; return visFane(); }

async function start() {
  const kode = (location.hash.match(/^#invitation=([0-9a-f-]{36})$/i) || [])[1];
  if (kode && !api.session()) return visInvitation(kode);
  if (kode) { history.replaceState(null, '', location.pathname); besked('Du er allerede logget ind. Log ud for at bruge invitationen.'); }
  if (!api.session() || !api.profil()) return visLogin();
  await visStart(); synk.koer();
}
