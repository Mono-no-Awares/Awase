import React, { useEffect, useMemo, useRef, useState } from "react";
import type { AppLanguage, Track } from "../types";
import type { CoverPalette } from "../lib/colorExtract";
import { TRANSLATIONS } from "../lib/i18n";
import { formatDuration, SOURCE_META } from "../lib/sources";
import { CoverArt } from "./CoverArt";
import { IconPlay, IconQueue, IconWinClose, SourceIcon } from "./AwaseIcons";

interface QueueDrawerProps {
  open: boolean;
  language: AppLanguage;
  queue: Track[];
  currentIndex: number;
  shuffle?: boolean;
  coverPalette: CoverPalette;
  onClose: () => void;
  onSelectIndex: (index: number) => void;
  onRemoveIndex: (index: number) => void;
  onReorderIndex?: (fromIndex: number, toIndex: number) => void;
  onClearUpcoming: () => void;
}

export const QueueDrawer: React.FC<QueueDrawerProps> = React.memo(({
  open,
  language,
  queue,
  currentIndex,
  shuffle = false,
  coverPalette,
  onClose,
  onSelectIndex,
  onRemoveIndex,
  onReorderIndex,
  onClearUpcoming,
}) => {
  const t = TRANSLATIONS[language];
  const [confirmClear, setConfirmClear] = useState(false);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dropIdx, setDropIdx] = useState<number | null>(null);
  const [renderBody, setRenderBody] = useState(open);
  const [winRange, setWinRange] = useState<{ start: number; end: number }>({ start: 0, end: 30 });
  const listRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{ from: number | null; to: number | null }>({ from: null, to: null });
  const ROW_H = 56;

  useEffect(() => {
    if (open) {
      setRenderBody(true);
      return;
    }
    const id = window.setTimeout(() => setRenderBody(false), 360);
    return () => window.clearTimeout(id);
  }, [open]);

  useEffect(() => {
    if (dragIdx === null) return;
    const onMove = (e: PointerEvent) => {
      const container = listRef.current;
      if (!container) return;
      const rows = container.querySelectorAll<HTMLElement>("[data-queue-idx]");
      let bestIdx: number | null = null;
      for (const row of rows) {
        const rect = row.getBoundingClientRect();
        if (e.clientY >= rect.top && e.clientY <= rect.bottom) {
          const val = Number(row.dataset.queueIdx);
          if (!Number.isNaN(val)) bestIdx = val;
          break;
        }
      }
      if (bestIdx !== null && bestIdx !== dragStateRef.current.to) {
        dragStateRef.current.to = bestIdx;
        setDropIdx(bestIdx);
      }
    };
    const onUp = () => {
      const { from, to } = dragStateRef.current;
      if (onReorderIndex && from !== null && to !== null && from !== to) {
        onReorderIndex(from, to);
      }
      dragStateRef.current = { from: null, to: null };
      setDragIdx(null);
      setDropIdx(null);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
  }, [dragIdx, onReorderIndex]);

  useEffect(() => {
    if (!confirmClear) return;
    const id = window.setTimeout(() => setConfirmClear(false), 3000);
    return () => window.clearTimeout(id);
  }, [confirmClear]);

  const currentItem = currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null;
  const upcomingItems = useMemo(() => {
    if (!renderBody) return [];
    const indexed = queue.map((track, idx) => ({ track, idx }));
    if (shuffle) {
      return indexed.filter((item) => item.idx !== currentIndex);
    }
    return currentIndex >= 0 && currentIndex < queue.length
      ? [...indexed.slice(currentIndex + 1), ...indexed.slice(0, currentIndex)]
      : indexed;
  }, [queue, currentIndex, shuffle, renderBody]);

  const virtualize = upcomingItems.length > 40;

  useEffect(() => {
    if (!renderBody || !virtualize) {
      setWinRange({ start: 0, end: upcomingItems.length });
      return;
    }
    const scrollEl = scrollRef.current;
    const listEl = listRef.current;
    if (!scrollEl || !listEl) return;

    let raf = 0;
    const recalc = () => {
      raf = 0;
      const listRect = listEl.getBoundingClientRect();
      const scrollRect = scrollEl.getBoundingClientRect();
      const relTop = Math.max(0, scrollRect.top - listRect.top);
      const viewH = scrollEl.clientHeight || 600;
      const start = Math.max(0, Math.floor(relTop / ROW_H) - 8);
      const end = Math.min(upcomingItems.length, Math.ceil((relTop + viewH) / ROW_H) + 10);
      setWinRange((prev) => (prev.start === start && prev.end === end ? prev : { start, end }));
    };

    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(recalc);
    };

    recalc();
    scrollEl.addEventListener("scroll", onScroll, { passive: true });
    const ro = new ResizeObserver(onScroll);
    ro.observe(scrollEl);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      scrollEl.removeEventListener("scroll", onScroll);
    };
  }, [renderBody, virtualize, upcomingItems.length]);

  const startIdx = virtualize ? winRange.start : 0;
  const endIdx = virtualize ? Math.min(upcomingItems.length, winRange.end) : upcomingItems.length;
  const padTop = virtualize ? startIdx * ROW_H : 0;
  const padBottom = virtualize ? Math.max(0, (upcomingItems.length - endIdx) * ROW_H) : 0;

  return (
    <aside
      className={`shrink-0 border-l awase-chrome awase-queue flex flex-col overflow-hidden transition-[width,opacity,transform] duration-350 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        open
          ? "w-[310px] opacity-100 translate-x-0"
          : "w-0 opacity-0 translate-x-4 border-l-0 pointer-events-none"
      }`}
    >
      <div className="w-[310px] h-full flex flex-col relative">
        <div className="relative z-10 px-4 py-3.5 border-b border-white/[0.07] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-white/[0.07] border border-white/[0.1] flex items-center justify-center text-white">
              <IconQueue size={18} />
            </div>
            <div>
              <div className="text-sm font-semibold text-white leading-tight">
                {t.queueTitle}
              </div>
              <div className="text-[11px] text-slate-400 tabular-nums">
                {queue.length} {t.tracksCount}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={language === "ru" ? "Закрыть очередь" : "Close queue"}
            className="w-8 h-8 rounded-xl flex items-center justify-center text-slate-300 hover:text-white hover:bg-white/[0.09] transition-all active:scale-95 cursor-pointer"
          >
            <IconWinClose size={12} />
          </button>
        </div>

        <div
          ref={scrollRef}
          className="relative z-10 flex-1 overflow-y-auto awase-scroll p-3 pb-6 space-y-4"
          style={{
            WebkitMaskImage: "linear-gradient(to bottom, black 0%, black 92%, transparent 100%)",
            maskImage: "linear-gradient(to bottom, black 0%, black 92%, transparent 100%)",
          }}
        >
          {!renderBody ? null : queue.length === 0 ? (
            <div className="p-8 text-center flex flex-col items-center gap-2.5">
              <div className="w-11 h-11 rounded-2xl bg-white/[0.05] border border-white/[0.08] flex items-center justify-center text-slate-400">
                <IconQueue size={20} />
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">{t.emptyQueue}</p>
            </div>
          ) : (
            <>
              {currentItem && (
                <div className="space-y-2">
                  <div className="px-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                    {t.nowPlayingQueue}
                  </div>
                  <div
                    onClick={() => onSelectIndex(currentIndex)}
                    className="group relative flex items-center gap-3 p-2.5 rounded-2xl border border-white/[0.12] bg-white/[0.06] cursor-pointer overflow-hidden transition-all duration-200 hover:bg-white/[0.09]"
                    style={{
                      boxShadow: `0 10px 28px -12px ${coverPalette.glow}`,
                    }}
                  >
                    <div className="relative w-11 h-11 rounded-xl overflow-hidden bg-[#101217] border border-white/[0.1] shrink-0 flex items-center justify-center">
                      <CoverArt
                        url={currentItem.coverUrl}
                        alt={currentItem.title}
                        compact
                        fallback={<SourceIcon source={SOURCE_META[currentItem.source].id} size={20} />}
                      />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-white truncate">
                        {currentItem.title}
                      </div>
                      <div className="text-[11px] text-slate-300 truncate mt-0.5">
                        {currentItem.artist}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 pr-1">
                      <span
                        className="w-2 h-2 rounded-full animate-[awasePulseOrb_1.6s_ease-in-out_infinite]"
                        style={{
                          backgroundColor: coverPalette.primary,
                          boxShadow: `0 0 10px ${coverPalette.primary}`,
                        }}
                      />
                    </div>
                  </div>
                </div>
              )}

              {upcomingItems.length > 0 && (
                <div className="space-y-1.5">
                  <div className="px-1 flex items-center justify-between">
                    <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                      {t.upNext} ({upcomingItems.length})
                    </span>
                    {queue.length > 1 && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!confirmClear) {
                            setConfirmClear(true);
                          } else {
                            setConfirmClear(false);
                            onClearUpcoming();
                          }
                        }}
                        className={`text-[11px] font-medium transition-colors cursor-pointer ${
                          confirmClear
                            ? "text-rose-300"
                            : "text-slate-400 hover:text-white"
                        }`}
                      >
                        {confirmClear ? t.confirmClear : language === "ru" ? "Очистить" : "Clear"}
                      </button>
                    )}
                  </div>
                  <div ref={listRef}>
                    {padTop > 0 && <div style={{ height: padTop }} aria-hidden="true" />}
                    {upcomingItems.slice(startIdx, endIdx).map(({ track, idx }) => {
                      const meta = SOURCE_META[track.source];
                      const isDragOver = dropIdx === idx && dragIdx !== idx;
                      const isDragging = dragIdx === idx;
                      return (
                        <div
                          key={`${track.id}-${idx}`}
                          data-queue-idx={idx}
                          style={virtualize ? { height: ROW_H } : undefined}
                          onClick={() => {
                            if (dragIdx === null) onSelectIndex(idx);
                          }}
                          className={`group flex items-center gap-2 px-2 py-1.5 rounded-xl text-xs border transition-all duration-200 cursor-pointer select-none ${
                            isDragging
                              ? "opacity-50 border-white/[0.18] bg-white/[0.08]"
                              : isDragOver
                                ? "border-cyanpulse/60 bg-white/[0.08]"
                                : "border-transparent hover:border-white/[0.08] hover:bg-white/[0.05]"
                          }`}
                        >
                          {onReorderIndex && (
                            <span
                              className="w-4 h-6 shrink-0 flex items-center justify-center text-slate-500 hover:text-white opacity-0 group-hover:opacity-100 transition-opacity cursor-grab active:cursor-grabbing touch-none"
                              onClick={(e) => e.stopPropagation()}
                              onPointerDown={(e) => {
                                e.stopPropagation();
                                e.preventDefault();
                                dragStateRef.current = { from: idx, to: idx };
                                setDragIdx(idx);
                                setDropIdx(idx);
                              }}
                            >
                              <svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor">
                                <circle cx="3" cy="3" r="1" />
                                <circle cx="7" cy="3" r="1" />
                                <circle cx="3" cy="7" r="1" />
                                <circle cx="7" cy="7" r="1" />
                                <circle cx="3" cy="11" r="1" />
                                <circle cx="7" cy="11" r="1" />
                              </svg>
                            </span>
                          )}

                          <div className="relative w-9 h-9 rounded-lg overflow-hidden bg-[#101217] border border-white/[0.06] shrink-0 flex items-center justify-center">
                            <CoverArt
                              url={track.coverUrl}
                              alt={track.title}
                              compact
                              fallback={<SourceIcon source={meta.id} size={18} />}
                            />
                            <div data-surface="dark" className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 flex items-center justify-center text-white transition-opacity">
                              <IconPlay size={13} />
                            </div>
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="font-medium text-slate-100 group-hover:text-white truncate transition-colors">
                              {track.title}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
                              {track.artist}
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            <span className="text-[11px] text-slate-400 tabular-nums group-hover:hidden">
                              {formatDuration(track.durationMs)}
                            </span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onRemoveIndex(idx);
                              }}
                              aria-label={language === "ru" ? "Убрать из очереди" : "Remove from queue"}
                              className="hidden group-hover:flex w-7 h-7 rounded-lg items-center justify-center text-slate-400 hover:text-rose-400 hover:bg-rose-500/15 transition-colors cursor-pointer"
                            >
                              <IconWinClose size={10} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                    {padBottom > 0 && <div style={{ height: padBottom }} aria-hidden="true" />}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </aside>
  );
});
