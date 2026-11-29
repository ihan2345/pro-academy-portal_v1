-- Hell/Dunkel-Schalter im Portal (Design 2026).
-- Zwei globale Funktionen, nur Super-Admins (/admin/einstellungen):
--   theme_switch             AUS (Standard): niemand sieht den Schalter, alle sehen Hell.
--                            AN: Mond/Sonne-Knopf oben + „Darstellung“ im Profil.
--   theme_switch_admins_only AN (Standard): nur Admins sehen den Schalter.
--                            AUS: alle Benutzer (Eltern, Team, Admins).
-- Die Wahl Hell/Dunkel/Auto speichert jedes Gerät selbst (kein Datenbankfeld).
-- Keine Änderung an Daten, Rechten oder Mails. Mehrfach ausführbar.
begin;
set local lock_timeout='5s';
set local statement_timeout='60s';
insert into public.platform_features(key,enabled) values
 ('theme_switch',false),
 ('theme_switch_admins_only',true)
on conflict(key) do nothing;
notify pgrst,'reload schema';
commit;

-- Prüfen:
-- select key,enabled,updated_at from public.platform_features where key like 'theme_switch%';
