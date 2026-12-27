import crypto from 'crypto';
import pg from 'pg';
import type { ChatMessage, ExamRecord, TimerState, UserSettings } from '../types.ts';
import { STORE_SCHEMA_VERSION } from './storeAdapter.ts';

const { Pool } = pg;

export interface PgStoredUser {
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

export interface PgStoredSessionToken {
  token: string; // SHA-256 token hash
  userId: string;
  createdAtMs: number;
  expiresAtMs: number;
}

export interface PgStudySessionRecord {
  id: string;
  sessionKey: string;
  userId: string;
  roomId: string;
  roomName: string;
  mode: 'stopwatch' | 'countdown' | 'pomodoro';
  startedAtMs: number;
  endedAtMs: number;
  durationMs: number;
  dateKey: string;
  completed: boolean;
}

export interface PgStoredRoom {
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

export interface PgStoredFriendship {
  id: string;
  fromUserId: string;
  toUserId: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: string;
  updatedAt: string;
}

export interface PgDataStoreShape {
  schemaVersion?: number;
  users: PgStoredUser[];
  tokens: PgStoredSessionToken[];
  rooms: PgStoredRoom[];
  messages: Record<string, ChatMessage[]>;
  studySessions: PgStudySessionRecord[];
  friendships: PgStoredFriendship[];
  recentRoomsByUser: Record<string, string[]>;
  exams: ExamRecord[];
  settingsByUser: Record<string, UserSettings>;
}

export function hashSessionToken(rawOrHash: string): string {
  return crypto.createHash('sha256').update(rawOrHash).digest('hex');
}

function parseDatabaseConfig(rawInput: string): pg.PoolConfig {
  let cleaned = rawInput.trim();
  // Strip accidental surrounding quotes from Secrets panel pastes
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"')) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'"))
  ) {
    cleaned = cleaned.slice(1, -1).trim();
  }

  const protoIdx = cleaned.indexOf('://');
  if (protoIdx === -1) {
    throw new Error('DATABASE_URL must start with postgresql:// or postgres://');
  }
  const rest = cleaned.slice(protoIdx + 3);
  const pathIdx = rest.search(/[/?#]/);
  const authority = pathIdx === -1 ? rest : rest.slice(0, pathIdx);
  const tail = pathIdx === -1 ? '' : rest.slice(pathIdx);

  // Use the LAST '@' in the authority so unencoded '@' characters inside passwords never break the host
  const lastAt = authority.lastIndexOf('@');
  if (lastAt === -1) {
    throw new Error('DATABASE_URL is missing credentials or host separator (@).');
  }
  const userInfo = authority.slice(0, lastAt);
  const hostPort = authority.slice(lastAt + 1);
  const firstColon = userInfo.indexOf(':');
  const rawUser = firstColon === -1 ? userInfo : userInfo.slice(0, firstColon);
  const rawPass = firstColon === -1 ? '' : userInfo.slice(firstColon + 1);

  const safeDecode = (val: string) => {
    try {
      return decodeURIComponent(val);
    } catch {
      return val;
    }
  };

  const user = safeDecode(rawUser);
  const password = safeDecode(rawPass);

  const hostColon = hostPort.lastIndexOf(':');
  const host = (hostColon === -1 ? hostPort : hostPort.slice(0, hostColon)).trim();
  const portRaw = hostColon === -1 ? '' : hostPort.slice(hostColon + 1).trim();
  const port = portRaw ? Number(portRaw) : 5432;

  const qIdx = tail.indexOf('?');
  const pathname = qIdx === -1 ? tail : tail.slice(0, qIdx);
  const database = safeDecode(pathname.replace(/^\/+/, '')) || 'postgres';

  if (!host) {
    throw new Error('DATABASE_URL host is empty.');
  }

  const isLocal = host.toLowerCase() === 'localhost' || host === '127.0.0.1' || host === '::1';
  return {
    host,
    port: Number.isFinite(port) && port > 0 ? port : 5432,
    user,
    password,
    database,
    ssl: isLocal ? undefined : { rejectUnauthorized: false },
    max: 6,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 8000,
  };
}

export class PostgresStoreAdapter {
  private readonly pool: pg.Pool;
  private readonly hostLabel: string;
  private saveQueue: Promise<void> = Promise.resolve();

  constructor(connectionString: string) {
    const config = parseDatabaseConfig(connectionString);
    this.hostLabel = String(config.host || 'postgres');
    this.pool = new Pool(config);
    this.pool.on('error', (err) => {
      console.error('PostgreSQL pool background error:', err.message);
    });
  }

  describe(): string {
    return `postgresql:${this.hostLabel} (schema v${STORE_SCHEMA_VERSION})`;
  }

  async load(createInitial: () => PgDataStoreShape): Promise<PgDataStoreShape> {
    const client = await this.pool.connect();
    try {
      const userRes = await client.query(`
        select id, username, display_name, email, password_hash, password_salt,
               avatar_url, bio, major, initials, accent_color, is_guest, created_at
        from public.users
        order by created_at asc
      `);

      if (userRes.rowCount === 0) {
        const fresh = createInitial();
        fresh.schemaVersion = STORE_SCHEMA_VERSION;
        if (fresh.users.length > 0 || fresh.rooms.length > 0) {
          await this.save(fresh);
        }
        return fresh;
      }

      const users: PgStoredUser[] = userRes.rows.map((r) => ({
        id: r.id,
        username: r.username,
        displayName: r.display_name,
        email: r.email,
        passwordHash: r.password_hash,
        passwordSalt: r.password_salt,
        avatarUrl: r.avatar_url,
        bio: r.bio || '',
        major: r.major || 'Student',
        initials: r.initials || 'ST',
        accentColor: r.accent_color || '#A78BFA',
        isGuest: Boolean(r.is_guest),
        createdAt: new Date(r.created_at).toISOString(),
      }));

      const userMap = new Map(users.map((u) => [u.id, u]));

      const [
        sessRes,
        settingsRes,
        roomsRes,
        membersRes,
        timersRes,
        messagesRes,
        studyRes,
        friendsRes,
        examsRes,
        recentRes,
      ] = await Promise.all([
        client.query(`
          select token_hash, user_id, created_at, expires_at
          from public.sessions
          where expires_at > now()
        `),
        client.query(`
          select user_id, exams_enabled, exam_marks_prompt_enabled
          from public.user_settings
        `),
        client.query(`
          select id, code, name, description, topic, is_private, owner_id, created_at, last_active_at
          from public.rooms
          order by last_active_at desc
        `),
        client.query(`
          select room_id, user_id, joined_at
          from public.room_members
          order by joined_at asc
        `),
        client.query(`
          select room_id, user_id, mode, phase, status, started_at_ms, accumulated_ms,
                 target_duration_ms, pomodoro_focus_ms, pomodoro_break_ms, session_key, updated_at_ms
          from public.room_timers
        `),
        client.query(`
          select id, room_id, user_id, text, created_at, created_at_ms
          from public.chat_messages
          order by created_at_ms asc
        `),
        client.query(`
          select id, session_key, user_id, room_id, room_name, mode, started_at_ms,
                 ended_at_ms, duration_ms, date_key, completed
          from public.study_sessions
          order by started_at_ms asc
        `),
        client.query(`
          select id, from_user_id, to_user_id, status, created_at, updated_at
          from public.friendships
        `),
        client.query(`
          select id, user_id, subject, exam_at_ms, notes, max_marks, marks_obtained, marks_skipped, created_at
          from public.exams
          order by exam_at_ms asc
        `),
        client.query(`
          select user_id, room_id, visited_at
          from public.recent_rooms
          order by visited_at desc
        `),
      ]);

      const tokens: PgStoredSessionToken[] = sessRes.rows.map((r) => ({
        token: r.token_hash,
        userId: r.user_id,
        createdAtMs: new Date(r.created_at).getTime(),
        expiresAtMs: new Date(r.expires_at).getTime(),
      }));

      const settingsByUser: Record<string, UserSettings> = {};
      for (const r of settingsRes.rows) {
        settingsByUser[r.user_id] = {
          examsEnabled: Boolean(r.exams_enabled),
          examMarksPromptEnabled: Boolean(r.exam_marks_prompt_enabled),
        };
      }

      const roomMap = new Map<string, PgStoredRoom>();
      const rooms: PgStoredRoom[] = roomsRes.rows.map((r) => {
        const room: PgStoredRoom = {
          id: r.id,
          code: r.code,
          name: r.name,
          description: r.description || '',
          topic: r.topic || 'General',
          isPrivate: Boolean(r.is_private),
          ownerId: r.owner_id,
          memberIds: [],
          createdAt: new Date(r.created_at).toISOString(),
          lastActiveAt: new Date(r.last_active_at).toISOString(),
          timers: {},
          joinedAt: {},
        };
        roomMap.set(room.id, room);
        return room;
      });

      for (const r of membersRes.rows) {
        const room = roomMap.get(r.room_id);
        if (!room) continue;
        if (!room.memberIds.includes(r.user_id)) room.memberIds.push(r.user_id);
        room.joinedAt[r.user_id] = new Date(r.joined_at).getTime();
      }

      for (const r of timersRes.rows) {
        const room = roomMap.get(r.room_id);
        if (!room) continue;
        room.timers[r.user_id] = {
          mode: r.mode,
          phase: r.phase,
          status: r.status,
          startedAtMs: r.started_at_ms === null ? null : Number(r.started_at_ms),
          accumulatedMs: Number(r.accumulated_ms || 0),
          targetDurationMs: Number(r.target_duration_ms || 1500000),
          pomodoroFocusMs: Number(r.pomodoro_focus_ms || 1500000),
          pomodoroBreakMs: Number(r.pomodoro_break_ms || 300000),
          sessionKey: r.session_key,
          updatedAtMs: Number(r.updated_at_ms || Date.now()),
        };
      }

      const messages: Record<string, ChatMessage[]> = {};
      for (const r of messagesRes.rows) {
        const author = userMap.get(r.user_id);
        if (!messages[r.room_id]) messages[r.room_id] = [];
        messages[r.room_id].push({
          id: r.id,
          roomId: r.room_id,
          userId: r.user_id,
          username: author?.username || 'student',
          displayName: author?.displayName || 'Student',
          avatarUrl: author?.avatarUrl || null,
          initials: author?.initials || 'ST',
          accentColor: author?.accentColor || '#A78BFA',
          text: r.text,
          createdAt: new Date(r.created_at).toISOString(),
          createdAtMs: Number(r.created_at_ms),
        });
      }

      const studySessions: PgStudySessionRecord[] = studyRes.rows.map((r) => ({
        id: r.id,
        sessionKey: r.session_key,
        userId: r.user_id,
        roomId: r.room_id || '',
        roomName: r.room_name || '',
        mode: r.mode,
        startedAtMs: Number(r.started_at_ms),
        endedAtMs: Number(r.ended_at_ms),
        durationMs: Number(r.duration_ms),
        dateKey: r.date_key,
        completed: Boolean(r.completed),
      }));

      const friendships: PgStoredFriendship[] = friendsRes.rows.map((r) => ({
        id: r.id,
        fromUserId: r.from_user_id,
        toUserId: r.to_user_id,
        status: r.status,
        createdAt: new Date(r.created_at).toISOString(),
        updatedAt: new Date(r.updated_at).toISOString(),
      }));

      const exams: ExamRecord[] = examsRes.rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        subject: r.subject,
        examAtMs: Number(r.exam_at_ms),
        notes: r.notes || '',
        maxMarks: Number(r.max_marks || 100),
        marksObtained: r.marks_obtained === null ? null : Number(r.marks_obtained),
        marksSkipped: Boolean(r.marks_skipped),
        createdAt: new Date(r.created_at).toISOString(),
      }));

      const recentRoomsByUser: Record<string, string[]> = {};
      for (const r of recentRes.rows) {
        if (!recentRoomsByUser[r.user_id]) recentRoomsByUser[r.user_id] = [];
        recentRoomsByUser[r.user_id].push(r.room_id);
      }

      return {
        schemaVersion: STORE_SCHEMA_VERSION,
        users,
        tokens,
        rooms,
        messages,
        studySessions,
        friendships,
        recentRoomsByUser,
        exams,
        settingsByUser,
      };
    } finally {
      client.release();
    }
  }

  save(data: PgDataStoreShape): Promise<void> {
    // Snapshot data synchronously so subsequent mutations cannot corrupt an in-flight write
    const snapshot: PgDataStoreShape = JSON.parse(JSON.stringify(data));
    this.saveQueue = this.saveQueue
      .catch(() => {})
      .then(() => this.persistSnapshot(snapshot))
      .catch((err) => {
        console.error('Failed to persist state to PostgreSQL:', err);
      });
    return this.saveQueue;
  }

  private async persistSnapshot(data: PgDataStoreShape): Promise<void> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const userIds = data.users.map((u) => u.id);
      for (const u of data.users) {
        await client.query(
          `
          insert into public.users (
            id, username, display_name, email, password_hash, password_salt,
            avatar_url, bio, major, initials, accent_color, is_guest, created_at
          )
          values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
          on conflict (id) do update set
            username = excluded.username,
            display_name = excluded.display_name,
            email = excluded.email,
            password_hash = excluded.password_hash,
            password_salt = excluded.password_salt,
            avatar_url = excluded.avatar_url,
            bio = excluded.bio,
            major = excluded.major,
            initials = excluded.initials,
            accent_color = excluded.accent_color,
            is_guest = excluded.is_guest
          `,
          [
            u.id,
            u.username,
            u.displayName,
            u.email,
            u.passwordHash,
            u.passwordSalt,
            u.avatarUrl,
            u.bio,
            u.major,
            u.initials,
            u.accentColor,
            Boolean(u.isGuest),
            u.createdAt,
          ]
        );
      }

      const validUsers = new Set(userIds);

      // Sessions (replace exact active hash set so logouts/expiry persist immediately)
      const tokenHashes = data.tokens
        .filter((t) => validUsers.has(t.userId))
        .map((t) => t.token);
      if (tokenHashes.length === 0) {
        await client.query('delete from public.sessions');
      } else {
        await client.query('delete from public.sessions where not (token_hash = any($1::text[]))', [
          tokenHashes,
        ]);
      }
      for (const t of data.tokens) {
        if (!validUsers.has(t.userId)) continue;
        await client.query(
          `
          insert into public.sessions (token_hash, user_id, created_at, expires_at)
          values ($1,$2,$3,$4)
          on conflict (token_hash) do update set expires_at = excluded.expires_at
          `,
          [
            t.token,
            t.userId,
            new Date(t.createdAtMs).toISOString(),
            new Date(t.expiresAtMs).toISOString(),
          ]
        );
      }

      // Settings
      for (const [uid, settings] of Object.entries(data.settingsByUser)) {
        if (!validUsers.has(uid)) continue;
        await client.query(
          `
          insert into public.user_settings (user_id, exams_enabled, exam_marks_prompt_enabled, updated_at)
          values ($1,$2,$3,now())
          on conflict (user_id) do update set
            exams_enabled = excluded.exams_enabled,
            exam_marks_prompt_enabled = excluded.exam_marks_prompt_enabled,
            updated_at = now()
          `,
          [uid, Boolean(settings.examsEnabled), Boolean(settings.examMarksPromptEnabled)]
        );
      }

      // Rooms
      const validRooms = new Set<string>();
      for (const r of data.rooms) {
        if (!validUsers.has(r.ownerId)) continue;
        validRooms.add(r.id);
        await client.query(
          `
          insert into public.rooms (
            id, code, name, description, topic, is_private, owner_id, created_at, last_active_at
          )
          values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
          on conflict (id) do update set
            code = excluded.code,
            name = excluded.name,
            description = excluded.description,
            topic = excluded.topic,
            is_private = excluded.is_private,
            last_active_at = excluded.last_active_at
          `,
          [
            r.id,
            r.code,
            r.name,
            r.description,
            r.topic,
            Boolean(r.isPrivate),
            r.ownerId,
            r.createdAt,
            r.lastActiveAt,
          ]
        );

        // Sync members for this room
        const memberIds = r.memberIds.filter((uid) => validUsers.has(uid));
        if (memberIds.length === 0) {
          await client.query('delete from public.room_members where room_id = $1', [r.id]);
        } else {
          await client.query(
            'delete from public.room_members where room_id = $1 and not (user_id = any($2::text[]))',
            [r.id, memberIds]
          );
        }
        for (const uid of memberIds) {
          const joinedMs = r.joinedAt[uid] || Date.now();
          await client.query(
            `
            insert into public.room_members (room_id, user_id, joined_at)
            values ($1,$2,$3)
            on conflict (room_id, user_id) do nothing
            `,
            [r.id, uid, new Date(joinedMs).toISOString()]
          );
        }

        // Sync timers for this room
        const timerUserIds = Object.keys(r.timers).filter((uid) => validUsers.has(uid));
        if (timerUserIds.length === 0) {
          await client.query('delete from public.room_timers where room_id = $1', [r.id]);
        } else {
          await client.query(
            'delete from public.room_timers where room_id = $1 and not (user_id = any($2::text[]))',
            [r.id, timerUserIds]
          );
        }
        for (const uid of timerUserIds) {
          const t = r.timers[uid];
          await client.query(
            `
            insert into public.room_timers (
              room_id, user_id, mode, phase, status, started_at_ms, accumulated_ms,
              target_duration_ms, pomodoro_focus_ms, pomodoro_break_ms, session_key, updated_at_ms
            )
            values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
            on conflict (room_id, user_id) do update set
              mode = excluded.mode,
              phase = excluded.phase,
              status = excluded.status,
              started_at_ms = excluded.started_at_ms,
              accumulated_ms = excluded.accumulated_ms,
              target_duration_ms = excluded.target_duration_ms,
              pomodoro_focus_ms = excluded.pomodoro_focus_ms,
              pomodoro_break_ms = excluded.pomodoro_break_ms,
              session_key = excluded.session_key,
              updated_at_ms = excluded.updated_at_ms
            `,
            [
              r.id,
              uid,
              t.mode,
              t.phase,
              t.status,
              t.startedAtMs,
              Math.max(0, Math.round(t.accumulatedMs)),
              Math.max(0, Math.round(t.targetDurationMs)),
              Math.max(0, Math.round(t.pomodoroFocusMs)),
              Math.max(0, Math.round(t.pomodoroBreakMs)),
              t.sessionKey,
              Math.round(t.updatedAtMs),
            ]
          );
        }
      }

      // Chat messages (insert-only by id, respects 200-message room cap cleanly)
      for (const [roomId, msgs] of Object.entries(data.messages)) {
        if (!validRooms.has(roomId)) continue;
        for (const m of msgs) {
          if (!validUsers.has(m.userId)) continue;
          await client.query(
            `
            insert into public.chat_messages (id, room_id, user_id, text, created_at, created_at_ms)
            values ($1,$2,$3,$4,$5,$6)
            on conflict (id) do nothing
            `,
            [m.id, roomId, m.userId, m.text, m.createdAt, Math.round(m.createdAtMs)]
          );
        }
      }

      // Study sessions (append-only deduplicated by session_key)
      for (const s of data.studySessions) {
        if (!validUsers.has(s.userId)) continue;
        const roomIdOrNull = s.roomId && validRooms.has(s.roomId) ? s.roomId : null;
        await client.query(
          `
          insert into public.study_sessions (
            id, session_key, user_id, room_id, room_name, mode,
            started_at_ms, ended_at_ms, duration_ms, date_key, completed
          )
          values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
          on conflict (session_key) do nothing
          `,
          [
            s.id,
            s.sessionKey,
            s.userId,
            roomIdOrNull,
            s.roomName,
            s.mode,
            Math.round(s.startedAtMs),
            Math.round(s.endedAtMs),
            Math.max(0, Math.round(s.durationMs)),
            s.dateKey,
            Boolean(s.completed),
          ]
        );
      }

      // Friendships
      for (const f of data.friendships) {
        if (!validUsers.has(f.fromUserId) || !validUsers.has(f.toUserId)) continue;
        if (f.fromUserId === f.toUserId) continue;
        await client.query(
          `
          insert into public.friendships (id, from_user_id, to_user_id, status, created_at, updated_at)
          values ($1,$2,$3,$4,$5,$6)
          on conflict (from_user_id, to_user_id) do update set
            status = excluded.status,
            updated_at = excluded.updated_at
          `,
          [f.id, f.fromUserId, f.toUserId, f.status, f.createdAt, f.updatedAt]
        );
      }

      // Exams (delete removed exams cleanly, upsert remaining)
      const examIds = data.exams.filter((e) => validUsers.has(e.userId)).map((e) => e.id);
      if (examIds.length === 0) {
        await client.query('delete from public.exams');
      } else {
        await client.query('delete from public.exams where not (id = any($1::text[]))', [examIds]);
      }
      for (const e of data.exams) {
        if (!validUsers.has(e.userId)) continue;
        await client.query(
          `
          insert into public.exams (
            id, user_id, subject, exam_at_ms, notes, max_marks, marks_obtained, marks_skipped, created_at
          )
          values ($1,$2,$3,$4,$5,$6,$7,$8,$9)
          on conflict (id) do update set
            subject = excluded.subject,
            exam_at_ms = excluded.exam_at_ms,
            notes = excluded.notes,
            max_marks = excluded.max_marks,
            marks_obtained = excluded.marks_obtained,
            marks_skipped = excluded.marks_skipped
          `,
          [
            e.id,
            e.userId,
            e.subject,
            Math.round(e.examAtMs),
            e.notes,
            Math.round(e.maxMarks),
            e.marksObtained,
            Boolean(e.marksSkipped),
            e.createdAt,
          ]
        );
      }

      // Recent rooms
      for (const [uid, roomIds] of Object.entries(data.recentRoomsByUser)) {
        if (!validUsers.has(uid)) continue;
        const cleanIds = roomIds.filter((rid) => validRooms.has(rid));
        if (cleanIds.length === 0) continue;
        const baseMs = Date.now();
        for (let i = 0; i < cleanIds.length; i++) {
          await client.query(
            `
            insert into public.recent_rooms (user_id, room_id, visited_at)
            values ($1,$2,$3)
            on conflict (user_id, room_id) do update set visited_at = excluded.visited_at
            `,
            [uid, cleanIds[i], new Date(baseMs - i * 1000).toISOString()]
          );
        }
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.saveQueue.catch(() => {});
    await this.pool.end();
  }
}
