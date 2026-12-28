// Forbindelse til VTS-databasen i Supabase. Nøglen er offentlig; adgangen styres af reglerne i database/opsaetning.sql.
const SB_URL = 'https://tnxtwdwcyllhhrqqcwyu.supabase.co';
const SB_KEY = 'sb_publishable_9LXvYLi-gad6f3FN2dPd3A_RQLB76IC';
// Kontoret har sin egen side, kontor.html, med sit eget login. Så kan begge dele være åbne i samme browser.
const KONTORSIDE = document.documentElement.hasAttribute('data-kontor');
const SESSION = KONTORSIDE ? 'vts-kontor-session' : 'vts-session', PROFIL = KONTORSIDE ? 'vts-kontor-profil' : 'vts-profil';
// Et brugernavn uden @ gemmes som en adresse, der ikke findes og ikke kan modtage mail
const somMail = t => { t = t.trim().toLowerCase(); return t.includes('@') ? t : t + '@vts.invalid'; };
const laes = k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
const skrivLs = (k, v) => v ? localStorage.setItem(k, JSON.stringify(v)) : localStorage.removeItem(k);

class ApiFejl extends Error {
  constructor(tekst, status, kode) { super(tekst); this.status = status; this.kode = kode; }
  get offline() { return this.status === 0 || this.status >= 500; }
}

const api = {
  session: () => laes(SESSION),
  profil: () => laes(PROFIL),

  async raa(sti, metode, krop, token, ekstra) {
    let r;
    try {
      r = await fetch(SB_URL + sti, {
        method: metode, body: krop === undefined ? undefined : JSON.stringify(krop), signal: AbortSignal.timeout?.(30000),
        headers: { apikey: SB_KEY, 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }), ...ekstra },
      });
    } catch { throw new ApiFejl('Der er ikke forbindelse til nettet.', 0); }
    const t = await r.text();
    let d = null; try { d = t ? JSON.parse(t) : null; } catch {}
    if (!r.ok) throw new ApiFejl(d?.message || d?.msg || d?.error_description || 'Noget gik galt. Prøv igen.', r.status, d?.error_code || d?.code);
    return d;
  },

  gemSession(d) {
    skrivLs(SESSION, { access_token: d.access_token, refresh_token: d.refresh_token, udloeber: Date.now() + d.expires_in * 1000, id: d.user.id });
  },

  // Fornyer login, når det er ved at udløbe. Låsen sørger for, at to faner ikke fornyer samtidig.
  async token(tving) {
    const foer = this.session()?.access_token;
    const forny = async () => {
      const s = this.session();
      if (!s) throw new ApiFejl('Du er logget ud.', 401);
      if (tving ? s.access_token !== foer : s.udloeber - 60000 > Date.now()) return s.access_token;
      try {
        const d = await this.raa('/auth/v1/token?grant_type=refresh_token', 'POST', { refresh_token: s.refresh_token });
        this.gemSession(d);
        return d.access_token;
      } catch (e) {
        if (e.status >= 400 && e.status < 500 && e.status !== 429) { skrivLs(SESSION, null); throw new ApiFejl('Du er logget ud. Log ind igen.', 401); }
        throw e;
      }
    };
    return navigator.locks ? navigator.locks.request(SESSION, forny) : forny();
  },

  async kald(sti, metode = 'GET', krop, ekstra) {
    try { return await this.raa(sti, metode, krop, await this.token(), ekstra); }
    catch (e) {
      if (e.status !== 401 || !this.session()) throw e;
      return this.raa(sti, metode, krop, await this.token(true), ekstra);
    }
  },
  // Billeder: sender en fil, eller henter den, når der ikke er en med
  async fil(sti, blob) {
    const proev = async t => {
      let r;
      try { r = await fetch(SB_URL + sti, { method: blob ? 'POST' : 'GET', body: blob, headers: { apikey: SB_KEY, Authorization: `Bearer ${t}`, ...(blob && { 'Content-Type': blob.type }) }, signal: AbortSignal.timeout?.(60000) }); }
      catch { throw new ApiFejl('Der er ikke forbindelse til nettet.', 0); }
      if (r.ok) return blob ? null : r.blob();
      const d = await r.json().catch(() => null);
      throw new ApiFejl([d?.error, d?.message].filter(Boolean).join(': ') || 'Billedet kunne ikke hentes.', r.status);
    };
    return proev(await this.token());
  },
  rpc(navn, krop) { return this.kald('/rest/v1/rpc/' + navn, 'POST', krop); },

  // Henter alle rækker, også når der er flere end databasens grænse pr. svar
  async alle(sti, antal = 500) {
    const ud = [];
    for (;;) {
      const d = await this.kald(`${sti}&limit=${antal}&offset=${ud.length}`);
      ud.push(...d);
      if (d.length < antal) return ud;
    }
  },

  async hentProfil() {
    const [p] = await this.kald(`/rest/v1/profiler?id=eq.${this.session().id}&select=id,navn,medarbejdernr,rolle,aktiv`);
    if (!p || !p.aktiv) { await this.logUd(); throw new ApiFejl('Din adgang er lukket. Kontakt kontoret.', 403); }
    if (KONTORSIDE && p.rolle !== 'kontor') { await this.logUd(); throw new ApiFejl('Det er en chaufførkonto. Log ind med kontorets brugernavn.', 403); }
    skrivLs(PROFIL, p);
    return p;
  },
  async logInd(email, password) {
    this.gemSession(await this.raa('/auth/v1/token?grant_type=password', 'POST', { email, password }));
    return this.hentProfil();
  },
  visInvitation: k => api.raa('/rest/v1/rpc/vis_invitation', 'POST', { k }),
  visNulstilling: k => api.raa('/rest/v1/rpc/vis_nulstilling', 'POST', { k }),
  nulstil: (k, p_ny) => api.raa('/rest/v1/rpc/nulstil_adgangskode', 'POST', { k, p_ny }),
  async opret(email, password, invitation) {
    const d = await this.raa('/auth/v1/signup', 'POST', { email, password, data: { invitation } });
    if (!d.access_token) return null; // mailen skal bekræftes først
    this.gemSession(d);
    return this.hentProfil();
  },
  async logUd() {
    const t = this.session()?.access_token;
    skrivLs(SESSION, null); skrivLs(PROFIL, null);
    if (t) await this.raa('/auth/v1/logout?scope=local', 'POST', undefined, t).catch(() => {});
  },
};
