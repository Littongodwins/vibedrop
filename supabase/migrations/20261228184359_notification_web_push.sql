begin;
create extension if not exists pg_net;
create extension if not exists pg_cron;
-- This token only authorizes the restricted push worker, not database access.
do $$ begin
 if not exists(select 1 from vault.decrypted_secrets where name='vibedrop_push_dispatch') then
  perform vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'vibedrop_push_dispatch');
 end if;
end $$;
create table public.push_subscriptions(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
 endpoint text not null unique check(length(endpoint)<=2048 and endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com)/'),
 p256dh text not null check(p256dh ~ '^[A-Za-z0-9_-]{87}$'),
 auth text not null check(auth ~ '^[A-Za-z0-9_-]{22}$'),
 created_at timestamptz not null default now()
);
create index push_subscriptions_user on public.push_subscriptions(user_id);
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from public,anon,authenticated;
grant select,delete on public.push_subscriptions to authenticated;
grant insert(endpoint,p256dh,auth),update(p256dh,auth) on public.push_subscriptions to authenticated;
create policy push_device_read on public.push_subscriptions for select to authenticated using (private.is_beta() and user_id=auth.uid());
create policy push_device_insert on public.push_subscriptions for insert to authenticated with check (private.is_beta() and user_id=auth.uid());
create policy push_device_update on public.push_subscriptions for update to authenticated using (private.is_beta() and user_id=auth.uid()) with check (private.is_beta() and user_id=auth.uid());
create policy push_device_remove on public.push_subscriptions for delete to authenticated using (user_id=auth.uid());
create table private.push_jobs(
 id uuid primary key default gen_random_uuid(),
 notification_id uuid not null references public.notifications(id) on delete cascade,
 subscription_id uuid not null references public.push_subscriptions(id) on delete cascade,
 attempts integer not null default 0,
 available_at timestamptz not null default now(),
 unique(notification_id,subscription_id)
);
revoke all on private.push_jobs from public,anon,authenticated;
create index push_jobs_pending on private.push_jobs(available_at);
create function public.push_public_key() returns text language sql stable security definer set search_path='' as $$
 select case when private.is_beta() then (select decrypted_secret from vault.decrypted_secrets where name='vibedrop_vapid_public') else null end
$$;
revoke all on function public.push_public_key() from public,anon;
grant execute on function public.push_public_key() to authenticated;
create function public.push_worker_keys() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_object_agg(name,decrypted_secret),'{}'::jsonb)
 from vault.decrypted_secrets where name in ('vibedrop_push_dispatch','vibedrop_vapid_public','vibedrop_vapid_private')
$$;
revoke all on function public.push_worker_keys() from public,anon,authenticated;
grant execute on function public.push_worker_keys() to service_role;
create function public.push_worker_initialize(pub text,priv text) returns void language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(8245967);
 if not exists(select 1 from vault.decrypted_secrets where name='vibedrop_vapid_public') then
  perform vault.create_secret(pub,'vibedrop_vapid_public');
  perform vault.create_secret(priv,'vibedrop_vapid_private');
 end if;
end $$;
revoke all on function public.push_worker_initialize(text,text) from public,anon,authenticated;
grant execute on function public.push_worker_initialize(text,text) to service_role;
create function public.push_worker_claim() returns table(job_id uuid,notification_id uuid,endpoint text,p256dh text,auth text,kind text)
language plpgsql security definer set search_path='' as $$
begin
 delete from private.push_jobs j using public.notifications n where j.notification_id=n.id
 and (j.attempts>=5 or n.created_at<now()-interval '1 day' or not private.notification_visible(n.recipient,n.actor,n.kind));
 return query with claimed as (
  select j.id from private.push_jobs j where j.available_at<=now() order by j.available_at limit 30 for update skip locked
 ), leased as (
  update private.push_jobs j set attempts=j.attempts+1,available_at=now()+interval '2 minutes' from claimed c where j.id=c.id returning j.*
 )
 select l.id,n.id,s.endpoint,s.p256dh,s.auth,n.kind from leased l
 join public.notifications n on n.id=l.notification_id
 join public.push_subscriptions s on s.id=l.subscription_id
 where s.user_id=n.recipient;
end $$;
revoke all on function public.push_worker_claim() from public,anon,authenticated;
grant execute on function public.push_worker_claim() to service_role;
create function public.push_worker_finish(job uuid,outcome text) returns void language plpgsql security definer set search_path='' as $$
begin
 if outcome='expired' then
  delete from public.push_subscriptions where id=(select subscription_id from private.push_jobs where id=job);
 elsif outcome in ('sent','invalid') then
  delete from private.push_jobs where id=job;
 elsif outcome='retry' then
  update private.push_jobs set available_at=now()+interval '1 minute' * least(attempts,5) where id=job;
 end if;
end $$;
revoke all on function public.push_worker_finish(uuid,text) from public,anon,authenticated;
grant execute on function public.push_worker_finish(uuid,text) to service_role;
create function private.push_kick() returns void language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from private.push_jobs where available_at<=now()) or not exists(select 1 from vault.decrypted_secrets where name='vibedrop_vapid_public') then
  perform net.http_post(url:='https://fveexahqqidtlowgvoba.supabase.co/functions/v1/vibedrop-push',
    headers:=jsonb_build_object('Content-Type','application/json','x-vibedrop-dispatch',(select decrypted_secret from vault.decrypted_secrets where name='vibedrop_push_dispatch')),
    body:='{}'::jsonb,timeout_milliseconds:=10000);
 end if;
exception when others then
 -- Durable jobs remain queued when the network worker cannot be reached.
 null;
end $$;
revoke all on function private.push_kick() from public,anon,authenticated;
create function private.enqueue_push() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into private.push_jobs(notification_id,subscription_id)
 select new.id,id from public.push_subscriptions where user_id=new.recipient on conflict do nothing;
 if found then perform private.push_kick(); end if;
 return null;
end $$;
revoke all on function private.enqueue_push() from public,anon,authenticated;
create trigger notification_push after insert on public.notifications for each row execute function private.enqueue_push();
select cron.schedule('vibedrop-push-retry','* * * * *','select private.push_kick();');
commit;
