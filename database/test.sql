-- Prøver adgangsreglerne med opdigtede brugere. Alt rulles tilbage til sidst, så intet bliver gemt.
begin;
create temp table t (nr serial, proeve text, ok boolean) on commit drop;
create temp table push (navn text, til text[]) on commit drop; grant all on push to service_role;
grant all on t to authenticated, anon; grant usage on sequence t_nr_seq to authenticated, anon;
create function pg_temp.bliv(u text) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true) $$;
create function pg_temp.fejler(q text) returns boolean language plpgsql as $$ begin execute q; return false; exception when others then return true; end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

insert into public.invitationer (kode, navn, rolle, telefon) values
 ('00000000-0000-4000-8000-0000000000a1','Test A','chauffoer','+4500000000'), ('00000000-0000-4000-8000-0000000000b1','Test B','chauffoer',''), ('00000000-0000-4000-8000-0000000000c1','Test Kontor','kontor','');
insert into t (proeve, ok) select 'konto uden invitation afvises', pg_temp.fejler($q$insert into auth.users (id, email, raw_user_meta_data) values (gen_random_uuid(), 'x@example.test', '{}')$q$);
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-4000-8000-00000000000a','a@example.test','{"invitation":"00000000-0000-4000-8000-0000000000a1","rolle":"kontor"}'),
 ('00000000-0000-4000-8000-00000000000b','b@example.test','{"invitation":"00000000-0000-4000-8000-0000000000b1"}'),
 ('00000000-0000-4000-8000-00000000000c','c@example.test','{"invitation":"00000000-0000-4000-8000-0000000000c1"}');
insert into t (proeve, ok) select 'invitation virker kun én gang', pg_temp.fejler($q$insert into auth.users (id, email, raw_user_meta_data) values (gen_random_uuid(), 'y@example.test', '{"invitation":"00000000-0000-4000-8000-0000000000a1"}')$q$);
insert into t (proeve, ok) select 'rolle og telefon kommer fra invitationen', rolle = 'chauffoer' and telefon = '+4500000000' from public.profiler where id = '00000000-0000-4000-8000-00000000000a';

set local role authenticated;
select pg_temp.bliv('00000000-0000-4000-8000-00000000000a');
insert into t (proeve, ok) select 'A gemmer', public.gem_koereseddel('00000000-0000-4000-8000-0000000000d1', current_date, 'T1', '{"start":"07:00"}', 'data:image/png;base64,AA') is not null;
insert into t (proeve, ok) select 'A ser sin egen', count(*) = 1 from public.koeresedler;
insert into t (proeve, ok) select 'A kan ikke godkende', pg_temp.fejler($q$select public.godkend_koereseddel(id, opdateret) from public.koeresedler$q$);
insert into t (proeve, ok) select 'A kan ikke skrive direkte', pg_temp.fejler($q$update public.koeresedler set godkendt_navn = 'A'$q$);
insert into t (proeve, ok) select 'A kan ikke slette', pg_temp.fejler($q$delete from public.koeresedler$q$);
update public.profiler set rolle = 'kontor';
insert into t (proeve, ok) select 'A kan ikke gøre sig til kontor', not public.er_kontor();
insert into t (proeve, ok) select 'A kan ikke invitere', pg_temp.fejler($q$insert into public.invitationer (navn, rolle) values ('X','kontor')$q$);
insert into t (proeve, ok) select 'A ser ingen invitationer', count(*) = 0 from public.invitationer;

select pg_temp.bliv('00000000-0000-4000-8000-00000000000b');
insert into t (proeve, ok) select 'B ser ikke A', (select count(*) from public.koeresedler) = 0 and (select count(*) from public.profiler) = 1;
insert into t (proeve, ok) select 'B kan ikke overskrive A', pg_temp.fejler($q$select public.gem_koereseddel('00000000-0000-4000-8000-0000000000d1', current_date, 'T1', '{}', 'data:image/png;base64,BB')$q$);

