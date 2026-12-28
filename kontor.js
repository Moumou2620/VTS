// ── KONTORET ── Data hentes direkte og gemmes ikke på enheden.
let kontorValg = '', kontorListe = [], visning = 0;
const kontorFejl = e => { if (e.status === 401) return visLogin(e.message); const f = $('#indhold'); if (f) f.innerHTML = `<p class="tom">${esc(e.message)}</p>`; };

async function visKontor() {
  await gemNu(); aktuel = null;
  const nr = ++visning;
  app.innerHTML = `${visTop()}<div class="raekke"><h2>Køresedler</h2><input type="month" id="maaned" aria-label="Måned" value="${maaned}"></div><div id="indhold"><p class="tom">Henter køresedler</p></div>`;
  bindFaner();
  $('#maaned').onchange = e => { if (e.target.value) { maaned = e.target.value; visKontor(); } };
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
  try {
    const [r] = await api.kald(`/rest/v1/koeresedler?select=${PULJE}&id=eq.${id}`);
    if (!r) return besked('Køresedlen kunne ikke findes.');
    aktuel = fraServer(r);
    visFaerdig(true); scrollTo(0, 0);
  } catch (e) { e.status === 401 ? visLogin(e.message) : besked(e.message); }
}

// ── MEDARBEJDERE ──
const invitationsLink = k => `${location.origin}${location.pathname}#invitation=${k}`;
async function visFolk() {
  await gemNu(); aktuel = null;
  const nr = ++visning;
  app.innerHTML = `${visTop()}<form id="inviter"><h2>Inviter en medarbejder</h2>
    <div class="felt"><label for="i-navn">Navn</label><input id="i-navn" required maxlength="80" autocomplete="off"></div>
    <div class="to"><div class="felt"><label for="i-nr">Medarbejdernummer</label><input id="i-nr" maxlength="20" autocomplete="off"></div>
    <div class="felt"><label for="i-rolle">Adgang</label><select id="i-rolle"><option value="chauffoer">Chauffør</option><option value="kontor">Kontor</option></select></div></div>
    <p class="note">Skriv ikke CPR-nummer. Kontor kan se og godkende alles køresedler.</p>
    <button class="stor">Lav invitation</button></form><div id="indhold"><p class="tom">Henter medarbejdere</p></div>`;
  bindFaner(); scrollTo(0, 0);
  $('#inviter').onsubmit = async e => {
    e.preventDefault();
    const b = e.submitter; if (b) b.disabled = true;
    try {
      await api.kald('/rest/v1/invitationer', 'POST', { navn: $('#i-navn').value.trim(), medarbejdernr: $('#i-nr').value.trim(), rolle: $('#i-rolle').value });
      await visFolk(); $('#indhold h2')?.scrollIntoView(); besked('Invitationen er klar. Tryk på Send link.');
    } catch (f) { besked(f.message); if (b) b.disabled = false; }
  };
  try {
    const [inv, folk] = await Promise.all([
      api.kald(`/rest/v1/invitationer?select=kode,navn,rolle&brugt=is.null&udloeber=gt.${encodeURIComponent(new Date().toISOString())}&order=oprettet.desc`),
      api.kald('/rest/v1/profiler?select=id,navn,medarbejdernr,rolle,aktiv&order=navn')]);
    if (nr !== visning || !$('#indhold')) return;
    const rolle = r => r === 'kontor' ? 'Kontor' : 'Chauffør';
    $('#indhold').innerHTML = `${inv.length ? `<h2>Åbne invitationer</h2><ul>${inv.map(i => `<li class="person"><b>${esc(i.navn)}</b><span>${rolle(i.rolle)}. Linket virker én gang i 14 dage.</span>
        <div><button class="lille" data-send="${i.kode}">Send link</button><button class="fjern" data-slet="${i.kode}">Fjern invitation</button></div></li>`).join('')}</ul>` : ''}
      <h2>Medarbejdere</h2><ul>${folk.map(p => `<li class="person"><b>${esc(p.navn)}</b><span>${[rolle(p.rolle), p.medarbejdernr && `nr. ${esc(p.medarbejdernr)}`, !p.aktiv && 'adgang lukket'].filter(Boolean).join(', ')}</span>
        ${p.id === api.session()?.id ? '' : `<div><button class="${p.aktiv ? 'fjern' : 'lille'}" data-aktiv="${p.id}" data-til="${!p.aktiv}">${p.aktiv ? 'Luk adgang' : 'Åbn adgang'}</button></div>`}</li>`).join('')}</ul>`;
    const goer = async (f) => { try { await f(); await visFolk(); } catch (e) { besked(e.message); } };
    app.querySelectorAll('[data-send]').forEach(b => b.onclick = async () => {
      const i = inv.find(x => x.kode === b.dataset.send), l = invitationsLink(i.kode), text = `Hej ${i.navn}\n\nHer er dit link til VTS køresedler. Åbn det, og vælg en adgangskode:\n${l}`;
      try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(text); besked('Teksten med linket er kopieret.'); } }
      catch (e) { if (e.name !== 'AbortError') prompt('Kopiér linket:', l); }
    });
    app.querySelectorAll('[data-slet]').forEach(b => b.onclick = () => { if (confirm('Vil du fjerne invitationen? Linket holder op med at virke.')) goer(() => api.kald(`/rest/v1/invitationer?kode=eq.${b.dataset.slet}`, 'DELETE')); });
    app.querySelectorAll('[data-aktiv]').forEach(b => b.onclick = () => {
      const til = b.dataset.til === 'true';
      if (til || confirm('Vil du lukke adgangen? Køresedlerne bliver gemt.')) goer(() => api.kald(`/rest/v1/profiler?id=eq.${b.dataset.aktiv}`, 'PATCH', { aktiv: til }));
    });
  } catch (e) { if (nr === visning) kontorFejl(e); }
}
