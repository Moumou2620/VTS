// Edge Function "notifikation" i Supabase-projektet VTS. Sender notifikationer til telefonerne.
// Kalderen skal være logget ind. Databasen (push_klargoer) afgør, om hændelsen er rigtig, og hvem der skal have besked.
const SIDE = 'https://moumou2620.github.io';
const URL_ = Deno.env.get('SUPABASE_URL');
const hemmelig = () => { try { const k = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || ''); if (k.default) return k.default; } catch { /* ældre nøgle */ } return Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || ''; };
const tekst = new TextEncoder();
const b64 = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fra64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const saml = (...d) => { const u = new Uint8Array(d.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of d) { u.set(x, i); i += x.length; } return u; };
const EC = (name) => ({ name, namedCurve: 'P-256' });

async function db(navn, krop) {
  const k = hemmelig();
  const r = await fetch(`${URL_}/rest/v1/rpc/${navn}`, { method: 'POST', body: JSON.stringify(krop), headers: { apikey: k, 'Content-Type': 'application/json', ...(k.startsWith('sb_') ? {} : { Authorization: `Bearer ${k}` }) } });
  const t = await r.text();
  if (!r.ok) throw new Error(`${navn}: ${r.status} ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}
async function noegle() {
  let [n] = await db('push_noegle_hent', {});
  if (!n) {
    const p = await crypto.subtle.generateKey(EC('ECDSA'), true, ['sign', 'verify']);
    [n] = await db('push_noegle_hent', { p_offentlig: b64(await crypto.subtle.exportKey('raw', p.publicKey)), p_privat: await crypto.subtle.exportKey('jwk', p.privateKey) });
  }
  return n;
}
async function hkdf(salt, ikm, info, bytes) {
  const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, bytes * 8));
}
// Kryptering efter RFC 8291 (aes128gcm). Kun modtagerens telefon kan læse indholdet.
async function krypter(indhold, p256dh, auth, salt = crypto.getRandomValues(new Uint8Array(16)), par) {
  par ||= await crypto.subtle.generateKey(EC('ECDH'), true, ['deriveBits']);
  const ua = fra64(p256dh), mig = new Uint8Array(await crypto.subtle.exportKey('raw', par.publicKey));
  const faelles = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', ua, EC('ECDH'), false, []) }, par.privateKey, 256));
  const ikm = await hkdf(fra64(auth), faelles, saml(tekst.encode('WebPush: info\0'), ua, mig), 32);
  const cek = await crypto.subtle.importKey('raw', await hkdf(salt, ikm, tekst.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(salt, ikm, tekst.encode('Content-Encoding: nonce\0'), 12);
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, cek, saml(tekst.encode(indhold), new Uint8Array([2]))));
  return saml(salt, new Uint8Array([0, 0, 16, 0, 65]), mig, c);
}
async function vapid(endpoint, n) {
  const del = (o) => b64(tekst.encode(JSON.stringify(o)));
  const t = `${del({ typ: 'JWT', alg: 'ES256' })}.${del({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: SIDE + '/VTS/' })}`;
  const k = await crypto.subtle.importKey('jwk', n.privat, EC('ECDSA'), false, ['sign']);
  return `vapid t=${t}.${b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k, tekst.encode(t)))}, k=${n.offentlig}`;
}

Deno.serve(async (req) => {
  const h = { 'Access-Control-Allow-Origin': SIDE, 'Access-Control-Allow-Headers': 'authorization, apikey, content-type', 'Access-Control-Allow-Methods': 'POST', 'Content-Type': 'application/json', Vary: 'Origin' };
  const svar = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: h });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
  if (req.method !== 'POST') return svar({ message: 'Findes ikke.' }, 404);
  try {
    const login = req.headers.get('Authorization') || '';
    const u = await fetch(`${URL_}/auth/v1/user`, { headers: { apikey: req.headers.get('apikey') || '', Authorization: login } });
    const bruger = u.ok ? (await u.json()).id : null;
    if (!bruger) return svar({ message: 'Du er logget ud.' }, 401);
    const { type, id } = await req.json().catch(() => ({}));
    const n = await noegle();
    if (type === 'noegle') return svar({ noegle: n.offentlig });
    if (!['besked', 'sendt', 'godkendt'].includes(type) || !/^[0-9a-f-]{36}$/i.test(id || '')) return svar({ message: 'Ugyldig hændelse.' }, 400);
    const til = await db('push_klargoer', { p_fra: bruger, p_type: type, p_id: id });
    const doede = [];
    let sendt = 0;
    await Promise.all(til.map(async (e) => {
      try {
        const r = await fetch(e.endpoint, {
          method: 'POST', redirect: 'manual', signal: AbortSignal.timeout(10000),
          headers: { Authorization: await vapid(e.endpoint, n), 'Content-Encoding': 'aes128gcm', 'Content-Type': 'application/octet-stream', TTL: '86400', Urgency: 'high' },
          body: await krypter(JSON.stringify({ titel: e.titel, tekst: e.tekst, link: e.link }), e.p256dh, e.auth),
        });
        if (r.ok) sendt++;
        else if (r.status === 404 || r.status === 410) doede.push(e.enhed);
        else console.error('push', new URL(e.endpoint).host, r.status, (await r.text()).slice(0, 200));
      } catch (f) { console.error('push', String(f)); }
    }));
    if (doede.length) await db('push_ryd', { p_enheder: doede });
    return svar({ sendt });
  } catch (f) {
    console.error(String(f));
    return svar({ message: 'Notifikationen kunne ikke sendes.' }, 500);
  }
});
