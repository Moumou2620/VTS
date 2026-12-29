// ── KONTORET ── Data hentes direkte og gemmes ikke på enheden.
let kontorValg = '', kontorListe = [], visning = 0;
const kontorFejl = e => { if (e.status === 401) return visLogin(e.message); const f = $('#indhold'); if (f) f.innerHTML = `<p class="tom">${esc(e.message)}</p>`; };

async function visMaaned() {
  await gemNu(); aktuel = null;
  const nr = ++visning;
  app.innerHTML = `${visTop()}${synValg()}<div class="raekke"><h2>Køresedler</h2><input type="month" id="maaned" aria-label="Måned" value="${maaned}"></div><div id="paamind"></div><div id="indhold"><p class="tom">Henter køresedler</p></div><div id="backup"></div>`;
  bindFaner(); bindSyn(); visBackup(nr);
  $('#maaned').onchange = e => { if (e.target.value) { maaned = e.target.value; visMaaned(); } };
  scrollTo(0, 0);
  const [aar, md] = maaned.split('-').map(Number);
  const slut = new Date(Date.UTC(aar, md, 6)).toISOString().slice(0, 10); // en uge ekstra, så hele uger kan tælles
  try {
    const r = await api.alle(`/rest/v1/koeresedler?select=${PULJE.replace('underskrift,', '')}&dato=gte.${ugeStart(maaned + '-01')}&dato=lte.${slut}&order=dato.desc,id`);
    if (nr !== visning || !$('#indhold')) return;
    kontorListe = r.map(fraServer);
    tegnKontor();
  } catch (e) { if (nr === visning) kontorFejl(e); }
}

function tegnKontor() {
  const alle = kontorListe.filter(s => s.dato.startsWith(maaned)), folk = new Map();
  for (const s of alle) {
    const f = folk.get(s.bruger) || { navn: s.chauffoer, antal: 0, tid: 0, km: 0, mangler: 0 }, b = beregn(s);
    f.antal++; f.tid += b.arbejde || 0; f.km += b.km || 0; if (!s.godkendt_tid) f.mangler++;
    folk.set(s.bruger, f);
  }
  if (!folk.has(kontorValg)) kontorValg = '';
  const liste = alle.filter(s => !kontorValg || s.bruger === kontorValg);
  $('#indhold').innerHTML = !alle.length ? '<p class="tom">Der er ingen køresedler i denne måned.</p>' : `
    <div class="rul"><table><thead><tr><th>Chauffør</th><th>Timer</th><th>Km</th><th>Mangler godkendelse</th></tr></thead><tbody>
    ${[...folk.values()].sort((a, b) => a.navn.localeCompare(b.navn, 'da')).map(f => `<tr><td>${esc(f.navn)}</td><td>${(f.tid / 60).toFixed(2).replace('.', ',')}</td><td>${f.km}</td><td>${f.mangler || 'Ingen'}</td></tr>`).join('')}</tbody></table></div>
    <div class="felt"><label for="hvem">Vis</label><select id="hvem"><option value="">Alle chauffører</option>${[...folk].map(([id, f]) => `<option value="${id}" ${id === kontorValg ? 'selected' : ''}>${esc(f.navn)}</option>`).join('')}</select></div>
    <ul>${liste.map(s => { const { r, adv } = advarsler(s, kontorListe); return `<li><button class="seddel" data-aabn="${s.id}"><strong>${esc(langDato(s.dato))}</strong>
      <span>${esc([s.chauffoer, s.regnr, s.ture.map(t => t.kunde).join(', ')].join(' · '))}</span><span>${timerTekst(r.arbejde)} · ${r.km} km</span>
      <span class="${s.godkendt_tid ? 'ok' : 'venter'}">${s.godkendt_tid ? 'Godkendt' : 'Mangler godkendelse'}${adv.length ? `. ${adv.length} ${adv.length === 1 ? 'advarsel' : 'advarsler'}` : ''}</span></button></li>`; }).join('')}</ul>
    <button class="svag" id="csv">Hent som regneark</button>`;
  if (!alle.length) return;
  $('#hvem').onchange = e => { kontorValg = e.target.value; tegnKontor(); };
  $('#csv').onclick = () => hentCsv([...liste].reverse());
  app.querySelectorAll('[data-aabn]').forEach(b => b.onclick = () => aabnKontor(b.dataset.aabn));
}

async function aabnKontor(id) {
  if (bred() && $('#overblik')) return visGennemsyn(id);
  try {
    aktuel = await hentSeddel(id);
    visFaerdig(true); scrollTo(0, 0);
  } catch (e) { e.status === 401 ? visLogin(e.message) : besked(e.message); }
}

