-- Release 067: Zugriffsregeln (RLS) schneller, Sichtbarkeit unverändert.
--
-- Bisher rechnete Postgres Prüfungen wie is_admin(), is_team() oder auth.uid()
-- für JEDE Zeile neu (z. B. jedes Training, jeden Teilnehmer). Umbau:
--   1. Diese Prüfungen ohne Zeilenbezug werden als (SELECT …) geschrieben.
--      Postgres rechnet sie dann einmal pro Abfrage statt pro Zeile.
--   2. Bei „eigene Daten ODER Team“ steht „Team“ jetzt vorn, damit für Team
--      und Admins die teure Eltern-Prüfung pro Zeile gar nicht mehr läuft.
-- Beides ändert das Ergebnis nicht: Die Funktionen sind STABLE (gleiches
-- Ergebnis innerhalb einer Abfrage), und A OR B = B OR A.
--
-- Die Regeln werden direkt aus der Live-Datenbank gelesen und umgeschrieben,
-- damit auch im Dashboard angepasste Regeln exakt erhalten bleiben. Rollen,
-- Befehl (SELECT/INSERT/…) und Regel-Namen bleiben gleich; nur USING bzw.
-- WITH CHECK wird ersetzt. Läuft in einer Transaktion: Bei einem Fehler wird
-- nichts geändert. Mehrfaches Ausführen ist harmlos (bereits umgebaute
-- Regeln bleiben gleich).
--
-- Kontrolle danach: siehe Abfrage am Ende (zeigt alle umgebauten Regeln).

begin;

create or replace function pg_temp.rls_fast(expr text) returns text
language plpgsql immutable as $$
declare
  fns constant text := '(is_admin|is_team|can_manage_features)';
  t text := expr;
  inner_part text;
  first_part text;
  depth int := 0;
  ch text;
  balanced boolean := true;
begin
  if t is null then return null; end if;
  -- Bereits umgebaute Stellen merken, damit nichts doppelt verpackt wird.
  t := regexp_replace(t, '\( SELECT (public\.)?' || fns || '\(\) AS \w+\)', '«F:\2»', 'g');
  t := regexp_replace(t, '\( SELECT auth\.uid\(\) AS uid\)', '«U»', 'g');
  -- Zeilenunabhängige Prüfungen einmal pro Abfrage rechnen lassen.
  t := regexp_replace(t, '(?<![\w.])(public\.)?' || fns || '\(\)', '«F:\2»', 'g');
  t := regexp_replace(t, '(?<![\w.])auth\.uid\(\)', '«U»', 'g');
  t := regexp_replace(t, '«F:(\w+)»', '(SELECT public.\1())', 'g');
  t := replace(t, '«U»', '(SELECT auth.uid())');
  -- „(eigene Daten OR Team)“ → „(Team OR (eigene Daten))“, nur wenn die
  -- Team-Prüfung der letzte Teil eines äußeren OR ist (Klammern geprüft).
  if t ~ '^\(.* OR \(SELECT public\.\w+\(\)\)\)$' then
    first_part := substring(t from '^\((.*) OR \(SELECT public\.\w+\(\)\)\)$');
    inner_part := substring(t from ' OR (\(SELECT public\.\w+\(\)\))\)$');
    for i in 1..length(first_part) loop
      ch := substr(first_part, i, 1);
      if ch = '(' then depth := depth + 1;
      elsif ch = ')' then depth := depth - 1;
        if depth < 0 then balanced := false; end if;
      end if;
    end loop;
    if balanced and depth = 0 then
      t := '(' || inner_part || ' OR (' || first_part || '))';
    end if;
  end if;
  return t;
end $$;

do $$
declare
  p record;
  new_qual text;
  new_check text;
  changed int := 0;
begin
  for p in
    select pol.polname, c.relname,
           pg_get_expr(pol.polqual, pol.polrelid) as qual,
           pg_get_expr(pol.polwithcheck, pol.polrelid) as with_check
    from pg_policy pol
    join pg_class c on c.oid = pol.polrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
  loop
    new_qual := pg_temp.rls_fast(p.qual);
    new_check := pg_temp.rls_fast(p.with_check);
    if new_qual is distinct from p.qual then
      execute format('alter policy %I on public.%I using (%s)', p.polname, p.relname, new_qual);
    end if;
    if new_check is distinct from p.with_check then
      execute format('alter policy %I on public.%I with check (%s)', p.polname, p.relname, new_check);
    end if;
    if new_qual is distinct from p.qual or new_check is distinct from p.with_check then
      changed := changed + 1;
    end if;
  end loop;
  raise notice 'Release 067: % Zugriffsregeln umgebaut.', changed;
end $$;

commit;

-- Kontrolle (nur lesen): Alle Regeln mit „SELECT“-Prüfung = umgebaut.
select tablename, policyname, cmd, qual, with_check
from pg_policies
where schemaname = 'public'
order by tablename, policyname;
