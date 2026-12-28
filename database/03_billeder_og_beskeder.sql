-- Billeder på køresedler og beskeder mellem medarbejdere. Køres én gang efter 02_udvidelse.sql i Supabase-projektet VTS (ikke KS System).
begin;

-- ── BILLEDER ── Lukket lager. Stien er bruger/køreseddel/billede.jpg. Billeder kan hverken overskrives eller slettes fra appen.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('billeder', 'billeder', false, 3145728, array['image/jpeg']);
create policy vts_billede_gem on storage.objects for insert to authenticated with check (
  bucket_id = 'billeder' and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.jpg$'
  and split_part(name, '/', 1) = (select auth.uid())::text and (select public.er_aktiv()));
create policy vts_billede_se on storage.objects for select to authenticated using (
  bucket_id = 'billeder' and ((split_part(name, '/', 1) = (select auth.uid())::text and (select public.er_aktiv())) or (select public.er_kontor())));

-- ── BESKEDER ── til = null betyder alle. Kun afsender og modtager kan læse en privat besked.
create table public.beskeder (
  id uuid primary key,
  fra uuid not null default auth.uid() references public.profiler (id) on delete restrict,
  til uuid references public.profiler (id) on delete restrict,
  tekst text not null check (length(btrim(tekst)) between 1 and 2000),
  oprettet timestamptz not null default clock_timestamp(),
  check (til is null or til <> fra)
);
create index beskeder_fra on public.beskeder (fra, oprettet desc);
create index beskeder_til on public.beskeder (til, oprettet desc);

create table public.beskeder_laest (
  bruger uuid not null references public.profiler (id) on delete cascade,
  samtale uuid not null,
  tid timestamptz not null,
  primary key (bruger, samtale)
);

create function public.er_kollega(p uuid) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.profiler where id = p and aktiv) $$;

-- Navn og adgang på kolleger, seneste besked og antal ulæste. Telefonnumre er ikke med.
create function public.samtaler() returns table (id uuid, navn text, rolle text, aktiv boolean, sidste text, sidste_fra uuid, sidste_tid timestamptz, ulaeste bigint)
language sql stable security definer set search_path = '' as $$
  with mig as (select p.id, p.oprettet from public.profiler p where p.id = auth.uid() and p.aktiv),
  k as (
    select '00000000-0000-0000-0000-000000000000'::uuid as id, 'Alle'::text as navn, ''::text as rolle, true as aktiv from mig
    union all select p.id, p.navn, p.rolle, p.aktiv from public.profiler p cross join mig where p.id <> mig.id),
  b as (
    select case when b.til is null then '00000000-0000-0000-0000-000000000000'::uuid when b.fra = mig.id then b.til else b.fra end as samtale, b.fra, b.tekst, b.oprettet
    from public.beskeder b cross join mig where b.til is null or b.fra = mig.id or b.til = mig.id)
  select k.id, k.navn, k.rolle, k.aktiv, s.tekst, s.fra, s.oprettet,
    (select count(*) from b where b.samtale = k.id and b.fra <> mig.id
      and b.oprettet > coalesce((select l.tid from public.beskeder_laest l where l.bruger = mig.id and l.samtale = k.id), mig.oprettet))
  from k cross join mig
  left join lateral (select b.tekst, b.fra, b.oprettet from b where b.samtale = k.id order by b.oprettet desc limit 1) s on true
  where k.aktiv or s.oprettet is not null
  order by s.oprettet desc nulls last, k.navn
$$;

create function public.laes_samtale(p_samtale uuid, p_tid timestamptz) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.er_aktiv() then raise exception 'Din adgang er lukket.' using errcode = '42501'; end if;
  insert into public.beskeder_laest as l (bruger, samtale, tid) values (auth.uid(), p_samtale, least(p_tid, clock_timestamp()))
  on conflict (bruger, samtale) do update set tid = greatest(l.tid, excluded.tid);
end $$;

alter table public.beskeder enable row level security;
alter table public.beskeder_laest enable row level security;
revoke all on public.beskeder, public.beskeder_laest from anon, authenticated;
grant select on public.beskeder to authenticated;
grant insert (id, til, tekst) on public.beskeder to authenticated;
create policy besked_se on public.beskeder for select to authenticated
  using ((select public.er_aktiv()) and (til is null or til = (select auth.uid()) or fra = (select auth.uid())));
create policy besked_send on public.beskeder for insert to authenticated
  with check ((select public.er_aktiv()) and fra = (select auth.uid()) and (til is null or public.er_kollega(til)));

revoke execute on function public.er_kollega(uuid), public.samtaler(), public.laes_samtale(uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.er_kollega(uuid), public.samtaler(), public.laes_samtale(uuid, timestamptz) to authenticated;

commit;

select c.relname as tabel, c.relrowsecurity as laast from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' order by 1;
