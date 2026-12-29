alter table public.profiles add column launch_discoverable boolean not null default false;
grant update(launch_discoverable) on public.profiles to authenticated;
create function private.launch_discovery_allowed(target uuid) returns boolean language sql stable security definer set search_path='' as $$
 select private.can_see_user(target) and exists(select 1 from public.profiles p where p.id=target and p.discoverable and (p.launch_discoverable or private.connected(target)))
$$;
revoke all on function private.launch_discovery_allowed(uuid) from public,anon,authenticated;
grant execute on function private.launch_discovery_allowed(uuid) to authenticated;
alter policy profiles_read on public.profiles using(private.can_see_user(id) and (id=(select auth.uid()) or private.launch_discovery_allowed(id) or private.has_connection_request(id)));
create or replace function private.can_read_moment(target uuid) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.moments m where m.id=target and private.can_see_user(m.owner) and
 (m.owner=(select auth.uid()) or (m.audience='beta' and private.launch_discovery_allowed(m.owner)) or (m.audience='connections' and private.connected(m.owner))))
$$;