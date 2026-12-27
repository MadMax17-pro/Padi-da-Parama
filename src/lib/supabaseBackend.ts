import { supabase, ALLOW_PAGES_GUEST_LOGIN } from './supabaseClient';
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
} from '../types';

const ACCENTS = ['#A78BFA', '#60A5FA', '#8B5CF6', '#7C93F5', '#C084FC', '#5FA8D3', '#9D8CF2'];
const TWO_DAYS_MS = 48 * 3600000;
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function requireClient() {
  if (!supabase) throw new Error('Supabase is not configured.');
  return supabase;
}

function makeInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'ST';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function sanitizeText(val: string | undefined, maxLen: number): string {
  return (val || '').trim().slice(0, maxLen);
}

function randomId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 12)}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const digits = Math.floor(100 + Math.random() * 900);
  const letter = chars[Math.floor(Math.random() * chars.length)];
  return `PDP-${digits}${letter}`;
}

function defaultTimer(nowMs = Date.now()): TimerState {
  return {
    mode: 'pomodoro',
    phase: 'focus',
    status: 'idle',
    startedAtMs: null,
    accumulatedMs: 0,
    targetDurationMs: 25 * 60000,
    pomodoroFocusMs: 25 * 60000,
    pomodoroBreakMs: 5 * 60000,
    sessionKey: randomId('sess'),
    updatedAtMs: nowMs,
  };
}

