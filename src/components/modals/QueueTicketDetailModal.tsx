import React, { useEffect, useState } from 'react';
import {
  X,
  Play,
  CheckCircle2,
  Clock,
  Edit2,
  Trash2,
  Zap,
  AlertTriangle,
  Camera,
  Eye
} from 'lucide-react';
import { RegrindWorkTicket, DEFECT_REASON_LABELS } from '../../types/regrind';
import { regrindService } from '../../services/regrindService';
import { storageService } from '../../services/storageService';
import { costSavingService } from '../../services/costSavingService';
import { CostSavingCalculationService } from '../../services/costSavingCalculationService';
import { findMatchingPartMaster, formatMillionShotsLabel, resolveCanonicalPartSpecs } from '../../utils/partMasterUtils';
import { getUnifiedStatusMeta } from '../../utils/statusHelper';
import { MoldSurfaceGrinderAnimation } from '../animations/MoldSurfaceGrinderAnimation';
import { CostEquationCard } from '../common/CostEquationCard';
import { useLanguage } from '../../i18n';

export interface QueueTicketDetailModalProps {
  ticket: RegrindWorkTicket | null;
  sameDayTickets?: RegrindWorkTicket[];
  onSelectTicket?: (ticket: RegrindWorkTicket) => void;
  onClose: () => void;
  onStartOrResume?: (ticket: RegrindWorkTicket) => void;
  onEditTicket?: (ticket: RegrindWorkTicket, defaultEmergency?: boolean) => void;
  onCompleteTicket?: (ticket: RegrindWorkTicket) => void;
  onDeleteTicket?: (ticket: RegrindWorkTicket) => void;
}

const SHORT_REASON_TH: Record<string, string> = {
  NORMAL_WEAR: 'สึกหรอปกติ',
  BURR_EXCESSIVE: 'ครีบสูงเกิน',
  CHIPPED: 'คมบิ่น / กะเทาะ',
  GALLING_SCRATCHED: 'ผิวเป็นรอย / เศษติด',
  OUT_OF_TOLERANCE: 'หลุดสเปค Min',
  BROKEN: 'แตกหักชำรุด',
  COATING_PEELED: 'ผิวเคลือบหลุดร่อน',
  CRACKED: 'พบรอยร้าวภายใน',
  IMPROPER_SHARPENING: 'เจียรครั้งก่อนผิดมุม',
  OTHER: 'สาเหตุอื่น'
};

const SHORT_STATUS_LABEL_TH: Record<string, string> = {
  WAITING: 'รอคิวเจียร',
  EMERGENCY: 'คิวด่วน #1',
  IN_PROCESS: 'กำลังเจียร',
  PAUSED: 'พักงานชั่วคราว',
  POSTPONED: 'งานเลื่อน',
  READY: 'เจียรเสร็จแล้ว',
  COMPLETED: 'จบงาน (QC ผ่าน)',
  SCRAP: 'คัดทิ้ง'
};

const SHORT_STATUS_LABEL_EN: Record<string, string> = {
  WAITING: 'Waiting',
  EMERGENCY: 'Urgent #1',
  IN_PROCESS: 'In Process',
  PAUSED: 'Paused',
  POSTPONED: 'Postponed',
  READY: 'Ready for QC',
  COMPLETED: 'Completed',
  SCRAP: 'Scrapped'
};

const formatDurationText = (hours: number | undefined, isEn: boolean): string => {
  if (!hours || hours <= 0) return '—';
  const mins = Math.round(hours * 60);
  if (mins < 60) return isEn ? `${mins} min` : `${mins} นาที`;
  const hStr = Number.isInteger(hours) ? String(hours) : hours.toFixed(2).replace(/\.?0+$/, '');
  return isEn ? `${hStr} hr` : `${hStr} ชม.`;
};