select pg_temp.bliv('00000000-0000-4000-8000-00000000000c');
insert into t (proeve, ok) select 'kontor ser alle', (select count(*) from public.koeresedler where id = '00000000-0000-4000-8000-0000000000d1') = 1 and (select count(*) from public.profiler) >= 3;
select public.godkend_koereseddel(id, opdateret) from public.koeresedler where id = '00000000-0000-4000-8000-0000000000d1';
insert into t (proeve, ok) select 'kontor retter telefon, og ugyldigt nummer afvises', not pg_temp.fejler($q$update public.profiler set telefon = '+4511111111' where id = '00000000-0000-4000-8000-00000000000b'$q$) and pg_temp.fejler($q$update public.profiler set telefon = 'abc' where id = '00000000-0000-4000-8000-00000000000b'$q$);
insert into t (proeve, ok) select 'kontor godkender', godkendt_navn = 'Test Kontor' from public.koeresedler where id = '00000000-0000-4000-8000-0000000000d1';
insert into t (proeve, ok) select 'kontor kan invitere', not pg_temp.fejler($q$insert into public.invitationer (navn, rolle) values ('Ny','chauffoer')$q$);
insert into t (proeve, ok) select 'kontor kan ikke lukke sig selv ude', pg_temp.fejler($q$update public.profiler set aktiv = false where id = auth.uid()$q$);

select pg_temp.bliv('00000000-0000-4000-8000-00000000000a');
select public.gem_koereseddel('00000000-0000-4000-8000-0000000000d1', current_date, 'T1', '{"start":"07:00"}', 'data:image/png;base64,AA');
insert into t (proeve, ok) select 'samme udgave igen bevarer godkendelsen', godkendt_tid is not null from public.koeresedler;
select public.gem_koereseddel('00000000-0000-4000-8000-0000000000d1', current_date, 'T1', '{"start":"08:00"}', 'data:image/png;base64,AA');
insert into t (proeve, ok) select 'rettelse fjerner godkendelsen', godkendt_tid is null from public.koeresedler;
select pg_temp.bliv('00000000-0000-4000-8000-00000000000c');
insert into t (proeve, ok) select 'gammel udgave ligger i historikken', count(*) = 1 and min(udgave -> 'data' ->> 'start') = '07:00' from public.koereseddel_historik where koereseddel = '00000000-0000-4000-8000-0000000000d1';

