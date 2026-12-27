import { useEffect, useState } from 'react';
import { Plus, LogIn, ArrowRight, Users, Award, Lock, CalendarClock } from 'lucide-react';
import { api } from '../lib/api';
import {
  formatDuration,
  formatExamCountdown,
  formatExamDateLabel,
  getStatusColorClasses,
  getStatusLabel,
} from '../lib/format';
import type { DashboardResponse, ExamRecord } from '../types';
import { UserAvatar } from './BrandMark';

interface DashboardViewProps {
  clockOffsetMs: number;
  onCreateRoom: () => void;
  onJoinRoom: () => void;
  onEnterRoom: (roomId: string) => void;
  onOpenDaily: () => void;
  onOpenWeekly: () => void;
  onOpenFriends: () => void;
  onOpenExams: () => void;
  onSelectUser: (username: string) => void;
  onToast: (msg: string) => void;
}

export function DashboardView({
  clockOffsetMs,
  onCreateRoom,
  onJoinRoom,
  onEnterRoom,
  onOpenDaily,
  onOpenWeekly,
  onOpenFriends,
  onOpenExams,
  onSelectUser,
  onToast,
}: DashboardViewProps) {
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [serverNow, setServerNow] = useState(() => Date.now() + clockOffsetMs);
  const [marksDrafts, setMarksDrafts] = useState<Record<string, string>>({});

  const loadDashboard = async () => {
    setLoading(true);
    try {
      const res = await api.getDashboard();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadDashboard();
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      setServerNow(Date.now() + clockOffsetMs);
    }, 1000);
    return () => window.clearInterval(id);
  }, [clockOffsetMs]);

  const handleSaveMarks = async (exam: ExamRecord) => {
    const raw = marksDrafts[exam.id];
    const num = Number(raw);
    if (raw === undefined || raw.trim() === '' || !Number.isFinite(num)) {
      onToast('Enter your marks before saving.');
      return;
    }
    try {
      await api.submitExamMarks(exam.id, {
        marksObtained: num,
        maxMarks: exam.maxMarks,
        action: 'save',
      });
      onToast(`Saved ${num}/${exam.maxMarks} for ${exam.subject}.`);
      setMarksDrafts((prev) => {
        const next = { ...prev };
        delete next[exam.id];
        return next;
      });
      await loadDashboard();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Invalid marks.');
    }
  };

  const handleSkipMarks = async (examId: string) => {
    try {
      await api.submitExamMarks(examId, { action: 'skip' });
      onToast('Skipped marks check-in.');
      await loadDashboard();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update exam.');
    }
  };

  if (loading && !data) {
    return (
      <div className="max-w-[1280px] mx-auto px-5 lg:px-8 py-10 space-y-6">
        <div className="h-10 w-64 rounded-lg bg-white/[0.06] animate-pulse" />
        <div className="grid md:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-32 rounded-2xl bg-[#1A1C23] border border-white/[0.06] animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="max-w-[1280px] mx-auto px-5 lg:px-8 py-16 text-center text-sm text-[#F87171]">
        {error || 'Could not load dashboard.'}
      </div>
    );
  }

  const goalPct = Math.min(100, Math.round((data.todayStudyMs / data.dailyGoalMs) * 100));

  return (
    <div className="max-w-[1280px] mx-auto px-5 lg:px-8 py-10 lg:py-12 page-enter space-y-10">
      {/* Welcome Header & Quick Actions */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-5">
        <div>
          <p className="text-sm font-medium text-[#A78BFA]">Better together !</p>
          <h1 className="font-display text-3xl lg:text-4xl font-semibold text-[#F3F4F8] tracking-tight mt-1">
            Hey, {data.user.displayName}
          </h1>
          <p className="text-sm text-[#A1A6B8] mt-1">
            {data.friendsStudying.length > 0
              ? `${data.friendsStudying.length} ${
                  data.friendsStudying.length === 1 ? 'friend is' : 'friends are'
                } online right now. Ready for a round?`
              : 'Pick a room and start your timer whenever you are ready.'}
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onCreateRoom}
            className="px-4 py-2.5 rounded-xl bg-[#A78BFA] hover:bg-[#B9A2FB] text-[#131419] text-sm font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Create room
          </button>
          <button
            type="button"
            onClick={onJoinRoom}
            className="px-4 py-2.5 rounded-xl bg-[#1A1C23] hover:bg-[#242731] border border-white/[0.1] text-[#F3F4F8] text-sm font-medium flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <LogIn className="w-4 h-4 text-[#A1A6B8]" />
            Join by code
          </button>
        </div>
      </div>

      {/* Upcoming Exam Daily & Hourly Countdown Reminder (auto-hides once exam is over or disabled in Settings) */}
      {data.settings.examsEnabled &&
        data.nextExam &&
        data.nextExam.examAtMs > serverNow &&
        (() => {
          const cd = formatExamCountdown(data.nextExam.examAtMs, serverNow);
          return (
            <button
              type="button"
              onClick={onOpenExams}
              className="w-full text-left rounded-2xl bg-[#1A1C23] hover:bg-[#21242D] border border-[#A78BFA]/35 p-5 lg:p-6 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-5 cursor-pointer"
            >
              <div className="flex items-start gap-3.5 min-w-0">
                <CalendarClock className="w-5 h-5 text-[#A78BFA] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-xs font-medium text-[#B9A2FB]">Next exam reminder</p>
                  <p className="font-display text-xl font-semibold text-[#F3F4F8] truncate mt-0.5">
                    {data.nextExam.subject}
                  </p>
                  <p className="text-xs text-[#83899E] mt-0.5">
                    {formatExamDateLabel(data.nextExam.examAtMs)}
                  </p>
                </div>
              </div>

              <div className="flex items-baseline gap-4 font-mono tabular-nums shrink-0">
                <div className="text-center">
                  <span className="text-2xl lg:text-3xl font-semibold text-[#F3F4F8]">
                    {cd.days}
                  </span>
                  <span className="text-xs text-[#83899E] ml-1">d</span>
                </div>
                <div className="text-center">
                  <span className="text-2xl lg:text-3xl font-semibold text-[#F3F4F8]">
                    {String(cd.hours).padStart(2, '0')}
                  </span>
                  <span className="text-xs text-[#83899E] ml-1">h</span>
                </div>
                <div className="text-center">
                  <span className="text-xl lg:text-2xl font-medium text-[#A1A6B8]">
                    {String(cd.minutes).padStart(2, '0')}
                  </span>
                  <span className="text-xs text-[#83899E] ml-1">m</span>
                </div>
                <ArrowRight className="w-4 h-4 text-[#A78BFA] ml-1 self-center" />
              </div>
            </button>
          );
        })()}

      {/* 2–3 Day Post-Exam Marks Check-In Prompt */}
      {data.settings.examsEnabled &&
        data.settings.examMarksPromptEnabled &&
        data.pendingMarksExams.length > 0 && (
          <section className="rounded-2xl bg-[#1A1C23] border border-[#60A5FA]/35 p-5 lg:p-6 space-y-3">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-[#7DB8FC]">How did it go?</p>
                <h2 className="font-display text-base lg:text-lg font-semibold text-[#F3F4F8]">
                  Share your marks for {data.pendingMarksExams[0].subject}
                </h2>
              </div>
              <button
                type="button"
                onClick={onOpenExams}
                className="text-xs text-[#A1A6B8] hover:text-[#F3F4F8] whitespace-nowrap cursor-pointer"
              >
                All exams
              </button>
            </div>

            {data.pendingMarksExams.slice(0, 2).map((exam) => (
              <div
                key={exam.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-white/[0.06] first-of-type:border-t-0 first-of-type:pt-0"
              >
                <p className="text-xs text-[#83899E]">
                  {exam.subject} · Finished {formatExamDateLabel(exam.examAtMs)} · Out of {exam.maxMarks}
                </p>
                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="number"
                    min={0}
                    max={exam.maxMarks}
                    step="0.5"
                    value={marksDrafts[exam.id] ?? ''}
                    onChange={(e) =>
                      setMarksDrafts((prev) => ({ ...prev, [exam.id]: e.target.value }))
                    }
                    placeholder={`0–${exam.maxMarks}`}
                    className="w-24 px-3 py-1.5 rounded-lg bg-[#131419] border border-white/[0.1] text-xs font-mono text-[#F3F4F8] tabular-nums focus:outline-none focus:border-[#60A5FA]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveMarks(exam)}
                    className="px-3 py-1.5 rounded-lg bg-[#60A5FA] hover:bg-[#7DB8FC] text-[#131419] text-xs font-semibold cursor-pointer"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSkipMarks(exam.id)}
                    className="px-2 py-1.5 text-xs text-[#83899E] hover:text-[#F3F4F8] cursor-pointer"
                  >
                    Skip
                  </button>
                </div>
              </div>
            ))}
          </section>
        )}

      {/* Top 3 Uncluttered Summary Panels */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 lg:gap-5">
        {/* Today's progress */}
        <button
          type="button"
          onClick={onOpenDaily}
          className="text-left rounded-2xl bg-[#1A1C23] hover:bg-[#21242D] border border-white/[0.08] p-6 transition-colors cursor-pointer"
        >
          <p className="text-xs font-medium text-[#83899E]">Today's study progress</p>
          <div className="flex items-baseline justify-between mt-2">
            <p className="font-mono text-3xl font-semibold text-[#F3F4F8] tabular-nums">
              {formatDuration(data.todayStudyMs)}
            </p>
            <span className="text-xs text-[#A1A6B8] tabular-nums">
              {goalPct}% of 2h goal
            </span>
          </div>
          <div className="h-1.5 w-full rounded-full bg-white/[0.07] mt-4 overflow-hidden">
            <div
              className="h-full rounded-full bg-[#A78BFA] transition-all"
              style={{ width: `${goalPct}%` }}
            />
          </div>
          <p className="text-xs text-[#6E7489] mt-3 tabular-nums">
            {data.todaySessions} completed sessions today
          </p>
        </button>

        {/* Weekly rank */}
        <button
          type="button"
          onClick={onOpenWeekly}
          className="text-left rounded-2xl bg-[#1A1C23] hover:bg-[#21242D] border border-white/[0.08] p-6 transition-colors cursor-pointer"
        >
          <p className="text-xs font-medium text-[#83899E]">Current weekly ranking</p>
          <div className="flex items-baseline justify-between mt-2">
            <p className="font-mono text-3xl font-semibold text-[#F3F4F8] tabular-nums">
              {data.weeklyRank ? `#${data.weeklyRank}` : '—'}
            </p>
            <span className="text-xs text-[#A1A6B8] tabular-nums">
              {data.weeklyTotalParticipants > 0
                ? `of ${data.weeklyTotalParticipants} active`
                : 'Start a session'}
            </span>
          </div>
          <p className="text-sm text-[#A1A6B8] mt-4 tabular-nums">
            {formatDuration(data.weeklyStudyMs)} focused this week
          </p>
          <p className="text-xs text-[#A78BFA] mt-2 inline-flex items-center gap-1">
            View weekly appreciation <ArrowRight className="w-3 h-3" />
          </p>
        </button>

        {/* Streak & Recent Achievements */}
        <div className="rounded-2xl bg-[#1A1C23] border border-white/[0.08] p-6 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[#83899E]">Recent highlights</p>
            <Award className="w-4 h-4 text-[#E8B948]" />
          </div>
          <div className="space-y-2.5 mt-3">
            {data.recentAchievements.slice(0, 2).map((ach) => (
              <div key={ach.id}>
                <p className="text-sm font-medium text-[#F3F4F8]">{ach.title}</p>
                <p className="text-xs text-[#6E7489]">{ach.subtitle}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Two-Column Main Area: Friends Currently Studying + Recently Visited Rooms */}
      <div className="grid lg:grid-cols-12 gap-8 items-start">
        {/* Recently visited rooms */}
        <div className="lg:col-span-7">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-xl font-semibold text-[#F3F4F8] tracking-tight">
              Recently visited rooms
            </h2>
          </div>

          <div className="space-y-3">
            {data.recentRooms.map((room) => (
              <button
                key={room.id}
                type="button"
                onClick={() => onEnterRoom(room.id)}
                className="w-full text-left rounded-2xl bg-[#1A1C23] hover:bg-[#21242D] border border-white/[0.08] p-5 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4 cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="font-display text-base font-semibold text-[#F3F4F8] truncate">
                      {room.name}
                    </h3>
                    {room.isPrivate && <Lock className="w-3.5 h-3.5 text-[#A78BFA] shrink-0" />}
                  </div>
                  <p className="text-xs text-[#83899E] mt-1 truncate">
                    {room.topic} · Code <span className="font-mono text-[#C7CBD8]">{room.code}</span>
                  </p>
                </div>

                <div className="flex items-center gap-4 shrink-0">
                  <div className="flex -space-x-2">
                    {room.previewParticipants.slice(0, 3).map((p, idx) => (
                      <UserAvatar
                        key={`${room.id}_${idx}`}
                        displayName={p.displayName}
                        avatarUrl={p.avatarUrl}
                        initials={p.initials}
                        accentColor={p.accentColor}
                        size="xs"
                      />
                    ))}
                  </div>
                  <span className="text-xs text-[#A1A6B8] tabular-nums inline-flex items-center gap-1">
                    <Users className="w-3.5 h-3.5 text-[#6E7489]" />
                    {room.onlineCount}
                  </span>
                  <ArrowRight className="w-4 h-4 text-[#A78BFA]" />
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Friends currently studying */}
        <div className="lg:col-span-5">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-xl font-semibold text-[#F3F4F8] tracking-tight">
              Friends studying now
            </h2>
            <button
              type="button"
              onClick={onOpenFriends}
              className="text-xs font-medium text-[#A78BFA] hover:text-[#B9A2FB] cursor-pointer"
            >
              Manage friends
            </button>
          </div>

          <div className="rounded-2xl bg-[#1A1C23] border border-white/[0.08] divide-y divide-white/[0.06]">
            {data.friendsStudying.length === 0 ? (
              <div className="p-8 text-center">
                <p className="text-sm text-[#A1A6B8]">No friends are online right now.</p>
                <button
                  type="button"
                  onClick={onOpenFriends}
                  className="mt-3 text-xs font-medium text-[#A78BFA] hover:underline cursor-pointer"
                >
                  Find students to study with
                </button>
              </div>
            ) : (
              data.friendsStudying.map((friend) => {
                const statusStyle = getStatusColorClasses(friend.currentStatus || 'idle');
                return (
                  <div
                    key={friend.id}
                    className="p-4 flex items-center justify-between gap-3"
                  >
                    <button
                      type="button"
                      onClick={() => onSelectUser(friend.username)}
                      className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
                    >
                      <UserAvatar
                        displayName={friend.displayName}
                        avatarUrl={friend.avatarUrl}
                        initials={friend.initials}
                        accentColor={friend.accentColor}
                        size="sm"
                        status={friend.currentStatus}
                        showStatusDot
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#F3F4F8] truncate">
                          {friend.displayName}
                        </p>
                        <p className="text-xs text-[#83899E] truncate">
                          <span className={statusStyle.text}>
                            {getStatusLabel(friend.currentStatus || 'idle')}
                          </span>
                          {friend.currentRoomName ? ` · ${friend.currentRoomName}` : ''}
                        </p>
                      </div>
                    </button>

                    {friend.currentRoomId && (
                      <button
                        type="button"
                        onClick={() => onEnterRoom(friend.currentRoomId!)}
                        className="px-3 py-1.5 rounded-lg bg-[#242731] hover:bg-[#A78BFA] hover:text-[#131419] text-xs font-medium text-[#F3F4F8] transition-colors shrink-0 cursor-pointer"
                      >
                        Join
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
