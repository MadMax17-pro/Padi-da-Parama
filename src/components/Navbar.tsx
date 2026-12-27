import { useState } from 'react';
import { LogOut, Menu, Settings, X } from 'lucide-react';
import type { AppView, PublicUser } from '../types';
import { BrandMark, UserAvatar } from './BrandMark';

interface NavbarProps {
  activeView: AppView;
  user: PublicUser | null;
  examsEnabled: boolean;
  onNavigate: (view: AppView) => void;
  onOpenAuth: (mode: 'login' | 'signup') => void;
  onOpenJoin: () => void;
  onLogout: () => void;
  onOpenOwnProfile: () => void;
  onOpenSettings: () => void;
}

export function Navbar({
  activeView,
  user,
  examsEnabled,
  onNavigate,
  onOpenAuth,
  onOpenJoin,
  onLogout,
  onOpenOwnProfile,
  onOpenSettings,
}: NavbarProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  const navItems: Array<{ id: AppView; label: string }> = [
    { id: user ? 'dashboard' : 'landing', label: user ? 'Dashboard' : 'Overview' },
    { id: 'rooms', label: 'Rooms' },
    { id: 'daily', label: 'Daily' },
    { id: 'weekly', label: 'Weekly' },
    ...(examsEnabled ? [{ id: 'exams' as AppView, label: 'Upcoming Exams' }] : []),
    { id: 'analysis', label: 'Analysis' },
    { id: 'friends', label: 'Friends' },
  ];

  const handleNav = (id: AppView) => {
    setMenuOpen(false);
    onNavigate(id);
  };

  return (
    <header className="sticky top-0 z-40 h-16 border-b border-white/[0.07] bg-[#131419]/92 backdrop-blur-md">
      <div className="max-w-[1360px] mx-auto h-full px-5 lg:px-8 flex items-center justify-between gap-6">
        {/* Zone 1: Single-line brand wordmark */}
        <button
          type="button"
          onClick={() => handleNav(user ? 'dashboard' : 'landing')}
          className="flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 group cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#A78BFA]/60 rounded-lg"
        >
          <BrandMark size={26} />
          <span className="font-display text-[17px] font-semibold tracking-tight text-[#F3F4F8] group-hover:text-white transition-colors">
            Padi da Parama
          </span>
        </button>

        {/* Zone 2: Clean single-line typography nav links */}
        <nav className="hidden md:flex items-center gap-5 lg:gap-7" aria-label="Primary navigation">
          {navItems.map((item) => {
            const isActive =
              activeView === item.id || (item.id === 'rooms' && activeView === 'room');
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`relative py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'text-[#F3F4F8]'
                    : 'text-[#A1A6B8] hover:text-[#F3F4F8]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span className="absolute left-0 right-0 -bottom-[21px] h-[2px] bg-[#A78BFA] rounded-full" />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary action or compact signed-in menu */}
        <div className="hidden md:flex items-center gap-3 shrink-0">
          {user ? (
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={onOpenOwnProfile}
                className="flex items-center gap-2 pr-2 py-1 rounded-full hover:bg-white/[0.05] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                title="View profile"
              >
                <UserAvatar
                  displayName={user.displayName}
                  avatarUrl={user.avatarUrl}
                  initials={user.initials}
                  accentColor={user.accentColor}
                  size="xs"
                />
                <span className="text-sm font-medium text-[#F3F4F8] max-w-[120px] truncate">
                  {user.displayName}
                </span>
              </button>
              <button
                type="button"
                onClick={onOpenSettings}
                aria-label="Settings"
                title="Settings"
                className={`p-2 rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer ${
                  activeView === 'settings'
                    ? 'text-[#A78BFA]'
                    : 'text-[#83899E] hover:text-[#F3F4F8]'
                }`}
              >
                <Settings className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onLogout}
                aria-label="Log out"
                title="Log out"
                className="p-2 text-[#83899E] hover:text-[#F3F4F8] rounded-lg hover:bg-white/[0.06] transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-4">
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="text-sm font-medium text-[#A1A6B8] hover:text-[#F3F4F8] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Log in
              </button>
              <button
                type="button"
                onClick={onOpenJoin}
                className="px-4 py-2 text-sm font-medium text-[#131419] bg-[#A78BFA] hover:bg-[#B9A2FB] rounded-xl transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                Join Room
              </button>
            </div>
          )}
        </div>

        {/* Mobile menu button */}
        <button
          type="button"
          onClick={() => setMenuOpen((v) => !v)}
          aria-label="Toggle menu"
          className="md:hidden p-2 text-[#A1A6B8] hover:text-[#F3F4F8] rounded-lg hover:bg-white/[0.06]"
        >
          {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* Mobile slide-down nav */}
      {menuOpen && (
        <div className="md:hidden border-b border-white/[0.08] bg-[#1A1C23] px-5 py-4 space-y-2">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNav(item.id)}
              className={`block w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium ${
                activeView === item.id
                  ? 'bg-white/[0.07] text-[#F3F4F8]'
                  : 'text-[#A1A6B8] hover:bg-white/[0.04]'
              }`}
            >
              {item.label}
            </button>
          ))}
          <div className="pt-2 mt-2 border-t border-white/[0.08] flex items-center gap-3">
            {user ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenOwnProfile();
                  }}
                  className="flex-1 px-3 py-2 rounded-lg bg-white/[0.05] text-sm font-medium text-[#F3F4F8] text-left"
                >
                  {user.displayName}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenSettings();
                  }}
                  className="px-3 py-2 rounded-lg bg-white/[0.05] text-sm text-[#A1A6B8] hover:text-white"
                >
                  Settings
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onLogout();
                  }}
                  className="px-3 py-2 rounded-lg text-sm text-[#A1A6B8] hover:text-white"
                >
                  Log out
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenAuth('login');
                  }}
                  className="flex-1 px-3 py-2 rounded-lg bg-white/[0.06] text-sm font-medium text-[#F3F4F8]"
                >
                  Log in
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenAuth('signup');
                  }}
                  className="flex-1 px-3 py-2 rounded-lg bg-[#A78BFA] text-sm font-medium text-[#131419]"
                >
                  Sign up
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
