-- Prøver adgangsreglerne med opdigtede brugere. Alt rulles tilbage til sidst, så intet bliver gemt.
begin;
create temp table t (nr serial, proeve text, ok boolean) on commit drop;
grant all on t to authenticated, anon; grant usage on sequence t_nr_seq to authenticated, anon;
create function pg_temp.bliv(u text) returns void language sql as
$$ select set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true) $$;
create function pg_temp.fejler(q text) returns boolean language plpgsql as $$ begin execute q; return false; exception when others then return true; end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

insert into public.invitationer (kode, navn, rolle) values
 ('00000000-0000-4000-8000-0000000000a1','Test A','chauffoer'), ('00000000-0000-4000-8000-0000000000b1','Test B','chauffoer'), ('00000000-0000-4000-8000-0000000000c1','Test Kontor','kontor');
insert into t (proeve, ok) select 'konto uden invitation afvises', pg_temp.fejler($q$insert into auth.users (id, email, raw_user_meta_data) values (gen_random_uuid(), 'x@example.test', '{}')$q$);
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-4000-8000-00000000000a','a@example.test','{"invitation":"00000000-0000-4000-8000-0000000000a1","rolle":"kontor"}'),
 ('00000000-0000-4000-8000-00000000000b','b@example.test','{"invitation":"00000000-0000-4000-8000-0000000000b1"}'),
 ('00000000-0000-4000-8000-00000000000c','c@example.test','{"invitation":"00000000-0000-4000-8000-0000000000c1"}');
insert into t (proeve, ok) select 'invitation virker kun én gang', pg_temp.fejler($q$insert into auth.users (id, email, raw_user_meta_data) values (gen_random_uuid(), 'y@example.test', '{"invitation":"00000000-0000-4000-8000-0000000000a1"}')$q$);
insert into t (proeve, ok) select 'rollen kommer fra invitationen', rolle = 'chauffoer' from public.profiler where id = '00000000-0000-4000-8000-00000000000a';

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
insert into t (proeve, ok) select 'kontor ser alle', (select count(*) from public.koeresedler) = 1 and (select count(*) from public.profiler) >= 3;
select public.godkend_koereseddel(id, opdateret) from public.koeresedler;
insert into t (proeve, ok) select 'kontor godkender', godkendt_navn = 'Test Kontor' from public.koeresedler;
insert into t (proeve, ok) select 'kontor kan invitere', not pg_temp.fejler($q$insert into public.invitationer (navn, rolle) values ('Ny','chauffoer')$q$);
insert into t (proeve, ok) select 'kontor kan ikke lukke sig selv ude', pg_temp.fejler($q$update public.profiler set aktiv = false where id = auth.uid()$q$);

select pg_temp.bliv('00000000-0000-4000-8000-00000000000a');
select public.gem_koereseddel('00000000-0000-4000-8000-0000000000d1', current_date, 'T1', '{"start":"07:00"}', 'data:image/png;base64,AA');
insert into t (proeve, ok) select 'samme udgave igen bevarer godkendelsen', godkendt_tid is not null from public.koeresedler;
select public.gem_koereseddel('00000000-0000-4000-8000-0000000000d1', current_date, 'T1', '{"start":"08:00"}', 'data:image/png;base64,AA');
insert into t (proeve, ok) select 'rettelse fjerner godkendelsen', godkendt_tid is null from public.koeresedler;
select pg_temp.bliv('00000000-0000-4000-8000-00000000000c');
insert into t (proeve, ok) select 'gammel udgave ligger i historikken', count(*) = 1 and min(udgave -> 'data' ->> 'start') = '07:00' from public.koereseddel_historik;
update public.profiler set aktiv = false where id = '00000000-0000-4000-8000-00000000000a';
select pg_temp.bliv('00000000-0000-4000-8000-00000000000a');
insert into t (proeve, ok) select 'lukket chauffør ser og gemmer intet', (select count(*) from public.koeresedler) = 0
  and pg_temp.fejler($q$select public.gem_koereseddel(gen_random_uuid(), current_date, 'T2', '{}', 'data:image/png;base64,AA')$q$);

set local role anon; select set_config('request.jwt.claims', '{"role":"anon"}', true);
insert into t (proeve, ok) select 'uden login ses intet', pg_temp.fejler('select * from public.koeresedler') and pg_temp.fejler('select * from public.profiler') and pg_temp.fejler('select * from public.invitationer');
reset role;
-- Resultatet vises som en "fejl" med vilje: det ruller alt tilbage
do $$ declare r text; begin
  select case when bool_and(ok) then 'ALLE ' || count(*) || ' BESTÅET' else 'FEJL: ' || string_agg(proeve, '; ') filter (where ok is not true) end into r from t;
  raise exception 'RESULTAT: %', r;
end $$;
