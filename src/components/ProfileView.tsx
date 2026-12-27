import { useEffect, useState, type FormEvent } from 'react';
import { Award, ArrowLeft, Edit3, UserPlus, Check, Flame } from 'lucide-react';
import { api } from '../lib/api';
import { formatDuration, formatHoursOnly } from '../lib/format';
import type { PublicUser, UserProfileResponse } from '../types';
import { UserAvatar } from './BrandMark';

interface ProfileViewProps {
  usernameOrId: string;
  currentUser: PublicUser | null;
  onBack: () => void;
  onEnterRoom: (roomId: string) => void;
  onUserUpdated: (user: PublicUser) => void;
  onRequireAuth: (msg: string) => void;
  onToast: (msg: string) => void;
}

export function ProfileView({
  usernameOrId,
  currentUser,
  onBack,
  onEnterRoom,
  onUserUpdated,
  onRequireAuth,
  onToast,
}: ProfileViewProps) {
  const [profile, setProfile] = useState<UserProfileResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [displayName, setDisplayName] = useState('');
  const [major, setMajor] = useState('');
  const [bio, setBio] = useState('');

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.getProfile(usernameOrId);
      setProfile(res);
      setDisplayName(res.user.displayName);
      setMajor(res.user.major);
      setBio(res.user.bio);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Profile not found.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [usernameOrId]);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.updateProfile({ displayName, major, bio });
      onUserUpdated(res.user);
      setEditing(false);
      onToast('Profile updated.');
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update profile.');
    }
  };

  const handleAddFriend = async () => {
    if (!currentUser) {
      onRequireAuth('Sign in to send friend requests.');
      return;
    }
    if (!profile) return;
    try {
      await api.sendFriendRequest(profile.user.id);
      onToast(`Sent a friend request to ${profile.user.displayName}.`);
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not send request.');
    }
  };

  if (loading && !profile) {
    return (
      <div className="max-w-[1100px] mx-auto px-5 lg:px-8 py-12">
        <div className="h-40 rounded-2xl bg-[#1A1C23] border border-white/[0.06] animate-pulse" />
      </div>
    );
  }

  if (!profile) return null;

  const maxDayMs = Math.max(1, ...profile.weeklyDailyMs.map((d) => d.ms));

  return (
    <div className="max-w-[1100px] mx-auto px-5 lg:px-8 py-10 lg:py-12 page-enter space-y-8">
      <button
        type="button"
        onClick={onBack}
        className="text-sm text-[#83899E] hover:text-[#F3F4F8] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        Back
      </button>

      {/* Profile Header Card */}
      <section className="rounded-2xl bg-[#1A1C23] border border-white/[0.08] p-6 lg:p-8">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-6">
          <div className="flex items-start gap-5">
            <UserAvatar
              displayName={profile.user.displayName}
              avatarUrl={profile.user.avatarUrl}
              initials={profile.user.initials}
              accentColor={profile.user.accentColor}
              size="xl"
              status={profile.user.currentStatus}
              showStatusDot
            />
            <div>
              <h1 className="font-display text-2xl lg:text-3xl font-semibold text-[#F3F4F8] tracking-tight">
                {profile.user.displayName}
              </h1>
              <p className="text-sm text-[#83899E] mt-0.5">
                @{profile.user.username} · {profile.user.major}
              </p>
              <p className="text-sm text-[#D2D6E4] mt-3 max-w-lg leading-relaxed">
                {profile.user.bio}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {profile.friendshipStatus === 'self' ? (
              <button
                type="button"
                onClick={() => setEditing((v) => !v)}
                className="px-4 py-2 rounded-xl bg-[#242731] hover:bg-[#2C303D] border border-white/[0.08] text-xs font-medium text-[#F3F4F8] flex items-center gap-1.5 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                Edit profile
              </button>
            ) : profile.friendshipStatus === 'friends' ? (
              <span className="px-4 py-2 rounded-xl bg-white/[0.05] text-xs font-medium text-[#A1A6B8] flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#A78BFA]" />
                Friends
              </span>
            ) : profile.friendshipStatus === 'outgoing' ? (
              <span className="px-4 py-2 rounded-xl bg-[#A78BFA]/15 text-xs font-medium text-[#B9A2FB]">
                Request sent
              </span>
            ) : (
              <button
                type="button"
                onClick={handleAddFriend}
                className="px-4 py-2 rounded-xl bg-[#A78BFA] hover:bg-[#B9A2FB] text-[#131419] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                Add friend
              </button>
            )}
            {profile.user.currentRoomId && (
              <button
                type="button"
                onClick={() => onEnterRoom(profile.user.currentRoomId!)}
                className="px-4 py-2 rounded-xl bg-[#131419] border border-white/[0.1] hover:border-[#A78BFA]/50 text-xs font-medium text-[#F3F4F8] cursor-pointer"
              >
                Join room
              </button>
            )}
          </div>
        </div>

        {/* Inline Edit Profile Form */}
        {editing && (
          <form onSubmit={handleSave} className="mt-6 pt-6 border-t border-white/[0.08] grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs text-[#A1A6B8] mb-1">Display name</label>
              <input
                required
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-[#131419] border border-white/[0.08] text-sm text-[#F3F4F8]"
              />
            </div>
            <div>
              <label className="block text-xs text-[#A1A6B8] mb-1">Subject / major</label>
              <input
                value={major}
                onChange={(e) => setMajor(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-[#131419] border border-white/[0.08] text-sm text-[#F3F4F8]"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-xs text-[#A1A6B8] mb-1">Bio</label>
              <input
                value={bio}
                maxLength={140}
                onChange={(e) => setBio(e.target.value)}
                className="w-full px-3.5 py-2 rounded-xl bg-[#131419] border border-white/[0.08] text-sm text-[#F3F4F8]"
              />
            </div>
            <div className="sm:col-span-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setEditing(false)}
                className="px-4 py-2 rounded-xl text-xs text-[#83899E] hover:text-white cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-[#A78BFA] text-[#131419] text-xs font-semibold cursor-pointer"
              >
                Save changes
              </button>
            </div>
          </form>
        )}

        {/* Key Stats Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 mt-8 pt-6 border-t border-white/[0.07]">
          <div>
            <p className="text-xs text-[#6E7489]">Total study time</p>
            <p className="font-mono text-2xl font-semibold text-[#F3F4F8] mt-1 tabular-nums">
              {formatHoursOnly(profile.totalStudyMs)}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#6E7489]">This week</p>
            <p className="font-mono text-2xl font-semibold text-[#F3F4F8] mt-1 tabular-nums">
              {formatDuration(profile.weeklyStudyMs)}
            </p>
          </div>
          <div>
            <p className="text-xs text-[#6E7489]">Study streak</p>
            <p className="font-mono text-2xl font-semibold text-[#F3F4F8] mt-1 tabular-nums inline-flex items-center gap-1.5">
              <Flame className="w-5 h-5 text-[#E8B948]" />
              {profile.streakDays}d
            </p>
          </div>
          <div>
            <p className="text-xs text-[#6E7489]">Completed sessions</p>
            <p className="font-mono text-2xl font-semibold text-[#F3F4F8] mt-1 tabular-nums">
              {profile.totalSessions}
            </p>
          </div>
        </div>
      </section>

      {/* Weekly Activity Chart + Appreciation Awards */}
      <div className="grid lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 rounded-2xl bg-[#1A1C23] border border-white/[0.08] p-6">
          <h2 className="font-display text-lg font-semibold text-[#F3F4F8] mb-5">
            Weekly study activity
          </h2>
          <div className="grid grid-cols-7 gap-3 items-end h-40 pt-4">
            {profile.weeklyDailyMs.map((item) => {
              const pct = item.ms > 0 ? Math.max(12, Math.round((item.ms / maxDayMs) * 100)) : 4;
              return (
                <div key={item.day} className="flex flex-col items-center gap-2 h-full justify-end">
                  <span className="text-[11px] font-mono text-[#83899E] tabular-nums">
                    {item.ms > 0 ? formatDuration(item.ms) : ''}
                  </span>
                  <div
                    className={`w-full max-w-[40px] rounded-t-lg transition-all ${
                      item.ms > 0 ? 'bg-[#A78BFA]/85' : 'bg-white/[0.06]'
                    }`}
                    style={{ height: `${pct}%` }}
                  />
                  <span className="text-xs text-[#A1A6B8]">{item.day}</span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="lg:col-span-5 rounded-2xl bg-[#1A1C23] border border-white/[0.08] p-6">
          <h2 className="font-display text-lg font-semibold text-[#F3F4F8] mb-4">
            Earned appreciation awards
          </h2>
          {profile.earnedAwards.length === 0 ? (
            <p className="text-sm text-[#83899E]">
              Keep showing up consistently to earn weekly appreciation cards.
            </p>
          ) : (
            <div className="space-y-3">
              {profile.earnedAwards.map((aw) => (
                <div
                  key={aw.id}
                  className="p-3.5 rounded-xl bg-[#131419] border border-white/[0.06] flex items-start gap-3"
                >
                  <Award className="w-4 h-4 text-[#E8B948] shrink-0 mt-0.5" />
                  <div>
                    <p className="text-sm font-medium text-[#F3F4F8]">{aw.title}</p>
                    <p className="text-xs text-[#83899E] mt-0.5">
                      {aw.metricLabel} · {aw.weekLabel}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Achievements & Leaderboard History */}
      <div className="grid md:grid-cols-2 gap-6">
        <section className="rounded-2xl bg-[#1A1C23] border border-white/[0.08] p-6">
          <h2 className="font-display text-lg font-semibold text-[#F3F4F8] mb-4">
            Achievements
          </h2>
          {profile.achievements.length === 0 ? (
            <p className="text-sm text-[#83899E]">First session milestone coming soon.</p>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {profile.achievements.map((a) => (
                <div key={a.id} className="py-3 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-[#F3F4F8]">{a.title}</p>
                    <p className="text-xs text-[#83899E]">{a.description}</p>
                  </div>
                  <span className="text-xs text-[#6E7489] shrink-0">{a.period}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl bg-[#1A1C23] border border-white/[0.08] p-6">
          <h2 className="font-display text-lg font-semibold text-[#F3F4F8] mb-4">
            Leaderboard positions
          </h2>
          {profile.pastPositions.length === 0 ? (
            <p className="text-sm text-[#83899E]">No recorded rankings yet.</p>
          ) : (
            <div className="divide-y divide-white/[0.06]">
              {profile.pastPositions.map((pos, idx) => (
                <div key={idx} className="py-3 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-[#F3F4F8]">
                      {pos.type} · {pos.period}
                    </p>
                    <p className="text-xs text-[#83899E] tabular-nums">
                      {formatDuration(pos.totalMs)} focused
                    </p>
                  </div>
                  <span className="font-mono text-base font-semibold text-[#A78BFA] tabular-nums">
                    #{pos.rank}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
