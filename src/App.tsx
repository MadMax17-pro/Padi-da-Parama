import { useCallback, useEffect, useRef, useState } from 'react';
import { api, setAuthToken } from './lib/api';
import type {
  AppView,
  PublicPreviewResponse,
  PublicUser,
  RoomDetail,
  UserSettings,
} from './types';
import { Navbar } from './components/Navbar';
import { LandingPage } from './components/LandingPage';
import { LiveStudyRoom } from './components/LiveStudyRoom';
import { DailyLeaderboard } from './components/DailyLeaderboard';
import { WeeklyLeaderboard } from './components/WeeklyLeaderboard';
import { DashboardView } from './components/DashboardView';
import { RoomsView } from './components/RoomsView';
import { FriendsView } from './components/FriendsView';
import { ProfileView } from './components/ProfileView';
import { UpcomingExamsView } from './components/UpcomingExamsView';
import { AnalysisView } from './components/AnalysisView';
import { SettingsView } from './components/SettingsView';
import { AuthModal } from './components/AuthModal';
import { CreateRoomModal, JoinRoomModal } from './components/RoomModals';

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('landing');
  const [previousView, setPreviousView] = useState<AppView>('landing');
  const [user, setUser] = useState<PublicUser | null>(null);
  const [preview, setPreview] = useState<PublicPreviewResponse | null>(null);
  const [activeRoom, setActiveRoom] = useState<RoomDetail | null>(null);
  const [profileTarget, setProfileTarget] = useState<string>('');
  const [clockOffsetMs, setClockOffsetMs] = useState(0);
  const [examsEnabled, setExamsEnabled] = useState(true);

  const [authModal, setAuthModal] = useState<{
    mode: 'login' | 'signup';
    subtitle?: string;
  } | null>(null);
  const [showCreateRoom, setShowCreateRoom] = useState(false);
  const [showJoinRoom, setShowJoinRoom] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const pendingActionRef = useRef<(() => void) | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const syncServerClock = useCallback((serverTime: number) => {
    setClockOffsetMs(serverTime - Date.now());
  }, []);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
    }, 3200);
  }, []);

  const loadPreview = useCallback(async () => {
    try {
      const res = await api.getPreview();
      setPreview(res);
      syncServerClock(res.serverTime);
    } catch {
      // ignore initial preview transient errors
    }
  }, [syncServerClock]);

  useEffect(() => {
    void loadPreview();
  }, [loadPreview]);

  // Restore persistent HttpOnly cookie session on page reload
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await api.me();
        if (cancelled) return;
        setUser(res.user);
        setExamsEnabled(res.user.settings?.examsEnabled ?? true);
        syncServerClock(res.serverTime);
      } catch {
        // Not signed in or session expired — stay signed out cleanly
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [syncServerClock]);

  const setRoomUrlParam = useCallback((code: string | null) => {
    const url = new URL(window.location.href);
    if (code) {
      url.searchParams.set('room', code);
    } else {
      url.searchParams.delete('room');
    }
    window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
  }, []);

  // Handle ?room=CODE invite links & refresh persistence cleanly on first load
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const inviteCode = params.get('room');
    if (inviteCode) {
      void (async () => {
        try {
          const detail = await api.getRoom(inviteCode);
          syncServerClock(detail.serverTime);
          setActiveRoom(detail);
          setActiveView('room');
          setRoomUrlParam(detail.room.code);
        } catch {
          setRoomUrlParam(null);
          showToast('Room invite link was not found or requires sign-in.');
        }
      })();
    }
  }, [setRoomUrlParam, showToast, syncServerClock]);

  const navigate = (next: AppView) => {
    if (next === 'dashboard' && !user) {
      pendingActionRef.current = () => setActiveView('dashboard');
      setAuthModal({
        mode: 'login',
        subtitle: 'Sign in or hop in as a guest to open your personal Padi da Parama dashboard.',
      });
      return;
    }
    if (next === 'friends' && !user) {
      pendingActionRef.current = () => setActiveView('friends');
      setAuthModal({
        mode: 'login',
        subtitle: 'Sign in or use Quick Guest to add friends and see who is currently studying.',
      });
      return;
    }
    if ((next === 'exams' || next === 'settings' || next === 'analysis') && !user) {
      pendingActionRef.current = () => setActiveView(next);
      setAuthModal({
        mode: 'login',
        subtitle:
          next === 'analysis'
            ? 'Sign in or hop in as a guest to view your monthly study and exam analysis.'
            : 'Sign in or hop in as a guest to manage your upcoming exams and countdowns.',
      });
      return;
    }
    setPreviousView(activeView);
    setActiveView(next);
    if (next !== 'room') {
      setRoomUrlParam(null);
    }
    if (next === 'landing') {
      void loadPreview();
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenRoom = async (roomId: string) => {
    try {
      const detail = await api.getRoom(roomId);
      syncServerClock(detail.serverTime);
      setActiveRoom(detail);
      setRoomUrlParam(detail.room.code);
      setPreviousView(activeView);
      setActiveView('room');
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to open room.';
      showToast(msg);
    }
  };

  const handleCreateRoomTrigger = () => {
    if (!user) {
      pendingActionRef.current = () => setShowCreateRoom(true);
      setAuthModal({
        mode: 'signup',
        subtitle: 'Create an account or pick Quick Guest to launch your own study room.',
      });
      return;
    }
    setShowCreateRoom(true);
  };

  const handleJoinRoomTrigger = () => {
    if (!user) {
      pendingActionRef.current = () => setShowJoinRoom(true);
      setAuthModal({
        mode: 'signup',
        subtitle: 'Sign in or use Quick Guest to join a room by code.',
      });
      return;
    }
    setShowJoinRoom(true);
  };

  const handleAuthenticated = (
    token: string,
    loggedInUser: PublicUser,
    serverTime: number
  ) => {
    setAuthToken(token);
    setUser(loggedInUser);
    if (loggedInUser.settings) {
      setExamsEnabled(loggedInUser.settings.examsEnabled);
    } else {
      setExamsEnabled(true);
    }
    syncServerClock(serverTime);
    setAuthModal(null);
    showToast(`Welcome to Padi da Parama, ${loggedInUser.displayName}!`);

    const pending = pendingActionRef.current;
    pendingActionRef.current = null;
    if (pending) {
      pending();
    } else if (activeView === 'landing') {
      setActiveView('dashboard');
    }
  };

  const handleLogout = async () => {
    await api.logout().catch(() => {});
    setAuthToken(null);
    setUser(null);
    setActiveRoom(null);
    setRoomUrlParam(null);
    setActiveView('landing');
    void loadPreview();
    showToast('Signed out.');
  };

  const handleSelectUser = (username: string) => {
    setPreviousView(activeView);
    setProfileTarget(username);
    setActiveView('profile');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSettingsUpdated = useCallback((settings: UserSettings) => {
    setExamsEnabled(settings.examsEnabled);
    setUser((prev) => (prev ? { ...prev, settings } : prev));
  }, []);

  const isRoomFullView = activeView === 'room' && activeRoom !== null;

  return (
    <div className={`min-h-screen bg-[#131419] text-[#F3F4F8] flex flex-col`}>
      <Navbar
        activeView={activeView}
        user={user}
        examsEnabled={examsEnabled}
        onNavigate={navigate}
        onOpenAuth={(mode) => setAuthModal({ mode })}
        onOpenJoin={handleJoinRoomTrigger}
        onLogout={handleLogout}
        onOpenOwnProfile={() => user && handleSelectUser(user.username)}
        onOpenSettings={() => navigate('settings')}
      />

      <main className={isRoomFullView ? 'flex-1 min-h-0' : 'flex-1'}>
        {activeView === 'landing' && (
          <LandingPage
            preview={preview}
            clockOffsetMs={clockOffsetMs}
            onCreateRoom={handleCreateRoomTrigger}
            onJoinRoom={handleJoinRoomTrigger}
            onEnterFeaturedRoom={(id) => void handleOpenRoom(id)}
            onOpenAuth={(mode) => setAuthModal({ mode })}
            onOpenLeaderboard={(tab) => navigate(tab)}
            onSelectUser={handleSelectUser}
          />
        )}

        {activeView === 'dashboard' && user && (
          <DashboardView
            clockOffsetMs={clockOffsetMs}
            onCreateRoom={handleCreateRoomTrigger}
            onJoinRoom={handleJoinRoomTrigger}
            onEnterRoom={(id) => void handleOpenRoom(id)}
            onOpenDaily={() => navigate('daily')}
            onOpenWeekly={() => navigate('weekly')}
            onOpenFriends={() => navigate('friends')}
            onOpenExams={() => navigate('exams')}
            onSelectUser={handleSelectUser}
            onToast={showToast}
          />
        )}

        {activeView === 'rooms' && (
          <RoomsView
            onCreateRoom={handleCreateRoomTrigger}
            onJoinByCode={handleJoinRoomTrigger}
            onEnterRoom={(id) => void handleOpenRoom(id)}
          />
        )}

        {activeView === 'room' && activeRoom && (
          <LiveStudyRoom
            key={activeRoom.room.id}
            initialRoom={activeRoom}
            currentUser={user}
            clockOffsetMs={clockOffsetMs}
            onClockSync={syncServerClock}
            onLeave={() => {
              setActiveRoom(null);
              setRoomUrlParam(null);
              navigate(user ? 'rooms' : 'landing');
            }}
            onRequireAuth={(subtitle) => setAuthModal({ mode: 'login', subtitle })}
            onSelectUser={handleSelectUser}
            onToast={showToast}
          />
        )}

        {activeView === 'daily' && (
          <DailyLeaderboard
            onSelectUser={handleSelectUser}
            onOpenWeekly={() => navigate('weekly')}
          />
        )}

        {activeView === 'weekly' && (
          <WeeklyLeaderboard
            onSelectUser={handleSelectUser}
            onToast={showToast}
          />
        )}

        {activeView === 'exams' && user && (
          <UpcomingExamsView
            clockOffsetMs={clockOffsetMs}
            onOpenSettings={() => navigate('settings')}
            onSettingsUpdated={handleSettingsUpdated}
            onToast={showToast}
          />
        )}

        {activeView === 'analysis' && user && (
          <AnalysisView onOpenExams={() => navigate('exams')} />
        )}

        {activeView === 'settings' && user && (
          <SettingsView
            onBack={() =>
              navigate(previousView === 'settings' ? 'dashboard' : previousView)
            }
            onSettingsUpdated={handleSettingsUpdated}
            onToast={showToast}
          />
        )}

        {activeView === 'friends' && user && (
          <FriendsView
            onSelectUser={handleSelectUser}
            onEnterRoom={(id) => void handleOpenRoom(id)}
            onToast={showToast}
          />
        )}

        {activeView === 'profile' && profileTarget && (
          <ProfileView
            usernameOrId={profileTarget}
            currentUser={user}
            onBack={() =>
              navigate(previousView === 'profile' ? (user ? 'dashboard' : 'landing') : previousView)
            }
            onEnterRoom={(id) => void handleOpenRoom(id)}
            onUserUpdated={(updated) => setUser(updated)}
            onRequireAuth={(subtitle) => setAuthModal({ mode: 'login', subtitle })}
            onToast={showToast}
          />
        )}
      </main>

      {/* Modals */}
      {authModal && (
        <AuthModal
          initialMode={authModal.mode}
          subtitle={authModal.subtitle}
          allowGuestLogin={preview?.allowGuestLogin ?? true}
          onClose={() => {
            pendingActionRef.current = null;
            setAuthModal(null);
          }}
          onAuthenticated={handleAuthenticated}
        />
      )}

      {showCreateRoom && (
        <CreateRoomModal
          onClose={() => setShowCreateRoom(false)}
          onCreated={(detail) => {
            setShowCreateRoom(false);
            syncServerClock(detail.serverTime);
            setActiveRoom(detail);
            setRoomUrlParam(detail.room.code);
            setActiveView('room');
            showToast(`Room "${detail.room.name}" created — code ${detail.room.code}`);
          }}
        />
      )}

      {showJoinRoom && (
        <JoinRoomModal
          onClose={() => setShowJoinRoom(false)}
          onJoined={(detail) => {
            setShowJoinRoom(false);
            syncServerClock(detail.serverTime);
            setActiveRoom(detail);
            setRoomUrlParam(detail.room.code);
            setActiveView('room');
          }}
        />
      )}

      {/* Subtle Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 px-4 py-2.5 rounded-xl bg-[#242731] border border-white/[0.12] text-sm text-[#F3F4F8] shadow-xl page-enter"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
