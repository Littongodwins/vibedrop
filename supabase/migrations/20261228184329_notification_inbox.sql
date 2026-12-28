begin;
create table public.notifications (
 id uuid primary key default gen_random_uuid(),
 recipient uuid not null references public.profiles(id) on delete cascade,
 actor uuid not null references public.profiles(id) on delete cascade,
 actor_name text not null,
 kind text not null check(kind in ('message','ring_view','moment_view','resonance','carry','connection_request','connection_accepted','fusion_invite','fusion_accepted')),
 target uuid,
 event_key text not null unique,
 created_at timestamptz not null default now(),
 read_at timestamptz,
 check(recipient<>actor)
);
create index notifications_recipient_time on public.notifications(recipient,created_at desc);
alter table public.notifications enable row level security;
revoke all on public.notifications from public,anon,authenticated;
grant select,update(read_at) on public.notifications to authenticated;
grant select on public.notifications to service_role;
create function private.notification_visible(to_user uuid,from_user uuid,event_kind text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.beta_members where user_id=to_user)
 and exists(select 1 from private.beta_members where user_id=from_user)
 and not exists(select 1 from public.blocks where (blocker=to_user and blocked=from_user) or (blocker=from_user and blocked=to_user))
 and (event_kind not in ('ring_view','moment_view') or exists(select 1 from public.profiles where id=from_user and share_view_receipts))
$$;
revoke all on function private.notification_visible(uuid,uuid,text) from public,anon,authenticated;
create function private.can_read_notification(to_user uuid,from_user uuid,event_kind text) returns boolean
language sql stable security definer set search_path='' as $$
 select to_user=auth.uid() and private.notification_visible(to_user,from_user,event_kind)
$$;
revoke all on function private.can_read_notification(uuid,uuid,text) from public,anon;
grant execute on function private.can_read_notification(uuid,uuid,text) to authenticated;
create policy notifications_read on public.notifications for select to authenticated using (private.can_read_notification(recipient,actor,kind));
create policy notifications_mark on public.notifications for update to authenticated using (private.can_read_notification(recipient,actor,kind)) with check (private.can_read_notification(recipient,actor,kind));
create table public.ring_views(
 owner uuid not null references public.profiles(id) on delete cascade,
 viewer uuid not null default auth.uid() references public.profiles(id) on delete cascade,
 viewed_day date not null default ((now() at time zone 'UTC')::date),
 first_seen_at timestamptz not null default now(),
 primary key(owner,viewer,viewed_day),
 check(owner<>viewer)
);
alter table public.ring_views enable row level security;
revoke all on public.ring_views from public,anon,authenticated;
grant select,insert(owner) on public.ring_views to authenticated;
create policy ring_views_own on public.ring_views for select to authenticated using (private.is_beta() and viewer=auth.uid());
create policy ring_views_create on public.ring_views for insert to authenticated with check (
 private.is_beta() and viewer=auth.uid() and private.can_see_user(owner)
 and exists(select 1 from public.profiles p where p.id=owner and (p.discoverable or private.connected(owner)))
);
create function private.make_notification() returns trigger
language plpgsql security definer set search_path='' as $$
declare j jsonb:=to_jsonb(new); sender uuid; receiver uuid; target_id uuid; event_kind text; event_id text;
begin
 case tg_table_name
 when 'messages' then sender:=new.sender; receiver:=new.recipient; target_id:=new.id; event_kind:='message'; event_id:='message:'||new.id;
 when 'moment_views' then if not new.shared then return null; end if; sender:=new.viewer; target_id:=new.moment_id; select owner into receiver from public.moments where id=target_id; event_kind:='moment_view'; event_id:='view:'||target_id||':'||sender;
 when 'ring_views' then sender:=new.viewer; receiver:=new.owner; target_id:=new.owner; event_kind:='ring_view'; event_id:='ring:'||receiver||':'||sender||':'||new.viewed_day;
 when 'resonances' then sender:=new.sender; target_id:=new.moment_id; select owner into receiver from public.moments where id=target_id; event_kind:='resonance'; event_id:='resonance:'||target_id||':'||sender;
 when 'carries' then sender:=new.holder; target_id:=new.root_id; select owner into receiver from public.moments where id=target_id; event_kind:='carry'; event_id:='carry:'||target_id||':'||sender;
 when 'connections' then
  if tg_op='UPDATE' then if not new.accepted or old.accepted then return null; end if; sender:=new.recipient;receiver:=new.requester;event_kind:='connection_accepted';
  else if new.accepted then return null; end if; sender:=new.requester;receiver:=new.recipient;event_kind:='connection_request';end if;
  target_id:=sender;event_id:=event_kind||':'||sender||':'||receiver||':'||new.created_at;
 when 'fusion_invites' then
  if tg_op='UPDATE' then if not new.accepted or old.accepted then return null; end if; sender:=new.recipient;receiver:=new.sender;event_kind:='fusion_accepted';
  else sender:=new.sender;receiver:=new.recipient;event_kind:='fusion_invite';end if;
  target_id:=new.id;event_id:=event_kind||':'||target_id;
 else return null;
 end case;
 if receiver is null or sender is null or receiver=sender or not private.notification_visible(receiver,sender,event_kind) then return null; end if;
 insert into public.notifications(recipient,actor,actor_name,kind,target,event_key)
 select receiver,sender,display_name,event_kind,target_id,event_id from public.profiles where id=sender
 on conflict(event_key) do nothing;
 return null;
end $$;
revoke all on function private.make_notification() from public,anon,authenticated;
create trigger notification_message after insert on public.messages for each row execute function private.make_notification();
create trigger notification_moment_view after insert on public.moment_views for each row execute function private.make_notification();
create trigger notification_ring_view after insert on public.ring_views for each row execute function private.make_notification();
create trigger notification_resonance after insert on public.resonances for each row execute function private.make_notification();
create trigger notification_carry after insert on public.carries for each row execute function private.make_notification();
create trigger notification_connection after insert or update of accepted on public.connections for each row execute function private.make_notification();
create trigger notification_fusion after insert or update of accepted on public.fusion_invites for each row execute function private.make_notification();
create function private.notify_inbox() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.live_updates(user_id,kind) values(new.recipient,'notifications')
 on conflict(user_id) do update set revision=live_updates.revision+1,kind='notifications',updated_at=now();
 return null;
end $$;
revoke all on function private.notify_inbox() from public,anon,authenticated;
create trigger notification_live after insert on public.notifications for each row execute function private.notify_inbox();
commit;
