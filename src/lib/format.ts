import type { ParticipantStatus, TimerState } from '../types';

export function formatClock(ms: number): string {
  const safeMs = Math.max(0, Math.floor(ms));
  const totalSeconds = Math.floor(safeMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (hours > 0) {
    return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
  }
  return `${pad(minutes)}:${pad(seconds)}`;
}

export function formatDuration(ms: number): string {
  const totalMinutes = Math.floor(Math.max(0, ms) / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) {
    if (minutes === 0 && ms >= 1000) {
      return `${Math.floor(ms / 1000)}s`;
    }
    return `${minutes}m`;
  }
  if (minutes === 0) return `${hours}h`;
  return `${hours}h ${minutes}m`;
}

export function formatHoursOnly(ms: number): string {
  const hours = ms / 3600000;
  if (hours < 10) return `${hours.toFixed(1)} hrs`;
  return `${Math.round(hours)} hrs`;
}

export function computeTimerDisplay(
  timer: TimerState,
  serverNowMs: number
): { displayMs: number; elapsedRunMs: number; isComplete: boolean } {
  let elapsed = timer.accumulatedMs;
  if (
    timer.startedAtMs !== null &&
    (timer.status === 'studying' || timer.status === 'break')
  ) {
    elapsed += Math.max(0, serverNowMs - timer.startedAtMs);
  }

  if (timer.mode === 'stopwatch') {
    return {
      displayMs: elapsed,
      elapsedRunMs: elapsed,
      isComplete: false,
    };
  }

  const remaining = Math.max(0, timer.targetDurationMs - elapsed);
  return {
    displayMs: remaining,
    elapsedRunMs: Math.min(elapsed, timer.targetDurationMs),
    isComplete: timer.targetDurationMs > 0 && elapsed >= timer.targetDurationMs,
  };
}

export function getStatusLabel(status: ParticipantStatus): string {
  switch (status) {
    case 'studying':
      return 'Studying';
    case 'break':
      return 'Break';
    case 'paused':
      return 'Paused';
    case 'offline':
      return 'Offline';
    default:
      return 'Idle';
  }
}

export function getStatusColorClasses(status: ParticipantStatus): {
  text: string;
  dot: string;
  ring: string;
} {
  switch (status) {
    case 'studying':
      return {
        text: 'text-[#B9A2FB]',
        dot: 'bg-[#A78BFA]',
        ring: 'border-[#A78BFA]/35',
      };
    case 'break':
      return {
        text: 'text-[#7DB8FC]',
        dot: 'bg-[#60A5FA]',
        ring: 'border-[#60A5FA]/35',
      };
    case 'paused':
      return {
        text: 'text-[#E5B06B]',
        dot: 'bg-[#D99B4E]',
        ring: 'border-[#D99B4E]/30',
      };
    default:
      return {
        text: 'text-[#83899E]',
        dot: 'bg-[#5A6073]',
        ring: 'border-white/[0.08]',
      };
  }
}

export function formatRelativeTime(createdAtMs: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((nowMs - createdAtMs) / 1000));
  if (diffSec < 45) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return new Date(createdAtMs).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatMessageClock(createdAtMs: number): string {
  return new Date(createdAtMs).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function safeImageUrl(url: string | null | undefined): string | null {
  if (!url || typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (
    trimmed.startsWith('/') &&
    !trimmed.startsWith('//')
  ) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

export function formatExamCountdown(targetMs: number, nowMs: number): {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  isOver: boolean;
  label: string;
} {
  const diff = targetMs - nowMs;
  if (diff <= 0) {
    return { days: 0, hours: 0, minutes: 0, seconds: 0, isOver: true, label: 'Exam started' };
  }
  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const label =
    days > 0
      ? `${days}d ${hours}h left`
      : hours > 0
      ? `${hours}h ${minutes}m left`
      : `${minutes}m ${seconds}s left`;
  return { days, hours, minutes, seconds, isOver: false, label };
}

export function formatExamDateLabel(ms: number): string {
  return new Date(ms).toLocaleString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}
