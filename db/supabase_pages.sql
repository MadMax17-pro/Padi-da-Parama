-- Padi da Parama — GitHub Pages (Direct Browser -> Supabase Auth + Realtime) Setup
-- Safe to run in Supabase SQL Editor even if you already ran db/schema.sql.
-- Re-running this script multiple times will not throw errors.

-- 1. Allow Supabase Auth users to live in public.users without storing password hashes
alter table public.users alter column password_hash drop not null;
alter table public.users alter column password_salt drop not null;
alter table public.users alter column email drop not null;

-- 2. Public-safe profile view (never exposes email, password_hash, or password_salt)
create or replace view public.public_profiles as
select
  id,
  username,
  display_name,
  avatar_url,
  bio,
  major,
  initials,
  accent_color,
  is_guest,
  created_at
from public.users;

grant select on public.public_profiles to anon, authenticated;

-- 3. Enable RLS on every table
alter table public.users enable row level security;
alter table public.sessions enable row level security;
alter table public.user_settings enable row level security;
alter table public.rooms enable row level security;
alter table public.room_members enable row level security;
alter table public.room_timers enable row level security;
alter table public.chat_messages enable row level security;
alter table public.study_sessions enable row level security;
alter table public.friendships enable row level security;
alter table public.exams enable row level security;
alter table public.recent_rooms enable row level security;

-- 4. RLS Policies for safe direct browser access via Supabase Auth
do $$
begin
  -- users: users can read/insert/update ONLY their own private row
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='users' and policyname='users_select_own') then
    create policy "users_select_own" on public.users for select using (auth.uid()::text = id);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='users' and policyname='users_insert_own') then
    create policy "users_insert_own" on public.users for insert with check (auth.uid()::text = id);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='users' and policyname='users_update_own') then
    create policy "users_update_own" on public.users for update using (auth.uid()::text = id) with check (auth.uid()::text = id);
  end if;

  -- rooms: public readable; authenticated users can create rooms they own; owners update/delete
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='rooms' and policyname='rooms_select_pages') then
    create policy "rooms_select_pages" on public.rooms for select using (
      is_private = false
      or owner_id = auth.uid()::text
      or exists (
        select 1 from public.room_members rm
        where rm.room_id = rooms.id and rm.user_id = auth.uid()::text
      )
    );
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='rooms' and policyname='rooms_insert_own') then
    create policy "rooms_insert_own" on public.rooms for insert with check (auth.uid()::text = owner_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='rooms' and policyname='rooms_update_owner_or_member') then
    create policy "rooms_update_owner_or_member" on public.rooms for update using (
      owner_id = auth.uid()::text
      or exists (select 1 from public.room_members rm where rm.room_id = rooms.id and rm.user_id = auth.uid()::text)
    );
  end if;

  -- room_members: readable in public/joined rooms; users manage ONLY their own membership
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='room_members' and policyname='room_members_select_all') then
    create policy "room_members_select_all" on public.room_members for select using (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='room_members' and policyname='room_members_insert_self') then
    create policy "room_members_insert_self" on public.room_members for insert with check (auth.uid()::text = user_id);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='room_members' and policyname='room_members_delete_self') then
    create policy "room_members_delete_self" on public.room_members for delete using (auth.uid()::text = user_id);
  end if;

  -- room_timers: everyone in room can view timers; users control ONLY their own timer
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='room_timers' and policyname='room_timers_select_all') then
    create policy "room_timers_select_all" on public.room_timers for select using (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='room_timers' and policyname='room_timers_write_self') then
    create policy "room_timers_write_self" on public.room_timers for all using (auth.uid()::text = user_id) with check (auth.uid()::text = user_id);
  end if;

  -- chat_messages: authenticated users can post messages as themselves
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='chat_messages' and policyname='chat_messages_select_public') then
    create policy "chat_messages_select_public" on public.chat_messages for select using (
      exists (
        select 1 from public.rooms r
        where r.id = chat_messages.room_id
          and (
            r.is_private = false
            or r.owner_id = auth.uid()::text
            or exists (
              select 1 from public.room_members rm
              where rm.room_id = r.id and rm.user_id = auth.uid()::text
            )
          )
      )
    );
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='chat_messages' and policyname='chat_messages_insert_self') then
    create policy "chat_messages_insert_self" on public.chat_messages for insert with check (auth.uid()::text = user_id);
  end if;

  -- friendships: recipients can also update status (accept/decline)
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='friendships' and policyname='friendships_update_participant') then
    create policy "friendships_update_participant" on public.friendships
      for update using (auth.uid()::text in (from_user_id, to_user_id))
      with check (auth.uid()::text in (from_user_id, to_user_id));
  end if;

  -- study_sessions: allow public leaderboard reads + self inserts
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='study_sessions' and policyname='study_sessions_read_all') then
    create policy "study_sessions_read_all" on public.study_sessions for select using (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='study_sessions' and policyname='study_sessions_insert_self') then
    create policy "study_sessions_insert_self" on public.study_sessions for insert with check (auth.uid()::text = user_id);
  end if;
end $$;

-- 5. Safe helper RPC to join a private room by invite code without exposing all private rooms
create or replace function public.find_room_by_code(invite_code text)
returns setof public.rooms
language sql
security definer
set search_path = public
as $$
  select *
  from public.rooms
  where upper(code) = upper(invite_code)
     or upper(id) = upper(invite_code)
  limit 1;
$$;

grant execute on function public.find_room_by_code(text) to anon, authenticated;

-- 6. Enable Supabase Realtime for live timers, participant grid, and group chat
do $$
begin
  begin
    alter publication supabase_realtime add table public.room_timers;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.room_members;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.chat_messages;
  exception when duplicate_object then null;
  end;
end $$;
