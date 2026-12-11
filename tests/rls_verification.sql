select
  tablename,
  rowsecurity as rls_enabled
from pg_tables
where schemaname = 'public'
  and tablename in (
    'profiles',
    'complaints',
    'complaint_updates',
    'resolution_photos',
    'complaint_upvotes'
  )
order by tablename;

select
  schemaname,
  tablename,
  policyname,
  cmd
from pg_policies
where schemaname = 'public'
order by tablename, policyname;

select
  email,
  role,
  department
from public.profiles
order by role desc, email asc;

select
  c.complaint_number,
  c.category,
  c.department,
  c.status,
  c.upvotes_count,
  count(u.id) as recorded_upvotes,
  count(rp.id) as resolution_photo_count
from public.complaints c
left join public.complaint_upvotes u on u.complaint_id = c.id
left join public.resolution_photos rp on rp.complaint_id = c.id
group by c.id
order by c.upvotes_count desc, c.created_at asc;