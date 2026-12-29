create table public.vibe_wallets (
 user_id uuid primary key references public.profiles(id) on delete cascade,
 balance integer not null default 0 check(balance >= 0),
 ring_style text not null default 'classic', sanctuary_style text not null default 'classic', fusion_style text not null default 'classic'
);
create table public.vibe_coin_ledger (
 id uuid primary key default gen_random_uuid(), user_id uuid not null references public.profiles(id) on delete cascade,
 amount integer not null check(amount<>0), reason text not null, event_key text not null, created_at timestamptz not null default now(), unique(user_id,event_key)
);
create index vibe_ledger_user_date on public.vibe_coin_ledger(user_id,created_at desc);
create table public.vibe_market_items (id text primary key, kind text not null check(kind in ('ring','sanctuary','fusion','gift')), title text not null, description text not null, price integer not null check(price>0), symbol text not null);
insert into public.vibe_market_items values
 ('softglow','ring','Soft Glow','A warm halo for your ring.',50,'✧'),
 ('aurora','ring','Aurora','A gentle iridescent halo.',80,'✦'),
 ('galaxy','ring','Galaxy','A starlit halo around your personal mood.',120,'✴'),
 ('moongarden','sanctuary','Moon Garden','A calm midnight garden for your private space.',100,'☾'),
 ('stardust','fusion','Stardust','A luminous backdrop for Vibe Fusion.',150,'∞'),
 ('hug','gift','Warm Hug','A little reminder that someone is here.',15,'♡'),
 ('rose','gift','Quiet Rose','Send a little tenderness.',25,'❀'),
 ('star','gift','Little Star','Let someone know they mattered today.',50,'✦');
create table public.vibe_inventory(user_id uuid references public.profiles(id) on delete cascade,item_id text references public.vibe_market_items(id),acquired_at timestamptz not null default now(),primary key(user_id,item_id));
create table public.vibe_gifts(id uuid primary key,sender uuid not null references public.profiles(id) on delete cascade,recipient uuid not null references public.profiles(id) on delete cascade,item_id text not null references public.vibe_market_items(id),message text not null default '' check(char_length(message)<=160),created_at timestamptz not null default now(),check(sender<>recipient));
create index vibe_gift_recipient on public.vibe_gifts(recipient,created_at desc);
create index vibe_gift_sender on public.vibe_gifts(sender,created_at desc);
create table public.vibe_universes (id uuid primary key default gen_random_uuid(),member_a uuid not null references public.profiles(id) on delete cascade,member_b uuid not null references public.profiles(id) on delete cascade,inviter uuid not null, status text not null default 'pending' check(status in ('pending','active','declined','archived')),total_coins integer not null default 0 check(total_coins between 0 and 700),created_at timestamptz not null default now(),unique(member_a,member_b),check(member_a<member_b),check(inviter in (member_a,member_b)));
create index vibe_universe_member_b on public.vibe_universes(member_b);
create table public.vibe_universe_contributions(id uuid primary key,universe_id uuid not null references public.vibe_universes(id) on delete cascade,contributor uuid not null references public.profiles(id) on delete cascade,amount integer not null check(amount>0),created_at timestamptz not null default now());
create index vibe_contributions_universe on public.vibe_universe_contributions(universe_id,created_at desc);
create table public.vibe_universe_memories(id uuid primary key,universe_id uuid not null references public.vibe_universes(id) on delete cascade,author uuid not null references public.profiles(id) on delete cascade,body text not null check(char_length(body) between 1 and 500),created_at timestamptz not null default now());
create index vibe_memories_universe on public.vibe_universe_memories(universe_id,created_at desc);
alter table public.vibe_wallets enable row level security;
alter table public.vibe_coin_ledger enable row level security;
alter table public.vibe_market_items enable row level security;
alter table public.vibe_inventory enable row level security;
alter table public.vibe_gifts enable row level security;
alter table public.vibe_universes enable row level security;
alter table public.vibe_universe_contributions enable row level security;
alter table public.vibe_universe_memories enable row level security;
revoke all on public.vibe_wallets,public.vibe_coin_ledger,public.vibe_market_items,public.vibe_inventory,public.vibe_gifts,public.vibe_universes,public.vibe_universe_contributions,public.vibe_universe_memories from public,anon,authenticated;
grant select on public.vibe_wallets,public.vibe_coin_ledger,public.vibe_market_items,public.vibe_inventory,public.vibe_gifts,public.vibe_universes,public.vibe_universe_contributions,public.vibe_universe_memories to authenticated;
create policy wallet_read on public.vibe_wallets for select to authenticated using(private.is_beta() and user_id=(select auth.uid()));
create policy ledger_read on public.vibe_coin_ledger for select to authenticated using(private.is_beta() and user_id=(select auth.uid()));
create policy market_read on public.vibe_market_items for select to authenticated using(private.is_beta());
create policy inventory_read on public.vibe_inventory for select to authenticated using(private.is_beta() and user_id=(select auth.uid()));
create policy gift_read on public.vibe_gifts for select to authenticated using(private.is_beta() and (sender=(select auth.uid()) or recipient=(select auth.uid())));
create policy universe_read on public.vibe_universes for select to authenticated using(private.is_beta() and ((member_a=(select auth.uid()) and private.connected(member_b)) or (member_b=(select auth.uid()) and private.connected(member_a))));
create policy contributions_read on public.vibe_universe_contributions for select to authenticated using(private.is_beta() and exists(select 1 from public.vibe_universes u where u.id=universe_id and ((u.member_a=(select auth.uid()) and private.connected(u.member_b)) or (u.member_b=(select auth.uid()) and private.connected(u.member_a)))));
create policy memories_read on public.vibe_universe_memories for select to authenticated using(private.is_beta() and exists(select 1 from public.vibe_universes u where u.id=universe_id and ((u.member_a=(select auth.uid()) and private.connected(u.member_b)) or (u.member_b=(select auth.uid()) and private.connected(u.member_a)))));
create function private.vibe_signal(p_uid uuid) returns void language sql security definer set search_path='' as $$
 insert into public.live_updates(user_id,kind) values(p_uid,'economy') on conflict(user_id) do update set revision=public.live_updates.revision+1,kind='economy',updated_at=now()