-- Billeder og beskeder
select pg_temp.bliv('00000000-0000-4000-8000-00000000000a');
insert into t (proeve, ok) select 'A gemmer billede i egen mappe', not pg_temp.fejler($q$insert into storage.objects (bucket_id, name) values ('billeder', '00000000-0000-4000-8000-00000000000a/00000000-0000-4000-8000-0000000000d1/00000000-0000-4000-8000-0000000000e1.jpg')$q$);
insert into t (proeve, ok) select 'A kan ikke gemme i andres mappe', pg_temp.fejler($q$insert into storage.objects (bucket_id, name) values ('billeder', '00000000-0000-4000-8000-00000000000b/00000000-0000-4000-8000-0000000000d1/00000000-0000-4000-8000-0000000000e2.jpg')$q$);
insert into t (proeve, ok) select 'A ser sit billede', count(*) = 1 from storage.objects where bucket_id = 'billeder' and name like '00000000-0000-4000-8000-00000000000a/%';
insert into t (proeve, ok) select 'A skriver til B og til alle', not pg_temp.fejler($q$insert into public.beskeder (id, til, tekst) values ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-00000000000b', 'Privat'), ('00000000-0000-4000-8000-0000000000f2', null, 'Til alle')$q$);
insert into t (proeve, ok) select 'A kan ikke skrive som en anden', pg_temp.fejler($q$insert into public.beskeder (id, fra, til, tekst) values (gen_random_uuid(), '00000000-0000-4000-8000-00000000000b', null, 'x')$q$);
insert into t (proeve, ok) select 'A kan ikke rette eller slette beskeder', pg_temp.fejler($q$update public.beskeder set tekst = 'y'$q$) and pg_temp.fejler($q$delete from public.beskeder$q$);
insert into t (proeve, ok) select 'A ser kollegers navn, men ikke deres profil', (select count(*) from public.samtaler() where navn = 'Test B') = 1 and (select count(*) from public.profiler) = 1;
select pg_temp.bliv('00000000-0000-4000-8000-00000000000b');
insert into t (proeve, ok) select 'B ser ikke billedet', count(*) = 0 from storage.objects where bucket_id = 'billeder' and name like '00000000-0000-4000-8000-00000000000a/%';
insert into t (proeve, ok) select 'B får privat besked og har én ulæst', sidste = 'Privat' and ulaeste = 1 from public.samtaler() where id = '00000000-0000-4000-8000-00000000000a';
select public.laes_samtale('00000000-0000-4000-8000-00000000000a', now() + interval '1 hour');
insert into t (proeve, ok) select 'læst besked tælles ikke', ulaeste = 0 from public.samtaler() where id = '00000000-0000-4000-8000-00000000000a';
select pg_temp.bliv('00000000-0000-4000-8000-00000000000c');
insert into t (proeve, ok) select 'kontor ser billedet', count(*) = 1 from storage.objects where bucket_id = 'billeder' and name like '00000000-0000-4000-8000-00000000000a/%';
insert into t (proeve, ok) select 'kontor ser fællesbesked, men ikke den private', (select count(*) from public.beskeder where id = '00000000-0000-4000-8000-0000000000f2') = 1 and (select count(*) from public.beskeder where id = '00000000-0000-4000-8000-0000000000f1') = 0;

-- Glemt adgangskode og backup
create temp table link (navn text, kode uuid) on commit drop; grant all on link to authenticated, anon;
reset role; insert into auth.sessions (id, user_id) values (gen_random_uuid(), '00000000-0000-4000-8000-00000000000a'); set local role authenticated;
insert into link values ('gammel', public.lav_nulstilling('00000000-0000-4000-8000-00000000000a'));
insert into link values ('ny', public.lav_nulstilling('00000000-0000-4000-8000-00000000000a')), ('b', public.lav_nulstilling('00000000-0000-4000-8000-00000000000b')), ('b2', gen_random_uuid());
insert into t (proeve, ok) select 'kontor kan ikke læse links direkte', pg_temp.fejler('select * from public.nulstillinger');
insert into t (proeve, ok) select 'kontor logger backup', not pg_temp.fejler('insert into public.backup_log (antal) values (1)');
insert into t (proeve, ok) select 'kontor ser backup', count(*) >= 1 from public.backup_log;
select pg_temp.bliv('00000000-0000-4000-8000-00000000000b');
insert into t (proeve, ok) select 'chauffør kan ikke lave link', pg_temp.fejler($q$select public.lav_nulstilling('00000000-0000-4000-8000-00000000000c')$q$);
insert into t (proeve, ok) select 'chauffør kan ikke logge eller se backup', pg_temp.fejler('insert into public.backup_log (antal) values (1)') and (select count(*) from public.backup_log) = 0;
set local role anon; select set_config('request.jwt.claims', '{"role":"anon"}', true);
insert into t (proeve, ok) select 'uden login kan man ikke lave link', pg_temp.fejler($q$select public.lav_nulstilling('00000000-0000-4000-8000-00000000000c')$q$);
insert into t (proeve, ok) select 'nyt link afløser det gamle', public.vis_nulstilling((select kode from link where navn = 'gammel')) is null and public.vis_nulstilling((select kode from link where navn = 'ny')) = 'Test A';
insert into t (proeve, ok) select 'gættet link afvises', pg_temp.fejler($q$select public.nulstil_adgangskode((select kode from link where navn = 'b2'), 'proevekode-1')$q$);
insert into t (proeve, ok) select 'for kort kode afvises', pg_temp.fejler($q$select public.nulstil_adgangskode((select kode from link where navn = 'ny'), 'kort')$q$);
insert into t (proeve, ok) select 'gyldigt link giver mailen', public.nulstil_adgangskode((select kode from link where navn = 'ny'), 'proevekode-1') = 'a@example.test';
insert into t (proeve, ok) select 'link virker kun én gang', pg_temp.fejler($q$select public.nulstil_adgangskode((select kode from link where navn = 'ny'), 'proevekode-2')$q$);
reset role;
insert into t (proeve, ok) select 'koden er skiftet, og kun for A', (select encrypted_password = extensions.crypt('proevekode-1', encrypted_password) from auth.users where id = '00000000-0000-4000-8000-00000000000a')
  and (select encrypted_password is null from auth.users where id = '00000000-0000-4000-8000-00000000000b');
insert into t (proeve, ok) select 'gamle logins er lukket', count(*) = 0 from auth.sessions where user_id = '00000000-0000-4000-8000-00000000000a';
update public.nulstillinger set udloeber = now() - interval '1 minute' where bruger = '00000000-0000-4000-8000-00000000000b';
insert into t (proeve, ok) select 'udløbet link afvises', pg_temp.fejler($q$select public.nulstil_adgangskode((select kode from link where navn = 'b'), 'proevekode-1')$q$);
set local role authenticated; select pg_temp.bliv('00000000-0000-4000-8000-00000000000c');

update public.profiler set aktiv = false where id = '00000000-0000-4000-8000-00000000000a';
insert into t (proeve, ok) select 'intet link til lukket adgang', pg_temp.fejler($q$select public.lav_nulstilling('00000000-0000-4000-8000-00000000000a')$q$);
select pg_temp.bliv('00000000-0000-4000-8000-00000000000a');
insert into t (proeve, ok) select 'lukket chauffør ser og gemmer intet', (select count(*) from public.koeresedler) = 0
  and (select count(*) from public.beskeder) = 0 and (select count(*) from public.samtaler()) = 0 and pg_temp.fejler($q$insert into public.beskeder (id, til, tekst) values (gen_random_uuid(), null, 'x')$q$)
  and pg_temp.fejler($q$select public.gem_koereseddel(gen_random_uuid(), current_date, 'T2', '{}', 'data:image/png;base64,AA')$q$);

set local role anon; select set_config('request.jwt.claims', '{"role":"anon"}', true);
insert into t (proeve, ok) select 'uden login ses intet', pg_temp.fejler('select * from public.koeresedler') and pg_temp.fejler('select * from public.profiler') and pg_temp.fejler('select * from public.invitationer') and pg_temp.fejler('select * from public.beskeder') and pg_temp.fejler('select * from public.samtaler()')
  and (select count(*) from storage.objects where bucket_id = 'billeder') = 0;
reset role;
-- Notifikationer (A er aktiv igen)
update public.profiler set aktiv = true where id = '00000000-0000-4000-8000-00000000000a';
set local role authenticated; select pg_temp.bliv('00000000-0000-4000-8000-00000000000a');
select public.push_tilmeld('https://fcm.googleapis.com/fcm/send/proeve-a', 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB', 'AAAAAAAAAAAAAAAAAAAAAA');
insert into t (proeve, ok) select 'fremmed adresse afvises', pg_temp.fejler($q$select public.push_tilmeld('https://ond.example/fcm.googleapis.com/', 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB', 'AAAAAAAAAAAAAAAAAAAAAA')$q$) and pg_temp.fejler($q$select public.push_tilmeld('https://fcm.googleapis.com.ond.example/x', 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB', 'AAAAAAAAAAAAAAAAAAAAAA')$q$);
insert into t (proeve, ok) select 'enheder og nøgle kan ikke læses', pg_temp.fejler('select * from public.push_enheder') and pg_temp.fejler('select * from public.push_noegle') and pg_temp.fejler('select * from public.push_noegle_hent()');
insert into t (proeve, ok) select 'bruger kan ikke kalde klargøring', pg_temp.fejler($q$select * from public.push_klargoer('00000000-0000-4000-8000-00000000000c', 'besked', gen_random_uuid())$q$);
select public.gem_koereseddel('00000000-0000-4000-8000-0000000000d9', current_date, 'T9', '{"start":"07:00"}', 'data:image/png;base64,AA');
insert into public.beskeder (id, til, tekst) values ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-00000000000c', 'privat'), ('00000000-0000-4000-8000-0000000000e2', null, 'til alle');
select pg_temp.bliv('00000000-0000-4000-8000-00000000000b');
select public.push_tilmeld('https://web.push.apple.com/proeve-b', 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB', 'AAAAAAAAAAAAAAAAAAAAAA'), public.push_afmeld('https://fcm.googleapis.com/fcm/send/proeve-a');
select pg_temp.bliv('00000000-0000-4000-8000-00000000000c');
select public.push_tilmeld('https://updates.push.services.mozilla.com/proeve-c', 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB', 'AAAAAAAAAAAAAAAAAAAAAA');
reset role; set local role service_role;
insert into push (navn, til) select 'privat', array_agg(right(endpoint, 1) order by endpoint) from public.push_klargoer('00000000-0000-4000-8000-00000000000a', 'besked', '00000000-0000-4000-8000-0000000000e1');
insert into push (navn, til) select 'igen', array_agg(right(endpoint, 1)) from public.push_klargoer('00000000-0000-4000-8000-00000000000a', 'besked', '00000000-0000-4000-8000-0000000000e1');
insert into push (navn, til) select 'falsk', array_agg(right(endpoint, 1)) from public.push_klargoer('00000000-0000-4000-8000-00000000000b', 'besked', '00000000-0000-4000-8000-0000000000e2');
insert into push (navn, til) select 'alle', array_agg(right(endpoint, 1) order by right(endpoint, 1)) from public.push_klargoer('00000000-0000-4000-8000-00000000000a', 'besked', '00000000-0000-4000-8000-0000000000e2') where right(endpoint, 9) like '%proeve-_';
insert into push (navn, til) select 'sendt', array_agg(right(endpoint, 1)) from public.push_klargoer('00000000-0000-4000-8000-00000000000a', 'sendt', '00000000-0000-4000-8000-0000000000d9') where right(endpoint, 9) like '%proeve-_';
insert into push (navn, til) select 'ikkegodkendt', array_agg(right(endpoint, 1)) from public.push_klargoer('00000000-0000-4000-8000-00000000000c', 'godkendt', '00000000-0000-4000-8000-0000000000d9');
reset role; set local role authenticated; select pg_temp.bliv('00000000-0000-4000-8000-00000000000c');
select public.godkend_koereseddel(id, opdateret) from public.koeresedler where id = '00000000-0000-4000-8000-0000000000d9';
reset role; set local role service_role;
insert into push (navn, til) select 'godkendt', array_agg(right(endpoint, 1)) from public.push_klargoer('00000000-0000-4000-8000-00000000000c', 'godkendt', '00000000-0000-4000-8000-0000000000d9');
reset role;
insert into t (proeve, ok) select 'notifikation: ' || p.navn, p.til is not distinct from f.til from push p join (values ('privat', array['c']), ('igen', null), ('falsk', null), ('alle', array['b','c']), ('sendt', array['c']), ('ikkegodkendt', null), ('godkendt', array['a'])) f (navn, til) on f.navn = p.navn;
insert into t (proeve, ok) select 'alle syv notifikationsprøver kørte', count(*) = 7 from push;
-- Køresedler i gang
set local role authenticated; select pg_temp.bliv('00000000-0000-4000-8000-00000000000a');
select public.gem_kladde('00000000-0000-4000-8000-0000000000f1', current_date, '{"start":"07:00"}'), public.gem_kladde('00000000-0000-4000-8000-0000000000f2', null, '{}');
insert into t (proeve, ok) select 'A ser egne kladder', count(*) = 2 from public.kladder;
insert into t (proeve, ok) select 'kladder kan ikke skrives direkte', pg_temp.fejler('delete from public.kladder') and pg_temp.fejler($q$update public.kladder set data = '{}'$q$);
select pg_temp.bliv('00000000-0000-4000-8000-00000000000b');
insert into t (proeve, ok) select 'B ser ikke As kladder', count(*) = 0 from public.kladder;
insert into t (proeve, ok) select 'B kan ikke overskrive As kladde', pg_temp.fejler($q$select public.gem_kladde('00000000-0000-4000-8000-0000000000f1', current_date, '{}')$q$);
select public.slet_kladde('00000000-0000-4000-8000-0000000000f1');
select pg_temp.bliv('00000000-0000-4000-8000-00000000000c');
insert into t (proeve, ok) select 'kontor ser As kladde uændret', count(*) = 1 from public.kladder where id = '00000000-0000-4000-8000-0000000000f1' and data->>'start' = '07:00';
insert into t (proeve, ok) select 'kladde er ikke en køreseddel', count(*) = 0 from public.koeresedler where id = '00000000-0000-4000-8000-0000000000f1';
select pg_temp.bliv('00000000-0000-4000-8000-00000000000a');
select public.gem_koereseddel('00000000-0000-4000-8000-0000000000f1', current_date, 'T10', '{"start":"07:00"}', 'data:image/png;base64,AA'), public.slet_kladde('00000000-0000-4000-8000-0000000000f2');
insert into t (proeve, ok) select 'sendt eller slettet kladde forsvinder', count(*) = 0 from public.kladder where id in ('00000000-0000-4000-8000-0000000000f1', '00000000-0000-4000-8000-0000000000f2');
set local role anon; select set_config('request.jwt.claims', '{"role":"anon"}', true);
insert into t (proeve, ok) select 'uden login ses og gemmes ingen kladder', pg_temp.fejler('select * from public.kladder') and pg_temp.fejler($q$select public.gem_kladde(gen_random_uuid(), current_date, '{}')$q$);
reset role;
-- Resultatet vises som en "fejl" med vilje: det ruller alt tilbage
do $$ declare r text; begin
  select case when bool_and(ok) then 'ALLE ' || count(*) || ' BESTÅET' else 'FEJL: ' || string_agg(proeve, '; ') filter (where ok is not true) end into r from t;
  raise exception 'RESULTAT: %', r;
end $$;
