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
    apiRequest<PublicPreviewResponse>(`/api/public/preview?tzOffset=${getTzOffset()}`),

  signup: (payload: {
    displayName: string;
    username: string;
    email: string;
    password: string;
    major?: string;
  }) =>
    apiRequest<{ token: string; user: PublicUser; serverTime: number }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { identifier: string; password: string }) =>
    apiRequest<{ token: string; user: PublicUser; serverTime: number }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  guestLogin: (displayName: string) =>
    apiRequest<{ token: string; user: PublicUser; serverTime: number }>('/api/auth/guest', {
      method: 'POST',
      body: JSON.stringify({ displayName }),
    }),

  logout: () => apiRequest<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  me: () => apiRequest<{ user: PublicUser; serverTime: number }>('/api/auth/me'),

  getDashboard: () =>
    apiRequest<DashboardResponse>(`/api/dashboard?tzOffset=${getTzOffset()}`),

  listRooms: () =>
    apiRequest<{ rooms: StudyRoomSummary[]; serverTime: number }>('/api/rooms'),

  createRoom: (payload: {
    name: string;
    description: string;
    topic: string;
    isPrivate: boolean;
  }) =>
    apiRequest<{ room: StudyRoomSummary; detail: RoomDetail }>('/api/rooms', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  joinRoom: (codeOrId: string) =>
    apiRequest<{ room: StudyRoomSummary; detail: RoomDetail }>('/api/rooms/join', {
      method: 'POST',
      body: JSON.stringify({ code: codeOrId }),
    }),

  leaveRoom: (roomId: string) =>
    apiRequest<{ ok: boolean }>(`/api/rooms/${encodeURIComponent(roomId)}/leave`, {
      method: 'POST',
    }),

  getRoom: (roomId: string) =>
    apiRequest<RoomDetail>(
      `/api/rooms/${encodeURIComponent(roomId)}?tzOffset=${getTzOffset()}`
    ),

  getDailyLeaderboard: (date?: string) =>
    apiRequest<DailyLeaderboardResponse>(
      `/api/leaderboards/daily?tzOffset=${getTzOffset()}${
        date ? `&date=${encodeURIComponent(date)}` : ''
      }`
    ),

  getWeeklyLeaderboard: () =>
    apiRequest<WeeklyLeaderboardResponse>(`/api/leaderboards/weekly?tzOffset=${getTzOffset()}`),

  searchUsers: (q: string) =>
    apiRequest<{ users: PublicUser[] }>(`/api/users/search?q=${encodeURIComponent(q)}`),

  getProfile: (idOrUsername: string) =>
    apiRequest<UserProfileResponse>(
      `/api/users/${encodeURIComponent(idOrUsername)}/profile?tzOffset=${getTzOffset()}`
    ),

  updateProfile: (payload: { displayName?: string; bio?: string; major?: string }) =>
    apiRequest<{ user: PublicUser }>('/api/users/me', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getFriends: () => apiRequest<FriendsResponse>('/api/friends'),

  sendFriendRequest: (userId: string) =>
    apiRequest<{ ok: boolean; id: string }>('/api/friends/request', {
      method: 'POST',
      body: JSON.stringify({ userId }),
    }),

  respondFriendRequest: (requestId: string, action: 'accept' | 'decline') =>
    apiRequest<{ ok: boolean; status: string }>('/api/friends/respond', {
      method: 'POST',
      body: JSON.stringify({ requestId, action }),
    }),

  getExams: () => apiRequest<ExamsResponse>('/api/exams'),

  createExam: (payload: {
    subject: string;
    examAtMs: number;
    notes?: string;
    maxMarks?: number;
  }) =>
    apiRequest<{ exam: ExamRecord; serverTime: number }>('/api/exams', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteExam: (examId: string) =>
    apiRequest<{ ok: boolean }>(`/api/exams/${encodeURIComponent(examId)}`, {
      method: 'DELETE',
    }),

  submitExamMarks: (
    examId: string,
    payload: { marksObtained?: number; maxMarks?: number; action?: 'save' | 'skip' }
  ) =>
    apiRequest<{ exam: ExamRecord }>(`/api/exams/${encodeURIComponent(examId)}/marks`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getSettings: () => apiRequest<{ settings: UserSettings }>('/api/settings'),

  updateSettings: (payload: Partial<UserSettings>) =>
    apiRequest<{ settings: UserSettings }>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  getAnalysis: (month?: string) =>
    apiRequest<AnalysisResponse>(
      `/api/analysis?tzOffset=${getTzOffset()}${
        month ? `&month=${encodeURIComponent(month)}` : ''
      }`
    ),
};

export function getWebSocketUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws`;
}
