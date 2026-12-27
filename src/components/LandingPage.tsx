import { useEffect, useState } from 'react';
import { ArrowRight, Plus, LogIn, Users, Clock, MessageSquare, Award } from 'lucide-react';
import {
  computeTimerDisplay,
  formatClock,
  formatDuration,
  getStatusColorClasses,
  getStatusLabel,
} from '../lib/format';
import type { PublicPreviewResponse } from '../types';
import { BrandMark, UserAvatar } from './BrandMark';

const HERO_IMAGE = `${import.meta.env.BASE_URL}src/assets/images/hero_study_loft_1798342805451.jpg`;

interface LandingPageProps {
  preview: PublicPreviewResponse | null;
  clockOffsetMs: number;
  onCreateRoom: () => void;
  onJoinRoom: () => void;
  onEnterFeaturedRoom: (roomId: string) => void;
  onOpenAuth: (mode: 'login' | 'signup') => void;
  onOpenLeaderboard: (tab: 'daily' | 'weekly') => void;
  onSelectUser: (username: string) => void;
}

export function LandingPage({
  preview,
  clockOffsetMs,
  onCreateRoom,
  onJoinRoom,
  onEnterFeaturedRoom,
  onOpenAuth,
  onOpenLeaderboard,
  onSelectUser,
}: LandingPageProps) {
  const [serverNow, setServerNow] = useState(() => Date.now() + clockOffsetMs);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => {
      setServerNow(Date.now() + clockOffsetMs);
    }, 1000);
    return () => window.clearInterval(id);
  }, [clockOffsetMs]);

  const featuredRoom = preview?.featuredRoom;
  const tiles = preview?.previewTiles || [];
  const dailyPreview = preview?.dailyPreview || [];
  const totalFocusHrs = preview ? Math.max(1, Math.round(preview.totalFocusTodayMs / 3600000)) : 0;

  return (
    <div className="page-enter">
      {/* Hero Section — full desktop website layout */}
      <section className="max-w-[1360px] mx-auto px-5 lg:px-8 pt-10 lg:pt-14 pb-16">
        <div className="grid lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center py-2">
            <p className="text-sm font-medium text-[#A78BFA] tracking-wide">
              Better together !
            </p>
            <h1
              className="mt-3 font-display font-semibold text-[#F3F4F8] tracking-tight leading-[1.08]"
              style={{
                fontSize: 'clamp(2.5rem, 4.4vw, 3.85rem)',
                textWrap: 'balance',
              }}
            >
              Meet your friends.
              <br />
              Start your timer.
            </h1>
            <p className="mt-5 text-base lg:text-[17px] leading-relaxed text-[#A1A6B8] max-w-xl">
              Padi da Parama is a live hangout website for students. Swap camera tiles for synchronized study timers, chat on breaks, and celebrate daily and weekly consistency together.
            </p>

            {/* Primary CTA + Secondary actions */}
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onCreateRoom}
                className="px-5 py-3 rounded-xl bg-[#A78BFA] hover:bg-[#B9A2FB] text-[#131419] font-medium text-sm flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Create a room
              </button>
              <button
                type="button"
                onClick={onJoinRoom}
                className="px-5 py-3 rounded-xl bg-[#1A1C23] hover:bg-[#242731] border border-white/[0.1] text-[#F3F4F8] font-medium text-sm flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="w-4 h-4 text-[#A1A6B8]" />
                Join existing room
              </button>
            </div>

            <div className="mt-5 flex items-center gap-4 text-sm text-[#83899E]">
              <button
                type="button"
                onClick={() => onOpenAuth('signup')}
                className="text-[#F3F4F8] hover:text-[#B9A2FB] underline underline-offset-4 decoration-white/20 hover:decoration-[#A78BFA] transition-colors cursor-pointer"
              >
                Sign up free
              </button>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="hover:text-[#F3F4F8] transition-colors cursor-pointer"
              >
                Log in
              </button>
              {preview && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">
                    {preview.activeStudentsCount} studying right now
                  </span>
                </>
              )}
            </div>
          </div>

          {/* Atmospheric Hero Visual */}
          <div className="lg:col-span-6 relative rounded-2xl overflow-hidden border border-white/[0.08] bg-[#1A1C23] min-h-[320px] lg:min-h-[420px]">
            {!heroImgFailed ? (
              <img
                src={HERO_IMAGE}
                alt="Late-night quiet study desk with warm lamp lighting and rain on window"
                referrerPolicy="no-referrer"
                onError={() => setHeroImgFailed(true)}
                className="w-full h-full object-cover object-center lg:absolute lg:inset-0"
              />
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-[#1E202C] via-[#171923] to-[#131419]" />
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#131419]/90 via-[#131419]/25 to-transparent" />
            <div className="absolute bottom-0 left-0 right-0 p-6 flex items-end justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-[#B9A2FB]">
                  {featuredRoom ? 'Live room open now' : 'Ready when you are'}
                </p>
                <p className="font-display text-xl font-semibold text-white mt-0.5">
                  {featuredRoom ? featuredRoom.name : 'Start your first study room'}
                </p>
                <p className="text-xs text-[#C7CBD8] mt-1 tabular-nums">
                  {featuredRoom
                    ? `${featuredRoom.onlineCount} students inside · ${totalFocusHrs} hrs focused today`
                    : 'Synchronized Pomodoro & Stopwatch timers'}
                </p>
              </div>
              {featuredRoom && (
                <button
                  type="button"
                  onClick={() => onEnterFeaturedRoom(featuredRoom.id)}
                  className="px-4 py-2 rounded-xl bg-white/12 hover:bg-white/20 backdrop-blur-md border border-white/15 text-white text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  Enter room
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Live Study Room Preview — simultaneous participant timer grid */}
      <section className="border-y border-white/[0.06] bg-[#16181F]/60">
        <div className="max-w-[1360px] mx-auto px-5 lg:px-8 py-16">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
            <div>
              <h2 className="font-display text-2xl lg:text-3xl font-semibold text-[#F3F4F8] tracking-tight">
                Live room preview
              </h2>
              <p className="text-sm lg:text-base text-[#A1A6B8] mt-1.5">
                Every participant has their own timer tile synchronized in real time via server timestamps.
              </p>
            </div>
            {featuredRoom && (
              <button
                type="button"
                onClick={() => onEnterFeaturedRoom(featuredRoom.id)}
                className="self-start md:self-auto text-sm font-medium text-[#A78BFA] hover:text-[#B9A2FB] flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Open {featuredRoom.name}
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {tiles.map((participant) => {
              const { displayMs } = computeTimerDisplay(participant.timer, serverNow);
              const statusStyle = getStatusColorClasses(participant.timer.status);
              const isStudying = participant.timer.status === 'studying';
              return (
                <button
                  key={participant.user.id}
                  type="button"
                  onClick={() =>
                    featuredRoom && onEnterFeaturedRoom(featuredRoom.id)
                  }
                  className={`text-left rounded-2xl bg-[#1A1C23] border p-5 transition-all hover:bg-[#21242D] cursor-pointer flex flex-col justify-between min-h-[210px] ${
                    isStudying ? 'tile-studying border-[#A78BFA]/35' : 'border-white/[0.08]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <UserAvatar
                        displayName={participant.user.displayName}
                        avatarUrl={participant.user.avatarUrl}
                        initials={participant.user.initials}
                        accentColor={participant.user.accentColor}
                        size="sm"
                        status={participant.timer.status}
                        showStatusDot
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#F3F4F8] truncate">
                          {participant.user.displayName}
                        </p>
                        <p className="text-xs text-[#6E7489] capitalize">
                          {participant.timer.mode}
                          {participant.timer.phase === 'break' ? ' · Break' : ''}
                        </p>
                      </div>
                    </div>
                    <span className={`text-xs font-medium ${statusStyle.text} shrink-0`}>
                      {getStatusLabel(participant.timer.status)}
                    </span>
                  </div>

                  <div className="my-5">
                    <p className="font-mono text-4xl font-semibold tracking-tight text-[#F3F4F8] tabular-nums">
                      {formatClock(displayMs)}
                    </p>
                  </div>

                  <div className="flex items-center justify-between text-xs text-[#83899E] pt-3 border-t border-white/[0.06]">
                    <span>Today</span>
                    <span className="font-mono tabular-nums text-[#C7CBD8]">
                      {formatDuration(participant.todayStudyMs)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Daily Leaderboard Preview + Simple How It Works */}
      <section className="max-w-[1360px] mx-auto px-5 lg:px-8 py-16">
        <div className="grid lg:grid-cols-12 gap-8 items-start">
          {/* Daily Leaderboard Preview */}
          <div className="lg:col-span-7 rounded-2xl bg-[#1A1C23] border border-white/[0.08] p-6 lg:p-7">
            <div className="flex items-center justify-between gap-4 mb-5">
              <div>
                <h2 className="font-display text-xl lg:text-2xl font-semibold text-[#F3F4F8] tracking-tight">
                  Today's leaderboard
                </h2>
                <p className="text-sm text-[#83899E] mt-0.5 tabular-nums">
                  {totalFocusHrs} hours of group focus logged so far
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenLeaderboard('daily')}
                className="text-xs font-medium text-[#A78BFA] hover:text-[#B9A2FB] flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                Full recap
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="divide-y divide-white/[0.06]">
              {dailyPreview.map((entry) => {
                const rankColor =
                  entry.rank === 1
                    ? 'text-[#E8B948]'
                    : entry.rank === 2
                    ? 'text-[#C9D1DC]'
                    : entry.rank === 3
                    ? 'text-[#D28A58]'
                    : 'text-[#6E7489]';
                return (
                  <button
                    key={entry.user.id}
                    type="button"
                    onClick={() => onSelectUser(entry.user.username)}
                    className="w-full py-3.5 flex items-center justify-between gap-4 hover:bg-white/[0.02] transition-colors text-left px-2 -mx-2 rounded-xl cursor-pointer"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <span
                        className={`font-mono text-sm font-semibold w-6 text-center tabular-nums ${rankColor}`}
                      >
                        #{entry.rank}
                      </span>
                      <UserAvatar
                        displayName={entry.user.displayName}
                        avatarUrl={entry.user.avatarUrl}
                        initials={entry.user.initials}
                        accentColor={entry.user.accentColor}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#F3F4F8] truncate">
                          {entry.user.displayName}
                        </p>
                        <p className="text-xs text-[#6E7489]">
                          {entry.completedSessions} sessions · {entry.user.major}
                        </p>
                      </div>
                    </div>
                    <span className="font-mono text-sm font-medium text-[#F3F4F8] tabular-nums shrink-0">
                      {formatDuration(entry.totalMs)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right side: crisp feature rhythm without card clutter */}
          <div className="lg:col-span-5 flex flex-col justify-between space-y-6 lg:pl-4 pt-1">
            <div>
              <h2 className="font-display text-2xl font-semibold text-[#F3F4F8] tracking-tight">
                A hangout that keeps you showing up.
              </h2>
              <p className="text-sm text-[#A1A6B8] mt-2 leading-relaxed">
                No awkward webcams, no harsh corporate trackers. Just calm shared accountability with friends.
              </p>
            </div>

            <div className="space-y-5 pt-2">
              <div className="flex items-start gap-3.5">
                <Clock className="w-5 h-5 text-[#A78BFA] shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-semibold text-[#F3F4F8]">
                    Server-synced individual timers
                  </h3>
                  <p className="text-sm text-[#83899E] mt-0.5">
                    Pick Stopwatch, Countdown, Pomodoro, or custom durations. Everyone stays in sync.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3.5">
                <MessageSquare className="w-5 h-5 text-[#60A5FA] shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-semibold text-[#F3F4F8]">
                    Casual room chat
                  </h3>
                  <p className="text-sm text-[#83899E] mt-0.5">
                    Check in, drop emojis, and share wins right beside the timer grid.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3.5">
                <Award className="w-5 h-5 text-[#E8B948] shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-semibold text-[#F3F4F8]">
                    Weekly appreciation cards
                  </h3>
                  <p className="text-sm text-[#83899E] mt-0.5">
                    Celebrate Night Owls, Early Birds, Comebacks, and Consistency — not just hours.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3.5">
                <Users className="w-5 h-5 text-[#B9A2FB] shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-semibold text-[#F3F4F8]">
                    Private rooms & friend circles
                  </h3>
                  <p className="text-sm text-[#83899E] mt-0.5">
                    Share an invite link or room code so your group can study together anytime.
                  </p>
                </div>
              </div>
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={() => onOpenLeaderboard('weekly')}
                className="text-sm font-medium text-[#F3F4F8] hover:text-[#A78BFA] flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                Explore weekly appreciation awards
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Quiet Website Footer */}
      <footer className="border-t border-white/[0.06] mt-6">
        <div className="max-w-[1360px] mx-auto px-5 lg:px-8 py-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <BrandMark size={20} />
            <span className="font-display text-sm font-semibold text-[#F3F4F8]">
              Padi da Parama
            </span>
            <span className="text-xs text-[#6E7489]">· Better together !</span>
          </div>
          <div className="flex items-center gap-6 text-xs text-[#83899E]">
            <button
              type="button"
              onClick={onJoinRoom}
              className="hover:text-[#F3F4F8] transition-colors cursor-pointer"
            >
              Join a room
            </button>
            <button
              type="button"
              onClick={() => onOpenLeaderboard('daily')}
              className="hover:text-[#F3F4F8] transition-colors cursor-pointer"
            >
              Daily leaderboard
            </button>
            <button
              type="button"
              onClick={() => onOpenLeaderboard('weekly')}
              className="hover:text-[#F3F4F8] transition-colors cursor-pointer"
            >
              Weekly appreciation
            </button>
            <span>© {new Date().getFullYear()} Padi da Parama</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
