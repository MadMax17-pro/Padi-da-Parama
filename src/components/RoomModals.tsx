import { useState, type FormEvent } from 'react';
import { Lock, Globe, X, ArrowRight } from 'lucide-react';
import { api } from '../lib/api';
import type { RoomDetail } from '../types';

const TOPICS = ['Open Study', 'Finals Prep', 'Deep Focus', 'Coding', 'Revision', 'Reading'];

interface CreateRoomModalProps {
  onClose: () => void;
  onCreated: (detail: RoomDetail) => void;
}

export function CreateRoomModal({ onClose, onCreated }: CreateRoomModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [topic, setTopic] = useState('Open Study');
  const [isPrivate, setIsPrivate] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await api.createRoom({
        name: name.trim(),
        description: description.trim(),
        topic,
        isPrivate,
      });
      onCreated(res.detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create room.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm px-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#1A1C23] border border-white/[0.08] p-7 shadow-2xl relative page-enter">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close modal"
          className="absolute top-5 right-5 p-1.5 text-[#83899E] hover:text-[#F3F4F8] rounded-lg hover:bg-white/[0.06] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <h2 className="font-display text-2xl font-semibold text-[#F3F4F8] tracking-tight">
          Create a study room
        </h2>
        <p className="text-sm text-[#A1A6B8] mt-1">
          Invite friends with your room code and focus together in real time.
        </p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label className="block text-xs text-[#A1A6B8] mb-1.5">Room name</label>
            <input
              required
              minLength={2}
              maxLength={48}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Late Night Physics"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#131419] border border-white/[0.08] text-sm text-[#F3F4F8] placeholder:text-[#5E6478] focus:outline-none focus:border-[#A78BFA]/70"
            />
          </div>

          <div>
            <label className="block text-xs text-[#A1A6B8] mb-1.5">Short description</label>
            <input
              maxLength={140}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. 50/10 rounds, quiet chat on breaks"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#131419] border border-white/[0.08] text-sm text-[#F3F4F8] placeholder:text-[#5E6478] focus:outline-none focus:border-[#A78BFA]/70"
            />
          </div>

          <div>
            <label className="block text-xs text-[#A1A6B8] mb-1.5">Focus vibe</label>
            <div className="flex flex-wrap gap-1.5">
              {TOPICS.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTopic(t)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    topic === t
                      ? 'bg-[#A78BFA]/20 text-[#D4C5FF] border border-[#A78BFA]/40'
                      : 'bg-[#131419] text-[#A1A6B8] border border-white/[0.06] hover:text-[#F3F4F8]'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs text-[#A1A6B8] mb-1.5">Visibility</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setIsPrivate(false)}
                className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                  !isPrivate
                    ? 'bg-[#242731] border-[#A78BFA]/45 text-[#F3F4F8]'
                    : 'bg-[#131419] border-white/[0.06] text-[#A1A6B8]'
                }`}
              >
                <div className="flex items-center gap-2 text-sm font-medium">
                  <Globe className="w-4 h-4 text-[#60A5FA]" />
                  Public
                </div>
                <p className="text-xs text-[#83899E] mt-1">Anyone on Padi da Parama can join</p>
              </button>
              <button
                type="button"
                onClick={() => setIsPrivate(true)}
                className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                  isPrivate
                    ? 'bg-[#242731] border-[#A78BFA]/45 text-[#F3F4F8]'
                    : 'bg-[#131419] border-white/[0.06] text-[#A1A6B8]'
                }`}
              >
                <div className="flex items-center gap-2 text-sm font-medium">
                  <Lock className="w-4 h-4 text-[#A78BFA]" />
                  Private
                </div>
                <p className="text-xs text-[#83899E] mt-1">Invite code required to enter</p>
              </button>
            </div>
          </div>

          {error && (
            <p className="text-xs text-[#F87171] bg-[#F87171]/10 border border-[#F87171]/25 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 rounded-xl bg-[#A78BFA] hover:bg-[#B9A2FB] disabled:opacity-60 text-[#131419] font-medium text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <span>{submitting ? 'Creating room...' : 'Create & enter room'}</span>
            {!submitting && <ArrowRight className="w-4 h-4" />}
          </button>
        </form>
      </div>
    </div>
  );
}

interface JoinRoomModalProps {
  onClose: () => void;
  onJoined: (detail: RoomDetail) => void;
}

export function JoinRoomModal({ onClose, onJoined }: JoinRoomModalProps) {
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    let cleaned = code.trim();
    // Allow pasting full invite links containing ?room=...
    if (cleaned.includes('room=')) {
      const m = cleaned.match(/room=([A-Za-z0-9_-]+)/);
      if (m) cleaned = m[1];
    }
    if (!cleaned) return;
    setSubmitting(true);
    try {
      const res = await api.joinRoom(cleaned);
      onJoined(res.detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Room not found.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm px-4"
      role="dialog"
      aria-modal="true"
    >
      <div className="w-full max-w-md rounded-2xl bg-[#1A1C23] border border-white/[0.08] p-7 shadow-2xl relative page-enter">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close modal"
          className="absolute top-5 right-5 p-1.5 text-[#83899E] hover:text-[#F3F4F8] rounded-lg hover:bg-white/[0.06] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <h2 className="font-display text-2xl font-semibold text-[#F3F4F8] tracking-tight">
          Join an existing room
        </h2>
        <p className="text-sm text-[#A1A6B8] mt-1">
          Paste an invite link or enter a room code such as PDP-101N.
        </p>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label className="block text-xs text-[#A1A6B8] mb-1.5">Room code or link</label>
            <input
              required
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="PDP-101N"
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#131419] border border-white/[0.08] text-sm font-mono text-[#F3F4F8] placeholder:text-[#5E6478] focus:outline-none focus:border-[#A78BFA]/70"
            />
          </div>

          <div className="flex items-center gap-2 text-xs text-[#6E7489]">
            <span>Try active rooms:</span>
            {['PDP-101N', 'PDP-204E', 'PDP-318Q'].map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => setCode(sample)}
                className="font-mono text-[#A78BFA] hover:text-[#B9A2FB] underline-offset-2 hover:underline cursor-pointer"
              >
                {sample}
              </button>
            ))}
          </div>

          {error && (
            <p className="text-xs text-[#F87171] bg-[#F87171]/10 border border-[#F87171]/25 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-2.5 px-4 rounded-xl bg-[#A78BFA] hover:bg-[#B9A2FB] disabled:opacity-60 text-[#131419] font-medium text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <span>{submitting ? 'Joining...' : 'Join room'}</span>
            {!submitting && <ArrowRight className="w-4 h-4" />}
          </button>
        </form>
      </div>
    </div>
  );
}
