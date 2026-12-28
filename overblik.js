// ── KONTORETS OVERBLIK ── Dagens køresedler samlet. På en bred skærm gennemgås de ved siden af listen.
let syn = 'dag', dag = '', foelgIdag = true, valgt = null, overblik = [], ikkeModtaget = [];
const bred = () => matchMedia('(min-width: 1000px)').matches;
const flytDag = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const LET = PULJE.replace('underskrift,', '');

const synValg = () => `<div class="valg" role="group" aria-label="Vis køresedler">${[['dag', 'Dag'], ['mangler', 'Mangler godkendelse'], ['maaned', 'Måned']].map(([k, n]) => `<button data-syn="${k}" aria-pressed="${syn === k}">${n}</button>`).join('')}</div>`;
const bindSyn = () => app.querySelectorAll('[data-syn]').forEach(b => b.onclick = () => { syn = b.dataset.syn; valgt = null; visKontor(); });
const visKontor = () => syn === 'maaned' ? visMaaned() : visOverblik();

async function visOverblik() {
  await gemNu(); aktuel = null; dag ||= idag();
  const nr = ++visning;
  app.innerHTML = `${visTop()}${synValg()}<div id="paamind"></div><div id="overblik"><section id="liste">
    ${syn === 'dag' ? `<div class="dagvalg"><button class="lille" id="foer" aria-label="Dagen før">‹</button><input type="date" id="dag" aria-label="Dag" value="${dag}"><button class="lille" id="efter" aria-label="Dagen efter">›</button><button class="svag" id="idag">I dag</button></div>` : ''}
    <div id="indhold"><p class="tom">Henter køresedler</p></div></section><section id="gennemsyn" aria-live="polite"></section></div><div id="backup" hidden></div>`;
  bindFaner(); bindSyn(); visBackup(nr);
  if (syn === 'dag') {
    const til = d => { dag = d; foelgIdag = d === idag(); valgt = null; visOverblik(); };
    $('#foer').onclick = () => til(flytDag(dag, -1)); $('#efter').onclick = () => til(flytDag(dag, 1)); $('#idag').onclick = () => til(idag());
    $('#dag').onchange = e => { if (e.target.value) til(e.target.value); };
  }
  scrollTo(0, 0);
  try { await hentOverblik(nr); if (nr === visning && valgt && bred()) await visGennemsyn(valgt); else if (nr === visning) tomtGennemsyn(); }
  catch (e) { if (nr === visning) kontorFejl(e); }
}

async function hentOverblik(nr) {
  let liste, mangler_ = [];
  if (syn === 'dag') {
    const u = ugeStart(dag), [r, folk] = await Promise.all([
      api.alle(`/rest/v1/koeresedler?select=${LET}&dato=gte.${u}&dato=lte.${flytDag(u, 6)}&order=dato,id`),
      api.kald('/rest/v1/profiler?select=id,navn&aktiv=eq.true&rolle=eq.chauffoer&order=navn')]);
    liste = r.map(fraServer);
    const har = new Set(liste.filter(s => s.dato === dag).map(s => s.bruger));
    mangler_ = folk.filter(f => !har.has(f.id));
  } else liste = (await api.alle(`/rest/v1/koeresedler?select=${LET}&godkendt_tid=is.null&order=dato,id`)).map(fraServer);
  if (nr !== visning || !$('#overblik')) return;
  kontorListe = liste; ikkeModtaget = mangler_;
  overblik = (syn === 'dag' ? liste.filter(s => s.dato === dag) : liste).sort((a, b) => a.dato.localeCompare(b.dato) || a.chauffoer.localeCompare(b.chauffoer, 'da') || a.start.localeCompare(b.start));
  tegnOverblik();
}

