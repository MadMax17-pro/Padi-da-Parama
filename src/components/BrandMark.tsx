import { useState } from 'react';
import { safeImageUrl } from '../lib/format';
import type { ParticipantStatus } from '../types';

export function BrandMark({ size = 24 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="32" height="32" rx="8" fill="#1F212B" />
      <rect x="6" y="6" width="8.5" height="8.5" rx="2.5" fill="#A78BFA" />
      <rect x="17.5" y="6" width="8.5" height="8.5" rx="2.5" fill="#60A5FA" fillOpacity="0.9" />
      <rect x="6" y="17.5" width="8.5" height="8.5" rx="2.5" fill="#8B5CF6" fillOpacity="0.65" />
      <rect x="17.5" y="17.5" width="8.5" height="8.5" rx="2.5" fill="#F3F4F8" fillOpacity="0.9" />
    </svg>
  );
}

interface UserAvatarProps {
  displayName: string;
  avatarUrl?: string | null;
  initials: string;
  accentColor?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  status?: ParticipantStatus;
  showStatusDot?: boolean;
  className?: string;
}

const SIZE_MAP = {
  xs: 'w-7 h-7 text-[11px]',
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-14 h-14 text-base',
  xl: 'w-20 h-20 text-xl',
};

const DOT_SIZE_MAP = {
  xs: 'w-2 h-2',
  sm: 'w-2.5 h-2.5',
  md: 'w-3 h-3',
  lg: 'w-3.5 h-3.5',
  xl: 'w-4 h-4',
};

export function UserAvatar({
  displayName,
  avatarUrl,
  initials,
  accentColor = '#A78BFA',
  size = 'md',
  status,
  showStatusDot = false,
  className = '',
}: UserAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const safeUrl = safeImageUrl(avatarUrl);
  const shouldShowImg = Boolean(safeUrl && !imgFailed);

  const dotColor =
    status === 'studying'
      ? 'bg-[#A78BFA]'
      : status === 'break'
      ? 'bg-[#60A5FA]'
      : status === 'paused'
      ? 'bg-[#D99B4E]'
      : 'bg-[#5A6073]';

  return (
    <div className={`relative inline-flex shrink-0 ${className}`}>
      {shouldShowImg ? (
        <img
          src={safeUrl!}
          alt={`${displayName}'s avatar`}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className={`${SIZE_MAP[size]} rounded-full object-cover ring-1 ring-white/10 bg-[#242731]`}
        />
      ) : (
        <div
          className={`${SIZE_MAP[size]} rounded-full flex items-center justify-center font-display font-semibold text-white ring-1 ring-white/10`}
          style={{
            background: `linear-gradient(135deg, ${accentColor}CC, #242731)`,
          }}
          aria-label={displayName}
        >
          {initials}
        </div>
      )}
      {showStatusDot && status && (
        <span
          className={`${DOT_SIZE_MAP[size]} ${dotColor} rounded-full absolute -bottom-0.5 -right-0.5 ring-2 ring-[#1A1C23]`}
          aria-hidden="true"
        />
      )}
    </div>
  );
}
