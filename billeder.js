// ── BILLEDER ── Gemmes på telefonen og sendes til et lukket lager, når køresedlen er afsluttet, og der er net.
const BILLEDTYPER = ['Afleveret gods', 'Skadet gods', 'Fragtbrev', 'Andet'], MAKS_BILLEDER = 20;
const bdb = new Promise((ok, fejl) => {
  const r = indexedDB.open('vts-billeder', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('billeder', { keyPath: 'id' });
  r.onsuccess = () => ok(r.result);
  r.onerror = () => fejl(r.error);
});
const bUdfoer = async (mode, f) => {
  const d = await bdb;
  return new Promise((ok, fejl) => {
    const t = d.transaction('billeder', mode), r = f(t.objectStore('billeder'));
    t.oncomplete = () => ok(r.result);
    t.onerror = t.onabort = () => fejl(t.error);
  });
};
const billedlager = {
  gem: x => bUdfoer('readwrite', s => s.put(x)),
  hent: id => bUdfoer('readonly', s => s.get(id)),
  slet: id => bUdfoer('readwrite', s => s.delete(id)),
  // Kun den bruger, der er logget ind
  mine: async () => { const mig = api.session()?.id; return (await bUdfoer('readonly', s => s.getAll())).filter(b => b.bruger === mig); },
};
const billedSti = (s, id) => `${s.bruger}/${s.id}/${id}.jpg`;
const billederPaa = s => Array.isArray(s?.billeder) ? s.billeder : [];

// Gør billedet mindre. Det fjerner også gps-oplysninger fra filen.
async function formindsk(fil) {
  const url = URL.createObjectURL(fil);
  try {
    const i = await hentBillede(url), f = Math.min(1, 1600 / Math.max(i.naturalWidth, i.naturalHeight)), l = document.createElement('canvas');
    l.width = Math.round(i.naturalWidth * f); l.height = Math.round(i.naturalHeight * f);
    const c = l.getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, l.width, l.height); c.drawImage(i, 0, 0, l.width, l.height);
    const b = await new Promise(ok => l.toBlob(ok, 'image/jpeg', .78));
    if (!b) throw new Error('tomt billede');
    return b;
  } finally { URL.revokeObjectURL(url); }
}
async function tilfoejBilleder(filer) {
  const s = aktuel; let nye = 0;
  for (const fil of filer) {
    if (billederPaa(s).length >= MAKS_BILLEDER) { besked(`Der kan højst være ${MAKS_BILLEDER} billeder på en køreseddel.`); break; }
    try {
      const b = { id: nytId(), seddel: s.id, bruger: s.bruger, tid: new Date().toISOString(), sendt: false, data: await (await formindsk(fil)).arrayBuffer() };
      await billedlager.gem(b);
      (s.billeder = billederPaa(s)).push({ id: b.id, type: BILLEDTYPER[0], tekst: '', tid: b.tid }); nye++;
    } catch { besked('Billedet kunne ikke gemmes. Prøv igen, eller frigør plads på telefonen.'); }
  }
  if (!nye || aktuel !== s) return;
  ugyldigUnderskrift(); genTegn(`[data-sti="billeder.${s.billeder.length - 1}.type"]`);
}
const billedAfsnit = s => `<section id="billeder"><h2>Billeder</h2><p class="note">Tag billede af det afleverede gods, skader eller fragtbrevet.</p>
  ${billederPaa(s).map((b, i) => `<div class="billede"><img data-billede="${esc(b.id)}" alt="Billede ${i + 1}">
    <div class="felt"><label for="b-type-${i}">Billedet viser</label><select id="b-type-${i}" data-sti="billeder.${i}.type">${BILLEDTYPER.map(t => `<option ${t === b.type ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
    <div class="felt"><label for="b-tekst-${i}">Bemærkning til billedet</label><input id="b-tekst-${i}" type="text" maxlength="200" data-sti="billeder.${i}.tekst" value="${esc(b.tekst)}"></div>
    <button type="button" class="fjern" data-fjern="billeder.${i}">Fjern billede</button></div>`).join('')}
  <button type="button" class="stor" data-foto="kamera">Tag billede</button><button type="button" class="svag" data-foto="album">Vælg fra telefonen</button>
  <input type="file" id="kamera" accept="image/*" capture="environment" hidden><input type="file" id="album" accept="image/*" multiple hidden></section>`;
const billedVisning = s => billederPaa(s).length ? `<h2>Billeder</h2>${billederPaa(s).map((b, i) => `<figure class="billede"><img data-billede="${esc(b.id)}" alt="Billede ${i + 1}, ${esc(b.type)}">
  <figcaption><b>${esc(b.type)}</b>${b.tekst ? `<br>${esc(b.tekst)}` : ''}<br><small>${esc(new Date(b.tid).toLocaleString('da-DK', { dateStyle: 'short', timeStyle: 'short' }))}</small></figcaption></figure>`).join('')}` : '';

async function billedBlob(s, id) {
  const her = await billedlager.hent(id).catch(() => null);
  if (her && her.bruger === s.bruger) return new Blob([her.data], { type: 'image/jpeg' });
  return api.fil(`/storage/v1/object/authenticated/billeder/${billedSti(s, id)}`);
}
const billedUrler = new Map();
async function billedUrl(s, id) {
  if (!billedUrler.has(id)) {
    if (billedUrler.size > 60) { for (const u of billedUrler.values()) URL.revokeObjectURL(u); billedUrler.clear(); }
    billedUrler.set(id, URL.createObjectURL(await billedBlob(s, id)));
  }
  return billedUrler.get(id);
}
function indsaetBilleder(s) {
  app.querySelectorAll('img[data-billede]').forEach(async i => {
    try { i.src = await billedUrl(s, i.dataset.billede); }
    catch (e) { const p = document.createElement('p'); p.className = 'tom'; p.textContent = e.offline ? 'Billedet vises, når der er net.' : 'Billedet er ikke sendt fra chaufførens telefon endnu.'; i.replaceWith(p); }
  });
}

// Billeder på afsluttede køresedler, som mangler at blive sendt
async function ventendeBilleder() {
  const sedler_ = new Map((await lager.alle()).map(s => [s.id, s]));
  return (await billedlager.mine()).filter(b => !b.sendt && sedler_.get(b.seddel)?.status === 'afsluttet' && billederPaa(sedler_.get(b.seddel)).some(x => x.id === b.id));
}
async function sendBilleder() {
  const sedler_ = new Map((await lager.alle()).map(s => [s.id, s]));
  for (const b of await ventendeBilleder()) {
    if (sedler_.get(b.seddel).synk !== 'ok') continue; // køresedlen skal være sendt først
    try { await api.fil(`/storage/v1/object/billeder/${b.bruger}/${b.seddel}/${b.id}.jpg`, new Blob([b.data], { type: 'image/jpeg' })); }
    catch (e) { if (!/duplicate|already exists/i.test(e.message)) throw e; } // var allerede nået frem
    await billedlager.gem({ ...b, sendt: true });
  }
  // Sendte billeder ligger på kontoret og behøver ikke at fylde på telefonen
  const gammel = new Date(Date.now() - 30 * 864e5).toISOString();
  for (const b of await billedlager.mine()) if (b.sendt && b.tid < gammel) await billedlager.slet(b.id);
}

// ── ZIP ── Uden komprimering, da billeder allerede er komprimeret
const CRC = Uint32Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1; return n; });
async function lavZip(filer) {
  const dele = [], katalog = [], enc = new TextEncoder(), d = new Date();
  const kl = d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1, dag = d.getFullYear() - 1980 << 9 | d.getMonth() + 1 << 5 | d.getDate();
  let pos = 0;
  const hoved = (sig, crc, st, navn, ekstra) => {
    const mid = sig === 0x02014b50, b = new DataView(new ArrayBuffer(mid ? 46 : 30)); let o = 0;
    const u2 = v => { b.setUint16(o, v, true); o += 2; }, u4 = v => { b.setUint32(o, v, true); o += 4; };
    u4(sig); if (mid) u2(20); u2(20); u2(0x800); u2(0); u2(kl); u2(dag); u4(crc); u4(st); u4(st); u2(navn.length); u2(0);
    if (mid) { u2(0); u2(0); u2(0); u4(0); u4(ekstra); }
    return b;
  };
  for (const [n, blob] of filer) {
    const navn = enc.encode(n), data = new Uint8Array(await blob.arrayBuffer());
    let crc = ~0; for (const x of data) crc = CRC[(crc ^ x) & 255] ^ (crc >>> 8); crc = ~crc >>> 0;
    dele.push(hoved(0x04034b50, crc, data.length, navn), navn, blob);
    katalog.push(hoved(0x02014b50, crc, data.length, navn, pos), navn);
    pos += 30 + navn.length + data.length;
  }
  const kst = katalog.reduce((s, x) => s + x.byteLength, 0), slut = new DataView(new ArrayBuffer(22));
  slut.setUint32(0, 0x06054b50, true); slut.setUint16(8, filer.length, true); slut.setUint16(10, filer.length, true); slut.setUint32(12, kst, true); slut.setUint32(16, pos, true);
  return new Blob([...dele, ...katalog, slut], { type: 'application/zip' });
}
