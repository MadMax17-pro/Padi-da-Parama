import { useEffect, useState } from 'react';
import { CalendarClock, MessageSquareHeart, ArrowLeft } from 'lucide-react';
import { api } from '../lib/api';
import type { UserSettings } from '../types';

interface SettingsViewProps {
  onBack: () => void;
  onSettingsUpdated: (settings: UserSettings) => void;
  onToast: (msg: string) => void;
}

export function SettingsView({
  onBack,
  onSettingsUpdated,
  onToast,
}: SettingsViewProps) {
  const [settings, setSettings] = useState<UserSettings>({
    examsEnabled: true,
    examMarksPromptEnabled: true,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await api.getSettings();
        if (active) setSettings(res.settings);
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const toggleSetting = async (key: keyof UserSettings) => {
    const next: UserSettings = {
      ...settings,
      [key]: !settings[key],
    };
    setSettings(next);
    setSaving(true);
    try {
      const res = await api.updateSettings({ [key]: next[key] });
      setSettings(res.settings);
      onSettingsUpdated(res.settings);
      onToast(
        key === 'examsEnabled'
          ? res.settings.examsEnabled
            ? 'Upcoming Exams enabled.'
            : 'Upcoming Exams hidden from nav and dashboard.'
          : res.settings.examMarksPromptEnabled
          ? 'Post-exam marks check-in enabled.'
          : 'Post-exam marks check-in turned off.'
      );
    } catch (err) {
      setSettings(settings);
      onToast(err instanceof Error ? err.message : 'Could not save settings.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-[780px] mx-auto px-5 lg:px-8 py-10 lg:py-12 page-enter space-y-8">
      <button
        type="button"
        onClick={onBack}
        className="text-sm text-[#83899E] hover:text-[#F3F4F8] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        Back
      </button>

      <div>
        <p className="text-sm font-medium text-[#A78BFA]">Padi da Parama</p>
        <h1 className="font-display text-3xl font-semibold text-[#F3F4F8] tracking-tight mt-1">
          Settings
        </h1>
        <p className="text-sm text-[#A1A6B8] mt-1.5">
          Customize which reminders and optional features show up for you.
        </p>
      </div>

      {loading ? (
        <div className="h-44 rounded-2xl bg-[#1A1C23] border border-white/[0.06] animate-pulse" />
      ) : (
        <section className="rounded-2xl bg-[#1A1C23] border border-white/[0.08] divide-y divide-white/[0.07]">
          {/* Upcoming Exams toggle */}
          <div className="p-6 flex items-start justify-between gap-6">
            <div className="flex items-start gap-3.5">
              <CalendarClock className="w-5 h-5 text-[#A78BFA] shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-[#F3F4F8]">
                  Upcoming Exams tracker
                </h2>
                <p className="text-sm text-[#83899E] mt-1 leading-relaxed">
                  Show the Upcoming Exams column in the navigation bar and display your next exam's live daily & hourly countdown reminder on the dashboard.
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={settings.examsEnabled}
              disabled={saving}
              onClick={() => void toggleSetting('examsEnabled')}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                settings.examsEnabled ? 'bg-[#A78BFA]' : 'bg-white/[0.12]'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-[#131419] transition-transform ${
                  settings.examsEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          {/* Post-exam marks check-in toggle */}
          <div
            className={`p-6 flex items-start justify-between gap-6 transition-opacity ${
              !settings.examsEnabled ? 'opacity-50 pointer-events-none' : ''
            }`}
          >
            <div className="flex items-start gap-3.5">
              <MessageSquareHeart className="w-5 h-5 text-[#60A5FA] shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-[#F3F4F8]">
                  Post-exam marks check-in
                </h2>
                <p className="text-sm text-[#83899E] mt-1 leading-relaxed">
                  Two days after an exam finishes, gently ask if you want to log your marks so you can look back on your results.
                </p>
              </div>
            </div>

            <button
              type="button"
              role="switch"
              aria-checked={settings.examMarksPromptEnabled}
              disabled={saving || !settings.examsEnabled}
              onClick={() => void toggleSetting('examMarksPromptEnabled')}
              className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors cursor-pointer ${
                settings.examMarksPromptEnabled ? 'bg-[#60A5FA]' : 'bg-white/[0.12]'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-[#131419] transition-transform ${
                  settings.examMarksPromptEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
