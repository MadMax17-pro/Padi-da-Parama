import 'dotenv/config';
import crypto from 'crypto';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import express, { type Request, type Response, type NextFunction } from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import type {
  AnalysisDailyPoint,
  AnalysisResponse,
  AnalysisResultPoint,
  ChatMessage,
  DailyLeaderboardEntry,
  DailyLeaderboardResponse,
  DashboardResponse,
  ExamRecord,
  ExamsResponse,
  FriendEntry,
  FriendRequestEntry,
  FriendsResponse,
  ParticipantStatus,
  PublicPreviewResponse,
  PublicUser,
  RoomDetail,
  RoomParticipant,
  StudyRoomSummary,
  TimerMode,
  TimerPhase,
  TimerState,
  UserProfileResponse,
  UserSettings,
  WeeklyAward,
  WeeklyLeaderboardEntry,
  WeeklyLeaderboardResponse,
} from './src/types.ts';

import { createStoreAdapter, STORE_SCHEMA_VERSION } from './src/server/storeAdapter.ts';
import { PostgresStoreAdapter, hashSessionToken } from './src/server/postgresAdapter.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(__dirname, 'data');
const IS_PROD = process.env.NODE_ENV === 'production';
const rawPublicLaunch = process.env.PUBLIC_LAUNCH?.trim().replace(/^['"]|['"]$/g, '').toLowerCase();
const PUBLIC_LAUNCH =
  rawPublicLaunch === 'true' ||
  (!rawPublicLaunch && IS_PROD && Boolean(process.env.DATABASE_URL?.trim()));
const rawAllowGuest = process.env.ALLOW_GUEST_LOGIN?.trim().replace(/^['"]|['"]$/g, '').toLowerCase();
const ALLOW_GUEST_LOGIN = rawAllowGuest !== 'false';
const SESSION_COOKIE_NAME = 'pdp_session';
const SESSION_MAX_AGE_SECONDS = 14 * 86400;

interface StoredUser {
  id: string;
  username: string;
  displayName: string;
  email: string;
  passwordHash: string;
  passwordSalt: string;
  avatarUrl: string | null;
  bio: string;
  major: string;
  initials: string;
  accentColor: string;
  isGuest?: boolean;
  createdAt: string;
}

interface StoredSessionToken {
  token: string;
  userId: string;
  createdAtMs: number;
  expiresAtMs: number;
}

interface StudySessionRecord {
  id: string;
  sessionKey: string;
  userId: string;
  roomId: string;
  roomName: string;
  mode: TimerMode;
  startedAtMs: number;
  endedAtMs: number;
  durationMs: number;
  dateKey: string; // YYYY-MM-DD in UTC baseline (also recalculated per tzOffset)
  completed: boolean;
}

interface StoredRoom {
  id: string;
  code: string;
  name: string;
  description: string;
  topic: string;
  isPrivate: boolean;
  ownerId: string;
  memberIds: string[];
  createdAt: string;
  lastActiveAt: string;
  timers: Record<string, TimerState>;
  joinedAt: Record<string, number>;
}

interface StoredFriendship {
  id: string;
  fromUserId: string;
  toUserId: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: string;
  updatedAt: string;
}

interface DataStore {
  schemaVersion?: number;
  users: StoredUser[];
  tokens: StoredSessionToken[];
  rooms: StoredRoom[];
  messages: Record<string, ChatMessage[]>;
  studySessions: StudySessionRecord[];
  friendships: StoredFriendship[];
  recentRoomsByUser: Record<string, string[]>;
  exams: ExamRecord[];
  settingsByUser: Record<string, UserSettings>;
}

function createEmptyStore(): DataStore {
  return {
    schemaVersion: STORE_SCHEMA_VERSION,
    users: [],
    tokens: [],
    rooms: [],
    messages: {},
    studySessions: [],
    friendships: [],
    recentRoomsByUser: {},
    exams: [],
    settingsByUser: {},
  };
}

// ---------- Password hashing & safe helpers ----------

function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 64).toString('hex');
  return { hash: derived, salt: actualSalt };
}

function verifyPassword(password: string, hash: string, salt: string): boolean {
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const stored = Buffer.from(hash, 'hex');
    if (derived.length !== stored.length) return false;
    return crypto.timingSafeEqual(derived, stored);
  } catch {
    return false;
  }
}

function makeInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'PS';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function safeAvatarUrl(url: unknown): string | null {
  if (typeof url !== 'string' || !url.trim()) return null;
  const trimmed = url.trim();
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
    return null;
  } catch {
    return null;
  }
}

function sanitizeText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function generateRoomCode(): string {
  const digits = crypto.randomInt(100, 999);
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const letter = chars[crypto.randomInt(0, chars.length)];
  return `PDP-${digits}${letter}`;
}

