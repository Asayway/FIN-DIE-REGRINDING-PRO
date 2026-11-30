import React, { useEffect, useRef, useState, useCallback } from 'react';
import { ChevronLeft, ChevronRight, MoveHorizontal } from 'lucide-react';

export interface TableSectionTarget {
  id: string;
  label: string;
  thRef: React.RefObject<HTMLTableCellElement | null>;
}

interface TableHorizontalScrollToolbarProps {
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  tableRef: React.RefObject<HTMLTableElement | null>;
  sections: TableSectionTarget[];
  accentColor?: 'cyan' | 'emerald';
  isEn?: boolean;
}

export const TableHorizontalScrollToolbar: React.FC<TableHorizontalScrollToolbarProps> = ({
  scrollContainerRef,
  tableRef,
  sections,
  accentColor = 'cyan',
  isEn = false
}) => {
  const topScrollRef = useRef<HTMLDivElement>(null);
  const syncSourceRef = useRef<'top' | 'table' | null>(null);
  const syncRafRef = useRef<number | null>(null);

  const [contentWidth, setContentWidth] = useState<number>(0);
  const [hasHorizontalOverflow, setHasHorizontalOverflow] = useState<boolean>(false);
  const [canScrollLeft, setCanScrollLeft] = useState<boolean>(false);
  const [canScrollRight, setCanScrollRight] = useState<boolean>(false);
  const [activeSectionId, setActiveSectionId] = useState<string>(sections[0]?.id || '');

  const updateScrollIndicators = useCallback(() => {
    const container = scrollContainerRef.current;
    const table = tableRef.current;
    if (!container) return;

    const measuredTableWidth = table ? table.scrollWidth : container.scrollWidth;
    const targetWidth = Math.max(container.clientWidth, measuredTableWidth);
    setContentWidth(targetWidth);

    const maxScroll = Math.max(0, targetWidth - container.clientWidth);
    const currentLeft = container.scrollLeft;
    setHasHorizontalOverflow(maxScroll > 4);
    setCanScrollLeft(currentLeft > 4);
    setCanScrollRight(currentLeft < maxScroll - 4);

    if (sections.length > 0) {
      if (maxScroll > 4 && currentLeft >= maxScroll - 12) {
        setActiveSectionId(sections[sections.length - 1].id);
      } else {
        let matched = sections[0].id;
        for (const sec of sections) {
          const el = sec.thRef.current;
          if (el && el.offsetLeft <= currentLeft + 48) {
            matched = sec.id;
          }
        }
        setActiveSectionId(matched);
      }
    }
  }, [scrollContainerRef, tableRef, sections]);

  useEffect(() => {
    const container = scrollContainerRef.current;
    const table = tableRef.current;
    if (!container) return;

    updateScrollIndicators();

    const observer = new ResizeObserver(() => {
      updateScrollIndicators();
    });
    observer.observe(container);
    if (table) observer.observe(table);

    const handleContainerScroll = () => {
      if (syncSourceRef.current === 'top') return;
      syncSourceRef.current = 'table';
      if (topScrollRef.current) {
        topScrollRef.current.scrollLeft = container.scrollLeft;
      }
      updateScrollIndicators();
      if (syncRafRef.current) cancelAnimationFrame(syncRafRef.current);
      syncRafRef.current = requestAnimationFrame(() => {
        syncSourceRef.current = null;
      });
    };

    container.addEventListener('scroll', handleContainerScroll, { passive: true });
    return () => {
      observer.disconnect();
      container.removeEventListener('scroll', handleContainerScroll);
      if (syncRafRef.current) cancelAnimationFrame(syncRafRef.current);
    };
  }, [scrollContainerRef, tableRef, updateScrollIndicators]);

  const handleTopScroll = () => {
    const topEl = topScrollRef.current;
    const container = scrollContainerRef.current;
    if (!topEl || !container) return;
    if (syncSourceRef.current === 'table') return;

    syncSourceRef.current = 'top';
    container.scrollLeft = topEl.scrollLeft;
    updateScrollIndicators();
    if (syncRafRef.current) cancelAnimationFrame(syncRafRef.current);
    syncRafRef.current = requestAnimationFrame(() => {
      syncSourceRef.current = null;
    });
  };

  const handleStepScroll = (direction: 'left' | 'right') => {
    const container = scrollContainerRef.current;
    if (!container) return;
    const step = Math.max(280, Math.round(container.clientWidth * 0.45));
    container.scrollBy({
      left: direction === 'left' ? -step : step,
      behavior: 'smooth'
    });
  };

  const handleJumpToSection = (sec: TableSectionTarget) => {
    const container = scrollContainerRef.current;
    const targetEl = sec.thRef.current;
    if (!container || !targetEl) return;
    const maxScroll = Math.max(0, container.scrollWidth - container.clientWidth);
    const targetLeft = Math.min(maxScroll, Math.max(0, targetEl.offsetLeft - 4));
    container.scrollTo({
      left: targetLeft,
      behavior: 'smooth'
    });
    setActiveSectionId(sec.id);
  };

  const activeChipClass =
    accentColor === 'emerald'
      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/60 font-bold'
      : 'bg-cyan-500/20 text-cyan-300 border-cyan-400/60 font-bold';

  return (
    <div className="bg-[#141923] border-b border-white/15 select-none">
      {/* Row 1: Quick Arrow Navigation + Section Jump Chips */}
      <div className="px-2.5 py-1.5 flex items-center justify-between gap-2 border-b border-white/10">
        <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto scrollbar-none">
          <span className="text-[10.5px] font-mono text-slate-400 flex items-center gap-1 whitespace-nowrap shrink-0 mr-1">
            <MoveHorizontal className="w-3.5 h-3.5 text-slate-400" />
            <span className="hidden sm:inline">{isEn ? 'Columns:' : 'เลื่อนดูตาราง:'}</span>
          </span>

          {sections.map(sec => {
            const isActive = activeSectionId === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => handleJumpToSection(sec)}
                className={`px-2 py-0.5 rounded border text-[10.5px] font-mono transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  isActive
                    ? activeChipClass
                    : 'bg-[#1c2331] text-slate-300 border-white/10 hover:text-white hover:border-white/25'
                }`}
              >
                {sec.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => handleStepScroll('left')}
            disabled={!canScrollLeft}
            aria-label={isEn ? 'Scroll table left' : 'เลื่อนตารางไปทางซ้าย'}
            title={isEn ? 'Scroll left' : 'เลื่อนซ้าย'}
            className={`px-2 py-0.5 rounded border text-[11px] font-mono flex items-center gap-0.5 transition-colors whitespace-nowrap shrink-0 ${
              canScrollLeft
                ? 'bg-[#1e2636] hover:bg-[#283349] text-white border-white/20 cursor-pointer'
                : 'bg-[#12161f] text-slate-600 border-white/5 cursor-not-allowed'
            }`}
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span className="hidden md:inline">{isEn ? 'Left' : 'ซ้าย'}</span>
          </button>

          <button
            type="button"
            onClick={() => handleStepScroll('right')}
            disabled={!canScrollRight}
            aria-label={isEn ? 'Scroll table right' : 'เลื่อนตารางไปทางขวา'}
            title={isEn ? 'Scroll right' : 'เลื่อนขวา'}
            className={`px-2 py-0.5 rounded border text-[11px] font-mono flex items-center gap-0.5 transition-colors whitespace-nowrap shrink-0 ${
              canScrollRight
                ? 'bg-[#1e2636] hover:bg-[#283349] text-white border-white/20 cursor-pointer'
                : 'bg-[#12161f] text-slate-600 border-white/5 cursor-not-allowed'
            }`}
          >
            <span className="hidden md:inline">{isEn ? 'Right' : 'ขวา'}</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Row 2: Top Synchronized Horizontal Scrollbar Track */}
      <div
        ref={topScrollRef}
        onScroll={handleTopScroll}
        className={`w-full overflow-x-auto overflow-y-hidden top-sync-scrollbar ${
          hasHorizontalOverflow ? 'h-3.5' : 'h-2.5 opacity-60'
        }`}
        aria-label={isEn ? 'Top horizontal table scrollbar' : 'แถบเลื่อนแนวนอนด้านบนของตาราง'}
      >
        <div style={{ width: `${Math.max(contentWidth, 1)}px`, height: '1px' }} />
      </div>
    </div>
  );
};
