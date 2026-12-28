begin;
create or replace function public.push_worker_authorize(nonce text) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce($1=encode(extensions.hmac(floor(extract(epoch from now())/60)::text,decrypted_secret,'sha256'),'hex')
 or $1=encode(extensions.hmac((floor(extract(epoch from now())/60)-1)::text,decrypted_secret,'sha256'),'hex'),false)
 from vault.decrypted_secrets where name='vibedrop_push_dispatch'
$$;
revoke all on function public.push_worker_authorize(text) from public,anon,authenticated;
grant execute on function public.push_worker_authorize(text) to service_role;
create or replace function private.push_kick() returns void language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from private.push_jobs where available_at<=now()) or not exists(select 1 from public.push_config) then
  perform net.http_post(url:='https://fveexahqqidtlowgvoba.supabase.co/functions/v1/vibedrop-push',
    headers:=jsonb_build_object('Content-Type','application/json','x-vibedrop-dispatch',(select encode(extensions.hmac(floor(extract(epoch from now())/60)::text,decrypted_secret,'sha256'),'hex') from vault.decrypted_secrets where name='vibedrop_push_dispatch')),
    body:='{}'::jsonb,timeout_milliseconds:=10000);
 end if;
exception when others then null;
end $$;
create or replace function public.push_worker_keys() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_object_agg(name,decrypted_secret),'{}'::jsonb) from vault.decrypted_secrets where name in ('vibedrop_vapid_public','vibedrop_vapid_private')
$$;
commit;