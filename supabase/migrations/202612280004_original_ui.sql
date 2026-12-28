begin;
alter table public.moments add column need text not null default '' check(char_length(need)<=120);
alter table public.moments drop constraint moments_audience_check;
alter table public.moments add constraint moments_audience_check check(audience in ('private','connections','beta'));
create or replace function private.can_read_moment(target uuid) returns boolean language sql stable security definer set search_path='' as $$
select exists(select 1 from public.moments m join public.profiles p on p.id=m.owner where m.id=target and private.can_see_user(m.owner) and (m.owner=auth.uid() or (m.audience='beta' and p.discoverable) or (m.audience='connections' and private.connected(m.owner))))$$;
drop policy resonance_insert on public.resonances;
create policy resonance_insert on public.resonances for insert to authenticated with check(private.can_read_moment(moment_id) and sender=auth.uid() and exists(select 1 from public.moments m where m.id=moment_id and m.owner<>auth.uid() and m.audience<>'private'));
create function private.has_connection_request(target uuid) returns boolean language sql stable security definer set search_path='' as $$
select private.can_see_user(target) and exists(select 1 from public.connections where (requester=auth.uid() and recipient=target) or (recipient=auth.uid() and requester=target))$$;
revoke all on function private.has_connection_request(uuid) from public,anon;
grant execute on function private.has_connection_request(uuid) to authenticated;
drop policy profiles_read on public.profiles;
create policy profiles_read on public.profiles for select to authenticated using(private.can_see_user(id) and (id=auth.uid() or discoverable or private.has_connection_request(id)));
create table public.fusion_invites(
 id uuid primary key default gen_random_uuid(), sender uuid not null default auth.uid() references public.profiles(id) on delete cascade,recipient uuid not null references public.profiles(id) on delete cascade,body text not null check(char_length(trim(body)) between 1 and 1000), accepted boolean not null default false,created_at timestamptz not null default now(),check(sender<>recipient)
);
alter table public.fusion_invites enable row level security;
revoke all on public.fusion_invites from public,anon,authenticated;
grant select,insert,delete on public.fusion_invites to authenticated;
grant update(accepted) on public.fusion_invites to authenticated;
create policy fusion_read on public.fusion_invites for select to authenticated using((sender=auth.uid() and private.connected(recipient)) or (recipient=auth.uid() and private.connected(sender)));
create policy fusion_send on public.fusion_invites for insert to authenticated with check(sender=auth.uid() and private.connected(recipient) and not accepted);
create policy fusion_accept on public.fusion_invites for update to authenticated using(recipient=auth.uid() and private.connected(sender)) with check(recipient=auth.uid() and private.connected(sender) and accepted);
create policy fusion_remove on public.fusion_invites for delete to authenticated using(private.is_beta() and (sender=auth.uid() or recipient=auth.uid()));
create index fusion_sender_idx on public.fusion_invites(sender);
create index fusion_recipient_idx on public.fusion_invites(recipient);
commit;