function getDateKey(ms: number, tzOffsetMinutes = 0): string {
  // tzOffsetMinutes matches JS Date.getTimezoneOffset() (UTC - local in minutes)
  const localMs = ms - tzOffsetMinutes * 60000;
  const d = new Date(localMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getLocalHour(ms: number, tzOffsetMinutes = 0): number {
  const localMs = ms - tzOffsetMinutes * 60000;
  return new Date(localMs).getUTCHours();
}

function getMondayStartKey(nowMs: number, tzOffsetMinutes = 0): {
  weekStartMs: number;
  weekStartKey: string;
  weekEndKey: string;
  dayKeys: string[];
  prevDayKeys: string[];
  weekLabel: string;
} {
  const localMs = nowMs - tzOffsetMinutes * 60000;
  const d = new Date(localMs);
  const utcDay = d.getUTCDay(); // 0=Sun..6=Sat
  const offsetFromMonday = (utcDay + 6) % 7;
  const mondayUtcMidnight = Date.UTC(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate() - offsetFromMonday
  );

  const fmtKey = (ms: number) => {
    const dt = new Date(ms);
    return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
      dt.getUTCDate()
    ).padStart(2, '0')}`;
  };

  const dayKeys: string[] = [];
  for (let i = 0; i < 7; i++) {
    dayKeys.push(fmtKey(mondayUtcMidnight + i * 86400000));
  }

  const prevDayKeys: string[] = [];
  for (let i = 7; i >= 1; i--) {
    prevDayKeys.push(fmtKey(mondayUtcMidnight - i * 86400000));
  }

  const startDate = new Date(mondayUtcMidnight);
  const endDate = new Date(mondayUtcMidnight + 6 * 86400000);
  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const weekLabel = `${monthNames[startDate.getUTCMonth()]} ${startDate.getUTCDate()} – ${
    monthNames[endDate.getUTCMonth()]
  } ${endDate.getUTCDate()}`;

  return {
    weekStartMs: mondayUtcMidnight + tzOffsetMinutes * 60000,
    weekStartKey: dayKeys[0],
    weekEndKey: dayKeys[6],
    dayKeys,
    prevDayKeys,
    weekLabel,
  };
}

function defaultTimer(nowMs = Date.now(), mode: TimerMode = 'pomodoro'): TimerState {
  const focusMs = 25 * 60000;
  const breakMs = 5 * 60000;
  return {
    mode,
    phase: 'focus',
    status: 'idle',
    startedAtMs: null,
    accumulatedMs: 0,
    targetDurationMs: mode === 'stopwatch' ? 0 : mode === 'countdown' ? 45 * 60000 : focusMs,
    pomodoroFocusMs: focusMs,
    pomodoroBreakMs: breakMs,
    sessionKey: crypto.randomUUID(),
    updatedAtMs: nowMs,
  };
}

// ---------- Initial realistic community seed ----------

const ACCENTS = ['#A78BFA', '#60A5FA', '#8B5CF6', '#7C93F5', '#C084FC', '#5FA8D3', '#9D8CF2'];

function createSeedStore(): DataStore {
  const now = Date.now();
  const min = 60000;
  const hr = 3600000;

  const makeSeedUser = (
    id: string,
    username: string,
    displayName: string,
    avatarUrl: string | null,
    bio: string,
    major: string,
    accentColor: string
  ): StoredUser => {
    const { hash, salt } = hashPassword(crypto.randomBytes(24).toString('hex'));
    return {
      id,
      username,
      displayName,
      email: `${username}@padidaparama.example`,
      passwordHash: hash,
      passwordSalt: salt,
      avatarUrl,
      bio,
      major,
      initials: makeInitials(displayName),
      accentColor,
      createdAt: new Date(now - 35 * 86400000).toISOString(),
    };
  };

  const users: StoredUser[] = [
    makeSeedUser(
      'u_aarav',
      'aarav',
      'Aarav',
      '/src/assets/images/avatar_aarav_1798342805956.jpg',
      'Deep work after 10pm. Chai + algorithms.',
      'Computer Science',
      '#A78BFA'
    ),
    makeSeedUser(
      'u_priya',
      'priya',
      'Priya',
      '/src/assets/images/avatar_priya_1798342805717.jpg',
      'Morning revision crew & neat notes.',
      'Architecture',
      '#60A5FA'
    ),
    makeSeedUser(
      'u_kabir',
      'kabir',
      'Kabir',
      '/src/assets/images/avatar_kabir_1798342805631.jpg',
      'Headphones on, Pomodoro 50/10.',
      'Audio Engineering',
      '#8B5CF6'
    ),
    makeSeedUser(
      'u_maya',
      'maya',
      'Maya',
      '/src/assets/images/avatar_maya_1798342804402.jpg',
      'One chapter at a time. Always down to chat on breaks.',
      'Biomedical Science',
      '#7C93F5'
    ),
    makeSeedUser(
      'u_rohan',
      'rohan',
      'Rohan',
      '/src/assets/images/avatar_rohan_1798342807543.jpg',
      'Prepping for finals without burning out.',
      'Mechanical Engineering',
      '#5FA8D3'
    ),
    makeSeedUser(
      'u_meera',
      'meera',
      'Meera',
      null,
      'Early bird club. Coffee before sunrise.',
      'Literature',
      '#C084FC'
    ),
    makeSeedUser(
      'u_dev',
      'dev',
      'Dev',
      null,
      'Solving problem sets with friends makes it painless.',
      'Mathematics',
      '#9D8CF2'
    ),
  ];

  // Build authentic recorded sessions across previous week and current week
  const studySessions: StudySessionRecord[] = [];
  const pushSession = (
    userId: string,
    roomId: string,
    roomName: string,
    mode: TimerMode,
    daysAgo: number,
    hourOfDay: number,
    durationMin: number
  ) => {
    const d = new Date(now - daysAgo * 86400000);
    const startMs = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hourOfDay, 10, 0);
    const clampedStart = Math.min(startMs, now - durationMin * min - 60000);
    const endedMs = clampedStart + durationMin * min;
    studySessions.push({
      id: `s_${crypto.randomUUID().slice(0, 8)}`,
      sessionKey: `seed_${userId}_${daysAgo}_${hourOfDay}_${durationMin}`,
      userId,
      roomId,
      roomName,
      mode,
      startedAtMs: clampedStart,
      endedAtMs: endedMs,
      durationMs: durationMin * min,
      dateKey: getDateKey(clampedStart, 0),
      completed: true,
    });
  };

  // Today (daysAgo = 0) verified sessions so Daily Leaderboard & Recap feel rich
  pushSession('u_aarav', 'r_night_owls', 'Night Owls Lounge', 'pomodoro', 0, 2, 110);
  pushSession('u_aarav', 'r_night_owls', 'Night Owls Lounge', 'countdown', 0, 9, 95);
  pushSession('u_aarav', 'r_exam_sprint', 'Exam Sprint', 'stopwatch', 0, 14, 72);

  pushSession('u_priya', 'r_calm_coding', 'Quiet Desk Club', 'pomodoro', 0, 6, 85);
  pushSession('u_priya', 'r_night_owls', 'Night Owls Lounge', 'pomodoro', 0, 10, 90);
  pushSession('u_priya', 'r_calm_coding', 'Quiet Desk Club', 'countdown', 0, 15, 55);

  pushSession('u_kabir', 'r_night_owls', 'Night Owls Lounge', 'pomodoro', 0, 11, 105);
  pushSession('u_kabir', 'r_exam_sprint', 'Exam Sprint', 'pomodoro', 0, 16, 80);

  pushSession('u_maya', 'r_calm_coding', 'Quiet Desk Club', 'countdown', 0, 8, 70);
  pushSession('u_maya', 'r_night_owls', 'Night Owls Lounge', 'pomodoro', 0, 13, 65);

  pushSession('u_rohan', 'r_exam_sprint', 'Exam Sprint', 'pomodoro', 0, 10, 60);
  pushSession('u_rohan', 'r_sunday_rev', 'Sunday Revision', 'stopwatch', 0, 15, 50);

  pushSession('u_meera', 'r_calm_coding', 'Quiet Desk Club', 'pomodoro', 0, 5, 75);
  pushSession('u_dev', 'r_exam_sprint', 'Exam Sprint', 'countdown', 0, 12, 48);

  // Past 6 days of the week (gives real activeDays, Night Owl, Early Bird, Consistency, Team Player)
  for (let day = 1; day <= 6; day++) {
    // Aarav: Night Owl + Focus Champion + Team Player
    pushSession('u_aarav', 'r_night_owls', 'Night Owls Lounge', 'pomodoro', day, 23, 85 + (day % 3) * 15);
    pushSession('u_aarav', 'r_exam_sprint', 'Exam Sprint', 'countdown', day, 15, 75);
    // Priya: High consistency (every single day!)
    pushSession('u_priya', 'r_calm_coding', 'Quiet Desk Club', 'pomodoro', day, 7, 70 + (day % 2) * 20);
    pushSession('u_priya', 'r_night_owls', 'Night Owls Lounge', 'pomodoro', day, 16, 60);
    // Kabir: Solid focus across 5 days
    if (day !== 3) {
      pushSession('u_kabir', 'r_night_owls', 'Night Owls Lounge', 'pomodoro', day, 20, 80);
      pushSession('u_kabir', 'r_calm_coding', 'Quiet Desk Club', 'stopwatch', day, 13, 45);
    }
    // Maya: Steady & Comeback award (big jump vs last week)
    pushSession('u_maya', 'r_calm_coding', 'Quiet Desk Club', 'pomodoro', day, 11, 75 + (day % 2) * 15);
    pushSession('u_maya', 'r_sunday_rev', 'Sunday Revision', 'countdown', day, 17, 50);
    // Rohan: 4 active days
    if (day % 2 === 0 || day === 1) {
      pushSession('u_rohan', 'r_exam_sprint', 'Exam Sprint', 'pomodoro', day, 14, 70);
    }
    // Meera: Early Bird (5-6 AM every day)
    pushSession('u_meera', 'r_calm_coding', 'Quiet Desk Club', 'pomodoro', day, 5, 68);
    // Dev: 5 active days
    if (day !== 5) {
      pushSession('u_dev', 'r_exam_sprint', 'Exam Sprint', 'stopwatch', day, 18, 62);
    }
  }

  // Previous week sessions (days 8..13) so Comeback Award is genuinely computed!
  for (let day = 8; day <= 13; day++) {
    pushSession('u_aarav', 'r_night_owls', 'Night Owls Lounge', 'pomodoro', day, 22, 110);
    pushSession('u_priya', 'r_calm_coding', 'Quiet Desk Club', 'pomodoro', day, 8, 95);
    pushSession('u_kabir', 'r_night_owls', 'Night Owls Lounge', 'pomodoro', day, 19, 80);
    // Maya studied less last week -> earns the Comeback Award naturally!
    if (day === 9 || day === 12) {
      pushSession('u_maya', 'r_calm_coding', 'Quiet Desk Club', 'pomodoro', day, 12, 35);
    }
    pushSession('u_rohan', 'r_exam_sprint', 'Exam Sprint', 'pomodoro', day, 15, 60);
    pushSession('u_meera', 'r_calm_coding', 'Quiet Desk Club', 'pomodoro', day, 6, 55);
    pushSession('u_dev', 'r_exam_sprint', 'Exam Sprint', 'countdown', day, 17, 50);
  }

  const rooms: StoredRoom[] = [
    {
      id: 'r_night_owls',
      code: 'PDP-101N',
      name: 'Night Owls Lounge',
      description: 'Late-night chill focus room. Cameras off, timers on, friendly break chats.',
      topic: 'Open Study',
      isPrivate: false,
      ownerId: 'u_aarav',
      memberIds: ['u_aarav', 'u_priya', 'u_kabir', 'u_maya'],
      createdAt: new Date(now - 14 * 86400000).toISOString(),
      lastActiveAt: new Date(now).toISOString(),
      joinedAt: {
        u_aarav: now - 42 * min,
        u_priya: now - 31 * min,
        u_kabir: now - 19 * min,
        u_maya: now - 12 * min,
      },
      timers: {
        u_aarav: {
          mode: 'pomodoro',
          phase: 'focus',
          status: 'studying',
          startedAtMs: now - 18 * min - 24000,
          accumulatedMs: 0,
          targetDurationMs: 25 * min,
          pomodoroFocusMs: 25 * min,
          pomodoroBreakMs: 5 * min,
          sessionKey: 'live_aarav_1',
          updatedAtMs: now,
        },
        u_priya: {
          mode: 'stopwatch',
          phase: 'focus',
          status: 'studying',
          startedAtMs: now - 46 * min - 11000,
          accumulatedMs: 0,
          targetDurationMs: 0,
          pomodoroFocusMs: 25 * min,
          pomodoroBreakMs: 5 * min,
          sessionKey: 'live_priya_1',
          updatedAtMs: now,
        },
        u_kabir: {
          mode: 'pomodoro',
          phase: 'break',
          status: 'break',
          startedAtMs: now - 2 * min - 18000,
          accumulatedMs: 0,
          targetDurationMs: 5 * min,
          pomodoroFocusMs: 25 * min,
          pomodoroBreakMs: 5 * min,
          sessionKey: 'live_kabir_1',
          updatedAtMs: now,
        },
        u_maya: {
          mode: 'countdown',
          phase: 'focus',
          status: 'studying',
          startedAtMs: now - 29 * min - 45000,
          accumulatedMs: 0,
          targetDurationMs: 50 * min,
          pomodoroFocusMs: 50 * min,
          pomodoroBreakMs: 10 * min,
          sessionKey: 'live_maya_1',
          updatedAtMs: now,
        },
      },
    },
    {
      id: 'r_exam_sprint',
      code: 'PDP-204E',
      name: 'Exam Sprint',
      description: 'Structured 50/10 Pomodoro blocks for finals and problem sets.',
      topic: 'Finals Prep',
      isPrivate: false,
      ownerId: 'u_rohan',
      memberIds: ['u_rohan', 'u_dev'],
      createdAt: new Date(now - 9 * 86400000).toISOString(),
      lastActiveAt: new Date(now - 4 * min).toISOString(),
      joinedAt: {
        u_rohan: now - 28 * min,
        u_dev: now - 20 * min,
      },
      timers: {
        u_rohan: {
          mode: 'pomodoro',
          phase: 'focus',
          status: 'studying',
          startedAtMs: now - 14 * min - 8000,
          accumulatedMs: 0,
          targetDurationMs: 50 * min,
          pomodoroFocusMs: 50 * min,
          pomodoroBreakMs: 10 * min,
          sessionKey: 'live_rohan_1',
          updatedAtMs: now,
        },
        u_dev: {
          mode: 'countdown',
          phase: 'focus',
          status: 'paused',
          startedAtMs: null,
          accumulatedMs: 21 * min + 30000,
          targetDurationMs: 45 * min,
          pomodoroFocusMs: 25 * min,
          pomodoroBreakMs: 5 * min,
          sessionKey: 'live_dev_1',
          updatedAtMs: now,
        },
      },
    },
    {
      id: 'r_calm_coding',
      code: 'PDP-318Q',
      name: 'Quiet Desk Club',
      description: 'Reading, essays, coding projects, and quiet company all day.',
      topic: 'Deep Focus',
      isPrivate: false,
      ownerId: 'u_priya',
      memberIds: ['u_meera'],
      createdAt: new Date(now - 12 * 86400000).toISOString(),
      lastActiveAt: new Date(now - 15 * min).toISOString(),
      joinedAt: {
        u_meera: now - 50 * min,
      },
      timers: {
        u_meera: {
          mode: 'stopwatch',
          phase: 'focus',
          status: 'studying',
          startedAtMs: now - 35 * min - 19000,
          accumulatedMs: 0,
          targetDurationMs: 0,
          pomodoroFocusMs: 25 * min,
          pomodoroBreakMs: 5 * min,
          sessionKey: 'live_meera_1',
          updatedAtMs: now,
        },
      },
    },
    {
      id: 'r_sunday_rev',
      code: 'PDP-409R',
      name: 'Sunday Revision',
      description: 'Catching up on weak topics together without stress.',
      topic: 'Revision',
      isPrivate: false,
      ownerId: 'u_maya',
      memberIds: [],
      createdAt: new Date(now - 6 * 86400000).toISOString(),
      lastActiveAt: new Date(now - 2 * hr).toISOString(),
      joinedAt: {},
      timers: {},
    },
  ];

  const messages: Record<string, ChatMessage[]> = {
    r_night_owls: [
      {
        id: 'm_1',
        roomId: 'r_night_owls',
        userId: 'u_aarav',
        username: 'aarav',
        displayName: 'Aarav',
        avatarUrl: '/src/assets/images/avatar_aarav_1798342805956.jpg',
        initials: 'AA',
        accentColor: '#A78BFA',
        text: 'Starting a fresh 25m sprint on graph traversal. Drop your goals here if you want.',
        createdAt: new Date(now - 18 * min).toISOString(),
        createdAtMs: now - 18 * min,
      },
      {
        id: 'm_2',
        roomId: 'r_night_owls',
        userId: 'u_priya',
        username: 'priya',
        displayName: 'Priya',
        avatarUrl: '/src/assets/images/avatar_priya_1798342805717.jpg',
        initials: 'PR',
        accentColor: '#60A5FA',
        text: 'Finishing my floor plan annotations before dinner ☕',
        createdAt: new Date(now - 15 * min).toISOString(),
        createdAtMs: now - 15 * min,
      },
      {
        id: 'm_3',
        roomId: 'r_night_owls',
        userId: 'u_kabir',
        username: 'kabir',
        displayName: 'Kabir',
        avatarUrl: '/src/assets/images/avatar_kabir_1798342805631.jpg',
        initials: 'KA',
        accentColor: '#8B5CF6',
        text: 'Just finished a round, taking 5 to grab water. Keep going team!',
        createdAt: new Date(now - 3 * min).toISOString(),
        createdAtMs: now - 3 * min,
      },
      {
        id: 'm_4',
        roomId: 'r_night_owls',
        userId: 'u_maya',
        username: 'maya',
        displayName: 'Maya',
        avatarUrl: '/src/assets/images/avatar_maya_1798342804402.jpg',
        initials: 'MA',
        accentColor: '#7C93F5',
        text: 'Same here, halfway through chapter 7. This room keeps me off my phone.',
        createdAt: new Date(now - 1 * min).toISOString(),
        createdAtMs: now - 1 * min,
      },
    ],
    r_exam_sprint: [
      {
        id: 'm_e1',
        roomId: 'r_exam_sprint',
        userId: 'u_rohan',
        username: 'rohan',
        displayName: 'Rohan',
        avatarUrl: '/src/assets/images/avatar_rohan_1798342807543.jpg',
        initials: 'RO',
        accentColor: '#5FA8D3',
        text: 'Doing 50/10 rounds for thermodynamics. Jump in whenever.',
        createdAt: new Date(now - 14 * min).toISOString(),
        createdAtMs: now - 14 * min,
      },
    ],
    r_calm_coding: [
      {
        id: 'm_c1',
        roomId: 'r_calm_coding',
        userId: 'u_meera',
        username: 'meera',
        displayName: 'Meera',
        avatarUrl: null,
        initials: 'ME',
        accentColor: '#C084FC',
        text: 'Drafting essay outline quietly for the next hour.',
        createdAt: new Date(now - 30 * min).toISOString(),
        createdAtMs: now - 30 * min,
      },
    ],
    r_sunday_rev: [],
  };

  return {
    users,
    tokens: [],
    rooms,
    messages,
    studySessions,
    friendships: [
      {
        id: 'fr_1',
        fromUserId: 'u_aarav',
        toUserId: 'u_priya',
        status: 'accepted',
        createdAt: new Date(now - 20 * 86400000).toISOString(),
        updatedAt: new Date(now - 20 * 86400000).toISOString(),
      },
      {
        id: 'fr_2',
        fromUserId: 'u_aarav',
        toUserId: 'u_kabir',
        status: 'accepted',
        createdAt: new Date(now - 18 * 86400000).toISOString(),
        updatedAt: new Date(now - 18 * 86400000).toISOString(),
      },
    ],
    recentRoomsByUser: {},
    exams: [],
    settingsByUser: {},
  };
}

const DATABASE_URL = process.env.DATABASE_URL?.trim() || '';
let pgAdapter: PostgresStoreAdapter | null = null;
if (DATABASE_URL) {
  try {
    pgAdapter = new PostgresStoreAdapter(DATABASE_URL);
  } catch (err) {
    console.warn(
      'Invalid DATABASE_URL format — falling back to local JSON store:',
      err instanceof Error ? err.message : 'Unknown error'
    );
    pgAdapter = null;
  }
}
const storeAdapter = createStoreAdapter<DataStore>(DATA_DIR);
let store: DataStore = createEmptyStore();

function normalizeStore(parsed: DataStore): DataStore {
  if (!Array.isArray(parsed.tokens)) parsed.tokens = [];
  if (!parsed.messages || typeof parsed.messages !== 'object') parsed.messages = {};
  if (!Array.isArray(parsed.studySessions)) parsed.studySessions = [];
  if (!Array.isArray(parsed.friendships)) parsed.friendships = [];
  if (!parsed.recentRoomsByUser || typeof parsed.recentRoomsByUser !== 'object') {
    parsed.recentRoomsByUser = {};
  }
  if (!Array.isArray(parsed.exams)) parsed.exams = [];
  if (!parsed.settingsByUser || typeof parsed.settingsByUser !== 'object') {
    parsed.settingsByUser = {};
  }
  return parsed;
}

function loadStore(): DataStore {
  return storeAdapter.load(
    () => (PUBLIC_LAUNCH ? createEmptyStore() : createSeedStore()),
    normalizeStore
  );
}

let saveTimer: NodeJS.Timeout | null = null;
function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    saveStoreNow(store);
  }, 400);
}

function saveStoreNow(data: DataStore) {
  if (pgAdapter) {
    void pgAdapter.save(data);
    return;
  }
  storeAdapter.save(data);
}

// Initialize local JSON immediately so module state is always ready;
// startServer() replaces `store` from PostgreSQL when DATABASE_URL connects.
if (!pgAdapter) {
  store = loadStore();
}

// ---------- Live Presence & Socket Tracking ----------

interface ConnectedSocket {
  ws: WebSocket;
  userId: string | null;
  authToken: string | null;
  roomId: string | null;
  tzOffset: number;
  id: string;
  chatTimestamps: number[];
}

const sockets = new Set<ConnectedSocket>();
const SEED_ACTIVE_IDS = PUBLIC_LAUNCH
  ? new Set<string>()
  : new Set(['u_aarav', 'u_priya', 'u_kabir', 'u_maya', 'u_rohan', 'u_meera', 'u_dev']);

function isUserLiveOnline(userId: string): boolean {
  if (SEED_ACTIVE_IDS.has(userId)) return true;
  for (const s of sockets) {
    if (s.userId === userId && s.ws.readyState === WebSocket.OPEN) return true;
  }
  return false;
}

function isUserOnlineInRoom(userId: string, roomId: string): boolean {
  if (SEED_ACTIVE_IDS.has(userId)) return true;
  for (const s of sockets) {
    if (s.userId === userId && s.roomId === roomId && s.ws.readyState === WebSocket.OPEN) {
      return true;
    }
  }
  return false;
}

function getUserActiveRoomAndStatus(userId: string): {
  roomId: string | null;
  roomName: string | null;
  status: ParticipantStatus;
} {
  for (const room of store.rooms) {
    if (room.memberIds.includes(userId)) {
      const t = room.timers[userId];
      const online = isUserLiveOnline(userId);
      const status: ParticipantStatus = online ? (t?.status || 'idle') : 'offline';
      return {
        roomId: room.id,
        roomName: room.name,
        status,
      };
    }
  }
  return {
    roomId: null,
    roomName: null,
    status: isUserLiveOnline(userId) ? 'idle' : 'offline',
  };
}

function computeUserStreak(userId: string, tzOffset = 0): number {
  const daySet = new Set<string>();
  for (const s of store.studySessions) {
    if (s.userId === userId && s.durationMs >= 60000) {
      daySet.add(getDateKey(s.startedAtMs, tzOffset));
    }
  }
  let streak = 0;
  const now = Date.now();
  // Allow streak to start from today or yesterday
  const todayKey = getDateKey(now, tzOffset);
  const startOffset = daySet.has(todayKey) ? 0 : 1;
  for (let i = startOffset; i < 60; i++) {
    const k = getDateKey(now - i * 86400000, tzOffset);
    if (daySet.has(k)) {
      streak++;
    } else {
      break;
    }
  }
  return streak;
}

const TWO_DAYS_MS = 48 * 3600000;

function getUserSettings(userId: string): UserSettings {
  const saved = store.settingsByUser[userId];
  return {
    examsEnabled: saved?.examsEnabled ?? true,
    examMarksPromptEnabled: saved?.examMarksPromptEnabled ?? true,
  };
}

function partitionUserExams(userId: string, nowMs = Date.now()): ExamsResponse {
  const settings = getUserSettings(userId);
  const mine = store.exams.filter((e) => e.userId === userId);
  const upcoming = mine
    .filter((e) => e.examAtMs > nowMs)
    .sort((a, b) => a.examAtMs - b.examAtMs);
  const recentlyFinished = mine
    .filter(
      (e) =>
        e.examAtMs <= nowMs &&
        nowMs - e.examAtMs < TWO_DAYS_MS &&
        e.marksObtained === null &&
        !e.marksSkipped
    )
    .sort((a, b) => b.examAtMs - a.examAtMs);
  const pendingMarks = settings.examMarksPromptEnabled
    ? mine
        .filter(
          (e) =>
            e.examAtMs <= nowMs &&
            nowMs - e.examAtMs >= TWO_DAYS_MS &&
            e.marksObtained === null &&
            !e.marksSkipped
        )
        .sort((a, b) => b.examAtMs - a.examAtMs)
    : [];
  const completed = mine
    .filter((e) => e.marksObtained !== null)
    .sort((a, b) => b.examAtMs - a.examAtMs);

  return {
    settings,
    upcoming,
    recentlyFinished,
    pendingMarks,
    completed,
    serverTime: nowMs,
  };
}

function toPublicUser(u: StoredUser, includePresence = true): PublicUser {
  const base: PublicUser = {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    avatarUrl: safeAvatarUrl(u.avatarUrl),
    bio: u.bio,
    major: u.major,
    initials: u.initials,
    accentColor: u.accentColor,
    streakDays: computeUserStreak(u.id),
    createdAt: u.createdAt,
  };
  if (includePresence) {
    const online = isUserLiveOnline(u.id);
    const active = getUserActiveRoomAndStatus(u.id);
    base.isOnline = online;
    base.currentStatus = active.status;
    base.currentRoomId = active.roomId;
    base.currentRoomName = active.roomName;
  }
  return base;
}

function getTodayStudyStats(userId: string, tzOffset = 0): { ms: number; sessions: number } {
  const todayKey = getDateKey(Date.now(), tzOffset);
  let ms = 0;
  let sessions = 0;
  for (const s of store.studySessions) {
    if (s.userId === userId && getDateKey(s.startedAtMs, tzOffset) === todayKey) {
      ms += s.durationMs;
      if (s.completed) sessions++;
    }
  }
  return { ms, sessions };
}

function getActiveSegmentMs(timer: TimerState, nowMs: number): number {
  if (timer.startedAtMs === null) return 0;
  const rawElapsed = Math.max(0, nowMs - timer.startedAtMs);
  if (timer.mode === 'stopwatch') {
    // Cap single unclosed stopwatch segment at 6h to prevent runaway idle tabs
    return Math.min(rawElapsed, 6 * 3600000);
  }
  const remainingTarget = Math.max(0, timer.targetDurationMs - timer.accumulatedMs);
  return Math.min(rawElapsed, remainingTarget);
}

function commitActiveStudySegment(
  userId: string,
  room: StoredRoom,
  timer: TimerState,
  nowMs: number,
  completed: boolean
): boolean {
  if (timer.status !== 'studying' || timer.phase !== 'focus' || timer.startedAtMs === null) {
    return false;
  }
  const clampedMs = getActiveSegmentMs(timer, nowMs);
  if (clampedMs < 10000) {
    // Skip accidental <10s taps to keep leaderboards accurate
    return false;
  }
  const dedupeKey = `${timer.sessionKey}_${timer.startedAtMs}`;
  if (store.studySessions.some((s) => s.sessionKey === dedupeKey)) {
    return false;
  }
  const record: StudySessionRecord = {
    id: `s_${crypto.randomUUID().slice(0, 10)}`,
    sessionKey: dedupeKey,
    userId,
    roomId: room.id,
    roomName: room.name,
    mode: timer.mode,
    startedAtMs: timer.startedAtMs,
    endedAtMs: timer.startedAtMs + clampedMs,
    durationMs: clampedMs,
    dateKey: getDateKey(timer.startedAtMs, 0),
    completed,
  };
  store.studySessions.push(record);
  return true;
}

function buildRoomSummary(room: StoredRoom): StudyRoomSummary {
  const owner = store.users.find((u) => u.id === room.ownerId);
  const previewParticipants = room.memberIds
    .map((id) => {
      const u = store.users.find((usr) => usr.id === id);
      if (!u) return null;
      const t = room.timers[id];
      const online = isUserOnlineInRoom(id, room.id);
      return {
        displayName: u.displayName,
        avatarUrl: safeAvatarUrl(u.avatarUrl),
        initials: u.initials,
        accentColor: u.accentColor,
        status: (online ? t?.status || 'idle' : 'offline') as ParticipantStatus,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .slice(0, 6);

  let onlineCount = 0;
  let studyingCount = 0;
  for (const id of room.memberIds) {
    if (isUserOnlineInRoom(id, room.id)) {
      onlineCount++;
      if (room.timers[id]?.status === 'studying') studyingCount++;
    }
  }

  return {
    id: room.id,
    code: room.code,
    name: room.name,
    description: room.description,
    topic: room.topic,
    isPrivate: room.isPrivate,
    ownerId: room.ownerId,
    ownerName: owner?.displayName || 'Host',
    participantCount: room.memberIds.length,
    onlineCount,
    studyingCount,
    createdAt: room.createdAt,
    lastActiveAt: room.lastActiveAt,
    previewParticipants,
  };
}

function buildRoomParticipants(room: StoredRoom, tzOffset = 0): RoomParticipant[] {
  const list: RoomParticipant[] = [];
  for (const uid of room.memberIds) {
    const u = store.users.find((usr) => usr.id === uid);
    if (!u) continue;
    const online = isUserOnlineInRoom(uid, room.id);
    const timer = room.timers[uid] || defaultTimer();
    const today = getTodayStudyStats(uid, tzOffset);
    list.push({
      user: toPublicUser(u, false),
      timer: {
        ...timer,
        status: online ? timer.status : 'offline',
      },
      todayStudyMs: today.ms,
      todaySessions: today.sessions,
      joinedAtMs: room.joinedAt[uid] || Date.now(),
      isOnline: online,
    });
  }
  return list.sort((a, b) => {
    const rank = (s: ParticipantStatus) =>
      s === 'studying' ? 0 : s === 'break' ? 1 : s === 'paused' ? 2 : s === 'idle' ? 3 : 4;
    const diff = rank(a.timer.status) - rank(b.timer.status);
    if (diff !== 0) return diff;
    return a.joinedAtMs - b.joinedAtMs;
  });
}

function broadcastToRoom(roomId: string, payload: Record<string, unknown>) {
  const json = JSON.stringify({ ...payload, serverTime: Date.now() });
  for (const s of sockets) {
    if (s.roomId === roomId && s.ws.readyState === WebSocket.OPEN) {
      s.ws.send(json);
    }
  }
}

function broadcastParticipantUpdate(room: StoredRoom) {
  const serverTime = Date.now();
  const roomSummary = buildRoomSummary(room);
  const cacheByTz = new Map<number, string>();
  for (const s of sockets) {
    if (s.roomId !== room.id || s.ws.readyState !== WebSocket.OPEN) continue;
    const tz = s.tzOffset;
    let payloadJson = cacheByTz.get(tz);
    if (!payloadJson) {
      payloadJson = JSON.stringify({
        type: 'room:participants',
        roomId: room.id,
        room: roomSummary,
        participants: buildRoomParticipants(room, tz),
        serverTime,
      });
      cacheByTz.set(tz, payloadJson);
    }
    s.ws.send(payloadJson);
  }
}

// ---------- Leaderboard Calculators (Strictly from recorded studySessions) ----------

function computeDailyLeaderboard(dateKey: string, tzOffset = 0): DailyLeaderboardResponse {
  const totals = new Map<string, { ms: number; sessions: number }>();
  for (const s of store.studySessions) {
    if (getDateKey(s.startedAtMs, tzOffset) !== dateKey) continue;
    const cur = totals.get(s.userId) || { ms: 0, sessions: 0 };
    cur.ms += s.durationMs;
    if (s.completed) cur.sessions += 1;
    totals.set(s.userId, cur);
  }

  const entries: DailyLeaderboardEntry[] = [];
  for (const [userId, stat] of totals.entries()) {
    const u = store.users.find((usr) => usr.id === userId);
    if (!u || stat.ms <= 0) continue;
    entries.push({
      rank: 0,
      user: toPublicUser(u, true),
      totalMs: stat.ms,
      completedSessions: stat.sessions,
    });
  }

  entries.sort((a, b) => b.totalMs - a.totalMs || b.completedSessions - a.completedSessions);
  entries.forEach((e, idx) => {
    e.rank = idx + 1;
  });

  const groupTotalMs = entries.reduce((sum, e) => sum + e.totalMs, 0);
  const totalSessions = entries.reduce((sum, e) => sum + e.completedSessions, 0);
  const mvp = entries[0] || null;

  const formatHrsMin = (ms: number) => {
    const totalM = Math.floor(ms / 60000);
    const h = Math.floor(totalM / 60);
    const m = totalM % 60;
    return h > 0 ? `${h}h ${m}m` : `${m}m`;
  };

  const recapMessages: string[] = [];
  if (mvp) {
    recapMessages.push(`Today's MVP: ${mvp.user.displayName} — ${formatHrsMin(mvp.totalMs)}!`);
  }
  recapMessages.push(
    entries.length === 0
      ? 'No study sessions logged yet today — start the first one!'
      : `You studied alongside ${entries.length} ${entries.length === 1 ? 'person' : 'people'} today.`
  );
  if (groupTotalMs > 0) {
    const roundedHrs = Math.round(groupTotalMs / 3600000);
    recapMessages.push(
      groupTotalMs < 3600000
        ? `Your group accumulated ${formatHrsMin(groupTotalMs)} of focus!`
        : `Your group accumulated ${roundedHrs} ${roundedHrs === 1 ? 'hour' : 'hours'} of focus!`
    );
  }
  recapMessages.push('Small steps, big progress.');

  const todayKey = getDateKey(Date.now(), tzOffset);
  const label = dateKey === todayKey ? 'Today' : dateKey;

  return {
    dateKey,
    label,
    serverTime: Date.now(),
    entries,
    recap: {
      mvpName: mvp?.user.displayName || null,
      mvpMs: mvp?.totalMs || 0,
      groupTotalMs,
      activePeopleCount: entries.length,
      totalSessions,
      messages: recapMessages,
    },
  };
}

