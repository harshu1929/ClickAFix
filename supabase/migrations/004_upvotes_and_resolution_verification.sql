alter table public.complaints
  add column if not exists upvotes_count integer not null default 1 check (upvotes_count >= 1);

create index if not exists idx_complaints_upvotes_count
  on public.complaints(upvotes_count desc, created_at asc);

alter table public.resolution_photos
  add column if not exists verified_latitude double precision check (verified_latitude is null or (verified_latitude between -90 and 90)),
  add column if not exists verified_longitude double precision check (verified_longitude is null or (verified_longitude between -180 and 180)),
  add column if not exists distance_meters double precision check (distance_meters is null or distance_meters >= 0),
  add column if not exists location_verified boolean not null default false;

create table if not exists public.complaint_upvotes (
  id uuid primary key default gen_random_uuid(),
  complaint_id uuid not null references public.complaints(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (complaint_id, user_id)
);

create index if not exists idx_complaint_upvotes_complaint_id on public.complaint_upvotes(complaint_id);
create index if not exists idx_complaint_upvotes_user_id on public.complaint_upvotes(user_id);

alter table public.complaint_upvotes enable row level security;

drop policy if exists "Authenticated users can read upvotes" on public.complaint_upvotes;
create policy "Authenticated users can read upvotes"
  on public.complaint_upvotes for select
  to authenticated
  using (true);

drop policy if exists "Citizens can insert own upvote" on public.complaint_upvotes;
create policy "Citizens can insert own upvote"
  on public.complaint_upvotes for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and exists (
      select 1 from public.complaints c
      where c.id = complaint_id
        and c.status in ('Reported', 'In Progress')
    )
  );

drop policy if exists "Citizens can delete own upvote" on public.complaint_upvotes;
create policy "Citizens can delete own upvote"
  on public.complaint_upvotes for delete
  to authenticated
  using (user_id = auth.uid());

grant select, insert, delete on public.complaint_upvotes to authenticated;

create or replace function public.toggle_complaint_upvote(p_complaint_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_exists boolean;
  v_new_count integer;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  if not exists (
    select 1 from public.complaints
    where id = p_complaint_id
      and status in ('Reported', 'In Progress')
  ) then
    raise exception 'Only open complaints can be upvoted';
  end if;

  select exists (
    select 1 from public.complaint_upvotes
    where complaint_id = p_complaint_id and user_id = v_user_id
  ) into v_exists;

  if v_exists then
    delete from public.complaint_upvotes
    where complaint_id = p_complaint_id and user_id = v_user_id;
    v_exists := false;
  else
    insert into public.complaint_upvotes (complaint_id, user_id)
    values (p_complaint_id, v_user_id);
    v_exists := true;
  end if;

  select 1 + count(*)::integer
  into v_new_count
  from public.complaint_upvotes
  where complaint_id = p_complaint_id;

  update public.complaints
  set upvotes_count = v_new_count
  where id = p_complaint_id;

  return jsonb_build_object(
    'upvoted', v_exists,
    'upvotes_count', v_new_count
  );
end;
$$;

grant execute on function public.toggle_complaint_upvote(uuid) to authenticated;

create or replace function public.enforce_resolution_proof()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.status = 'Resolved' and old.status is distinct from 'Resolved' then
    if public.current_user_role() is distinct from 'official' then
      raise exception 'Only authorized officials can mark complaints as Resolved';
    end if;

    if not exists (
      select 1 from public.resolution_photos
      where complaint_id = new.id
    ) then
      raise exception 'Resolution proof photo is required before marking complaint as Resolved';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_enforce_resolution_proof on public.complaints;
create trigger trg_enforce_resolution_proof
  before update on public.complaints
  for each row execute function public.enforce_resolution_proof();