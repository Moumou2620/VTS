// ── BESKEDER ── Mellem to medarbejdere eller til alle. Hentes direkte og gemmes ikke på enheden.
const ALLE = '00000000-0000-0000-0000-000000000000';
let samtaler = [], ulaeste = 0, aabenSamtale = null, beskedListe = [], beskedAntal = 100, udkast = {}, sendesNu = false;
const beskedTid = t => { const d = new Date(t), i = new Date(); return d.toLocaleString('da-DK', d.toDateString() === i.toDateString() ? { timeStyle: 'short' } : { dateStyle: 'short', timeStyle: 'short' }); };
const beskedNavn = id => id === api.session()?.id ? 'Dig' : samtaler.find(s => s.id === id)?.navn || 'Tidligere medarbejder';
const talMaerke = n => n ? ` <b class="antal" aria-label="${n} ulæste">${n > 99 ? '99+' : n}</b>` : '';

function visUlaeste() {
  const b = app.querySelector('[data-fane=beskeder]');
  if (b) b.innerHTML = 'Beskeder' + talMaerke(ulaeste);
  ulaeste ? navigator.setAppBadge?.(ulaeste)?.catch?.(() => {}) : navigator.clearAppBadge?.()?.catch?.(() => {});
}
async function hentSamtaler() {
  samtaler = await api.rpc('samtaler', {});
  ulaeste = samtaler.reduce((n, s) => n + s.ulaeste, 0);
  visUlaeste();
}

async function visSamtaler() {
  await gemNu(); aktuel = null; aabenSamtale = null;
  const nr = ++visning;
  app.innerHTML = `${visTop()}<h2>Beskeder</h2><div id="indhold"><p class="tom">Henter beskeder</p></div>`;
  bindFaner(); scrollTo(0, 0);
  try { await hentSamtaler(); if (nr === visning) tegnSamtaler(); } catch (e) { if (nr === visning) kontorFejl(e); }
}
function tegnSamtaler() {
  if (!$('#indhold') || fane !== 'beskeder' || aabenSamtale) return;
  $('#indhold').innerHTML = `<ul>${samtaler.map(s => `<li><button class="seddel" data-samtale="${s.id}"><strong>${s.id === ALLE ? 'Alle medarbejdere' : esc(s.navn)}${talMaerke(s.ulaeste)}</strong>
    <span class="uddrag">${s.sidste ? esc(`${s.id === ALLE || s.sidste_fra === api.session()?.id ? beskedNavn(s.sidste_fra) + ': ' : ''}${s.sidste}`) : s.rolle === 'kontor' ? 'Kontor' : s.id === ALLE ? 'Skriv til alle på én gang' : 'Chauffør'}</span>
    ${s.sidste_tid ? `<span>${beskedTid(s.sidste_tid)}</span>` : ''}</button></li>`).join('')}</ul>${samtaler.length < 2 ? '<p class="tom">Der er ingen andre medarbejdere endnu.</p>' : ''}`;
  app.querySelectorAll('[data-samtale]').forEach(b => b.onclick = () => visSamtale(b.dataset.samtale));
}