function tegnOverblik() {
  const fokus = document.activeElement?.dataset?.aabn, dagsyn = syn === 'dag', aabne = overblik.filter(s => !s.godkendt_tid).length;
  const sum = overblik.reduce((n, s) => { const b = beregn(s); return { t: n.t + (b.arbejde || 0), km: n.km + (b.km || 0), ture: n.ture + s.ture.length }; }, { t: 0, km: 0, ture: 0 });
  $('#indhold').innerHTML = `${dagsyn ? `<h2 class="titel">${esc(langDato(dag))}</h2>` : ''}
    ${overblik.length ? `<p class="total">${overblik.length} ${overblik.length === 1 ? 'køreseddel' : 'køresedler'}, ${aabne ? `${aabne} mangler godkendelse` : 'alle er godkendt'}<br>${sum.ture} ${sum.ture === 1 ? 'tur' : 'ture'}, ${timerTekst(sum.t)} og ${sum.km} km</p>
    <ul>${overblik.map(s => { const r = beregn(s), adv = dagsyn ? advarsler(s, kontorListe).adv : r.advarsler; return `<li><button class="seddel linje" data-aabn="${s.id}" ${s.id === valgt ? 'aria-current="true"' : ''}>
      <strong>${esc(s.chauffoer)}</strong><span class="${s.godkendt_tid ? 'ok' : 'venter'}">${s.godkendt_tid ? 'Godkendt' : 'Mangler godkendelse'}</span>
      <span>${dagsyn ? '' : esc(langDato(s.dato)) + ' · '}${esc(s.start)}–${esc(s.slut)} · ${timerTekst(r.arbejde)} · ${r.km} km · ${esc(s.regnr)}</span>
      ${s.ture.map(t => `<span>${esc(t.kunde)}: ${esc(t.fra)} til ${esc(t.til)}</span>`).join('')}
      ${adv.length || billederPaa(s).length ? `<span>${[adv.length && `<b class="venter">${adv.length} ${adv.length === 1 ? 'advarsel' : 'advarsler'}</b>`, billederPaa(s).length && `${billederPaa(s).length} ${billederPaa(s).length === 1 ? 'billede' : 'billeder'}`].filter(Boolean).join(' · ')}</span>` : ''}</button></li>`; }).join('')}</ul>`
    : `<p class="tom">${dagsyn ? 'Der er ingen køresedler på denne dag endnu.' : 'Alle køresedler er godkendt.'}</p>`}
    ${dagsyn && ikkeModtaget.length && dag <= idag() ? `<h2>Ingen køreseddel fra</h2><p class="note">${ikkeModtaget.map(f => esc(f.navn)).join(', ')}</p>` : ''}
    ${dagsyn && overblik.length ? '<button class="svag" id="csv">Hent dagen som regneark</button>' : ''}`;
  app.querySelectorAll('[data-aabn]').forEach(b => b.onclick = () => aabnKontor(b.dataset.aabn));
  if ($('#csv')) $('#csv').onclick = () => hentCsv(overblik);
  if (fokus) app.querySelector(`[data-aabn="${fokus}"]`)?.focus({ preventScroll: true });
}
const tomtGennemsyn = () => { if ($('#gennemsyn')) $('#gennemsyn').innerHTML = overblik.length ? '<p class="tom">Vælg en køreseddel for at gennemgå den.</p>' : ''; };

