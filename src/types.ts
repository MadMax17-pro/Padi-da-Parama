export type TimerMode = 'stopwatch' | 'countdown' | 'pomodoro';
export type TimerPhase = 'focus' | 'break';
export type ParticipantStatus = 'studying' | 'break' | 'paused' | 'idle' | 'offline';

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  bio: string;
  major: string;
  initials: string;
  accentColor: string;
  streakDays: number;
  createdAt: string;
  isOnline?: boolean;
  currentStatus?: ParticipantStatus;
  currentRoomId?: string | null;
  currentRoomName?: string | null;
  settings?: UserSettings;
}

export interface TimerState {
  mode: TimerMode;
  phase: TimerPhase;
  status: ParticipantStatus;
  startedAtMs: number | null;
  accumulatedMs: number;
  targetDurationMs: number;
  pomodoroFocusMs: number;
  pomodoroBreakMs: number;
  sessionKey: string;
  updatedAtMs: number;
}

export interface RoomParticipant {
  user: PublicUser;
  timer: TimerState;
  todayStudyMs: number;
  todaySessions: number;
  joinedAtMs: number;
  isOnline: boolean;
}

export interface ChatMessage {
  id: string;
  roomId: string;
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  initials: string;
  accentColor: string;
  text: string;
  createdAt: string;
  createdAtMs: number;
}

export interface StudyRoomSummary {
  id: string;
  code: string;
  name: string;
  description: string;
  topic: string;
  isPrivate: boolean;
  ownerId: string;
  ownerName: string;
  participantCount: number;
  onlineCount: number;
  studyingCount: number;
  createdAt: string;
  lastActiveAt: string;
  previewParticipants: Array<{
    displayName: string;
    avatarUrl: string | null;
    initials: string;
    accentColor: string;
    status: ParticipantStatus;
  }>;
}

export interface RoomDetail {
  room: StudyRoomSummary;
  participants: RoomParticipant[];
  messages: ChatMessage[];
  serverTime: number;
}

export interface DailyLeaderboardEntry {
  rank: number;
  user: PublicUser;
  totalMs: number;
  completedSessions: number;
}

export interface DailyLeaderboardResponse {
  dateKey: string;
  label: string;
  serverTime: number;
  entries: DailyLeaderboardEntry[];
  recap: {
    mvpName: string | null;
    mvpMs: number;
    groupTotalMs: number;
    activePeopleCount: number;
    totalSessions: number;
    messages: string[];
  };
}

export interface WeeklyAward {
  id:
    | 'consistency'
    | 'night_owl'
    | 'early_bird'
    | 'comeback'
    | 'focus_champion'
    | 'team_player';
  title: string;
  subtitle: string;
  recipient: PublicUser;
  metricLabel: string;
  accent: string;
}

export interface WeeklyLeaderboardEntry {
  rank: number;
  user: PublicUser;
  totalMs: number;
  previousWeekMs: number;
  activeDays: number;
  completedSessions: number;
  dailyBreakdownMs: number[]; // 7 entries: Mon -> Sun
}

export interface WeeklyLeaderboardResponse {
  weekStartKey: string;
  weekEndKey: string;
  weekLabel: string;
  serverTime: number;
  entries: WeeklyLeaderboardEntry[];
  groupStats: {
    totalMs: number;
    activeStudents: number;
    totalSessions: number;
    averageActiveDays: number;
  };
  awards: WeeklyAward[];
  personalCard: {
    user: PublicUser;
    totalMs: number;
    activeDays: number;
    completedSessions: number;
    rank: number | null;
    earnedAwards: string[];
    encouragement: string;
    groupLine: string;
  } | null;
}

export interface UserProfileResponse {
  user: PublicUser;
  totalStudyMs: number;
  totalSessions: number;
  todayStudyMs: number;
  weeklyStudyMs: number;
  weeklyDailyMs: Array<{ day: string; ms: number }>;
  streakDays: number;
  achievements: Array<{
    id: string;
    title: string;
    description: string;
    period: string;
  }>;
  pastPositions: Array<{
    period: string;
    type: 'Daily' | 'Weekly';
    rank: number;
    totalMs: number;
  }>;
  earnedAwards: Array<{
    id: string;
    title: string;
    metricLabel: string;
    weekLabel: string;
  }>;
  friendshipStatus: 'self' | 'friends' | 'outgoing' | 'incoming' | 'none';
  friendRequestId?: string;
}

export interface FriendEntry {
  user: PublicUser;
  since: string;
}

export interface FriendRequestEntry {
  id: string;
  from: PublicUser;
  to: PublicUser;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: string;
}

export interface FriendsResponse {
  friends: FriendEntry[];
  incomingRequests: FriendRequestEntry[];
  outgoingRequests: FriendRequestEntry[];
}

export interface UserSettings {
  examsEnabled: boolean;
  examMarksPromptEnabled: boolean;
}

export interface ExamRecord {
  id: string;
  userId: string;
  subject: string;
  examAtMs: number;
  notes: string;
  maxMarks: number;
  marksObtained: number | null;
  marksSkipped: boolean;
  createdAt: string;
}

export interface ExamsResponse {
  settings: UserSettings;
  upcoming: ExamRecord[];
  recentlyFinished: ExamRecord[];
  pendingMarks: ExamRecord[];
  completed: ExamRecord[];
  serverTime: number;
}

export interface DashboardResponse {
  user: PublicUser;
  todayStudyMs: number;
  todaySessions: number;
  dailyGoalMs: number;
  weeklyRank: number | null;
  weeklyTotalParticipants: number;
  weeklyStudyMs: number;
  friendsStudying: PublicUser[];
  recentRooms: StudyRoomSummary[];
  recentAchievements: Array<{
    id: string;
    title: string;
    subtitle: string;
  }>;
  settings: UserSettings;
  nextExam: ExamRecord | null;
  pendingMarksExams: ExamRecord[];
  serverTime: number;
}

export interface PublicPreviewResponse {
  serverTime: number;
  featuredRoom: StudyRoomSummary | null;
  previewTiles: RoomParticipant[];
  dailyPreview: DailyLeaderboardEntry[];
  activeStudentsCount: number;
  totalFocusTodayMs: number;
  allowGuestLogin?: boolean;
  publicLaunch?: boolean;
}

export interface AnalysisDailyPoint {
  dateKey: string;
  day: number;
  label: string;
  ms: number;
  hours: number;
  sessions: number;
}

export interface AnalysisResultPoint {
  id: string;
  subject: string;
  dateLabel: string;
  examAtMs: number;
  marksObtained: number;
  maxMarks: number;
  percentage: number;
}

export interface AnalysisResponse {
  monthKey: string;
  monthLabel: string;
  dailyStudy: AnalysisDailyPoint[];
  results: AnalysisResultPoint[];
  summary: {
    totalMonthMs: number;
    avgDailyMs: number;
    bestDayLabel: string | null;
    bestDayMs: number;
    activeDays: number;
    avgScorePct: number | null;
    bestScorePct: number | null;
    totalExamsLogged: number;
  };
}

export type AppView =
  | 'landing'
  | 'dashboard'
  | 'rooms'
  | 'room'
  | 'daily'
  | 'weekly'
  | 'exams'
  | 'analysis'
  | 'friends'
  | 'profile'
  | 'settings';
