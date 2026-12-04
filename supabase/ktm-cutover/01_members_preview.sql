-- Only for explicitly authorized staging at this stage. No production writes or user creation.
begin;
create table if not exists public.ktm_access_members(
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique check(username ~ '^[a-z0-9][a-z0-9._-]{1,30}[a-z0-9]$'),
  member_role text not null check(member_role in ('owner','technician'))
);
create unique index if not exists ktm_one_owner on public.ktm_access_members ((member_role)) where member_role='owner';
alter table public.ktm_access_members enable row level security;
revoke all on public.ktm_access_members from public, anon, authenticated;
grant select on public.ktm_access_members to authenticated;
create policy ktm_access_self_read on public.ktm_access_members for select to authenticated using(user_id=(select auth.uid()));
commit;
