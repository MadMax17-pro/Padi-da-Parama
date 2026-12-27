import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  SlidersHorizontal,
  Copy,
  Check,
  LogOut,
  Send,
  Smile,
  ArrowDown,
  Lock,
  Users,
  X,
  Link2,
} from 'lucide-react';
import { api, getAuthToken, getTzOffset, getWebSocketUrl } from '../lib/api';
import { isSupabaseMode, supabase } from '../lib/supabaseClient';
import { supabaseBackend } from '../lib/supabaseBackend';
import {
  computeTimerDisplay,
  formatClock,
  formatDuration,
  formatMessageClock,
  getStatusColorClasses,
  getStatusLabel,
} from '../lib/format';
import type {
  ChatMessage,
  PublicUser,
  RoomDetail,
  RoomParticipant,
  StudyRoomSummary,
  TimerMode,
} from '../types';
import { UserAvatar } from './BrandMark';

const QUICK_EMOJIS = ['☕', '🔥', '💪', '✨', '📚', '🎧', '🙌', '👏', '😮‍💨', '🧠', '🌙', '✅'];

interface LiveStudyRoomProps {
  initialRoom: RoomDetail;
  currentUser: PublicUser | null;
  clockOffsetMs: number;
  onClockSync: (serverTime: number) => void;
  onLeave: () => void;
  onRequireAuth: (reason: string) => void;
  onSelectUser: (username: string) => void;
  onToast: (msg: string) => void;
}

