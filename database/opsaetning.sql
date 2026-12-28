-- VTS køresedler. Køres én gang i SQL Editor i Supabase-projektet VTS (ikke KS System).
begin;

create table public.profiler (
  id uuid primary key references auth.users (id) on delete restrict,
  navn text not null check (length(btrim(navn)) between 1 and 80),
  medarbejdernr text not null default '' check (length(medarbejdernr) <= 20),
  rolle text not null default 'chauffoer' check (rolle in ('chauffoer', 'kontor')),
  aktiv boolean not null default true,
  oprettet timestamptz not null default now()
);

create table public.invitationer (
  kode uuid primary key default gen_random_uuid(),
  navn text not null check (length(btrim(navn)) between 1 and 80),
  medarbejdernr text not null default '' check (length(medarbejdernr) <= 20),
  rolle text not null default 'chauffoer' check (rolle in ('chauffoer', 'kontor')),
  oprettet timestamptz not null default now(),
  udloeber timestamptz not null default now() + interval '14 days',
  brugt timestamptz
);

create table public.koeresedler (
  id uuid primary key,
  bruger uuid not null references public.profiler (id) on delete restrict,
  dato date not null,
  nr text not null check (length(nr) between 1 and 60),
  data jsonb not null check (jsonb_typeof(data) = 'object' and length(data::text) < 200000),
  underskrift text not null check (underskrift like 'data:image/png;base64,%' and length(underskrift) < 400000),
  oprettet timestamptz not null default now(),
  opdateret timestamptz not null default now(),
  godkendt_af uuid references public.profiler (id),
  godkendt_navn text,
  godkendt_tid timestamptz
);
create index koeresedler_dato on public.koeresedler (dato);
create index koeresedler_bruger on public.koeresedler (bruger, dato);

-- Tidligere udgaver, når en afsluttet køreseddel bliver rettet
create table public.koereseddel_historik (
  nr_i_raekken bigint generated always as identity primary key,
  koereseddel uuid not null references public.koeresedler (id) on delete restrict,
  udgave jsonb not null,
  erstattet timestamptz not null default now()
);
create index historik_koereseddel on public.koereseddel_historik (koereseddel);

create function public.er_aktiv() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.profiler where id = auth.uid() and aktiv) $$;
create function public.er_kontor() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.profiler where id = auth.uid() and aktiv and rolle = 'kontor') $$;

-- Linket viser kun, hvem invitationen er til
create function public.vis_invitation(k uuid) returns text language sql stable security definer set search_path = '' as
$$ select navn from public.invitationer where kode = k and brugt is null and udloeber > now() $$;

-- En ny konto kræver en gyldig invitation. Rollen kommer fra invitationen og ikke fra appen.
create function public.ny_konto() returns trigger language plpgsql security definer set search_path = '' as $$
declare i public.invitationer;
begin
  update public.invitationer set brugt = now()
  where kode::text = new.raw_user_meta_data ->> 'invitation' and brugt is null and udloeber > now()
  returning * into i;
  if i.kode is null then raise exception 'Kontoen kræver en gyldig invitation.'; end if;
  insert into public.profiler (id, navn, medarbejdernr, rolle) values (new.id, i.navn, i.medarbejdernr, i.rolle);
  return new;
end $$;
create trigger vts_ny_konto after insert on auth.users for each row execute function public.ny_konto();

-- Kontoret kan ikke lukke sig selv ude ved et uheld
create function public.beskyt_mig_selv() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.id = auth.uid() and (new.rolle <> old.rolle or new.aktiv <> old.aktiv) then
    raise exception 'Du kan ikke ændre din egen adgang.';
  end if;
  return new;
end $$;
create trigger beskyt_mig_selv before update on public.profiler for each row execute function public.beskyt_mig_selv();

