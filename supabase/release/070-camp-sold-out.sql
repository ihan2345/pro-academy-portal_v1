-- Camp „Ausverkauft“ per Klick (Camp-Verwaltung > Buchungslink & Verwaltung).
-- camps.sold_out_at: gesetzt = ausverkauft (Zeitpunkt der Markierung), leer = normal.
-- Wirkung (im Code): keine neuen Buchungen (Buchungsformular + Shop-Checkout),
-- Shop-Karte und Produktbühne (auch auf der Website) bleiben sichtbar mit „Ausverkauft“.
-- Unabhängig vom Status open/closed; die Website zeigt das Camp weiter, aber markiert.
-- web_public_sold_out_camps(): nur IDs ausverkaufter Live-Camps für die Website
-- (anon lesbar, keine Kunden- oder Belegungsdaten).
-- Keine Änderung an bestehenden Buchungen, Mails oder Stripe. Mehrfach ausführbar.
begin;
set local lock_timeout='5s';
set local statement_timeout='60s';
alter table public.camps add column if not exists sold_out_at timestamptz;

create or replace function public.web_public_sold_out_camps()
returns table (id text)
language sql
stable
security definer
set search_path = public
as $$
  select c.id::text
  from public.camps c
  where c.sold_out_at is not null
    and c.payment_mode = 'live'
    and c.status in ('open', 'closed');
$$;
revoke all on function public.web_public_sold_out_camps() from public;
grant execute on function public.web_public_sold_out_camps() to anon, authenticated;
notify pgrst,'reload schema';
commit;

-- Prüfen:
-- select id,title,status,sold_out_at from public.camps where sold_out_at is not null;
-- select * from public.web_public_sold_out_camps();
-- Rückbau: drop function if exists public.web_public_sold_out_camps();
--          alter table public.camps drop column if exists sold_out_at;
