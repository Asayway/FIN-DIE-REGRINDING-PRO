import React from 'react';
import { Calculator, AlertTriangle } from 'lucide-react';

export interface CostEquationCardProps {
  isEnglish: boolean;
  /** Whether a part is currently selected (shows '—' placeholders when false) */
  isPartSelected?: boolean;
  /** Total quantity of pieces for this job */
  quantity: number;
  /** Unit purchase price in THB (used to detect unset master price) */
  unitNewPriceThb: number;
  /** Total new purchase equivalent cost in THB (unit * qty) */
  totalNewPriceThb: number;
  /** Total new purchase equivalent cost in USD (optional) */
  totalNewPriceUsd?: number;
  /** Total true regrind cost in THB */
  totalGrindCostThb: number;
  /** Net saving in THB (new - grind; negative = loss) */
  netSavingThb: number;
  /** Saving percentage (e.g. 49 or 93.07) */
  savingPct: number;
  /** Scrap / Non-regrindable mode */
  isScrapMode?: boolean;
  /** ISO/MRO Scrap valuation fields (optional) */
  scrapClassification?: 'NORMAL_EOL' | 'PREMATURE_SCRAP';
  remainingLifePctBeforeScrap?: number;
  utilizedValueThb?: number;
  prematureScrapLossThb?: number;
}

const formatThb = (val: number): string => {
  const rounded = Number(val.toFixed(2));
  return rounded.toLocaleString(undefined, {
    minimumFractionDigits: Number.isInteger(rounded) ? 0 : 2,
    maximumFractionDigits: 2
  });
};