export function LiveStudyRoom({
  initialRoom,
  currentUser,
  clockOffsetMs,
  onClockSync,
  onLeave,
  onRequireAuth,
  onSelectUser,
  onToast,
}: LiveStudyRoomProps) {
  const [room, setRoom] = useState<StudyRoomSummary>(initialRoom.room);
  const [participants, setParticipants] = useState<RoomParticipant[]>(
    initialRoom.participants
  );
  const [messages, setMessages] = useState<ChatMessage[]>(initialRoom.messages);
  const [serverNow, setServerNow] = useState(() => Date.now() + clockOffsetMs);
  const [chatInput, setChatInput] = useState('');
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [showConfig, setShowConfig] = useState(false);
  const [customFocusMin, setCustomFocusMin] = useState(25);
  const [customBreakMin, setCustomBreakMin] = useState(5);
  const [customMode, setCustomMode] = useState<TimerMode>('pomodoro');
  const [unreadCount, setUnreadCount] = useState(0);
  const [mobileChatOpen, setMobileChatOpen] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const onlineIdsRef = useRef<Set<string>>(new Set());
  const refreshRoomRef = useRef<(() => Promise<void>) | null>(null);
  const knownMsgIdsRef = useRef<Set<string>>(new Set(initialRoom.messages.map((m) => m.id)));
  const hasInitialScrolledRef = useRef(false);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const isNearBottomRef = useRef(true);
  const completionSentKeyRef = useRef<string | null>(null);
  const clockOffsetRef = useRef(clockOffsetMs);
  clockOffsetRef.current = clockOffsetMs;

  // Tick every 250ms for razor-sharp synchronized timers
  useEffect(() => {
    const id = window.setInterval(() => {
      setServerNow(Date.now() + clockOffsetRef.current);
    }, 250);
    return () => window.clearInterval(id);
  }, []);

  // Real-time connection for room presence, timer sync & live chat
  useEffect(() => {
    let active = true;

    if (isSupabaseMode && supabase) {
      const client = supabase;
      const roomId = initialRoom.room.id;
      let refreshing = false;
      let queued = false;

      const refreshRoom = async () => {
        if (!active) return;
        if (refreshing) {
          queued = true;
          return;
        }
        refreshing = true;
        try {
          const detail = await supabaseBackend.getRoom(
            roomId,
            getTzOffset(),
            new Set(onlineIdsRef.current)
          );
          if (!active) return;
          onClockSync(detail.serverTime);
          setRoom(detail.room);
          setParticipants(detail.participants);

          const prevIds = knownMsgIdsRef.current;
          const incoming = detail.messages.filter((m) => !prevIds.has(m.id));
          knownMsgIdsRef.current = new Set(detail.messages.map((m) => m.id));
          setMessages(detail.messages);

          if (!hasInitialScrolledRef.current) {
            hasInitialScrolledRef.current = true;
            window.requestAnimationFrame(() => scrollChatToBottom(false));
          } else if (incoming.length > 0) {
            const sentByMe = incoming.some((m) => m.userId === currentUser?.id);
            if (isNearBottomRef.current || sentByMe) {
              window.requestAnimationFrame(() => scrollChatToBottom(true));
            } else {
              setUnreadCount((c) => c + incoming.length);
            }
          }
        } catch {
          // Transient network errors will recover on next realtime event
        } finally {
          refreshing = false;
          if (queued && active) {
            queued = false;
            void refreshRoom();
          }
        }
      };
      refreshRoomRef.current = refreshRoom;

      const presenceKey =
        currentUser?.id || `anon_${Math.random().toString(36).slice(2, 8)}`;
      const channel = client.channel(`pdp-room:${roomId}`, {
        config: { presence: { key: presenceKey } },
      });

      const syncOnlineFromPresence = () => {
        const state = channel.presenceState() as Record<
          string,
          Array<{ userId?: string }>
        >;
        const ids = new Set<string>();
        for (const entries of Object.values(state)) {
          for (const entry of entries) {
            if (typeof entry.userId === 'string' && entry.userId) {
              ids.add(entry.userId);
            }
          }
        }
        onlineIdsRef.current = ids;
        void refreshRoom();
      };

      channel
        .on('presence', { event: 'sync' }, syncOnlineFromPresence)
        .on('presence', { event: 'join' }, syncOnlineFromPresence)
        .on('presence', { event: 'leave' }, syncOnlineFromPresence)
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'room_timers',
            filter: `room_id=eq.${roomId}`,
          },
          () => void refreshRoom()
        )
        .on(
          'postgres_changes',
          {
            event: '*',
            schema: 'public',
            table: 'room_members',
            filter: `room_id=eq.${roomId}`,
          },
          () => void refreshRoom()
        )
        .on(
          'postgres_changes',
          {
            event: 'INSERT',
            schema: 'public',
            table: 'chat_messages',
            filter: `room_id=eq.${roomId}`,
          },
          () => void refreshRoom()
        );

      const bootstrap = async () => {
        if (currentUser) {
          await supabaseBackend.ensureRoomMembership(roomId).catch(() => {});
        }
        if (!active) return;
        channel.subscribe(async (status) => {
          if (status === 'SUBSCRIBED' && active) {
            if (currentUser) {
              await channel.track({ userId: currentUser.id }).catch(() => {});
            }
            void refreshRoom();
          }
        });
      };

      void bootstrap();

      return () => {
        active = false;
        refreshRoomRef.current = null;
        void client.removeChannel(channel);
      };
    }

    let reconnectTimer: number | null = null;

    const connect = () => {
      if (!active) return;
      const ws = new WebSocket(getWebSocketUrl());
      wsRef.current = ws;

      ws.addEventListener('open', () => {
        const token = getAuthToken();
        if (token) {
          ws.send(JSON.stringify({ type: 'auth', token }));
        }
        ws.send(
          JSON.stringify({
            type: 'room:join',
            roomId: initialRoom.room.id,
            tzOffset: getTzOffset(),
          })
        );
      });

      ws.addEventListener('message', (event) => {
        let data: Record<string, unknown>;
        try {
          data = JSON.parse(String(event.data));
        } catch {
          return;
        }
        if (typeof data.serverTime === 'number') {
          onClockSync(data.serverTime);
        }

        if (data.type === 'room:state') {
          if (data.room) setRoom(data.room as StudyRoomSummary);
          if (Array.isArray(data.participants)) {
            setParticipants(data.participants as RoomParticipant[]);
          }
          if (Array.isArray(data.messages)) {
            setMessages(data.messages as ChatMessage[]);
            window.requestAnimationFrame(() => scrollChatToBottom(false));
          }
        } else if (data.type === 'room:participants') {
          if (data.room) setRoom(data.room as StudyRoomSummary);
          if (Array.isArray(data.participants)) {
            setParticipants(data.participants as RoomParticipant[]);
          }
        } else if (data.type === 'chat:message' && data.message) {
          const incoming = data.message as ChatMessage;
          setMessages((prev) => {
            if (prev.some((m) => m.id === incoming.id)) return prev;
            return [...prev, incoming];
          });
          if (isNearBottomRef.current || incoming.userId === currentUser?.id) {
            window.requestAnimationFrame(() => scrollChatToBottom(true));
          } else {
            setUnreadCount((c) => c + 1);
          }
        } else if (data.type === 'session:logged') {
          onToast('Study session saved to your leaderboard totals.');
        } else if (data.type === 'error' && typeof data.error === 'string') {
          onToast(data.error);
        }
      });

      ws.addEventListener('close', () => {
        if (active) {
          reconnectTimer = window.setTimeout(connect, 1800);
        }
      });
    };

    connect();

    return () => {
      active = false;
      if (reconnectTimer) window.clearTimeout(reconnectTimer);
      if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'room:leave' }));
      }
      wsRef.current?.close();
    };
  }, [initialRoom.room.id, currentUser?.id]);

  // Identify current user's tile
  const myParticipant = useMemo(
    () =>
      currentUser
        ? participants.find((p) => p.user.id === currentUser.id) || null
        : null,
    [participants, currentUser]
  );

  // Sync custom timer popover values with current user's timer
  useEffect(() => {
    if (myParticipant && !showConfig) {
      setCustomMode(myParticipant.timer.mode);
      setCustomFocusMin(Math.max(1, Math.round(myParticipant.timer.pomodoroFocusMs / 60000)));
      setCustomBreakMin(Math.max(1, Math.round(myParticipant.timer.pomodoroBreakMs / 60000)));
    }
  }, [myParticipant?.timer.mode, myParticipant?.timer.pomodoroFocusMs, myParticipant?.timer.pomodoroBreakMs, showConfig]);

  // Auto-complete countdown / pomodoro when reaching 00:00 (only for own timer!)
  useEffect(() => {
    if (!myParticipant) return;
    if (!isSupabaseMode && (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN)) return;
    const t = myParticipant.timer;
    if (t.mode === 'stopwatch') return;
    if (t.status !== 'studying' && t.status !== 'break') return;
    const { isComplete } = computeTimerDisplay(t, serverNow);
    if (isComplete && completionSentKeyRef.current !== t.sessionKey) {
      completionSentKeyRef.current = t.sessionKey;
      sendTimerAction('complete');
      onToast(
        t.phase === 'focus'
          ? 'Round complete! Take a short break when you are ready.'
          : 'Break finished! Ready for the next round?'
      );
    }
  }, [myParticipant, serverNow]);

  const sendTimerAction = (action: string, extra: Record<string, unknown> = {}) => {
    if (!currentUser) {
      onRequireAuth('Sign in or hop in as a guest to control your own study timer.');
      return;
    }
    if (isSupabaseMode) {
      supabaseBackend
        .applyTimerAction(room.id, room.name, action, extra)
        .then((res) => {
          if (res.sessionLogged) {
            onToast('Study session saved to your leaderboard totals.');
          }
          void refreshRoomRef.current?.();
        })
        .catch((err) => {
          onToast(err instanceof Error ? err.message : 'Could not update timer.');
        });
      return;
    }
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      onToast('Reconnecting to room...');
      return;
    }
    wsRef.current.send(JSON.stringify({ type: 'timer:action', action, ...extra }));
  };

  const scrollChatToBottom = (smooth: boolean) => {
    const el = chatScrollRef.current;
    if (!el) return;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: smooth ? 'smooth' : 'auto',
    });
    setUnreadCount(0);
    isNearBottomRef.current = true;
  };

  const handleChatScroll = () => {
    const el = chatScrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const near = distance < 72;
    isNearBottomRef.current = near;
    if (near && unreadCount > 0) setUnreadCount(0);
  };

  const handleSendChat = (e: FormEvent) => {
    e.preventDefault();
    if (!currentUser) {
      onRequireAuth('Sign in or continue as a guest to chat with the room.');
      return;
    }
    const text = chatInput.trim();
    if (!text) return;
    if (isSupabaseMode) {
      setChatInput('');
      setShowEmojiPicker(false);
      supabaseBackend
        .sendChatMessage(room.id, text)
        .then(() => {
          void refreshRoomRef.current?.();
        })
        .catch((err) => {
          onToast(err instanceof Error ? err.message : 'Could not send message.');
        });
      return;
    }
    if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      onToast('Reconnecting to chat...');
      return;
    }
    wsRef.current.send(JSON.stringify({ type: 'chat:send', text }));
    setChatInput('');
    setShowEmojiPicker(false);
  };

  const handleCopyCode = async () => {
    await navigator.clipboard.writeText(room.code).catch(() => {});
    setCopiedCode(true);
    onToast(`Copied room code ${room.code}`);
    setTimeout(() => setCopiedCode(false), 1800);
  };

  const handleCopyInviteLink = async () => {
    const url = `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(room.code)}`;
    await navigator.clipboard.writeText(url).catch(() => {});
    setCopiedLink(true);
    onToast('Invite link copied to clipboard.');
    setTimeout(() => setCopiedLink(false), 1800);
  };

  const handleLeaveClick = async () => {
    if (currentUser) {
      await api.leaveRoom(room.id).catch(() => {});
    }
    onLeave();
  };

  // Adaptive Google Meet-style grid column classes
  const gridColsClass = useMemo(() => {
    const count = participants.length;
    if (count <= 1) return 'grid-cols-1 max-w-2xl mx-auto';
    if (count === 2) return 'grid-cols-1 md:grid-cols-2';
    if (count <= 4) return 'grid-cols-1 sm:grid-cols-2';
    if (count <= 6) return 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3';
    return 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4';
  }, [participants.length]);

  const myTimer = myParticipant?.timer;
  const myIsRunning = myTimer?.status === 'studying' || myTimer?.status === 'break';

  return (
    <div className="h-[calc(100vh-4rem)] flex flex-col bg-[#131419] page-enter">
      {/* Compact Room Header */}
      <div className="shrink-0 border-b border-white/[0.07] bg-[#16181F] px-4 lg:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="font-display text-lg font-semibold text-[#F3F4F8] truncate">
                {room.name}
              </h1>
              {room.isPrivate && (
                <Lock className="w-3.5 h-3.5 text-[#A78BFA] shrink-0" aria-label="Private room" />
              )}
            </div>
            <p className="text-xs text-[#83899E] flex items-center gap-2">
              <span>{room.topic}</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1 tabular-nums">
                <Users className="w-3 h-3" />
                {participants.length} in room
              </span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopyCode}
            className="px-3 py-1.5 rounded-lg bg-[#1A1C23] hover:bg-[#242731] border border-white/[0.08] text-xs font-mono text-[#D2D6E4] flex items-center gap-1.5 transition-colors cursor-pointer"
            title="Copy room code"
          >
            {copiedCode ? (
              <Check className="w-3.5 h-3.5 text-[#A78BFA]" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-[#83899E]" />
            )}
            {room.code}
          </button>

          <button
            type="button"
            onClick={handleCopyInviteLink}
            className="hidden sm:flex px-3 py-1.5 rounded-lg bg-[#1A1C23] hover:bg-[#242731] border border-white/[0.08] text-xs font-medium text-[#D2D6E4] items-center gap-1.5 transition-colors cursor-pointer"
          >
            {copiedLink ? (
              <Check className="w-3.5 h-3.5 text-[#60A5FA]" />
            ) : (
              <Link2 className="w-3.5 h-3.5 text-[#83899E]" />
            )}
            Invite
          </button>

          <button
            type="button"
            onClick={() => setMobileChatOpen((v) => !v)}
            className="lg:hidden px-3 py-1.5 rounded-lg bg-[#1A1C23] border border-white/[0.08] text-xs font-medium text-[#F3F4F8] flex items-center gap-1.5 cursor-pointer"
          >
            Chat
            {unreadCount > 0 && (
              <span className="px-1.5 py-0.5 rounded bg-[#A78BFA] text-[#131419] text-[10px] font-semibold">
                {unreadCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={handleLeaveClick}
            className="px-3 py-1.5 rounded-lg bg-white/[0.04] hover:bg-[#F87171]/15 border border-white/[0.08] hover:border-[#F87171]/35 text-xs font-medium text-[#D2D6E4] hover:text-[#FCA5A5] flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Leave
          </button>
        </div>
      </div>

      {/* Main Split: Google Meet-style Participant Timer Grid + Right-side Live Chat */}
      <div className="flex-1 min-h-0 flex overflow-hidden relative">
        {/* Left: Timer Grid + Personal Controls */}
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="flex-1 overflow-y-auto p-4 lg:p-6">
            <div className={`grid gap-4 ${gridColsClass} w-full h-full content-start`}>
              {participants.map((p) => {
                const isSelf = currentUser?.id === p.user.id;
                const { displayMs, elapsedRunMs } = computeTimerDisplay(p.timer, serverNow);
                const statusStyle = getStatusColorClasses(p.timer.status);
                const isStudying = p.timer.status === 'studying';
                const progressPct =
                  p.timer.mode !== 'stopwatch' && p.timer.targetDurationMs > 0
                    ? Math.min(100, (elapsedRunMs / p.timer.targetDurationMs) * 100)
                    : 0;

                return (
                  <div
                    key={p.user.id}
                    className={`rounded-2xl bg-[#1A1C23] border p-5 lg:p-6 flex flex-col justify-between transition-all min-h-[215px] lg:min-h-[240px] ${
                      isStudying
                        ? 'tile-studying border-[#A78BFA]/35'
                        : p.timer.status === 'break'
                        ? 'border-[#60A5FA]/35'
                        : 'border-white/[0.08]'
                    }`}
                  >
                    {/* Tile Top Row */}
                    <div className="flex items-start justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => onSelectUser(p.user.username)}
                        className="flex items-center gap-3 min-w-0 text-left group cursor-pointer"
                      >
                        <UserAvatar
                          displayName={p.user.displayName}
                          avatarUrl={p.user.avatarUrl}
                          initials={p.user.initials}
                          accentColor={p.user.accentColor}
                          size="md"
                          status={p.timer.status}
                          showStatusDot
                        />
                        <div className="min-w-0">
                          <p className="text-sm lg:text-[15px] font-semibold text-[#F3F4F8] group-hover:text-[#B9A2FB] transition-colors truncate">
                            {p.user.displayName}
                            {isSelf && (
                              <span className="ml-1.5 text-xs font-normal text-[#83899E]">
                                (You)
                              </span>
                            )}
                          </p>
                          <p className="text-xs text-[#6E7489] capitalize">
                            {p.timer.mode}
                            {p.timer.mode === 'pomodoro'
                              ? ` · ${p.timer.phase === 'break' ? 'Break' : 'Focus'}`
                              : ''}
                          </p>
                        </div>
                      </button>

                      <span className={`text-xs font-medium shrink-0 ${statusStyle.text}`}>
                        {getStatusLabel(p.timer.status)}
                      </span>
                    </div>

                    {/* Large Digital Timer Display */}
                    <div className="my-5 flex flex-col items-center justify-center">
                      <p
                        className={`font-mono font-semibold tracking-tight tabular-nums leading-none ${
                          participants.length <= 2
                            ? 'text-5xl lg:text-6xl'
                            : 'text-4xl lg:text-[46px]'
                        } ${
                          p.timer.status === 'break'
                            ? 'text-[#7DB8FC]'
                            : p.timer.status === 'offline'
                            ? 'text-[#6E7489]'
                            : 'text-[#F3F4F8]'
                        }`}
                      >
                        {formatClock(displayMs)}
                      </p>

                      {p.timer.mode !== 'stopwatch' && (
                        <div className="w-full max-w-[220px] h-1 rounded-full bg-white/[0.06] mt-4 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              p.timer.phase === 'break' ? 'bg-[#60A5FA]' : 'bg-[#A78BFA]'
                            }`}
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                      )}
                    </div>

                    {/* Tile Bottom Metadata */}
                    <div className="flex items-center justify-between text-xs text-[#83899E] pt-3 border-t border-white/[0.06]">
                      <span>Today's study</span>
                      <span className="font-mono text-[#D2D6E4] tabular-nums">
                        {formatDuration(
                          p.todayStudyMs +
                            (p.timer.status === 'studying' &&
                            p.timer.phase === 'focus' &&
                            p.timer.startedAtMs !== null
                              ? p.timer.mode === 'stopwatch'
                                ? Math.max(0, serverNow - p.timer.startedAtMs)
                                : Math.min(
                                    Math.max(0, p.timer.targetDurationMs - p.timer.accumulatedMs),
                                    Math.max(0, serverNow - p.timer.startedAtMs)
                                  )
                              : 0)
                        )}
                      </span>
                    </div>
                  </div>
                );
              })}

              {participants.length === 0 && (
                <div className="col-span-full rounded-2xl border border-dashed border-white/[0.12] bg-[#1A1C23]/50 p-12 text-center">
                  <p className="font-display text-lg text-[#F3F4F8]">
                    Your room is quiet right now.
                  </p>
                  <p className="text-sm text-[#83899E] mt-1">
                    Share code <span className="font-mono text-[#A78BFA]">{room.code}</span> to invite friends in.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Personal Timer Controls Bar — strictly controls YOUR OWN timer */}
          <div className="shrink-0 border-t border-white/[0.08] bg-[#16181F] px-4 lg:px-6 py-3.5 relative">
            {/* Custom Duration & Mode Popover */}
            {showConfig && currentUser && (
              <div className="absolute bottom-[calc(100%+10px)] left-4 lg:left-6 z-30 w-80 rounded-2xl bg-[#1A1C23] border border-white/[0.1] p-5 shadow-2xl page-enter">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="font-display text-sm font-semibold text-[#F3F4F8]">
                    Timer settings
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowConfig(false)}
                    className="p-1 text-[#83899E] hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#131419] mb-4">
                  {(['pomodoro', 'countdown', 'stopwatch'] as TimerMode[]).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setCustomMode(m)}
                      className={`py-1.5 text-xs font-medium rounded-lg capitalize cursor-pointer ${
                        customMode === m
                          ? 'bg-[#242731] text-[#F3F4F8]'
                          : 'text-[#83899E] hover:text-[#F3F4F8]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
                {customMode !== 'stopwatch' && (
                  <div className="grid grid-cols-2 gap-3 mb-4">
                    <div>
                      <label className="block text-xs text-[#83899E] mb-1">
                        {customMode === 'pomodoro' ? 'Focus (min)' : 'Duration (min)'}
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={240}
                        value={customFocusMin}
                        onChange={(e) => setCustomFocusMin(Number(e.target.value))}
                        className="w-full px-3 py-2 rounded-lg bg-[#131419] border border-white/[0.08] text-sm font-mono text-[#F3F4F8] tabular-nums"
                      />
                    </div>
                    {customMode === 'pomodoro' && (
                      <div>
                        <label className="block text-xs text-[#83899E] mb-1">Break (min)</label>
                        <input
                          type="number"
                          min={1}
                          max={60}
                          value={customBreakMin}
                          onChange={(e) => setCustomBreakMin(Number(e.target.value))}
                          className="w-full px-3 py-2 rounded-lg bg-[#131419] border border-white/[0.08] text-sm font-mono text-[#F3F4F8] tabular-nums"
                        />
                      </div>
                    )}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => {
                    sendTimerAction('configure', {
                      mode: customMode,
                      focusMinutes: customFocusMin,
                      breakMinutes: customBreakMin,
                    });
                    setShowConfig(false);
                  }}
                  className="w-full py-2 rounded-xl bg-[#A78BFA] hover:bg-[#B9A2FB] text-[#131419] text-xs font-semibold cursor-pointer"
                >
                  Apply to my timer
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              {/* Mode switcher */}
              <div className="flex items-center gap-1 p-1 rounded-xl bg-[#131419] border border-white/[0.06]">
                {(['pomodoro', 'countdown', 'stopwatch'] as TimerMode[]).map((m) => {
                  const active = (myTimer?.mode || 'pomodoro') === m;
                  return (
                    <button
                      key={m}
                      type="button"
                      onClick={() => sendTimerAction('configure', { mode: m })}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium capitalize transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#242731] text-[#F3F4F8]'
                          : 'text-[#83899E] hover:text-[#F3F4F8]'
                      }`}
                    >
                      {m}
                    </button>
                  );
                })}
              </div>

              {/* Primary Start / Pause / Resume / Reset buttons */}
              <div className="flex items-center gap-2">
                {myTimer?.mode === 'pomodoro' && (
                  <button
                    type="button"
                    onClick={() =>
                      sendTimerAction('switch_phase', {
                        phase: myTimer.phase === 'break' ? 'focus' : 'break',
                      })
                    }
                    className="px-3 py-2 rounded-xl bg-[#1A1C23] hover:bg-[#242731] border border-white/[0.08] text-xs font-medium text-[#A1A6B8] hover:text-[#F3F4F8] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    {myTimer.phase === 'break' ? 'Switch to Focus' : 'Take Break'}
                  </button>
                )}

                {myIsRunning ? (
                  <button
                    type="button"
                    onClick={() => sendTimerAction('pause')}
                    className="px-5 py-2 rounded-xl bg-[#60A5FA] hover:bg-[#7DB8FC] text-[#131419] text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Pause className="w-4 h-4 fill-current" />
                    Pause
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() =>
                      sendTimerAction(myTimer?.status === 'paused' ? 'resume' : 'start')
                    }
                    className="px-5 py-2 rounded-xl bg-[#A78BFA] hover:bg-[#B9A2FB] text-[#131419] text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Play className="w-4 h-4 fill-current" />
                    {myTimer?.status === 'paused' ? 'Resume' : 'Start'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => sendTimerAction('reset')}
                  title="Reset timer"
                  aria-label="Reset timer"
                  className="p-2 rounded-xl bg-[#1A1C23] hover:bg-[#242731] border border-white/[0.08] text-[#A1A6B8] hover:text-[#F3F4F8] transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (!currentUser) {
                      onRequireAuth('Sign in to customize your timer durations.');
                      return;
                    }
                    setShowConfig((v) => !v);
                  }}
                  title="Custom durations"
                  aria-label="Custom durations"
                  className="p-2 rounded-xl bg-[#1A1C23] hover:bg-[#242731] border border-white/[0.08] text-[#A1A6B8] hover:text-[#F3F4F8] transition-colors cursor-pointer"
                >
                  <SlidersHorizontal className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Right: Persistent Live Chat Panel */}
        <aside
          className={`${
            mobileChatOpen ? 'flex absolute inset-y-0 right-0 z-30 shadow-2xl' : 'hidden'
          } lg:flex lg:static w-full max-w-[360px] lg:w-[340px] xl:w-[370px] shrink-0 flex-col border-l border-white/[0.08] bg-[#16181F]`}
        >
          <div className="px-4 py-3 border-b border-white/[0.07] flex items-center justify-between">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#F3F4F8]">
                Room chat
              </h2>
              <p className="text-[11px] text-[#6E7489]">
                Check in, share goals, chill on breaks
              </p>
            </div>
            <button
              type="button"
              onClick={() => setMobileChatOpen(false)}
              className="lg:hidden p-1.5 text-[#83899E] hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div
            ref={chatScrollRef}
            onScroll={handleChatScroll}
            className="flex-1 overflow-y-auto px-4 py-4 space-y-4 relative"
          >
            {messages.length === 0 ? (
              <div className="text-center py-12 px-4">
                <p className="text-sm text-[#A1A6B8]">No messages yet.</p>
                <p className="text-xs text-[#6E7489] mt-1">
                  Say hi or share what you are working on today!
                </p>
              </div>
            ) : (
              messages.map((msg) => (
                <div key={msg.id} className="flex items-start gap-2.5 group">
                  <button
                    type="button"
                    onClick={() => onSelectUser(msg.username)}
                    className="shrink-0 mt-0.5 cursor-pointer"
                  >
                    <UserAvatar
                      displayName={msg.displayName}
                      avatarUrl={msg.avatarUrl}
                      initials={msg.initials}
                      accentColor={msg.accentColor}
                      size="xs"
                    />
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectUser(msg.username)}
                        className="text-xs font-semibold text-[#F3F4F8] hover:text-[#B9A2FB] transition-colors cursor-pointer"
                      >
                        {msg.displayName}
                      </button>
                      <span className="text-[11px] text-[#6E7489] tabular-nums">
                        {formatMessageClock(msg.createdAtMs)}
                      </span>
                    </div>
                    <p className="text-sm text-[#D2D6E4] leading-relaxed break-words mt-0.5">
                      {msg.text}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* New Message Indicator */}
          {unreadCount > 0 && (
            <button
              type="button"
              onClick={() => scrollChatToBottom(true)}
              className="mx-4 mb-2 py-1.5 px-3 rounded-lg bg-[#A78BFA]/20 border border-[#A78BFA]/40 text-xs font-medium text-[#D4C5FF] flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <ArrowDown className="w-3.5 h-3.5" />
              {unreadCount} new {unreadCount === 1 ? 'message' : 'messages'}
            </button>
          )}

          {/* Chat Composer */}
          <div className="p-3 border-t border-white/[0.07] relative">
            {showEmojiPicker && (
              <div className="absolute bottom-[calc(100%+6px)] right-3 left-3 p-2.5 rounded-xl bg-[#21242D] border border-white/[0.1] shadow-xl grid grid-cols-6 gap-1">
                {QUICK_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => setChatInput((prev) => `${prev}${emoji}`)}
                    className="h-9 rounded-lg hover:bg-white/[0.08] text-lg flex items-center justify-center cursor-pointer"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}

            <form onSubmit={handleSendChat} className="flex items-center gap-2">
              <div className="flex-1 flex items-center rounded-xl bg-[#131419] border border-white/[0.08] focus-within:border-[#A78BFA]/60 px-2.5">
                <input
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  maxLength={500}
                  placeholder={currentUser ? 'Message the room...' : 'Sign in to chat...'}
                  className="flex-1 bg-transparent py-2.5 text-sm text-[#F3F4F8] placeholder:text-[#5E6478] focus:outline-none min-w-0"
                />
                <button
                  type="button"
                  onClick={() => setShowEmojiPicker((v) => !v)}
                  aria-label="Insert emoji"
                  className="p-1.5 text-[#83899E] hover:text-[#F3F4F8] cursor-pointer"
                >
                  <Smile className="w-4 h-4" />
                </button>
              </div>
              <button
                type="submit"
                aria-label="Send message"
                className="p-2.5 rounded-xl bg-[#A78BFA] hover:bg-[#B9A2FB] text-[#131419] transition-colors cursor-pointer shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </aside>
      </div>
    </div>
  );
}
