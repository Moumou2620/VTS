// Tegner køresedlen på A4-sider og pakker dem i en PDF. Ingen eksterne biblioteker.
const FIRMA = { navn: 'Vestegnens Transport Service ApS', cvr: '39414813' };
const danskDato = d => d ? d.split('-').reverse().join('-') : '';

const hentBillede = src => new Promise((ok, fejl) => { const i = new Image(); i.onload = () => ok(i); i.onerror = fejl; i.src = src; });

async function lavPdf(s) {
  const B = 1240, H = 1754, M = 70, K = 1.4, sider = [];
  const r = beregn(s);
  let c, y;
  const font = (px, fed) => { c.font = `${fed ? '700 ' : ''}${px}px Helvetica, Arial, sans-serif`; };
  const nySide = () => {
    const l = document.createElement('canvas');
    l.width = B * K; l.height = H * K;
    c = l.getContext('2d'); c.scale(K, K);
    c.fillStyle = '#fff'; c.fillRect(0, 0, B, H);
    c.fillStyle = '#111'; c.textBaseline = 'top';
    sider.push(l); y = M;
  };
  const plads = h => { if (y + h > H - M - 30) nySide(); };
  const linjer = (tekst, bredde) => {
    const ud = [];
    for (const afsnit of String(tekst ?? '').split('\n')) {
      let l = '';
      for (let ord of afsnit.split(' ')) {
        while (c.measureText(ord).width > bredde) { // ét meget langt ord
          let n = ord.length; while (n > 1 && c.measureText(ord.slice(0, n)).width > bredde) n--;
          if (l) { ud.push(l); l = ''; }
          ud.push(ord.slice(0, n)); ord = ord.slice(n);
        }
        const p = l ? l + ' ' + ord : ord;
        if (c.measureText(p).width > bredde) { ud.push(l); l = ord; } else l = p;
      }
      ud.push(l);
    }
    return ud;
  };
  const overskrift = t => { plads(90); y += 22; font(22, true); c.fillStyle = '#2c3369'; c.fillText(t, M, y); c.fillStyle = '#111'; y += 34; };
  const tabel = (kol, raekker) => {
    const sum = kol.reduce((n, k) => n + k[1], 0), br = kol.map(k => k[1] / sum * (B - 2 * M));
    const raekke = (celler, hoved) => {
      font(17, hoved);
      const l = celler.map((t, i) => linjer(t, br[i] - 16)), h = Math.max(...l.map(x => x.length)) * 22 + 14;
      if (y + h > H - M - 30) { nySide(); if (!hoved) raekke(kol.map(k => k[0]), true); font(17, hoved); }
      let x = M;
      l.forEach((ln, i) => {
        if (hoved) { c.fillStyle = '#e8eaf3'; c.fillRect(x, y, br[i], h); c.fillStyle = '#111'; }
        c.strokeStyle = '#8b90ab'; c.strokeRect(x, y, br[i], h);
        ln.forEach((t, n) => c.fillText(t, x + 8, y + 8 + n * 22));
        x += br[i];
      });
      y += h;
    };
    raekke(kol.map(k => k[0]), true);
    raekker.forEach(x => raekke(x, false));
  };

  nySide();
  const logo = await hentBillede('icons/logo.png');
  const lb = 200, lh = lb * logo.height / logo.width;
  c.drawImage(logo, B - M - lb, y, lb, lh);
  font(42, true); c.fillText('Køreseddel', M, y);
  font(19); c.fillText(FIRMA.navn + (FIRMA.cvr ? `  ·  CVR ${FIRMA.cvr}` : ''), M, y + 54);
  c.fillText(s.nr ? `Nr. ${s.nr}` : 'KLADDE – ikke afsluttet', M, y + 80);
  y += Math.max(lh, 110) + 14;

  tabel([['Dato', 2], ['Chauffør', 4], ['Medarbejdernr.', 2], ['Bil', 2], ['Hænger', 2]],
    [[danskDato(s.dato), s.chauffoer, s.medarbejdernr, s.regnr, s.haenger]]);
  overskrift('Tid og kilometer');
  const per = l => (l || []).filter(p => p.fra && p.til).map(p => `${p.fra}–${p.til}`).join(', ') || 'Ingen';
  tabel([['Start', 1.3], ['Slut', 1.3], ['Pauser', 3], ['Rådighedstid', 3], ['Arbejdstid', 2]],
    [[s.start, s.slut, per(s.pauser), per(s.raadighed), timerTekst(r.arbejde)]]);
  y += 10;
  tabel([['Start-km', 2], ['Slut-km', 2], ['Kørte km', 2], ['Arbejde for anden arbejdsgiver', 4]],
    [[s.kmStart, s.kmSlut, r.km ?? '', s.andenTimer ? `${String(s.andenTimer).replace('.', ',')} timer` : 'Ingen']]);

  overskrift('Ture');
  tabel([['Nr.', .7], ['Kunde og ordrenr.', 3], ['Læssested', 3.2], ['Losested', 3.2], ['Gods', 2.6], ['Ventetid', 1.4], ['Modtaget af', 2]],
    s.ture.map((t, i) => [i + 1, [t.kunde, t.ordre].filter(Boolean).join('\n'),
      [t.fra, t.laesset && `kl. ${t.laesset}`].filter(Boolean).join('\n'),
      [t.til, t.losset && `kl. ${t.losset}`].filter(Boolean).join('\n'),
      [t.gods, t.antal && `${t.antal} kolli/paller`, t.vaegt && `${t.vaegt} kg`].filter(Boolean).join('\n'),
      t.vent ? `${t.vent} min` : '', t.modtager]));

  if (s.bemaerkninger?.trim()) {
    overskrift('Bemærkninger'); font(18);
    for (const l of linjer(s.bemaerkninger, B - 2 * M)) { plads(26); font(18); c.fillText(l, M, y); y += 26; }
  }

  plads(230); y += 40;
  const felt = async (x, navn, data, hvem) => {
    if (data) { const b = await hentBillede(data), f = Math.min(440 / b.width, 120 / b.height); c.drawImage(b, x, y + 120 - b.height * f, b.width * f, b.height * f); }
    c.strokeStyle = '#111'; c.beginPath(); c.moveTo(x, y + 126); c.lineTo(x + 480, y + 126); c.stroke();
    font(17); c.fillText(navn + (hvem ? `: ${hvem}` : ''), x, y + 136);
  };
  await felt(M, 'Chauffør', s.underskriftChauffoer, s.chauffoer);
  await felt(B - M - 480, 'Kørselsleder', '', s.godkendt_navn);
  if (s.godkendt_tid) { font(19); c.fillText('Godkendt digitalt', B - M - 480, y + 70); c.fillText(new Date(s.godkendt_tid).toLocaleString('da-DK', { dateStyle: 'short', timeStyle: 'short' }), B - M - 480, y + 96); }

  for (const b of billederPaa(s)) {
    let i = null, u = '';
    try { u = URL.createObjectURL(await billedBlob(s, b.id)); i = await hentBillede(u); } catch {} finally { if (u) URL.revokeObjectURL(u); }
    if (b === s.billeder[0]) nySide();
    const f = i ? Math.min((B - 2 * M) / i.width, 640 / i.height) : 0, h = i ? i.height * f : 30;
    plads(h + 90);
    font(20, true); c.fillText(`Billede: ${b.type}`, M, y); y += 28;
    font(17); for (const l of linjer([b.tekst, new Date(b.tid).toLocaleString('da-DK', { dateStyle: 'short', timeStyle: 'short' })].filter(Boolean).join('\n'), B - 2 * M)) { c.fillText(l, M, y); y += 22; }
    y += 6;
    if (i) c.drawImage(i, M, y, i.width * f, h); else c.fillText('Billedet var ikke tilgængeligt, da PDF\'en blev lavet.', M, y);
    y += h + 30;
  }

  sider.forEach((l, i) => {
    c = l.getContext('2d'); font(15); c.fillStyle = '#555';
    c.fillText(`${s.nr || 'Kladde'}  ·  Side ${i + 1} af ${sider.length}`, M, H - M);
  });
  return pakPdf(sider);
}