// ── BACKUP ── Alt i én fil: køresedler med underskrifter, tidligere udgaver og medarbejdere.
const BACKUP_DAGE = 30;
async function visBackup(nr) {
  try {
    const [[sidst], [foerste]] = await Promise.all([
      api.kald('/rest/v1/backup_log?select=tid&order=tid.desc&limit=1'),
      api.kald('/rest/v1/koeresedler?select=oprettet&order=oprettet&limit=1')]);
    if (nr !== visning || !$('#backup')) return;
    const dato = sidst && new Date(sidst.tid).toLocaleDateString('da-DK', { day: 'numeric', month: 'long', year: 'numeric' });
    const fra = sidst?.tid || foerste?.oprettet, forfalden = fra && Date.now() - new Date(fra) > BACKUP_DAGE * 864e5;
    $('#paamind').innerHTML = forfalden ? `<div class="advarsel"><p>${dato ? `Sidste backup er fra ${dato}.` : 'Der er ikke taget backup endnu.'} Hent en ny nu.</p><button class="svag" data-backup>Hent backup</button></div>` : '';
    $('#backup').innerHTML = `<h2>Backup</h2><p class="note">${dato ? `Sidst hentet ${dato}.` : 'Der er ikke hentet backup endnu.'} Filen indeholder alle køresedler, billeder og personoplysninger, men ikke beskeder. Gem den et sikkert sted, og ikke kun på denne enhed.</p>${forfalden ? '' : '<button class="svag" data-backup>Hent backup</button>'}`;
    app.querySelectorAll('[data-backup]').forEach(b => b.onclick = () => hentBackup(b));
  } catch (e) { if (nr === visning && $('#backup')) $('#backup').innerHTML = `<p class="note">Backup kan ikke hentes lige nu. ${esc(e.message)}</p>`; }
}
async function hentBackup(knap) {
  knap.disabled = true; knap.textContent = 'Henter backup';
  try {
    const [koeresedler, historik, medarbejdere] = await Promise.all([
      api.alle('/rest/v1/koeresedler?select=*&order=oprettet,id', 100),
      api.alle('/rest/v1/koereseddel_historik?select=*&order=nr_i_raekken', 100),
      api.alle('/rest/v1/profiler?select=*&order=oprettet,id')]);
    const filer = [], mangler_ = [], stier = new Map();
    for (const s of [...koeresedler, ...historik.map(h => h.udgave)]) for (const b of billederPaa(s.data)) stier.set(b.id, s);
    const koe = [...stier];
    await Promise.all([1, 2, 3, 4].map(async () => {
      for (let x; (x = koe.shift());) {
        try { filer.push([`billeder/${x[1].nr}/${x[0]}.jpg`, await billedBlob(x[1], x[0])]); }
        catch (e) { if (e.offline) throw e; mangler_.push(x[0]); }
        knap.textContent = `Henter billeder, ${stier.size - koe.length} af ${stier.size}`;
      }
    }));
    filer.unshift(['koeresedler.json', new Blob([JSON.stringify({ app: 'VTS', version: 2, taget: new Date().toISOString(), koeresedler, historik, medarbejdere, billederDerMangler: mangler_ })])]);
    gemFil(await lavZip(filer), `VTS-backup-${idag()}.zip`);
    await new Promise(r => setTimeout(r, 1500)); // giver telefonen tid til at vise filen
    if (confirm(`Backup med ${koeresedler.length} ${koeresedler.length === 1 ? 'køreseddel' : 'køresedler'} og ${filer.length - 1} ${filer.length === 2 ? 'billede' : 'billeder'} er hentet.${mangler_.length ? ` ${mangler_.length} billeder er ikke sendt fra telefonerne endnu.` : ''} Er filen gemt?`)) {
      await api.kald('/rest/v1/backup_log', 'POST', { antal: koeresedler.length });
      besked('Backuppen er noteret.');
    }
    if ($('#backup')) await visBackup(visning);
  } catch (e) { if (e.status === 401) return visLogin(e.message); besked(e.message); knap.disabled = false; knap.textContent = 'Hent backup'; }
}

