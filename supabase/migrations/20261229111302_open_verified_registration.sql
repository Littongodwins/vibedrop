create or replace function private.is_beta() returns boolean language sql stable security definer set search_path='' as $$
 select exists (select 1 from private.beta_members m join auth.users u on u.id=m.user_id where m.user_id=(select auth.uid()) and u.email_confirmed_at is not null and u.email is not null and not coalesce(u.is_anonymous,false) and (u.banned_until is null or u.banned_until<=now()) and u.deleted_at is null)
$$;
create function private.join_verified_member() returns boolean language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();
begin
 if uid is null or not exists(select 1 from auth.users u where u.id=uid and u.email is not null and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false) and (u.banned_until is null or u.banned_until<=now()) and u.deleted_at is null) then return false; end if;
 insert into private.beta_members(user_id) values(uid) on conflict(user_id) do nothing;
 return true;
end $$;
create function public.join_verified_member() returns boolean language sql security invoker set search_path='' as $$ select private.join_verified_member() $$;
revoke all on function private.join_verified_member(),public.join_verified_member() from public,anon,authenticated;
grant execute on function private.join_verified_member(),public.join_verified_member() to authenticated;
alter table public.profiles alter column share_view_receipts set default false;