function computeWeeklyLeaderboard(
  viewerUserId: string | null,
  tzOffset = 0
): WeeklyLeaderboardResponse {
  const { weekStartKey, weekEndKey, dayKeys, prevDayKeys, weekLabel } = getMondayStartKey(
    Date.now(),
    tzOffset
  );
  const dayIndexMap = new Map<string, number>();
  dayKeys.forEach((k, i) => dayIndexMap.set(k, i));
  const prevSet = new Set(prevDayKeys);

  interface Agg {
    totalMs: number;
    prevMs: number;
    sessions: number;
    dailyMs: number[];
    lateNightMs: number; // 21:00 - 03:59
    earlyBirdMs: number; // 04:00 - 08:59
    roomCount: Set<string>;
  }

  const aggMap = new Map<string, Agg>();
  const ensure = (uid: string) => {
    let a = aggMap.get(uid);
    if (!a) {
      a = {
        totalMs: 0,
        prevMs: 0,
        sessions: 0,
        dailyMs: [0, 0, 0, 0, 0, 0, 0],
        lateNightMs: 0,
        earlyBirdMs: 0,
        roomCount: new Set(),
      };
      aggMap.set(uid, a);
    }
    return a;
  };

  for (const s of store.studySessions) {
    const dk = getDateKey(s.startedAtMs, tzOffset);
    const idx = dayIndexMap.get(dk);
    if (idx !== undefined) {
      const a = ensure(s.userId);
      a.totalMs += s.durationMs;
      a.dailyMs[idx] += s.durationMs;
      if (s.completed) a.sessions += 1;
      a.roomCount.add(s.roomId);
      const hr = getLocalHour(s.startedAtMs, tzOffset);
      if (hr >= 21 || hr < 4) a.lateNightMs += s.durationMs;
      if (hr >= 4 && hr < 9) a.earlyBirdMs += s.durationMs;
    } else if (prevSet.has(dk)) {
      const a = ensure(s.userId);
      a.prevMs += s.durationMs;
    }
  }

  const entries: WeeklyLeaderboardEntry[] = [];
  for (const [uid, a] of aggMap.entries()) {
    const u = store.users.find((usr) => usr.id === uid);
    if (!u || a.totalMs <= 0) continue;
    const activeDays = a.dailyMs.filter((ms) => ms > 0).length;
    entries.push({
      rank: 0,
      user: toPublicUser(u, true),
      totalMs: a.totalMs,
      previousWeekMs: a.prevMs,
      activeDays,
      completedSessions: a.sessions,
      dailyBreakdownMs: a.dailyMs,
    });
  }

  entries.sort(
    (a, b) =>
      b.totalMs - a.totalMs ||
      b.activeDays - a.activeDays ||
      b.completedSessions - a.completedSessions
  );
  entries.forEach((e, i) => {
    e.rank = i + 1;
  });

  const groupTotalMs = entries.reduce((sum, e) => sum + e.totalMs, 0);
  const totalSessions = entries.reduce((sum, e) => sum + e.completedSessions, 0);
  const avgActiveDays =
    entries.length > 0
      ? Number((entries.reduce((sum, e) => sum + e.activeDays, 0) / entries.length).toFixed(1))
      : 0;

  const fmtHrs = (ms: number) => `${(ms / 3600000).toFixed(1)}h`;

  const awards: WeeklyAward[] = [];
  if (entries.length > 0) {
    // 1. Consistency Award — most active days, then steady sessions
    const consistencyPick = [...entries].sort(
      (a, b) => b.activeDays - a.activeDays || b.completedSessions - a.completedSessions
    )[0];
    awards.push({
      id: 'consistency',
      title: 'The Consistency Award',
      subtitle: 'Most consistent study days this week',
      recipient: consistencyPick.user,
      metricLabel: `${consistencyPick.activeDays} / 7 days active`,
      accent: '#A78BFA',
    });

    // 2. Night Owl — most late-night focus
    const nightPick = [...entries]
      .map((e) => ({ e, ms: aggMap.get(e.user.id)?.lateNightMs || 0 }))
      .sort((a, b) => b.ms - a.ms)[0];
    if (nightPick && nightPick.ms > 0) {
      awards.push({
        id: 'night_owl',
        title: 'The Night Owl',
        subtitle: 'Most study time during late hours',
        recipient: nightPick.e.user,
        metricLabel: `${fmtHrs(nightPick.ms)} after 9 PM`,
        accent: '#8B5CF6',
      });
    }

    // 3. Early Bird — most early morning focus
    const earlyPick = [...entries]
      .map((e) => ({ e, ms: aggMap.get(e.user.id)?.earlyBirdMs || 0 }))
      .sort((a, b) => b.ms - a.ms)[0];
    if (earlyPick && earlyPick.ms > 0) {
      awards.push({
        id: 'early_bird',
        title: 'The Early Bird',
        subtitle: 'Most study time during early hours',
        recipient: earlyPick.e.user,
        metricLabel: `${fmtHrs(earlyPick.ms)} before 9 AM`,
        accent: '#60A5FA',
      });
    }

    // 4. Comeback Award — biggest positive improvement vs last week
    const comebackPick = [...entries]
      .map((e) => ({ e, delta: e.totalMs - e.previousWeekMs }))
      .sort((a, b) => b.delta - a.delta)[0];
    if (comebackPick) {
      awards.push({
        id: 'comeback',
        title: 'The Comeback Award',
        subtitle: 'Biggest jump in activity from last week',
        recipient: comebackPick.e.user,
        metricLabel:
          comebackPick.delta > 0
            ? `+${fmtHrs(comebackPick.delta)} vs last week`
            : 'Strong steady return',
        accent: '#E8B948',
      });
    }

    // 5. Focus Champion — highest total weekly study time
    const focusPick = entries[0];
    awards.push({
      id: 'focus_champion',
      title: 'The Focus Champion',
      subtitle: 'Highest verified study time this week',
      recipient: focusPick.user,
      metricLabel: `${fmtHrs(focusPick.totalMs)} total focus`,
      accent: '#B9A2FB',
    });

    // 6. Team Player — most distinct group rooms + sessions
    const teamPick = [...entries]
      .map((e) => ({
        e,
        rooms: aggMap.get(e.user.id)?.roomCount.size || 0,
      }))
      .sort((a, b) => b.rooms - a.rooms || b.e.completedSessions - a.e.completedSessions)[0];
    awards.push({
      id: 'team_player',
      title: 'The Team Player',
      subtitle: 'Most group study participation',
      recipient: teamPick.e.user,
      metricLabel: `${teamPick.rooms} rooms · ${teamPick.e.completedSessions} sessions`,
      accent: '#7DB8FC',
    });
  }

  let personalCard: WeeklyLeaderboardResponse['personalCard'] = null;
  const targetId = viewerUserId || entries[0]?.user.id || null;
  if (targetId) {
    const u = store.users.find((usr) => usr.id === targetId);
    if (u) {
      const entry = entries.find((e) => e.user.id === targetId);
      const earnedAwards = awards
        .filter((a) => a.recipient.id === targetId)
        .map((a) => a.title);
      const activeDays = entry?.activeDays || 0;
      const totalHrsRounded = Math.round(groupTotalMs / 3600000);
      const groupSummary =
        groupTotalMs <= 0
          ? 'Start the first session of the week with your friends!'
          : groupTotalMs < 3600000
          ? `You and your friends put in ${Math.max(1, Math.floor(groupTotalMs / 60000))}m this week!`
          : `You and your friends put in ${totalHrsRounded} ${totalHrsRounded === 1 ? 'hour' : 'hours'} this week!`;
      let encouragement = 'Every session counted. Keep going.';
      if (activeDays >= 6) {
        encouragement = `You showed up ${activeDays} days this week. That's impressive!`;
      } else if (activeDays >= 4) {
        encouragement = 'Your consistency is becoming your superpower.';
      } else if (activeDays >= 1) {
        encouragement = 'Showing up is half the win. Glad you studied with us.';
      }
      personalCard = {
        user: toPublicUser(u, true),
        totalMs: entry?.totalMs || 0,
        activeDays,
        completedSessions: entry?.completedSessions || 0,
        rank: entry?.rank || null,
        earnedAwards,
        encouragement,
        groupLine: groupSummary,
      };
    }
  }

  return {
    weekStartKey,
    weekEndKey,
    weekLabel,
    serverTime: Date.now(),
    entries,
    groupStats: {
      totalMs: groupTotalMs,
      activeStudents: entries.length,
      totalSessions,
      averageActiveDays: avgActiveDays,
    },
    awards,
    personalCard,
  };
}

