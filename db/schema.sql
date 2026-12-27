-- Padi da Parama — Production PostgreSQL / Supabase Migration Schema
-- Mirrors the in-app DataStore schemaVersion 2 entities with strict foreign keys,
-- unique deduplication constraints, query indexes, and Row Level Security (RLS).
--
-- Usage (Supabase or standalone Postgres 15+):
--   psql "$DATABASE_URL" -f db/schema.sql

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------------------
-- 1. Users & Authentication Sessions
-- ---------------------------------------------------------------------------
create table if not exists public.users (
  id text primary key,
  username text not null unique check (char_length(username) between 2 and 24),
  display_name text not null check (char_length(display_name) between 2 and 36),
  email text not null unique,
  password_hash text not null,
  password_salt text not null,
  avatar_url text,
  bio text not null default '',
  major text not null default 'Student',
  initials text not null default 'ST',
  accent_color text not null default '#A78BFA',
  is_guest boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_users_username_lower on public.users (lower(username));
create index if not exists idx_users_email_lower on public.users (lower(email));

create table if not exists public.sessions (
  token_hash text primary key,
  user_id text not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists idx_sessions_user_id on public.sessions (user_id);
create index if not exists idx_sessions_expires_at on public.sessions (expires_at);

-- ---------------------------------------------------------------------------
-- 2. User Settings
-- ---------------------------------------------------------------------------
create table if not exists public.user_settings (
  user_id text primary key references public.users(id) on delete cascade,
  exams_enabled boolean not null default true,
  exam_marks_prompt_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- 3. Study Rooms, Memberships, and Authoritative Timers
-- ---------------------------------------------------------------------------
create table if not exists public.rooms (
  id text primary key,
  code text not null unique,
  name text not null check (char_length(name) between 2 and 64),
  description text not null default '',
  topic text not null default 'General',
  is_private boolean not null default false,
  owner_id text not null references public.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  last_active_at timestamptz not null default now()
);

create index if not exists idx_rooms_public_active on public.rooms (is_private, last_active_at desc);

create table if not exists public.room_members (
  room_id text not null references public.rooms(id) on delete cascade,
  user_id text not null references public.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

create index if not exists idx_room_members_user on public.room_members (user_id);

create table if not exists public.room_timers (
  room_id text not null references public.rooms(id) on delete cascade,
  user_id text not null references public.users(id) on delete cascade,
  mode text not null default 'pomodoro' check (mode in ('stopwatch', 'countdown', 'pomodoro')),
  phase text not null default 'focus' check (phase in ('focus', 'break')),
  status text not null default 'idle' check (status in ('studying', 'break', 'paused', 'idle', 'offline')),
  started_at_ms bigint,
  accumulated_ms bigint not null default 0,
  target_duration_ms bigint not null default 1500000,
  pomodoro_focus_ms bigint not null default 1500000,
  pomodoro_break_ms bigint not null default 300000,
  session_key text not null,
  updated_at_ms bigint not null,
  primary key (room_id, user_id)
);

-- ---------------------------------------------------------------------------
-- 4. Persistent Room Chat Messages
-- ---------------------------------------------------------------------------
create table if not exists public.chat_messages (
  id text primary key,
  room_id text not null references public.rooms(id) on delete cascade,
  user_id text not null references public.users(id) on delete cascade,
  text text not null check (char_length(text) between 1 and 500),
  created_at timestamptz not null default now(),
  created_at_ms bigint not null
);

create index if not exists idx_chat_messages_room_time on public.chat_messages (room_id, created_at_ms desc);

-- ---------------------------------------------------------------------------
-- 5. Verified Study Sessions (Leaderboards & Monthly Analysis)
-- ---------------------------------------------------------------------------
create table if not exists public.study_sessions (
  id text primary key,
  session_key text not null unique,
  user_id text not null references public.users(id) on delete cascade,
  room_id text references public.rooms(id) on delete set null,
  room_name text not null default '',
  mode text not null check (mode in ('stopwatch', 'countdown', 'pomodoro')),
  started_at_ms bigint not null,
  ended_at_ms bigint not null,
  duration_ms bigint not null check (duration_ms >= 0),
  date_key text not null, -- YYYY-MM-DD
  completed boolean not null default true
);

create index if not exists idx_study_sessions_date_user on public.study_sessions (date_key, user_id);
create index if not exists idx_study_sessions_user_started on public.study_sessions (user_id, started_at_ms desc);

-- ---------------------------------------------------------------------------
-- 6. Friendships
-- ---------------------------------------------------------------------------
create table if not exists public.friendships (
  id text primary key,
  from_user_id text not null references public.users(id) on delete cascade,
  to_user_id text not null references public.users(id) on delete cascade,
  status text not null check (status in ('pending', 'accepted', 'declined')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (from_user_id <> to_user_id),
  unique (from_user_id, to_user_id)
);

create index if not exists idx_friendships_to_status on public.friendships (to_user_id, status);
create index if not exists idx_friendships_from_status on public.friendships (from_user_id, status);

-- ---------------------------------------------------------------------------
-- 7. Upcoming Exams & Post-Exam Marks
-- ---------------------------------------------------------------------------
create table if not exists public.exams (
  id text primary key,
  user_id text not null references public.users(id) on delete cascade,
  subject text not null check (char_length(subject) between 1 and 80),
  exam_at_ms bigint not null,
  notes text not null default '',
  max_marks integer not null default 100 check (max_marks > 0 and max_marks <= 10000),
  marks_obtained numeric(7,2) check (marks_obtained is null or marks_obtained >= 0),
  marks_skipped boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_exams_user_time on public.exams (user_id, exam_at_ms asc);

-- ---------------------------------------------------------------------------
-- 8. Recent Room History per User
-- ---------------------------------------------------------------------------
create table if not exists public.recent_rooms (
  user_id text not null references public.users(id) on delete cascade,
  room_id text not null references public.rooms(id) on delete cascade,
  visited_at timestamptz not null default now(),
  primary key (user_id, room_id)
);

-- ---------------------------------------------------------------------------
-- 9. Row Level Security (RLS) — Recommended for Supabase / direct client access
-- ---------------------------------------------------------------------------
-- When running behind the Express server using a service role connection,
-- these policies protect against accidental public PostgREST exposure.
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

-- Private tables: owner-only access (when using Supabase Auth JWT sub = users.id)
create policy "sessions_owner_only" on public.sessions
  for all using (auth.uid()::text = user_id);

create policy "settings_owner_only" on public.user_settings
  for all using (auth.uid()::text = user_id)
  with check (auth.uid()::text = user_id);

create policy "exams_owner_only" on public.exams
  for all using (auth.uid()::text = user_id)
  with check (auth.uid()::text = user_id);

create policy "recent_rooms_owner_only" on public.recent_rooms
  for all using (auth.uid()::text = user_id)
  with check (auth.uid()::text = user_id);

create policy "friendships_participant_access" on public.friendships
  for all using (auth.uid()::text in (from_user_id, to_user_id))
  with check (auth.uid()::text = from_user_id);

-- Public rooms readable; private rooms restricted to owner/members
create policy "rooms_read_public_or_member" on public.rooms
  for select using (
    is_private = false
    or owner_id = auth.uid()::text
    or exists (
      select 1 from public.room_members rm
      where rm.room_id = rooms.id and rm.user_id = auth.uid()::text
    )
  );

create policy "chat_read_public_or_member" on public.chat_messages
  for select using (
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

create policy "study_sessions_read_all" on public.study_sessions
  for select using (true);

create policy "study_sessions_insert_self" on public.study_sessions
  for insert with check (auth.uid()::text = user_id);
