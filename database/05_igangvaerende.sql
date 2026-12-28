-- Køresedler, der er i gang, så kontoret kan følge dem. Køres én gang efter 04_notifikationer.sql i Supabase-projektet VTS (ikke KS System).
begin;

create table public.kladder (
  id uuid primary key,
  bruger uuid not null references public.profiler (id) on delete cascade,
  dato date not null,
  data jsonb not null check (jsonb_typeof(data) = 'object' and length(data::text) < 200000),
  opdateret timestamptz not null default now()
);
create index kladder_dato on public.kladder (dato);

create function public.gem_kladde(p_id uuid, p_dato date, p_data jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.er_aktiv() then raise exception 'Din adgang er lukket.' using errcode = '42501'; end if;
  insert into public.kladder as k (id, bruger, dato, data, opdateret) values (p_id, auth.uid(), coalesce(p_dato, current_date), p_data, clock_timestamp())
  on conflict (id) do update set dato = excluded.dato, data = excluded.data, opdateret = excluded.opdateret where k.bruger = auth.uid();
  if not found then raise exception 'Kladden tilhører en anden.' using errcode = '42501'; end if;
end $$;
create function public.slet_kladde(p_id uuid) returns void language sql security definer set search_path = '' as
$$ delete from public.kladder where id = p_id and bruger = auth.uid() $$;

-- Når køresedlen er sendt, er den ikke i gang længere
create function public.ryd_kladde() returns trigger language plpgsql security definer set search_path = '' as $$
begin delete from public.kladder where id = new.id and bruger = new.bruger; return null; end $$;
create trigger ryd_kladde after insert or update of data on public.koeresedler for each row execute function public.ryd_kladde();

alter table public.kladder enable row level security;
revoke all on public.kladder from public, anon, authenticated;
grant select on public.kladder to authenticated;
create policy kladde_se on public.kladder for select to authenticated
  using ((bruger = (select auth.uid()) and (select public.er_aktiv())) or (select public.er_kontor()));
revoke execute on function public.gem_kladde(uuid, date, jsonb), public.slet_kladde(uuid), public.ryd_kladde() from public, anon, authenticated;
grant execute on function public.gem_kladde(uuid, date, jsonb), public.slet_kladde(uuid) to authenticated;

commit;

select c.relname as tabel, c.relrowsecurity as laast from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' order by 1;