// ── MEDARBEJDERE ──
const appLink = (slags, k, rolle) => new URL(`${rolle === 'kontor' ? 'kontor.html' : './'}#${slags}=${k}`, location.href).href;
// Danske numre kan skrives uden landekode eller med 45 foran. Giver null, hvis nummeret ikke kan bruges.
// Mellemrum, bindestreger og usynlige tegn fra kopierede numre fjernes. Bogstaver gør nummeret ugyldigt.
const rensNr = t => t.normalize('NFKC').replace(/[^\p{L}\d+]/gu, '').replace(/^00/, '+');
function telefonnr(t) {
  t = rensNr(t);
  if (/^\d{8}$/.test(t)) t = '+45' + t;
  if (/^45\d{8}$/.test(t)) t = '+' + t;
  return !t || /^\+45\d{8}$/.test(t) || /^\+(?!45)\d{8,15}$/.test(t) ? t : null;
}
function forkertNr(t) {
  const r = rensNr(t), dansk = r.replace(/^\+45/, ''), n = dansk.replace(/\D/g, '').length;
  if (/\p{L}/u.test(r)) return `Skriv kun tal i telefonnummeret. Der står "${r}".`;
  return `Appen læser nummeret som ${dansk || 'tomt'}. Det er ${n} ${n === 1 ? 'ciffer' : 'cifre'}, og et dansk nummer skal have 8. Udenlandske numre begynder med + og landekode.`;
}
// Linket står altid på skærmen, så det kan kopieres, også hvor deling ikke virker
function linkboks(d, navn, telefon, tekst, l) {
  const text = `${tekst}\n${l}`;
  d.className = 'linkboks';
  d.innerHTML = `<div><a class="lille" href="${esc(`sms:${telefon}?&body=${encodeURIComponent(text)}`)}">Send SMS</a><button type="button" class="lille" data-kopi>Kopiér link</button>${navigator.share ? '<button type="button" class="fjern" data-del>Del på anden måde</button>' : ''}</div>
    <input readonly aria-label="Link til ${esc(navn)}" value="${esc(l)}">`;
  const felt = d.querySelector('input');
  felt.onfocus = () => felt.select();
  d.querySelector('[data-kopi]').onclick = async () => {
    try { await navigator.clipboard.writeText(text); besked(`Linket til ${navn} er kopieret.`); }
    catch { felt.focus(); felt.select(); besked(document.execCommand('copy') ? `Linket til ${navn} er kopieret.` : `Linket til ${navn} er markeret, men ikke kopieret. Kopiér det herfra.`); }
  };
  const del = d.querySelector('[data-del]');
  if (del) del.onclick = () => navigator.share({ text }).catch(e => { if (e.name !== 'AbortError') besked('Deling virker ikke her. Brug Kopiér link.'); });
}
async function visFolk() {
  await gemNu(); aktuel = null;
  const nr = ++visning;
  app.innerHTML = `${visTop()}<form id="inviter"><h2>Inviter en medarbejder</h2>
    <div class="felt"><label for="i-navn">Navn</label><input id="i-navn" required maxlength="80" autocomplete="off"></div>
    <div class="felt"><label for="i-tlf">Telefonnummer</label><input id="i-tlf" type="tel" inputmode="tel" maxlength="40" autocomplete="off"></div>
    <div class="to"><div class="felt"><label for="i-nr">Medarbejdernummer</label><input id="i-nr" maxlength="20" autocomplete="off"></div>
    <div class="felt"><label for="i-rolle">Adgang</label><select id="i-rolle"><option value="chauffoer">Chauffør</option><option value="kontor">Kontor</option></select></div></div>
    <p class="note">Skriv ikke CPR-nummer. Kontor kan se og godkende alles køresedler.</p>
    <button class="stor">Lav invitation</button></form><div id="indhold"><p class="tom">Henter medarbejdere</p></div>`;
  bindFaner(); scrollTo(0, 0);
  $('#inviter').onsubmit = async e => {
    e.preventDefault();
    const telefon = telefonnr($('#i-tlf').value);
    if (telefon === null) return besked(forkertNr($('#i-tlf').value));
    const b = e.submitter; if (b) b.disabled = true;
    try {
      await api.kald('/rest/v1/invitationer', 'POST', { telefon, navn: $('#i-navn').value.trim(), medarbejdernr: $('#i-nr').value.trim(), rolle: $('#i-rolle').value });
      await visFolk(); $('#indhold h2')?.scrollIntoView(); besked('Invitationen er klar. Tryk på Send SMS.');
    } catch (f) { besked(f.message); if (b) b.disabled = false; }
  };
  await tegnFolk(nr);
}

const AABNE = () => `brugt=is.null&udloeber=gt.${encodeURIComponent(new Date().toISOString())}`;
// Fjerner brugte invitationer fra skærmen, så et gammelt link ikke bliver sendt til en anden
async function tjekInvitationer() {
  const vist = [...app.querySelectorAll('[data-send]')], nr = visning;
  if (document.hidden || !vist.length) return;
  try {
    const aabne = new Set((await api.kald(`/rest/v1/invitationer?select=kode&${AABNE()}`)).map(i => i.kode));
    const brugte = vist.filter(d => d.isConnected && !aabne.has(d.dataset.send));
    if (nr !== visning || !brugte.length) return;
    besked(`Invitationen til ${brugte.map(d => d.closest('li').querySelector('b').textContent).join(', ')} er brugt eller fjernet.`);
    brugte.forEach(d => d.closest('li').remove());
    if (!app.querySelector('details[open], [data-nylink]')) await tegnFolk(nr); // forstyrrer ikke noget, der er i gang
  } catch {}
}
setInterval(tjekInvitationer, 15000);
addEventListener('visibilitychange', tjekInvitationer);