export const CostEquationCard: React.FC<CostEquationCardProps> = ({
  isEnglish,
  isPartSelected = true,
  quantity,
  unitNewPriceThb,
  totalNewPriceThb,
  totalNewPriceUsd = 0,
  totalGrindCostThb,
  netSavingThb,
  savingPct,
  isScrapMode = false,
  scrapClassification,
  remainingLifePctBeforeScrap,
  utilizedValueThb,
  prematureScrapLossThb = 0
}) => {
  const safeQty = Math.max(1, quantity || 1);
  const hasPrice = isPartSelected && (unitNewPriceThb > 0 || totalNewPriceThb > 0);
  const isLoss = hasPrice && !isScrapMode && netSavingThb < 0;

  if (isScrapMode) {
    const isPremature = scrapClassification === 'PREMATURE_SCRAP' || prematureScrapLossThb > 0;
    const computedUtilized =
      utilizedValueThb !== undefined
        ? Math.max(0, utilizedValueThb)
        : Math.max(0, totalNewPriceThb - prematureScrapLossThb);
    const remainingPct = isPremature
      ? Math.max(0, Math.min(100, remainingLifePctBeforeScrap ?? (totalNewPriceThb > 0 ? Number(((prematureScrapLossThb / totalNewPriceThb) * 100).toFixed(1)) : 0)))
      : 0;
    const utilizedPct = Number(Math.max(0, Math.min(100, 100 - remainingPct)).toFixed(1));

    return (
      <div
        className={`rounded-xl border p-3 space-y-2.5 ${
          isPremature
            ? 'bg-rose-950/25 border-rose-500/45'
            : 'bg-slate-900/75 border-amber-500/35'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-white/10">
          <span className="text-xs font-bold text-rose-200 flex items-center gap-1.5">
            <AlertTriangle className={`w-3.5 h-3.5 shrink-0 ${isPremature ? 'text-rose-400' : 'text-amber-400'}`} />
            <span>{isEnglish ? 'Scrap Cost Breakdown' : 'สรุปมูลค่าคัดทิ้ง & ซื้อใหม่ทดแทน'}</span>
          </span>
          <div className="flex items-center gap-1.5 flex-wrap">
            <span
              className={`text-[10.5px] font-bold px-2 py-0.5 rounded border whitespace-nowrap shrink-0 ${
                isPremature
                  ? 'bg-rose-500/25 text-rose-200 border-rose-500/45'
                  : 'bg-amber-500/20 text-amber-200 border-amber-500/35'
              }`}
            >
              {isPremature
                ? (isEnglish ? 'Premature Scrap' : 'ทิ้งก่อนครบอายุ')
                : (isEnglish ? 'Normal EOL' : 'หมดอายุตามรอบปกติ')}
            </span>
            <span className="text-[10.5px] font-mono tabular-nums font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-300 border border-white/10 whitespace-nowrap shrink-0">
              {isEnglish ? 'Saved 0%' : 'ประหยัด 0%'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-[1fr_auto_1fr_auto_1fr] items-start gap-1.5 sm:gap-2">
          {/* 1. Replacement Budget */}
          <div className="min-w-0">
            <span className="block text-[10.5px] font-medium text-slate-400 whitespace-nowrap truncate">
              {isEnglish ? `Replacement (${safeQty})` : `งบซื้อใหม่ (${safeQty} ชิ้น)`}
            </span>
            {hasPrice ? (
              <>
                <span className="block text-sm sm:text-[15px] font-black font-mono tabular-nums text-amber-300 mt-0.5">
                  ฿{formatThb(totalNewPriceThb)}
                </span>
                {totalNewPriceUsd > 0 && (
                  <span className="block text-[10px] font-mono tabular-nums text-slate-400">
                    ≈ ${totalNewPriceUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                )}
              </>
            ) : (
              <span className="block text-xs font-bold text-amber-300/90 mt-0.5">
                {isEnglish ? 'Price unset' : 'ยังไม่ระบุราคา'}
              </span>
            )}
          </div>

          <span className="text-slate-500 font-black text-base font-mono pt-4 select-none leading-none">−</span>

          {/* 2. Utilized Value */}
          <div className="min-w-0">
            <span className="block text-[10.5px] font-medium text-slate-400 whitespace-nowrap truncate">
              {isEnglish ? 'Utilized Value' : 'มูลค่าที่ใช้งานไปแล้ว'}
            </span>
            <span className="block text-sm sm:text-[15px] font-black font-mono tabular-nums text-emerald-300/90 mt-0.5">
              {hasPrice ? `฿${formatThb(computedUtilized)}` : '—'}
            </span>
            {hasPrice && (
              <span className="block text-[10px] font-mono tabular-nums text-slate-400">
                {isEnglish ? `${utilizedPct}% used` : `ใช้ไป ${utilizedPct}%`}
              </span>
            )}
          </div>

          <span className="text-slate-500 font-black text-base font-mono pt-4 select-none leading-none">=</span>

          {/* 3. Premature Scrap Loss */}
          <div className="min-w-0">
            <span className={`block text-[10.5px] font-medium whitespace-nowrap truncate ${isPremature ? 'text-rose-300' : 'text-slate-400'}`}>
              {isEnglish ? 'Premature Loss' : 'สูญเสียก่อนครบอายุ'}
            </span>
            <span className={`block text-sm sm:text-[15px] font-black font-mono tabular-nums mt-0.5 ${isPremature ? 'text-rose-400' : 'text-slate-300'}`}>
              {hasPrice ? (isPremature ? `฿${formatThb(prematureScrapLossThb)}` : '฿0') : '—'}
            </span>
            {hasPrice && (
              <span className={`block text-[10px] font-mono tabular-nums ${isPremature ? 'text-rose-300/90' : 'text-emerald-300/80'}`}>
                {isPremature
                  ? (isEnglish ? `${remainingPct}% life left` : `เหลืออายุ ${remainingPct}%`)
                  : (isEnglish ? 'End of life' : 'ครบอายุแล้ว')}
              </span>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className={`rounded-xl border p-3 space-y-2.5 ${
        isLoss
          ? 'bg-rose-950/20 border-rose-500/35'
          : 'bg-slate-900/70 border-emerald-500/30'
      }`}
    >
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
        <span className={`text-xs font-bold flex items-center gap-1.5 ${isLoss ? 'text-rose-300' : 'text-emerald-300'}`}>
          <Calculator className={`w-3.5 h-3.5 shrink-0 ${isLoss ? 'text-rose-400' : 'text-emerald-400'}`} />
          <span>{isEnglish ? 'Cost vs. New Comparison' : 'สรุปต้นทุนและยอดประหยัด'}</span>
        </span>
        <span
          className={`text-[11px] font-mono tabular-nums font-black px-2 py-0.5 rounded border whitespace-nowrap shrink-0 ${
            !hasPrice
              ? 'bg-slate-800 text-slate-300 border-white/10'
              : isLoss
              ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
              : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
          }`}
        >
          {!isPartSelected
            ? '—'
            : !hasPrice
            ? (isEnglish ? 'No price set' : 'ยังไม่ระบุราคา')
            : isLoss
            ? (isEnglish ? `Loss ${Math.abs(savingPct)}%` : `ขาดทุน ${Math.abs(savingPct)}%`)
            : (isEnglish ? `Saved ${savingPct}%` : `ประหยัด ${savingPct}%`)}
        </span>
      </div>

      {/* Equation: ซื้อใหม่ − ค่าเจียร = ประหยัดสุทธิ */}
      <div className="grid grid-cols-[1fr_auto_1fr_auto_1fr] items-start gap-1.5 sm:gap-2">
        {/* 1. New Purchase Price */}
        <div className="min-w-0">
          <span className="block text-[10.5px] font-medium text-slate-400 whitespace-nowrap truncate">
            {isEnglish ? `New (${safeQty} pcs)` : `ซื้อใหม่ (${safeQty} ชิ้น)`}
          </span>
          {!isPartSelected ? (
            <span className="block text-sm sm:text-base font-black font-mono tabular-nums text-slate-400 mt-0.5">—</span>
          ) : hasPrice ? (
            <>
              <span className="block text-sm sm:text-base font-black font-mono tabular-nums text-white mt-0.5">
                ฿{formatThb(totalNewPriceThb)}
              </span>
              {totalNewPriceUsd > 0 && (
                <span className="block text-[10px] font-mono tabular-nums text-sky-300/90 mt-0.5">
                  ≈ ${totalNewPriceUsd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                </span>
              )}
            </>
          ) : (
            <span className="block text-xs font-bold text-amber-300 mt-1">
              {isEnglish ? 'Unset' : 'ยังไม่ระบุ'}
            </span>
          )}
        </div>

        <span
          className="text-slate-400 font-black text-lg font-mono pt-4 select-none leading-none"
          aria-hidden="true"
        >
          −
        </span>

        {/* 2. Regrind Cost */}
        <div className="min-w-0">
          <span className="block text-[10.5px] font-medium text-slate-400 whitespace-nowrap truncate">
            {isEnglish ? 'Grind Cost' : 'ค่าเจียร'}
          </span>
          <span className="block text-sm sm:text-base font-black font-mono tabular-nums text-cyan-300 mt-0.5">
            {isPartSelected ? `฿${formatThb(totalGrindCostThb)}` : '—'}
          </span>
          {isPartSelected && safeQty > 1 && (
            <span className="block text-[10px] font-mono tabular-nums text-slate-400 mt-0.5">
              ฿{formatThb(totalGrindCostThb / safeQty)}/{isEnglish ? 'pc' : 'ชิ้น'}
            </span>
          )}
        </div>

        <span
          className="text-slate-400 font-black text-lg font-mono pt-4 select-none leading-none"
          aria-hidden="true"
        >
          =
        </span>

        {/* 3. Net Saving */}
        <div className="min-w-0">
          <span className={`block text-[10.5px] font-medium whitespace-nowrap truncate ${isLoss ? 'text-rose-300' : 'text-emerald-300'}`}>
            {isLoss
              ? (isEnglish ? 'Net Loss' : 'ขาดทุน')
              : (isEnglish ? 'Net Saving' : 'ประหยัดสุทธิ')}
          </span>
          {!isPartSelected ? (
            <span className="block text-sm sm:text-base font-black font-mono tabular-nums text-slate-400 mt-0.5">—</span>
          ) : !hasPrice ? (
            <span className="block text-sm sm:text-base font-black font-mono tabular-nums text-slate-400 mt-0.5">฿0</span>
          ) : (
            <span
              className={`block text-sm sm:text-base font-black font-mono tabular-nums mt-0.5 ${
                isLoss ? 'text-rose-400' : 'text-[#00FF7F]'
              }`}
            >
              {isLoss ? `-฿${formatThb(Math.abs(netSavingThb))}` : `฿${formatThb(netSavingThb)}`}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
