import { useEffect, useState, type FormEvent } from 'react';
import {
  Plus,
  Trash2,
  CalendarClock,
  CheckCircle2,
  Settings,
  X,
  ArrowRight,
} from 'lucide-react';
import { api } from '../lib/api';
import { formatExamCountdown, formatExamDateLabel } from '../lib/format';
import type { ExamRecord, ExamsResponse, UserSettings } from '../types';

interface UpcomingExamsViewProps {
  clockOffsetMs: number;
  onOpenSettings: () => void;
  onSettingsUpdated: (settings: UserSettings) => void;
  onToast: (msg: string) => void;
}

function defaultDateTimeValue(): string {
  const d = new Date(Date.now() + 3 * 86400000);
  d.setMinutes(0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export function UpcomingExamsView({
  clockOffsetMs,
  onOpenSettings,
  onSettingsUpdated,
  onToast,
}: UpcomingExamsViewProps) {
  const [data, setData] = useState<ExamsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [serverNow, setServerNow] = useState(() => Date.now() + clockOffsetMs);
  const [showForm, setShowForm] = useState(false);

  const [subject, setSubject] = useState('');
  const [dateTime, setDateTime] = useState(defaultDateTimeValue);
  const [maxMarks, setMaxMarks] = useState('100');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [marksDrafts, setMarksDrafts] = useState<Record<string, string>>({});

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.getExams();
      setData(res);
      onSettingsUpdated(res.settings);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not load exams.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  useEffect(() => {
    const id = window.setInterval(() => {
      setServerNow(Date.now() + clockOffsetMs);
    }, 1000);
    return () => window.clearInterval(id);
  }, [clockOffsetMs]);

  const handleAddExam = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const parsedMs = new Date(dateTime).getTime();
    if (!Number.isFinite(parsedMs)) {
      setFormError('Please select a valid exam date and time.');
      return;
    }
    setSaving(true);
    try {
      await api.createExam({
        subject: subject.trim(),
        examAtMs: parsedMs,
        notes: notes.trim(),
        maxMarks: Number(maxMarks) || 100,
      });
      setSubject('');
      setNotes('');
      setMaxMarks('100');
      setDateTime(defaultDateTimeValue());
      setShowForm(false);
      onToast('Exam added to your countdown!');
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not add exam.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (examId: string) => {
    try {
      await api.deleteExam(examId);
      onToast('Exam removed.');
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not remove exam.');
    }
  };

  const handleSaveMarks = async (exam: ExamRecord) => {
    const raw = marksDrafts[exam.id];
    const num = Number(raw);
    if (raw === undefined || raw.trim() === '' || !Number.isFinite(num)) {
      onToast('Enter your score before saving.');
      return;
    }
    try {
      await api.submitExamMarks(exam.id, {
        marksObtained: num,
        maxMarks: exam.maxMarks,
        action: 'save',
      });
      onToast(`Saved ${num}/${exam.maxMarks} for ${exam.subject}.`);
      setMarksDrafts((prev) => {
        const next = { ...prev };
        delete next[exam.id];
        return next;
      });
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Invalid marks.');
    }
  };

  const handleSkipMarks = async (examId: string) => {
    try {
      await api.submitExamMarks(examId, { action: 'skip' });
      onToast('Skipped marks check-in.');
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not update exam.');
    }
  };

  if (loading && !data) {
    return (
      <div className="max-w-[1200px] mx-auto px-5 lg:px-8 py-12 space-y-5">
        <div className="h-9 w-56 rounded-lg bg-white/[0.06] animate-pulse" />
        <div className="h-44 rounded-2xl bg-[#1A1C23] border border-white/[0.06] animate-pulse" />
      </div>
    );
  }

  if (data && !data.settings.examsEnabled) {
    return (
      <div className="max-w-[900px] mx-auto px-5 lg:px-8 py-20 text-center page-enter">
        <CalendarClock className="w-10 h-10 text-[#6E7489] mx-auto mb-4" />
        <h1 className="font-display text-2xl font-semibold text-[#F3F4F8]">
          Upcoming Exams is turned off
        </h1>
        <p className="text-sm text-[#A1A6B8] mt-2 max-w-md mx-auto">
          You disabled exam countdowns and marks reminders in your settings. You can turn them back on whenever finals roll around.
        </p>
        <button
          type="button"
          onClick={onOpenSettings}
          className="mt-6 px-5 py-2.5 rounded-xl bg-[#A78BFA] hover:bg-[#B9A2FB] text-[#131419] text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
        >
          <Settings className="w-4 h-4" />
          Open Settings
        </button>
      </div>
    );
  }

  // Filter live so any exam automatically vanishes the instant its countdown hits 0
  const liveUpcoming = (data?.upcoming || []).filter((e) => e.examAtMs > serverNow);
  const pendingMarks = data?.pendingMarks || [];
  const recentlyFinished = [
    ...(data?.recentlyFinished || []),
    ...(data?.upcoming || []).filter((e) => e.examAtMs <= serverNow),
  ];
  const completed = data?.completed || [];

  return (
    <div className="max-w-[1200px] mx-auto px-5 lg:px-8 py-10 lg:py-12 page-enter space-y-10">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-[#A78BFA]">Padi da Parama</p>
          <h1 className="font-display text-3xl lg:text-4xl font-semibold text-[#F3F4F8] tracking-tight mt-1">
            Upcoming exams
          </h1>
          <p className="text-sm text-[#A1A6B8] mt-1.5">
            Track your next exam with a daily countdown on your dashboard. It clears automatically once the exam passes.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onOpenSettings}
            className="px-3.5 py-2.5 rounded-xl bg-[#1A1C23] hover:bg-[#242731] border border-white/[0.08] text-xs font-medium text-[#D2D6E4] flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
            Settings
          </button>
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="px-4 py-2.5 rounded-xl bg-[#A78BFA] hover:bg-[#B9A2FB] text-[#131419] text-sm font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            {showForm ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
            {showForm ? 'Close' : 'Add exam'}
          </button>
        </div>
      </div>

      {/* Add Exam Form */}
      {showForm && (
        <form
          onSubmit={handleAddExam}
          className="rounded-2xl bg-[#1A1C23] border border-[#A78BFA]/30 p-6 lg:p-7 space-y-4 page-enter"
        >
          <h2 className="font-display text-lg font-semibold text-[#F3F4F8]">
            Add your next exam
          </h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs text-[#A1A6B8] mb-1.5">Subject or exam name</label>
              <input
                required
                minLength={2}
                maxLength={80}
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="e.g. Organic Chemistry Midterm"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#131419] border border-white/[0.08] text-sm text-[#F3F4F8] placeholder:text-[#5E6478] focus:outline-none focus:border-[#A78BFA]/70"
              />
            </div>

            <div>
              <label className="block text-xs text-[#A1A6B8] mb-1.5">Date & time</label>
              <input
                required
                type="datetime-local"
                value={dateTime}
                onChange={(e) => setDateTime(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#131419] border border-white/[0.08] text-sm text-[#F3F4F8] focus:outline-none focus:border-[#A78BFA]/70"
              />
            </div>

            <div>
              <label className="block text-xs text-[#A1A6B8] mb-1.5">Total marks</label>
              <input
                type="number"
                min={1}
                max={10000}
                value={maxMarks}
                onChange={(e) => setMaxMarks(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#131419] border border-white/[0.08] text-sm font-mono text-[#F3F4F8] tabular-nums focus:outline-none focus:border-[#A78BFA]/70"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-4">
              <label className="block text-xs text-[#A1A6B8] mb-1.5">Syllabus or quick note (optional)</label>
              <input
                maxLength={200}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Chapters 1–4, focus on practice problems"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#131419] border border-white/[0.08] text-sm text-[#F3F4F8] placeholder:text-[#5E6478] focus:outline-none focus:border-[#A78BFA]/70"
              />
            </div>
          </div>

          {formError && (
            <p className="text-xs text-[#F87171] bg-[#F87171]/10 border border-[#F87171]/25 rounded-lg px-3 py-2">
              {formError}
            </p>
          )}

          <div className="flex justify-end gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-4 py-2 rounded-xl text-sm text-[#A1A6B8] hover:text-[#F3F4F8] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 rounded-xl bg-[#A78BFA] hover:bg-[#B9A2FB] disabled:opacity-60 text-[#131419] text-sm font-semibold flex items-center gap-1.5 cursor-pointer"
            >
              <span>{saving ? 'Saving...' : 'Save exam'}</span>
              {!saving && <ArrowRight className="w-4 h-4" />}
            </button>
          </div>
        </form>
      )}

      {/* 2–3 Day Post-Exam Marks Check-In */}
      {pendingMarks.length > 0 && (
        <section className="rounded-2xl bg-[#1A1C23] border border-[#60A5FA]/35 p-6 space-y-4">
          <div>
            <p className="text-xs font-medium text-[#7DB8FC]">Marks check-in</p>
            <h2 className="font-display text-xl font-semibold text-[#F3F4F8] mt-0.5">
              How did your recent {pendingMarks.length === 1 ? 'exam' : 'exams'} go?
            </h2>
            <p className="text-xs text-[#83899E] mt-1">
              Log your score below or skip anytime. No pressure at all.
            </p>
          </div>

          <div className="divide-y divide-white/[0.07]">
            {pendingMarks.map((exam) => (
              <div
                key={exam.id}
                className="py-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div>
                  <p className="text-sm font-semibold text-[#F3F4F8]">{exam.subject}</p>
                  <p className="text-xs text-[#83899E] mt-0.5">
                    Finished {formatExamDateLabel(exam.examAtMs)} · Out of {exam.maxMarks}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <input
                    type="number"
                    min={0}
                    max={exam.maxMarks}
                    step="0.5"
                    value={marksDrafts[exam.id] ?? ''}
                    onChange={(e) =>
                      setMarksDrafts((prev) => ({ ...prev, [exam.id]: e.target.value }))
                    }
                    placeholder={`0–${exam.maxMarks}`}
                    className="w-24 px-3 py-2 rounded-lg bg-[#131419] border border-white/[0.1] text-sm font-mono text-[#F3F4F8] tabular-nums focus:outline-none focus:border-[#60A5FA]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleSaveMarks(exam)}
                    className="px-3.5 py-2 rounded-lg bg-[#60A5FA] hover:bg-[#7DB8FC] text-[#131419] text-xs font-semibold cursor-pointer"
                  >
                    Save marks
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSkipMarks(exam.id)}
                    className="px-2.5 py-2 rounded-lg text-xs text-[#83899E] hover:text-[#F3F4F8] cursor-pointer"
                  >
                    Skip
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Active Upcoming Exams Grid */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-semibold text-[#F3F4F8]">
            Countdown queue ({liveUpcoming.length})
          </h2>
        </div>

        {liveUpcoming.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/[0.12] bg-[#1A1C23]/40 p-12 text-center">
            <CalendarClock className="w-8 h-8 text-[#6E7489] mx-auto mb-3" />
            <p className="font-display text-lg text-[#F3F4F8]">No upcoming exams listed</p>
            <p className="text-sm text-[#83899E] mt-1">
              Add your next exam to see a live daily & hourly countdown on your dashboard.
            </p>
            <button
              type="button"
              onClick={() => setShowForm(true)}
              className="mt-5 px-4 py-2 rounded-xl bg-[#A78BFA] hover:bg-[#B9A2FB] text-[#131419] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add exam
            </button>
          </div>
        ) : (
          <div className="grid md:grid-cols-2 gap-4 lg:gap-5">
            {liveUpcoming.map((exam, idx) => {
              const cd = formatExamCountdown(exam.examAtMs, serverNow);
              const isNext = idx === 0;
              return (
                <div
                  key={exam.id}
                  className={`rounded-2xl bg-[#1A1C23] border p-6 flex flex-col justify-between gap-5 ${
                    isNext ? 'border-[#A78BFA]/40' : 'border-white/[0.08]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className={`text-xs font-medium ${isNext ? 'text-[#B9A2FB]' : 'text-[#83899E]'}`}>
                        {isNext ? 'Next up · Shown on dashboard' : formatExamDateLabel(exam.examAtMs)}
                      </p>
                      <h3 className="font-display text-xl font-semibold text-[#F3F4F8] mt-1 truncate">
                        {exam.subject}
                      </h3>
                      {isNext && (
                        <p className="text-xs text-[#83899E] mt-0.5">
                          {formatExamDateLabel(exam.examAtMs)}
                        </p>
                      )}
                      {exam.notes && (
                        <p className="text-sm text-[#A1A6B8] mt-2 line-clamp-2">{exam.notes}</p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleDelete(exam.id)}
                      aria-label={`Remove ${exam.subject}`}
                      className="p-2 text-[#6E7489] hover:text-[#FCA5A5] rounded-lg hover:bg-white/[0.05] transition-colors cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Live Days / Hours / Minutes Countdown */}
                  <div className="pt-4 border-t border-white/[0.06] flex items-end justify-between gap-4">
                    <div className="flex items-baseline gap-4 font-mono tabular-nums">
                      <div>
                        <span className="text-3xl font-semibold text-[#F3F4F8]">{cd.days}</span>
                        <span className="text-xs text-[#83899E] ml-1">d</span>
                      </div>
                      <div>
                        <span className="text-3xl font-semibold text-[#F3F4F8]">
                          {String(cd.hours).padStart(2, '0')}
                        </span>
                        <span className="text-xs text-[#83899E] ml-1">h</span>
                      </div>
                      <div>
                        <span className="text-2xl font-medium text-[#A1A6B8]">
                          {String(cd.minutes).padStart(2, '0')}
                        </span>
                        <span className="text-xs text-[#83899E] ml-1">m</span>
                      </div>
                    </div>
                    <span className="text-xs text-[#6E7489] tabular-nums">
                      Out of {exam.maxMarks}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Recently Finished (waiting for 2-day marks prompt) */}
      {recentlyFinished.length > 0 && (
        <section className="rounded-2xl bg-[#1A1C23] border border-white/[0.08] p-6">
          <h2 className="font-display text-base font-semibold text-[#F3F4F8] mb-3">
            Recently finished
          </h2>
          <div className="divide-y divide-white/[0.06]">
            {recentlyFinished.map((exam) => (
              <div key={exam.id} className="py-3 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-[#F3F4F8]">{exam.subject}</p>
                  <p className="text-xs text-[#83899E]">
                    Completed {formatExamDateLabel(exam.examAtMs)} · We'll ask for your marks in 2 days
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDelete(exam.id)}
                  className="text-xs text-[#6E7489] hover:text-[#FCA5A5] cursor-pointer"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Recorded Marks / Past Results */}
      {completed.length > 0 && (
        <section className="rounded-2xl bg-[#1A1C23] border border-white/[0.08] overflow-hidden">
          <div className="px-6 py-4 border-b border-white/[0.06] flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#A78BFA]" />
            <h2 className="font-display text-base font-semibold text-[#F3F4F8]">
              Recorded results
            </h2>
          </div>
          <div className="divide-y divide-white/[0.05]">
            {completed.map((exam) => {
              const pct =
                exam.marksObtained !== null && exam.maxMarks > 0
                  ? Math.round((exam.marksObtained / exam.maxMarks) * 100)
                  : 0;
              return (
                <div
                  key={exam.id}
                  className="px-6 py-3.5 flex items-center justify-between gap-4"
                >
                  <div>
                    <p className="text-sm font-medium text-[#F3F4F8]">{exam.subject}</p>
                    <p className="text-xs text-[#6E7489]">{formatExamDateLabel(exam.examAtMs)}</p>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <span className="text-sm font-semibold text-[#F3F4F8]">
                      {exam.marksObtained} / {exam.maxMarks}
                    </span>
                    <span className="text-xs text-[#A78BFA] ml-2.5">{pct}%</span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
