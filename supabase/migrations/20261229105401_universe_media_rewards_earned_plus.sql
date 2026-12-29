-- Private media, server-authoritative earned-coin subscriptions and social reward.
alter table public.vibe_wallets add column plus_until timestamptz;
alter table public.vibe_universe_memories add column media_path text, add column media_kind text;
alter table public.vibe_universe_memories drop constraint vibe_universe_memories_body_check;
alter table public.vibe_universe_memories add constraint vibe_memory_content_check check (
 char_length(body)<=500 and (char_length(trim(body))>0 or media_path is not null)
 and ((media_path is null and media_kind is null) or (media_path is not null and media_kind is not null and media_kind in ('photo','audio','video')))
);
create unique index vibe_memory_media_path on public.vibe_universe_memories(media_path) where media_path is not null;
create index vibe_memory_week on public.vibe_universe_memories(universe_id,author,created_at);
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
 ('universe-media','universe-media',false,15728640,array['image/jpeg','image/png','image/webp','video/mp4','video/webm','audio/mpeg','audio/mp4','audio/webm','audio/ogg','audio/wav','audio/aac']);
-- Upload only to your own portion of an active, mutually accepted universe.
create policy universe_media_upload on storage.objects for insert to authenticated with check (
 bucket_id='universe-media' and private.is_beta() and (storage.foldername(name))[1]=(select auth.uid())::text
 and array_length(storage.foldername(name),1)=3
 and exists(select 1 from public.vibe_universes u where u.id::text=(storage.foldername(name))[2] and u.status='active'
 and ((u.member_a=(select auth.uid()) and private.connected(u.member_b)) or (u.member_b=(select auth.uid()) and private.connected(u.member_a))))
);
-- Owner may read their own staged upload; other member only after a memory is published and while connected.
create policy universe_media_read on storage.objects for select to authenticated using (
 bucket_id='universe-media' and private.is_beta() and
 ((storage.foldername(name))[1]=(select auth.uid())::text or exists(
 select 1 from public.vibe_universe_memories m join public.vibe_universes u on u.id=m.universe_id
 where m.media_path=objects.name and u.status in ('active','archived') and
 ((u.member_a=(select auth.uid()) and private.connected(u.member_b)) or (u.member_b=(select auth.uid()) and private.connected(u.member_a)))))
);
create policy universe_media_cleanup on storage.objects for delete to authenticated using (
 bucket_id='universe-media' and private.is_beta() and (storage.foldername(name))[1]=(select auth.uid())::text
 and not exists(select 1 from public.vibe_universe_memories m where m.media_path=objects.name)
);
-- Existing notification inbox and generic Web Push are reused, including the existing recipient-only RLS.
alter table public.notifications drop constraint notifications_kind_check;
alter table public.notifications add constraint notifications_kind_check check(kind in
 ('message','ring_view','moment_view','resonance','carry','connection_request','connection_accepted','fusion_invite','fusion_accepted','vibe_gift','universe_invite','universe_accepted'));
create function private.vibe_social_notice() returns trigger language plpgsql security definer set search_path='' as $$
declare sender uuid; receiver uuid; event_kind text; target_id uuid;
begin
 if tg_table_name='vibe_gifts' then sender:=new.sender; receiver:=new.recipient; event_kind:='vibe_gift'; target_id:=new.id;
 elsif tg_table_name='vibe_universes' and tg_op='INSERT' then
  sender:=new.inviter; receiver:=case when sender=new.member_a then new.member_b else new.member_a end; event_kind:='universe_invite'; target_id:=new.id;
 elsif tg_table_name='vibe_universes' and tg_op='UPDATE' then
  if old.status<>'pending' or new.status<>'active' then return new; end if;
  receiver:=new.inviter; sender:=case when receiver=new.member_a then new.member_b else new.member_a end; event_kind:='universe_accepted'; target_id:=new.id;
 else return new; end if;
 if sender=receiver or not private.notification_visible(receiver,sender,event_kind) or not exists(
 select 1 from public.connections where accepted and ((requester=sender and recipient=receiver) or (requester=receiver and recipient=sender))) then return new; end if;
 insert into public.notifications(recipient,actor,actor_name,kind,target,event_key)
 select receiver,sender,display_name,event_kind,target_id,event_kind||':'||target_id from public.profiles where id=sender
 on conflict(event_key) do nothing;
 return new;
