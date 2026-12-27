import { useEffect, useState } from 'react';
import { Plus, LogIn, Lock, Globe, Users, ArrowRight, Search } from 'lucide-react';
import { api } from '../lib/api';
import type { StudyRoomSummary } from '../types';
import { UserAvatar } from './BrandMark';

interface RoomsViewProps {
  onCreateRoom: () => void;
  onJoinByCode: () => void;
  onEnterRoom: (roomId: string) => void;
}

export function RoomsView({ onCreateRoom, onJoinByCode, onEnterRoom }: RoomsViewProps) {
  const [rooms, setRooms] = useState<StudyRoomSummary[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      try {
        const res = await api.listRooms();
        if (active) setRooms(res.rooms);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const filtered = rooms.filter((r) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      r.name.toLowerCase().includes(q) ||
      r.topic.toLowerCase().includes(q) ||
      r.code.toLowerCase().includes(q)
    );
  });

  return (
    <div className="max-w-[1280px] mx-auto px-5 lg:px-8 py-10 lg:py-12 page-enter space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-[#A78BFA]">Padi da Parama Rooms</p>
          <h1 className="font-display text-3xl lg:text-4xl font-semibold text-[#F3F4F8] tracking-tight mt-1">
            Live study spaces
          </h1>
          <p className="text-sm text-[#A1A6B8] mt-1.5">
            Drop into an open hangout or spin up a private room for your crew.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onCreateRoom}
            className="px-4 py-2.5 rounded-xl bg-[#A78BFA] hover:bg-[#B9A2FB] text-[#131419] text-sm font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Create room
          </button>
          <button
            type="button"
            onClick={onJoinByCode}
            className="px-4 py-2.5 rounded-xl bg-[#1A1C23] hover:bg-[#242731] border border-white/[0.1] text-[#F3F4F8] text-sm font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <LogIn className="w-4 h-4 text-[#A1A6B8]" />
            Join code
          </button>
        </div>
      </div>

      {/* Filter bar */}
      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-[#6E7489] absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search rooms by name, vibe, or code..."
          className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#1A1C23] border border-white/[0.08] text-sm text-[#F3F4F8] placeholder:text-[#5E6478] focus:outline-none focus:border-[#A78BFA]/60"
        />
      </div>

      {loading ? (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-48 rounded-2xl bg-[#1A1C23] border border-white/[0.06] animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-5">
          {filtered.map((room) => (
            <button
              key={room.id}
              type="button"
              onClick={() => onEnterRoom(room.id)}
              className="text-left rounded-2xl bg-[#1A1C23] hover:bg-[#21242D] border border-white/[0.08] p-6 transition-all flex flex-col justify-between min-h-[205px] cursor-pointer group"
            >
              <div>
                <div className="flex items-center justify-between gap-2 text-xs text-[#83899E] mb-3">
                  <span className="inline-flex items-center gap-1.5">
                    {room.isPrivate ? (
                      <Lock className="w-3.5 h-3.5 text-[#A78BFA]" />
                    ) : (
                      <Globe className="w-3.5 h-3.5 text-[#60A5FA]" />
                    )}
                    {room.topic}
                  </span>
                  <span className="font-mono text-[#A1A6B8]">{room.code}</span>
                </div>

                <h2 className="font-display text-xl font-semibold text-[#F3F4F8] group-hover:text-white transition-colors">
                  {room.name}
                </h2>
                <p className="text-sm text-[#83899E] mt-1.5 line-clamp-2">
                  {room.description}
                </p>
              </div>

              <div className="flex items-center justify-between pt-4 mt-5 border-t border-white/[0.06]">
                <div className="flex items-center gap-3">
                  {room.previewParticipants.length > 0 ? (
                    <div className="flex -space-x-2">
                      {room.previewParticipants.slice(0, 4).map((p, idx) => (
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
                  ) : null}
                  <span className="text-xs text-[#A1A6B8] inline-flex items-center gap-1 tabular-nums">
                    <Users className="w-3.5 h-3.5 text-[#6E7489]" />
                    {room.onlineCount} online
                  </span>
                </div>

                <span className="text-xs font-medium text-[#A78BFA] inline-flex items-center gap-1">
                  Enter
                  <ArrowRight className="w-3.5 h-3.5" />
                </span>
              </div>
            </button>
          ))}
        </div>
      )}

      {!loading && filtered.length === 0 && (
        <div className="rounded-2xl border border-dashed border-white/[0.1] p-12 text-center">
          <p className="text-sm text-[#A1A6B8]">No rooms matched "{query}".</p>
          <button
            type="button"
            onClick={onCreateRoom}
            className="mt-3 text-sm font-medium text-[#A78BFA] hover:underline cursor-pointer"
          >
            Create a new room instead
          </button>
        </div>
      )}
    </div>
  );
}
