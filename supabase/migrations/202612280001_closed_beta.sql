-- VibeDrop closed beta. Apply only to a dedicated, empty Supabase project.
begin;
create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to authenticated;

create table private.beta_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  added_at timestamptz not null default now()
);
revoke all on private.beta_members from public,anon,authenticated;
alter table private.beta_members enable row level security;
create function private.is_beta() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from private.beta_members where user_id = auth.uid())
$$;
revoke all on function private.is_beta() from public;
grant execute on function private.is_beta() to authenticated;

create table public.profiles (
  id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  display_name text not null check(char_length(trim(display_name)) between 1 and 50),
  discoverable boolean not null default false,
  created_at timestamptz not null default now()
);
create table public.blocks (
  blocker uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  blocked uuid not null references public.profiles(id) on delete cascade,
  primary key(blocker,blocked), check(blocker <> blocked)
);
create function private.can_see_user(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.is_beta() and exists(select 1 from private.beta_members where user_id=target)
  and not exists(select 1 from public.blocks where
    (blocker=auth.uid() and blocked=target) or (blocker=target and blocked=auth.uid()))
$$;
revoke all on function private.can_see_user(uuid) from public;
grant execute on function private.can_see_user(uuid) to authenticated;

create table public.moments (
  id uuid primary key default gen_random_uuid(),
  owner uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  mood text not null check(mood in ('peaceful','happy','dreamy','energetic','chill','intense','lonely','overwhelmed','love','heartbroken','grateful','unsure')),
  intensity smallint not null check(intensity between 0 and 100),
  body text not null default '' check(char_length(body)<=2000),
  audience text not null default 'private' check(audience in ('private','beta')),
  allow_carry boolean not null default false,
  rank_opt_in boolean not null default false,
  media_path text unique,
  media_kind text check(media_kind in ('photo','audio','video','music')),
  created_at timestamptz not null default now(),
  check((media_path is null) = (media_kind is null)),
  check(media_path is null or media_path like owner::text || '/' || id::text || '/%'),
  check(not rank_opt_in or (allow_carry and audience='beta')),
  check(not allow_carry or audience='beta')
);
create index moments_owner_time on public.moments(owner,created_at desc);
create function private.can_read_moment(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists(select 1 from public.moments m join public.profiles p on p.id=m.owner
    where m.id=target and private.can_see_user(m.owner)
      and (m.owner=auth.uid() or (m.audience='beta' and p.discoverable)))
$$;
revoke all on function private.can_read_moment(uuid) from public;
grant execute on function private.can_read_moment(uuid) to authenticated;

create table public.resonances (
  moment_id uuid not null references public.moments(id) on delete cascade,
  sender uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  kind text not null check(kind in ('here','understand','warmth','celebrate','experience','presence')),
  note text not null default '' check(char_length(note)<=500),
  created_at timestamptz not null default now(),
  primary key(moment_id,sender)
);
create table public.carries (
  id uuid primary key default gen_random_uuid(),
  root_id uuid not null references public.moments(id) on delete cascade,
  parent_id uuid references public.carries(id) on delete cascade,
  holder uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique(root_id,holder)
);
create index carries_root on public.carries(root_id);
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  moment_id uuid not null references public.moments(id) on delete cascade,
  reason text not null check(char_length(trim(reason)) between 1 and 500),
  created_at timestamptz not null default now()
);
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  sender uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  recipient uuid not null references public.profiles(id) on delete cascade,
  body text not null check(char_length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now(),
  check(sender<>recipient)
);
create index messages_recipient on public.messages(recipient,created_at);
create index messages_sender on public.messages(sender,created_at);

-- Mutual consent before messaging. Only recipient may accept via RPC.
create table public.connections (
  requester uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  recipient uuid not null references public.profiles(id) on delete cascade,
  accepted boolean not null default false,
  created_at timestamptz not null default now(),
  primary key(requester,recipient), check(requester<>recipient)
);
create function private.connected(target uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.can_see_user(target) and exists(select 1 from public.connections
    where accepted and ((requester=auth.uid() and recipient=target) or (recipient=auth.uid() and requester=target)))
$$;
revoke all on function private.connected(uuid) from public;
grant execute on function private.connected(uuid) to authenticated;

alter table public.profiles enable row level security;
alter table public.blocks enable row level security;
alter table public.moments enable row level security;
alter table public.resonances enable row level security;
alter table public.carries enable row level security;
alter table public.reports enable row level security;
alter table public.messages enable row level security;
alter table public.connections enable row level security;
revoke all on public.profiles,public.blocks,public.moments,public.resonances,public.carries,public.reports,public.messages,public.connections from public,anon,authenticated;
grant select,insert on public.profiles to authenticated;
grant update(display_name,discoverable) on public.profiles to authenticated;
grant select,insert,delete on public.blocks to authenticated;
grant select,insert,delete on public.moments to authenticated;
grant update(audience,allow_carry,rank_opt_in,body) on public.moments to authenticated;
grant select,insert,delete on public.resonances to authenticated;
grant select on public.carries to authenticated;
grant delete on public.carries to authenticated;
grant insert on public.reports to authenticated;
grant select,insert on public.messages to authenticated;
grant select,insert,delete on public.connections to authenticated;

create policy profiles_read on public.profiles for select to authenticated using
 (private.can_see_user(id) and (id=auth.uid() or discoverable or private.connected(id)));
create policy profiles_create on public.profiles for insert to authenticated with check(private.is_beta() and id=auth.uid());
create policy profiles_edit on public.profiles for update to authenticated using(private.is_beta() and id=auth.uid()) with check(id=auth.uid());
create policy blocks_own on public.blocks for all to authenticated using(private.is_beta() and blocker=auth.uid()) with check(private.is_beta() and blocker=auth.uid());
create policy moments_read on public.moments for select to authenticated using(private.can_read_moment(id));
create policy moments_create on public.moments for insert to authenticated with check(private.is_beta() and owner=auth.uid());
create policy moments_update on public.moments for update to authenticated using(private.is_beta() and owner=auth.uid()) with check(owner=auth.uid());
create policy moments_delete on public.moments for delete to authenticated using(private.is_beta() and owner=auth.uid());
create policy resonance_read on public.resonances for select to authenticated using(private.can_read_moment(moment_id) and (sender=auth.uid() or private.can_see_user(sender))
 and (sender=auth.uid() or exists(select 1 from public.moments m where m.id=moment_id and m.owner=auth.uid())));
create policy resonance_insert on public.resonances for insert to authenticated with check(private.can_read_moment(moment_id) and sender=auth.uid()
 and exists(select 1 from public.moments m where m.id=moment_id and m.owner<>auth.uid() and m.audience='beta'));
create policy resonance_delete on public.resonances for delete to authenticated using(private.is_beta() and sender=auth.uid());
create policy carries_read on public.carries for select to authenticated using(private.can_read_moment(root_id) and private.can_see_user(holder)
 and exists(select 1 from public.moments m where m.id=root_id and m.allow_carry));
create policy carries_delete on public.carries for delete to authenticated using(private.is_beta() and holder=auth.uid());
create policy reports_insert on public.reports for insert to authenticated with check(private.can_read_moment(moment_id) and reporter=auth.uid());
create policy connections_read on public.connections for select to authenticated using(private.is_beta() and (requester=auth.uid() or recipient=auth.uid()));
create policy connections_insert on public.connections for insert to authenticated with check(requester=auth.uid() and not accepted and private.can_see_user(recipient)
 and exists(select 1 from public.profiles p where p.id=recipient and p.discoverable));
create policy connections_delete on public.connections for delete to authenticated using(private.is_beta() and (requester=auth.uid() or recipient=auth.uid()));
create policy messages_read on public.messages for select to authenticated using(
 (sender=auth.uid() and private.connected(recipient)) or (recipient=auth.uid() and private.connected(sender)));
create policy messages_send on public.messages for insert to authenticated with check(sender=auth.uid() and private.connected(recipient));

create function private.accept_connection(from_user uuid) returns void language plpgsql security definer set search_path='' as $$
begin
 if not private.can_see_user(from_user) then raise exception 'Not available'; end if;
 update public.connections set accepted=true where requester=from_user and recipient=auth.uid() and not accepted;
 if not found then raise exception 'No pending connection'; end if;
end $$;
revoke all on function private.accept_connection(uuid) from public;
grant execute on function private.accept_connection(uuid) to authenticated;

create function private.carry_moment(root uuid, via uuid default null) returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid; original uuid; parent_holder uuid;
begin
 select owner into original from public.moments where id=root and allow_carry and audience='beta' for update;
 if not found or original=auth.uid() or not private.can_read_moment(root) then raise exception 'Moment cannot be carried'; end if;
 if via is not null then
   select holder into parent_holder from public.carries where id=via and root_id=root;
   if not found or not private.can_see_user(parent_holder) then raise exception 'Invalid relay'; end if;
 end if;
 insert into public.carries(root_id,parent_id,holder) values(root,via,auth.uid()) returning id into result;
 return result;
end $$;
revoke all on function private.carry_moment(uuid,uuid) from public;
grant execute on function private.carry_moment(uuid,uuid) to authenticated;

create function private.revoke_carries() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if not new.allow_carry or new.audience='private' then delete from public.carries where root_id=new.id; end if;
 return new;
end $$;
create trigger moment_boundaries after update of audience,allow_carry on public.moments
for each row execute function private.revoke_carries();

-- Count only eligible, visible roots and visible unique carriers; personal intensity is never used.
create view public.reach_board with (security_invoker=true) as
 select m.owner, count(c.id)::integer as visible_carries, count(distinct m.id)::integer as eligible_moments
 from public.moments m left join public.carries c on c.root_id=m.id
 where m.rank_opt_in and m.allow_carry and m.audience='beta' group by m.owner;
revoke all on public.reach_board from public,anon,authenticated;
grant select on public.reach_board to authenticated;

-- Private storage; no public bucket or anonymous reads.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('ring-media','ring-media',false,15728640,array['image/jpeg','image/png','image/webp','video/mp4','video/webm','audio/mpeg','audio/mp4','audio/webm','audio/ogg','audio/wav']);
create policy media_upload on storage.objects for insert to authenticated with check(
 bucket_id='ring-media' and private.is_beta() and (storage.foldername(name))[1]=auth.uid()::text);
create policy media_read on storage.objects for select to authenticated using(
 bucket_id='ring-media' and private.is_beta() and
 ((storage.foldername(name))[1]=auth.uid()::text or exists(select 1 from public.moments m where m.media_path=name and private.can_read_moment(m.id))));
create policy media_delete on storage.objects for delete to authenticated using(
 bucket_id='ring-media' and private.is_beta() and (storage.foldername(name))[1]=auth.uid()::text);
revoke all on function private.revoke_carries() from public,anon,authenticated;
create function public.accept_connection(from_user uuid) returns void language sql security invoker set search_path='' as $$select private.accept_connection(from_user)$$;
create function public.carry_moment(root uuid, via uuid default null) returns uuid language sql security invoker set search_path='' as $$select private.carry_moment(root,via)$$;
revoke all on function public.accept_connection(uuid),public.carry_moment(uuid,uuid) from public,anon;
grant execute on function public.accept_connection(uuid),public.carry_moment(uuid,uuid) to authenticated;
create index blocks_blocked_idx on public.blocks(blocked);
create index carries_holder_idx on public.carries(holder);
create index carries_parent_idx on public.carries(parent_id);
create index resonance_sender_idx on public.resonances(sender);
create index connections_recipient_idx on public.connections(recipient);
create index reports_reporter_idx on public.reports(reporter);
create index reports_moment_idx on public.reports(moment_id);
commit;
