begin;
revoke all on schema net from public,anon,authenticated;
revoke all on all tables in schema net from public,anon,authenticated;
revoke execute on all functions in schema net from public,anon,authenticated;
-- Rotate the narrow dispatch token after locking down the asynchronous request queue.
do $$ declare secret_id uuid; begin
 select id into secret_id from vault.decrypted_secrets where name='vibedrop_push_dispatch';
 perform vault.update_secret(secret_id,encode(extensions.gen_random_bytes(32),'hex'));
end $$;
create table public.push_config(id boolean primary key default true check(id),public_key text not null);
alter table public.push_config enable row level security;
revoke all on public.push_config from public,anon,authenticated;
grant select on public.push_config to authenticated;
create policy push_config_read on public.push_config for select to authenticated using (private.is_beta());
insert into public.push_config(public_key) select decrypted_secret from vault.decrypted_secrets where name='vibedrop_vapid_public';
create or replace function public.push_worker_initialize(pub text,priv text) returns void language plpgsql security definer set search_path='' as $$
begin
 perform pg_advisory_xact_lock(8245967);
 if not exists(select 1 from vault.decrypted_secrets where name='vibedrop_vapid_public') then
  perform vault.create_secret(pub,'vibedrop_vapid_public');
  perform vault.create_secret(priv,'vibedrop_vapid_private');
 end if;
 insert into public.push_config(public_key) select decrypted_secret from vault.decrypted_secrets where name='vibedrop_vapid_public' on conflict(id) do nothing;
end $$;
create or replace function public.push_public_key() returns text language sql stable security invoker set search_path='' as $$
 select public_key from public.push_config where id=true
$$;
commit;