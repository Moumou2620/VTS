-- Notifikationer. Køres én gang efter 03_billeder_og_beskeder.sql i Supabase-projektet VTS (ikke KS System).
begin;

create table public.push_enheder (
  id uuid primary key default gen_random_uuid(),
  bruger uuid not null references public.profiler (id) on delete cascade,
  -- Kun de rigtige notifikationstjenester, så funktionen ikke kan bruges til at kalde andre adresser
  endpoint text not null unique check (length(endpoint) < 1000 and endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)+push\.apple\.com|([a-z0-9-]+\.)+notify\.windows\.com)/'),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{22}$'),
  oprettet timestamptz not null default now()
);
create index push_enheder_bruger on public.push_enheder (bruger);

-- Nøglen laves af funktionen første gang, og kun funktionen kan læse den
create table public.push_noegle (en boolean primary key default true check (en), offentlig text not null, privat jsonb not null);
-- Hver hændelse giver kun én notifikation
create table public.push_sendt (type text not null, id uuid not null, tid timestamptz not null, primary key (type, id, tid));

create function public.push_tilmeld(p_endpoint text, p_p256dh text, p_auth text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.er_aktiv() then raise exception 'Din adgang er lukket.' using errcode = '42501'; end if;
  insert into public.push_enheder as e (bruger, endpoint, p256dh, auth) values (auth.uid(), p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update set bruger = excluded.bruger, p256dh = excluded.p256dh, auth = excluded.auth;
  -- Højst 10 enheder pr. medarbejder
  delete from public.push_enheder where bruger = auth.uid() and id not in (
    select id from public.push_enheder where bruger = auth.uid() order by (endpoint = p_endpoint) desc, oprettet desc limit 10);
end $$;
create function public.push_afmeld(p_endpoint text) returns void language sql security definer set search_path = '' as
$$ delete from public.push_enheder where endpoint = p_endpoint and bruger = auth.uid() $$;

create function public.push_noegle_hent(p_offentlig text default null, p_privat jsonb default null) returns table (offentlig text, privat jsonb)
language plpgsql security definer set search_path = '' as $$
begin
  if p_offentlig is not null then
    insert into public.push_noegle (offentlig, privat) values (p_offentlig, p_privat) on conflict do nothing;
  end if;
  return query select n.offentlig, n.privat from public.push_noegle n;
end $$;

-- Tjekker, at hændelsen er sket lige nu og er lavet af p_fra, og finder dem, der skal have besked
create function public.push_klargoer(p_fra uuid, p_type text, p_id uuid) returns table (enhed uuid, endpoint text, p256dh text, auth text, titel text, tekst text, link text)
language plpgsql security definer set search_path = '' as $$
declare v_navn text; v_tid timestamptz; v_til uuid; v_titel text; v_tekst text; v_link text; v_kontor boolean := false;
begin
  select p.navn into v_navn from public.profiler p where p.id = p_fra and p.aktiv;
  if v_navn is null then return; end if;
  if p_type = 'besked' then
    select b.oprettet, b.til, case when b.til is null then v_navn || ' til alle' else v_navn end, left(b.tekst, 160),
      '#samtale=' || case when b.til is null then '00000000-0000-0000-0000-000000000000' else p_fra::text end
    into v_tid, v_til, v_titel, v_tekst, v_link from public.beskeder b where b.id = p_id and b.fra = p_fra;
  elsif p_type = 'sendt' then
    select k.opdateret, 'Køreseddel til godkendelse', v_navn || ', ' || to_char(k.dato, 'DD.MM.YYYY'), '#seddel=' || k.id
    into v_tid, v_titel, v_tekst, v_link from public.koeresedler k where k.id = p_id and k.bruger = p_fra and k.godkendt_tid is null;
    v_kontor := true;
  elsif p_type = 'godkendt' then
    select k.godkendt_tid, k.bruger, 'Din køreseddel er godkendt', to_char(k.dato, 'DD.MM.YYYY'), '#seddel=' || k.id
    into v_tid, v_til, v_titel, v_tekst, v_link from public.koeresedler k where k.id = p_id and k.godkendt_af = p_fra;
  end if;
  if v_tid is null or v_tid < clock_timestamp() - interval '10 minutes' then return; end if;
  delete from public.push_sendt s where s.tid < clock_timestamp() - interval '1 day';
  insert into public.push_sendt values (p_type, p_id, v_tid) on conflict do nothing;
  if not found then return; end if;
  return query select e.id, e.endpoint, e.p256dh, e.auth, v_titel, v_tekst, v_link
    from public.push_enheder e join public.profiler p on p.id = e.bruger
    where p.aktiv and p.id <> p_fra and (v_til is null or p.id = v_til) and (not v_kontor or p.rolle = 'kontor');
end $$;
create function public.push_ryd(p_enheder uuid[]) returns void language sql security definer set search_path = '' as
$$ delete from public.push_enheder where id = any (p_enheder) $$;

alter table public.push_enheder enable row level security;
alter table public.push_noegle enable row level security;
alter table public.push_sendt enable row level security;
revoke all on public.push_enheder, public.push_noegle, public.push_sendt from public, anon, authenticated;
revoke execute on function public.push_tilmeld(text, text, text), public.push_afmeld(text), public.push_noegle_hent(text, jsonb), public.push_klargoer(uuid, text, uuid), public.push_ryd(uuid[]) from public, anon, authenticated;
grant execute on function public.push_tilmeld(text, text, text), public.push_afmeld(text) to authenticated;
grant execute on function public.push_noegle_hent(text, jsonb), public.push_klargoer(uuid, text, uuid), public.push_ryd(uuid[]) to service_role;

commit;

select c.relname as tabel, c.relrowsecurity as laast from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' order by 1;
