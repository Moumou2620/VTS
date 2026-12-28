-- Telefonnummer, glemt adgangskode og backup. Køres én gang efter opsaetning.sql i Supabase-projektet VTS (ikke KS System).
begin;

alter table public.profiler add column telefon text not null default '' check (telefon ~ '^(\+[0-9]{8,15})?$');
alter table public.invitationer add column telefon text not null default '' check (telefon ~ '^(\+[0-9]{8,15})?$');
grant update (telefon) on public.profiler to authenticated;
grant insert (telefon) on public.invitationer to authenticated;

-- Som før, men telefonnummeret følger nu med fra invitationen
create or replace function public.ny_konto() returns trigger language plpgsql security definer set search_path = '' as $$
declare i public.invitationer;
begin
  update public.invitationer set brugt = now()
  where kode::text = new.raw_user_meta_data ->> 'invitation' and brugt is null and udloeber > now()
  returning * into i;
  if i.kode is null then raise exception 'Kontoen kræver en gyldig invitation.'; end if;
  insert into public.profiler (id, navn, medarbejdernr, rolle, telefon) values (new.id, i.navn, i.medarbejdernr, i.rolle, i.telefon);
  return new;
end $$;

create table public.nulstillinger (
  kode uuid primary key default gen_random_uuid(),
  bruger uuid not null references public.profiler (id) on delete cascade,
  lavet_af uuid references public.profiler (id) on delete set null,
  oprettet timestamptz not null default now(),
  udloeber timestamptz not null default now() + interval '24 hours',
  brugt timestamptz
);
create index nulstillinger_bruger on public.nulstillinger (bruger);

-- Hvornår kontoret sidst har gemt en backup. Bruges til påmindelsen.
create table public.backup_log (
  nr bigint generated always as identity primary key,
  tid timestamptz not null default now(),
  af uuid not null default auth.uid() references public.profiler (id) on delete cascade,
  antal integer not null check (antal >= 0)
);

-- Kun kontoret kan lave et link, og et nyt link afløser det gamle
create function public.lav_nulstilling(p_bruger uuid) returns uuid language plpgsql security definer set search_path = '' as $$
declare k uuid;
begin
  if not public.er_kontor() then raise exception 'Kun kontoret kan lave et link.' using errcode = '42501'; end if;
  if not exists (select 1 from public.profiler where id = p_bruger and aktiv) then raise exception 'Medarbejderens adgang er lukket.'; end if;
  delete from public.nulstillinger where bruger = p_bruger and brugt is null;
  insert into public.nulstillinger (bruger, lavet_af) values (p_bruger, auth.uid()) returning kode into k;
  return k;
end $$;

create function public.vis_nulstilling(k uuid) returns text language sql stable security definer set search_path = '' as
$$ select p.navn from public.nulstillinger n join public.profiler p on p.id = n.bruger
   where n.kode = k and n.brugt is null and n.udloeber > now() and p.aktiv $$;

-- Skifter adgangskoden, logger andre enheder ud og svarer med mailen, så appen kan logge ind
create function public.nulstil_adgangskode(k uuid, p_ny text) returns text language plpgsql security definer set search_path = '' as $$
declare b uuid; m text;
begin
  if p_ny is null or length(p_ny) < 8 then raise exception 'Adgangskoden skal være på mindst 8 tegn.'; end if;
  if octet_length(p_ny) > 72 then raise exception 'Adgangskoden er for lang.'; end if;
  update public.nulstillinger n set brugt = now() from public.profiler p
  where n.kode = k and n.brugt is null and n.udloeber > now() and p.id = n.bruger and p.aktiv returning n.bruger into b;
  if b is null then raise exception 'Linket er brugt eller udløbet. Bed kontoret om et nyt.'; end if;
  update auth.users set encrypted_password = extensions.crypt(p_ny, extensions.gen_salt('bf', 10)), updated_at = now()
  where id = b returning email into m;
  delete from auth.sessions where user_id = b;
  return m;
end $$;

alter table public.nulstillinger enable row level security;
alter table public.backup_log enable row level security;
revoke all on public.nulstillinger, public.backup_log from anon, authenticated;
grant select on public.backup_log to authenticated;
grant insert (antal) on public.backup_log to authenticated;
create policy backup_se on public.backup_log for select to authenticated using ((select public.er_kontor()));
create policy backup_lav on public.backup_log for insert to authenticated with check ((select public.er_kontor()) and af = (select auth.uid()));

revoke execute on function public.lav_nulstilling(uuid), public.vis_nulstilling(uuid), public.nulstil_adgangskode(uuid, text) from public, anon, authenticated;
grant execute on function public.lav_nulstilling(uuid) to authenticated;
grant execute on function public.vis_nulstilling(uuid), public.nulstil_adgangskode(uuid, text) to anon, authenticated;

commit;

select c.relname as tabel, c.relrowsecurity as laast from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' order by 1;
