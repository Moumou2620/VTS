# VTS

Køresedler for chauffører og kontor. Virker i browseren og kan lægges på telefonens hjemmeskærm.

- `index.html`, `app.js`, `styles.css`: skærme og udfyldelse
- `kontor.html`, `kontor.json`: kontorets egen side med eget login. Samme kode som `index.html`
- `regler.js`: beregning af arbejdstid og kontrol af pauser
- `pdf.js`: PDF-udgaven
- `api.js`, `synk.js`: forbindelse til databasen og afsendelse, når der er net
- `konto.js`, `kontor.js`: login, invitationer og kontorets overblik
- `overblik.js`: kontorets dagsoverblik, gennemgang og godkendelse på computeren
- `billeder.js`: billeder på køresedlen og zip-fil til backup
- `beskeder.js`: beskeder mellem medarbejdere
- `notifikationer.js`: slå notifikationer til og fra, og åbn det, de handler om
- `funktioner/notifikation.ts`: sender notifikationerne. Ligger som Edge Function `notifikation` i Supabase-projektet VTS
- `sw.js`: gør appen brugbar uden net. Hæv `VERSION`, hver gang en fil ændres
- `database/opsaetning.sql`: tabeller og adgangsregler. Er kørt i Supabase-projektet VTS
- `database/02_udvidelse.sql`: telefonnummer, glemt adgangskode og backup. Køres efter `opsaetning.sql`
- `database/03_billeder_og_beskeder.sql`: lukket billedlager og beskeder. Køres som nr. 3
- `database/04_notifikationer.sql`: tilmeldte enheder og hvem der får besked. Køres som nr. 4
- `database/05_igangvaerende.sql`: køresedler, der er i gang. Køres som nr. 5
- `database/test.sql`: prøver adgangsreglerne og ruller alt tilbage

Nøglen i `api.js` er offentlig. Adgangen styres af reglerne i databasen. Læg aldrig en hemmelig nøgle (`sb_secret_…`) i koden.
