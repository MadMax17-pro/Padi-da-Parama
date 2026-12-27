import { useEffect, useState } from 'react';
import { Trophy, Users, Clock, CheckCircle2, RefreshCw } from 'lucide-react';
import { api } from '../lib/api';
import { formatDuration, formatHoursOnly } from '../lib/format';
import type { DailyLeaderboardResponse } from '../types';
import { UserAvatar } from './BrandMark';

interface DailyLeaderboardProps {
  onSelectUser: (username: string) => void;
  onOpenWeekly: () => void;
}

export function DailyLeaderboard({ onSelectUser, onOpenWeekly }: DailyLeaderboardProps) {
  const [data, setData] = useState<DailyLeaderboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getDailyLeaderboard();
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load daily leaderboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  if (loading && !data) {
    return (
      <div className="max-w-[1200px] mx-auto px-5 lg:px-8 py-12">
        <div className="h-9 w-56 rounded-lg bg-white/[0.06] animate-pulse mb-3" />
        <div className="h-5 w-80 rounded bg-white/[0.04] animate-pulse mb-8" />
        <div className="grid md:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-44 rounded-2xl bg-[#1A1C23] border border-white/[0.06] animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="max-w-[1200px] mx-auto px-5 lg:px-8 py-16 text-center">
        <p className="text-sm text-[#F87171]">{error}</p>
        <button
          type="button"
          onClick={load}
          className="mt-4 px-4 py-2 rounded-xl bg-[#1A1C23] border border-white/[0.1] text-sm text-[#F3F4F8] cursor-pointer"
        >
          Try again
        </button>
      </div>
    );
  }

  if (!data) return null;

  const top3 = data.entries.slice(0, 3);
  const podiumOrder = [top3[1], top3[0], top3[2]].filter(Boolean);

  return (
    <div className="max-w-[1200px] mx-auto px-5 lg:px-8 py-10 lg:py-12 page-enter">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
        <div>
          <p className="text-sm font-medium text-[#A78BFA]">Daily Recap · Padi da Parama</p>
          <h1 className="font-display text-3xl lg:text-4xl font-semibold text-[#F3F4F8] tracking-tight mt-1">
            Today's study leaderboard
          </h1>
          <p className="text-sm text-[#A1A6B8] mt-1.5">
            Rankings update automatically from verified server-timed study sessions.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={load}
            className="px-3.5 py-2 rounded-xl bg-[#1A1C23] hover:bg-[#242731] border border-white/[0.08] text-xs font-medium text-[#D2D6E4] flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={onOpenWeekly}
            className="px-4 py-2 rounded-xl bg-[#A78BFA] hover:bg-[#B9A2FB] text-[#131419] text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            Weekly celebration
          </button>
        </div>
      </div>

      {/* Stylish Daily Recap Banner */}
      <section className="rounded-2xl bg-[#1A1C23] border border-white/[0.08] p-6 lg:p-8 mb-10 relative overflow-hidden">
        <div
          className="absolute -top-24 -right-24 w-72 h-72 rounded-full pointer-events-none opacity-20"
          style={{
            background: 'radial-gradient(circle, #A78BFA 0%, transparent 70%)',
          }}
        />
        <div className="grid lg:grid-cols-12 gap-8 items-center relative">
          <div className="lg:col-span-7 space-y-2.5">
            <p className="text-xs font-medium text-[#E8B948] tracking-wide">
              Daily recap
            </p>
            <h2 className="font-display text-2xl lg:text-3xl font-semibold text-[#F3F4F8] tracking-tight">
              {data.recap.mvpName
                ? `Today's MVP: ${data.recap.mvpName} — ${formatDuration(data.recap.mvpMs)}!`
                : 'Your group is just getting started today.'}
            </h2>
            <div className="space-y-1 pt-1 text-sm lg:text-[15px] text-[#A1A6B8]">
              {data.recap.messages.slice(1).map((line) => (
                <p key={line}>{line}</p>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 grid grid-cols-3 gap-4 pt-4 lg:pt-0 border-t lg:border-t-0 lg:border-l border-white/[0.07] lg:pl-8">
            <div>
              <div className="flex items-center gap-1.5 text-xs text-[#83899E]">
                <Clock className="w-3.5 h-3.5 text-[#A78BFA]" />
                Group focus
              </div>
              <p className="font-mono text-xl lg:text-2xl font-semibold text-[#F3F4F8] mt-1 tabular-nums">
                {formatHoursOnly(data.recap.groupTotalMs)}
              </p>
            </div>
            <div>
              <div className="flex items-center gap-1.5 text-xs text-[#83899E]">
                <Users className="w-3.5 h-3.5 text-[#60A5FA]" />
                Active
              </div>
              <p className="font-mono text-xl lg:text-2xl font-semibold text-[#F3F4F8] mt-1 tabular-nums">
                {data.recap.activePeopleCount}
              </p>
            </div>
            <div>
              <div className="flex items-center gap-1.5 text-xs text-[#83899E]">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#E8B948]" />
                Sessions
              </div>
              <p className="font-mono text-xl lg:text-2xl font-semibold text-[#F3F4F8] mt-1 tabular-nums">
                {data.recap.totalSessions}
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Top 3 Podium Cards — Gold, Silver, Bronze accents */}
      {top3.length > 0 && (
        <section className="grid grid-cols-1 md:grid-cols-3 gap-4 lg:gap-5 mb-10 items-end">
          {podiumOrder.map((entry) => {
            const accent =
              entry.rank === 1
                ? {
                    border: 'border-[#E8B948]/45',
                    text: 'text-[#E8B948]',
                    bg: 'bg-[#E8B948]/[0.06]',
                    label: 'First place',
                    tall: 'md:min-h-[250px]',
                  }
                : entry.rank === 2
                ? {
                    border: 'border-[#C9D1DC]/35',
                    text: 'text-[#C9D1DC]',
                    bg: 'bg-[#C9D1DC]/[0.04]',
                    label: 'Second place',
                    tall: 'md:min-h-[222px]',
                  }
                : {
                    border: 'border-[#D28A58]/35',
                    text: 'text-[#D28A58]',
                    bg: 'bg-[#D28A58]/[0.04]',
                    label: 'Third place',
                    tall: 'md:min-h-[212px]',
                  };

            return (
              <button
                key={entry.user.id}
                type="button"
                onClick={() => onSelectUser(entry.user.username)}
                className={`rounded-2xl border p-6 text-center flex flex-col items-center justify-center transition-transform hover:-translate-y-0.5 cursor-pointer ${accent.border} ${accent.bg} ${accent.tall}`}
              >
                <div className={`flex items-center gap-1.5 text-xs font-medium ${accent.text} mb-4`}>
                  <Trophy className="w-3.5 h-3.5" />
                  <span>{accent.label}</span>
                </div>

                <UserAvatar
                  displayName={entry.user.displayName}
                  avatarUrl={entry.user.avatarUrl}
                  initials={entry.user.initials}
                  accentColor={entry.user.accentColor}
                  size={entry.rank === 1 ? 'xl' : 'lg'}
                />

                <p className="font-display text-xl font-semibold text-[#F3F4F8] mt-3.5">
                  {entry.user.displayName}
                </p>
                <p className="font-mono text-2xl font-semibold mt-1 tabular-nums text-white">
                  {formatDuration(entry.totalMs)}
                </p>
                <p className="text-xs text-[#83899E] mt-1 tabular-nums">
                  {entry.completedSessions} completed sessions
                </p>
              </button>
            );
          })}
        </section>
      )}

      {/* Full Rankings Table */}
      <section className="rounded-2xl bg-[#1A1C23] border border-white/[0.08] overflow-hidden">
        <div className="px-6 py-4 border-b border-white/[0.06] flex items-center justify-between">
          <h3 className="font-display text-base font-semibold text-[#F3F4F8]">
            Everyone who showed up today
          </h3>
          <span className="text-xs text-[#6E7489]">Every minute counts</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/[0.06] text-xs text-[#6E7489]">
                <th className="py-3 pl-6 pr-3 font-medium w-16">Rank</th>
                <th className="py-3 px-3 font-medium">Student</th>
                <th className="py-3 px-3 font-medium hidden sm:table-cell">Focus area</th>
                <th className="py-3 px-3 font-medium text-right">Sessions</th>
                <th className="py-3 pl-3 pr-6 font-medium text-right">Total time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {data.entries.map((entry) => {
                const rankColor =
                  entry.rank === 1
                    ? 'text-[#E8B948]'
                    : entry.rank === 2
                    ? 'text-[#C9D1DC]'
                    : entry.rank === 3
                    ? 'text-[#D28A58]'
                    : 'text-[#83899E]';
                return (
                  <tr
                    key={entry.user.id}
                    onClick={() => onSelectUser(entry.user.username)}
                    className="hover:bg-white/[0.025] transition-colors cursor-pointer"
                  >
                    <td className={`py-3.5 pl-6 pr-3 font-mono text-sm font-semibold tabular-nums ${rankColor}`}>
                      #{entry.rank}
                    </td>
                    <td className="py-3.5 px-3">
                      <div className="flex items-center gap-3">
                        <UserAvatar
                          displayName={entry.user.displayName}
                          avatarUrl={entry.user.avatarUrl}
                          initials={entry.user.initials}
                          accentColor={entry.user.accentColor}
                          size="sm"
                        />
                        <div>
                          <p className="text-sm font-medium text-[#F3F4F8]">
                            {entry.user.displayName}
                          </p>
                          <p className="text-xs text-[#6E7489]">@{entry.user.username}</p>
                        </div>
                      </div>
                    </td>
                    <td className="py-3.5 px-3 text-sm text-[#A1A6B8] hidden sm:table-cell">
                      {entry.user.major}
                    </td>
                    <td className="py-3.5 px-3 text-sm font-mono text-[#A1A6B8] text-right tabular-nums">
                      {entry.completedSessions}
                    </td>
                    <td className="py-3.5 pl-3 pr-6 text-sm font-mono font-semibold text-[#F3F4F8] text-right tabular-nums">
                      {formatDuration(entry.totalMs)}
                    </td>
                  </tr>
                );
              })}
              {data.entries.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-sm text-[#83899E]">
                    No verified sessions logged yet today. Join a room and start your timer!
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
