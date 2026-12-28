// Sender afsluttede køresedler til kontoret og henter egne køresedler, fx på en ny telefon.
const FELTER = ['chauffoer', 'medarbejdernr', 'regnr', 'haenger', 'start', 'slut', 'pauser', 'raadighed', 'kmStart', 'kmSlut', 'andenTimer', 'ture', 'bemaerkninger', 'billeder', 'afsluttet'];
const fraServer = r => ({
  ...r.data, id: r.id, bruger: r.bruger, nr: r.nr, dato: r.dato, status: 'afsluttet', underskriftChauffoer: r.underskrift || '',
  opdateret: r.opdateret, godkendt_navn: r.godkendt_navn, godkendt_tid: r.godkendt_tid, synk: 'ok',
});
const PULJE = 'id,bruger,nr,dato,data,underskrift,opdateret,godkendt_navn,godkendt_tid';

const synk = {
  igang: null, fejl: '',
  kladdeIgang: null,
  koer() { return this.igang ||= (async () => { await this.kladdeIgang; await this.arbejd(); })().finally(() => { this.igang = null; }); },

  // Sender det, der er udfyldt indtil nu, så kontoret kan følge med. Fejler det, prøves der igen om lidt.
  kladder() {
    if (this.igang || this.kladdeIgang || !api.session() || !navigator.onLine) return;
    return this.kladdeIgang = this.sendKladder().catch(() => {}).finally(() => { this.kladdeIgang = null; });
  },
  async sendKladder() {
    const noegle = 'vts-kladder-' + api.session().id, sendt = laes(noegle) || {};
    const her = (await lager.alle()).filter(s => s.status !== 'afsluttet');
    for (const s of her) {
      const data = Object.fromEntries(FELTER.map(f => [f, s[f] ?? ''])), t = JSON.stringify([s.dato, data]);
      if (sendt[s.id] === t) continue;
      await api.rpc('gem_kladde', { p_id: s.id, p_dato: s.dato || null, p_data: data });
      sendt[s.id] = t; skrivLs(noegle, sendt);
    }
    // Slettet eller afsluttet på telefonen
    for (const id of Object.keys(sendt)) if (!her.some(s => s.id === id)) { await api.rpc('slet_kladde', { p_id: id }); delete sendt[id]; skrivLs(noegle, sendt); }
  },

  async arbejd() {
    if (!api.session()) return;
    this.fejl = '';
    try {
      await api.hentProfil();
      for (const s of (await lager.alle()).filter(x => x.status === 'afsluttet' && x.synk === 'venter')) {
        try {
          const opdateret = await api.rpc('gem_koereseddel', {
            p_id: s.id, p_dato: s.dato, p_nr: s.nr, p_data: Object.fromEntries(FELTER.map(f => [f, s[f] ?? ''])), p_underskrift: s.underskriftChauffoer,
          });
          notif.meld('sendt', s.id);
          const n = await lager.hent(s.id); // kan være rettet, mens den blev sendt
          if (n && n.status === 'afsluttet' && n.afsluttet === s.afsluttet) await lager.gem({ ...n, synk: 'ok', opdateret, godkendt_navn: null, godkendt_tid: null });
        } catch (e) {
          if (e.offline || e.status === 401) throw e;
          this.fejl = `Køreseddel ${s.nr} kunne ikke sendes: ${e.message}`;
        }
      }
      try { await sendBilleder(); }
      catch (e) { if (e.offline || e.status === 401) throw e; this.fejl ||= `Et billede kunne ikke sendes: ${e.message}`; }
      await this.sendKladder().catch(e => { if (e.status === 401) throw e; });
      const fra = new Date(Date.now() - 120 * 864e5).toISOString().slice(0, 10), mig = api.session().id;
      const paaServer = await api.alle(`/rest/v1/koeresedler?select=id,opdateret&bruger=eq.${mig}&dato=gte.${fra}&order=id`);
      const her = new Map((await lager.alle()).map(s => [s.id, s]));
      const nye = paaServer.filter(r => { const l = her.get(r.id); return !l || (l.status === 'afsluttet' && l.synk === 'ok' && l.opdateret !== r.opdateret); }).map(r => r.id);
      for (let i = 0; i < nye.length; i += 25)
        for (const r of await api.kald(`/rest/v1/koeresedler?select=${PULJE}&id=in.(${nye.slice(i, i + 25)})`)) {
          const l = await lager.hent(r.id);
          if (!l || (l.status === 'afsluttet' && l.synk === 'ok')) await lager.gem(fraServer(r));
        }
    } catch (e) {
      if (e.status === 401 || e.status === 403) { visLogin(e.message); return; }
      this.fejl = e.offline ? '' : e.message;
    }
    efterSynk();
  },
};
addEventListener('online', () => synk.koer());
addEventListener('visibilitychange', async () => { if (!document.hidden) return synk.koer(); await gemNu(); synk.kladder(); });
setInterval(() => { if (!document.hidden) synk.kladder(); }, 15000);
