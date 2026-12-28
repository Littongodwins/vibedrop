create function public.beta_status() returns boolean language sql stable security invoker set search_path='' as $$select private.is_beta()$$;
revoke all on function public.beta_status() from public,anon;
grant execute on function public.beta_status() to authenticated;