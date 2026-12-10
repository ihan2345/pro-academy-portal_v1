-- Release 069: Anmeldung per 32-Zeichen-Zugangsschlüssel (Konto „test-admin“).
--
-- Wer den Schlüssel unter /login/schluessel eingibt, ist sofort als Admin
-- angemeldet, ohne E-Mail-Code. Deshalb:
--   * Gespeichert wird NUR der SHA-256-Hash des Schlüssels, nie der Klartext.
--   * Die Tabelle ist für angemeldete Personen unsichtbar (nur service_role).
--   * Jede gelungene und jede fehlgeschlagene Eingabe steht im audit_log.
--   * Mehr als 30 Fehlversuche in 60 Minuten sperren alle Schlüssel
--     automatisch. Entsperren / neuen Schlüssel erzeugen nur Super-Admins
--     (can_manage_features) unter /admin/schluessel-zugang.
--   * Gesperrt heißt sofort ohne Rechte: current_role() liefert für das
--     Konto dann null, laufende Sitzungen werden beendet.
--   * Das Konto kann sich NICHT per E-Mail-Code anmelden (Adresse auf
--     schluessel.proacademy-ak.com, die das Portal für Codes ablehnt).
--
-- Der Supabase-Benutzer wird beim ersten erfolgreichen Schlüssel-Login vom
-- Portal angelegt (Rolle admin, kein Super-Admin).
-- Ohne diese Release lehnt /login/schluessel jede Eingabe ab; sonst ändert
-- sich nichts. Apply after 068.
begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