// Hele køresedlen, så kontoret kan kontrollere den uden at åbne PDF'en
function turDetaljer(s) {
  const kl = t => t ? ` kl. ${esc(t)}` : '';
  return `<ol class="ture">${s.ture.map(t => `<li><b>${esc(t.kunde)}</b><br>${esc(t.fra)}${kl(t.laesset)} til ${esc(t.til)}${kl(t.losset)}
    ${[['Ordre', t.ordre], ['Gods', t.gods], ['Antal', t.antal], ['Vægt', t.vaegt], ['Ventetid', t.vent && t.vent + ' min'], ['Modtaget af', t.modtager]].filter(x => x[1]).map(([n, v]) => `<br><small>${n}: ${esc(v)}</small>`).join('')}</li>`).join('')}</ol>`;
}
async function hentSeddel(id) {
  const [r] = await api.kald(`/rest/v1/koeresedler?select=${PULJE}&id=eq.${id}`);
  if (!r) throw new Error('Køresedlen kunne ikke findes.');
  const s = fraServer(r), u = ugeStart(s.dato);
  // Chaufførens uge, så ugens timer bliver regnet rigtigt
  s.uge = (await api.alle(`/rest/v1/koeresedler?select=${LET}&bruger=eq.${s.bruger}&dato=gte.${u}&dato=lte.${flytDag(u, 6)}&order=dato,id`)).map(fraServer);
  return s;
}
async function visGennemsyn(id) {
  valgt = id;
  app.querySelectorAll('[data-aabn]').forEach(b => b.dataset.aabn === id ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current'));
  const g = $('#gennemsyn'), nr = visning;
  let s;
  try { s = await hentSeddel(id); }
  catch (e) { if (e.status === 401) return visLogin(e.message); if (g.isConnected && valgt === id) g.innerHTML = `<p class="tom">${esc(e.message)}</p>`; return; }
  if (nr !== visning || valgt !== id || !g.isConnected) return;
  const { r, adv } = advarsler(s, s.uge), per = l => (l || []).filter(p => p.fra).map(p => `${esc(p.fra)}–${esc(p.til)}`).join(', ');
  g.dataset.udgave = s.opdateret;
  g.innerHTML = `<h2 class="titel">${esc(s.chauffoer)}</h2><p class="note">${esc(langDato(s.dato))}. Køreseddel ${esc(s.nr)}</p>
    <p class="${s.godkendt_tid ? 'ok' : 'venter'}"><b>${s.godkendt_tid ? `Godkendt af ${esc(s.godkendt_navn)}` : 'Mangler godkendelse'}</b></p>
    ${s.godkendt_tid ? '' : '<button class="stor" id="g-godkend">Godkend køreseddel</button>'}
    ${adv.length ? `<div class="advarsel">${adv.map(t => `<p>${esc(t)}</p>`).join('')}</div>` : ''}
    <dl><dt>Bil</dt><dd>${esc([s.regnr, s.haenger].filter(Boolean).join(' + '))}</dd><dt>Tid</dt><dd>${esc(s.start)}–${esc(s.slut)}</dd><dt>Arbejdstid</dt><dd>${timerTekst(r.arbejde)}</dd>
    <dt>Pause</dt><dd>${r.pause} min${per(s.pauser) ? ` (${per(s.pauser)})` : ''}</dd>${r.raadighed ? `<dt>Rådighedstid</dt><dd>${r.raadighed} min (${per(s.raadighed)})</dd>` : ''}
    <dt>Kørt</dt><dd>${r.km} km (${esc(s.kmStart)}–${esc(s.kmSlut)})</dd>${s.andenTimer ? `<dt>Anden arbejdsgiver</dt><dd>${esc(s.andenTimer)} timer</dd>` : ''}</dl>
    <h2>Ture</h2>${turDetaljer(s)}
    ${s.bemaerkninger?.trim() ? `<h2>Bemærkninger</h2><p>${esc(s.bemaerkninger)}</p>` : ''}
    ${billedVisning(s)}
    <h2>Underskrift</h2><div class="underskrift"><img alt="Underskrift fra ${esc(s.chauffoer)}" src="${esc(s.underskriftChauffoer)}"></div>
    <button class="svag" id="g-pdf">Hent PDF</button>${s.bruger === api.session()?.id ? '' : '<button class="svag" id="g-skriv">Skriv til chaufføren</button>'}`;
  g.scrollTop = 0;
  indsaetBilleder(s);
  $('#g-pdf').onclick = async e => { const b = e.target; b.disabled = true; try { gemFil(await lavPdf(s), `Køreseddel ${s.nr}.pdf`); } catch { besked('PDF kunne ikke laves. Prøv igen.'); } b.disabled = false; };
  if ($('#g-skriv')) $('#g-skriv').onclick = () => aabnLink('#samtale=' + s.bruger).catch(e => besked(e.message));
  if ($('#g-godkend')) $('#g-godkend').onclick = async e => {
    e.target.disabled = true;
    try { await api.rpc('godkend_koereseddel', { p_id: s.id, p_opdateret: s.opdateret }); }
    catch (f) { if (f.status === 401) return visLogin(f.message); besked(f.message); if (!f.offline && nr === visning) { await hentOverblik(nr).catch(() => {}); if (valgt === id) await visGennemsyn(id); } else e.target.disabled = false; return; }
    notif.meld('godkendt', s.id);
    besked(`Køresedlen fra ${s.chauffoer} er godkendt.`);
    if (nr !== visning || valgt !== id) return;
    // Videre til den næste, der mangler
    const i = overblik.findIndex(x => x.id === id), naeste = [...overblik.slice(i + 1), ...overblik.slice(0, i)].find(x => !x.godkendt_tid)?.id;
    await hentOverblik(nr).catch(() => {});
    if (nr === visning) await visGennemsyn(naeste || id);
  };
}

// Nye og rettede køresedler kommer selv frem
setInterval(async () => {
  if (!$('#overblik') || document.hidden || !api.session() || !navigator.onLine) return;
  if (foelgIdag && syn === 'dag' && dag !== idag() && !valgt) { dag = idag(); return visOverblik(); }
  const nr = visning;
  try {
    await hentOverblik(nr);
    const s = overblik.find(x => x.id === valgt), g = $('#gennemsyn');
    if (nr !== visning || !g || !bred()) return;
    if (!valgt) return tomtGennemsyn();
    if (s && g.dataset.udgave && s.opdateret !== g.dataset.udgave) { besked(`Køresedlen fra ${s.chauffoer} er ændret og vises igen.`); await visGennemsyn(valgt); }
  } catch {} // prøver igen om lidt
}, 30000);
