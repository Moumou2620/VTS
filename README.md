# VTS

Køresedler for chauffører og kontor. Virker i browseren og kan lægges på telefonens hjemmeskærm.

- `index.html`, `app.js`, `styles.css`: skærme og udfyldelse
- `regler.js`: beregning af arbejdstid og kontrol af pauser
- `pdf.js`: PDF-udgaven
- `api.js`, `synk.js`: forbindelse til databasen og afsendelse, når der er net
- `konto.js`, `kontor.js`: login, invitationer og kontorets overblik
- `billeder.js`: billeder på køresedlen og zip-fil til backup
- `beskeder.js`: beskeder mellem medarbejdere
- `sw.js`: gør appen brugbar uden net. Hæv `VERSION`, hver gang en fil ændres
- `database/opsaetning.sql`: tabeller og adgangsregler. Er kørt i Supabase-projektet VTS
- `database/02_udvidelse.sql`: telefonnummer, glemt adgangskode og backup. Køres efter `opsaetning.sql`
- `database/03_billeder_og_beskeder.sql`: lukket billedlager og beskeder. Køres som nr. 3
- `database/test.sql`: prøver adgangsreglerne og ruller alt tilbage

Nøglen i `api.js` er offentlig. Adgangen styres af reglerne i databasen. Læg aldrig en hemmelig nøgle (`sb_secret_…`) i koden.