async function tegnFolk(nr) {
  try {
    const [inv, folk] = await Promise.all([
      api.kald(`/rest/v1/invitationer?select=kode,navn,rolle,telefon&${AABNE()}&order=oprettet.desc`),
      api.kald('/rest/v1/profiler?select=id,navn,medarbejdernr,rolle,aktiv,telefon&order=navn')]);
    if (nr !== visning || !$('#indhold')) return;
    const rolle = r => r === 'kontor' ? 'Kontor' : 'Chauffør';
    $('#indhold').innerHTML = `${inv.length ? `<h2>Åbne invitationer</h2><ul>${inv.map(i => `<li class="person"><b>${esc(i.navn)}</b><span>${rolle(i.rolle)}. Linket virker én gang i 14 dage.</span>
        <div data-send="${i.kode}"></div><div><button class="fjern" data-slet="${i.kode}">Fjern invitation</button></div></li>`).join('')}</ul>` : ''}
      <h2>Medarbejdere</h2><ul>${folk.map(p => `<li class="person"><b>${esc(p.navn)}</b><span>${[rolle(p.rolle), p.medarbejdernr && `nr. ${esc(p.medarbejdernr)}`, p.telefon && esc(p.telefon), !p.aktiv && 'adgang lukket'].filter(Boolean).join(', ')}</span>
        ${p.id === api.session()?.id ? '' : `<div>${p.aktiv ? `<button class="lille" data-nykode="${p.id}">Ny adgangskode</button>` : ''}<button class="${p.aktiv ? 'fjern' : 'lille'}" data-aktiv="${p.id}" data-til="${!p.aktiv}">${p.aktiv ? 'Luk adgang' : 'Åbn adgang'}</button></div>`}
        <details><summary>${p.telefon ? 'Ret telefonnummer' : 'Tilføj telefonnummer'}</summary><form data-tlf="${p.id}"><input type="tel" inputmode="tel" maxlength="40" autocomplete="off" aria-label="Telefonnummer til ${esc(p.navn)}" value="${esc(p.telefon)}"><button class="lille">Gem</button></form></details></li>`).join('')}</ul>`;
    const goer = async (f) => { try { await f(); await visFolk(); } catch (e) { besked(e.message); } };
    app.querySelectorAll('[data-send]').forEach(d => {
      const i = inv.find(x => x.kode === d.dataset.send);
      linkboks(d, i.navn, i.telefon, `Hej ${i.navn}\n\nHer er dit link til VTS køresedler. Åbn det, og vælg en adgangskode:`, appLink('invitation', i.kode, i.rolle));
    });
    app.querySelectorAll('[data-tlf]').forEach(f => f.onsubmit = e => {
      e.preventDefault();
      const telefon = telefonnr(f.querySelector('input').value);
      if (telefon === null) return besked(forkertNr(f.querySelector('input').value));
      goer(async () => { await api.kald(`/rest/v1/profiler?id=eq.${f.dataset.tlf}`, 'PATCH', { telefon }); besked('Telefonnummeret er gemt.'); });
    });
    app.querySelectorAll('[data-nykode]').forEach(b => b.onclick = async () => {
      const p = folk.find(x => x.id === b.dataset.nykode);
      if (!confirm(`Vil du lave et link, så ${p.navn} kan vælge en ny adgangskode? Send det kun til ${p.navn}.`)) return;
      b.disabled = true;
      try {
        const k = await api.rpc('lav_nulstilling', { p_bruger: p.id }), d = document.createElement('div');
        d.dataset.nylink = '';
        linkboks(d, p.navn, p.telefon, `Hej ${p.navn}\n\nHer er et link til at vælge en ny adgangskode til VTS. Det virker i 24 timer:`, appLink('nykode', k, p.rolle));
        b.closest('li').append(d); b.remove(); besked('Linket er klar og virker én gang i 24 timer.');
      } catch (e) { besked(e.message); b.disabled = false; }
    });
    app.querySelectorAll('[data-slet]').forEach(b => b.onclick = () => { if (confirm('Vil du fjerne invitationen? Linket holder op med at virke.')) goer(() => api.kald(`/rest/v1/invitationer?kode=eq.${b.dataset.slet}`, 'DELETE')); });
    app.querySelectorAll('[data-aktiv]').forEach(b => b.onclick = () => {
      const til = b.dataset.til === 'true';
      if (til || confirm('Vil du lukke adgangen? Køresedlerne bliver gemt.')) goer(() => api.kald(`/rest/v1/profiler?id=eq.${b.dataset.aktiv}`, 'PATCH', { aktiv: til }));
    });
  } catch (e) { if (nr === visning) kontorFejl(e); }
}