function getDateKey(ms: number, tzOffsetMinutes = 0): string {
  const localMs = ms - tzOffsetMinutes * 60000;
  const d = new Date(localMs);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(
    d.getUTCDate()
  ).padStart(2, '0')}`;
}

function getLocalHour(ms: number, tzOffsetMinutes = 0): number {
  const localMs = ms - tzOffsetMinutes * 60000;
  return new Date(localMs).getUTCHours();
}

function getMondayStart(nowMs: number, tzOffsetMinutes = 0) {
  const localMs = nowMs - tzOffsetMinutes * 60000;
  const d = new Date(localMs);
  const offsetFromMonday = (d.getUTCDay() + 6) % 7;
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
  for (let i = 0; i < 7; i++) dayKeys.push(fmtKey(mondayUtcMidnight + i * 86400000));
  const prevDayKeys: string[] = [];
  for (let i = 7; i >= 1; i--) prevDayKeys.push(fmtKey(mondayUtcMidnight - i * 86400000));
  const startDate = new Date(mondayUtcMidnight);
  const endDate = new Date(mondayUtcMidnight + 6 * 86400000);
  const weekLabel = `${MONTH_NAMES[startDate.getUTCMonth()]} ${startDate.getUTCDate()} – ${
    MONTH_NAMES[endDate.getUTCMonth()]
  } ${endDate.getUTCDate()}`;
  return {
    weekStartKey: dayKeys[0],
    weekEndKey: dayKeys[6],
    dayKeys,
    prevDayKeys,
    weekLabel,
  };
}

function formatHrsMin(ms: number): string {
  const totalM = Math.floor(ms / 60000);
  const h = Math.floor(totalM / 60);
  const m = totalM % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function getActiveSegmentMs(timer: TimerState, nowMs: number): number {
  if (timer.startedAtMs === null) return 0;
  const rawElapsed = Math.max(0, nowMs - timer.startedAtMs);
  if (timer.mode === 'stopwatch') {
    return Math.min(rawElapsed, 6 * 3600000);
  }
  const remaining = Math.max(0, timer.targetDurationMs - timer.accumulatedMs);
  return Math.min(rawElapsed, remaining);
}

interface ProfileRow {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  bio: string | null;
  major: string | null;
  initials: string | null;
  accent_color: string | null;
  is_guest?: boolean;
  created_at: string;
}

function rowToPublicUser(r: ProfileRow, streakDays = 0, settings?: UserSettings): PublicUser {
  return {
    id: r.id,
    username: r.username,
    displayName: r.display_name,
    avatarUrl: r.avatar_url || null,
    bio: r.bio || '',
    major: r.major || 'Student',
    initials: r.initials || makeInitials(r.display_name),
    accentColor: r.accent_color || '#A78BFA',
    streakDays,
    createdAt: new Date(r.created_at).toISOString(),
    settings,
  };
}

function rowToTimer(r: Record<string, unknown> | undefined): TimerState {
  if (!r) return defaultTimer();
  return {
    mode: (r.mode as TimerMode) || 'pomodoro',
    phase: (r.phase as TimerPhase) || 'focus',
    status: (r.status as ParticipantStatus) || 'idle',
    startedAtMs: r.started_at_ms === null || r.started_at_ms === undefined ? null : Number(r.started_at_ms),
    accumulatedMs: Number(r.accumulated_ms || 0),
    targetDurationMs: Number(r.target_duration_ms || 1500000),
    pomodoroFocusMs: Number(r.pomodoro_focus_ms || 1500000),
    pomodoroBreakMs: Number(r.pomodoro_break_ms || 300000),
    sessionKey: String(r.session_key || randomId('sess')),
    updatedAtMs: Number(r.updated_at_ms || Date.now()),
  };
}

function rowToExam(r: Record<string, unknown>): ExamRecord {
  return {
    id: String(r.id),
    userId: String(r.user_id),
    subject: String(r.subject),
    examAtMs: Number(r.exam_at_ms),
    notes: String(r.notes || ''),
    maxMarks: Number(r.max_marks || 100),
    marksObtained: r.marks_obtained === null || r.marks_obtained === undefined ? null : Number(r.marks_obtained),
    marksSkipped: Boolean(r.marks_skipped),
    createdAt: new Date(String(r.created_at || Date.now())).toISOString(),
  };
}

async function getCurrentAuthUserId(): Promise<string | null> {
  const client = requireClient();
  const { data } = await client.auth.getUser();
  return data.user?.id || null;
}

async function requireCurrentAuthUserId(): Promise<string> {
  const uid = await getCurrentAuthUserId();
  if (!uid) throw new Error('Please sign in to continue.');
  return uid;
}

async function fetchUserSettings(userId: string): Promise<UserSettings> {
  const client = requireClient();
  const { data } = await client
    .from('user_settings')
    .select('exams_enabled, exam_marks_prompt_enabled')
    .eq('user_id', userId)
    .maybeSingle();
  return {
    examsEnabled: data?.exams_enabled ?? true,
    examMarksPromptEnabled: data?.exam_marks_prompt_enabled ?? true,
  };
}

async function ensureProfileRow(user: {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, unknown>;
  is_anonymous?: boolean;
}): Promise<ProfileRow> {
  const client = requireClient();
  const { data: existing } = await client
    .from('public_profiles')
    .select('*')
    .eq('id', user.id)
    .maybeSingle();
  if (existing) return existing as ProfileRow;

  const meta = user.user_metadata || {};
  const displayName = sanitizeText(String(meta.display_name || user.email?.split('@')[0] || 'Student'), 36);
  const rawSlug = sanitizeText(String(meta.username || displayName), 18)
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '');
  const suffix = Math.floor(100 + Math.random() * 900);
  const username = (rawSlug.length >= 2 ? rawSlug : `student${suffix}`).slice(0, 24);
  const major = sanitizeText(String(meta.major || 'Student'), 48) || 'Student';
  const accent = ACCENTS[Math.floor(Math.random() * ACCENTS.length)];

  const newRow = {
    id: user.id,
    username: meta.username ? rawSlug.slice(0, 24) : `${username}_${suffix}`.slice(0, 24),
    display_name: displayName.length >= 2 ? displayName : 'Student',
    email: user.email || null,
    avatar_url: null,
    bio: user.is_anonymous ? 'Just dropped in to focus together.' : 'Studying together on Padi da Parama.',
    major,
    initials: makeInitials(displayName),
    accent_color: accent,
    is_guest: Boolean(user.is_anonymous),
  };

  let { error } = await client.from('users').insert(newRow);
  if (error && error.code === '23505') {
    newRow.username = `${(rawSlug || 'student').slice(0, 16)}_${Math.floor(1000 + Math.random() * 9000)}`;
    ({ error } = await client.from('users').insert(newRow));
  }
  if (error) {
    throw new Error(error.message || 'Could not create student profile.');
  }

  return {
    ...newRow,
    created_at: new Date().toISOString(),
  };
}

function computeStreakFromSessions(sessions: Array<{ started_at_ms: number; duration_ms: number }>, tzOffset: number): number {
  const days = new Set<string>();
  for (const s of sessions) {
    if (Number(s.duration_ms) >= 60000) {
      days.add(getDateKey(Number(s.started_at_ms), tzOffset));
    }
  }
  const now = Date.now();
  const startOffset = days.has(getDateKey(now, tzOffset)) ? 0 : 1;
  let streak = 0;
  for (let i = startOffset; i < 60; i++) {
    if (days.has(getDateKey(now - i * 86400000, tzOffset))) streak++;
    else break;
  }
  return streak;
}

async function fetchProfilesMap(userIds: string[]): Promise<Map<string, ProfileRow>> {
  const map = new Map<string, ProfileRow>();
  const unique = Array.from(new Set(userIds.filter(Boolean)));
  if (unique.length === 0) return map;
  const client = requireClient();
  const { data } = await client.from('public_profiles').select('*').in('id', unique);
  for (const row of data || []) {
    map.set(row.id, row as ProfileRow);
  }
  return map;
}

async function buildRoomDetail(
  roomRow: Record<string, unknown>,
  tzOffset: number,
  onlineIds?: Set<string>
): Promise<RoomDetail> {
  const client = requireClient();
  const roomId = String(roomRow.id);
  const [membersRes, timersRes, messagesRes, ownerRes] = await Promise.all([
    client.from('room_members').select('user_id, joined_at').eq('room_id', roomId).order('joined_at', { ascending: true }),
    client.from('room_timers').select('*').eq('room_id', roomId),
    client
      .from('chat_messages')
      .select('id, room_id, user_id, text, created_at, created_at_ms')
      .eq('room_id', roomId)
      .order('created_at_ms', { ascending: true })
      .limit(120),
    client.from('public_profiles').select('display_name').eq('id', String(roomRow.owner_id)).maybeSingle(),
  ]);

  const members = membersRes.data || [];
  const memberIds = members.map((m) => String(m.user_id));
  const messageUserIds = (messagesRes.data || []).map((m) => String(m.user_id));
  const profiles = await fetchProfilesMap([...memberIds, ...messageUserIds]);

  // Fetch today's study sessions for all room members in one query
  const sinceMs = Date.now() - 36 * 3600000;
  const sessionsRes =
    memberIds.length > 0
      ? await client
          .from('study_sessions')
          .select('user_id, started_at_ms, duration_ms, completed')
          .in('user_id', memberIds)
          .gte('started_at_ms', sinceMs)
      : { data: [] };

  const todayKey = getDateKey(Date.now(), tzOffset);
  const todayStats = new Map<string, { ms: number; sessions: number }>();
  for (const s of sessionsRes.data || []) {
    if (getDateKey(Number(s.started_at_ms), tzOffset) !== todayKey) continue;
    const uid = String(s.user_id);
    const cur = todayStats.get(uid) || { ms: 0, sessions: 0 };
    cur.ms += Number(s.duration_ms || 0);
    if (s.completed) cur.sessions++;
    todayStats.set(uid, cur);
  }

  const timerMap = new Map<string, Record<string, unknown>>();
  for (const t of timersRes.data || []) timerMap.set(String(t.user_id), t);

  const participants: RoomParticipant[] = memberIds
    .map((uid) => {
      const p = profiles.get(uid);
      if (!p) return null;
      const memberRow = members.find((m) => String(m.user_id) === uid);
      const timer = rowToTimer(timerMap.get(uid));
      const isOnline = onlineIds ? onlineIds.has(uid) : timer.status === 'studying' || timer.status === 'break';
      const stat = todayStats.get(uid) || { ms: 0, sessions: 0 };
      return {
        user: rowToPublicUser(p, 0),
        timer: {
          ...timer,
          status: onlineIds ? (isOnline ? timer.status : 'offline') : timer.status,
        },
        todayStudyMs: stat.ms,
        todaySessions: stat.sessions,
        joinedAtMs: memberRow?.joined_at ? new Date(String(memberRow.joined_at)).getTime() : Date.now(),
        isOnline,
      } as RoomParticipant;
    })
    .filter((x): x is RoomParticipant => x !== null)
    .sort((a, b) => {
      const rank = (s: ParticipantStatus) =>
        s === 'studying' ? 0 : s === 'break' ? 1 : s === 'paused' ? 2 : s === 'idle' ? 3 : 4;
      return rank(a.timer.status) - rank(b.timer.status) || a.joinedAtMs - b.joinedAtMs;
    });

  const messages: ChatMessage[] = (messagesRes.data || []).map((m) => {
    const author = profiles.get(String(m.user_id));
    return {
      id: String(m.id),
      roomId: String(m.room_id),
      userId: String(m.user_id),
      username: author?.username || 'student',
      displayName: author?.display_name || 'Student',
      avatarUrl: author?.avatar_url || null,
      initials: author?.initials || 'ST',
      accentColor: author?.accent_color || '#A78BFA',
      text: String(m.text),
      createdAt: new Date(String(m.created_at)).toISOString(),
      createdAtMs: Number(m.created_at_ms),
    };
  });

  const onlineCount = participants.filter((p) => p.isOnline).length;
  const studyingCount = participants.filter((p) => p.isOnline && p.timer.status === 'studying').length;

  const summary: StudyRoomSummary = {
    id: roomId,
    code: String(roomRow.code),
    name: String(roomRow.name),
    description: String(roomRow.description || ''),
    topic: String(roomRow.topic || 'Open Study'),
    isPrivate: Boolean(roomRow.is_private),
    ownerId: String(roomRow.owner_id),
    ownerName: ownerRes.data?.display_name || 'Host',
    participantCount: participants.length,
    onlineCount,
    studyingCount,
    createdAt: new Date(String(roomRow.created_at)).toISOString(),
    lastActiveAt: new Date(String(roomRow.last_active_at)).toISOString(),
    previewParticipants: participants.slice(0, 6).map((p) => ({
      displayName: p.user.displayName,
      avatarUrl: p.user.avatarUrl,
      initials: p.user.initials,
      accentColor: p.user.accentColor,
      status: p.timer.status,
    })),
  };

  return {
    room: summary,
    participants,
    messages,
    serverTime: Date.now(),
  };
}

async function listRoomSummaries(roomRows: Array<Record<string, unknown>>): Promise<StudyRoomSummary[]> {
  if (roomRows.length === 0) return [];
  const client = requireClient();
  const roomIds = roomRows.map((r) => String(r.id));
  const ownerIds = roomRows.map((r) => String(r.owner_id));
  const [membersRes, timersRes] = await Promise.all([
    client.from('room_members').select('room_id, user_id').in('room_id', roomIds),
    client.from('room_timers').select('room_id, user_id, status').in('room_id', roomIds),
  ]);
  const memberIds = (membersRes.data || []).map((m) => String(m.user_id));
  const profiles = await fetchProfilesMap([...ownerIds, ...memberIds]);

  const membersByRoom = new Map<string, string[]>();
  for (const m of membersRes.data || []) {
    const rid = String(m.room_id);
    if (!membersByRoom.has(rid)) membersByRoom.set(rid, []);
    membersByRoom.get(rid)!.push(String(m.user_id));
  }
  const timerStatusByKey = new Map<string, ParticipantStatus>();
  for (const t of timersRes.data || []) {
    timerStatusByKey.set(`${t.room_id}:${t.user_id}`, (t.status as ParticipantStatus) || 'idle');
  }

  return roomRows.map((r) => {
    const rid = String(r.id);
    const uids = membersByRoom.get(rid) || [];
    const owner = profiles.get(String(r.owner_id));
    let studyingCount = 0;
    let activeCount = 0;
    const previewParticipants = uids.slice(0, 6).map((uid) => {
      const p = profiles.get(uid);
      const status = timerStatusByKey.get(`${rid}:${uid}`) || 'idle';
      if (status === 'studying') studyingCount++;
      if (status !== 'offline') activeCount++;
      return {
        displayName: p?.display_name || 'Student',
        avatarUrl: p?.avatar_url || null,
        initials: p?.initials || 'ST',
        accentColor: p?.accent_color || '#A78BFA',
        status,
      };
    });
    return {
      id: rid,
      code: String(r.code),
      name: String(r.name),
      description: String(r.description || ''),
      topic: String(r.topic || 'Open Study'),
      isPrivate: Boolean(r.is_private),
      ownerId: String(r.owner_id),
      ownerName: owner?.display_name || 'Host',
      participantCount: uids.length,
      onlineCount: activeCount,
      studyingCount,
      createdAt: new Date(String(r.created_at)).toISOString(),
      lastActiveAt: new Date(String(r.last_active_at)).toISOString(),
      previewParticipants,
    };
  });
}

async function computeDaily(dateKey: string, tzOffset: number): Promise<DailyLeaderboardResponse> {
  const client = requireClient();
  const { data: sessions } = await client
    .from('study_sessions')
    .select('user_id, started_at_ms, duration_ms, completed')
    .gte('started_at_ms', Date.now() - 45 * 86400000);

  const totals = new Map<string, { ms: number; sessions: number }>();
  for (const s of sessions || []) {
    if (getDateKey(Number(s.started_at_ms), tzOffset) !== dateKey) continue;
    const uid = String(s.user_id);
    const cur = totals.get(uid) || { ms: 0, sessions: 0 };
    cur.ms += Number(s.duration_ms || 0);
    if (s.completed) cur.sessions += 1;
    totals.set(uid, cur);
  }

  const profiles = await fetchProfilesMap(Array.from(totals.keys()));
  const entries: DailyLeaderboardEntry[] = [];
  for (const [uid, stat] of totals.entries()) {
    const p = profiles.get(uid);
    if (!p || stat.ms <= 0) continue;
    entries.push({
      rank: 0,
      user: rowToPublicUser(p, 0),
      totalMs: stat.ms,
      completedSessions: stat.sessions,
    });
  }
  entries.sort((a, b) => b.totalMs - a.totalMs || b.completedSessions - a.completedSessions);
  entries.forEach((e, i) => (e.rank = i + 1));

  const groupTotalMs = entries.reduce((sum, e) => sum + e.totalMs, 0);
  const totalSessions = entries.reduce((sum, e) => sum + e.completedSessions, 0);
  const mvp = entries[0] || null;
  const recapMessages: string[] = [];
  if (mvp) recapMessages.push(`Today's MVP: ${mvp.user.displayName} — ${formatHrsMin(mvp.totalMs)}!`);
  recapMessages.push(
    entries.length === 0
      ? 'No study sessions logged yet today — start the first one!'
      : `You studied alongside ${entries.length} ${entries.length === 1 ? 'person' : 'people'} today.`
  );
  if (groupTotalMs > 0) {
    const hrs = Math.round(groupTotalMs / 3600000);
    recapMessages.push(
      groupTotalMs < 3600000
        ? `Your group accumulated ${formatHrsMin(groupTotalMs)} of focus!`
        : `Your group accumulated ${hrs} ${hrs === 1 ? 'hour' : 'hours'} of focus!`
    );
  }
  recapMessages.push('Small steps, big progress.');

  return {
    dateKey,
    label: dateKey === getDateKey(Date.now(), tzOffset) ? 'Today' : dateKey,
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

async function computeWeekly(viewerUserId: string | null, tzOffset: number): Promise<WeeklyLeaderboardResponse> {
  const client = requireClient();
  const { weekStartKey, weekEndKey, dayKeys, prevDayKeys, weekLabel } = getMondayStart(Date.now(), tzOffset);
  const dayIndexMap = new Map(dayKeys.map((k, i) => [k, i]));
  const prevSet = new Set(prevDayKeys);

  const { data: sessions } = await client
    .from('study_sessions')
    .select('user_id, room_id, started_at_ms, duration_ms, completed')
    .gte('started_at_ms', Date.now() - 21 * 86400000);

  interface Agg {
    totalMs: number;
    prevMs: number;
    sessions: number;
    dailyMs: number[];
    lateNightMs: number;
    earlyBirdMs: number;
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

  for (const s of sessions || []) {
    const startMs = Number(s.started_at_ms);
    const dur = Number(s.duration_ms || 0);
    const dk = getDateKey(startMs, tzOffset);
    const uid = String(s.user_id);
    const idx = dayIndexMap.get(dk);
    if (idx !== undefined) {
      const a = ensure(uid);
      a.totalMs += dur;
      a.dailyMs[idx] += dur;
      if (s.completed) a.sessions++;
      if (s.room_id) a.roomCount.add(String(s.room_id));
      const hr = getLocalHour(startMs, tzOffset);
      if (hr >= 21 || hr < 4) a.lateNightMs += dur;
      if (hr >= 4 && hr < 9) a.earlyBirdMs += dur;
    } else if (prevSet.has(dk)) {
      ensure(uid).prevMs += dur;
    }
  }

  const profileIds = Array.from(aggMap.keys());
  if (viewerUserId) profileIds.push(viewerUserId);
  const profiles = await fetchProfilesMap(profileIds);

  const entries: WeeklyLeaderboardEntry[] = [];
  for (const [uid, a] of aggMap.entries()) {
    const p = profiles.get(uid);
    if (!p || a.totalMs <= 0) continue;
    entries.push({
      rank: 0,
      user: rowToPublicUser(p, 0),
      totalMs: a.totalMs,
      previousWeekMs: a.prevMs,
      activeDays: a.dailyMs.filter((ms) => ms > 0).length,
      completedSessions: a.sessions,
      dailyBreakdownMs: a.dailyMs,
    });
  }
  entries.sort((a, b) => b.totalMs - a.totalMs || b.activeDays - a.activeDays || b.completedSessions - a.completedSessions);
  entries.forEach((e, i) => (e.rank = i + 1));

  const groupTotalMs = entries.reduce((sum, e) => sum + e.totalMs, 0);
  const totalSessions = entries.reduce((sum, e) => sum + e.completedSessions, 0);
  const avgActiveDays =
    entries.length > 0 ? Number((entries.reduce((sum, e) => sum + e.activeDays, 0) / entries.length).toFixed(1)) : 0;

  const fmtHrs = (ms: number) => `${(ms / 3600000).toFixed(1)}h`;
  const awards: WeeklyAward[] = [];
  if (entries.length > 0) {
    const cPick = [...entries].sort((a, b) => b.activeDays - a.activeDays || b.completedSessions - a.completedSessions)[0];
    awards.push({
      id: 'consistency',
      title: 'The Consistency Award',
      subtitle: 'Most consistent study days this week',
      recipient: cPick.user,
      metricLabel: `${cPick.activeDays} / 7 days active`,
      accent: '#A78BFA',
    });
    const nPick = [...entries].map((e) => ({ e, ms: aggMap.get(e.user.id)?.lateNightMs || 0 })).sort((a, b) => b.ms - a.ms)[0];
    if (nPick && nPick.ms > 0) {
      awards.push({
        id: 'night_owl',
        title: 'The Night Owl',
        subtitle: 'Most study time during late hours',
        recipient: nPick.e.user,
        metricLabel: `${fmtHrs(nPick.ms)} after 9 PM`,
        accent: '#8B5CF6',
      });
    }
    const ePick = [...entries].map((e) => ({ e, ms: aggMap.get(e.user.id)?.earlyBirdMs || 0 })).sort((a, b) => b.ms - a.ms)[0];
    if (ePick && ePick.ms > 0) {
      awards.push({
        id: 'early_bird',
        title: 'The Early Bird',
        subtitle: 'Most study time during early hours',
        recipient: ePick.e.user,
        metricLabel: `${fmtHrs(ePick.ms)} before 9 AM`,
        accent: '#60A5FA',
      });
    }
    const cbPick = [...entries].map((e) => ({ e, delta: e.totalMs - e.previousWeekMs })).sort((a, b) => b.delta - a.delta)[0];
    if (cbPick) {
      awards.push({
        id: 'comeback',
        title: 'The Comeback Award',
        subtitle: 'Biggest jump in activity from last week',
        recipient: cbPick.e.user,
        metricLabel: cbPick.delta > 0 ? `+${fmtHrs(cbPick.delta)} vs last week` : 'Strong steady return',
        accent: '#E8B948',
      });
    }
    awards.push({
      id: 'focus_champion',
      title: 'The Focus Champion',
      subtitle: 'Highest verified study time this week',
      recipient: entries[0].user,
      metricLabel: `${fmtHrs(entries[0].totalMs)} total focus`,
      accent: '#B9A2FB',
    });
    const tPick = [...entries]
      .map((e) => ({ e, rooms: aggMap.get(e.user.id)?.roomCount.size || 0 }))
      .sort((a, b) => b.rooms - a.rooms || b.e.completedSessions - a.e.completedSessions)[0];
    awards.push({
      id: 'team_player',
      title: 'The Team Player',
      subtitle: 'Most group study participation',
      recipient: tPick.e.user,
      metricLabel: `${tPick.rooms} rooms · ${tPick.e.completedSessions} sessions`,
      accent: '#7DB8FC',
    });
  }

  let personalCard: WeeklyLeaderboardResponse['personalCard'] = null;
  const targetId = viewerUserId || entries[0]?.user.id || null;
  if (targetId && profiles.has(targetId)) {
    const u = rowToPublicUser(profiles.get(targetId)!, 0);
    const entry = entries.find((e) => e.user.id === targetId);
    const activeDays = entry?.activeDays || 0;
    const hrs = Math.round(groupTotalMs / 3600000);
    const groupLine =
      groupTotalMs <= 0
        ? 'Start the first session of the week with your friends!'
        : groupTotalMs < 3600000
        ? `You and your friends put in ${Math.max(1, Math.floor(groupTotalMs / 60000))}m this week!`
        : `You and your friends put in ${hrs} ${hrs === 1 ? 'hour' : 'hours'} this week!`;
    personalCard = {
      user: u,
      totalMs: entry?.totalMs || 0,
      activeDays,
      completedSessions: entry?.completedSessions || 0,
      rank: entry?.rank || null,
      earnedAwards: awards.filter((a) => a.recipient.id === targetId).map((a) => a.title),
      encouragement:
        activeDays >= 6
          ? `You showed up ${activeDays} days this week. That's impressive!`
          : activeDays >= 4
          ? 'Your consistency is becoming your superpower.'
          : activeDays >= 1
          ? 'Showing up is half the win. Glad you studied with us.'
          : 'Every session counted. Keep going.',
      groupLine,
    };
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

async function commitStudySegmentSupabase(
  userId: string,
  roomId: string,
  roomName: string,
  timer: TimerState,
  nowMs: number,
  completed: boolean
): Promise<boolean> {
  if (timer.status !== 'studying' || timer.phase !== 'focus' || timer.startedAtMs === null) {
    return false;
  }
  const clampedMs = getActiveSegmentMs(timer, nowMs);
  if (clampedMs < 10000) return false;
  const dedupeKey = `${timer.sessionKey}_${timer.startedAtMs}`;
  const client = requireClient();
  const { error } = await client.from('study_sessions').upsert(
    {
      id: randomId('s'),
      session_key: dedupeKey,
      user_id: userId,
      room_id: roomId,
      room_name: roomName,
      mode: timer.mode,
      started_at_ms: Math.round(timer.startedAtMs),
      ended_at_ms: Math.round(timer.startedAtMs + clampedMs),
      duration_ms: Math.round(clampedMs),
      date_key: getDateKey(timer.startedAtMs, 0),
      completed,
    },
    { onConflict: 'session_key', ignoreDuplicates: true }
  );
  return !error;
}

export const supabaseBackend = {
  async getPreview(tzOffset: number): Promise<PublicPreviewResponse> {
    const client = requireClient();
    const { data: roomRows } = await client
      .from('rooms')
      .select('*')
      .eq('is_private', false)
      .order('last_active_at', { ascending: false })
      .limit(1);
    const featuredRow = roomRows?.[0] || null;
    const detail = featuredRow ? await buildRoomDetail(featuredRow, tzOffset) : null;
    const daily = await computeDaily(getDateKey(Date.now(), tzOffset), tzOffset);
    return {
      serverTime: Date.now(),
      featuredRoom: detail?.room || null,
      previewTiles: detail ? detail.participants.slice(0, 4) : [],
      dailyPreview: daily.entries.slice(0, 4),
      activeStudentsCount: daily.recap.activePeopleCount,
      totalFocusTodayMs: daily.recap.groupTotalMs,
      allowGuestLogin: ALLOW_PAGES_GUEST_LOGIN,
      publicLaunch: true,
    };
  },

  async signup(payload: {
    displayName: string;
    username: string;
    email: string;
    password: string;
    major?: string;
  }) {
    const client = requireClient();
    const displayName = sanitizeText(payload.displayName, 36);
    const username = sanitizeText(payload.username, 24).toLowerCase().replace(/[^a-z0-9_]/g, '');
    const email = sanitizeText(payload.email, 120).toLowerCase();
    if (displayName.length < 2) throw new Error('Display name must be at least 2 characters.');
    if (username.length < 2) throw new Error('Username must be at least 2 letters or numbers.');
    if (!email.includes('@')) throw new Error('Please enter a valid email address.');
    if (payload.password.length < 6) throw new Error('Password must be at least 6 characters.');

    const { data, error } = await client.auth.signUp({
      email,
      password: payload.password,
      options: {
        data: {
          display_name: displayName,
          username,
          major: sanitizeText(payload.major, 48) || 'Student',
        },
      },
    });
    if (error) throw new Error(error.message);
    if (!data.session || !data.user) {
      throw new Error('Account created! Please check your email to confirm, then log in.');
    }
    const profile = await ensureProfileRow(data.user);
    const settings = await fetchUserSettings(data.user.id);
    return {
      token: data.session.access_token,
      user: rowToPublicUser(profile, 0, settings),
      serverTime: Date.now(),
    };
  },

  async login(payload: { identifier: string; password: string }) {
    const client = requireClient();
    const email = sanitizeText(payload.identifier, 120).toLowerCase();
    if (!email.includes('@')) {
      throw new Error('Please sign in using your email address.');
    }
    const { data, error } = await client.auth.signInWithPassword({
      email,
      password: payload.password,
    });
    if (error || !data.session || !data.user) {
      throw new Error(error?.message || 'Invalid email or password.');
    }
    const profile = await ensureProfileRow(data.user);
    const settings = await fetchUserSettings(data.user.id);
    return {
      token: data.session.access_token,
      user: rowToPublicUser(profile, 0, settings),
      serverTime: Date.now(),
    };
  },

  async guestLogin(displayName: string) {
    if (!ALLOW_PAGES_GUEST_LOGIN) {
      throw new Error('Guest sign-in is disabled. Please create an account.');
    }
    const client = requireClient();
    const { data, error } = await client.auth.signInAnonymously({
      options: { data: { display_name: sanitizeText(displayName, 28) || 'Guest Student' } },
    });
    if (error || !data.session || !data.user) {
      throw new Error(
        error?.message || 'Anonymous guest sign-in is not enabled in Supabase Auth yet. Please sign up with email.'
      );
    }
    const profile = await ensureProfileRow(data.user);
    const settings = await fetchUserSettings(data.user.id);
    return {
      token: data.session.access_token,
      user: rowToPublicUser(profile, 0, settings),
      serverTime: Date.now(),
    };
  },

  async logout() {
    const client = requireClient();
    await client.auth.signOut();
    return { ok: true };
  },

  async me() {
    const client = requireClient();
    const { data } = await client.auth.getUser();
    if (!data.user) throw new Error('Please sign in to continue.');
    const profile = await ensureProfileRow(data.user);
    const settings = await fetchUserSettings(data.user.id);
    return {
      user: rowToPublicUser(profile, 0, settings),
      serverTime: Date.now(),
    };
  },

  async getDashboard(tzOffset: number): Promise<DashboardResponse> {
    const client = requireClient();
    const uid = await requireCurrentAuthUserId();
    const [profileRes, sessionsRes, weekly, settings, examsRes, friendsRes, recentRes] = await Promise.all([
      client.from('public_profiles').select('*').eq('id', uid).single(),
      client.from('study_sessions').select('started_at_ms, duration_ms, completed').eq('user_id', uid),
      computeWeekly(uid, tzOffset),
      fetchUserSettings(uid),
      client.from('exams').select('*').eq('user_id', uid).order('exam_at_ms', { ascending: true }),
      client
        .from('friendships')
        .select('from_user_id, to_user_id')
        .eq('status', 'accepted')
        .or(`from_user_id.eq.${uid},to_user_id.eq.${uid}`),
      client
        .from('recent_rooms')
        .select('room_id, visited_at')
        .eq('user_id', uid)
        .order('visited_at', { ascending: false })
        .limit(6),
    ]);
    if (!profileRes.data) throw new Error('Profile not found.');

    const allSessions = sessionsRes.data || [];
    const todayKey = getDateKey(Date.now(), tzOffset);
    let todayStudyMs = 0;
    let todaySessions = 0;
    for (const s of allSessions) {
      if (getDateKey(Number(s.started_at_ms), tzOffset) === todayKey) {
        todayStudyMs += Number(s.duration_ms || 0);
        if (s.completed) todaySessions++;
      }
    }
    const streak = computeStreakFromSessions(allSessions, tzOffset);

    const recentRoomIds = (recentRes.data || []).map((r) => String(r.room_id));
    const roomRowsRes =
      recentRoomIds.length > 0
        ? await client.from('rooms').select('*').in('id', recentRoomIds)
        : { data: [] };
    const recentRooms = await listRoomSummaries(roomRowsRes.data || []);

    const friendIds = (friendsRes.data || []).map((f) =>
      String(f.from_user_id) === uid ? String(f.to_user_id) : String(f.from_user_id)
    );
    const friendProfiles = await fetchProfilesMap(friendIds);
    const friendsStudying: PublicUser[] = Array.from(friendProfiles.values()).map((p) =>
      rowToPublicUser(p, 0)
    );

    const nowMs = Date.now();
    const exams = (examsRes.data || []).map((r) => rowToExam(r));
    const nextExam = exams.find((e) => e.examAtMs > nowMs) || null;
    const pendingMarksExams = settings.examMarksPromptEnabled
      ? exams.filter(
          (e) =>
            e.examAtMs <= nowMs &&
            nowMs - e.examAtMs >= TWO_DAYS_MS &&
            e.marksObtained === null &&
            !e.marksSkipped
        )
      : [];

    const achievements: DashboardResponse['recentAchievements'] = [];
    if (todaySessions >= 1) {
      achievements.push({
        id: 'ach_first',
        title: 'Session Started Today',
        subtitle: `${todaySessions} verified session${todaySessions === 1 ? '' : 's'} logged`,
      });
    }
    if (streak >= 2) {
      achievements.push({
        id: 'ach_streak',
        title: `${streak}-Day Study Streak`,
        subtitle: 'Consistency beats intensity',
      });
    }

    const weeklyEntry = weekly.entries.find((e) => e.user.id === uid);
    return {
      user: rowToPublicUser(profileRes.data as ProfileRow, streak, settings),
      todayStudyMs,
      todaySessions,
      dailyGoalMs: 2 * 3600000,
      weeklyRank: weeklyEntry?.rank || null,
      weeklyTotalParticipants: weekly.entries.length,
      weeklyStudyMs: weeklyEntry?.totalMs || 0,
      friendsStudying,
      recentRooms,
      recentAchievements: achievements,
      settings,
      nextExam: settings.examsEnabled ? nextExam : null,
      pendingMarksExams: settings.examsEnabled ? pendingMarksExams : [],
      serverTime: nowMs,
    };
  },

  async listRooms() {
    const client = requireClient();
    const uid = await getCurrentAuthUserId();
    const { data } = await client
      .from('rooms')
      .select('*')
      .order('last_active_at', { ascending: false });
    const visible = (data || []).filter((r) => !r.is_private || r.owner_id === uid);
    return {
      rooms: await listRoomSummaries(visible),
      serverTime: Date.now(),
    };
  },

  async createRoom(payload: { name: string; description: string; topic: string; isPrivate: boolean }) {
    const client = requireClient();
    const uid = await requireCurrentAuthUserId();
    const name = sanitizeText(payload.name, 64);
    if (name.length < 2) throw new Error('Room name must be at least 2 characters.');
    const now = Date.now();
    const id = randomId('r');
    const code = generateRoomCode();
    const row = {
      id,
      code,
      name,
      description: sanitizeText(payload.description, 140) || 'A quiet space to focus together.',
      topic: sanitizeText(payload.topic, 28) || 'Open Study',
      is_private: Boolean(payload.isPrivate),
      owner_id: uid,
      created_at: new Date(now).toISOString(),
      last_active_at: new Date(now).toISOString(),
    };
    const { error } = await client.from('rooms').insert(row);
    if (error) throw new Error(error.message);

    const t = defaultTimer(now);
    await Promise.all([
      client.from('room_members').upsert({ room_id: id, user_id: uid, joined_at: new Date(now).toISOString() }),
      client.from('room_timers').upsert({
        room_id: id,
        user_id: uid,
        mode: t.mode,
        phase: t.phase,
        status: t.status,
        started_at_ms: t.startedAtMs,
        accumulated_ms: t.accumulatedMs,
        target_duration_ms: t.targetDurationMs,
        pomodoro_focus_ms: t.pomodoroFocusMs,
        pomodoro_break_ms: t.pomodoroBreakMs,
        session_key: t.sessionKey,
        updated_at_ms: t.updatedAtMs,
      }),
      client.from('recent_rooms').upsert({ user_id: uid, room_id: id, visited_at: new Date(now).toISOString() }),
    ]);

    const detail = await buildRoomDetail(row, new Date().getTimezoneOffset());
    return { room: detail.room, detail };
  },

  async joinRoom(codeOrId: string) {
    const client = requireClient();
    const uid = await requireCurrentAuthUserId();
    const cleaned = sanitizeText(codeOrId, 48);
    const { data, error } = await client.rpc('find_room_by_code', { invite_code: cleaned });
    const roomRow = (data as Array<Record<string, unknown>> | null)?.[0];
    if (error || !roomRow) throw new Error('No room found with that code or invite link.');
    const roomId = String(roomRow.id);
    const now = Date.now();
    await client
      .from('room_members')
      .upsert({ room_id: roomId, user_id: uid, joined_at: new Date(now).toISOString() }, { onConflict: 'room_id,user_id', ignoreDuplicates: true });
    const { data: existingTimer } = await client
      .from('room_timers')
      .select('user_id')
      .eq('room_id', roomId)
      .eq('user_id', uid)
      .maybeSingle();
    if (!existingTimer) {
      const t = defaultTimer(now);
      await client.from('room_timers').upsert({
        room_id: roomId,
        user_id: uid,
        mode: t.mode,
        phase: t.phase,
        status: t.status,
        started_at_ms: null,
        accumulated_ms: 0,
        target_duration_ms: t.targetDurationMs,
        pomodoro_focus_ms: t.pomodoroFocusMs,
        pomodoro_break_ms: t.pomodoroBreakMs,
        session_key: t.sessionKey,
        updated_at_ms: now,
      });
    }
    await client.from('recent_rooms').upsert({ user_id: uid, room_id: roomId, visited_at: new Date(now).toISOString() });
    const detail = await buildRoomDetail(roomRow, new Date().getTimezoneOffset());
    return { room: detail.room, detail };
  },

  async leaveRoom(roomId: string) {
    const client = requireClient();
    const uid = await requireCurrentAuthUserId();
    const { data: timerRow } = await client
      .from('room_timers')
      .select('*')
      .eq('room_id', roomId)
      .eq('user_id', uid)
      .maybeSingle();
    if (timerRow) {
      const { data: roomRow } = await client.from('rooms').select('name').eq('id', roomId).maybeSingle();
      await commitStudySegmentSupabase(uid, roomId, roomRow?.name || '', rowToTimer(timerRow), Date.now(), false);
    }
    await Promise.all([
      client.from('room_members').delete().eq('room_id', roomId).eq('user_id', uid),
      client.from('room_timers').delete().eq('room_id', roomId).eq('user_id', uid),
    ]);
    return { ok: true };
  },

  async getRoom(roomId: string, tzOffset: number, onlineIds?: Set<string>): Promise<RoomDetail> {
    const client = requireClient();
    const { data } = await client.rpc('find_room_by_code', { invite_code: roomId });
    const roomRow = (data as Array<Record<string, unknown>> | null)?.[0];
    if (!roomRow) throw new Error('Room not found.');
    const uid = await getCurrentAuthUserId();
    if (roomRow.is_private && !uid) {
      throw new Error('This room is private. Sign in and join with an invite code.');
    }
    if (uid) {
      await client
        .from('recent_rooms')
        .upsert({ user_id: uid, room_id: String(roomRow.id), visited_at: new Date().toISOString() });
    }
    return buildRoomDetail(roomRow, tzOffset, onlineIds);
  },

  async ensureRoomMembership(roomId: string): Promise<void> {
    const client = requireClient();
    const uid = await getCurrentAuthUserId();
    if (!uid) return;
    const now = Date.now();
    await client
      .from('room_members')
      .upsert({ room_id: roomId, user_id: uid, joined_at: new Date(now).toISOString() }, { onConflict: 'room_id,user_id', ignoreDuplicates: true });
    const { data: existingTimer } = await client
      .from('room_timers')
      .select('user_id')
      .eq('room_id', roomId)
      .eq('user_id', uid)
      .maybeSingle();
    if (!existingTimer) {
      const t = defaultTimer(now);
      await client.from('room_timers').upsert({
        room_id: roomId,
        user_id: uid,
        mode: t.mode,
        phase: t.phase,
        status: t.status,
        started_at_ms: null,
        accumulated_ms: 0,
        target_duration_ms: t.targetDurationMs,
        pomodoro_focus_ms: t.pomodoroFocusMs,
        pomodoro_break_ms: t.pomodoroBreakMs,
        session_key: t.sessionKey,
        updated_at_ms: now,
      });
    }
  },

  async applyTimerAction(
    roomId: string,
    roomName: string,
    action: string,
    payload: Record<string, unknown>
  ): Promise<{ sessionLogged: boolean }> {
    const client = requireClient();
    const uid = await requireCurrentAuthUserId();
    const now = Date.now();
    const { data: row } = await client
      .from('room_timers')
      .select('*')
      .eq('room_id', roomId)
      .eq('user_id', uid)
      .maybeSingle();
    const current = rowToTimer(row || undefined);
    let next: TimerState = { ...current };
    let sessionLogged = false;

    switch (action) {
      case 'start': {
        if (current.status === 'studying' || current.status === 'break') return { sessionLogged: false };
        next = {
          ...current,
          status: current.phase === 'break' ? 'break' : 'studying',
          startedAtMs: now,
          sessionKey: current.accumulatedMs > 0 ? current.sessionKey : randomId('sess'),
          updatedAtMs: now,
        };
        break;
      }
      case 'pause': {
        if (current.status !== 'studying' && current.status !== 'break') return { sessionLogged: false };
        const seg = getActiveSegmentMs(current, now);
        if (current.status === 'studying' && current.phase === 'focus') {
          sessionLogged = await commitStudySegmentSupabase(uid, roomId, roomName, current, now, false);
        }
        next = {
          ...current,
          status: 'paused',
          startedAtMs: null,
          accumulatedMs:
            current.mode === 'stopwatch'
              ? current.accumulatedMs + seg
              : Math.min(current.targetDurationMs, current.accumulatedMs + seg),
          updatedAtMs: now,
        };
        break;
      }
      case 'resume': {
        if (current.status !== 'paused' && current.status !== 'idle') return { sessionLogged: false };
        next = {
          ...current,
          status: current.phase === 'break' ? 'break' : 'studying',
          startedAtMs: now,
          updatedAtMs: now,
        };
        break;
      }
      case 'reset': {
        if (current.status === 'studying' && current.phase === 'focus') {
          sessionLogged = await commitStudySegmentSupabase(
            uid,
            roomId,
            roomName,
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
        next = {
          ...current,
          status: 'idle',
          startedAtMs: null,
          accumulatedMs: 0,
          targetDurationMs: resetDuration,
          sessionKey: randomId('sess'),
          updatedAtMs: now,
        };
        break;
      }
      case 'complete': {
        if (current.phase === 'focus' && current.status === 'studying') {
          sessionLogged = await commitStudySegmentSupabase(uid, roomId, roomName, current, now, true);
        }
        if (current.mode === 'pomodoro') {
          const nextPhase: TimerPhase = current.phase === 'focus' ? 'break' : 'focus';
          next = {
            ...current,
            phase: nextPhase,
            status: 'idle',
            startedAtMs: null,
            accumulatedMs: 0,
            targetDurationMs: nextPhase === 'break' ? current.pomodoroBreakMs : current.pomodoroFocusMs,
            sessionKey: randomId('sess'),
            updatedAtMs: now,
          };
        } else {
          next = {
            ...current,
            status: 'idle',
            startedAtMs: null,
            accumulatedMs: 0,
            sessionKey: randomId('sess'),
            updatedAtMs: now,
          };
        }
        break;
      }
      case 'switch_phase': {
        const targetPhase: TimerPhase = payload.phase === 'break' ? 'break' : 'focus';
        if (current.status === 'studying' && current.phase === 'focus' && targetPhase === 'break') {
          sessionLogged = await commitStudySegmentSupabase(uid, roomId, roomName, current, now, true);
        }
        next = {
          ...current,
          phase: targetPhase,
          status: 'idle',
          startedAtMs: null,
          accumulatedMs: 0,
          targetDurationMs:
            current.mode === 'stopwatch'
              ? 0
              : targetPhase === 'break'
              ? current.pomodoroBreakMs
              : current.pomodoroFocusMs,
          sessionKey: randomId('sess'),
          updatedAtMs: now,
        };
        break;
      }
      case 'configure': {
        if (current.status === 'studying' && current.phase === 'focus') {
          sessionLogged = await commitStudySegmentSupabase(uid, roomId, roomName, current, now, false);
        }
        const allowed: TimerMode[] = ['stopwatch', 'countdown', 'pomodoro'];
        const mode: TimerMode = allowed.includes(payload.mode as TimerMode)
          ? (payload.mode as TimerMode)
          : current.mode;
        const focusMinRaw = Number(payload.focusMinutes);
        const breakMinRaw = Number(payload.breakMinutes);
        const focusMin = Number.isFinite(focusMinRaw)
          ? Math.min(240, Math.max(1, Math.round(focusMinRaw)))
          : Math.round(current.pomodoroFocusMs / 60000);
        const breakMin = Number.isFinite(breakMinRaw)
          ? Math.min(60, Math.max(1, Math.round(breakMinRaw)))
          : Math.round(current.pomodoroBreakMs / 60000);
        next = {
          mode,
          phase: 'focus',
          status: 'idle',
          startedAtMs: null,
          accumulatedMs: 0,
          targetDurationMs: mode === 'stopwatch' ? 0 : focusMin * 60000,
          pomodoroFocusMs: focusMin * 60000,
          pomodoroBreakMs: breakMin * 60000,
          sessionKey: randomId('sess'),
          updatedAtMs: now,
        };
        break;
      }
      default:
        return { sessionLogged: false };
    }

    await client.from('room_timers').upsert({
      room_id: roomId,
      user_id: uid,
      mode: next.mode,
      phase: next.phase,
      status: next.status,
      started_at_ms: next.startedAtMs,
      accumulated_ms: Math.round(next.accumulatedMs),
      target_duration_ms: Math.round(next.targetDurationMs),
      pomodoro_focus_ms: Math.round(next.pomodoroFocusMs),
      pomodoro_break_ms: Math.round(next.pomodoroBreakMs),
      session_key: next.sessionKey,
      updated_at_ms: next.updatedAtMs,
    });
    return { sessionLogged };
  },

  async sendChatMessage(roomId: string, text: string): Promise<void> {
    const client = requireClient();
    const uid = await requireCurrentAuthUserId();
    const cleaned = sanitizeText(text, 500);
    if (!cleaned) return;
    const now = Date.now();
    const { error } = await client.from('chat_messages').insert({
      id: randomId('m'),
      room_id: roomId,
      user_id: uid,
      text: cleaned,
      created_at: new Date(now).toISOString(),
      created_at_ms: now,
    });
    if (error) throw new Error(error.message);
  },

  getDailyLeaderboard: (tzOffset: number, date?: string) =>
    computeDaily(date || getDateKey(Date.now(), tzOffset), tzOffset),

  async getWeeklyLeaderboard(tzOffset: number) {
    const uid = await getCurrentAuthUserId();
    return computeWeekly(uid, tzOffset);
  },

  async searchUsers(q: string) {
    const client = requireClient();
    const uid = await requireCurrentAuthUserId();
    const term = sanitizeText(q, 48).toLowerCase();
    const { data } = await client.from('public_profiles').select('*').limit(40);
    const matches = (data || [])
      .filter((u) => {
        if (u.id === uid) return false;
        if (!term) return !u.is_guest;
        return (
          String(u.display_name || '').toLowerCase().includes(term) ||
          String(u.username || '').toLowerCase().includes(term) ||
          String(u.major || '').toLowerCase().includes(term)
        );
      })
      .slice(0, 16)
      .map((u) => rowToPublicUser(u as ProfileRow, 0));
    return { users: matches };
  },

  async getProfile(idOrUsername: string, tzOffset: number): Promise<UserProfileResponse> {
    const client = requireClient();
    const viewerId = await getCurrentAuthUserId();
    const { data: allProfiles } = await client.from('public_profiles').select('*');
    const key = idOrUsername.toLowerCase();
    const target = (allProfiles || []).find(
      (u) => String(u.id).toLowerCase() === key || String(u.username).toLowerCase() === key
    ) as ProfileRow | undefined;
    if (!target) throw new Error('Student profile not found.');

    const { data: sessions } = await client
      .from('study_sessions')
      .select('started_at_ms, duration_ms, completed')
      .eq('user_id', target.id);
    const list = sessions || [];
    const totalStudyMs = list.reduce((s, x) => s + Number(x.duration_ms || 0), 0);
    const totalSessions = list.filter((x) => x.completed).length;
    const todayKey = getDateKey(Date.now(), tzOffset);
    const todayStudyMs = list
      .filter((x) => getDateKey(Number(x.started_at_ms), tzOffset) === todayKey)
      .reduce((s, x) => s + Number(x.duration_ms || 0), 0);

    const { dayKeys } = getMondayStart(Date.now(), tzOffset);
    const dayLabels = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const weeklyDailyMs = dayKeys.map((dk, idx) => ({
      day: dayLabels[idx],
      ms: list
        .filter((x) => getDateKey(Number(x.started_at_ms), tzOffset) === dk)
        .reduce((s, x) => s + Number(x.duration_ms || 0), 0),
    }));
    const weeklyStudyMs = weeklyDailyMs.reduce((s, x) => s + x.ms, 0);
    const streakDays = computeStreakFromSessions(list, tzOffset);

    let friendshipStatus: UserProfileResponse['friendshipStatus'] = 'none';
    let friendRequestId: string | undefined;
    if (viewerId === target.id) {
      friendshipStatus = 'self';
    } else if (viewerId) {
      const { data: frs } = await client
        .from('friendships')
        .select('*')
        .or(`from_user_id.eq.${viewerId},to_user_id.eq.${viewerId}`);
      const match = (frs || []).find(
        (f) =>
          (f.from_user_id === viewerId && f.to_user_id === target.id) ||
          (f.from_user_id === target.id && f.to_user_id === viewerId)
      );
      if (match) {
        if (match.status === 'accepted') friendshipStatus = 'friends';
        else if (match.status === 'pending' && match.from_user_id === viewerId) friendshipStatus = 'outgoing';
        else if (match.status === 'pending') {
          friendshipStatus = 'incoming';
          friendRequestId = match.id;
        }
      }
    }

    const weekly = await computeWeekly(target.id, tzOffset);
    const earnedAwards = weekly.awards
      .filter((a) => a.recipient.id === target.id)
      .map((a) => ({
        id: a.id,
        title: a.title,
        metricLabel: a.metricLabel,
        weekLabel: weekly.weekLabel,
      }));

    return {
      user: rowToPublicUser(target, streakDays),
      totalStudyMs,
      totalSessions,
      todayStudyMs,
      weeklyStudyMs,
      weeklyDailyMs,
      streakDays,
      achievements:
        totalSessions > 0
          ? [{ id: 'ach_active', title: 'Active Student', description: `${totalSessions} completed sessions`, period: 'All time' }]
          : [],
      pastPositions: [],
      earnedAwards,
      friendshipStatus,
      friendRequestId,
    };
  },

  async updateProfile(payload: { displayName?: string; bio?: string; major?: string }) {
    const client = requireClient();
    const uid = await requireCurrentAuthUserId();
    const updates: Record<string, string> = {};
    if (typeof payload.displayName === 'string' && sanitizeText(payload.displayName, 36).length >= 2) {
      updates.display_name = sanitizeText(payload.displayName, 36);
      updates.initials = makeInitials(updates.display_name);
    }
    if (typeof payload.bio === 'string') updates.bio = sanitizeText(payload.bio, 180);
    if (typeof payload.major === 'string') updates.major = sanitizeText(payload.major, 48) || 'Student';
    const { data, error } = await client
      .from('users')
      .update(updates)
      .eq('id', uid)
      .select('id, username, display_name, avatar_url, bio, major, initials, accent_color, is_guest, created_at')
      .single();
    if (error || !data) throw new Error(error?.message || 'Could not update profile.');
    const settings = await fetchUserSettings(uid);
    return { user: rowToPublicUser(data as ProfileRow, 0, settings) };
  },

  async getFriends(): Promise<FriendsResponse> {
    const client = requireClient();
    const uid = await requireCurrentAuthUserId();
    const { data: frs } = await client
      .from('friendships')
      .select('*')
      .or(`from_user_id.eq.${uid},to_user_id.eq.${uid}`);
    const list = frs || [];
    const userIds = list.flatMap((f) => [String(f.from_user_id), String(f.to_user_id)]);
    const profiles = await fetchProfilesMap(userIds);

    const friends: FriendEntry[] = [];
    const incomingRequests: FriendRequestEntry[] = [];
    const outgoingRequests: FriendRequestEntry[] = [];

    for (const f of list) {
      const fromP = profiles.get(String(f.from_user_id));
      const toP = profiles.get(String(f.to_user_id));
      if (!fromP || !toP) continue;
      if (f.status === 'accepted') {
        const other = f.from_user_id === uid ? toP : fromP;
        friends.push({ user: rowToPublicUser(other, 0), since: new Date(f.updated_at).toISOString() });
      } else if (f.status === 'pending' && f.to_user_id === uid) {
        incomingRequests.push({
          id: f.id,
          from: rowToPublicUser(fromP, 0),
          to: rowToPublicUser(toP, 0),
          status: 'pending',
          createdAt: new Date(f.created_at).toISOString(),
        });
      } else if (f.status === 'pending' && f.from_user_id === uid) {
        outgoingRequests.push({
          id: f.id,
          from: rowToPublicUser(fromP, 0),
          to: rowToPublicUser(toP, 0),
          status: 'pending',
          createdAt: new Date(f.created_at).toISOString(),
        });
      }
    }
    return { friends, incomingRequests, outgoingRequests };
  },

  async sendFriendRequest(userId: string) {
    const client = requireClient();
    const uid = await requireCurrentAuthUserId();
    if (uid === userId) throw new Error('You cannot add yourself.');
    const id = randomId('fr');
    const nowIso = new Date().toISOString();
    const { error } = await client.from('friendships').insert({
      id,
      from_user_id: uid,
      to_user_id: userId,
      status: 'pending',
      created_at: nowIso,
      updated_at: nowIso,
    });
    if (error) throw new Error(error.code === '23505' ? 'Friend request already exists.' : error.message);
    return { ok: true, id };
  },

  async respondFriendRequest(requestId: string, action: 'accept' | 'decline') {
    const client = requireClient();
    await requireCurrentAuthUserId();
    const status = action === 'accept' ? 'accepted' : 'declined';
    const { error } = await client
      .from('friendships')
      .update({ status, updated_at: new Date().toISOString() })
      .eq('id', requestId);
    if (error) throw new Error(error.message);
    return { ok: true, status };
  },

  async getExams(): Promise<ExamsResponse> {
    const client = requireClient();
    const uid = await requireCurrentAuthUserId();
    const [settings, examsRes] = await Promise.all([
      fetchUserSettings(uid),
      client.from('exams').select('*').eq('user_id', uid).order('exam_at_ms', { ascending: true }),
    ]);
    const nowMs = Date.now();
    const mine = (examsRes.data || []).map((r) => rowToExam(r));
    return {
      settings,
      upcoming: mine.filter((e) => e.examAtMs > nowMs),
      recentlyFinished: mine.filter(
        (e) => e.examAtMs <= nowMs && nowMs - e.examAtMs < TWO_DAYS_MS && e.marksObtained === null && !e.marksSkipped
      ),
      pendingMarks: settings.examMarksPromptEnabled
        ? mine.filter(
            (e) => e.examAtMs <= nowMs && nowMs - e.examAtMs >= TWO_DAYS_MS && e.marksObtained === null && !e.marksSkipped
          )
        : [],
      completed: mine.filter((e) => e.marksObtained !== null),
      serverTime: nowMs,
    };
  },

  async createExam(payload: { subject: string; examAtMs: number; notes?: string; maxMarks?: number }) {
    const client = requireClient();
    const uid = await requireCurrentAuthUserId();
    const subject = sanitizeText(payload.subject, 80);
    if (!subject) throw new Error('Please enter an exam subject.');
    const row = {
      id: randomId('ex'),
      user_id: uid,
      subject,
      exam_at_ms: Math.round(payload.examAtMs),
      notes: sanitizeText(payload.notes, 200),
      max_marks: Math.min(10000, Math.max(1, Math.round(Number(payload.maxMarks) || 100))),
      marks_obtained: null,
      marks_skipped: false,
      created_at: new Date().toISOString(),
    };
    const { error } = await client.from('exams').insert(row);
    if (error) throw new Error(error.message);
    return { exam: rowToExam(row), serverTime: Date.now() };
  },

  async deleteExam(examId: string) {
    const client = requireClient();
    const uid = await requireCurrentAuthUserId();
    await client.from('exams').delete().eq('id', examId).eq('user_id', uid);
    return { ok: true };
  },

  async submitExamMarks(
    examId: string,
    payload: { marksObtained?: number; maxMarks?: number; action?: 'save' | 'skip' }
  ) {
    const client = requireClient();
    const uid = await requireCurrentAuthUserId();
    const update: Record<string, unknown> =
      payload.action === 'skip'
        ? { marks_skipped: true }
        : {
            marks_obtained: Number(payload.marksObtained ?? 0),
            marks_skipped: false,
            ...(payload.maxMarks ? { max_marks: Math.round(payload.maxMarks) } : {}),
          };
    const { data, error } = await client
      .from('exams')
      .update(update)
      .eq('id', examId)
      .eq('user_id', uid)
      .select('*')
      .single();
    if (error || !data) throw new Error(error?.message || 'Could not save marks.');
    return { exam: rowToExam(data) };
  },

  async getSettings() {
    const uid = await requireCurrentAuthUserId();
    return { settings: await fetchUserSettings(uid) };
  },

  async updateSettings(payload: Partial<UserSettings>) {
    const client = requireClient();
    const uid = await requireCurrentAuthUserId();
    const current = await fetchUserSettings(uid);
    const next: UserSettings = {
      examsEnabled: payload.examsEnabled ?? current.examsEnabled,
      examMarksPromptEnabled: payload.examMarksPromptEnabled ?? current.examMarksPromptEnabled,
    };
    const { error } = await client.from('user_settings').upsert({
      user_id: uid,
      exams_enabled: next.examsEnabled,
      exam_marks_prompt_enabled: next.examMarksPromptEnabled,
      updated_at: new Date().toISOString(),
    });
    if (error) throw new Error(error.message);
    return { settings: next };
  },

  async getAnalysis(tzOffset: number, month?: string): Promise<AnalysisResponse> {
    const client = requireClient();
    const uid = await requireCurrentAuthUserId();
    const [sessionsRes, examsRes] = await Promise.all([
      client.from('study_sessions').select('started_at_ms, duration_ms, completed').eq('user_id', uid),
      client.from('exams').select('*').eq('user_id', uid).order('exam_at_ms', { ascending: true }),
    ]);

    const nowKey = getDateKey(Date.now(), tzOffset);
    const monthKey = month && /^\d{4}-\d{2}$/.test(month) ? month : nowKey.slice(0, 7);
    const [yStr, mStr] = monthKey.split('-');
    const year = Number(yStr);
    const monthIdx = Number(mStr) - 1;
    const daysInMonth = new Date(Date.UTC(year, monthIdx + 1, 0)).getUTCDate();
    const monthLabel = `${MONTH_NAMES[monthIdx]} ${year}`;

    const dayTotals = new Map<string, { ms: number; sessions: number }>();
    for (const s of sessionsRes.data || []) {
      const dk = getDateKey(Number(s.started_at_ms), tzOffset);
      if (!dk.startsWith(monthKey)) continue;
      const cur = dayTotals.get(dk) || { ms: 0, sessions: 0 };
      cur.ms += Number(s.duration_ms || 0);
      if (s.completed) cur.sessions++;
      dayTotals.set(dk, cur);
    }

    const dailyStudy: AnalysisDailyPoint[] = [];
    let bestDayMs = 0;
    let bestDayLabel: string | null = null;
    let totalMonthMs = 0;
    let activeDays = 0;

    for (let day = 1; day <= daysInMonth; day++) {
      const dk = `${monthKey}-${String(day).padStart(2, '0')}`;
      const stat = dayTotals.get(dk) || { ms: 0, sessions: 0 };
      const label = `${MONTH_NAMES[monthIdx]} ${day}`;
      totalMonthMs += stat.ms;
      if (stat.ms > 0) activeDays++;
      if (stat.ms > bestDayMs) {
        bestDayMs = stat.ms;
        bestDayLabel = label;
      }
      dailyStudy.push({
        dateKey: dk,
        day,
        label,
        ms: stat.ms,
        hours: Number((stat.ms / 3600000).toFixed(2)),
        sessions: stat.sessions,
      });
    }

    const results: AnalysisResultPoint[] = (examsRes.data || [])
      .map((r) => rowToExam(r))
      .filter((e) => e.marksObtained !== null && e.maxMarks > 0)
      .map((e) => {
        const dt = new Date(e.examAtMs);
        return {
          id: e.id,
          subject: e.subject,
          dateLabel: `${MONTH_NAMES[dt.getMonth()]} ${dt.getDate()}`,
          examAtMs: e.examAtMs,
          marksObtained: e.marksObtained!,
          maxMarks: e.maxMarks,
          percentage: Number(((e.marksObtained! / e.maxMarks) * 100).toFixed(1)),
        };
      });

    const avgScorePct =
      results.length > 0
        ? Number((results.reduce((s, r) => s + r.percentage, 0) / results.length).toFixed(1))
        : null;
    const bestScorePct =
      results.length > 0 ? Math.max(...results.map((r) => r.percentage)) : null;

    return {
      monthKey,
      monthLabel,
      dailyStudy,
      results,
      summary: {
        totalMonthMs,
        avgDailyMs: Math.round(totalMonthMs / Math.max(1, activeDays)),
        bestDayLabel,
        bestDayMs,
        activeDays,
        avgScorePct,
        bestScorePct,
        totalExamsLogged: results.length,
      },
    };
  },
};