async function visSamtale(id) {
  const s = samtaler.find(x => x.id === id); if (!s) return visSamtaler();
  const nr = ++visning;
  aabenSamtale = id; beskedListe = []; beskedAntal = 100;
  top_.innerHTML = `<button class="tilbage" id="tilbage">Tilbage</button><span class="maerke">VTS</span>`;
  app.innerHTML = `<h2>${id === ALLE ? 'Alle medarbejdere' : esc(s.navn)}</h2><p class="note">${id === ALLE ? 'Alle medarbejdere kan læse det, du skriver her.' : `Kun du og ${esc(s.navn)} kan læse beskederne i appen.`}</p>
    <div id="traad" aria-live="polite"><p class="tom">Henter beskeder</p></div>
    ${s.aktiv ? `<form id="skriv"><textarea id="tekst" rows="2" maxlength="2000" aria-label="Skriv en besked" placeholder="Skriv en besked"></textarea><button class="lille">Send</button></form>` : '<p class="tom">Medarbejderens adgang er lukket.</p>'}`;
  $('#tilbage').onclick = visSamtaler;
  if (s.aktiv) {
    const t = $('#tekst'), f = $('#skriv');
    t.value = udkast[id]?.tekst || '';
    t.oninput = () => { udkast[id] = { id: nytId(), tekst: t.value }; };
    f.onsubmit = async e => {
      e.preventDefault();
      const u = udkast[id]; if (!u?.tekst.trim() || sendesNu) return;
      const b = f.querySelector('button'); sendesNu = b.disabled = true;
      try {
        // Samme id ved nyt forsøg, så en besked ikke kommer to gange på dårligt net
        try { await api.kald('/rest/v1/beskeder', 'POST', { id: u.id, til: id === ALLE ? null : id, tekst: u.tekst.trim() }); }
        catch (x) { if (x.kode !== '23505') throw x; }
        notif.meld('besked', u.id);
        if (udkast[id] === u) { delete udkast[id]; t.value = ''; }
        await hentTraad(id, true);
      } catch (x) { if (x.status === 401) return visLogin(x.message); besked(x.offline ? 'Beskeden er ikke sendt. Prøv igen, når der er net.' : x.message); }
      finally { sendesNu = b.disabled = false; }
    };
  }
  try { await hentTraad(id, true); } catch (e) { if (e.status === 401) return visLogin(e.message); if (nr === visning && $('#traad')) $('#traad').innerHTML = `<p class="tom">${esc(e.message)}</p>`; }
}
async function hentTraad(id, ned) {
  const mig = api.session()?.id;
  const hvor = id === ALLE ? 'til=is.null' : `or=(and(fra.eq.${id},til.eq.${mig}),and(fra.eq.${mig},til.eq.${id}))`;
  const r = (await api.kald(`/rest/v1/beskeder?select=id,fra,tekst,oprettet&${hvor}&order=oprettet.desc,id&limit=${beskedAntal}`)).reverse();
  if (aabenSamtale !== id || !$('#traad')) return;
  const nyt = !r.length || r.at(-1).id !== beskedListe.at(-1)?.id, naerBund = innerHeight + scrollY > document.documentElement.scrollHeight - 160;
  if (!nyt && r.length === beskedListe.length) return;
  beskedListe = r;
  $('#traad').innerHTML = r.length ? `${r.length === beskedAntal ? '<button type="button" class="svag" id="aeldre">Vis ældre beskeder</button>' : ''}${r.map(b => `<div class="boble ${b.fra === mig ? 'min' : ''}">
    ${id === ALLE && b.fra !== mig ? `<b>${esc(beskedNavn(b.fra))}</b>` : ''}<p>${esc(b.tekst)}</p><small>${beskedTid(b.oprettet)}</small></div>`).join('')}` : '<p class="tom">Der er ingen beskeder endnu.</p>';
  if ($('#aeldre')) $('#aeldre').onclick = () => { beskedAntal += 100; hentTraad(id).catch(e => besked(e.message)); };
  if (ned || (nyt && naerBund)) scrollTo(0, document.documentElement.scrollHeight);
  if (r.length && !document.hidden) { await api.rpc('laes_samtale', { p_samtale: id, p_tid: r.at(-1).oprettet }); await hentSamtaler(); }
}

let beskedSlag = 0;
async function tjekBeskeder(nu_) {
  if (document.hidden || !api.session() || !api.profil() || !navigator.onLine) return;
  try {
    if (aabenSamtale && $('#traad')) return await hentTraad(aabenSamtale);
    if (nu_ === true || beskedSlag++ % 5 === 0) { await hentSamtaler(); tegnSamtaler(); }
  } catch {} // prøver igen om lidt
}
setInterval(tjekBeskeder, 6000);
addEventListener('visibilitychange', () => tjekBeskeder(true));
