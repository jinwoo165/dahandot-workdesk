-- Private work products. Assignment status never changes a parent task's progress.
create table public.workdesk_assists(
 id uuid primary key default gen_random_uuid(),
 workspace_id uuid not null references public.workspaces(id),
 task_id text references public.tasks(id), event_id text references public.calendar_events(id),
 source_message_id uuid references public.workdesk_messages(id),
 kind text not null check (kind in ('message','list','agenda')),
 title text not null check (length(btrim(title)) between 1 and 120),
 state text not null default 'ready',
 recipient text not null default '' check(length(recipient)<=200),
 draft text not null default '' check (length(draft)<=1500),
 items text[] not null default '{}', checked integer[] not null default '{}',
 task_revision bigint, revision bigint not null default 1,
 dispatch_id uuid, recipient_key text, sent_at timestamptz,
 created_at timestamptz not null default now(), updated_at timestamptz not null default now(),
 check (num_nonnulls(task_id,event_id)<=1 and num_nonnulls(task_id,event_id,source_message_id)>=1),
 check ((kind='message' and state in ('ready','sending','unknown','sent','dismissed') and cardinality(items)=0
         and length(btrim(draft))>0 and length(btrim(recipient))>0)
     or (kind in ('list','agenda') and state in ('suggested','ready','done','dismissed') and cardinality(items) between 1 and 30 and draft='' and recipient='')),
 check ((state in ('sending','unknown','sent'))=(dispatch_id is not null)),
 check ((state='sent')=(sent_at is not null)),
 check (dispatch_id is null or length(btrim(coalesce(recipient_key,''))) between 1 and 220),
 unique(workspace_id,source_message_id,kind)
);
create index assists_for_workspace on public.workdesk_assists(workspace_id,updated_at desc);
create index assists_for_task on public.workdesk_assists(task_id);
create index assists_for_event on public.workdesk_assists(event_id);
create index assists_for_message on public.workdesk_assists(source_message_id);
create unique index assists_one_dispatch on public.workdesk_assists(dispatch_id) where dispatch_id is not null;
alter table public.workdesk_assists enable row level security;
revoke all on public.workdesk_assists from public,anon,authenticated;
grant select on public.workdesk_assists to authenticated;
grant update(state,recipient,draft,checked,dispatch_id,recipient_key) on public.workdesk_assists to authenticated;
create policy assists_owner_read on public.workdesk_assists for select to authenticated using(workdesk_private.can_access(workspace_id));
create policy assists_owner_edit on public.workdesk_assists for update to authenticated using(workdesk_private.can_access(workspace_id)) with check(workdesk_private.can_access(workspace_id));

create function workdesk_private.guard_assist() returns trigger language plpgsql security invoker set search_path='' as $$
declare live_revision bigint; inactive boolean;
begin
 if new.task_id is not null then
  select revision,archived or status='done' into live_revision,inactive from public.tasks where workspace_id=new.workspace_id and id=new.task_id;
  if not found then raise exception 'Invalid task'; end if;
  if tg_op='INSERT' then new.task_revision:=live_revision; end if;
 end if;
 if new.event_id is not null then
  select status='cancelled' into inactive from public.calendar_events where workspace_id=new.workspace_id and id=new.event_id;
  if not found then raise exception 'Invalid event'; end if;
 end if;
 if new.source_message_id is not null and not exists(select 1 from public.workdesk_messages where workspace_id=new.workspace_id and id=new.source_message_id) then raise exception 'Invalid source'; end if;
 if exists(select 1 from unnest(new.checked) x where x is null or x<0 or x>=cardinality(new.items))
    or cardinality(new.checked)<>(select count(distinct x) from unnest(new.checked) x) then raise exception 'Invalid checklist'; end if;
 if new.kind<>'message' and (new.state='done')<>(cardinality(new.checked)=cardinality(new.items)) then raise exception 'Check all items first'; end if;
 if tg_op='INSERT' then
  if new.state not in ('ready','suggested') then raise exception 'Invalid initial state'; end if;
 else
  if old.state in ('sent','unknown','dismissed') then raise exception 'Closed request'; end if;
  if new.kind='message' then
   if old.state='ready' and new.state='sending' then
    if inactive or new.recipient<>old.recipient or new.draft<>old.draft then raise exception 'Review required'; end if;
   elsif old.state='sending' then
    if new.state not in ('sent','unknown','ready') or new.draft<>old.draft or new.recipient<>old.recipient
     or (new.state<>'ready' and (new.dispatch_id is distinct from old.dispatch_id or new.recipient_key is distinct from old.recipient_key))
     then raise exception 'Dispatch mismatch'; end if;
    if new.state='sent' then new.sent_at:=now(); end if;
   elsif new.state not in ('ready','dismissed') or new.recipient_key is not null then raise exception 'Invalid transition';
   end if;
  end if;
  new.revision:=old.revision+1;
 end if;
 new.updated_at:=now();
 return new;
end $$;
revoke all on function workdesk_private.guard_assist() from public,anon,authenticated;
create trigger check_assist before insert or update on public.workdesk_assists for each row execute function workdesk_private.guard_assist();
alter publication supabase_realtime add table public.workdesk_assists;
