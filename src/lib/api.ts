import type {
  AnalysisResponse,
  DailyLeaderboardResponse,
  DashboardResponse,
  ExamRecord,
  ExamsResponse,
  FriendsResponse,
  PublicPreviewResponse,
  PublicUser,
  RoomDetail,
  StudyRoomSummary,
  UserProfileResponse,
  UserSettings,
  WeeklyLeaderboardResponse,
} from '../types';

import { isSupabaseMode } from './supabaseClient';
import { supabaseBackend } from './supabaseBackend';

let inMemoryToken: string | null = null;

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export function getTzOffset(): number {
  return new Date().getTimezoneOffset();
}

async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('X-Requested-With', 'PadiDaParama');
  if (inMemoryToken) {
    headers.set('Authorization', `Bearer ${inMemoryToken}`);
  }
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const res = await fetch(path, { ...init, headers, credentials: 'same-origin' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(typeof data?.error === 'string' ? data.error : 'Request failed');
  }
  return data as T;
}

export const api = {
  getPreview: () =>
    isSupabaseMode
      ? supabaseBackend.getPreview(getTzOffset())
      : apiRequest<PublicPreviewResponse>(`/api/public/preview?tzOffset=${getTzOffset()}`),

  signup: (payload: {
    displayName: string;
    username: string;
    email: string;
    password: string;
    major?: string;
  }) =>
    isSupabaseMode
      ? supabaseBackend.signup(payload)
      : apiRequest<{ token: string; user: PublicUser; serverTime: number }>('/api/auth/signup', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),

  login: (payload: { identifier: string; password: string }) =>
    isSupabaseMode
      ? supabaseBackend.login(payload)
      : apiRequest<{ token: string; user: PublicUser; serverTime: number }>('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),

  guestLogin: (displayName: string) =>
    isSupabaseMode
      ? supabaseBackend.guestLogin(displayName)
      : apiRequest<{ token: string; user: PublicUser; serverTime: number }>('/api/auth/guest', {
          method: 'POST',
          body: JSON.stringify({ displayName }),
        }),

  logout: () =>
    isSupabaseMode
      ? supabaseBackend.logout()
      : apiRequest<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  me: () =>
    isSupabaseMode
      ? supabaseBackend.me()
      : apiRequest<{ user: PublicUser; serverTime: number }>('/api/auth/me'),

  getDashboard: () =>
    isSupabaseMode
      ? supabaseBackend.getDashboard(getTzOffset())
      : apiRequest<DashboardResponse>(`/api/dashboard?tzOffset=${getTzOffset()}`),

  listRooms: () =>
    isSupabaseMode
      ? supabaseBackend.listRooms()
      : apiRequest<{ rooms: StudyRoomSummary[]; serverTime: number }>('/api/rooms'),

  createRoom: (payload: {
    name: string;
    description: string;
    topic: string;
    isPrivate: boolean;
  }) =>
    isSupabaseMode
      ? supabaseBackend.createRoom(payload)
      : apiRequest<{ room: StudyRoomSummary; detail: RoomDetail }>('/api/rooms', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),

  joinRoom: (codeOrId: string) =>
    isSupabaseMode
      ? supabaseBackend.joinRoom(codeOrId)
      : apiRequest<{ room: StudyRoomSummary; detail: RoomDetail }>('/api/rooms/join', {
          method: 'POST',
          body: JSON.stringify({ code: codeOrId }),
        }),

  leaveRoom: (roomId: string) =>
    isSupabaseMode
      ? supabaseBackend.leaveRoom(roomId)
      : apiRequest<{ ok: boolean }>(`/api/rooms/${encodeURIComponent(roomId)}/leave`, {
          method: 'POST',
        }),

  getRoom: (roomId: string) =>
    isSupabaseMode
      ? supabaseBackend.getRoom(roomId, getTzOffset())
      : apiRequest<RoomDetail>(
          `/api/rooms/${encodeURIComponent(roomId)}?tzOffset=${getTzOffset()}`
        ),

  getDailyLeaderboard: (date?: string) =>
    isSupabaseMode
      ? supabaseBackend.getDailyLeaderboard(getTzOffset(), date)
      : apiRequest<DailyLeaderboardResponse>(
          `/api/leaderboards/daily?tzOffset=${getTzOffset()}${
            date ? `&date=${encodeURIComponent(date)}` : ''
          }`
        ),

  getWeeklyLeaderboard: () =>
    isSupabaseMode
      ? supabaseBackend.getWeeklyLeaderboard(getTzOffset())
      : apiRequest<WeeklyLeaderboardResponse>(
          `/api/leaderboards/weekly?tzOffset=${getTzOffset()}`
        ),

  searchUsers: (q: string) =>
    isSupabaseMode
      ? supabaseBackend.searchUsers(q)
      : apiRequest<{ users: PublicUser[] }>(`/api/users/search?q=${encodeURIComponent(q)}`),

  getProfile: (idOrUsername: string) =>
    isSupabaseMode
      ? supabaseBackend.getProfile(idOrUsername, getTzOffset())
      : apiRequest<UserProfileResponse>(
          `/api/users/${encodeURIComponent(idOrUsername)}/profile?tzOffset=${getTzOffset()}`
        ),

  updateProfile: (payload: { displayName?: string; bio?: string; major?: string }) =>
    isSupabaseMode
      ? supabaseBackend.updateProfile(payload)
      : apiRequest<{ user: PublicUser }>('/api/users/me', {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }),

  getFriends: () =>
    isSupabaseMode
      ? supabaseBackend.getFriends()
      : apiRequest<FriendsResponse>('/api/friends'),

  sendFriendRequest: (userId: string) =>
    isSupabaseMode
      ? supabaseBackend.sendFriendRequest(userId)
      : apiRequest<{ ok: boolean; id: string }>('/api/friends/request', {
          method: 'POST',
          body: JSON.stringify({ userId }),
        }),

  respondFriendRequest: (requestId: string, action: 'accept' | 'decline') =>
    isSupabaseMode
      ? supabaseBackend.respondFriendRequest(requestId, action)
      : apiRequest<{ ok: boolean; status: string }>('/api/friends/respond', {
          method: 'POST',
          body: JSON.stringify({ requestId, action }),
        }),

  getExams: () =>
    isSupabaseMode
      ? supabaseBackend.getExams()
      : apiRequest<ExamsResponse>('/api/exams'),

  createExam: (payload: {
    subject: string;
    examAtMs: number;
    notes?: string;
    maxMarks?: number;
  }) =>
    isSupabaseMode
      ? supabaseBackend.createExam(payload)
      : apiRequest<{ exam: ExamRecord; serverTime: number }>('/api/exams', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),

  deleteExam: (examId: string) =>
    isSupabaseMode
      ? supabaseBackend.deleteExam(examId)
      : apiRequest<{ ok: boolean }>(`/api/exams/${encodeURIComponent(examId)}`, {
          method: 'DELETE',
        }),

  submitExamMarks: (
    examId: string,
    payload: { marksObtained?: number; maxMarks?: number; action?: 'save' | 'skip' }
  ) =>
    isSupabaseMode
      ? supabaseBackend.submitExamMarks(examId, payload)
      : apiRequest<{ exam: ExamRecord }>(`/api/exams/${encodeURIComponent(examId)}/marks`, {
          method: 'POST',
          body: JSON.stringify(payload),
        }),

  getSettings: () =>
    isSupabaseMode
      ? supabaseBackend.getSettings()
      : apiRequest<{ settings: UserSettings }>('/api/settings'),

  updateSettings: (payload: Partial<UserSettings>) =>
    isSupabaseMode
      ? supabaseBackend.updateSettings(payload)
      : apiRequest<{ settings: UserSettings }>('/api/settings', {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }),

  getAnalysis: (month?: string) =>
    isSupabaseMode
      ? supabaseBackend.getAnalysis(getTzOffset(), month)
      : apiRequest<AnalysisResponse>(
          `/api/analysis?tzOffset=${getTzOffset()}${
            month ? `&month=${encodeURIComponent(month)}` : ''
          }`
        ),
};

export function getWebSocketUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}
