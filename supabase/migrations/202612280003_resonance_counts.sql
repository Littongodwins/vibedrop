create function private.resonance_counts() returns table(moment_id uuid,received bigint) language sql stable security definer set search_path='' as $$
select r.moment_id,count(*) from public.resonances r where private.can_read_moment(r.moment_id) and private.can_see_user(r.sender) group by r.moment_id
$$;
revoke all on function private.resonance_counts() from public,anon;
grant execute on function private.resonance_counts() to authenticated;
create function public.resonance_counts() returns table(moment_id uuid,received bigint) language sql stable security invoker set search_path='' as $$select * from private.resonance_counts()$$;
revoke all on function public.resonance_counts() from public,anon;
grant execute on function public.resonance_counts() to authenticated;