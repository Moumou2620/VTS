// Beregning af arbejdstid og kontrol af pauser.
// Kilde: lov nr. 395 af 1. juni 2005 (§§ 2-4) og Færdselsstyrelsens vejledning om kontrol af arbejdstid.
const minutter = t => /^\d\d:\d\d$/.test(t || '') ? +t.slice(0, 2) * 60 + +t.slice(3) : null;
const timerTekst = m => m == null ? '–' : `${Math.floor(m / 60)} t ${String(Math.round(m % 60)).padStart(2, '0')} min`;
const MIN_PAUSE = 15;

function beregn(s) {
  const ud = { arbejde: null, pause: 0, raadighed: 0, km: null, fejl: [], advarsler: [], paamindelser: [] };

  if (s.kmStart !== '' && s.kmSlut !== '' && s.kmStart != null && s.kmSlut != null) {
    ud.km = Number(s.kmSlut) - Number(s.kmStart);
    if (ud.km < 0) { ud.fejl.push('Slut-km er lavere end start-km.'); ud.km = null; }
  }

  const start = minutter(s.start);
  let slut = minutter(s.slut);
  if (start == null || slut == null) return ud;
  if (slut === start) { ud.fejl.push('Start og slut er samme tidspunkt.'); return ud; }
  if (slut < start) slut += 1440; // vagten går over midnat

  const perioder = (liste, navn) => (liste || []).map(p => {
    let a = minutter(p.fra), b = minutter(p.til);
    if (a == null && b == null) return null;
    if (a == null || b == null) { ud.fejl.push(`${navn} mangler et tidspunkt.`); return null; }
    if (a < start) a += 1440;
    if (b < a) b += 1440;
    if (a === b || b > slut) { ud.fejl.push(`${navn} ${p.fra}–${p.til} passer ikke med arbejdsdagen.`); return null; }
    return { a, b, tekst: `${p.fra}–${p.til}` };
  }).filter(Boolean).sort((x, y) => x.a - y.a);

  const pauser = perioder(s.pauser, 'Pausen');
  const raad = perioder(s.raadighed, 'Rådighedstiden');
  const alle = [...pauser, ...raad].sort((x, y) => x.a - y.a);
  for (let i = 1; i < alle.length; i++)
    if (alle[i].a < alle[i - 1].b) ud.fejl.push(`${alle[i - 1].tekst} og ${alle[i].tekst} overlapper.`);

  const gyldige = pauser.filter(p => p.b - p.a >= MIN_PAUSE);
  pauser.filter(p => p.b - p.a < MIN_PAUSE).forEach(p =>
    ud.advarsler.push(`Pausen ${p.tekst} er under 15 minutter og tæller derfor med som arbejdstid.`));

  const sum = l => l.reduce((n, p) => n + p.b - p.a, 0);
  ud.pause = sum(gyldige);
  ud.raadighed = sum(raad);
  ud.arbejde = slut - start - ud.pause - ud.raadighed;

  // Længste stykke arbejde uden pause
  let fra = start, laengst = 0;
  for (const p of [...gyldige, { a: slut, b: slut }]) {
    const r = raad.reduce((n, q) => n + Math.max(0, Math.min(q.b, p.a) - Math.max(q.a, fra)), 0);
    laengst = Math.max(laengst, p.a - fra - r);
    fra = p.b;
  }
  if (laengst > 360) ud.advarsler.push(`Der er arbejdet ${timerTekst(laengst)} uden pause. Grænsen er 6 timer.`);

  const krav = ud.arbejde > 540 ? 45 : ud.arbejde > 360 ? 30 : 0;
  if (ud.pause < krav) ud.advarsler.push(`Pausen er ${ud.pause} min. Loven kræver mindst ${krav} min ved ${timerTekst(ud.arbejde)} arbejde.`);
  return ud;
}

// Mandag i samme uge, som ÅÅÅÅ-MM-DD
function ugeStart(dato) {
  const d = new Date(dato + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7);
  return d.toISOString().slice(0, 10);
}

function mangler(s) {
  const m = [];
  if (!s.dato) m.push('dato');
  if (!s.chauffoer?.trim()) m.push('chauffør');
  if (!s.regnr?.trim()) m.push('registreringsnummer');
  if (!s.start) m.push('starttid');
  if (!s.slut) m.push('sluttid');
  if (s.kmStart === '') m.push('start-km');
  if (s.kmSlut === '') m.push('slut-km');
  if (!s.ture.length) m.push('mindst én tur');
  s.ture.forEach((t, i) => {
    const f = [['kunde', 'kunde'], ['fra', 'læssested'], ['til', 'losested']].filter(([k]) => !t[k]?.trim()).map(x => x[1]);
    if (f.length) m.push(`${f.join(', ')} på tur ${i + 1}`);
  });
  if (!s.underskriftChauffoer) m.push('chaufførens underskrift');
  return m;
}
