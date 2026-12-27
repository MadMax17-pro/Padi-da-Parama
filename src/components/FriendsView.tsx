import { useEffect, useState } from 'react';
import { Search, UserPlus, Check, X, ArrowRight } from 'lucide-react';
import { api } from '../lib/api';
import { getStatusColorClasses, getStatusLabel } from '../lib/format';
import type { FriendsResponse, PublicUser } from '../types';
import { UserAvatar } from './BrandMark';

interface FriendsViewProps {
  onSelectUser: (username: string) => void;
  onEnterRoom: (roomId: string) => void;
  onToast: (msg: string) => void;
}

export function FriendsView({ onSelectUser, onEnterRoom, onToast }: FriendsViewProps) {
  const [data, setData] = useState<FriendsResponse | null>(null);
  const [query, setQuery] = useState('');
  const [searchResults, setSearchResults] = useState<PublicUser[]>([]);
  const [searching, setSearching] = useState(false);

  const loadFriends = async () => {
    try {
      const res = await api.getFriends();
      setData(res);
    } catch {
      // handled cleanly below
    }
  };

  useEffect(() => {
    void loadFriends();
  }, []);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const res = await api.searchUsers(query);
        if (active) setSearchResults(res.users);
      } finally {
        if (active) setSearching(false);
      }
    }, 200);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query]);

  const handleSendRequest = async (userId: string, name: string) => {
    try {
      await api.sendFriendRequest(userId);
      onToast(`Sent a friend request to ${name}.`);
      await loadFriends();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not send request.');
    }
  };

  const handleRespond = async (requestId: string, action: 'accept' | 'decline') => {
    try {
      await api.respondFriendRequest(requestId, action);
      onToast(action === 'accept' ? 'Friend request accepted!' : 'Request declined.');
      await loadFriends();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update request.');
    }
  };

  const friendIds = new Set(data?.friends.map((f) => f.user.id) || []);
  const pendingOutIds = new Set(data?.outgoingRequests.map((r) => r.to.id) || []);
  const pendingInIds = new Set(data?.incomingRequests.map((r) => r.from.id) || []);

  return (
    <div className="max-w-[1200px] mx-auto px-5 lg:px-8 py-10 lg:py-12 page-enter space-y-10">
      <div>
        <p className="text-sm font-medium text-[#A78BFA]">Study Circle</p>
        <h1 className="font-display text-3xl lg:text-4xl font-semibold text-[#F3F4F8] tracking-tight mt-1">
          Friends & invites
        </h1>
        <p className="text-sm text-[#A1A6B8] mt-1.5">
          See who is studying right now, jump into their rooms, and search for classmates.
        </p>
      </div>

      {/* Incoming Friend Requests */}
      {data && data.incomingRequests.length > 0 && (
        <section className="rounded-2xl bg-[#1A1C23] border border-[#A78BFA]/30 p-6">
          <h2 className="font-display text-base font-semibold text-[#F3F4F8] mb-4">
            Pending friend requests
          </h2>
          <div className="divide-y divide-white/[0.06]">
            {data.incomingRequests.map((req) => (
              <div key={req.id} className="py-3 flex items-center justify-between gap-4">
                <button
                  type="button"
                  onClick={() => onSelectUser(req.from.username)}
                  className="flex items-center gap-3 text-left cursor-pointer"
                >
                  <UserAvatar
                    displayName={req.from.displayName}
                    avatarUrl={req.from.avatarUrl}
                    initials={req.from.initials}
                    accentColor={req.from.accentColor}
                    size="sm"
                  />
                  <div>
                    <p className="text-sm font-medium text-[#F3F4F8]">{req.from.displayName}</p>
                    <p className="text-xs text-[#6E7489]">
                      @{req.from.username} · {req.from.major}
                    </p>
                  </div>
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleRespond(req.id, 'accept')}
                    className="px-3 py-1.5 rounded-lg bg-[#A78BFA] text-[#131419] text-xs font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Accept
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRespond(req.id, 'decline')}
                    className="p-1.5 rounded-lg bg-white/[0.05] text-[#83899E] hover:text-white cursor-pointer"
                    aria-label="Decline request"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="grid lg:grid-cols-12 gap-8 items-start">
        {/* Current Friends */}
        <section className="lg:col-span-6 space-y-4">
          <h2 className="font-display text-xl font-semibold text-[#F3F4F8]">
            Your friends ({data?.friends.length || 0})
          </h2>

          <div className="rounded-2xl bg-[#1A1C23] border border-white/[0.08] divide-y divide-white/[0.06]">
            {data && data.friends.length > 0 ? (
              data.friends.map(({ user }) => {
                const statusStyle = getStatusColorClasses(user.currentStatus || 'offline');
                return (
                  <div key={user.id} className="p-4 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onSelectUser(user.username)}
                      className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
                    >
                      <UserAvatar
                        displayName={user.displayName}
                        avatarUrl={user.avatarUrl}
                        initials={user.initials}
                        accentColor={user.accentColor}
                        size="md"
                        status={user.currentStatus}
                        showStatusDot
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#F3F4F8] truncate">
                          {user.displayName}
                        </p>
                        <p className="text-xs text-[#83899E] truncate">
                          <span className={statusStyle.text}>
                            {getStatusLabel(user.currentStatus || 'offline')}
                          </span>
                          {user.currentRoomName ? ` · ${user.currentRoomName}` : ` · ${user.major}`}
                        </p>
                      </div>
                    </button>

                    {user.currentRoomId ? (
                      <button
                        type="button"
                        onClick={() => onEnterRoom(user.currentRoomId!)}
                        className="px-3 py-1.5 rounded-lg bg-[#242731] hover:bg-[#A78BFA] hover:text-[#131419] text-xs font-medium text-[#F3F4F8] flex items-center gap-1 transition-colors cursor-pointer shrink-0"
                      >
                        Join
                        <ArrowRight className="w-3 h-3" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onSelectUser(user.username)}
                        className="text-xs text-[#83899E] hover:text-[#F3F4F8] cursor-pointer"
                      >
                        Profile
                      </button>
                    )}
                  </div>
                );
              })
            ) : (
              <div className="p-8 text-center text-sm text-[#83899E]">
                Add classmates from the search panel to see when they are studying.
              </div>
            )}
          </div>
        </section>

        {/* Search Users */}
        <section className="lg:col-span-6 space-y-4">
          <h2 className="font-display text-xl font-semibold text-[#F3F4F8]">
            Find students
          </h2>

          <div className="relative">
            <Search className="w-4 h-4 text-[#6E7489] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by name, username, or major..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#1A1C23] border border-white/[0.08] text-sm text-[#F3F4F8] placeholder:text-[#5E6478] focus:outline-none focus:border-[#A78BFA]/60"
            />
          </div>

          <div className="rounded-2xl bg-[#1A1C23] border border-white/[0.08] divide-y divide-white/[0.06]">
            {searching ? (
              <p className="p-6 text-sm text-[#83899E]">Searching...</p>
            ) : searchResults.length === 0 ? (
              <p className="p-6 text-sm text-[#83899E]">No students found.</p>
            ) : (
              searchResults.map((u) => {
                const isFriend = friendIds.has(u.id);
                const isPendingOut = pendingOutIds.has(u.id);
                const isPendingIn = pendingInIds.has(u.id);
                return (
                  <div key={u.id} className="p-4 flex items-center justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => onSelectUser(u.username)}
                      className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
                    >
                      <UserAvatar
                        displayName={u.displayName}
                        avatarUrl={u.avatarUrl}
                        initials={u.initials}
                        accentColor={u.accentColor}
                        size="sm"
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-[#F3F4F8] truncate">
                          {u.displayName}
                        </p>
                        <p className="text-xs text-[#6E7489] truncate">
                          @{u.username} · {u.major}
                        </p>
                      </div>
                    </button>

                    {isFriend ? (
                      <span className="text-xs text-[#83899E] shrink-0">Friends</span>
                    ) : isPendingOut ? (
                      <span className="text-xs text-[#A78BFA] shrink-0">Requested</span>
                    ) : isPendingIn ? (
                      <span className="text-xs text-[#60A5FA] shrink-0">Sent request</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleSendRequest(u.id, u.displayName)}
                        className="px-3 py-1.5 rounded-lg bg-[#242731] hover:bg-[#A78BFA] hover:text-[#131419] text-xs font-medium text-[#F3F4F8] flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        Add
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