function pakPdf(sider) {
  const enc = new TextEncoder(), dele = [], pos = [];
  let len = 0;
  const ud = d => { const b = typeof d === 'string' ? enc.encode(d) : d; dele.push(b); len += b.length; };
  const obj = (n, f) => { pos[n] = len; ud(`${n} 0 obj\n`); f(); ud('\nendobj\n'); };
  ud('%PDF-1.4\n');
  obj(1, () => ud('<</Type/Catalog/Pages 2 0 R>>'));
  obj(2, () => ud(`<</Type/Pages/Count ${sider.length}/Kids[${sider.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}]>>`));
  sider.forEach((l, i) => {
    const n = 3 + i * 3, jpg = Uint8Array.from(atob(l.toDataURL('image/jpeg', .88).split(',')[1]), x => x.charCodeAt(0));
    const ind = 'q 595 0 0 842 0 0 cm /I Do Q';
    obj(n, () => ud(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents ${n + 1} 0 R/Resources<</XObject<</I ${n + 2} 0 R>>>>>>`));
    obj(n + 1, () => ud(`<</Length ${ind.length}>>stream\n${ind}\nendstream`));
    obj(n + 2, () => { ud(`<</Type/XObject/Subtype/Image/Width ${l.width}/Height ${l.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpg.length}>>stream\n`); ud(jpg); ud('\nendstream'); });
  });
  const x = len;
  ud(`xref\n0 ${pos.length}\n0000000000 65535 f \n` + pos.slice(1).map(p => String(p).padStart(10, '0') + ' 00000 n \n').join(''));
  ud(`trailer<</Size ${pos.length}/Root 1 0 R>>\nstartxref\n${x}\n%%EOF`);
  return new Blob(dele, { type: 'application/pdf' });
}
