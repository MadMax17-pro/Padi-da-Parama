import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, CalendarClock } from 'lucide-react';
import { api } from '../lib/api';
import { formatDuration, formatHoursOnly } from '../lib/format';
import type { AnalysisResponse } from '../types';

interface AnalysisViewProps {
  onOpenExams: () => void;
}

function getCurrentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function shiftMonthKey(monthKey: string, delta: number): string {
  const [yStr, mStr] = monthKey.split('-');
  const d = new Date(Number(yStr), Number(mStr) - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function buildSmoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p2.x} ${p2.y}`;
  }
  return d;
}

export function AnalysisView({ onOpenExams }: AnalysisViewProps) {
  const currentMonthKey = useMemo(() => getCurrentMonthKey(), []);
  const [monthKey, setMonthKey] = useState(currentMonthKey);
  const [data, setData] = useState<AnalysisResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null);
  const [hoveredResultIdx, setHoveredResultIdx] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.getAnalysis(monthKey);
        if (active) {
          setData(res);
          setHoveredDayIdx(null);
          setHoveredResultIdx(null);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load analysis.');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [monthKey]);

  // SVG chart dimensions
  const W = 920;
  const H = 260;
  const PAD = { top: 20, right: 24, bottom: 36, left: 48 };
  const plotW = W - PAD.left - PAD.right;
  const plotH = H - PAD.top - PAD.bottom;

  // Chart 1: Daily Study Time in the Month
  const studyChart = useMemo(() => {
    const days = data?.dailyStudy || [];
    const maxHoursRaw = Math.max(1, ...days.map((d) => d.hours));
    const maxHours = Math.ceil(maxHoursRaw);
    const yTicks = [0, maxHours * 0.25, maxHours * 0.5, maxHours * 0.75, maxHours];
    const pts = days.map((d, i) => ({
      x: PAD.left + (days.length > 1 ? (i / (days.length - 1)) * plotW : plotW / 2),
      y: PAD.top + plotH - (d.hours / maxHours) * plotH,
      raw: d,
    }));
    const linePath = buildSmoothPath(pts);
    const areaPath =
      pts.length > 1
        ? `${linePath} L ${pts[pts.length - 1].x} ${PAD.top + plotH} L ${pts[0].x} ${
            PAD.top + plotH
          } Z`
        : '';
    return { pts, linePath, areaPath, maxHours, yTicks };
  }, [data, plotW, plotH]);

  // Chart 2: Exam Results (%)
  const resultsChart = useMemo(() => {
    const results = data?.results || [];
    const yTicks = [0, 25, 50, 75, 100];
    const pts = results.map((r, i) => ({
      x: PAD.left + (results.length > 1 ? (i / (results.length - 1)) * plotW : plotW / 2),
      y: PAD.top + plotH - (Math.min(100, Math.max(0, r.percentage)) / 100) * plotH,
      raw: r,
    }));
    const linePath = buildSmoothPath(pts);
    const areaPath =
      pts.length > 1
        ? `${linePath} L ${pts[pts.length - 1].x} ${PAD.top + plotH} L ${pts[0].x} ${
            PAD.top + plotH
          } Z`
        : '';
    return { pts, linePath, areaPath, yTicks };
  }, [data, plotW, plotH]);

  const activeDay = hoveredDayIdx !== null ? studyChart.pts[hoveredDayIdx] : null;
  const activeResult =
    hoveredResultIdx !== null ? resultsChart.pts[hoveredResultIdx] : null;

  return (
    <div className="max-w-[1200px] mx-auto px-5 lg:px-8 py-10 lg:py-12 page-enter space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <p className="text-sm font-medium text-[#A78BFA]">Padi da Parama</p>
          <h1 className="font-display text-3xl lg:text-4xl font-semibold text-[#F3F4F8] tracking-tight mt-1">
            Analysis
          </h1>
          <p className="text-sm text-[#A1A6B8] mt-1.5">
            Track your daily study rhythm across the month and watch your exam scores grow.
          </p>
        </div>

        {/* Month switcher */}
        <div className="flex items-center gap-1 p-1 rounded-xl bg-[#1A1C23] border border-white/[0.08] shrink-0 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setMonthKey((m) => shiftMonthKey(m, -1))}
            aria-label="Previous month"
            className="p-2 rounded-lg text-[#A1A6B8] hover:text-[#F3F4F8] hover:bg-white/[0.05] cursor-pointer"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="px-3 text-sm font-medium text-[#F3F4F8] min-w-[140px] text-center">
            {data?.monthLabel || monthKey}
          </span>
          <button
            type="button"
            disabled={monthKey >= currentMonthKey}
            onClick={() => setMonthKey((m) => shiftMonthKey(m, 1))}
            aria-label="Next month"
            className="p-2 rounded-lg text-[#A1A6B8] hover:text-[#F3F4F8] hover:bg-white/[0.05] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      </div>

      {error && (
        <p className="text-sm text-[#F87171] bg-[#F87171]/10 border border-[#F87171]/25 rounded-xl px-4 py-3">
          {error}
        </p>
      )}

      {/* Graph 1: Daily Study Time in the Month */}
      <section className="rounded-2xl bg-[#1A1C23] border border-white/[0.08] p-6 lg:p-7 space-y-5">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#F3F4F8]">
              Daily study time
            </h2>
            <p className="text-xs text-[#83899E] mt-0.5">
              Hours focused per day during {data?.monthLabel || monthKey}
            </p>
          </div>

          {data && (
            <div className="flex flex-wrap items-center gap-6 text-xs">
              <div>
                <span className="text-[#6E7489]">Month total</span>
                <p className="font-mono text-base font-semibold text-[#F3F4F8] tabular-nums mt-0.5">
                  {formatHoursOnly(data.summary.totalMonthMs)}
                </p>
              </div>
              <div>
                <span className="text-[#6E7489]">Daily avg</span>
                <p className="font-mono text-base font-semibold text-[#F3F4F8] tabular-nums mt-0.5">
                  {formatDuration(data.summary.avgDailyMs)}
                </p>
              </div>
              <div>
                <span className="text-[#6E7489]">Best day</span>
                <p className="font-mono text-base font-semibold text-[#B9A2FB] tabular-nums mt-0.5">
                  {data.summary.bestDayLabel
                    ? `${data.summary.bestDayLabel} · ${formatDuration(data.summary.bestDayMs)}`
                    : '—'}
                </p>
              </div>
            </div>
          )}
        </div>

        {loading && !data ? (
          <div className="h-[260px] rounded-xl bg-white/[0.03] animate-pulse" />
        ) : (
          <div className="relative w-full overflow-x-auto">
            {/* Interactive hover readout */}
            <div className="h-6 mb-1 flex items-center justify-end text-xs font-mono tabular-nums">
              {activeDay ? (
                <span className="text-[#D4C5FF]">
                  {activeDay.raw.label}: {formatDuration(activeDay.raw.ms)} ({activeDay.raw.sessions}{' '}
                  {activeDay.raw.sessions === 1 ? 'session' : 'sessions'})
                </span>
              ) : (
                <span className="text-[#6E7489] font-sans">Hover over any day to inspect</span>
              )}
            </div>

            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="w-full min-w-[540px] h-auto select-none"
              role="img"
              aria-label="Daily study time line graph for the selected month"
            >
              <defs>
                <linearGradient id="studyAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#A78BFA" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#A78BFA" stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {/* Y-axis horizontal gridlines */}
              {studyChart.yTicks.map((tick) => {
                const y = PAD.top + plotH - (tick / studyChart.maxHours) * plotH;
                return (
                  <g key={tick}>
                    <line
                      x1={PAD.left}
                      y1={y}
                      x2={W - PAD.right}
                      y2={y}
                      stroke="rgba(255,255,255,0.06)"
                      strokeDasharray={tick === 0 ? undefined : '4 4'}
                    />
                    <text
                      x={PAD.left - 10}
                      y={y + 4}
                      textAnchor="end"
                      className="fill-[#6E7489] text-[11px]"
                      style={{ fontFamily: 'JetBrains Mono, monospace' }}
                    >
                      {Number.isInteger(tick) ? `${tick}h` : `${tick.toFixed(1)}h`}
                    </text>
                  </g>
                );
              })}

              {/* Area fill + Smooth Line */}
              {studyChart.areaPath && (
                <path d={studyChart.areaPath} fill="url(#studyAreaGrad)" />
              )}
              {studyChart.linePath && (
                <path
                  d={studyChart.linePath}
                  fill="none"
                  stroke="#A78BFA"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Hover crosshair */}
              {activeDay && (
                <line
                  x1={activeDay.x}
                  y1={PAD.top}
                  x2={activeDay.x}
                  y2={PAD.top + plotH}
                  stroke="rgba(167,139,250,0.4)"
                  strokeDasharray="3 3"
                />
              )}

              {/* Interactive day points & X-axis labels */}
              {studyChart.pts.map((pt, i) => {
                const showTick =
                  pt.raw.day === 1 ||
                  pt.raw.day % 5 === 0 ||
                  i === studyChart.pts.length - 1;
                const isHovered = hoveredDayIdx === i;
                return (
                  <g
                    key={pt.raw.dateKey}
                    onMouseEnter={() => setHoveredDayIdx(i)}
                    onMouseLeave={() => setHoveredDayIdx(null)}
                    className="cursor-pointer"
                  >
                    {/* Invisible wider hover target */}
                    <rect
                      x={pt.x - plotW / Math.max(1, studyChart.pts.length) / 2}
                      y={PAD.top}
                      width={plotW / Math.max(1, studyChart.pts.length)}
                      height={plotH}
                      fill="transparent"
                    />
                    {(pt.raw.ms > 0 || isHovered) && (
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={isHovered ? 5.5 : 3}
                        fill={isHovered ? '#F3F4F8' : '#A78BFA'}
                        stroke="#1A1C23"
                        strokeWidth={isHovered ? 2.5 : 1.5}
                      />
                    )}
                    {showTick && (
                      <text
                        x={pt.x}
                        y={H - 12}
                        textAnchor="middle"
                        className="fill-[#6E7489] text-[11px]"
                        style={{ fontFamily: 'JetBrains Mono, monospace' }}
                      >
                        {pt.raw.day}
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
        )}
      </section>

      {/* Graph 2: Exam Results (%) */}
      <section className="rounded-2xl bg-[#1A1C23] border border-white/[0.08] p-6 lg:p-7 space-y-5">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#F3F4F8]">
              Exam results
            </h2>
            <p className="text-xs text-[#83899E] mt-0.5">
              Your logged scores plotted as percentages over time
            </p>
          </div>

          {data && data.summary.totalExamsLogged > 0 && (
            <div className="flex flex-wrap items-center gap-6 text-xs">
              <div>
                <span className="text-[#6E7489]">Average</span>
                <p className="font-mono text-base font-semibold text-[#F3F4F8] tabular-nums mt-0.5">
                  {data.summary.avgScorePct}%
                </p>
              </div>
              <div>
                <span className="text-[#6E7489]">Highest</span>
                <p className="font-mono text-base font-semibold text-[#7DB8FC] tabular-nums mt-0.5">
                  {data.summary.bestScorePct}%
                </p>
              </div>
              <div>
                <span className="text-[#6E7489]">Exams logged</span>
                <p className="font-mono text-base font-semibold text-[#F3F4F8] tabular-nums mt-0.5">
                  {data.summary.totalExamsLogged}
                </p>
              </div>
            </div>
          )}
        </div>

        {loading && !data ? (
          <div className="h-[260px] rounded-xl bg-white/[0.03] animate-pulse" />
        ) : data && data.results.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/[0.1] py-14 px-6 text-center">
            <CalendarClock className="w-8 h-8 text-[#6E7489] mx-auto mb-3" />
            <p className="font-display text-base text-[#F3F4F8]">No exam scores logged yet</p>
            <p className="text-xs text-[#83899E] mt-1 max-w-sm mx-auto">
              After your upcoming exams finish and you enter your marks, your progress graph will appear here.
            </p>
            <button
              type="button"
              onClick={onOpenExams}
              className="mt-4 px-4 py-2 rounded-xl bg-[#60A5FA] hover:bg-[#7DB8FC] text-[#131419] text-xs font-semibold cursor-pointer"
            >
              Go to Upcoming Exams
            </button>
          </div>
        ) : (
          <div className="relative w-full overflow-x-auto">
            {/* Hover readout */}
            <div className="h-6 mb-1 flex items-center justify-end text-xs font-mono tabular-nums">
              {activeResult ? (
                <span className="text-[#7DB8FC]">
                  {activeResult.raw.subject} ({activeResult.raw.dateLabel}):{' '}
                  {activeResult.raw.marksObtained}/{activeResult.raw.maxMarks} ·{' '}
                  {activeResult.raw.percentage}%
                </span>
              ) : (
                <span className="text-[#6E7489] font-sans">Hover over any exam dot to inspect</span>
              )}
            </div>

            <svg
              viewBox={`0 0 ${W} ${H}`}
              className="w-full min-w-[540px] h-auto select-none"
              role="img"
              aria-label="Exam results percentage line graph"
            >
              <defs>
                <linearGradient id="resultsAreaGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#60A5FA" stopOpacity="0.26" />
                  <stop offset="100%" stopColor="#60A5FA" stopOpacity="0.01" />
                </linearGradient>
              </defs>

              {/* Y-axis percentage gridlines (0% - 100%) */}
              {resultsChart.yTicks.map((tick) => {
                const y = PAD.top + plotH - (tick / 100) * plotH;
                return (
                  <g key={tick}>
                    <line
                      x1={PAD.left}
                      y1={y}
                      x2={W - PAD.right}
                      y2={y}
                      stroke="rgba(255,255,255,0.06)"
                      strokeDasharray={tick === 0 ? undefined : '4 4'}
                    />
                    <text
                      x={PAD.left - 10}
                      y={y + 4}
                      textAnchor="end"
                      className="fill-[#6E7489] text-[11px]"
                      style={{ fontFamily: 'JetBrains Mono, monospace' }}
                    >
                      {tick}%
                    </text>
                  </g>
                );
              })}

              {resultsChart.areaPath && (
                <path d={resultsChart.areaPath} fill="url(#resultsAreaGrad)" />
              )}
              {resultsChart.linePath && (
                <path
                  d={resultsChart.linePath}
                  fill="none"
                  stroke="#60A5FA"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {activeResult && (
                <line
                  x1={activeResult.x}
                  y1={PAD.top}
                  x2={activeResult.x}
                  y2={PAD.top + plotH}
                  stroke="rgba(96,165,250,0.4)"
                  strokeDasharray="3 3"
                />
              )}

              {resultsChart.pts.map((pt, i) => {
                const isHovered = hoveredResultIdx === i;
                const shortLabel =
                  pt.raw.subject.length > 16
                    ? `${pt.raw.subject.slice(0, 15)}…`
                    : pt.raw.subject;
                return (
                  <g
                    key={pt.raw.id}
                    onMouseEnter={() => setHoveredResultIdx(i)}
                    onMouseLeave={() => setHoveredResultIdx(null)}
                    className="cursor-pointer"
                  >
                    <circle cx={pt.x} cy={pt.y} r="18" fill="transparent" />
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isHovered ? 6.5 : 4.5}
                      fill={isHovered ? '#F3F4F8' : '#60A5FA'}
                      stroke="#1A1C23"
                      strokeWidth="2.5"
                    />
                    <text
                      x={pt.x}
                      y={pt.y - 12}
                      textAnchor="middle"
                      className="fill-[#D2D6E4] text-[11px] font-semibold"
                      style={{ fontFamily: 'JetBrains Mono, monospace' }}
                    >
                      {pt.raw.percentage}%
                    </text>
                    <text
                      x={pt.x}
                      y={H - 12}
                      textAnchor="middle"
                      className="fill-[#83899E] text-[11px]"
                    >
                      {shortLabel}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        )}
      </section>
    </div>
  );
}
