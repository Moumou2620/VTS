// ── NOTIFIKATIONER ── Sendes af funktionen i funktioner/notifikation.ts. På iPhone virker de kun, når VTS ligger på hjemmeskærmen.
const erIphone = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const paaHjemmeskaerm = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const notif = {
  kan: () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window,
  async abonnement() { return this.kan() ? (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() : null; },
  funktion: krop => api.kald('/functions/v1/notifikation', 'POST', krop),
  // Fortæller funktionen, at der er sket noget. Fejler det, går kun notifikationen tabt.
  meld(type, id) { this.funktion({ type, id }).catch(() => {}); },
  async gem(a) {
    const { endpoint, keys } = a.toJSON();
    await api.rpc('push_tilmeld', { p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth });
  },
  async til() {
    // Tilladelsen skal spørges om lige efter trykket
    if (await Notification.requestPermission() !== 'granted') throw new Error('Notifikationer er ikke tilladt på enheden.');
    const { noegle } = await this.funktion({ type: 'noegle' });
    const r = await navigator.serviceWorker.ready;
    const k = Uint8Array.from(atob(noegle.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
    const a = await r.pushManager.getSubscription() || await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: k });
    try { await this.gem(a); } catch (e) { await a.unsubscribe().catch(() => {}); throw e; }
  },
  async fra() {
    const a = await this.abonnement().catch(() => null); if (!a) return;
    await api.rpc('push_afmeld', { p_endpoint: a.endpoint }).catch(() => {});
    await a.unsubscribe().catch(() => {});
  },
  // Holder tilmeldingen ved lige, fx når en anden medarbejder logger ind på samme telefon
  async forny() { try { const a = Notification.permission === 'granted' && await this.abonnement(); if (a) await this.gem(a); } catch {} },

  async vis() {
    const p = $('#notif'); if (!p) return;
    const altid = fane === 'beskeder', senere = laes('vts-notif-senere') > Date.now();
    let h = '';
    if (!this.kan()) { if (erIphone && !paaHjemmeskaerm() && (altid || !senere)) h = `<p><b>Få notifikationer på iPhone</b><br>Læg VTS på hjemmeskærmen: Tryk på Del i Safari og derefter Føj til hjemmeskærm. Åbn VTS derfra.</p>${altid ? '' : '<button class="svag" id="n-senere">Ikke nu</button>'}`; }
    else if (Notification.permission === 'denied') { if (altid) h = '<p>Notifikationer er blokeret for VTS. Slå dem til i telefonens indstillinger.</p>'; }
    else if (await this.abonnement().catch(() => null)) { if (altid) h = '<p>Notifikationer er slået til på denne enhed.</p><button class="svag" id="n-fra">Slå fra</button>'; }
    else if (altid || !senere) h = `<p><b>Notifikationer</b><br>${api.profil()?.rolle === 'kontor' ? 'Få besked, når der kommer en køreseddel eller en besked.' : 'Få besked, når kontoret godkender, eller nogen skriver til dig.'}</p><button class="lille" id="n-til">Slå til</button>${altid ? '' : '<button class="svag" id="n-senere">Ikke nu</button>'}`;
    if (!p.isConnected) return;
    p.innerHTML = h; p.hidden = !h;
    if ($('#n-til')) $('#n-til').onclick = async e => {
      e.target.disabled = true;
      try { await this.til(); besked('Notifikationer er slået til.'); }
      catch (f) { besked(f.name === 'AbortError' || f.name === 'NotAllowedError' ? 'Notifikationer kunne ikke slås til på denne enhed.' : f.message); }
      this.vis();
    };
    if ($('#n-fra')) $('#n-fra').onclick = async e => { e.target.disabled = true; await this.fra(); besked('Notifikationer er slået fra på denne enhed.'); this.vis(); };
    if ($('#n-senere')) $('#n-senere').onclick = () => { skrivLs('vts-notif-senere', Date.now() + 14 * 864e5); this.vis(); };
  },
};

// Åbner det, notifikationen handler om
const NOTIF_LINK = /^#(samtale|seddel)=([0-9a-f-]{36})$/i;
async function aabnLink(hash) {
  const [, slags, id] = hash.match(NOTIF_LINK) || [];
  if (!slags || !api.session()) return;
  await gemNu();
  if (slags === 'samtale') {
    fane = 'beskeder';
    await visSamtaler();
    if (fane === 'beskeder' && samtaler.some(s => s.id === id)) await visSamtale(id);
    return;
  }
  await synk.koer();
  const s = await lager.hent(id);
  if (s?.status === 'afsluttet' && s.bruger === api.session()?.id) { fane = 'mine'; aktuel = s; visFaerdig(); scrollTo(0, 0); }
  else if (!s && api.profil()?.rolle === 'kontor') {
    fane = 'kontor';
    if (!bred()) return aabnKontor(id);
    const n = await hentSeddel(id);
    syn = 'dag'; dag = n.dato; foelgIdag = dag === idag(); valgt = id; await visOverblik();
  }
}
navigator.serviceWorker?.addEventListener('message', e => { if (typeof e.data?.aabn === 'string') aabnLink(e.data.aabn).catch(() => {}); });