$$;
create function private.vibe_credit(p_uid uuid,p_amount int,p_reason text,p_key text) returns boolean language plpgsql security definer set search_path='' as $$
begin
 insert into public.vibe_wallets(user_id) values(p_uid) on conflict do nothing;
 perform 1 from public.vibe_wallets where user_id=p_uid for update;
 insert into public.vibe_coin_ledger(user_id,amount,reason,event_key) values(p_uid,p_amount,p_reason,p_key) on conflict(user_id,event_key) do nothing;
 if not found then return false; end if;
 update public.vibe_wallets set balance=balance+p_amount where user_id=p_uid;
 perform private.vibe_signal(p_uid);
 return true;
end $$;
create function private.vibe_spend(p_uid uuid,p_amount int,p_reason text,p_key text) returns boolean language plpgsql security definer set search_path='' as $$
declare bal int;
begin
 select balance into bal from public.vibe_wallets where user_id=p_uid for update;
 if exists(select 1 from public.vibe_coin_ledger where user_id=p_uid and event_key=p_key) then return false; end if;
 if p_amount<=0 or bal is null or bal<p_amount then raise exception 'Not enough VibeCoins.'; end if;
 insert into public.vibe_coin_ledger(user_id,amount,reason,event_key) values(p_uid,-p_amount,p_reason,p_key);
 update public.vibe_wallets set balance=balance-p_amount where user_id=p_uid;
 perform private.vibe_signal(p_uid);
 return true;
end $$;
create function private.vibe_action(p_action text,p_payload jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); today text:=to_char(now() at time zone 'UTC','YYYY-MM-DD'); week text:=to_char(now() at time zone 'UTC','IYYY-IW'); item public.vibe_market_items%rowtype; u public.vibe_universes%rowtype; other uuid; req uuid; n int; msg text; mode text; bal int;
begin
 if uid is null or not private.is_beta() then raise exception 'Approved beta account required.'; end if;
 perform private.vibe_credit(uid,100,'Welcome to VibeCoins','welcome');
 if p_action='init' then null;
 elsif p_action='checkin' then
  perform private.vibe_credit(uid,10,'Daily check-in','checkin:'||today);
  if (select count(*) from public.vibe_coin_ledger where user_id=uid and reason='Daily check-in' and created_at>=date_trunc('week',now() at time zone 'UTC') at time zone 'UTC')>=4 then
   perform private.vibe_credit(uid,50,'Weekly journey','weekly:'||week);
  end if;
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
 elsif p_action in ('respond','contribute','memory','leave') then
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
    if char_length(msg) not between 1 and 500 then raise exception 'Write a memory of 1–500 characters.'; end if;
    insert into public.vibe_universe_memories(id,universe_id,author,body) values(req,u.id,uid,msg) on conflict(id) do nothing;
   end if;
  end if;
  perform private.vibe_signal(other); perform private.vibe_signal(uid);
 else raise exception 'Unknown wallet action.'; end if;
 select balance into bal from public.vibe_wallets where user_id=uid;
 return jsonb_build_object('balance',bal);
end $$;
create function public.vibe_action(p_action text,p_payload jsonb default '{}'::jsonb) returns jsonb language sql security invoker set search_path='' as $$select private.vibe_action(p_action,p_payload)$$;
create function private.vibe_drop_reward() returns trigger language plpgsql security definer set search_path='' as $$
begin
 perform private.vibe_credit(new.owner,15,'First drop of the day','drop:'||to_char(now() at time zone 'UTC','YYYY-MM-DD'));
 return new;
end $$;
create function private.vibe_resonance_reward() returns trigger language plpgsql security definer set search_path='' as $$
declare recipient uuid; d text:=to_char(now() at time zone 'UTC','YYYY-MM-DD'); 
begin
 select owner into recipient from public.moments where id=new.moment_id;
 if recipient is null or recipient=new.sender or new.sender is distinct from auth.uid() or not private.connected(recipient) then return new; end if;
 insert into public.vibe_wallets(user_id) values(recipient) on conflict do nothing;
 perform 1 from public.vibe_wallets where user_id=recipient for update;
 if (select count(*) from public.vibe_coin_ledger where user_id=recipient and reason='Received resonance' and event_key like 'resonance:'||d||':%')<3 then
  perform private.vibe_credit(recipient,5,'Received resonance','resonance:'||d||':'||new.sender);
 end if;
 return new;
end $$;
create trigger vibe_drop_earn after insert on public.moments for each row execute function private.vibe_drop_reward();
create trigger vibe_resonance_earn after insert on public.resonances for each row execute function private.vibe_resonance_reward();
revoke all on function private.vibe_signal(uuid),private.vibe_credit(uuid,int,text,text),private.vibe_spend(uuid,int,text,text),private.vibe_action(text,jsonb),public.vibe_action(text,jsonb),private.vibe_drop_reward(),private.vibe_resonance_reward() from public,anon,authenticated;
grant execute on function private.vibe_action(text,jsonb),public.vibe_action(text,jsonb) to authenticated;
