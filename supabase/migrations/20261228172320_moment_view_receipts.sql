begin;
alter table public.profiles add column share_view_receipts boolean not null default true;
grant update(share_view_receipts) on public.profiles to authenticated;
create table public.moment_views (
 moment_id uuid not null references public.moments(id) on delete cascade,
 viewer uuid not null default auth.uid() references public.profiles(id) on delete cascade,
 first_seen_at timestamptz not null default now(),
 shared boolean not null default false,
 viewer_name text not null default '',
 primary key(moment_id,viewer)
);
create index moment_views_viewer_idx on public.moment_views(viewer,first_seen_at desc);
alter table public.moment_views enable row level security;
revoke all on public.moment_views from public,anon,authenticated;
grant select on public.moment_views to authenticated;
grant insert(moment_id) on public.moment_views to authenticated;
create function private.can_read_view_receipt(target_moment uuid,target_viewer uuid) returns boolean
language sql stable security definer set search_path='' as $$
select private.can_see_user(target_viewer) and exists(
 select 1 from public.moments m join public.profiles p on p.id=target_viewer
 where m.id=target_moment and m.owner=auth.uid() and p.share_view_receipts
)
$$;
revoke all on function private.can_read_view_receipt(uuid,uuid) from public,anon;
grant execute on function private.can_read_view_receipt(uuid,uuid) to authenticated;
create policy moment_views_read on public.moment_views for select to authenticated using (
 private.is_beta() and (viewer=(select auth.uid()) or (shared and private.can_read_view_receipt(moment_id,viewer)))
);
create policy moment_views_insert on public.moment_views for insert to authenticated with check (
 private.is_beta() and viewer=(select auth.uid()) and private.can_read_moment(moment_id)
 and exists(select 1 from public.moments m where m.id=moment_id and m.owner<>(select auth.uid()))
);
create function private.prepare_moment_view() returns trigger language plpgsql security definer set search_path='' as $$
begin
 select p.share_view_receipts, case when p.share_view_receipts then p.display_name else '' end
 into new.shared,new.viewer_name from public.profiles p where p.id=new.viewer;
 return new;
end $$;
revoke all on function private.prepare_moment_view() from public,anon,authenticated;
create trigger moment_view_prepare before insert on public.moment_views for each row execute function private.prepare_moment_view();
create function private.notify_moment_view() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.shared then
 insert into public.live_updates(user_id,kind)
 select owner,'moment_views' from public.moments where id=new.moment_id
 on conflict(user_id) do update set revision=live_updates.revision+1,kind=excluded.kind,updated_at=now();
 end if;
 return null;
end $$;
revoke all on function private.notify_moment_view() from public,anon,authenticated;
create trigger moment_view_notify after insert on public.moment_views for each row execute function private.notify_moment_view();
commit;