end $$;
revoke all on function private.vibe_social_notice() from public,anon,authenticated;
create trigger vibe_gift_notice after insert on public.vibe_gifts for each row execute function private.vibe_social_notice();
create trigger vibe_universe_notice after insert or update of status on public.vibe_universes for each row execute function private.vibe_social_notice();
create or replace function private.vibe_action(p_action text,p_payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); today text:=to_char(now() at time zone 'UTC','YYYY-MM-DD'); week text:=to_char(now() at time zone 'UTC','IYYY-IW'); item public.vibe_market_items%rowtype; u public.vibe_universes%rowtype; other uuid; req uuid; n int; msg text; mode text; bal int; media text; media_type text; mime text; expiry timestamptz; week_start timestamptz:=date_trunc('week',now() at time zone 'UTC') at time zone 'UTC';
begin
 if uid is null or not private.is_beta() then raise exception 'Approved beta account required.'; end if;
 if not exists(select 1 from public.vibe_coin_ledger where user_id=uid and event_key='welcome') then perform private.vibe_credit(uid,100,'Welcome to VibeCoins','welcome'); end if;
 if p_action='init' then null;
 elsif p_action='checkin' then
  perform private.vibe_credit(uid,10,'Daily check-in','checkin:'||today);
  if (select count(*) from public.vibe_coin_ledger where user_id=uid and reason='Daily check-in' and created_at>=date_trunc('week',now() at time zone 'UTC') at time zone 'UTC')>=4 then
   perform private.vibe_credit(uid,50,'Weekly journey','weekly:'||week);
  end if;
 elsif p_action='subscribe' then
  req:=(p_payload->>'request')::uuid;
  if req is null then raise exception 'Missing request.'; end if;
  select plus_until into expiry from public.vibe_wallets where user_id=uid for update;
  if expiry is null or expiry<=now() then
   if private.vibe_spend(uid,150,'VibePlus · 30 days','plus:'||req) then
    update public.vibe_wallets set plus_until=now()+interval '30 days' where user_id=uid;
   end if;
  end if;
 elsif p_action='equip_plus' then
  mode:=p_payload->>'kind';
  if mode is null or mode not in ('ring','sanctuary','fusion') then raise exception 'Unknown VibePlus appearance.'; end if;
  select plus_until into expiry from public.vibe_wallets where user_id=uid for update;
  if expiry is null or expiry<=now() then raise exception 'Activate VibePlus first.'; end if;
  update public.vibe_wallets set ring_style=case when mode='ring' then 'celestial' else ring_style end,
    sanctuary_style=case when mode='sanctuary' then 'moonrise' else sanctuary_style end,
    fusion_style=case when mode='fusion' then 'cosmic' else fusion_style end where user_id=uid;
  perform private.vibe_signal(uid);
 elsif p_action in ('buy','equip','gift') then
  select * into item from public.vibe_market_items where id=p_payload->>'item';
  if not found then raise exception 'Unknown item.'; end if;
  if p_action='gift' then
   other:=(p_payload->>'recipient')::uuid; req:=(p_payload->>'request')::uuid; msg:=coalesce(trim(p_payload->>'message'),'');
   if req is null or other is null or other=uid or not private.connected(other) or item.kind<>'gift' or char_length(msg)>160 then raise exception 'Gifts require an accepted connection and a valid gift.'; end if;
   if private.vibe_spend(uid,item.price,'Gift: '||item.title,'gift:'||req) then
    insert into public.vibe_gifts(id,sender,recipient,item_id,message) values(req,uid,other,item.id,msg);
    perform private.vibe_signal(other);
   end if;
  else
   if item.kind='gift' then raise exception 'Choose a friend for this gift.'; end if;
   perform 1 from public.vibe_wallets where user_id=uid for update;
   if not exists(select 1 from public.vibe_inventory where user_id=uid and item_id=item.id) then
    if p_action='equip' then raise exception 'Unlock this item first.'; end if;
    perform private.vibe_spend(uid,item.price,'Unlocked: '||item.title,'buy:'||item.id);
    insert into public.vibe_inventory(user_id,item_id) values(uid,item.id);
   end if;
   update public.vibe_wallets set ring_style=case when item.kind='ring' then item.id else ring_style end,sanctuary_style=case when item.kind='sanctuary' then item.id else sanctuary_style end,fusion_style=case when item.kind='fusion' then item.id else fusion_style end where user_id=uid;
   perform private.vibe_signal(uid);
  end if;
 elsif p_action='classic' then
  mode:=p_payload->>'kind';
  if mode is null or mode not in ('ring','sanctuary','fusion') then raise exception 'Unknown appearance.'; end if;
  update public.vibe_wallets set ring_style=case when mode='ring' then 'classic' else ring_style end,sanctuary_style=case when mode='sanctuary' then 'classic' else sanctuary_style end,fusion_style=case when mode='fusion' then 'classic' else fusion_style end where user_id=uid;
  perform private.vibe_signal(uid);
 elsif p_action='invite' then
  other:=(p_payload->>'recipient')::uuid;
  if other is null or other=uid or not private.connected(other) then raise exception 'Choose an accepted connection.'; end if;
  insert into public.vibe_universes(member_a,member_b,inviter) values(least(uid,other),greatest(uid,other),uid) on conflict(member_a,member_b) do nothing;
  if found then perform private.vibe_signal(other); perform private.vibe_signal(uid); end if;
 elsif p_action in ('respond','contribute','memory','leave','remove_memory') then
  select * into u from public.vibe_universes where id=(p_payload->>'universe')::uuid and uid in (member_a,member_b) for update;
  if not found then raise exception 'Universe not found.'; end if;
  other:=case when uid=u.member_a then u.member_b else u.member_a end;
  if not private.connected(other) then raise exception 'This connection is no longer active.'; end if;
  if p_action='respond' then
   mode:=p_payload->>'status';
   if u.status<>'pending' or u.inviter=uid or mode is null or mode not in ('active','declined') then raise exception 'This invitation cannot be changed.'; end if;
   update public.vibe_universes set status=mode where id=u.id;
  elsif p_action='leave' then
   if u.status not in ('active','pending') then raise exception 'Universe is closed.'; end if;
   update public.vibe_universes set status='archived' where id=u.id;
  elsif p_action='remove_memory' then
   req:=(p_payload->>'request')::uuid;
   if u.status not in ('active','archived') then raise exception 'Memory not available.'; end if;
   delete from public.vibe_universe_memories where id=req and universe_id=u.id and author=uid;
  else
   if u.status<>'active' then raise exception 'Both people must accept first.'; end if;
   req:=(p_payload->>'request')::uuid;
   if req is null then raise exception 'Missing request.'; end if;
   if p_action='contribute' then
    n:=(p_payload->>'amount')::int;
    if n is null or n<1 or n>100 then raise exception 'Contribute between 1 and 100 coins.'; end if;
    if exists(select 1 from public.vibe_coin_ledger where user_id=uid and event_key='universe:'||req) then return jsonb_build_object('balance',(select balance from public.vibe_wallets where user_id=uid)); end if;
    if u.total_coins+n>700 then raise exception 'Your universe is already near its final goal.'; end if;
    if private.vibe_spend(uid,n,'Shared Universe','universe:'||req) then
     insert into public.vibe_universe_contributions(id,universe_id,contributor,amount) values(req,u.id,uid,n);
     update public.vibe_universes set total_coins=total_coins+n where id=u.id;
    end if;
   else
    msg:=trim(coalesce(p_payload->>'body',''));
    media:=nullif(p_payload->>'media_path',''); media_type:=nullif(p_payload->>'media_kind','');
    if char_length(msg)>500 or (msg='' and media is null) then raise exception 'Add a memory or attach media.'; end if;
    if media is not null then
     if media_type is null or media_type not in ('photo','audio','video') or
        media not like uid::text||'/'||u.id::text||'/'||req::text||'/attachment.%' then raise exception 'Invalid media attachment.'; end if;
     select metadata->>'mimetype' into mime from storage.objects where bucket_id='universe-media' and name=media;
     if mime is null or not ((media_type='photo' and mime in ('image/jpeg','image/png','image/webp'))
       or (media_type='audio' and mime in ('audio/mpeg','audio/mp4','audio/webm','audio/ogg','audio/wav','audio/aac'))
       or (media_type='video' and mime in ('video/mp4','video/webm'))) then raise exception 'Media upload is missing or invalid.'; end if;
    elsif media_type is not null then raise exception 'Invalid media attachment.'; end if;
    insert into public.vibe_universe_memories(id,universe_id,author,body,media_path,media_kind)
    values(req,u.id,uid,msg,media,media_type) on conflict(id) do nothing;
    if found and exists(select 1 from public.vibe_universe_memories where universe_id=u.id and author=other and created_at>=week_start) then
     -- Only one reward per person per UTC week across all their universes; mutual participation is required.
     perform private.vibe_credit(u.member_a,25,'Shared experience','shared-experience:'||week);
     perform private.vibe_credit(u.member_b,25,'Shared experience','shared-experience:'||week);
    end if;
   end if;
  end if;
  perform private.vibe_signal(other); perform private.vibe_signal(uid);
 else raise exception 'Unknown wallet action.'; end if;
 select balance into bal from public.vibe_wallets where user_id=uid;
 return jsonb_build_object('balance',bal,'plus_until',(select plus_until from public.vibe_wallets where user_id=uid));
end $$;
