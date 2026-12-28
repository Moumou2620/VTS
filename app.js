// ── LAGER ── Køresedler ligger på telefonen, så appen virker uden net. synk.js sender dem til kontoret.
const db = new Promise((ok, fejl) => {
  const r = indexedDB.open('vts-koeresedler', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('sedler', { keyPath: 'id' });
  r.onsuccess = () => ok(r.result);
  r.onerror = () => fejl(r.error);
});
const udfoer = async (mode, f) => {
  const d = await db;
  return new Promise((ok, fejl) => {
    const t = d.transaction('sedler', mode), r = f(t.objectStore('sedler'));
    t.oncomplete = () => ok(r.result);
    t.onerror = t.onabort = () => fejl(t.error);
  });
};
const lager = {
  // Kun den bruger, der er logget ind. Flere kan dele en telefon.
  alle: async () => { const mig = api.session()?.id; return (await udfoer('readonly', s => s.getAll())).filter(s => s.bruger === mig); },
  hent: id => udfoer('readonly', s => s.get(id)),
  gem: x => udfoer('readwrite', s => s.put(x)),
  slet: id => udfoer('readwrite', s => s.delete(id)),
};

// ── HJÆLPERE ──
const $ = s => document.querySelector(s);
const app = $('#app'), top_ = $('#top');
const esc = t => String(t ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const to = n => String(n).padStart(2, '0');
const idag = () => { const d = new Date(); return `${d.getFullYear()}-${to(d.getMonth() + 1)}-${to(d.getDate())}`; };
const nu = () => { const d = new Date(); return `${to(d.getHours())}:${to(d.getMinutes())}`; };
const nytId = () => crypto.randomUUID();
const langDato = d => d ? new Date(d + 'T12:00').toLocaleDateString('da-DK', { weekday: 'long', day: 'numeric', month: 'long' }) : 'Uden dato';
const nyTur = () => ({ kunde: '', ordre: '', fra: '', til: '', laesset: '', losset: '', gods: '', antal: '', vaegt: '', vent: '', modtager: '' });

let beskedUr;
function besked(t) {
  const b = $('#besked'); b.textContent = t; b.className = 'vis';
  clearTimeout(beskedUr); beskedUr = setTimeout(() => b.className = '', 3500);
}
function gemFil(blob, navn) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = navn; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

// ── OVERSIGT ──
let sedler = [], aktuel = null, maaned = idag().slice(0, 7);

async function visOversigt() {
  await gemNu();
  aktuel = null;
  sedler = (await lager.alle()).sort((a, b) => (b.dato + b.start).localeCompare(a.dato + a.start));
  const kladder = sedler.filter(s => s.status !== 'afsluttet');
  const faerdige = sedler.filter(s => s.status === 'afsluttet' && s.dato.startsWith(maaned));
  const timer = faerdige.reduce((n, s) => n + (beregn(s).arbejde || 0), 0);
  const km = faerdige.reduce((n, s) => n + (beregn(s).km || 0), 0);
  const kort = s => {
    const r = beregn(s);
    return `<li><button class="seddel" data-aabn="${esc(s.id)}">
      <strong>${esc(langDato(s.dato))}</strong>
      <span>${esc([s.regnr, s.ture.map(t => t.kunde).filter(Boolean).join(', ')].filter(Boolean).join(' · ') || 'Ikke udfyldt endnu')}</span>
      <span>${r.arbejde == null ? 'I gang' : timerTekst(r.arbejde)}${r.km == null ? '' : ` · ${r.km} km`}</span>
      ${s.status === 'afsluttet' ? `<span class="${s.synk === 'ok' ? 'ok' : 'venter'}">${synkTekst(s)}</span>` : ''}
    </button></li>`;
  };
  const venter = sedler.filter(s => s.synk === 'venter').length, foto = venter ? 0 : (await ventendeBilleder()).length;
  app.innerHTML = `${visTop()}
    ${synk.fejl ? `<div class="advarsel"><p>${esc(synk.fejl)}</p></div>` : venter ? `<div class="advarsel"><p>${venter} ${venter === 1 ? 'køreseddel venter' : 'køresedler venter'} på at blive sendt. Det sker automatisk, når der er net.</p></div>` : foto ? `<div class="advarsel"><p>${foto} ${foto === 1 ? 'billede' : 'billeder'} mangler at blive sendt. Det sker automatisk, når der er net.</p></div>` : ''}
    <button class="stor" id="ny">Ny køreseddel</button>
    ${kladder.length ? `<h2>Ikke afsluttet</h2><ul>${kladder.map(kort).join('')}</ul>` : ''}
    <div class="raekke"><h2>Afsluttede</h2><input type="month" id="maaned" aria-label="Måned" value="${maaned}"></div>
    ${faerdige.length ? `<p class="total">${timerTekst(timer)} og ${km} km på ${faerdige.length} ${faerdige.length === 1 ? 'køreseddel' : 'køresedler'}</p>
      <ul>${faerdige.map(kort).join('')}</ul>
      <button class="svag" id="csv">Hent måneden som regneark</button>`
    : '<p class="tom">Ingen afsluttede køresedler i denne måned.</p>'}`;
  bindFaner();
  $('#ny').onclick = nySeddel;
  $('#maaned').onchange = e => { if (e.target.value) { maaned = e.target.value; visOversigt(); } };
  if ($('#csv')) $('#csv').onclick = () => hentCsv([...faerdige].reverse());
  app.querySelectorAll('[data-aabn]').forEach(b => b.onclick = () => aabn(b.dataset.aabn));
}
const synkTekst = s => s.synk !== 'ok' ? 'Venter på at blive sendt' : s.godkendt_tid ? `Godkendt af ${esc(s.godkendt_navn)}` : 'Sendt til kontoret';
// Opdaterer skærmen efter synkronisering uden at forstyrre en, der er ved at udfylde
async function efterSynk() {
  if (!api.session()) return;
  if (aktuel?.status === 'afsluttet' && aktuel.bruger === api.session().id && !kontorVisning) {
    const n = await lager.hent(aktuel.id);
    if (n && aktuel?.id === n.id && (n.synk !== aktuel.synk || n.opdateret !== aktuel.opdateret)) { aktuel = n; visFaerdig(); }
  } else if (!aktuel && fane === 'mine' && $('#ny')) visOversigt();
}

function hentCsv(liste) {
  const celle = v => {
    let t = String(v ?? '');
    if (/^[=+\-@\t]/.test(t)) t = "'" + t; // så regnearket ikke læser tekst som en formel
    return `"${t.replace(/"/g, '""')}"`;
  };
  const tal = m => (m / 60).toFixed(2).replace('.', ',');
  const r = [['Nr.', 'Dato', 'Chauffør', 'Medarbejdernr.', 'Bil', 'Start', 'Slut', 'Pause (min)', 'Rådighedstid (min)', 'Arbejdstid (timer)', 'Anden arbejdsgiver (timer)', 'Start-km', 'Slut-km', 'Kørte km', 'Ture', 'Kunder', 'Ventetid (min)', 'Godkendt af']];
  liste.forEach(s => {
    const b = beregn(s);
    r.push([s.nr, danskDato(s.dato), s.chauffoer, s.medarbejdernr, s.regnr, s.start, s.slut, b.pause, b.raadighed, tal(b.arbejde), s.andenTimer.replace('.', ','),
      s.kmStart, s.kmSlut, b.km, s.ture.length, [...new Set(s.ture.map(t => t.kunde))].join(', '), s.ture.reduce((n, t) => n + +t.vent, 0), s.godkendt_navn]);
  });
  gemFil(new Blob(['\ufeff' + r.map(x => x.map(celle).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }), `VTS køresedler ${maaned}.csv`);
}

async function nySeddel() {
  const p = api.profil();
  const f = sedler[0] || {}; // seneste seddel udfylder det, der plejer at være ens
  const s = {
    id: nytId(), bruger: p.id, status: 'kladde', nr: '', dato: idag(), chauffoer: p.navn, medarbejdernr: p.medarbejdernr,
    regnr: f.regnr || '', haenger: f.haenger || '', start: '', slut: '', kmStart: f.kmSlut || '', kmSlut: '', andenTimer: '',
    pauser: [], raadighed: [], ture: [nyTur()], billeder: [], bemaerkninger: '', underskriftChauffoer: '',
  };
  await lager.gem(s);
  navigator.storage?.persist?.();
  aabn(s.id);
}

// ── KØRESEDDEL ──
let kontorVisning = false;
async function aabn(id) {
  aktuel = await lager.hent(id);
  if (!aktuel) return visOversigt();
  sedler = await lager.alle();
  aktuel.status === 'afsluttet' ? visFaerdig() : visSkema();
  scrollTo(0, 0);
}

const felt = (sti, navn, attr = '', hjaelp = '') => {
  const v = sti.split('.').reduce((o, k) => o[k], aktuel), id = 'f-' + sti.replace(/\./g, '-');
  return `<div class="felt"><label for="${id}">${navn}</label><input id="${id}" data-sti="${sti}" value="${esc(v)}" ${attr || 'type="text"'}>${hjaelp && `<small>${hjaelp}</small>`}</div>`;
};
const tid = (sti, navn) => `<div class="tid">${felt(sti, navn, 'type="time"')}<button type="button" class="nu" data-nu="${sti}" aria-label="${navn}: brug klokken nu">Nu</button></div>`;
const TAL = 'type="number" inputmode="numeric" min="0"';

function periodeListe(navn, ental) {
  return aktuel[navn].map((p, i) => `<div class="periode">${tid(`${navn}.${i}.fra`, 'Fra')}${tid(`${navn}.${i}.til`, 'Til')}
    <button type="button" class="fjern" data-fjern="${navn}.${i}">Fjern ${ental}</button></div>`).join('')
    + `<button type="button" class="svag" data-tilfoej="${navn}">Tilføj ${ental}</button>`;
}

function visSkema() {
  const s = aktuel, unik = k => [...new Set(sedler.flatMap(x => k === 'regnr' ? x.regnr : x.ture.flatMap(t => k === 'kunde' ? t.kunde : [t.fra, t.til])).filter(Boolean))];
  const liste = (id, v) => `<datalist id="${id}">${v.map(x => `<option value="${esc(x)}">`).join('')}</datalist>`;
  top_.innerHTML = `<button class="tilbage" id="tilbage">Tilbage</button><span class="maerke">VTS</span>`;
  app.innerHTML = `<form id="skema" autocomplete="off" novalidate>
    ${liste('l-kunde', unik('kunde'))}${liste('l-sted', unik('sted'))}${liste('l-regnr', unik('regnr'))}
    <section><h2>Chauffør og bil</h2>
      ${felt('dato', 'Dato', 'type="date"')}
      <p><b>${esc(s.chauffoer)}</b>${s.medarbejdernr ? `, nr. ${esc(s.medarbejdernr)}` : ''}</p>
      <div class="to">${felt('regnr', 'Bilens reg.nr.', 'type="text" list="l-regnr" autocapitalize="characters"')}${felt('haenger', 'Hængerens reg.nr.', 'type="text" autocapitalize="characters"')}</div>
    </section>
    <section><h2>Start</h2><div class="to">${tid('start', 'Starttid')}${felt('kmStart', 'Start-km', TAL)}</div></section>
    <section><h2>Ture</h2>${s.ture.map((t, i) => `<fieldset><legend>Tur ${i + 1}</legend>
        ${felt(`ture.${i}.kunde`, 'Kunde', 'type="text" list="l-kunde"')}
        ${felt(`ture.${i}.fra`, 'Læssested', 'type="text" list="l-sted"')}
        ${felt(`ture.${i}.til`, 'Losested', 'type="text" list="l-sted"')}
        <div class="to">${tid(`ture.${i}.laesset`, 'Læsset')}${tid(`ture.${i}.losset`, 'Losset')}</div>
        <details ${t.ordre || t.gods || t.antal || t.vaegt || t.vent || t.modtager ? 'open' : ''}><summary>Gods, ventetid og ordrenummer</summary>
          ${felt(`ture.${i}.ordre`, 'Ordre- eller fragtbrevsnummer')}
          ${felt(`ture.${i}.gods`, 'Gods')}
          <div class="to">${felt(`ture.${i}.antal`, 'Kolli/paller', TAL)}${felt(`ture.${i}.vaegt`, 'Vægt (kg)', TAL)}</div>
          <div class="to">${felt(`ture.${i}.vent`, 'Ventetid (min)', TAL)}${felt(`ture.${i}.modtager`, 'Modtaget af')}</div>
        </details>
        ${s.ture.length > 1 ? `<button type="button" class="fjern" data-fjern="ture.${i}">Fjern tur ${i + 1}</button>` : ''}
      </fieldset>`).join('')}
      <button type="button" class="svag" data-tilfoej="ture">Tilføj tur</button></section>
    ${billedAfsnit(s)}
    <section><h2>Pauser</h2>${periodeListe('pauser', 'pause')}</section>
    <section><h2>Rådighedstid</h2><p class="note">Ventetid, hvor du må forlade bilen og på forhånd ved, hvor længe det varer. Anden ventetid er arbejdstid.</p>${periodeListe('raadighed', 'rådighedstid')}</section>
    <section><h2>Slut</h2><div class="to">${tid('slut', 'Sluttid')}${felt('kmSlut', 'Slut-km', TAL)}</div>
      ${felt('andenTimer', 'Arbejde for anden arbejdsgiver i dag (timer)', 'type="number" inputmode="decimal" min="0" step="0.25"')}
      <div class="felt"><label for="bem">Bemærkninger</label><textarea id="bem" data-sti="bemaerkninger" rows="3">${esc(s.bemaerkninger)}</textarea></div></section>
    <section><h2>Underskrift</h2>${underskriftFelt('underskriftChauffoer', 'Chauffør')}</section>
    <div id="mangler" role="alert"></div>
    <button type="submit" class="stor">Afslut køreseddel</button>
    <button type="button" class="slet" id="slet">Slet kladden</button>
  </form><div id="status"></div>`;
  $('#tilbage').onclick = visOversigt;
  const f = $('#skema');
  f.oninput = e => { if (e.target.dataset.sti) saet(e.target.dataset.sti, e.target.value); };
  f.onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset;
    if (d.nu) { const i = f.querySelector(`[data-sti="${d.nu}"]`); i.value = nu(); saet(d.nu, i.value); }
    if (d.tilfoej) { aktuel[d.tilfoej].push(d.tilfoej === 'ture' ? nyTur() : { fra: '', til: '' }); genTegn(`[data-sti="${d.tilfoej}.${aktuel[d.tilfoej].length - 1}.${d.tilfoej === 'ture' ? 'kunde' : 'fra'}"]`); }
    if (d.fjern) {
      const [n, i] = d.fjern.split('.');
      if (!Object.values(aktuel[n][i]).some(Boolean) || confirm('Vil du fjerne det, du har udfyldt her?')) { aktuel[n].splice(i, 1); ugyldigUnderskrift(); genTegn(n === 'billeder' ? '[data-foto]' : `[data-tilfoej="${n}"]`); }
    }
    if (d.foto) $('#' + d.foto).click();
    if (d.ryd) { aktuel[d.ryd] = ''; genTegn(`[data-flade="${d.ryd}"]`); }
  };
  f.onsubmit = e => { e.preventDefault(); afslut(); };
  $('#slet').onclick = async () => { if (confirm('Vil du slette kladden? Den kan ikke hentes igen.')) { clearTimeout(gemUr); const id = aktuel.id; aktuel = null; await lager.slet(id); for (const b of await billedlager.mine()) if (b.seddel === id) await billedlager.slet(b.id); visOversigt(); } };
  for (const id of ['#kamera', '#album']) $(id).onchange = e => { const v = [...e.target.files]; e.target.value = ''; if (v.length) tilfoejBilleder(v); };
  indsaetBilleder(s);
  f.querySelectorAll('canvas').forEach(tegneflade);
  visStatus();
}
function genTegn(fokus) {
  const y = scrollY; planlaegGem(); visSkema(); scrollTo(0, y);
  $(fokus)?.focus({ preventScroll: true });
}

function saet(sti, v) {
  const k = sti.split('.'), sidste = k.pop();
  if (sidste === 'regnr' || sidste === 'haenger') v = v.toUpperCase();
  k.reduce((o, x) => o[x], aktuel)[sidste] = v;
  ugyldigUnderskrift();
  planlaegGem(); visStatus();
}
// En underskrift gælder kun det, der stod, da der blev skrevet under
function ugyldigUnderskrift() {
  if (!aktuel.underskriftChauffoer) return;
  aktuel.underskriftChauffoer = '';
  document.querySelectorAll('.underskrift').forEach(u => {
    u.outerHTML = underskriftFelt(u.dataset.navn, u.dataset.tekst);
  });
  document.querySelectorAll('.underskrift canvas').forEach(tegneflade);
  besked('Køresedlen er ændret. Skriv under igen.');
}

let gemUr;
function planlaegGem() { clearTimeout(gemUr); gemUr = setTimeout(gemNu, 400); }
async function gemNu() {
  clearTimeout(gemUr);
  if (!aktuel || aktuel.status === 'afsluttet') return;
  try { await lager.gem(aktuel); } catch (e) { besked('Køresedlen kunne ikke gemmes. Telefonen mangler måske plads.'); }
}
addEventListener('visibilitychange', () => { if (document.hidden) gemNu(); });

const dagensTid = s => (beregn(s).arbejde || 0) + +(s.andenTimer || 0) * 60;
function advarsler(s, alle) {
  const r = beregn(s), adv = [...r.advarsler];
  const uge = dagensTid(s) + (s.dato ? alle.filter(x => x.id !== s.id && x.bruger === s.bruger && x.dato && ugeStart(x.dato) === ugeStart(s.dato)).reduce((n, x) => n + dagensTid(x), 0) : 0);
  if (uge > 3600) adv.push(`Ugen er på ${timerTekst(uge)}. Grænsen er 60 timer på en uge.`);
  else if (uge > 2880) adv.push(`Ugen er på ${timerTekst(uge)}. Gennemsnittet over 4 måneder må højst være 48 timer.`);
  return { r, adv };
}
function visStatus() {
  const { r, adv } = advarsler(aktuel, sedler);
  $('#status').innerHTML = `<div class="tal"><span>Arbejdstid <b>${timerTekst(r.arbejde)}</b></span><span>Pause <b>${r.pause} min</b></span><span>Kørt <b>${r.km == null ? '–' : r.km + ' km'}</b></span></div>
    ${[...r.fejl, ...adv].map(t => `<p>${esc(t)}</p>`).join('')}`;
}

// ── UNDERSKRIFT ──
function underskriftFelt(navn, tekst) {
  return `<div class="underskrift" data-navn="${navn}" data-tekst="${tekst}"><span>${tekst}</span>${aktuel[navn]
    ? `<img src="${aktuel[navn]}" alt="Underskrift, ${tekst}">` : `<canvas data-flade="${navn}" tabindex="-1" aria-label="Skriv under her, ${tekst}"></canvas>`}
    <button type="button" class="fjern" data-ryd="${navn}">Ryd underskrift</button></div>`;
}
function tegneflade(l) {
  const c = l.getContext('2d'); let streg = false, laengde = 0, x, y;
  l.width = l.clientWidth * 2; l.height = l.clientHeight * 2;
  c.scale(2, 2); c.lineWidth = 2.4; c.lineCap = c.lineJoin = 'round'; c.strokeStyle = '#14183a';
  const pkt = e => { const r = l.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  l.onpointerdown = e => { streg = true; try { l.setPointerCapture(e.pointerId); } catch {} [x, y] = pkt(e); };
  l.onpointermove = e => {
    if (!streg) return;
    const [a, b] = pkt(e); c.beginPath(); c.moveTo(x, y); c.lineTo(a, b); c.stroke();
    laengde += Math.hypot(a - x, b - y); [x, y] = [a, b];
  };
  l.onpointerup = l.onpointercancel = () => {
    if (!streg) return; streg = false;
    if (laengde > 30) { aktuel[l.dataset.flade] = l.toDataURL('image/png'); planlaegGem(); }
  };
}

// ── AFSLUT ──
async function afslut() {
  const r = beregn(aktuel), m = mangler(aktuel);
  if (m.length || r.fejl.length) {
    $('#mangler').innerHTML = `<p><b>Køresedlen kan ikke afsluttes endnu.</b></p>${m.length ? `<p>Udfyld: ${esc(m.join('; '))}.</p>` : ''}${r.fejl.map(t => `<p>${esc(t)}</p>`).join('')}`;
    $('#mangler').scrollIntoView({ block: 'center' });
    return;
  }
  clearTimeout(gemUr);
  const init = (aktuel.chauffoer.match(/\p{L}+/gu) || ['X']).map(x => x[0]).join('').toUpperCase();
  const hvem = init + aktuel.bruger.slice(0, 3).toUpperCase(); // to chauffører kan have samme forbogstaver
  if (!aktuel.nr) {
    const start = `${aktuel.dato.replace(/-/g, '')}-${hvem}-`, brugt = sedler.map(s => s.nr).filter(n => n?.startsWith(start)).map(n => +n.slice(start.length));
    aktuel.nr = start + (Math.max(0, ...brugt) + 1);
  }
  const klar = { ...aktuel, status: 'afsluttet', afsluttet: new Date().toISOString(), synk: 'venter', godkendt_navn: null, godkendt_tid: null };
  try { await lager.gem(klar); } catch (e) { besked('Køresedlen kunne ikke gemmes. Prøv igen.'); return; }
  aktuel = klar; maaned = klar.dato.slice(0, 7);
  visFaerdig(); scrollTo(0, 0);
  await synk.igang; synk.koer();
}

function visFaerdig(kontor = false) {
  kontorVisning = kontor;
  const s = aktuel, { r, adv } = advarsler(s, kontor ? kontorListe : sedler);
  top_.innerHTML = `<button class="tilbage" id="tilbage">Tilbage</button><span class="maerke">VTS</span>`;
  app.innerHTML = `<h2 class="titel">${esc(langDato(s.dato))}</h2><p class="note">Køreseddel ${esc(s.nr)}</p>
    <p class="${s.synk === 'ok' ? 'ok' : 'venter'}"><b>${kontor && !s.godkendt_tid ? 'Mangler godkendelse' : synkTekst(s)}</b></p>
    <dl><dt>Chauffør</dt><dd>${esc(s.chauffoer)}</dd><dt>Bil</dt><dd>${esc([s.regnr, s.haenger].filter(Boolean).join(' + '))}</dd>
    <dt>Tid</dt><dd>${esc(s.start)}–${esc(s.slut)}</dd><dt>Arbejdstid</dt><dd>${timerTekst(r.arbejde)}</dd><dt>Pause</dt><dd>${r.pause} min</dd><dt>Kørt</dt><dd>${r.km} km</dd></dl>
    ${adv.length ? `<div class="advarsel">${adv.map(t => `<p>${esc(t)}</p>`).join('')}</div>` : ''}
    <ol class="ture">${s.ture.map(t => `<li><b>${esc(t.kunde)}</b><br>${esc(t.fra)} til ${esc(t.til)}</li>`).join('')}</ol>
    ${s.bemaerkninger?.trim() ? `<p><b>Bemærkninger</b><br>${esc(s.bemaerkninger)}</p>` : ''}
    ${billedVisning(s)}
    ${kontor && !s.godkendt_tid ? '<button class="stor" id="godkend">Godkend køreseddel</button>' : ''}
    <button class="svag" id="del">Send som PDF</button><button class="svag" id="hent">Hent PDF</button>
    ${kontor ? '' : '<button class="svag" id="ret">Ret køresedlen</button>'}`;
  $('#tilbage').onclick = visFane;
  indsaetBilleder(s);
  if ($('#godkend')) $('#godkend').onclick = async e => {
    e.target.disabled = true;
    try { await api.rpc('godkend_koereseddel', { p_id: s.id, p_opdateret: s.opdateret }); notif.meld('godkendt', s.id); await aabnKontor(s.id); besked('Køresedlen er godkendt.'); }
    catch (f) { besked(f.message); e.target.disabled = false; }
  };
  // PDF'en laves på forhånd: iPhone tillader kun deling lige efter et tryk
  const navn = `Køreseddel ${s.nr}.pdf`, pdf = lavPdf(s);
  pdf.catch(() => {});
  $('#hent').onclick = async () => { try { gemFil(await pdf, navn); } catch { besked('PDF kunne ikke laves. Åbn køresedlen igen.'); } };
  $('#del').onclick = async () => {
    try {
      const b = await pdf, fil = new File([b], navn, { type: 'application/pdf' });
      if (navigator.canShare?.({ files: [fil] })) await navigator.share({ files: [fil], title: navn });
      else { gemFil(b, navn); besked('PDF er hentet. Vedhæft den i en mail.'); }
    } catch (e) { if (e.name !== 'AbortError') besked('PDF kunne ikke sendes. Brug Hent PDF.'); }
  };
  if ($('#ret')) $('#ret').onclick = async () => {
    if (!confirm('Underskrift og godkendelse bliver fjernet, og køresedlen skal afsluttes igen. Vil du rette?')) return;
    aktuel = { ...s, status: 'kladde', underskriftChauffoer: '' };
    await lager.gem(aktuel); visSkema(); scrollTo(0, 0);
  };
}

start().catch(() => { app.innerHTML = '<p class="tom">Appen kan ikke gemme på denne enhed. Slå privat browsing fra, og åbn den igen.</p>'; });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).then(r => r.active.postMessage('tjek')).catch(() => {});
