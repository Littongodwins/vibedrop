begin;
alter table public.messages add column media_path text, add column media_kind text;
alter table public.messages drop constraint messages_body_check;
alter table public.messages add constraint messages_body_check check (char_length(trim(body)) <= 2000 and (char_length(trim(body)) > 0 or media_path is not null));
alter table public.messages add constraint messages_media_check check (
 (media_path is null and media_kind is null) or
 (media_path is not null and media_kind is not null and media_kind in ('photo','video','audio') and
 media_path like sender::text || '/' || id::text || '/attachment.%')
);
create unique index messages_media_path_idx on public.messages(media_path) where media_path is not null;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('chat-media','chat-media',false,15728640,array['image/jpeg','image/png','image/webp','video/mp4','video/webm','audio/mpeg','audio/mp4','audio/webm','audio/ogg','audio/wav','audio/x-m4a','audio/aac','audio/x-wav']);
create policy chat_media_upload on storage.objects for insert to authenticated with check (
 bucket_id='chat-media' and private.is_beta() and (storage.foldername(name))[1]=auth.uid()::text and
 array_length(storage.foldername(name),1)=2);
create policy chat_media_read on storage.objects for select to authenticated using (
 bucket_id='chat-media' and private.is_beta() and (
 (storage.foldername(name))[1]=auth.uid()::text or
 exists(select 1 from public.messages m where m.media_path=objects.name)
 ));
-- Only allow deleting orphan uploads, not attachments linked to delivered messages.
create policy chat_media_cleanup on storage.objects for delete to authenticated using (
 bucket_id='chat-media' and private.is_beta() and (storage.foldername(name))[1]=auth.uid()::text
 and not exists(select 1 from public.messages m where m.media_path=objects.name)
);
create policy vibedrop_receive_own_updates on realtime.messages for select to authenticated
 using (extension='broadcast' and private.is_beta() and realtime.topic() = 'vibedrop:user:' || auth.uid()::text);
-- Send invalidations only to participants; never include private message bodies or media paths.
create function private.vibedrop_notify() returns trigger language plpgsql security definer set search_path='' as $$
declare rowdata jsonb; first_user uuid; second_user uuid;
begin
 rowdata:=case when TG_OP='DELETE' then to_jsonb(OLD) else to_jsonb(NEW) end;
 if TG_TABLE_NAME='messages' then
   first_user:=(rowdata->>'sender')::uuid; second_user:=(rowdata->>'recipient')::uuid;
 elsif TG_TABLE_NAME='connections' then
   first_user:=(rowdata->>'requester')::uuid; second_user:=(rowdata->>'recipient')::uuid;
 elsif TG_TABLE_NAME='resonances' then
   first_user:=(rowdata->>'sender')::uuid;
   select owner into second_user from public.moments where id=(rowdata->>'moment_id')::uuid;
 elsif TG_TABLE_NAME='carries' then
   first_user:=(rowdata->>'holder')::uuid;
   select owner into second_user from public.moments where id=(rowdata->>'root_id')::uuid;
 elsif TG_TABLE_NAME='blocks' then
   first_user:=(rowdata->>'blocker')::uuid; second_user:=(rowdata->>'blocked')::uuid;
 end if;
 if first_user is not null then perform realtime.send(jsonb_build_object('kind',TG_TABLE_NAME),'changed','vibedrop:user:'||first_user::text,true); end if;
 if second_user is not null and second_user is distinct from first_user then perform realtime.send(jsonb_build_object('kind',TG_TABLE_NAME),'changed','vibedrop:user:'||second_user::text,true); end if;
 return null;
exception when others then
 -- A temporary Realtime outage must not lose a durable message or resonance.
 raise warning 'VibeDrop change notification unavailable: %',SQLSTATE;
 return null;
end $$;
revoke all on function private.vibedrop_notify() from public,anon,authenticated;
create trigger vibedrop_message_live after insert on public.messages for each row execute function private.vibedrop_notify();
create trigger vibedrop_connection_live after insert or update or delete on public.connections for each row execute function private.vibedrop_notify();
create trigger vibedrop_resonance_live after insert or delete on public.resonances for each row execute function private.vibedrop_notify();
create trigger vibedrop_carry_live after insert or delete on public.carries for each row execute function private.vibedrop_notify();
create trigger vibedrop_block_live after insert or delete on public.blocks for each row execute function private.vibedrop_notify();
commit;