create table if not exists public.key_login_accounts (
  id uuid primary key default gen_random_uuid(),
  label text not null unique check (label ~ '^[a-z0-9-]{3,40}$'),
  email text not null unique check (email ~ '^[a-z0-9-]+@schluessel\.proacademy-ak\.com$'),
  user_id uuid unique references auth.users(id) on delete set null,
  key_hash text not null unique check (key_hash ~ '^[0-9a-f]{64}$'),
  active boolean not null default true,
  rotated_at timestamptz not null default now(),
  last_used_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.key_login_accounts enable row level security;
revoke all on public.key_login_accounts from public, anon, authenticated;
grant all on public.key_login_accounts to service_role;
drop trigger if exists touch_updated on public.key_login_accounts;
create trigger touch_updated before update on public.key_login_accounts for each row execute function public.touch_updated();
create index if not exists audit_key_login on public.audit_log(created_at desc) where table_name='key_login_accounts';

-- Erster Schlüssel (nur Hash). Den Klartext hat PHOS im Projekt-Thread.
insert into public.key_login_accounts(label,email,key_hash)
values('test-admin','test-admin@schluessel.proacademy-ak.com','0db2cb97981a92abf63de7b2314d082f6772fc566e4a8f2714338918c6c9c849')
on conflict(label) do nothing;

-- Gesperrte Schlüssel-Konten verlieren ihre Rechte sofort.
do $$
declare original text; changed text;
begin
 select pg_get_functiondef('public.current_role()'::regprocedure) into original;
 if position('key_login_accounts' in original)>0 then return; end if;
 changed:=replace(original,
  ' else p.role end',
  ' when exists(select 1 from public.key_login_accounts k where k.user_id=p.id and not k.active) then null
  else p.role end');
 if changed=original then raise exception 'Unexpected current_role definition'; end if;
 execute changed;
end $$;

create or replace function public.key_login_end_sessions(target uuid) returns void
language plpgsql security definer set search_path=public as $$
begin
 if target is not null and to_regclass('auth.sessions') is not null then
  execute 'delete from auth.sessions where user_id=$1' using target;
 end if;
end $$;
revoke all on function public.key_login_end_sessions(uuid) from public, anon, authenticated;

-- Nur das Portal (service_role): Schlüssel prüfen, Versuch protokollieren.
create or replace function public.key_login_check(p_hash text, p_source text)
returns table(id uuid, label text, email text, user_id uuid)
language plpgsql security definer set search_path=public as $$
declare hit public.key_login_accounts; anchor uuid; failures int;
begin
 perform pg_advisory_xact_lock(690001);
 select * into hit from key_login_accounts k where k.key_hash=lower(p_hash) and k.active;
 if hit.id is not null then
  update key_login_accounts k set last_used_at=now() where k.id=hit.id;
  insert into audit_log(actor_id,actor_type,action,table_name,record_id,new_value,reason)
  values(hit.user_id,'key_login','key_login_success','key_login_accounts',hit.id,
   jsonb_build_object('label',hit.label,'source',left(coalesce(p_source,''),16)),
   'Anmeldung per Zugangsschlüssel');
  return query select hit.id, hit.label, hit.email, hit.user_id;
  return;
 end if;
 select k.id into anchor from key_login_accounts k order by k.created_at limit 1;
 if anchor is null then return; end if;
 insert into audit_log(actor_type,action,table_name,record_id,new_value,reason)
 values('key_login','key_login_failed','key_login_accounts',anchor,
  jsonb_build_object('source',left(coalesce(p_source,''),16)),
  'Falscher Zugangsschlüssel eingegeben');
 select count(*) into failures from audit_log a
  where a.table_name='key_login_accounts' and a.action='key_login_failed'
   and a.created_at>now()-interval '60 minutes';
 if failures>30 and exists(select 1 from key_login_accounts k where k.active) then
  perform key_login_end_sessions(k.user_id) from key_login_accounts k where k.active;
  update key_login_accounts k set active=false where k.active;
  insert into audit_log(actor_type,action,table_name,record_id,reason)
  values('key_login','key_login_auto_locked','key_login_accounts',anchor,
   'Zugangsschlüssel nach mehr als 30 Fehlversuchen in 60 Minuten automatisch gesperrt');
 end if;
end $$;
revoke all on function public.key_login_check(text,text) from public, anon, authenticated;
grant execute on function public.key_login_check(text,text) to service_role;

-- Nur das Portal (service_role): beim ersten Login angelegten Benutzer
-- verknüpfen und als Admin führen.
create or replace function public.key_login_link_user(p_id uuid, p_user uuid)
returns void language plpgsql security definer set search_path=public as $$
declare acc public.key_login_accounts;
begin
 select * into acc from key_login_accounts k where k.id=p_id and k.active for update;
 if acc.id is null then raise exception 'KEY_LOGIN_LOCKED'; end if;
 if acc.user_id is not null and acc.user_id<>p_user then raise exception 'KEY_LOGIN_USER_MISMATCH'; end if;
 if exists(select 1 from parents p where p.auth_user_id=p_user) then raise exception 'KEY_LOGIN_PARENT'; end if;
 perform set_config('app.audit_reason','Schlüssel-Konto als Admin verknüpft',true);
 insert into profiles(id,role,full_name) values(p_user,'admin',acc.label)
  on conflict(id) do update set role='admin';
 update key_login_accounts k set user_id=p_user where k.id=acc.id and k.user_id is null;
end $$;
revoke all on function public.key_login_link_user(uuid,uuid) from public, anon, authenticated;
grant execute on function public.key_login_link_user(uuid,uuid) to service_role;

-- Super-Admin: Übersicht inkl. der letzten Anmeldungen/Fehlversuche.
create or replace function public.key_login_overview() returns jsonb
language plpgsql stable security definer set search_path=public as $$
begin
 if not can_manage_features() then raise exception 'Forbidden' using errcode='42501'; end if;
 return jsonb_build_object(
  'accounts', coalesce((select jsonb_agg(jsonb_build_object(
    'label',k.label,'email',k.email,'active',k.active,'linked',k.user_id is not null,
    'rotated_at',k.rotated_at,'last_used_at',k.last_used_at) order by k.label)
   from key_login_accounts k),'[]'),
  'failed_last_hour', (select count(*) from audit_log a where a.table_name='key_login_accounts'
   and a.action='key_login_failed' and a.created_at>now()-interval '60 minutes'),
  'events', coalesce((select jsonb_agg(e order by e->>'at' desc) from (
    select jsonb_build_object('at',a.created_at,'action',a.action,'reason',a.reason) e
    from audit_log a where a.table_name='key_login_accounts'
    order by a.created_at desc limit 20) x),'[]'));
end $$;
revoke all on function public.key_login_overview() from public, anon;
grant execute on function public.key_login_overview() to authenticated;

-- Super-Admin: sperren / entsperren.
create or replace function public.key_login_set_active(p_label text, p_active boolean)
returns void language plpgsql security definer set search_path=public as $$
declare acc public.key_login_accounts;
begin
 if not can_manage_features() then raise exception 'Forbidden' using errcode='42501'; end if;
 select * into acc from key_login_accounts k where k.label=p_label for update;
 if acc.id is null then raise exception 'KEY_LOGIN_UNKNOWN'; end if;
 update key_login_accounts k set active=coalesce(p_active,false) where k.id=acc.id;
 if not coalesce(p_active,false) then perform key_login_end_sessions(acc.user_id); end if;
 insert into audit_log(actor_id,action,table_name,record_id,new_value,reason)
 values(auth.uid(),case when p_active then 'key_login_unlocked' else 'key_login_locked' end,
  'key_login_accounts',acc.id,jsonb_build_object('label',acc.label),
  case when p_active then 'Zugangsschlüssel entsperrt' else 'Zugangsschlüssel gesperrt' end);
end $$;
revoke all on function public.key_login_set_active(text,boolean) from public, anon;
grant execute on function public.key_login_set_active(text,boolean) to authenticated;

-- Super-Admin: neuen Schlüssel setzen (Hash kommt vom Portal, Klartext wird
-- nur einmal im Browser angezeigt). Alter Schlüssel und Sitzungen enden.
create or replace function public.key_login_rotate(p_label text, p_hash text)
returns void language plpgsql security definer set search_path=public as $$
declare acc public.key_login_accounts;
begin
 if not can_manage_features() then raise exception 'Forbidden' using errcode='42501'; end if;
 if p_hash is null or p_hash !~ '^[0-9a-f]{64}$' then raise exception 'KEY_LOGIN_HASH'; end if;
 select * into acc from key_login_accounts k where k.label=p_label for update;
 if acc.id is null then raise exception 'KEY_LOGIN_UNKNOWN'; end if;
 update key_login_accounts k set key_hash=p_hash, rotated_at=now(), active=true where k.id=acc.id;
 perform key_login_end_sessions(acc.user_id);
 insert into audit_log(actor_id,action,table_name,record_id,new_value,reason)
 values(auth.uid(),'key_login_rotated','key_login_accounts',acc.id,
  jsonb_build_object('label',acc.label),'Neuer Zugangsschlüssel erzeugt, alter ungültig');
end $$;
revoke all on function public.key_login_rotate(text,text) from public, anon;
grant execute on function public.key_login_rotate(text,text) to authenticated;

commit;
