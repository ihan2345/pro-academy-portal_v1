-- Release 068: Eine E-Mail = ein Elternprofil.
--
-- 1. Stripe-Zuordnung (link_stripe_family) sucht das Elternprofil nur noch
--    über die E-Mail. Bisher mussten E-Mail UND Name passen. Stand in Stripe
--    ein anderer Name (z. B. „Lejs Masic“ statt „Ermin Masic“), entstand ein
--    zweites Profil mit derselben E-Mail. Der Login kann aber nur an einem
--    Profil hängen, Kinder am anderen Profil waren für die Eltern unsichtbar.
--    Neu: gleiche E-Mail → dasselbe Profil, auch bei anderem Namen. Gibt es
--    schon mehrere Profile mit dieser E-Mail, bricht die Zuordnung ab und
--    verlangt die Eltern-ID (wie bisher, nichts wird geraten).
--
-- 2. merge_parent_profiles(keep, drop): führt zwei Profile mit derselben
--    E-Mail zusammen (nur Super-Admins). Kinder, Stripe-Kunden, Abos,
--    Camp-Buchungen, Probetraining und alle weiteren Verweise wandern zum
--    behaltenen Profil, der Login ebenfalls (falls nur das andere einen hat).
--    Das andere Profil wird archiviert, nicht gelöscht. Haben beide einen
--    Login, wird abgebrochen. Alles in einer Transaktion.
--
-- Apply after 067. Mehrfaches Ausführen ist harmlos.

begin;
set local lock_timeout='5s';
set local statement_timeout='60s';

create or replace function public.link_stripe_family(input jsonb) returns uuid language plpgsql security definer set search_path=public as $$
declare parent public.parents; sub public.subscriptions; candidates uuid[]; email_key text; name_key text;
begin
 email_key:=lower(btrim(input->>'email'));
 name_key:=public.family_name_key(input->>'parent_name');
 if coalesce(email_key,'')='' or coalesce(name_key,'')='' then raise exception 'Name und E-Mail erforderlich'; end if;
 -- Serialize sibling imports even when their Stripe customer IDs differ.
 perform pg_advisory_xact_lock(hashtext('family:'||email_key));
 perform pg_advisory_xact_lock(hashtext(input->>'customer_id'));
 if nullif(input->>'parent_id','') is not null then
  select * into parent from public.parents where id=(input->>'parent_id')::uuid for update;
  if not found or parent.archived_at is not null then raise exception 'Elternkonto nicht gefunden oder archiviert'; end if;
  if lower(btrim(parent.contact_email))<>email_key then
   raise exception 'Die E-Mail muss zum bestehenden Elternkonto passen';
  end if;
 else
  -- E-Mail hat Vorrang: ein abweichender Name in Stripe legt kein zweites Profil an.
  select array_agg(id) into candidates from public.parents
   where lower(btrim(contact_email))=email_key and archived_at is null;
  if cardinality(candidates)>1 then raise exception 'Mehrere Elternkonten mit dieser E-Mail; bestehende Eltern-ID auswählen oder Profile zusammenführen'; end if;
  if cardinality(candidates)=1 then
   select * into parent from public.parents where id=candidates[1] for update;
  else
   insert into public.parents(full_name,contact_email,stripe_customer_id,notifications_held)
    values(btrim(input->>'parent_name'),email_key,input->>'customer_id',true) returning * into parent;
  end if;
 end if;
 select * into sub from public.subscriptions where stripe_subscription_id=input->>'subscription_id'
  and stripe_customer_id=input->>'customer_id' for update;
 if not found then raise exception 'Abonnement nicht synchronisiert'; end if;
 if sub.parent_id is not null and sub.parent_id<>parent.id then raise exception 'Abonnement bereits einem anderen Elternkonto zugeordnet'; end if;
 if not exists(select 1 from public.players where id=(input->>'player_id')::uuid and archived_at is null) then
  raise exception 'Aktives Kind nicht gefunden';
 end if;
 if exists(select 1 from public.subscription_players where subscription_id=sub.id and stripe_item_id=input->>'item_id' and player_id<>(input->>'player_id')::uuid) then
  raise exception 'Abonnement-Item bereits einem anderen Kind zugeordnet';
 end if;
 update public.parents set notifications_held=true,stripe_customer_id=coalesce(stripe_customer_id,input->>'customer_id') where id=parent.id;
 insert into public.parent_stripe_customers(parent_id,stripe_customer_id) values(parent.id,input->>'customer_id') on conflict do nothing;
 insert into public.parent_players(parent_id,player_id) values(parent.id,(input->>'player_id')::uuid) on conflict do nothing;
 insert into public.subscription_players(subscription_id,stripe_item_id,player_id) values(sub.id,input->>'item_id',(input->>'player_id')::uuid) on conflict do nothing;
 update public.subscriptions set parent_id=parent.id where id=sub.id;
 insert into public.audit_log(actor_id,actor_type,action,table_name,record_id,new_value)
  values((input->>'actor_id')::uuid,'user','STRIPE_LINK','parents',parent.id,input-'token');
 perform public.queue_parent_invitation(jsonb_build_object('parent_id',parent.id,'actor_id',input->>'actor_id'));
 return parent.id;
end $$;

