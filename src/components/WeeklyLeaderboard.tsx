import { useEffect, useState } from 'react';
import {
  Award,
  Moon,
  Sun,
  TrendingUp,
  Trophy,
  Users,
  CalendarCheck,
  Download,
  Share2,
  Check,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatDuration, formatHoursOnly } from '../lib/format';
import type { WeeklyAward, WeeklyLeaderboardResponse } from '../types';
import { BrandMark, UserAvatar } from './BrandMark';

interface WeeklyLeaderboardProps {
  onSelectUser: (username: string) => void;
  onToast: (msg: string) => void;
}

const DAY_LABELS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

function getAwardIcon(id: WeeklyAward['id']) {
  switch (id) {
    case 'consistency':
      return CalendarCheck;
    case 'night_owl':
      return Moon;
    case 'early_bird':
      return Sun;
    case 'comeback':
      return TrendingUp;
    case 'focus_champion':
      return Trophy;
    case 'team_player':
      return Users;
    default:
      return Award;
  }
}

export function WeeklyLeaderboard({ onSelectUser, onToast }: WeeklyLeaderboardProps) {
  const [data, setData] = useState<WeeklyLeaderboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.getWeeklyLeaderboard();
        if (active) setData(res);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load weekly leaderboard.');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const handleCopyCardText = async () => {
    if (!data?.personalCard) return;
    const c = data.personalCard;
    const lines = [
      `Padi da Parama — Weekly Recap (${data.weekLabel})`,
      `${c.user.displayName}: ${formatDuration(c.totalMs)} · ${c.activeDays}/7 active days · ${c.completedSessions} sessions`,
      c.encouragement,
      c.groupLine,
      c.earnedAwards.length > 0 ? `Awards: ${c.earnedAwards.join(', ')}` : '',
      'Better together !',
    ]
      .filter(Boolean)
      .join('\n');
    await navigator.clipboard.writeText(lines).catch(() => {});
    setCopied(true);
    onToast('Weekly appreciation card copied!');
    setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadCard = () => {
    if (!data?.personalCard) return;
    const c = data.personalCard;
    const canvas = document.createElement('canvas');
    canvas.width = 1080;
    canvas.height = 640;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Deep charcoal card background
    const grad = ctx.createLinearGradient(0, 0, 1080, 640);
    grad.addColorStop(0, '#161820');
    grad.addColorStop(0.6, '#1B1D27');
    grad.addColorStop(1, '#222138');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 1080, 640);

    // Subtle top accent bar
    ctx.fillStyle = '#A78BFA';
    ctx.fillRect(64, 60, 56, 6);

    // Brand header
    ctx.fillStyle = '#F3F4F8';
    ctx.font = '600 28px "Bricolage Grotesque", sans-serif';
    ctx.fillText('Padi da Parama', 64, 118);

    ctx.fillStyle = '#A1A6B8';
    ctx.font = '400 20px "DM Sans", sans-serif';
    ctx.fillText(`Weekly Appreciation · ${data.weekLabel}`, 64, 152);

    // Recipient name
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 58px "Bricolage Grotesque", sans-serif';
    ctx.fillText(c.user.displayName, 64, 248);

    // Encouraging quote
    ctx.fillStyle = '#B9A2FB';
    ctx.font = '500 26px "DM Sans", sans-serif';
    ctx.fillText(c.encouragement, 64, 304);

    // Stats row
    const stats = [
      { label: 'Active Days', value: `${c.activeDays} / 7` },
      { label: 'Total Focus', value: formatDuration(c.totalMs) },
      { label: 'Sessions', value: String(c.completedSessions) },
    ];
    stats.forEach((st, i) => {
      const x = 64 + i * 280;
      ctx.fillStyle = '#83899E';
      ctx.font = '500 18px "DM Sans", sans-serif';
      ctx.fillText(st.label, x, 392);
      ctx.fillStyle = '#F3F4F8';
      ctx.font = '600 42px "JetBrains Mono", monospace';
      ctx.fillText(st.value, x, 444);
    });

    // Divider
    ctx.fillStyle = 'rgba(255,255,255,0.09)';
    ctx.fillRect(64, 496, 952, 1);

    // Footer line
    ctx.fillStyle = '#D2D6E4';
    ctx.font = '400 21px "DM Sans", sans-serif';
    ctx.fillText(c.groupLine, 64, 544);

    ctx.fillStyle = '#A78BFA';
    ctx.font = '600 20px "Bricolage Grotesque", sans-serif';
    ctx.fillText('Better together !', 64, 582);

    const link = document.createElement('a');
    link.download = `padi-da-parama-weekly-${c.user.username}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    onToast('Downloaded your weekly appreciation card.');
  };

  if (loading && !data) {
    return (
      <div className="max-w-[1200px] mx-auto px-5 lg:px-8 py-12">
        <div className="h-9 w-64 rounded-lg bg-white/[0.06] animate-pulse mb-8" />
        <div className="h-56 rounded-2xl bg-[#1A1C23] border border-white/[0.06] animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="max-w-[1200px] mx-auto px-5 lg:px-8 py-16 text-center text-sm text-[#F87171]">
        {error || 'Unable to load weekly leaderboard.'}
      </div>
    );
  }

  const card = data.personalCard;
  const maxDayGlobal = Math.max(
    1,
    ...data.entries.flatMap((e) => e.dailyBreakdownMs)
  );

  return (
    <div className="max-w-[1200px] mx-auto px-5 lg:px-8 py-10 lg:py-12 page-enter space-y-12">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-[#A78BFA]">
            Monday – Sunday · {data.weekLabel}
          </p>
          <h1 className="font-display text-3xl lg:text-4xl font-semibold text-[#F3F4F8] tracking-tight mt-1">
            Weekly celebration & awards
          </h1>
          <p className="text-sm text-[#A1A6B8] mt-1.5">
            Recognizing consistency, late-night grit, early mornings, and showing up for each other.
          </p>
        </div>

        <div className="flex items-center gap-6 text-sm shrink-0">
          <div>
            <p className="text-xs text-[#6E7489]">Group total</p>
            <p className="font-mono font-semibold text-[#F3F4F8] tabular-nums">
              {formatHoursOnly(data.groupStats.totalMs)}
            </p>
          </div>
          <div className="h-8 w-px bg-white/[0.08]" />
          <div>
            <p className="text-xs text-[#6E7489]">Avg active days</p>
            <p className="font-mono font-semibold text-[#F3F4F8] tabular-nums">
              {data.groupStats.averageActiveDays} / 7
            </p>
          </div>
          <div className="h-8 w-px bg-white/[0.08]" />
          <div>
            <p className="text-xs text-[#6E7489]">Sessions</p>
            <p className="font-mono font-semibold text-[#F3F4F8] tabular-nums">
              {data.groupStats.totalSessions}
            </p>
          </div>
        </div>
      </div>

      {/* Personalized Shareable Weekly Appreciation Card */}
      {card && (
        <section className="rounded-3xl border border-[#A78BFA]/25 p-7 lg:p-10 relative overflow-hidden bg-gradient-to-br from-[#1A1C26] via-[#1B1C25] to-[#231F36]">
          <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-8">
            <div className="max-w-2xl">
              <div className="flex items-center gap-2 mb-4">
                <BrandMark size={22} />
                <span className="text-xs font-medium text-[#B9A2FB]">
                  Your Weekly Appreciation Card · {data.weekLabel}
                </span>
              </div>

              <div className="flex items-center gap-4 mb-4">
                <UserAvatar
                  displayName={card.user.displayName}
                  avatarUrl={card.user.avatarUrl}
                  initials={card.user.initials}
                  accentColor={card.user.accentColor}
                  size="lg"
                />
                <div>
                  <h2 className="font-display text-2xl lg:text-3xl font-semibold text-white tracking-tight">
                    {card.user.displayName}
                  </h2>
                  <p className="text-sm text-[#A1A6B8]">{card.groupLine}</p>
                </div>
              </div>

              <p className="font-display text-lg lg:text-xl text-[#D9CEFF] leading-snug">
                “{card.encouragement}”
              </p>

              {card.earnedAwards.length > 0 && (
                <p className="text-xs text-[#A1A6B8] mt-3">
                  Earned this week:{' '}
                  <span className="text-[#F3F4F8] font-medium">
                    {card.earnedAwards.join(' · ')}
                  </span>
                </p>
              )}
            </div>

            <div className="flex flex-col gap-5 shrink-0">
              <div className="grid grid-cols-3 gap-5">
                <div>
                  <p className="text-xs text-[#83899E]">Active days</p>
                  <p className="font-mono text-2xl font-semibold text-white tabular-nums mt-0.5">
                    {card.activeDays}/7
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#83899E]">Focus time</p>
                  <p className="font-mono text-2xl font-semibold text-white tabular-nums mt-0.5">
                    {formatDuration(card.totalMs)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-[#83899E]">Sessions</p>
                  <p className="font-mono text-2xl font-semibold text-white tabular-nums mt-0.5">
                    {card.completedSessions}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleCopyCardText}
                  className="px-4 py-2 rounded-xl bg-white/[0.08] hover:bg-white/[0.14] border border-white/[0.1] text-xs font-medium text-[#F3F4F8] flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-[#A78BFA]" /> : <Share2 className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy share text'}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadCard}
                  className="px-4 py-2 rounded-xl bg-[#A78BFA] hover:bg-[#B9A2FB] text-[#131419] text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download PNG
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* 6 Special Appreciation Categories */}
      <section>
        <div className="mb-5">
          <h2 className="font-display text-2xl font-semibold text-[#F3F4F8] tracking-tight">
            Special appreciation categories
          </h2>
          <p className="text-sm text-[#83899E] mt-1">
            Celebrating healthy consistency and participation alongside focus time.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {data.awards.map((award) => {
            const Icon = getAwardIcon(award.id);
            return (
              <button
                key={award.id}
                type="button"
                onClick={() => onSelectUser(award.recipient.username)}
                className="text-left rounded-2xl bg-[#1A1C23] hover:bg-[#21242D] border border-white/[0.08] p-5 transition-colors flex flex-col justify-between cursor-pointer"
              >
                <div>
                  <div className="flex items-center justify-between mb-3">
                    <Icon className="w-5 h-5" style={{ color: award.accent }} />
                    <span className="text-xs font-mono text-[#A1A6B8] tabular-nums">
                      {award.metricLabel}
                    </span>
                  </div>
                  <h3 className="font-display text-base font-semibold text-[#F3F4F8]">
                    {award.title}
                  </h3>
                  <p className="text-xs text-[#83899E] mt-1">{award.subtitle}</p>
                </div>

                <div className="flex items-center gap-2.5 pt-4 mt-4 border-t border-white/[0.06]">
                  <UserAvatar
                    displayName={award.recipient.displayName}
                    avatarUrl={award.recipient.avatarUrl}
                    initials={award.recipient.initials}
                    accentColor={award.recipient.accentColor}
                    size="xs"
                  />
                  <span className="text-sm font-medium text-[#F3F4F8]">
                    {award.recipient.displayName}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Weekly Standings Table with Mon–Sun Activity Bars */}
      <section className="rounded-2xl bg-[#1A1C23] border border-white/[0.08] overflow-hidden">
        <div className="px-6 py-4 border-b border-white/[0.06] flex items-center justify-between">
          <h3 className="font-display text-base font-semibold text-[#F3F4F8]">
            Weekly standings
          </h3>
          <span className="text-xs text-[#6E7489]">Mon – Sun</span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-white/[0.06] text-xs text-[#6E7489]">
                <th className="py-3 pl-6 pr-3 font-medium w-16">Rank</th>
                <th className="py-3 px-3 font-medium">Student</th>
                <th className="py-3 px-3 font-medium hidden md:table-cell">Mon – Sun activity</th>
                <th className="py-3 px-3 font-medium text-right">Active days</th>
                <th className="py-3 px-3 font-medium text-right hidden sm:table-cell">Sessions</th>
                <th className="py-3 pl-3 pr-6 font-medium text-right">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {data.entries.map((entry) => (
                <tr
                  key={entry.user.id}
                  onClick={() => onSelectUser(entry.user.username)}
                  className="hover:bg-white/[0.025] transition-colors cursor-pointer"
                >
                  <td className="py-3.5 pl-6 pr-3 font-mono text-sm font-semibold text-[#A1A6B8] tabular-nums">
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
                  <td className="py-3.5 px-3 hidden md:table-cell">
                    <div className="flex items-end gap-1.5 h-7">
                      {entry.dailyBreakdownMs.map((ms, idx) => {
                        const pct = ms > 0 ? Math.max(18, Math.round((ms / maxDayGlobal) * 100)) : 8;
                        return (
                          <div key={idx} className="flex flex-col items-center gap-0.5">
                            <div
                              title={`${DAY_LABELS[idx]}: ${formatDuration(ms)}`}
                              className={`w-3 rounded-sm transition-all ${
                                ms > 0 ? 'bg-[#A78BFA]/85' : 'bg-white/[0.07]'
                              }`}
                              style={{ height: `${Math.round((pct / 100) * 20)}px` }}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </td>
                  <td className="py-3.5 px-3 text-sm font-mono text-[#D2D6E4] text-right tabular-nums">
                    {entry.activeDays}/7
                  </td>
                  <td className="py-3.5 px-3 text-sm font-mono text-[#A1A6B8] text-right tabular-nums hidden sm:table-cell">
                    {entry.completedSessions}
                  </td>
                  <td className="py-3.5 pl-3 pr-6 text-sm font-mono font-semibold text-[#F3F4F8] text-right tabular-nums">
                    {formatDuration(entry.totalMs)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