-- Eneste vej til at gemme en køreseddel. Ejeren er altid den, der er logget ind.
create function public.gem_koereseddel(p_id uuid, p_dato date, p_nr text, p_data jsonb, p_underskrift text) returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare g public.koeresedler; t timestamptz := clock_timestamp();
begin
  if not public.er_aktiv() then raise exception 'Din adgang er lukket.' using errcode = '42501'; end if;
  if p_dato is null or p_dato > current_date + 2 then raise exception 'Datoen er ikke gyldig.'; end if;
  insert into public.koeresedler (id, bruger, dato, nr, data, underskrift, opdateret)
  values (p_id, auth.uid(), p_dato, p_nr, p_data, p_underskrift, t) on conflict (id) do nothing;
  if found then return t; end if;

  select * into g from public.koeresedler where id = p_id for update;
  if g.bruger <> auth.uid() then raise exception 'Køresedlen tilhører en anden.' using errcode = '42501'; end if;
  -- Samme udgave sendt to gange (dårligt net): intet ændres, og en godkendelse bliver stående
  if g.data = p_data and g.underskrift = p_underskrift and g.dato = p_dato then return g.opdateret; end if;
  insert into public.koereseddel_historik (koereseddel, udgave) values (g.id, to_jsonb(g));
  update public.koeresedler set dato = p_dato, nr = p_nr, data = p_data, underskrift = p_underskrift, opdateret = t,
    godkendt_af = null, godkendt_navn = null, godkendt_tid = null where id = p_id;
  return t;
end $$;

-- p_opdateret sikrer, at kontoret godkender netop den udgave, der står på skærmen
create function public.godkend_koereseddel(p_id uuid, p_opdateret timestamptz) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.er_kontor() then raise exception 'Kun kontoret kan godkende.' using errcode = '42501'; end if;
  update public.koeresedler set godkendt_af = auth.uid(), godkendt_tid = clock_timestamp(), opdateret = clock_timestamp(),
    godkendt_navn = (select navn from public.profiler where id = auth.uid())
  where id = p_id and opdateret = p_opdateret and godkendt_tid is null;
  if not found then raise exception 'Køresedlen er ændret i mellemtiden. Åbn den igen.'; end if;
end $$;

alter table public.profiler enable row level security;
alter table public.invitationer enable row level security;
alter table public.koeresedler enable row level security;
alter table public.koereseddel_historik enable row level security;

revoke all on public.profiler, public.invitationer, public.koeresedler, public.koereseddel_historik from anon, authenticated;
grant select on public.profiler, public.koeresedler, public.koereseddel_historik to authenticated;
grant update (navn, medarbejdernr, rolle, aktiv) on public.profiler to authenticated;
grant select, delete on public.invitationer to authenticated;
grant insert (navn, medarbejdernr, rolle) on public.invitationer to authenticated;

create policy profil_se on public.profiler for select to authenticated using (id = (select auth.uid()) or (select public.er_kontor()));
create policy profil_ret on public.profiler for update to authenticated using ((select public.er_kontor())) with check ((select public.er_kontor()));
create policy invitation_se on public.invitationer for select to authenticated using ((select public.er_kontor()));
create policy invitation_lav on public.invitationer for insert to authenticated with check ((select public.er_kontor()));
create policy invitation_slet on public.invitationer for delete to authenticated using ((select public.er_kontor()) and brugt is null);
create policy seddel_se on public.koeresedler for select to authenticated
  using ((bruger = (select auth.uid()) and (select public.er_aktiv())) or (select public.er_kontor()));
create policy historik_se on public.koereseddel_historik for select to authenticated using ((select public.er_kontor()));

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function public.er_aktiv(), public.er_kontor() to authenticated;
grant execute on function public.gem_koereseddel(uuid, date, text, jsonb, text), public.godkend_koereseddel(uuid, timestamptz) to authenticated;
grant execute on function public.vis_invitation(uuid) to anon, authenticated;

commit;

select c.relname as tabel, c.relrowsecurity as laast from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' order by 1;