// ---------- Auth Middleware ----------

interface AuthedRequest extends Request {
  user?: StoredUser;
  authToken?: string;
  authSource?: 'bearer' | 'cookie';
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const rawVal = part.slice(eq + 1).trim();
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

function isSecureRequest(req: http.IncomingMessage): boolean {
  const forwardedProto = req.headers['x-forwarded-proto'];
  if (typeof forwardedProto === 'string') {
    return forwardedProto.split(',')[0].trim().toLowerCase() === 'https';
  }
  return Boolean((req.socket as { encrypted?: boolean } | undefined)?.encrypted);
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const secure = isSecureRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${SESSION_MAX_AGE_SECONDS}`,
  ];
  if (secure) {
    // AI Studio runs previews inside an HTTPS iframe; SameSite=None + Partitioned keeps cookies scoped & reliable.
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const secure = isSecureRequest(req);
  const parts = [`${SESSION_COOKIE_NAME}=`, 'Path=/', 'HttpOnly', 'Max-Age=0'];
  if (secure) {
    parts.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    parts.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', parts.join('; '));
}

function getExpectedHost(req: http.IncomingMessage): string {
  const forwardedHost = req.headers['x-forwarded-host'];
  if (typeof forwardedHost === 'string' && forwardedHost.trim()) {
    return forwardedHost.split(',')[0].trim().toLowerCase();
  }
  return String(req.headers.host || '').trim().toLowerCase();
}

function isOriginAllowedForHost(req: http.IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (typeof origin !== 'string' || !origin) return false;
  const expectedHost = getExpectedHost(req);
  if (!expectedHost) return false;
  try {
    const parsed = new URL(origin);
    return parsed.host.toLowerCase() === expectedHost;
  } catch {
    return false;
  }
}

function getUserByToken(token: string | undefined): StoredUser | null {
  if (!token) return null;
  const now = Date.now();
  const hashed = hashSessionToken(token);
  const sess = store.tokens.find(
    (t) => (t.token === hashed || t.token === token) && t.expiresAtMs > now
  );
  if (!sess) return null;
  return store.users.find((u) => u.id === sess.userId) || null;
}

function extractToken(req: Request): { token?: string; source?: 'bearer' | 'cookie' } {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    const bearer = header.slice('Bearer '.length).trim();
    if (bearer) return { token: bearer, source: 'bearer' };
  }
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken) {
    return { token: cookieToken, source: 'cookie' };
  }
  return {};
}

function verifyCsrfForCookieMutation(req: Request, res: Response, next: NextFunction) {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    next();
    return;
  }
  const { source } = extractToken(req);
  if (source !== 'cookie') {
    next();
    return;
  }
  const customHeader = req.headers['x-requested-with'];
  if (customHeader === 'PadiDaParama' || isOriginAllowedForHost(req)) {
    next();
    return;
  }
  res.status(403).json({ error: 'Cross-site request rejected.' });
}

function attachUserOptional(req: AuthedRequest, _res: Response, next: NextFunction) {
  const { token, source } = extractToken(req);
  const user = getUserByToken(token);
  if (user) {
    req.user = user;
    req.authToken = token;
    req.authSource = source;
  }
  next();
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const { token, source } = extractToken(req);
  const user = getUserByToken(token);
  if (!user) {
    res.status(401).json({ error: 'Please sign in to continue.' });
    return;
  }
  req.user = user;
  req.authToken = token;
  req.authSource = source;
  next();
}

// ---------- Sliding-window Rate Limiter ----------

const rateLimitBuckets = new Map<string, number[]>();

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function createRateLimiter(bucketName: string, maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    const key = `${bucketName}:${getClientIp(req)}`;
    const recent = (rateLimitBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - recent[0])) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        error: `Too many requests. Please wait ${retryAfterSec}s and try again.`,
      });
      return;
    }
    recent.push(now);
    rateLimitBuckets.set(key, recent);
    next();
  };
}

const signupLimiter = createRateLimiter('auth_signup', 8, 60000);
const loginLimiter = createRateLimiter('auth_login', 10, 60000);
const guestLimiter = createRateLimiter('auth_guest', 12, 60000);

// Periodically prune stale IP buckets so memory stays bounded
setInterval(() => {
  const now = Date.now();
  for (const [key, timestamps] of rateLimitBuckets.entries()) {
    const alive = timestamps.filter((ts) => now - ts < 120000);
    if (alive.length === 0) {
      rateLimitBuckets.delete(key);
    } else {
      rateLimitBuckets.set(key, alive);
    }
  }
}, 60000).unref();

function issueToken(userId: string): string {
  const token = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(token);
  const now = Date.now();
  // Prune expired tokens opportunistically and store only the SHA-256 hash
  store.tokens = store.tokens.filter((t) => t.expiresAtMs > now);
  store.tokens.push({
    token: tokenHash,
    userId,
    createdAtMs: now,
    expiresAtMs: now + 14 * 86400000,
  });
  scheduleSave();
  return token;
}

function recordRecentRoom(userId: string, roomId: string) {
  const prev = store.recentRoomsByUser[userId] || [];
  store.recentRoomsByUser[userId] = [roomId, ...prev.filter((id) => id !== roomId)].slice(0, 6);
}

// ---------- Timer Action Handler (Server-Authoritative) ----------

function applyTimerAction(
  userId: string,
  room: StoredRoom,
  action: string,
  payload: Record<string, unknown>
): { timer: TimerState; sessionLogged: boolean } {
  const now = Date.now();
  const current = room.timers[userId] || defaultTimer(now);
  let sessionLogged = false;

  switch (action) {
    case 'start': {
      if (current.status === 'studying' || current.status === 'break') {
        return { timer: current, sessionLogged: false };
      }
      const isBreak = current.phase === 'break';
      room.timers[userId] = {
        ...current,
        status: isBreak ? 'break' : 'studying',
        startedAtMs: now,
        sessionKey: current.accumulatedMs > 0 ? current.sessionKey : crypto.randomUUID(),
        updatedAtMs: now,
      };
      break;
    }
    case 'pause': {
      if (current.status !== 'studying' && current.status !== 'break') {
        return { timer: current, sessionLogged: false };
      }
      const elapsedSegment = getActiveSegmentMs(current, now);
      if (current.status === 'studying' && current.phase === 'focus') {
        sessionLogged = commitActiveStudySegment(userId, room, current, now, false);
      }
      room.timers[userId] = {
        ...current,
        status: 'paused',
        startedAtMs: null,
        accumulatedMs:
          current.mode === 'stopwatch'
            ? current.accumulatedMs + elapsedSegment
            : Math.min(current.targetDurationMs, current.accumulatedMs + elapsedSegment),
        updatedAtMs: now,
      };
      break;
    }
    case 'resume': {
      if (current.status !== 'paused' && current.status !== 'idle') {
        return { timer: current, sessionLogged: false };
      }
      room.timers[userId] = {
        ...current,
        status: current.phase === 'break' ? 'break' : 'studying',
        startedAtMs: now,
        updatedAtMs: now,
      };
      break;
    }
    case 'reset': {
      if (current.status === 'studying' && current.phase === 'focus') {
        // Only treat reset as a completed session for open-ended stopwatches;
        // countdown/pomodoro resets log elapsed duration without inflating completed counts.
        sessionLogged = commitActiveStudySegment(
          userId,
          room,
          current,
          now,
          current.mode === 'stopwatch'
        );
      }
      const resetDuration =
        current.mode === 'stopwatch'
          ? 0
          : current.phase === 'break'
          ? current.pomodoroBreakMs
          : current.targetDurationMs || current.pomodoroFocusMs;
      room.timers[userId] = {
        ...current,
        status: 'idle',
        startedAtMs: null,
        accumulatedMs: 0,
        targetDurationMs: resetDuration,
        sessionKey: crypto.randomUUID(),
        updatedAtMs: now,
      };
      break;
    }
    case 'complete': {
      if (current.phase === 'focus' && current.status === 'studying') {
        sessionLogged = commitActiveStudySegment(userId, room, current, now, true);
      }
      if (current.mode === 'pomodoro') {
        const nextPhase: TimerPhase = current.phase === 'focus' ? 'break' : 'focus';
        room.timers[userId] = {
          ...current,
          phase: nextPhase,
          status: 'idle',
          startedAtMs: null,
          accumulatedMs: 0,
          targetDurationMs:
            nextPhase === 'break' ? current.pomodoroBreakMs : current.pomodoroFocusMs,
          sessionKey: crypto.randomUUID(),
          updatedAtMs: now,
        };
      } else {
        room.timers[userId] = {
          ...current,
          status: 'idle',
          startedAtMs: null,
          accumulatedMs: 0,
          sessionKey: crypto.randomUUID(),
          updatedAtMs: now,
        };
      }
      break;
    }
    case 'switch_phase': {
      const targetPhase: TimerPhase = payload.phase === 'break' ? 'break' : 'focus';
      if (current.status === 'studying' && current.phase === 'focus' && targetPhase === 'break') {
        sessionLogged = commitActiveStudySegment(userId, room, current, now, true);
      }
      const targetMs =
        current.mode === 'stopwatch'
          ? 0
          : targetPhase === 'break'
          ? current.pomodoroBreakMs
          : current.pomodoroFocusMs;
      room.timers[userId] = {
        ...current,
        phase: targetPhase,
        status: 'idle',
        startedAtMs: null,
        accumulatedMs: 0,
        targetDurationMs: targetMs,
        sessionKey: crypto.randomUUID(),
        updatedAtMs: now,
      };
      break;
    }
    case 'configure': {
      if (current.status === 'studying' && current.phase === 'focus') {
        sessionLogged = commitActiveStudySegment(userId, room, current, now, false);
      }
      const allowedModes: TimerMode[] = ['stopwatch', 'countdown', 'pomodoro'];
      const mode: TimerMode = allowedModes.includes(payload.mode as TimerMode)
        ? (payload.mode as TimerMode)
        : current.mode;

      const focusMinRaw = Number(payload.focusMinutes);
      const breakMinRaw = Number(payload.breakMinutes);
      const focusMinutes = Number.isFinite(focusMinRaw)
        ? Math.min(240, Math.max(1, Math.round(focusMinRaw)))
        : Math.round(current.pomodoroFocusMs / 60000);
      const breakMinutes = Number.isFinite(breakMinRaw)
        ? Math.min(60, Math.max(1, Math.round(breakMinRaw)))
        : Math.round(current.pomodoroBreakMs / 60000);

      const pomodoroFocusMs = focusMinutes * 60000;
      const pomodoroBreakMs = breakMinutes * 60000;
      const phase: TimerPhase = mode === 'stopwatch' ? 'focus' : 'focus';
      const targetDurationMs = mode === 'stopwatch' ? 0 : pomodoroFocusMs;

      room.timers[userId] = {
        mode,
        phase,
        status: 'idle',
        startedAtMs: null,
        accumulatedMs: 0,
        targetDurationMs,
        pomodoroFocusMs,
        pomodoroBreakMs,
        sessionKey: crypto.randomUUID(),
        updatedAtMs: now,
      };
      break;
    }
    default:
      return { timer: current, sessionLogged: false };
  }

  room.lastActiveAt = new Date(now).toISOString();
  scheduleSave();
  return { timer: room.timers[userId], sessionLogged };
}

// ---------- Express App Setup ----------

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '64kb' }));
app.use('/api', verifyCsrfForCookieMutation);

// Public preview for Landing Page
app.get('/api/public/preview', (req, res) => {
  const tzOffset = Number(req.query.tzOffset || 0);
  const safeTz = Number.isFinite(tzOffset) ? tzOffset : 0;
  const featured = store.rooms.find((r) => !r.isPrivate) || null;
  const daily = computeDailyLeaderboard(getDateKey(Date.now(), safeTz), safeTz);
  const activeStudentsCount = new Set(
    store.rooms.flatMap((r) => r.memberIds.filter((id) => isUserLiveOnline(id)))
  ).size;

  const response: PublicPreviewResponse = {
    serverTime: Date.now(),
    featuredRoom: featured ? buildRoomSummary(featured) : null,
    previewTiles: featured ? buildRoomParticipants(featured, safeTz).slice(0, 4) : [],
    dailyPreview: daily.entries.slice(0, 4),
    activeStudentsCount,
    totalFocusTodayMs: daily.recap.groupTotalMs,
    allowGuestLogin: ALLOW_GUEST_LOGIN,
    publicLaunch: PUBLIC_LAUNCH,
  };
  res.json(response);
});

// Auth routes
app.post('/api/auth/signup', signupLimiter, (req, res) => {
  const displayName = sanitizeText(req.body?.displayName, 36);
  const rawUsername = sanitizeText(req.body?.username, 24).toLowerCase().replace(/[^a-z0-9_]/g, '');
  const email = sanitizeText(req.body?.email, 120).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const major = sanitizeText(req.body?.major, 48) || 'Student';

  if (displayName.length < 2) {
    res.status(400).json({ error: 'Display name must be at least 2 characters.' });
    return;
  }
  if (rawUsername.length < 2) {
    res.status(400).json({ error: 'Username must be at least 2 letters or numbers.' });
    return;
  }
  if (!email.includes('@') || email.length < 5) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (password.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters.' });
    return;
  }
  if (store.users.some((u) => u.username === rawUsername)) {
    res.status(409).json({ error: 'That username is already taken.' });
    return;
  }
  if (store.users.some((u) => u.email === email)) {
    res.status(409).json({ error: 'An account with that email already exists.' });
    return;
  }

  const { hash, salt } = hashPassword(password);
  const user: StoredUser = {
    id: `u_${crypto.randomUUID().slice(0, 10)}`,
    username: rawUsername,
    displayName,
    email,
    passwordHash: hash,
    passwordSalt: salt,
    avatarUrl: null,
    bio: 'Studying together on Padi da Parama.',
    major,
    initials: makeInitials(displayName),
    accentColor: ACCENTS[crypto.randomInt(0, ACCENTS.length)],
    createdAt: new Date().toISOString(),
  };

  store.users.push(user);
  const token = issueToken(user.id);
  setSessionCookie(req, res, token);
  scheduleSave();

  res.status(201).json({
    token,
    user: { ...toPublicUser(user, true), settings: getUserSettings(user.id) },
    serverTime: Date.now(),
  });
});

app.post('/api/auth/login', loginLimiter, (req, res) => {
  const identifier = sanitizeText(req.body?.identifier || req.body?.email, 120).toLowerCase();
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!identifier || !password) {
    res.status(400).json({ error: 'Please enter your username/email and password.' });
    return;
  }
  const user = store.users.find(
    (u) => !u.isGuest && (u.email === identifier || u.username === identifier)
  );
  if (!user || !verifyPassword(password, user.passwordHash, user.passwordSalt)) {
    res.status(401).json({ error: 'Invalid credentials. Please try again.' });
    return;
  }
  const token = issueToken(user.id);
  setSessionCookie(req, res, token);
  res.json({
    token,
    user: { ...toPublicUser(user, true), settings: getUserSettings(user.id) },
    serverTime: Date.now(),
  });
});

app.post('/api/auth/guest', guestLimiter, (req, res) => {
  if (!ALLOW_GUEST_LOGIN) {
    res.status(403).json({ error: 'Guest sign-in is disabled. Please create an account.' });
    return;
  }
  const requestedName = sanitizeText(req.body?.displayName, 28) || 'Guest Student';
  const suffix = crypto.randomInt(100, 999);
  const slug = requestedName
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, 12) || 'student';
  const { hash, salt } = hashPassword(crypto.randomBytes(24).toString('hex'));

  const user: StoredUser = {
    id: `u_g_${crypto.randomUUID().slice(0, 8)}`,
    username: `${slug}${suffix}`,
    displayName: requestedName,
    email: `${slug}${suffix}@guest.local`,
    passwordHash: hash,
    passwordSalt: salt,
    avatarUrl: null,
    bio: 'Just dropped in to focus together.',
    major: 'Study Crew',
    initials: makeInitials(requestedName),
    accentColor: ACCENTS[crypto.randomInt(0, ACCENTS.length)],
    isGuest: true,
    createdAt: new Date().toISOString(),
  };

  store.users.push(user);
  if (!PUBLIC_LAUNCH) {
    // Pre-connect guest with Aarav & Priya so Friends Studying widget feels alive right away in preview mode
    store.friendships.push({
      id: `fr_${crypto.randomUUID().slice(0, 8)}`,
      fromUserId: user.id,
      toUserId: 'u_aarav',
      status: 'accepted',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    store.friendships.push({
      id: `fr_${crypto.randomUUID().slice(0, 8)}`,
      fromUserId: user.id,
      toUserId: 'u_priya',
      status: 'accepted',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    store.recentRoomsByUser[user.id] = ['r_night_owls', 'r_exam_sprint'];
    // Seed one upcoming exam and one past exam awaiting marks so guests can experience both flows right away
    const guestNow = Date.now();
    store.exams.push(
    {
      id: `ex_${crypto.randomUUID().slice(0, 8)}`,
      userId: user.id,
      subject: 'Operating Systems Midterm',
      examAtMs: guestNow + 4 * 86400000 + 6 * 3600000,
      notes: 'Processes, scheduling, deadlocks, virtual memory',
      maxMarks: 100,
      marksObtained: null,
      marksSkipped: false,
      createdAt: new Date(guestNow).toISOString(),
    },
    {
      id: `ex_${crypto.randomUUID().slice(0, 8)}`,
      userId: user.id,
      subject: 'Linear Algebra Quiz',
      examAtMs: guestNow - 52 * 3600000,
      notes: 'Eigenvalues and matrix transformations',
      maxMarks: 50,
      marksObtained: null,
      marksSkipped: false,
      createdAt: new Date(guestNow - 7 * 86400000).toISOString(),
    },
    // Scored past exams so the Analysis results line graph is immediately informative
    {
      id: `ex_${crypto.randomUUID().slice(0, 8)}`,
      userId: user.id,
      subject: 'Physics Test',
      examAtMs: guestNow - 24 * 86400000,
      notes: 'Mechanics and waves',
      maxMarks: 100,
      marksObtained: 78,
      marksSkipped: false,
      createdAt: new Date(guestNow - 28 * 86400000).toISOString(),
    },
    {
      id: `ex_${crypto.randomUUID().slice(0, 8)}`,
      userId: user.id,
      subject: 'Discrete Math Midterm',
      examAtMs: guestNow - 15 * 86400000,
      notes: 'Graph theory and combinatorics',
      maxMarks: 100,
      marksObtained: 86,
      marksSkipped: false,
      createdAt: new Date(guestNow - 20 * 86400000).toISOString(),
    },
    {
      id: `ex_${crypto.randomUUID().slice(0, 8)}`,
      userId: user.id,
      subject: 'Data Structures Quiz',
      examAtMs: guestNow - 8 * 86400000,
      notes: 'Trees, heaps, and hashing',
      maxMarks: 50,
      marksObtained: 46,
      marksSkipped: false,
      createdAt: new Date(guestNow - 12 * 86400000).toISOString(),
    }
  );

  // Seed realistic monthly study sessions for the guest so the Analysis line graph feels alive
  const sampleMins = [95, 130, 60, 0, 145, 110, 170, 80, 0, 125, 155, 90, 140, 115];
  for (let i = 0; i < sampleMins.length; i++) {
    const mins = sampleMins[i];
    if (mins <= 0) continue;
    const daysAgo = sampleMins.length - i;
    const startMs = guestNow - daysAgo * 86400000 - 2 * 3600000;
    const durationMs = mins * 60000;
    store.studySessions.push({
      id: `s_${crypto.randomUUID().slice(0, 10)}`,
      sessionKey: `guest_seed_${user.id}_${daysAgo}`,
      userId: user.id,
      roomId: 'r_night_owls',
      roomName: 'Night Owls Lounge',
      mode: i % 2 === 0 ? 'pomodoro' : 'countdown',
      startedAtMs: startMs,
      endedAtMs: startMs + durationMs,
      durationMs,
      dateKey: getDateKey(startMs, 0),
      completed: true,
      });
    }
  }

  const token = issueToken(user.id);
  setSessionCookie(req, res, token);
  scheduleSave();
  res.status(201).json({
    token,
    user: { ...toPublicUser(user, true), settings: getUserSettings(user.id) },
    serverTime: Date.now(),
  });
});

app.post('/api/auth/logout', attachUserOptional, (req: AuthedRequest, res) => {
  if (req.authToken) {
    const tokenHash = hashSessionToken(req.authToken);
    store.tokens = store.tokens.filter(
      (t) => t.token !== tokenHash && t.token !== req.authToken
    );
    // Immediately revoke authentication on any open WebSocket using this session token
    const affectedRooms = new Set<string>();
    for (const s of sockets) {
      if (s.authToken === req.authToken) {
        if (s.roomId) affectedRooms.add(s.roomId);
        s.userId = null;
        s.authToken = null;
        if (s.ws.readyState === WebSocket.OPEN) {
          s.ws.send(JSON.stringify({ type: 'auth:error', error: 'Signed out' }));
        }
      }
    }
    for (const roomId of affectedRooms) {
      const room = store.rooms.find((r) => r.id === roomId);
      if (room) broadcastParticipantUpdate(room);
    }
    scheduleSave();
  }
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({
    user: { ...toPublicUser(req.user!, true), settings: getUserSettings(req.user!.id) },
    serverTime: Date.now(),
  });
});

// Dashboard
app.get('/api/dashboard', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const tzOffset = Number(req.query.tzOffset || 0);
  const safeTz = Number.isFinite(tzOffset) ? tzOffset : 0;
  const today = getTodayStudyStats(user.id, safeTz);
  const weekly = computeWeeklyLeaderboard(user.id, safeTz);
  const weeklyEntry = weekly.entries.find((e) => e.user.id === user.id);

  // Friends currently studying
  const friendIds = new Set<string>();
  for (const fr of store.friendships) {
    if (fr.status !== 'accepted') continue;
    if (fr.fromUserId === user.id) friendIds.add(fr.toUserId);
    if (fr.toUserId === user.id) friendIds.add(fr.fromUserId);
  }
  const friendsStudying = Array.from(friendIds)
    .map((id) => store.users.find((u) => u.id === id))
    .filter((u): u is StoredUser => Boolean(u))
    .map((u) => toPublicUser(u, true))
    .filter((u) => u.isOnline)
    .sort((a, b) => (a.currentStatus === 'studying' ? -1 : b.currentStatus === 'studying' ? 1 : 0));

  const recentIds =
    store.recentRoomsByUser[user.id] ||
    (PUBLIC_LAUNCH ? [] : ['r_night_owls', 'r_exam_sprint', 'r_calm_coding']);
  const recentRooms = recentIds
    .map((id) => store.rooms.find((r) => r.id === id))
    .filter((r): r is StoredRoom => Boolean(r))
    .map(buildRoomSummary);

  const achievements: DashboardResponse['recentAchievements'] = [];
  if (today.sessions >= 1) {
    achievements.push({
      id: 'ach_first',
      title: 'Session Started Today',
      subtitle: `${today.sessions} verified session${today.sessions === 1 ? '' : 's'} logged`,
    });
  }
  const streak = computeUserStreak(user.id, safeTz);
  if (streak >= 2) {
    achievements.push({
      id: 'ach_streak',
      title: `${streak}-Day Study Streak`,
      subtitle: 'Consistency builds quiet momentum',
    });
  }
  const earned = weekly.awards.filter((a) => a.recipient.id === user.id);
  for (const a of earned.slice(0, 2)) {
    achievements.push({
      id: `ach_${a.id}`,
      title: a.title,
      subtitle: a.metricLabel,
    });
  }
  if (achievements.length === 0) {
    achievements.push({
      id: 'ach_welcome',
      title: 'Welcome to Padi da Parama',
      subtitle: 'Join any live room and start your first timer to earn awards',
    });
  }

  const examOverview = partitionUserExams(user.id);
  const response: DashboardResponse = {
    user: { ...toPublicUser(user, true), settings: examOverview.settings },
    todayStudyMs: today.ms,
    todaySessions: today.sessions,
    dailyGoalMs: 2 * 3600000,
    weeklyRank: weeklyEntry?.rank || null,
    weeklyTotalParticipants: weekly.entries.length,
    weeklyStudyMs: weeklyEntry?.totalMs || 0,
    friendsStudying,
    recentRooms,
    recentAchievements: achievements,
    settings: examOverview.settings,
    nextExam: examOverview.settings.examsEnabled ? examOverview.upcoming[0] || null : null,
    pendingMarksExams:
      examOverview.settings.examsEnabled && examOverview.settings.examMarksPromptEnabled
        ? examOverview.pendingMarks
        : [],
    serverTime: examOverview.serverTime,
  };
  res.json(response);
});

// Rooms
app.get('/api/rooms', attachUserOptional, (req: AuthedRequest, res) => {
  const userId = req.user?.id || null;
  const visible = store.rooms
    .filter((r) => !r.isPrivate || (userId && (r.ownerId === userId || r.memberIds.includes(userId))))
    .map(buildRoomSummary)
    .sort((a, b) => b.onlineCount - a.onlineCount || b.studyingCount - a.studyingCount);
  res.json({ rooms: visible, serverTime: Date.now() });
});

app.post('/api/rooms', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const name = sanitizeText(req.body?.name, 48);
  const description = sanitizeText(req.body?.description, 140) || 'A quiet space to focus together.';
  const topic = sanitizeText(req.body?.topic, 28) || 'Open Study';
  const isPrivate = Boolean(req.body?.isPrivate);

  if (name.length < 2) {
    res.status(400).json({ error: 'Room name must be at least 2 characters.' });
    return;
  }

  let code = generateRoomCode();
  while (store.rooms.some((r) => r.code === code)) {
    code = generateRoomCode();
  }

  const now = Date.now();
  const room: StoredRoom = {
    id: `r_${crypto.randomUUID().slice(0, 10)}`,
    code,
    name,
    description,
    topic,
    isPrivate,
    ownerId: user.id,
    memberIds: [user.id],
    createdAt: new Date(now).toISOString(),
    lastActiveAt: new Date(now).toISOString(),
    timers: {
      [user.id]: defaultTimer(now),
    },
    joinedAt: {
      [user.id]: now,
    },
  };

  store.rooms.unshift(room);
  store.messages[room.id] = [];
  recordRecentRoom(user.id, room.id);
  scheduleSave();

  res.status(201).json({
    room: buildRoomSummary(room),
    detail: {
      room: buildRoomSummary(room),
      participants: buildRoomParticipants(room),
      messages: [],
      serverTime: now,
    },
  });
});

app.post('/api/rooms/join', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const rawCode = sanitizeText(req.body?.code || req.body?.roomId, 48).toUpperCase();
  const room = store.rooms.find(
    (r) => r.code.toUpperCase() === rawCode || r.id.toUpperCase() === rawCode
  );
  if (!room) {
    res.status(404).json({ error: 'No room found with that code or invite link.' });
    return;
  }
  const now = Date.now();
  if (!room.memberIds.includes(user.id)) {
    room.memberIds.push(user.id);
    room.joinedAt[user.id] = now;
  }
  if (!room.timers[user.id]) {
    room.timers[user.id] = defaultTimer(now);
  }
  room.lastActiveAt = new Date(now).toISOString();
  recordRecentRoom(user.id, room.id);
  scheduleSave();
  broadcastParticipantUpdate(room);

  res.json({
    room: buildRoomSummary(room),
    detail: {
      room: buildRoomSummary(room),
      participants: buildRoomParticipants(room),
      messages: store.messages[room.id] || [],
      serverTime: now,
    },
  });
});

app.post('/api/rooms/:roomId/leave', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const room = store.rooms.find((r) => r.id === req.params.roomId);
  if (!room) {
    res.status(404).json({ error: 'Room not found.' });
    return;
  }
  const timer = room.timers[user.id];
  if (timer && timer.status === 'studying') {
    commitActiveStudySegment(user.id, room, timer, Date.now(), false);
  }
  room.memberIds = room.memberIds.filter((id) => id !== user.id);
  delete room.joinedAt[user.id];
  delete room.timers[user.id];
  scheduleSave();
  broadcastParticipantUpdate(room);
  res.json({ ok: true });
});

app.get('/api/rooms/:roomId', attachUserOptional, (req: AuthedRequest, res) => {
  const lookup = req.params.roomId.toUpperCase();
  const room = store.rooms.find(
    (r) => r.id.toUpperCase() === lookup || r.code.toUpperCase() === lookup
  );
  if (!room) {
    res.status(404).json({ error: 'Room not found.' });
    return;
  }
  if (
    room.isPrivate &&
    (!req.user || (room.ownerId !== req.user.id && !room.memberIds.includes(req.user.id)))
  ) {
    res.status(403).json({ error: 'This room is private. Join with an invite code.' });
    return;
  }
  const tzOffset = Number(req.query.tzOffset || 0);
  const safeTz = Number.isFinite(tzOffset) ? tzOffset : 0;

  if (req.user) {
    recordRecentRoom(req.user.id, room.id);
  }

  const detail: RoomDetail = {
    room: buildRoomSummary(room),
    participants: buildRoomParticipants(room, safeTz),
    messages: (store.messages[room.id] || []).slice(-120),
    serverTime: Date.now(),
  };
  res.json(detail);
});

// Leaderboards
app.get('/api/leaderboards/daily', (req, res) => {
  const tzOffset = Number(req.query.tzOffset || 0);
  const safeTz = Number.isFinite(tzOffset) ? tzOffset : 0;
  const requestedDate =
    typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
      ? req.query.date
      : getDateKey(Date.now(), safeTz);
  res.json(computeDailyLeaderboard(requestedDate, safeTz));
});

app.get('/api/leaderboards/weekly', attachUserOptional, (req: AuthedRequest, res) => {
  const tzOffset = Number(req.query.tzOffset || 0);
  const safeTz = Number.isFinite(tzOffset) ? tzOffset : 0;
  res.json(computeWeeklyLeaderboard(req.user?.id || null, safeTz));
});

// User Search & Profile
app.get('/api/users/search', requireAuth, (req: AuthedRequest, res) => {
  const q = sanitizeText(req.query.q, 48).toLowerCase();
  const matches = store.users
    .filter((u) => {
      if (u.id === req.user!.id) return false;
      if (!q) return !u.isGuest;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        u.major.toLowerCase().includes(q)
      );
    })
    .slice(0, 16)
    .map((u) => toPublicUser(u, true));
  res.json({ users: matches });
});

app.get('/api/users/:idOrUsername/profile', attachUserOptional, (req: AuthedRequest, res) => {
  const key = req.params.idOrUsername.toLowerCase();
  const target = store.users.find(
    (u) => u.id.toLowerCase() === key || u.username.toLowerCase() === key
  );
  if (!target) {
    res.status(404).json({ error: 'Student profile not found.' });
    return;
  }

  const tzOffset = Number(req.query.tzOffset || 0);
  const safeTz = Number.isFinite(tzOffset) ? tzOffset : 0;
  const userSessions = store.studySessions.filter((s) => s.userId === target.id);
  const totalStudyMs = userSessions.reduce((sum, s) => sum + s.durationMs, 0);
  const totalSessions = userSessions.filter((s) => s.completed).length;
  const today = getTodayStudyStats(target.id, safeTz);
  const weekly = computeWeeklyLeaderboard(target.id, safeTz);
  const weekEntry = weekly.entries.find((e) => e.user.id === target.id);

  const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const weeklyDailyMs = dayNames.map((day, idx) => ({
    day,
    ms: weekEntry?.dailyBreakdownMs[idx] || 0,
  }));

  const daily = computeDailyLeaderboard(getDateKey(Date.now(), safeTz), safeTz);
  const dailyEntry = daily.entries.find((e) => e.user.id === target.id);

  const pastPositions: UserProfileResponse['pastPositions'] = [];
  if (dailyEntry) {
    pastPositions.push({
      period: 'Today',
      type: 'Daily',
      rank: dailyEntry.rank,
      totalMs: dailyEntry.totalMs,
    });
  }
  if (weekEntry) {
    pastPositions.push({
      period: weekly.weekLabel,
      type: 'Weekly',
      rank: weekEntry.rank,
      totalMs: weekEntry.totalMs,
    });
  }

  const earnedAwards = weekly.awards
    .filter((a) => a.recipient.id === target.id)
    .map((a) => ({
      id: a.id,
      title: a.title,
      metricLabel: a.metricLabel,
      weekLabel: weekly.weekLabel,
    }));

  const streakDays = computeUserStreak(target.id, safeTz);
  const achievements: UserProfileResponse['achievements'] = [];
  if (totalSessions >= 10) {
    achievements.push({
      id: 'ach_10',
      title: 'Steady Momentum',
      description: `Completed ${totalSessions} verified study sessions`,
      period: 'All time',
    });
  }
  if (streakDays >= 3) {
    achievements.push({
      id: 'ach_streak_3',
      title: `${streakDays}-Day Streak`,
      description: 'Showed up consistently day after day',
      period: 'Current',
    });
  }
  if (weekEntry && weekEntry.activeDays >= 5) {
    achievements.push({
      id: 'ach_week_5',
      title: 'Reliable Regular',
      description: `Active ${weekEntry.activeDays} out of 7 days this week`,
      period: weekly.weekLabel,
    });
  }
  if (dailyEntry && dailyEntry.rank <= 3) {
    achievements.push({
      id: 'ach_podium',
      title: `Daily Top ${dailyEntry.rank}`,
      description: 'Finished on today’s podium',
      period: 'Today',
    });
  }

  let friendshipStatus: UserProfileResponse['friendshipStatus'] = 'none';
  let friendRequestId: string | undefined;
  if (req.user) {
    if (req.user.id === target.id) {
      friendshipStatus = 'self';
    } else {
      const fr = store.friendships.find(
        (f) =>
          (f.fromUserId === req.user!.id && f.toUserId === target.id) ||
          (f.fromUserId === target.id && f.toUserId === req.user!.id)
      );
      if (fr) {
        if (fr.status === 'accepted') {
          friendshipStatus = 'friends';
        } else if (fr.status === 'pending') {
          friendshipStatus = fr.fromUserId === req.user.id ? 'outgoing' : 'incoming';
          friendRequestId = fr.id;
        }
      }
    }
  }

  const profile: UserProfileResponse = {
    user: toPublicUser(target, true),
    totalStudyMs,
    totalSessions,
    todayStudyMs: today.ms,
    weeklyStudyMs: weekEntry?.totalMs || 0,
    weeklyDailyMs,
    streakDays,
    achievements,
    pastPositions,
    earnedAwards,
    friendshipStatus,
    friendRequestId,
  };
  res.json(profile);
});

// Profile Bio/DisplayName Update
app.patch('/api/users/me', requireAuth, (req: AuthedRequest, res) => {
  const user = req.user!;
  const displayName = sanitizeText(req.body?.displayName, 36);
  const bio = sanitizeText(req.body?.bio, 140);
  const major = sanitizeText(req.body?.major, 48);
  if (displayName.length >= 2) {
    user.displayName = displayName;
    user.initials = makeInitials(displayName);
  }
  if (typeof req.body?.bio === 'string') user.bio = bio;
  if (major.length >= 2) user.major = major;
  scheduleSave();
  res.json({ user: toPublicUser(user, true) });
});

// Friends
app.get('/api/friends', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.user!.id;
  const friends: FriendEntry[] = [];
  const incomingRequests: FriendRequestEntry[] = [];
  const outgoingRequests: FriendRequestEntry[] = [];

  for (const fr of store.friendships) {
    if (fr.fromUserId !== uid && fr.toUserId !== uid) continue;
    const fromUser = store.users.find((u) => u.id === fr.fromUserId);
    const toUser = store.users.find((u) => u.id === fr.toUserId);
    if (!fromUser || !toUser) continue;

    if (fr.status === 'accepted') {
      const other = fr.fromUserId === uid ? toUser : fromUser;
      friends.push({
        user: toPublicUser(other, true),
        since: fr.updatedAt,
      });
    } else if (fr.status === 'pending') {
      const entry: FriendRequestEntry = {
        id: fr.id,
        from: toPublicUser(fromUser, true),
        to: toPublicUser(toUser, true),
        status: fr.status,
        createdAt: fr.createdAt,
      };
      if (fr.toUserId === uid) incomingRequests.push(entry);
      else outgoingRequests.push(entry);
    }
  }

  const response: FriendsResponse = { friends, incomingRequests, outgoingRequests };
  res.json(response);
});

app.post('/api/friends/request', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.user!.id;
  const targetId = sanitizeText(req.body?.userId, 64);
  if (!targetId || targetId === uid) {
    res.status(400).json({ error: 'Invalid friend request target.' });
    return;
  }
  const target = store.users.find((u) => u.id === targetId);
  if (!target) {
    res.status(404).json({ error: 'Student not found.' });
    return;
  }
  const existing = store.friendships.find(
    (f) =>
      (f.fromUserId === uid && f.toUserId === targetId) ||
      (f.fromUserId === targetId && f.toUserId === uid)
  );
  if (existing) {
    if (existing.status === 'accepted') {
      res.status(409).json({ error: 'You are already friends.' });
      return;
    }
    if (existing.status === 'pending') {
      res.status(409).json({ error: 'Friend request already pending.' });
      return;
    }
    existing.status = 'pending';
    existing.fromUserId = uid;
    existing.toUserId = targetId;
    existing.updatedAt = new Date().toISOString();
    scheduleSave();
    res.json({ ok: true, id: existing.id });
    return;
  }

  const fr: StoredFriendship = {
    id: `fr_${crypto.randomUUID().slice(0, 10)}`,
    fromUserId: uid,
    toUserId: targetId,
    status: 'pending',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  store.friendships.push(fr);
  scheduleSave();
  res.status(201).json({ ok: true, id: fr.id });
});

app.post('/api/friends/respond', requireAuth, (req: AuthedRequest, res) => {
  const uid = req.user!.id;
  const requestId = sanitizeText(req.body?.requestId, 64);
  const decision = req.body?.action === 'accept' ? 'accepted' : 'declined';
  const fr = store.friendships.find((f) => f.id === requestId && f.toUserId === uid);
  if (!fr) {
    res.status(404).json({ error: 'Friend request not found.' });
    return;
  }
  fr.status = decision;
  fr.updatedAt = new Date().toISOString();
  scheduleSave();
  res.json({ ok: true, status: decision });
});

// Upcoming Exams & Marks Check-In
app.get('/api/exams', requireAuth, (req: AuthedRequest, res) => {
  res.json(partitionUserExams(req.user!.id));
});

app.post('/api/exams', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const subject = sanitizeText(req.body?.subject, 80);
  const notes = sanitizeText(req.body?.notes, 200);
  const examAtMs = Number(req.body?.examAtMs);
  const maxMarksRaw = Number(req.body?.maxMarks);
  const maxMarks =
    Number.isFinite(maxMarksRaw) && maxMarksRaw >= 1 && maxMarksRaw <= 10000
      ? Math.round(maxMarksRaw)
      : 100;

  if (subject.length < 2) {
    res.status(400).json({ error: 'Please enter an exam subject or title.' });
    return;
  }
  if (!Number.isFinite(examAtMs) || examAtMs < Date.now() - 365 * 86400000) {
    res.status(400).json({ error: 'Please choose a valid exam date and time.' });
    return;
  }

  const exam: ExamRecord = {
    id: `ex_${crypto.randomUUID().slice(0, 10)}`,
    userId,
    subject,
    examAtMs,
    notes,
    maxMarks,
    marksObtained: null,
    marksSkipped: false,
    createdAt: new Date().toISOString(),
  };

  store.exams.push(exam);
  scheduleSave();
  res.status(201).json({ exam, serverTime: Date.now() });
});

app.delete('/api/exams/:examId', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const idx = store.exams.findIndex(
    (e) => e.id === req.params.examId && e.userId === userId
  );
  if (idx === -1) {
    res.status(404).json({ error: 'Exam not found.' });
    return;
  }
  store.exams.splice(idx, 1);
  scheduleSave();
  res.json({ ok: true });
});

app.post('/api/exams/:examId/marks', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const exam = store.exams.find(
    (e) => e.id === req.params.examId && e.userId === userId
  );
  if (!exam) {
    res.status(404).json({ error: 'Exam not found.' });
    return;
  }

  if (req.body?.action === 'skip') {
    exam.marksSkipped = true;
    scheduleSave();
    res.json({ exam });
    return;
  }

  const maxMarksRaw = Number(req.body?.maxMarks);
  const maxMarks =
    Number.isFinite(maxMarksRaw) && maxMarksRaw >= 1 && maxMarksRaw <= 10000
      ? Math.round(maxMarksRaw)
      : exam.maxMarks;
  const obtainedRaw = Number(req.body?.marksObtained);
  if (!Number.isFinite(obtainedRaw) || obtainedRaw < 0 || obtainedRaw > maxMarks) {
    res.status(400).json({ error: `Marks must be between 0 and ${maxMarks}.` });
    return;
  }

  exam.maxMarks = maxMarks;
  exam.marksObtained = Number(obtainedRaw.toFixed(1));
  exam.marksSkipped = false;
  scheduleSave();
  res.json({ exam });
});

// User Feature Settings
app.get('/api/settings', requireAuth, (req: AuthedRequest, res) => {
  res.json({ settings: getUserSettings(req.user!.id) });
});

app.patch('/api/settings', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const current = getUserSettings(userId);
  const next: UserSettings = {
    examsEnabled:
      typeof req.body?.examsEnabled === 'boolean'
        ? req.body.examsEnabled
        : current.examsEnabled,
    examMarksPromptEnabled:
      typeof req.body?.examMarksPromptEnabled === 'boolean'
        ? req.body.examMarksPromptEnabled
        : current.examMarksPromptEnabled,
  };
  store.settingsByUser[userId] = next;
  scheduleSave();
  res.json({ settings: next });
});

// Monthly Study Time & Exam Results Analysis
app.get('/api/analysis', requireAuth, (req: AuthedRequest, res) => {
  const userId = req.user!.id;
  const tzOffset = Number(req.query.tzOffset || 0);
  const safeTz = Number.isFinite(tzOffset) ? tzOffset : 0;
  const nowLocal = new Date(Date.now() - safeTz * 60000);

  let year = nowLocal.getUTCFullYear();
  let monthIdx = nowLocal.getUTCMonth(); // 0..11
  if (
    typeof req.query.month === 'string' &&
    /^\d{4}-(0[1-9]|1[0-2])$/.test(req.query.month)
  ) {
    const [yStr, mStr] = req.query.month.split('-');
    year = Number(yStr);
    monthIdx = Number(mStr) - 1;
  }

  const monthKey = `${year}-${String(monthIdx + 1).padStart(2, '0')}`;
  const monthNames = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];
  const shortMonths = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const monthLabel = `${monthNames[monthIdx]} ${year}`;
  const daysInMonth = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();

  const dailyTotals = new Map<string, { ms: number; sessions: number }>();
  for (const s of store.studySessions) {
    if (s.userId !== userId) continue;
    const dk = getDateKey(s.startedAtMs, safeTz);
    if (!dk.startsWith(monthKey)) continue;
    const cur = dailyTotals.get(dk) || { ms: 0, sessions: 0 };
    cur.ms += s.durationMs;
    if (s.completed) cur.sessions += 1;
    dailyTotals.set(dk, cur);
  }

  const dailyStudy: AnalysisDailyPoint[] = [];
  let totalMonthMs = 0;
  let activeDays = 0;
  let bestDayLabel: string | null = null;
  let bestDayMs = 0;

  for (let day = 1; day <= daysInMonth; day++) {
    const dateKey = `${monthKey}-${String(day).padStart(2, '0')}`;
    const stat = dailyTotals.get(dateKey) || { ms: 0, sessions: 0 };
    const label = `${shortMonths[monthIdx]} ${day}`;
    totalMonthMs += stat.ms;
    if (stat.ms > 0) {
      activeDays += 1;
      if (stat.ms > bestDayMs) {
        bestDayMs = stat.ms;
        bestDayLabel = label;
      }
    }
    dailyStudy.push({
      dateKey,
      day,
      label,
      ms: stat.ms,
      hours: Number((stat.ms / 3600000).toFixed(2)),
      sessions: stat.sessions,
    });
  }

  const isCurrentMonth =
    year === nowLocal.getUTCFullYear() && monthIdx === nowLocal.getUTCMonth();
  const divisorDays = isCurrentMonth ? Math.max(1, nowLocal.getUTCDate()) : daysInMonth;
  const avgDailyMs = Math.round(totalMonthMs / divisorDays);

  const results: AnalysisResultPoint[] = store.exams
    .filter((e) => e.userId === userId && e.marksObtained !== null)
    .sort((a, b) => a.examAtMs - b.examAtMs)
    .map((e) => {
      const dt = new Date(e.examAtMs - safeTz * 60000);
      const dateLabel = `${shortMonths[dt.getUTCMonth()]} ${dt.getUTCDate()}`;
      const pct = e.maxMarks > 0 ? Math.round(((e.marksObtained || 0) / e.maxMarks) * 1000) / 10 : 0;
      return {
        id: e.id,
        subject: e.subject,
        dateLabel,
        examAtMs: e.examAtMs,
        marksObtained: e.marksObtained || 0,
        maxMarks: e.maxMarks,
        percentage: pct,
      };
    });

  const avgScorePct =
    results.length > 0
      ? Number(
          (results.reduce((sum, r) => sum + r.percentage, 0) / results.length).toFixed(1)
        )
      : null;
  const bestScorePct =
    results.length > 0 ? Math.max(...results.map((r) => r.percentage)) : null;

  const response: AnalysisResponse = {
    monthKey,
    monthLabel,
    dailyStudy,
    results,
    summary: {
      totalMonthMs,
      avgDailyMs,
      bestDayLabel,
      bestDayMs,
      activeDays,
      avgScorePct,
      bestScorePct,
      totalExamsLogged: results.length,
    },
  };
  res.json(response);
});

// Fallback for unknown API routes
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// ---------- HTTP + WebSocket Server ----------

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws, req) => {
  // Authenticate automatically from HttpOnly session cookie when origin matches host
  let initialUserId: string | null = null;
  let initialAuthToken: string | null = null;
  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[SESSION_COOKIE_NAME];
  if (cookieToken && (!req.headers.origin || isOriginAllowedForHost(req))) {
    const cookieUser = getUserByToken(cookieToken);
    if (cookieUser) {
      initialUserId = cookieUser.id;
      initialAuthToken = cookieToken;
    }
  }

  const conn: ConnectedSocket = {
    ws,
    userId: initialUserId,
    authToken: initialAuthToken,
    roomId: null,
    tzOffset: 0,
    id: crypto.randomUUID(),
    chatTimestamps: [],
  };
  sockets.add(conn);

  ws.send(JSON.stringify({ type: 'welcome', serverTime: Date.now() }));

  ws.on('message', (raw) => {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }

    const type = typeof msg.type === 'string' ? msg.type : '';

    if (type === 'ping') {
      ws.send(JSON.stringify({ type: 'pong', serverTime: Date.now() }));
      return;
    }

    if (type === 'auth') {
      const token = typeof msg.token === 'string' ? msg.token : '';
      const user = getUserByToken(token);
      if (user) {
        conn.userId = user.id;
        conn.authToken = token;
        ws.send(JSON.stringify({ type: 'auth:ok', userId: user.id, serverTime: Date.now() }));
      } else {
        conn.userId = null;
        conn.authToken = null;
        ws.send(JSON.stringify({ type: 'auth:error', error: 'Invalid session' }));
      }
      return;
    }

    if (type === 'room:join') {
      const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
      const lookup = roomId.toUpperCase();
      const room = store.rooms.find(
        (r) => r.id.toUpperCase() === lookup || r.code.toUpperCase() === lookup
      );
      if (!room) {
        ws.send(JSON.stringify({ type: 'error', error: 'Room not found.' }));
        return;
      }
      if (
        room.isPrivate &&
        (!conn.userId || (room.ownerId !== conn.userId && !room.memberIds.includes(conn.userId)))
      ) {
        ws.send(JSON.stringify({ type: 'error', error: 'Private room requires an invite code.' }));
        return;
      }

      const rawTz = Number(msg.tzOffset);
      conn.tzOffset = Number.isFinite(rawTz) ? rawTz : 0;
      conn.roomId = room.id;
      const now = Date.now();
      if (conn.userId) {
        if (!room.memberIds.includes(conn.userId)) {
          room.memberIds.push(conn.userId);
          room.joinedAt[conn.userId] = now;
        }
        if (!room.timers[conn.userId]) {
          room.timers[conn.userId] = defaultTimer(now);
        }
        recordRecentRoom(conn.userId, room.id);
        scheduleSave();
      }

      ws.send(
        JSON.stringify({
          type: 'room:state',
          room: buildRoomSummary(room),
          participants: buildRoomParticipants(room, conn.tzOffset),
          messages: (store.messages[room.id] || []).slice(-120),
          serverTime: now,
        })
      );
      broadcastParticipantUpdate(room);
      return;
    }

    if (type === 'room:leave') {
      if (conn.roomId && conn.userId) {
        const room = store.rooms.find((r) => r.id === conn.roomId);
        if (room) {
          broadcastParticipantUpdate(room);
        }
      }
      conn.roomId = null;
      return;
    }

    if (type === 'timer:action') {
      if (!conn.userId || !conn.roomId) {
        ws.send(JSON.stringify({ type: 'error', error: 'Sign in to control your timer.' }));
        return;
      }
      const room = store.rooms.find((r) => r.id === conn.roomId);
      if (!room) return;
      const action = typeof msg.action === 'string' ? msg.action : '';
      const result = applyTimerAction(conn.userId, room, action, msg);

      // Update everyone in the room simultaneously
      broadcastParticipantUpdate(room);
      if (result.sessionLogged) {
        ws.send(JSON.stringify({ type: 'session:logged', serverTime: Date.now() }));
      }
      return;
    }

    if (type === 'chat:send') {
      if (!conn.userId || !conn.roomId) {
        ws.send(JSON.stringify({ type: 'error', error: 'Sign in to send messages.' }));
        return;
      }
      const now = Date.now();
      conn.chatTimestamps = conn.chatTimestamps.filter((ts) => now - ts < 10000);
      if (conn.chatTimestamps.length >= 20) {
        ws.send(
          JSON.stringify({
            type: 'error',
            error: 'Slow down a little — too many messages sent.',
          })
        );
        return;
      }
      conn.chatTimestamps.push(now);

      const room = store.rooms.find((r) => r.id === conn.roomId);
      const user = store.users.find((u) => u.id === conn.userId);
      if (!room || !user) return;
      const text = sanitizeText(msg.text, 500);
      if (!text) return;

      const message: ChatMessage = {
        id: `m_${crypto.randomUUID().slice(0, 10)}`,
        roomId: room.id,
        userId: user.id,
        username: user.username,
        displayName: user.displayName,
        avatarUrl: safeAvatarUrl(user.avatarUrl),
        initials: user.initials,
        accentColor: user.accentColor,
        text,
        createdAt: new Date(now).toISOString(),
        createdAtMs: now,
      };
      if (!store.messages[room.id]) store.messages[room.id] = [];
      store.messages[room.id].push(message);
      if (store.messages[room.id].length > 200) {
        store.messages[room.id] = store.messages[room.id].slice(-200);
      }
      room.lastActiveAt = message.createdAt;
      scheduleSave();
      broadcastToRoom(room.id, { type: 'chat:message', message });
    }
  });

  ws.on('close', () => {
    const prevRoomId = conn.roomId;
    const prevUserId = conn.userId;
    sockets.delete(conn);
    if (prevRoomId && prevUserId) {
      const stillInRoom = Array.from(sockets).some(
        (s) => s.userId === prevUserId && s.roomId === prevRoomId && s.ws.readyState === WebSocket.OPEN
      );
      if (!stillInRoom) {
        const room = store.rooms.find((r) => r.id === prevRoomId);
        if (room) {
          // Broadcast updated online/offline state after disconnect from this room
          broadcastParticipantUpdate(room);
        }
      }
    }
  });
});

// ---------- Vite Dev Middleware or Static Production Build ----------

async function startServer() {
  if (pgAdapter) {
    try {
      store = normalizeStore(
        (await pgAdapter.load(() =>
          PUBLIC_LAUNCH ? createEmptyStore() : createSeedStore()
        )) as DataStore
      );
      console.log(`Storage active: ${pgAdapter.describe()} (publicLaunch=${PUBLIC_LAUNCH})`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Connection failed';
      console.warn(
        `Could not connect to PostgreSQL (${pgAdapter.describe()}): ${msg}. Falling back to local JSON store so the app stays online.`
      );
      await pgAdapter.close().catch(() => {});
      pgAdapter = null;
      store = loadStore();
      console.log(`Storage active: ${storeAdapter.describe()} (publicLaunch=${PUBLIC_LAUNCH})`);
    }
  } else {
    console.log(`Storage active: ${storeAdapter.describe()} (publicLaunch=${PUBLIC_LAUNCH})`);
  }

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Padi da Parama server listening on http://0.0.0.0:${PORT}`);
  });
}

async function gracefulShutdown() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (pgAdapter) {
    await pgAdapter.save(store);
    await pgAdapter.close();
  } else {
    storeAdapter.save(store);
  }
  process.exit(0);
}

process.on('SIGTERM', () => void gracefulShutdown());
process.on('SIGINT', () => void gracefulShutdown());

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
