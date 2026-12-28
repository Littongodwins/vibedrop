begin;
-- Durable per-user, content-free invalidation stream. Only the matching beta account reads it.
create table public.live_updates (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  revision bigint not null default 1,
  kind text not null,
  updated_at timestamptz not null default now()
);
alter table public.live_updates enable row level security;
revoke all on public.live_updates from public,anon,authenticated;
grant select on public.live_updates to authenticated;
create policy live_updates_own on public.live_updates for select to authenticated using (
 private.is_beta() and user_id=(select auth.uid())
);
alter publication supabase_realtime add table public.live_updates;
drop policy vibedrop_receive_own_updates on realtime.messages;
create or replace function private.vibedrop_notify() returns trigger language plpgsql security definer set search_path='' as $$
declare rowdata jsonb; first_user uuid; second_user uuid;
begin
 rowdata:=case when TG_OP='DELETE' then to_jsonb(OLD) else to_jsonb(NEW) end;
 if TG_TABLE_NAME='messages' then
   first_user:=(rowdata->>'sender')::uuid; second_user:=(rowdata->>'recipient')::uuid;
 elsif TG_TABLE_NAME='connections' then
   first_user:=(rowdata->>'requester')::uuid; second_user:=(rowdata->>'recipient')::uuid;
 elsif TG_TABLE_NAME='resonances' then
   first_user:=(rowdata->>'sender')::uuid;
   select owner into second_user from public.moments where id=(rowdata->>'moment_id')::uuid;
 elsif TG_TABLE_NAME='carries' then
   first_user:=(rowdata->>'holder')::uuid;
   select owner into second_user from public.moments where id=(rowdata->>'root_id')::uuid;
 elsif TG_TABLE_NAME='blocks' then
   first_user:=(rowdata->>'blocker')::uuid; second_user:=(rowdata->>'blocked')::uuid;
 end if;
 insert into public.live_updates(user_id,kind)
 select id,TG_TABLE_NAME from public.profiles where id in (first_user,second_user) order by id
 on conflict(user_id) do update set revision=live_updates.revision+1, kind=excluded.kind, updated_at=now();
 return null;
end $$;
revoke all on function private.vibedrop_notify() from public,anon,authenticated;
commit;