create or replace function public.merge_parent_profiles(keep_id uuid, drop_id uuid) returns jsonb
language plpgsql security definer set search_path=public as $$
declare
 keep public.parents; gone public.parents; fk record; moved int; summary jsonb:='{}'::jsonb;
 skipped text[]:='{}'; kids text[]; customers text[];
begin
 if not public.can_manage_features() then raise exception 'Forbidden' using errcode='42501'; end if;
 if keep_id is null or drop_id is null or keep_id=drop_id then raise exception 'Bitte zwei verschiedene Elternprofile wählen'; end if;
 -- Feste Reihenfolge beim Sperren, damit parallele Aufrufe nicht verklemmen.
 perform 1 from public.parents where id in(keep_id,drop_id) order by id for update;
 select * into keep from public.parents where id=keep_id;
 select * into gone from public.parents where id=drop_id;
 if keep.id is null or gone.id is null or keep.archived_at is not null or gone.archived_at is not null then
  raise exception 'Elternprofil nicht gefunden oder bereits archiviert';
 end if;
 if lower(btrim(keep.contact_email))<>lower(btrim(gone.contact_email)) then
  raise exception 'Nur Profile mit derselben E-Mail können zusammengeführt werden';
 end if;
 if keep.auth_user_id is not null and gone.auth_user_id is not null then
  raise exception 'Beide Profile haben einen Login. Bitte zuerst klären, welcher Login bleibt.';
 end if;
 perform set_config('app.audit_reason','Elternprofile zusammengeführt (gleiche E-Mail)',true);

 -- Kinder: ein Kind hat genau ein Elternprofil (Trigger single_parent_assignment),
 -- daher erst lösen, dann neu verknüpfen.
 select coalesce(array_agg(player_id),'{}') into kids from public.parent_players where parent_id=drop_id;
 delete from public.parent_players where parent_id=drop_id;
 insert into public.parent_players(parent_id,player_id)
  select keep_id,k::uuid from unnest(kids) k on conflict do nothing;

 -- Stripe-Kunden: alle bleiben erhalten, jetzt am behaltenen Profil.
 select coalesce(array_agg(stripe_customer_id),'{}') into customers from public.parent_stripe_customers where parent_id=drop_id;
 delete from public.parent_stripe_customers where parent_id=drop_id;
 insert into public.parent_stripe_customers(parent_id,stripe_customer_id)
  select keep_id,c from unnest(customers) c on conflict do nothing;

 -- Alle übrigen Verweise auf das Profil (Abos, Camps, Probetraining, Shop, …)
 -- werden aus dem Katalog gelesen, damit keine Tabelle vergessen wird.
 -- Bei einem Konflikt (z. B. Einstellung je Profil existiert schon) bleiben
 -- diese Zeilen als Verlauf am archivierten Profil.
 for fk in
  select c.conrelid::regclass as tbl, a.attname as col
    from pg_constraint c
    join pg_attribute a on a.attrelid=c.conrelid and a.attnum=c.conkey[1]
   where c.contype='f' and c.confrelid='public.parents'::regclass
     and cardinality(c.conkey)=1
     and c.conrelid not in('public.parent_players'::regclass,'public.parent_stripe_customers'::regclass,'public.parents'::regclass)
 loop
  begin
   execute format('update %s set %I=$1 where %I=$2',fk.tbl,fk.col,fk.col) using keep_id,drop_id;
   get diagnostics moved=row_count;
   if moved>0 then summary:=summary||jsonb_build_object(fk.tbl::text||'.'||fk.col,moved); end if;
  exception when unique_violation or check_violation then
   skipped:=skipped||(fk.tbl::text||'.'||fk.col);
  end;
 end loop;

 -- Login und Stammdaten: fehlende Angaben vom anderen Profil übernehmen.
 update public.parents set auth_user_id=null,stripe_customer_id=null,archived_at=now() where id=drop_id;
 update public.parents set
   auth_user_id=coalesce(keep.auth_user_id,gone.auth_user_id),
   stripe_customer_id=coalesce(keep.stripe_customer_id,gone.stripe_customer_id),
   billing_email=coalesce(keep.billing_email,gone.billing_email),
   phone=coalesce(nullif(btrim(keep.phone),''),gone.phone),
   city=coalesce(nullif(btrim(keep.city),''),gone.city)
  where id=keep_id;

 insert into public.audit_log(actor_id,actor_type,action,table_name,record_id,old_value,new_value,reason)
  values(auth.uid(),'user','PARENT_MERGE','parents',keep_id,to_jsonb(gone),
   jsonb_build_object('kept',keep_id,'archived',drop_id,'children',to_jsonb(kids),'stripe_customers',to_jsonb(customers),'moved',summary,'skipped',to_jsonb(skipped)),
   'Elternprofile zusammengeführt (gleiche E-Mail)');
 return jsonb_build_object('kept',keep_id,'archived',drop_id,'children',cardinality(kids),
  'stripe_customers',cardinality(customers),'login_moved',keep.auth_user_id is null and gone.auth_user_id is not null,
  'moved',summary,'skipped',to_jsonb(skipped));
end $$;
revoke all on function public.merge_parent_profiles(uuid,uuid) from public,anon;
grant execute on function public.merge_parent_profiles(uuid,uuid) to authenticated;

commit;

-- Kontrolle danach (nur lesen): Profile, die sich noch eine E-Mail teilen.
-- select lower(btrim(contact_email)) email, count(*) from parents
--  where archived_at is null group by 1 having count(*)>1 order by 2 desc;