export const QueueTicketDetailModal: React.FC<QueueTicketDetailModalProps> = ({
  ticket,
  sameDayTickets = [],
  onSelectTicket,
  onClose,
  onStartOrResume,
  onEditTicket,
  onCompleteTicket,
  onDeleteTicket
}) => {
  const { language } = useLanguage();
  const isEn = language === 'EN' || language === 'DUAL';
  const [actionNotice, setActionNotice] = useState<{ type: 'info' | 'warning' | 'error'; message: string } | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<{ type: 'REOPEN' | 'SCRAP' } | null>(null);
  const [zoomedPhotoUrl, setZoomedPhotoUrl] = useState<string | null>(null);
  const [, setMasterSyncRev] = useState(0);

  useEffect(() => {
    return storageService.subscribe(() => setMasterSyncRev(v => v + 1));
  }, []);

  if (!ticket) return null;

  const statusMeta = getUnifiedStatusMeta(ticket, language);
  const isReady = statusMeta.key === 'READY';
  const isCompleted = statusMeta.key === 'COMPLETED';
  const isScrap = statusMeta.key === 'SCRAP';
  const isPostponed = statusMeta.key === 'POSTPONED';
  const isEmg = statusMeta.key === 'EMERGENCY';
  const isInProcess = ticket.status === 'IN_PROCESS';
  const isPaused = ticket.status === 'PAUSED';
  const wasShifted = (ticket.shiftedCount || 0) > 0;

  const cleanStatusLabel = isEn
    ? (SHORT_STATUS_LABEL_EN[statusMeta.key] || statusMeta.label)
    : (SHORT_STATUS_LABEL_TH[statusMeta.key] || statusMeta.label);

  // Resolve Part Master & Canonical Specs (live source of truth synced with Part Master)
  const pm = findMatchingPartMaster(storageService.getPartMasters(), ticket.partCode, ticket.partName);
  const lifeStd = pm
    ? storageService.getLifeStandards().find(
        l => l.configKey?.partCode === pm.partCode || l.partCode === pm.partCode || l.id === pm.partCode
      )
    : undefined;
  const regrindStd = pm
    ? storageService.getRegrindMasterStandards().find(
        s => s.partCode === pm.partCode || s.partName.trim().toLowerCase() === pm.partName.trim().toLowerCase()
      )
    : undefined;
  const canonical = pm
    ? resolveCanonicalPartSpecs(pm, {
        lineId: ticket.lineId,
        lifeStd,
        regrindStd,
        lineConfigs: storageService.getLineConfigs(),
        exchangeRate: storageService.getUsdExchangeRate()
      })
    : undefined;

  const nominalMm = canonical ? canonical.nominalLengthMm : (ticket.nominalLengthMm ?? 0);
  const minLimitMm = canonical ? canonical.minAllowedLengthMm : (ticket.minAllowedLengthMm ?? 0);
  const maxCycles = canonical ? canonical.maxRegrindCount : (ticket.maxRegrindAllowed ?? 4);
  const liveSyncedTicket: RegrindWorkTicket = canonical
    ? {
        ...ticket,
        partName: pm?.partName || ticket.partName,
        nominalLengthMm: nominalMm,
        minAllowedLengthMm: minLimitMm,
        maxRegrindAllowed: maxCycles
      }
    : ticket;
  const standardAudit = regrindService.auditTicketAgainstStandard(liveSyncedTicket);
  const prevMm = ticket.previousLengthMm ?? nominalMm;
  const depthMm = ticket.grindDepthMm ?? standardAudit.matchedMaster?.grindingAmountPerTimeMm ?? 0;
  const afterMm = ticket.lengthAfterGrindMm ?? Number((prevMm - depthMm).toFixed(3));
  const isUnderMinLimit = minLimitMm > 0 && Number(afterMm.toFixed(3)) < Number(minLimitMm.toFixed(3)) - 1e-4;

  const cycleBefore = ticket.regrindCountBefore ?? 0;
  const cycleAfter = ticket.regrindCountAfter ?? cycleBefore + 1;
  const cycleRemaining = Math.max(0, maxCycles - cycleAfter);
  const dimRemaining = isUnderMinLimit || minLimitMm <= 0
    ? 0
    : Math.floor((afterMm - minLimitMm) / Math.max(0.01, depthMm || 0.1) + 1e-6);
  const remainingCycles = standardAudit.isNonRegrindable
    ? 0
    : Math.max(0, Math.min(cycleRemaining, minLimitMm > 0 ? dimRemaining : cycleRemaining));

  const totalAllowance = Math.max(0.01, nominalMm - minLimitMm);
  const usableLifePct = standardAudit.isNonRegrindable || isUnderMinLimit || nominalMm <= minLimitMm
    ? 0
    : Math.max(0, Math.min(100, Math.round(((afterMm - minLimitMm) / totalAllowance) * 100)));

  const dateDisplay = ticket.scheduledDate || (ticket.targetCompletionDate ? ticket.targetCompletionDate.slice(0, 10) : '—');
  const qty = Math.max(1, ticket.quantity || 1);
  const dieCodeFromLine = (() => {
    try {
      return storageService.getLineConfigs().find(c => c.lineId === ticket.lineId)?.dieCode || '';
    } catch {
      return '';
    }
  })();
  const dieCodeRaw = ticket.dieCode || ticket.finDie || dieCodeFromLine;
  const dieCodeDisplay = dieCodeRaw ? dieCodeRaw.replace(/^'+/, '') : '—';
  const supplierDisplay = ticket.supplier || canonical?.supplier || '—';
  const shotLifeValue = ticket.shotLifeMillion ?? canonical?.shotLifeMillion ?? 0;
  const shotLifeDisplay = shotLifeValue > 0 ? formatMillionShotsLabel(shotLifeValue) : '—';
  const installedQty = canonical?.installedQtyOnLine ?? 0;
  const techDisplay = ticket.assignedTechnician || '—';

  const reasonCode = ticket.defectReason;
  const reasonLabel = reasonCode
    ? (isEn
        ? (DEFECT_REASON_LABELS[reasonCode]?.en || reasonCode)
        : (SHORT_REASON_TH[reasonCode] || DEFECT_REASON_LABELS[reasonCode]?.th || reasonCode))
    : '—';

  const workpiecePhotos = ticket.partCode ? storageService.getPartWorkpiecePhotos(ticket.partCode) : [];

  // Cost & Savings Calculation (live-synced with canonical Part Master prices)
  const unitThb = canonical ? canonical.purchasePriceThb : (ticket.newPartPricePerUnit ?? 0);
  const unitUsd = canonical ? canonical.purchasePriceUsd : (ticket.newPartPriceUsd ?? 0);
  const totalNewThb = Number((unitThb * qty).toFixed(2));
  const totalNewUsd = unitUsd > 0 ? Number((unitUsd * qty).toFixed(2)) : 0;
  const isScrapTicket = isScrap || ticket.status === 'SCRAP' || ticket.status === 'CANCELLED' || Boolean(ticket.isScrapped);
  const trueCost = isScrapTicket
    ? 0
    : ticket.totalTrueCost !== undefined
    ? ticket.totalTrueCost
    : ticket.costBreakdownSnapshot?.step5GrandTotalJobCost !== undefined
    ? ticket.costBreakdownSnapshot.step5GrandTotalJobCost
    : CostSavingCalculationService.calculateTrueJobCostStepByStep(
        CostSavingCalculationService.buildTrueJobCostInputFromProfile(
          costSavingService.getActiveTrueCostProfile(),
          {
            totalHours: ticket.laborHours !== undefined && ticket.laborHours > 0 ? ticket.laborHours : 1,
            quantityPieces: qty,
            newPurchasePricePerPiece: unitThb,
            overrides: ticket.costOverrides,
            isEmergency: Boolean(ticket.isEmergency)
          }
        )
      ).step5GrandTotalJobCost;
  const netSaving = isScrapTicket
    ? 0
    : (totalNewThb > 0 ? Number((totalNewThb - trueCost).toFixed(2)) : 0);
  const savingPct = isScrapTicket
    ? 0
    : (totalNewThb > 0 ? Number(((netSaving / totalNewThb) * 100).toFixed(2)) : 0);

  const scrapValuation = isScrapTicket
    ? CostSavingCalculationService.evaluateScrapCostValuation({
        unitNewPriceThb: unitThb,
        unitNewPriceUsd: unitUsd,
        quantity: qty,
        nominalLengthMm: nominalMm,
        minAllowedLengthMm: minLimitMm,
        previousLengthMm: prevMm,
        regrindCountBefore: cycleBefore,
        maxRegrindAllowed: maxCycles,
        isNonRegrindable: standardAudit.isNonRegrindable,
        defectReason: ticket.defectReason
      })
    : null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      onClick={e => e.stopPropagation()}
    >
      <div
        className={`bg-[#0b101b] border ${
          isEmg ? 'border-rose-500/60 shadow-[0_0_30px_rgba(244,63,94,0.2)]' : 'border-cyan-500/35 shadow-2xl'
        } rounded-2xl max-w-2xl w-full overflow-hidden my-auto flex flex-col max-h-[92vh]`}
        onClick={e => e.stopPropagation()}
      >
        {/* Clean Header */}
        <div
          className={`shrink-0 px-4 sm:px-5 py-3 border-b flex items-center justify-between gap-3 ${
            isEmg ? 'bg-rose-950/35 border-rose-500/25' : 'bg-slate-900/80 border-white/10'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`px-2.5 py-1 rounded-lg font-mono font-black text-xs shrink-0 whitespace-nowrap ${
                isEmg
                  ? 'bg-rose-600 text-white'
                  : isInProcess
                  ? 'bg-purple-600 text-white'
                  : isPaused
                  ? 'bg-indigo-900 text-indigo-200'
                  : isReady
                  ? 'bg-sky-500 text-white'
                  : isCompleted
                  ? 'bg-emerald-500 text-slate-950'
                  : isScrap
                  ? 'bg-rose-950 text-rose-200 border border-rose-500/40'
                  : 'bg-slate-800 text-cyan-300'
              }`}
            >
              {ticket.queueOrder ? (isEn ? `Queue #${ticket.queueOrder}` : `คิว #${ticket.queueOrder}`) : ticket.jobCode}
            </div>

            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-black text-white truncate">
                {ticket.partName}
              </h3>
              <div className="flex items-center gap-1.5 text-[11px] font-mono text-slate-400 flex-wrap">
                <span>{ticket.jobCode}</span>
                <span aria-hidden="true">·</span>
                <span className="text-cyan-300 font-bold">LINE {ticket.lineId}</span>
                {ticket.partCode && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{ticket.partCode}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer shrink-0 transition-colors"
            title={isEn ? 'Close' : 'ปิด'}
          >
            <X className="w-4 h-4 sm:w-5 sm:h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3.5 text-xs custom-scrollbar">
          {/* Action Notice Banner */}
          {actionNotice && (
            <div
              className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 text-xs ${
                actionNotice.type === 'warning'
                  ? 'bg-amber-950/60 border-amber-500/50 text-amber-200'
                  : actionNotice.type === 'error'
                  ? 'bg-rose-950/60 border-rose-500/50 text-rose-200'
                  : 'bg-cyan-950/60 border-cyan-500/50 text-cyan-200'
              }`}
            >
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{actionNotice.message}</span>
              </div>
              <button
                type="button"
                onClick={() => setActionNotice(null)}
                className="p-0.5 rounded hover:bg-white/10 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Same-day Queue Switcher */}
          {sameDayTickets.length > 1 && onSelectTicket && (
            <div className="flex items-center justify-between gap-2 flex-wrap px-3 py-2 rounded-xl bg-slate-900/60 border border-white/10">
              <span className="text-[11px] text-slate-400 font-medium whitespace-nowrap">
                {isEn ? `Queue on ${dateDisplay}:` : `คิววันที่ ${dateDisplay}:`}
              </span>
              <div className="flex items-center gap-1.5 flex-wrap">
                {sameDayTickets.map((t, i) => {
                  const active = t.id === ticket.id;
                  const tEmg = Boolean(t.isEmergency || t.urgency === 'EMERGENCY');
                  return (
                    <button
                      key={`${t.id}-${i}`}
                      type="button"
                      onClick={() => onSelectTicket(t)}
                      className={`px-2 py-0.5 rounded-md text-[11px] font-mono cursor-pointer transition-colors whitespace-nowrap ${
                        active
                          ? tEmg
                            ? 'bg-rose-600 text-white font-bold'
                            : 'bg-cyan-400 text-slate-950 font-bold'
                          : 'bg-slate-950 text-slate-300 hover:text-white border border-white/10'
                      }`}
                    >
                      #{t.queueOrder ?? i + 1} · {t.lineId}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Status Overview Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className={`p-2.5 rounded-xl border ${statusMeta.cardClass}`}>
              <span className="text-[10.5px] text-slate-400 block">{isEn ? 'Status' : 'สถานะ'}</span>
              <strong className="text-xs font-black mt-0.5 block leading-snug">
                {cleanStatusLabel}
              </strong>
            </div>

            <div className="p-2.5 rounded-xl bg-slate-900/60 border border-white/10">
              <span className="text-[10.5px] text-slate-400 block">{isEn ? 'Priority' : 'ความเร่งด่วน'}</span>
              <strong className={`text-xs font-bold mt-0.5 block ${isEmg ? 'text-rose-400' : 'text-emerald-300'}`}>
                {isEmg ? (isEn ? 'Urgent #1' : 'คิวด่วน #1') : (isEn ? 'Normal Queue' : 'คิวปกติ')}
              </strong>
            </div>

            <div className="p-2.5 rounded-xl bg-slate-900/60 border border-white/10">
              <span className="text-[10.5px] text-slate-400 block">{isEn ? 'Due Date' : 'กำหนดส่ง'}</span>
              <strong className="text-xs text-white font-mono tabular-nums font-bold mt-0.5 block">
                {dateDisplay}
              </strong>
            </div>

            <div className="p-2.5 rounded-xl bg-slate-900/60 border border-white/10">
              <span className="text-[10.5px] text-slate-400 block">{isEn ? 'Technician' : 'ช่างผู้รับผิดชอบ'}</span>
              <strong className="text-xs text-cyan-300 font-bold mt-0.5 block leading-snug break-words">
                {techDisplay}
              </strong>
            </div>
          </div>

          {/* Active Grinding Bar (Compact, no redundant filler copy) */}
          {isInProcess && (
            <div className="px-3.5 py-2.5 rounded-xl bg-purple-950/40 border border-purple-400/50 flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <MoldSurfaceGrinderAnimation size="sm" theme="purple" />
                <div className="min-w-0">
                  <div className="text-xs font-black text-purple-200">
                    {isEn ? 'Grinding in progress on machine' : 'กำลังเจียรชิ้นงานอยู่บนเครื่อง'}
                  </div>
                  <div className="text-[11px] text-slate-400 font-mono tabular-nums">
                    {isEn ? `Qty: ${qty} pcs · Depth: ${depthMm.toFixed(2)} mm` : `จำนวน ${qty} ชิ้น · ระยะเจียร ${depthMm.toFixed(2)} mm`}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  regrindService.markTicketAsReady(ticket.id);
                  if (onSelectTicket) onSelectTicket({ ...ticket, status: 'READY', isEmergency: false });
                }}
                className="px-3.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-white font-bold text-xs cursor-pointer shrink-0 whitespace-nowrap transition-colors"
              >
                {isEn ? 'Mark Ready QC' : 'เจียรเสร็จแล้ว (ส่ง QC)'}
              </button>
            </div>
          )}

          {/* Shifted Notice */}
          {wasShifted && (
            <div className="px-3 py-2 rounded-xl bg-amber-950/40 border border-amber-500/40 text-amber-200 text-[11px] flex items-center gap-2">
              <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>
                {isEn
                  ? `Shifted from Queue #${ticket.originalQueueOrder ?? (ticket.queueOrder || 2) - 1} to #${ticket.queueOrder}`
                  : `ถูกเลื่อนจากคิว #${ticket.originalQueueOrder ?? (ticket.queueOrder || 2) - 1} เป็นคิว #${ticket.queueOrder} (มีงานด่วนแทรก)`}
              </span>
            </div>
          )}

          {/* Workflow Status Actions (Wide single-line buttons, zero truncation) */}
          <div className="p-3 rounded-xl bg-slate-900/60 border border-white/10 space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-bold text-slate-200">
                {isEn ? 'Update Status' : 'เปลี่ยนสถานะงาน'}
              </span>
              <span className="text-slate-400">
                {isReady
                  ? (isEn ? 'Ready for QC inspection' : 'พร้อมตรวจรับ QC')
                  : isCompleted
                  ? (isEn ? 'Completed' : 'เสร็จสมบูรณ์แล้ว')
                  : isScrap
                  ? (isEn ? 'Scrapped' : 'คัดทิ้งแล้ว')
                  : (isEn ? 'Mark Ready when grinding finishes' : 'กด "เจียรเสร็จแล้ว" เพื่อส่งตรวจ QC')}
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => {
                  regrindService.markTicketAsEmergency(ticket.id, { preemptActiveJob: true });
                  if (onSelectTicket) onSelectTicket({ ...ticket, isEmergency: true, urgency: 'EMERGENCY' });
                }}
                className={`flex-1 min-w-[96px] px-2.5 py-1.5 rounded-lg border cursor-pointer transition-colors whitespace-nowrap ${
                  isEmg
                    ? 'bg-rose-600 text-white border-rose-400'
                    : 'bg-rose-950/35 hover:bg-rose-900/45 text-rose-300 border-rose-500/30'
                }`}
              >
                {isEn ? 'Urgent #1' : 'งานด่วน #1'}
              </button>

              <button
                type="button"
                onClick={() => {
                  regrindService.markTicketAsPostponed(ticket.id, undefined, isEn ? 'Manually postponed' : 'ผู้ใช้ปรับเลื่อนสถานะ');
                  if (onSelectTicket) onSelectTicket({ ...ticket, status: 'POSTPONED', shiftedCount: (ticket.shiftedCount || 0) + 1 });
                }}
                className={`flex-1 min-w-[84px] px-2.5 py-1.5 rounded-lg border cursor-pointer transition-colors whitespace-nowrap ${
                  isPostponed
                    ? 'bg-amber-500 text-slate-950 border-amber-300 font-black'
                    : 'bg-amber-950/35 hover:bg-amber-900/45 text-amber-300 border-amber-500/30'
                }`}
              >
                {isEn ? 'Postpone' : 'งานเลื่อน'}
              </button>

              <button
                type="button"
                onClick={() => {
                  regrindService.markTicketAsReady(ticket.id);
                  if (onSelectTicket) onSelectTicket({ ...ticket, status: 'READY', isEmergency: false });
                }}
                className={`flex-1 min-w-[100px] px-2.5 py-1.5 rounded-lg border cursor-pointer transition-colors whitespace-nowrap ${
                  isReady
                    ? 'bg-sky-500 text-white border-sky-300 font-black'
                    : 'bg-sky-950/35 hover:bg-sky-900/45 text-sky-300 border-sky-400/30'
                }`}
              >
                {isEn ? 'Ready QC' : 'เจียรเสร็จแล้ว'}
              </button>

              <button
                type="button"
                disabled={!isReady && !isCompleted}
                onClick={() => {
                  if (ticket.status === 'COMPLETED') {
                    setPendingConfirm({ type: 'REOPEN' });
                    return;
                  }
                  if (!isReady) {
                    setActionNotice({
                      type: 'warning',
                      message: isEn
                        ? 'Please mark Ready QC before completing QC inspection.'
                        : 'กรุณากด "เจียรเสร็จแล้ว" ก่อนตรวจรับ QC'
                    });
                    return;
                  }
                  if (onCompleteTicket) {
                    onClose();
                    onCompleteTicket(ticket);
                  }
                }}
                className={`flex-1 min-w-[104px] px-2.5 py-1.5 rounded-lg border transition-colors whitespace-nowrap ${
                  isCompleted
                    ? 'bg-emerald-500 text-slate-950 border-emerald-300 font-black cursor-pointer'
                    : isReady
                    ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-400 cursor-pointer'
                    : 'bg-slate-900/80 text-slate-500 border-white/10 cursor-not-allowed'
                }`}
              >
                {isEn
                  ? (isCompleted ? 'QC Passed' : isReady ? 'Inspect QC' : 'Await Grind')
                  : (isCompleted ? 'QC ผ่านแล้ว' : isReady ? 'ตรวจรับ QC' : 'รอเจียรเสร็จ')}
              </button>

              <button
                type="button"
                onClick={() => setPendingConfirm({ type: 'SCRAP' })}
                className={`flex-1 min-w-[78px] px-2.5 py-1.5 rounded-lg border cursor-pointer transition-colors whitespace-nowrap ${
                  isScrap
                    ? 'bg-rose-950 text-rose-200 border-rose-500 font-black'
                    : 'bg-slate-900/80 hover:bg-rose-950/40 text-slate-300 hover:text-rose-300 border-white/10'
                }`}
              >
                {isEn ? 'Scrap' : 'คัดทิ้ง'}
              </button>
            </div>
          </div>

          {/* Complete Part & Job Details (Mirrors Entry Popup) */}
          <div className="p-3.5 rounded-xl bg-slate-900/50 border border-white/10 space-y-3">
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <span className="font-bold text-slate-100 text-xs">
                {isEn ? 'Part & Job Details' : 'ข้อมูลชิ้นงานและรายละเอียดใบงาน'}
              </span>
              {installedQty > 0 && (
                <span className="text-[11px] font-mono tabular-nums text-cyan-300">
                  {isEn ? `Installed on line: ${installedQty}` : `ติดตั้งบนไลน์: ${installedQty} ชิ้น`}
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-2.5">
              <div className="col-span-2 sm:col-span-2">
                <span className="text-[10.5px] text-slate-400 block">{isEn ? 'Part Name' : 'ชื่อชิ้นงาน'}</span>
                <strong className="text-xs text-white font-bold mt-0.5 block">{ticket.partName}</strong>
              </div>

              <div>
                <span className="text-[10.5px] text-slate-400 block">{isEn ? 'Quantity' : 'จำนวนที่เจียร'}</span>
                <strong className="text-xs text-amber-300 font-mono tabular-nums font-black mt-0.5 block">
                  {qty} {isEn ? 'pcs' : 'ชิ้น'}
                </strong>
              </div>

              <div>
                <span className="text-[10.5px] text-slate-400 block">{isEn ? 'Die Code' : 'แม่พิมพ์'}</span>
                <strong className="text-xs text-slate-200 font-mono tabular-nums font-bold mt-0.5 block">
                  {dieCodeDisplay}
                </strong>
              </div>

              <div>
                <span className="text-[10.5px] text-slate-400 block">{isEn ? 'Repair Time' : 'เวลาในการซ่อม'}</span>
                <strong className="text-xs text-cyan-300 font-mono tabular-nums font-bold mt-0.5 block">
                  {formatDurationText(ticket.laborHours, isEn)}
                </strong>
              </div>

              <div>
                <span className="text-[10.5px] text-slate-400 block">{isEn ? 'Maker / Shot Life' : 'ผู้ผลิต · Shot Life'}</span>
                <strong className="text-xs text-slate-200 font-bold mt-0.5 block truncate" title={`${supplierDisplay} · ${shotLifeDisplay}`}>
                  {supplierDisplay} · <span className="font-mono tabular-nums">{shotLifeDisplay}</span>
                </strong>
              </div>
            </div>

            {/* Defect Reason & Notes */}
            <div className="pt-2.5 border-t border-white/10 grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <span className="text-[10.5px] text-slate-400 block">{isEn ? 'Grinding / Defect Reason' : 'สาเหตุการส่งเจียร'}</span>
                <strong className="text-xs text-amber-200 font-bold mt-0.5 block">
                  {reasonLabel}
                </strong>
                {ticket.defectNotes && (
                  <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">
                    {ticket.defectNotes}
                  </p>
                )}
              </div>

              <div>
                <span className="text-[10.5px] text-slate-400 block">{isEn ? 'Remarks' : 'หมายเหตุ'}</span>
                <p className="text-xs text-slate-200 mt-0.5 leading-relaxed">
                  {ticket.remarks || '—'}
                </p>
              </div>
            </div>
          </div>

          {/* Dimensions, Cycle & Usable Life */}
          <div className="p-3.5 rounded-xl bg-slate-900/50 border border-white/10 space-y-2.5">
            <div className="flex items-center justify-between text-xs gap-2">
              <span className="font-bold text-slate-100">
                {isEn ? 'Dimensions & Cycles' : 'ขนาดและรอบการเจียร'}
              </span>
              <span className="text-[11px] font-mono tabular-nums text-slate-400">
                {isEn ? 'Min Spec:' : 'ต่ำสุด:'} <strong className="text-amber-300">{minLimitMm.toFixed(2)} mm</strong>
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 font-mono tabular-nums">
              <div>
                <span className="text-[10px] text-slate-400 block font-sans">{isEn ? 'New Spec' : 'สเปคใหม่'}</span>
                <strong className="text-xs text-slate-300 font-bold">{nominalMm.toFixed(2)} mm</strong>
              </div>
              <div>
                <span className="text-[10px] text-slate-400 block font-sans">{isEn ? 'Before' : 'ก่อนเจียร'}</span>
                <strong className="text-xs text-white font-bold">{prevMm.toFixed(2)} mm</strong>
              </div>
              <div>
                <span className="text-[10px] text-cyan-300 block font-sans">{isEn ? 'Removal' : 'เจียรลง'}</span>
                <strong className="text-xs text-cyan-300 font-bold">-{depthMm.toFixed(2)} mm</strong>
              </div>
              <div>
                <span className="text-[10px] text-emerald-300 block font-sans">{isEn ? 'After' : 'หลังเจียร'}</span>
                <strong className={`text-xs font-black ${isUnderMinLimit ? 'text-rose-400' : 'text-emerald-300'}`}>
                  {afterMm.toFixed(2)} mm
                </strong>
              </div>
              <div>
                <span className="text-[10px] text-slate-400 block font-sans">
                  {isEn ? `Cycle (${remainingCycles} left)` : `รอบเจียร (เหลือ ${remainingCycles})`}
                </span>
                <strong className="text-xs text-amber-300 font-bold">
                  {cycleAfter}/{maxCycles}
                </strong>
              </div>
            </div>

            {/* Usable Life Progress Bar */}
            <div className="pt-1.5 border-t border-white/10 space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-400">{isEn ? 'Remaining Life' : 'อายุคงเหลือ'}</span>
                <span className="font-mono tabular-nums font-bold text-slate-200">{usableLifePct}%</span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    usableLifePct <= 20 ? 'bg-rose-500' : usableLifePct <= 45 ? 'bg-amber-400' : 'bg-emerald-400'
                  }`}
                  style={{ width: `${usableLifePct}%` }}
                />
              </div>
            </div>

            {standardAudit.matchedMaster && (
              <div
                className={`px-2.5 py-1.5 rounded-lg border text-[11px] flex items-center justify-between gap-2 flex-wrap ${
                  standardAudit.hasSpecMismatch
                    ? 'bg-amber-950/40 border-amber-500/40 text-amber-200'
                    : 'bg-emerald-950/30 border-emerald-500/30 text-emerald-300'
                }`}
              >
                <span className="font-bold">
                  {standardAudit.hasSpecMismatch
                    ? (isEn ? 'Differs from Standard Spec' : 'ค่าไม่ตรงเกณฑ์ Standard')
                    : (isEn ? 'Matches Standard Spec' : 'สเปกตรงตาม Standard')}
                </span>
                <span className="font-mono tabular-nums text-[10px] opacity-90">{standardAudit.standardSpecSummary}</span>
              </div>
            )}
          </div>

          {/* Attached Workpiece Photos */}
          <div className="p-3 rounded-xl bg-slate-900/50 border border-white/10 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-bold text-slate-200 flex items-center gap-1.5">
                <Camera className="w-3.5 h-3.5 text-slate-400" />
                <span>{isEn ? 'Workpiece Photos' : 'รูปประกอบงานเจียรจริง'}</span>
              </span>
              <span className="text-[11px] font-mono tabular-nums text-slate-400">
                {workpiecePhotos.length} {isEn ? 'photos' : 'รูป'}
              </span>
            </div>

            {workpiecePhotos.length === 0 ? (
              <p className="text-[11px] text-slate-500 py-1">
                {isEn ? 'No photos attached yet.' : 'ยังไม่มีรูปแนบ'}
              </p>
            ) : (
              <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                {workpiecePhotos.map((photo, idx) => (
                  <button
                    key={photo.id || idx}
                    type="button"
                    onClick={() => setZoomedPhotoUrl(photo.dataUrl)}
                    className="relative group rounded-lg overflow-hidden border border-white/15 h-16 bg-slate-950 cursor-pointer"
                    title={isEn ? 'View full photo' : 'ขยายดูรูปใหญ่'}
                  >
                    <img
                      src={photo.dataUrl}
                      alt={photo.caption || `Workpiece ${idx + 1}`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                    <span className="absolute inset-0 bg-black/55 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                      <Eye className="w-4 h-4 text-cyan-300" />
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Shared Cost Comparison Equation Card */}
          <CostEquationCard
            isEnglish={isEn}
            quantity={qty}
            unitNewPriceThb={unitThb}
            totalNewPriceThb={scrapValuation ? scrapValuation.replacementCostThb : totalNewThb}
            totalNewPriceUsd={scrapValuation ? scrapValuation.replacementCostUsd : totalNewUsd}
            totalGrindCostThb={trueCost}
            netSavingThb={netSaving}
            savingPct={savingPct}
            isScrapMode={isScrapTicket}
            scrapClassification={scrapValuation?.scrapClassification ?? ticket.scrapClassification}
            remainingLifePctBeforeScrap={scrapValuation?.remainingLifePctBeforeScrap ?? ticket.remainingLifePctBeforeScrap}
            utilizedValueThb={scrapValuation?.utilizedValueThb}
            prematureScrapLossThb={scrapValuation?.prematureScrapLossThb ?? ticket.prematureScrapLossThb ?? 0}
          />
        </div>

        {/* Fixed Action Footer */}
        <div className="shrink-0 px-4 sm:px-5 py-3 border-t border-white/10 bg-slate-950/95 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-1.5 flex-wrap">
            {onEditTicket && (
              <button
                type="button"
                onClick={() => onEditTicket(ticket, isEmg)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-cyan-500/30 font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
              >
                <Edit2 className="w-3.5 h-3.5" />
                <span>{isEn ? 'Edit' : 'แก้ไข'}</span>
              </button>
            )}

            {!isEmg && !isReady && !isScrap && onEditTicket && (
              <button
                type="button"
                onClick={() => onEditTicket(ticket, true)}
                className="px-3 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>{isEn ? 'Set Urgent' : 'ดันคิวด่วน #1'}</span>
              </button>
            )}

            {onDeleteTicket && (
              <button
                type="button"
                onClick={() => onDeleteTicket(ticket)}
                className="p-1.5 rounded-lg bg-rose-950/40 hover:bg-rose-900/50 text-rose-300 border border-rose-500/30 cursor-pointer transition-colors"
                title={isEn ? 'Delete ticket' : 'ลบคิวงานนี้'}
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 ml-auto flex-wrap">
            {!isReady && !isScrap && onStartOrResume && ticket.status !== 'IN_PROCESS' && (
              <button
                type="button"
                onClick={() => onStartOrResume(ticket)}
                className="px-3.5 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
              >
                <Play className="w-3.5 h-3.5" />
                <span>{isPaused ? (isEn ? 'Resume' : 'เจียรต่อ') : (isEn ? 'Start Grind' : 'เริ่มเจียร')}</span>
              </button>
            )}

            {!isScrap && !isReady && !isCompleted && (
              <button
                type="button"
                onClick={() => {
                  regrindService.markTicketAsReady(ticket.id);
                  if (onSelectTicket) onSelectTicket({ ...ticket, status: 'READY', isEmergency: false });
                }}
                className="px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{isEn ? 'Ready QC' : 'ยืนยันเจียรเสร็จ'}</span>
              </button>
            )}

            {!isScrap && (isReady || isCompleted) && (
              <button
                type="button"
                onClick={() => {
                  if (ticket.status === 'COMPLETED') {
                    setPendingConfirm({ type: 'REOPEN' });
                    return;
                  }
                  if (onCompleteTicket) {
                    onClose();
                    onCompleteTicket(ticket);
                  }
                }}
                className={`px-3.5 py-1.5 rounded-lg font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                  ticket.status === 'COMPLETED'
                    ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                    : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>
                  {ticket.status === 'COMPLETED'
                    ? (isEn ? 'Reopen Job' : 'เปิดงานใหม่')
                    : (isEn ? 'Inspect QC' : 'ตรวจรับ QC')}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold cursor-pointer whitespace-nowrap transition-colors"
            >
              {isEn ? 'Close' : 'ปิด'}
            </button>
          </div>
        </div>

        {/* In-App Confirmation Overlay */}
        {pendingConfirm && (
          <div
            className="fixed inset-0 z-[60] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={e => e.stopPropagation()}
          >
            <div className="bg-[#0f172a] border border-white/15 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4 text-xs">
              <div className="flex items-start gap-3">
                <div
                  className={`p-2 rounded-xl border shrink-0 ${
                    pendingConfirm.type === 'SCRAP'
                      ? 'bg-rose-950/60 border-rose-500/40 text-rose-400'
                      : 'bg-amber-950/60 border-amber-500/40 text-amber-400'
                  }`}
                >
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div className="space-y-1">
                  <h4 className="text-sm font-black text-white">
                    {pendingConfirm.type === 'SCRAP'
                      ? (isEn ? 'Confirm Scrap Ticket' : 'ยืนยันการคัดทิ้งใบงาน')
                      : (isEn ? 'Reopen Closed Job' : 'เปิดงานซ่อมใหม่')}
                  </h4>
                  <p className="text-slate-300 leading-relaxed">
                    {pendingConfirm.type === 'SCRAP'
                      ? (isEn
                          ? `Confirm scrap ticket ${ticket.jobCode} (${ticket.partName})?`
                          : `ยืนยันการคัดทิ้งใบงาน ${ticket.jobCode} (${ticket.partName}) ใช่หรือไม่?`)
                      : (isEn
                          ? 'This ticket is closed. Reopen for rework?'
                          : 'ใบงานนี้ปิดแล้ว ต้องการเปิดงานซ่อมใหม่หรือไม่?')}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setPendingConfirm(null)}
                  className="px-4 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold cursor-pointer whitespace-nowrap"
                >
                  {isEn ? 'Cancel' : 'ยกเลิก'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (pendingConfirm.type === 'REOPEN') {
                      const res = regrindService.reopenTicket(
                        ticket.id,
                        isEn ? 'Reopened by user' : 'เปิดงานซ่อมใหม่โดยผู้ใช้งาน'
                      );
                      if (res.success && onSelectTicket) {
                        onSelectTicket({ ...ticket, status: 'IN_PROCESS' });
                      }
                      setActionNotice({
                        type: res.success ? 'info' : 'error',
                        message: res.message
                      });
                    } else {
                      regrindService.scrapItem(
                        ticket.id,
                        ticket.defectReason || 'OUT_OF_TOLERANCE',
                        isEn ? 'Scrapped (limit reached or damaged)' : 'คัดทิ้ง (ครบลิมิตเจียรหรือชำรุด)',
                        ticket.assignedTechnician || 'Technician'
                      );
                      if (onSelectTicket) {
                        onSelectTicket({ ...ticket, status: 'SCRAP', isScrapped: true, isEmergency: false });
                      }
                    }
                    setPendingConfirm(null);
                  }}
                  className={`px-4 py-1.5 rounded-lg font-bold text-white cursor-pointer whitespace-nowrap ${
                    pendingConfirm.type === 'SCRAP'
                      ? 'bg-rose-600 hover:bg-rose-500'
                      : 'bg-amber-600 hover:bg-amber-500'
                  }`}
                >
                  {isEn ? 'Confirm' : 'ยืนยัน'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Zoomed Photo Lightbox */}
        {zoomedPhotoUrl && (
          <div
            className="fixed inset-0 z-[70] bg-black/90 backdrop-blur-md flex items-center justify-center p-4"
            onClick={() => setZoomedPhotoUrl(null)}
          >
            <div
              className="relative max-w-3xl w-full bg-slate-950 border border-white/20 rounded-2xl p-2 flex flex-col items-center shadow-2xl"
              onClick={e => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={() => setZoomedPhotoUrl(null)}
                className="absolute top-3 right-3 p-1.5 bg-rose-500 text-white rounded-full hover:bg-rose-600 transition-colors cursor-pointer z-10"
                title={isEn ? 'Close Preview' : 'ปิดภาพขยาย'}
              >
                <X className="w-5 h-5" />
              </button>
              <img
                src={zoomedPhotoUrl}
                alt={isEn ? 'Workpiece preview' : 'รูปงานจริงขยาย'}
                referrerPolicy="no-referrer"
                className="max-h-[80vh] w-auto object-contain rounded-xl"
              />
              <span className="mt-2 text-xs text-slate-300">
                {ticket.partName} · {ticket.jobCode}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
