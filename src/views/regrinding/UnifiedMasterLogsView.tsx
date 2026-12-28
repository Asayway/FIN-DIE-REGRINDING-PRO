import React, { useState, useEffect, useMemo } from 'react';
import {
  FileText,
  Search,
  Download,
  FileSpreadsheet,
  X,
  Eye,
  Plus,
  Filter,
  CheckCircle2,
  AlertTriangle,
  AlertCircle
} from 'lucide-react';
import { ProductionLineId, RegrindingRecord } from '../../types';
import { RegrindWorkTicket } from '../../types/regrind';
import { storageService } from '../../services/storageService';
import { regrindService } from '../../services/regrindService';
import { costSavingService } from '../../services/costSavingService';
import { CostSavingCalculationService } from '../../services/costSavingCalculationService';
import { DateRangeFilter, isDateInSelectedRange } from '../../components/common/DateRangeFilter';
import { exportRegrindingHistoryExcel } from '../../utils/excelExport';
import { UnifiedRegrindJobModal } from '../../components/modals/UnifiedRegrindJobModal';
import { CostEquationCard } from '../../components/common/CostEquationCard';
import { getUnifiedStatusMeta, resolveUnifiedStatusKey } from '../../utils/statusHelper';
import { findMatchingPartMaster, resolveCanonicalPartSpecs } from '../../utils/partMasterUtils';
import { resolveRecordScrapValuation } from '../../utils/scrapValuation';
import { useLanguage } from '../../i18n';

export interface UnifiedMasterLogsViewProps {
  initialLineId?: ProductionLineId;
  initialStatusFilter?: string;
  onNavigate?: (route: string, lineId?: ProductionLineId, statusFilter?: string) => void;
}

export const UnifiedMasterLogsView: React.FC<UnifiedMasterLogsViewProps> = ({
  initialLineId = 'E1',
  initialStatusFilter = 'ALL',
  onNavigate
}) => {
  const [historyRecords, setHistoryRecords] = useState<RegrindingRecord[]>([]);
  const [isJobModalOpen, setIsJobModalOpen] = useState<boolean>(false);
  const [inspectModalRecord, setInspectModalRecord] = useState<RegrindingRecord | null>(null);
  const [editingTicket, setEditingTicket] = useState<RegrindWorkTicket | null>(null);

  const { language } = useLanguage();
  const isEnglish = language === 'EN' || language === 'DUAL';

  const handleOpenTicketModal = (rec: RegrindingRecord) => {
    const queueTickets = regrindService.getQueueTickets();
    const existingTicket = queueTickets.find(t => 
      t.jobCode === rec.jobCode || 
      t.id === rec.jobCode || 
      t.id === rec.id || 
      (t.partCode === rec.partCode && t.lineId === rec.lineId && t.scheduledDate === rec.regrindDate)
    );

    if (existingTicket) {
      setEditingTicket(existingTicket);
    } else {
      const partMaster = findMatchingPartMaster(partMasters, rec.partCode, rec.partName);
      const isStatusReady = (rec.status as string) === 'READY TO USE' || (rec.status as string) === 'COMPLETED';
      const isStatusScrap = (rec.status as string) === 'SCRAP' || (rec.status as string) === 'SCRAPPED';
      const isEmergencyJob = (rec.status as string) === 'EMERGENCY';

      const constructedTicket: RegrindWorkTicket = {
        id: rec.jobCode || rec.id || `JOB-RGD-${Date.now()}`,
        jobCode: rec.jobCode || `JOB-RGD-${new Date().getFullYear()}-001`,
        qrCode: rec.partInstanceOrLot || `QR-${rec.lineId || 'E1'}-${rec.partCode}`,
        picCategory: partMaster?.category?.toLowerCase() || 'punch',
        source: 'MANUAL_ENTRY',
        receivedDate: rec.regrindDate || (rec.timestamp ? rec.timestamp.slice(0, 10) : new Date().toISOString().slice(0, 10)),
        receivedBy: rec.performedBy || 'Thanakorn Phonpayung',
        lineId: (rec.lineId || rec.lineLastUsed || 'E1') as ProductionLineId,
        partCode: rec.partCode,
        partName: rec.partName,
        quantity: rec.quantity || 1,
        assignedTechnician: rec.performedBy || rec.technicianName || 'Thanakorn Phonpayung',
        scheduledDate: rec.regrindDate || (rec.timestamp ? rec.timestamp.slice(0, 10) : new Date().toISOString().slice(0, 10)),
        targetCompletionDate: `${rec.regrindDate || new Date().toISOString().slice(0, 10)}T17:00:00.000Z`,
        urgency: isEmergencyJob ? 'EMERGENCY' : 'NORMAL',
        isEmergency: isEmergencyJob,
        status: isStatusReady ? 'READY' : (isStatusScrap ? 'SCRAP' : 'PENDING'),
        nominalLengthMm: rec.newSpecMm || partMaster?.newSpecMm || 62.50,
        minAllowedLengthMm: rec.scrapLimitMm || partMaster?.scrapLimitMm || 61.00,
        previousLengthMm: rec.previousLength !== undefined ? rec.previousLength : (rec.beforeGrindMm || 62.50),
        grindDepthMm: rec.actualGrindingRemovedMm !== undefined ? rec.actualGrindingRemovedMm : 0.10,
        lengthAfterGrindMm: rec.currentLength !== undefined ? rec.currentLength : (rec.afterGrindMm || 62.40),
        shimAddedMm: 0,
        regrindCountBefore: rec.regrindCountBefore || 0,
        regrindCountAfter: rec.regrindCountAfter || rec.regrindCycleCount || 1,
        maxRegrindAllowed: rec.maxAllowedCycles || 15,
        defectReason: (rec.defectReason as any) || 'NORMAL_WEAR',
        defectNotes: rec.note || rec.remarks || '',
        remarks: rec.note || rec.remarks || '',
        laborHours: rec.laborHours || (rec.laborTimeMinutes ? rec.laborTimeMinutes / 60 : 1.0),
        sparePartsUsed: rec.sparePartsUsed || '',
        sparePartsCost: rec.sparePartsCost || 0,
        dieCode: rec.dieCode || rec.finDie || 'FD-E1-07',
        isScrapped: isStatusScrap,
        createdAt: rec.timestamp || new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      setEditingTicket(constructedTicket);
    }
    setIsJobModalOpen(true);
  };
  const [notification, setNotification] = useState<{ type: 'success' | 'warning' | 'error'; message: string } | null>(null);

  // Filters for Unified Master Logs
  const [tableSearch, setTableSearch] = useState<string>('');
  const [tableToolFilter, setTableToolFilter] = useState<string>('ALL');
  const [tableOperatorFilter, setTableOperatorFilter] = useState<string>('ALL');
  const [tableLineFilter, setTableLineFilter] = useState<string>('ALL');
  const [tableStatusFilter, setTableStatusFilter] = useState<string>(initialStatusFilter);
  const [historyStartDate, setHistoryStartDate] = useState<string>('');
  const [historyEndDate, setHistoryEndDate] = useState<string>('');
  const [tablePageSize, setTablePageSize] = useState<number>(25);

  useEffect(() => {
    if (initialStatusFilter) {
      setTableStatusFilter(initialStatusFilter);
    }
  }, [initialStatusFilter]);

  const linesList: ProductionLineId[] = ['E1', 'E2', 'E3-1', 'E3-2', 'E3-3', 'E4', 'E5'];

  const reloadData = () => {
    const recs = storageService.getRegrindRecords();
    setHistoryRecords(recs);
  };

  useEffect(() => {
    regrindService.syncAllQueueTicketsToMasterLogs();
    reloadData();
    const unsubStorage = storageService.subscribe(() => {
      reloadData();
    });
    const unsubRegrind = regrindService.subscribe(() => {
      regrindService.syncAllQueueTicketsToMasterLogs();
      reloadData();
    });
    return () => {
      unsubStorage();
      unsubRegrind();
    };
  }, []);

  // Filter dynamic dropdown options
  const availableToolOptions = useMemo(() => {
    const map = new Map<string, string>();
    historyRecords.forEach(r => {
      if (r.partCode) {
        map.set(r.partCode, `${r.partName || r.partCode} (${r.partCode})`);
      }
    });
    return Array.from(map.entries()).map(([code, label]) => ({ code, label }));
  }, [historyRecords]);

  const availableOperatorOptions = useMemo(() => {
    const set = new Set<string>();
    historyRecords.forEach(r => {
      if (r.performedBy) set.add(r.performedBy);
    });
    return Array.from(set);
  }, [historyRecords]);

  // Keep live part masters list for canonical alias/drawing-aware matching
  const partMasters = useMemo(() => {
    return storageService.getPartMasters();
  }, [historyRecords]);

  const filteredHistory = useMemo(() => {
    const filtered = historyRecords.filter(rec => {
      // 1. Text Search (Tool ID, Operator, Job Code, Part Name, Serial/Lot)
      if (tableSearch.trim()) {
        const q = tableSearch.toLowerCase().trim();
        const matchSearch =
          (rec.jobCode && rec.jobCode.toLowerCase().includes(q)) ||
          (rec.workOrder && rec.workOrder.toLowerCase().includes(q)) ||
          (rec.partCode && rec.partCode.toLowerCase().includes(q)) ||
          (rec.partName && rec.partName.toLowerCase().includes(q)) ||
          (rec.partInstanceOrLot && rec.partInstanceOrLot.toLowerCase().includes(q)) ||
          (rec.serialNumber && rec.serialNumber.toLowerCase().includes(q)) ||
          (rec.performedBy && rec.performedBy.toLowerCase().includes(q)) ||
          (rec.note && rec.note.toLowerCase().includes(q));
        if (!matchSearch) return false;
      }

      // 2. Tool ID filter
      if (tableToolFilter !== 'ALL' && rec.partCode !== tableToolFilter) {
        return false;
      }

      // 3. Operator filter
      if (tableOperatorFilter !== 'ALL' && rec.performedBy !== tableOperatorFilter) {
        return false;
      }

      // 4. Line filter
      if (tableLineFilter !== 'ALL') {
        const rLine = rec.lineId || rec.lineLastUsed;
        if (rLine !== tableLineFilter) return false;
      }

      // 5. Status filter
      if (tableStatusFilter !== 'ALL') {
        const itemKey = resolveUnifiedStatusKey(rec);
        if (tableStatusFilter === 'READY TO USE' || tableStatusFilter === 'READY') {
          if (itemKey !== 'READY') return false;
        } else if (tableStatusFilter === 'WAITING REGRIND' || tableStatusFilter === 'WAITING') {
          if (itemKey !== 'WAITING') return false;
        } else if (tableStatusFilter === 'MAXIMUM REGRIND' || tableStatusFilter === 'SCRAP') {
          if (itemKey !== 'SCRAP') return false;
        } else if (itemKey !== tableStatusFilter) {
          return false;
        }
      }

      // 6. Date Range filter
      if (historyStartDate || historyEndDate) {
        const recDate = rec.regrindDate || (rec as any).scheduledDate || (rec.timestamp ? rec.timestamp.substring(0, 10) : '');
        if (!isDateInSelectedRange(recDate, historyStartDate, historyEndDate)) {
          return false;
        }
      }

      return true;
    });

    // Always sort newest-first so newly queued / updated jobs appear immediately at Row #1
    return [...filtered].sort((a, b) => {
      const aDate = a.regrindDate || (a as any).scheduledDate || (a.timestamp ? a.timestamp.slice(0, 10) : '');
      const bDate = b.regrindDate || (b as any).scheduledDate || (b.timestamp ? b.timestamp.slice(0, 10) : '');
      if (bDate !== aDate) return bDate.localeCompare(aDate);

      const aTime = new Date(a.timestamp || a.completedDate || 0).getTime() || 0;
      const bTime = new Date(b.timestamp || b.completedDate || 0).getTime() || 0;
      if (bTime !== aTime) return bTime - aTime;

      return (b.jobCode || b.id || '').localeCompare(a.jobCode || a.id || '');
    });
  }, [
    historyRecords,
    tableSearch,
    tableToolFilter,
    tableOperatorFilter,
    tableLineFilter,
    tableStatusFilter,
    historyStartDate,
    historyEndDate
  ]);

  const handleExportCSV = () => {
    if (filteredHistory.length === 0) {
      setNotification({
        type: 'warning',
        message: isEnglish ? 'No records available to export to CSV' : 'ไม่มีข้อมูลสำหรับส่งออก CSV'
      });
      return;
    }

    let csvContent = 'data:text/csv;charset=utf-8,\uFEFF';
    csvContent += 'No,Status,JobCode,WorkOrder,Date,Line,DieCode,PartCode,PartName,Operator,PreviousLengthMm,GrindRemovedMm,ResultLengthMm,CycleCount,MaxCycles,QCResult,Remarks,NewPrice,ScrapClassification,RemainingLifePct,ReplacementCostThb,UtilizedValueThb,PrematureScrapLossThb,RepairCost,NetSaving,SavingPercent\n';

    filteredHistory.forEach((rec, idx) => {
      const partMaster = findMatchingPartMaster(partMasters, rec.partCode, rec.partName);
      const exchangeRate = storageService.getUsdExchangeRate();
      const canonicalPm = partMaster
        ? resolveCanonicalPartSpecs(partMaster, {
            lineId: rec.lineId,
            exchangeRate
          })
        : undefined;
      const qty = Math.max(1, rec.quantity || 1);
      const isScrapRow = resolveUnifiedStatusKey(rec) === 'SCRAP';
      const scrapVal = resolveRecordScrapValuation(rec, partMaster, exchangeRate);
      const explicitNewPrice = Number(rec.replacementCostThb || rec.newPartPriceTotal || rec.newPartPriceThb || 0);
      const newPrice = isScrapRow && scrapVal.replacementCostThb > 0
        ? scrapVal.replacementCostThb
        : explicitNewPrice > 0
        ? explicitNewPrice
        : (canonicalPm ? Number((canonicalPm.purchasePriceThb * qty).toFixed(2)) : 0);
      const repairCost = isScrapRow ? 0 : (rec.cost || 0) + (rec.sparePartsCost || 0);
      const netSaving = isScrapRow ? 0 : (newPrice > 0 ? Math.max(0, newPrice - repairCost) : 0);
      const savingPercent = isScrapRow ? '0% (SCRAP)' : (newPrice > 0 ? ((netSaving / newPrice) * 100).toFixed(1) + '%' : '0%');

      const row = [
        idx + 1,
        `"${rec.status || 'READY'}"`,
        `"${rec.jobCode || ''}"`,
        `"${rec.workOrder || ''}"`,
        `"${rec.regrindDate || (rec.timestamp ? rec.timestamp.substring(0, 10) : '')}"`,
        `"${rec.lineId || rec.lineLastUsed || ''}"`,
        `"${rec.dieCode || rec.finDie || ''}"`,
        `"${rec.partCode || ''}"`,
        `"${rec.partName || ''}"`,
        `"${rec.performedBy || ''}"`,
        rec.previousLength !== undefined ? rec.previousLength.toFixed(2) : (rec.beforeGrindMm !== undefined ? rec.beforeGrindMm.toFixed(2) : ''),
        rec.actualGrindingRemovedMm !== undefined ? rec.actualGrindingRemovedMm.toFixed(3) : (rec.grindAmountMm !== undefined ? rec.grindAmountMm.toFixed(3) : ''),
        rec.currentLength !== undefined ? rec.currentLength.toFixed(2) : (rec.afterGrindMm !== undefined ? rec.afterGrindMm.toFixed(2) : ''),
        rec.regrindCountAfter || rec.regrindCycleCount || 1,
        rec.maxAllowedCycles || 4,
        `"${rec.inspectionResult || rec.inspectionStatus || 'PASSED'}"`,
        `"${(rec.note || '').replace(/"/g, '""')}"`,
        newPrice.toFixed(2),
        isScrapRow ? scrapVal.scrapClassification : '',
        isScrapRow ? scrapVal.remainingLifePctBeforeScrap.toFixed(1) : '',
        isScrapRow ? scrapVal.replacementCostThb.toFixed(2) : '',
        isScrapRow ? scrapVal.utilizedValueThb.toFixed(2) : '',
        isScrapRow ? scrapVal.prematureScrapLossThb.toFixed(2) : '',
        repairCost.toFixed(2),
        netSaving.toFixed(2),
        savingPercent
      ];
      csvContent += row.join(',') + '\n';
    });

    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `FinDie_MasterLogs_${new Date().toISOString().substring(0, 10)}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="w-full h-full flex-1 min-h-0 flex flex-col overflow-hidden font-sans text-slate-100">
      {/* Toast Notification */}
      {notification && (
        <div
          className={`fixed top-4 right-4 z-50 p-4 rounded-2xl shadow-2xl border flex items-center gap-3 font-mono text-xs animate-bounce ${
            notification.type === 'success'
              ? 'bg-emerald-950/95 border-emerald-500 text-emerald-200'
              : notification.type === 'warning'
              ? 'bg-amber-950/95 border-amber-500 text-amber-200'
              : 'bg-rose-950/95 border-rose-500 text-rose-200'
          }`}
        >
          {notification.type === 'success' ? (
            <CheckCircle2 className="w-5 h-5 text-emerald-400" />
          ) : notification.type === 'warning' ? (
            <AlertTriangle className="w-5 h-5 text-amber-400" />
          ) : (
            <AlertCircle className="w-5 h-5 text-rose-400" />
          )}
          <span>{notification.message}</span>
          <button onClick={() => setNotification(null)} className="ml-2 text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Container: Full-Height Log Records */}
      <div className="flex-1 min-h-0 flex flex-col bg-[#0c1018]/95 border border-white/10 rounded-2xl p-3 sm:p-3.5 shadow-2xl backdrop-blur-2xl gap-2.5">
        {/* Header & Filter Toolbar */}
        <div className="shrink-0 flex flex-col xl:flex-row xl:items-center justify-between gap-2 border-b border-white/10 pb-2.5">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-cyan-500/20 text-cyan-400 border border-cyan-500/30">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm sm:text-base font-black text-white tracking-wide">
                  {isEnglish
                    ? 'Master Regrind & Scrap History Logs'
                    : 'รายการ Log ประวัติงานเจียระไน & รายการคัดทิ้งทั้งหมด (Unified Master Logs)'}
                </h1>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-cyan-500/20 text-cyan-300 font-mono border border-cyan-500/30 whitespace-nowrap">
                  {filteredHistory.length} {isEnglish ? 'Records' : 'รายการ'}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5">
                {isEnglish
                  ? 'Complete tool sharpening, QC approval, and scrap audit log across all production lines (E1–E5)'
                  : 'ฐานข้อมูลบันทึกประวัติการลับคม, ตรวจรับ QC, และคัดทิ้งแม่พิมพ์ทุกไลน์ (E1–E5) ครบถ้วน 100%'}
              </p>
            </div>
          </div>
        </div>

        {/* Filter Bar */}
        <div className="shrink-0 flex items-center gap-2 flex-wrap bg-slate-950/80 p-2 rounded-xl border border-white/5">
          {/* Search Bar */}
          <div className="relative flex-1 min-w-[200px] sm:min-w-[240px]">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-slate-400" />
            <input
              type="text"
              placeholder={isEnglish ? 'Search Tool ID, Operator, Job Code, Lot...' : 'ค้นหา Tool ID, ชื่อช่าง, Job Code, Lot...'}
              value={tableSearch}
              onChange={e => setTableSearch(e.target.value)}
              className="w-full bg-slate-900 border border-slate-700 rounded-lg pl-8 pr-2.5 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:border-cyan-500 focus:outline-none"
            />
          </div>

          {/* Tool ID Filter */}
          <select
            value={tableToolFilter}
            onChange={e => setTableToolFilter(e.target.value)}
            className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-cyan-300 focus:border-cyan-500 focus:outline-none font-bold cursor-pointer max-w-[180px]"
            title={isEnglish ? 'Filter by Tool ID' : 'กรองตามรหัสพั้นช์/ดาย (Tool ID)'}
          >
            <option value="ALL">{isEnglish ? 'All Tools' : 'ทุก Tool ID (All Tools)'}</option>
            {availableToolOptions.map(tool => (
              <option key={tool.code} value={tool.code}>
                {tool.label}
              </option>
            ))}
          </select>

          {/* Operator Filter */}
          <select
            value={tableOperatorFilter}
            onChange={e => setTableOperatorFilter(e.target.value)}
            className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-amber-300 focus:border-cyan-500 focus:outline-none font-bold cursor-pointer max-w-[180px]"
            title={isEnglish ? 'Filter by Operator' : 'กรองตามชื่อช่างผู้เจียร (Operator Name)'}
          >
            <option value="ALL">{isEnglish ? 'All Operators' : 'ทุกช่างเจียร (All Operators)'}</option>
            {availableOperatorOptions.map(op => (
              <option key={op} value={op}>
                👤 {op}
              </option>
            ))}
          </select>

          {/* Line Filter */}
          <select
            value={tableLineFilter}
            onChange={e => setTableLineFilter(e.target.value)}
            className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none font-bold cursor-pointer"
          >
            <option value="ALL">{isEnglish ? 'All Lines (E1–E5)' : 'ทุกลายน์ (All Lines)'}</option>
            {linesList.map(l => (
              <option key={l} value={l}>
                LINE {l}
              </option>
            ))}
          </select>

          {/* Status Filter (Canonical Operational States) */}
          <select
            value={tableStatusFilter}
            onChange={e => setTableStatusFilter(e.target.value)}
            className="bg-slate-900 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-slate-100 focus:border-cyan-500 focus:outline-none font-bold cursor-pointer"
          >
            <option value="ALL">{isEnglish ? 'All Statuses' : 'ทุกสถานะ'}</option>
            <option value="EMERGENCY">{isEnglish ? '🚨 Urgent #1' : '🚨 ด่วน #1'}</option>
            <option value="IN_PROCESS">{isEnglish ? '⚡ Grinding' : '⚡ กำลังเจียร'}</option>
            <option value="WAITING">{isEnglish ? '⏳ Waiting' : '⏳ รอคิวเจียร'}</option>
            <option value="POSTPONED">{isEnglish ? '🟡 Postponed' : '🟡 งานเลื่อน'}</option>
            <option value="READY">{isEnglish ? '🔵 Ready for QC' : '🔵 รอตรวจ QC'}</option>
            <option value="COMPLETED">{isEnglish ? '🟢 QC Passed' : '🟢 ผ่าน QC'}</option>
            <option value="SCRAP">{isEnglish ? '❌ Scrapped' : '❌ คัดทิ้ง'}</option>
          </select>

          {/* Daily / Weekly / Monthly Quick Filter + Custom Date Range Picker */}
          <DateRangeFilter
            startDate={historyStartDate}
            endDate={historyEndDate}
            onChangeRange={(s, e) => {
              setHistoryStartDate(s);
              setHistoryEndDate(e);
            }}
            maxDaysAllowed={366}
            compact={true}
            showPeriodPresets={true}
          />

          {/* Clear Filters Button */}
          {(tableSearch ||
            tableToolFilter !== 'ALL' ||
            tableOperatorFilter !== 'ALL' ||
            tableLineFilter !== 'ALL' ||
            tableStatusFilter !== 'ALL' ||
            historyStartDate ||
            historyEndDate) && (
            <button
              type="button"
              onClick={() => {
                setTableSearch('');
                setTableToolFilter('ALL');
                setTableOperatorFilter('ALL');
                setTableLineFilter('ALL');
                setTableStatusFilter('ALL');
                setHistoryStartDate('');
                setHistoryEndDate('');
              }}
              className="px-2.5 py-1.5 bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/40 rounded-lg text-xs font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
              title={isEnglish ? 'Clear all filters' : 'ล้างตัวกรองทั้งหมด'}
            >
              <X className="w-3.5 h-3.5" />
              <span>{isEnglish ? 'Clear' : 'ล้างค่า'}</span>
            </button>
          )}

          {/* Excel Export */}
          <button
            type="button"
            onClick={() => exportRegrindingHistoryExcel(filteredHistory, tableLineFilter, language)}
            className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold flex items-center gap-1.5 shadow-sm active:scale-95 transition-all cursor-pointer ml-auto whitespace-nowrap"
            title={isEnglish ? 'Export Excel Report (.xlsx)' : 'ส่งออกรายงาน Excel (.xlsx)'}
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            <span>Excel</span>
          </button>
        </div>

        {/* Master Log Table - Full 24 Column Engineering Matrix (Stretches to Fill Remaining Height) */}
        <div className="flex-1 min-h-0 overflow-auto custom-scrollbar rounded-xl border border-white/10 bg-slate-950/40">
          <table className="w-full min-w-max text-left text-[11px] border-collapse">
            <thead className="sticky top-0 z-10 bg-[#090d16] text-slate-300 font-mono border-b border-slate-800 shadow-md">
              <tr>
                <th className="px-2 py-2.5 text-center w-9">#</th>
                <th className="px-2 py-2.5 text-center whitespace-nowrap">{isEnglish ? 'Status' : 'สถานะ'}</th>
                <th className="px-2 py-2.5 whitespace-nowrap">{isEnglish ? 'Job Code' : 'รหัสใบงาน'}</th>
                <th className="px-2 py-2.5 whitespace-nowrap">{isEnglish ? 'Scheduled' : 'วันที่ลงคิว'}</th>
                <th className="px-2 py-2.5 whitespace-nowrap">{isEnglish ? 'Completed' : 'วันที่เสร็จ'}</th>
                <th className="px-2 py-2.5 text-center whitespace-nowrap">{isEnglish ? 'Line' : 'ไลน์'}</th>
                <th className="px-2 py-2.5 whitespace-nowrap">{isEnglish ? 'Die Code' : 'แม่พิมพ์'}</th>
                <th className="px-2 py-2.5 whitespace-nowrap">{isEnglish ? 'Part Name' : 'ชื่อชิ้นงาน'}</th>
                <th className="px-2 py-2.5 whitespace-nowrap">{isEnglish ? 'Drawing No.' : 'เลขแบบ'}</th>
                <th className="px-2 py-2.5 text-center whitespace-nowrap">{isEnglish ? 'Qty' : 'จำนวน'}</th>
                <th className="px-2 py-2.5 text-right whitespace-nowrap">{isEnglish ? 'New Spec' : 'สเปคใหม่'}</th>
                <th className="px-2 py-2.5 text-right whitespace-nowrap">{isEnglish ? 'Before' : 'ก่อนเจียร'}</th>
                <th className="px-2 py-2.5 text-right whitespace-nowrap">{isEnglish ? 'After' : 'หลังเจียร'}</th>
                <th className="px-2 py-2.5 text-right whitespace-nowrap">{isEnglish ? 'Min Limit' : 'ขนาดต่ำสุด'}</th>
                <th className="px-2 py-2.5 whitespace-nowrap">{isEnglish ? 'Reason' : 'สาเหตุ'}</th>
                <th className="px-2 py-2.5 text-center whitespace-nowrap">{isEnglish ? 'Time (min)' : 'เวลาเจียร (นาที)'}</th>
                <th className="px-2 py-2.5 text-right whitespace-nowrap">{isEnglish ? 'Labor Cost' : 'ค่าแรง'}</th>
                <th className="px-2 py-2.5 text-right whitespace-nowrap">{isEnglish ? 'New Price' : 'ราคาซื้อใหม่'}</th>
                <th className="px-2 py-2.5 text-right whitespace-nowrap text-rose-300">{isEnglish ? 'Scrap Loss' : 'มูลค่าคัดทิ้ง'}</th>
                <th className="px-2 py-2.5 text-right whitespace-nowrap">{isEnglish ? 'Net Saving' : 'ประหยัดสุทธิ'}</th>
                <th className="px-2 py-2.5 text-center whitespace-nowrap">{isEnglish ? 'Saving %' : 'ประหยัด %'}</th>
                <th className="px-2 py-2.5 whitespace-nowrap">{isEnglish ? 'Operator' : 'ช่างเจียร'}</th>
                <th className="px-2 py-2.5 whitespace-nowrap">{isEnglish ? 'Remarks' : 'หมายเหตุ'}</th>
                <th className="px-2 py-2.5 text-center whitespace-nowrap">{isEnglish ? 'Actions' : 'จัดการ'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/80 bg-slate-950/40 font-mono">
              {filteredHistory.length === 0 ? (
                <tr>
                  <td colSpan={24} className="p-8 text-center text-slate-400 font-sans">
                    <p className="text-sm font-medium">
                      {isEnglish
                        ? 'No regrind or scrap records match your current search or period filters'
                        : 'ไม่พบข้อมูลงานเจียระไนในช่วงเวลาหรือเงื่อนไขที่เลือก'}
                    </p>
                    {(tableSearch ||
                      tableToolFilter !== 'ALL' ||
                      tableOperatorFilter !== 'ALL' ||
                      tableLineFilter !== 'ALL' ||
                      tableStatusFilter !== 'ALL' ||
                      historyStartDate ||
                      historyEndDate) && (
                      <button
                        type="button"
                        onClick={() => {
                          setTableSearch('');
                          setTableToolFilter('ALL');
                          setTableOperatorFilter('ALL');
                          setTableLineFilter('ALL');
                          setTableStatusFilter('ALL');
                          setHistoryStartDate('');
                          setHistoryEndDate('');
                        }}
                        className="mt-3 px-3.5 py-1.5 bg-cyan-600/20 hover:bg-cyan-600/30 text-cyan-300 border border-cyan-500/40 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>{isEnglish ? 'Show All Records' : 'แสดงทั้งหมด'}</span>
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                filteredHistory.slice(0, tablePageSize).map((rec, idx) => {
                  const partMaster = findMatchingPartMaster(partMasters, rec.partCode, rec.partName);
                  const canonicalPm = partMaster
                    ? resolveCanonicalPartSpecs(partMaster, {
                        lineId: rec.lineId,
                        exchangeRate: storageService.getUsdExchangeRate()
                      })
                    : undefined;
                  
                  // Calculations for 20 fields
                  const drawingNo = rec.drawingNo || rec.drawingNumber || partMaster?.drawingNumber || (rec.partCode ? rec.partCode.replace(/^[A-Z0-9]+-/, '') : 'DWG-PB-001');
                  const qty = rec.quantity || 1;
                  const newSpec = rec.newSpecMm !== undefined ? rec.newSpecMm : (canonicalPm?.nominalLengthMm ?? 0);
                  const currentH = rec.previousLength !== undefined ? rec.previousLength : (rec.beforeGrindMm || newSpec);
                  const afterH = rec.currentLength !== undefined ? rec.currentLength : (rec.afterGrindMm || currentH);
                  const scrapLimit = rec.scrapLimitMm !== undefined ? rec.scrapLimitMm : (canonicalPm?.minAllowedLengthMm ?? 0);
                  
                  const reasonLabel = rec.defectReason
                    ? (isEnglish
                        ? (rec.defectReason === 'NORMAL_WEAR' ? 'NORMAL WEAR'
                          : rec.defectReason === 'BURR_EXCESSIVE' ? 'EXCESSIVE BURR'
                          : rec.defectReason === 'CHIPPED' ? 'CHIPPED EDGE'
                          : rec.defectReason === 'GALLING_SCRATCHED' ? 'GALLING / SCRATCHED'
                          : rec.defectReason === 'OUT_OF_TOLERANCE' ? 'OUT OF SPEC (BELOW MIN)'
                          : rec.defectReason === 'BROKEN' ? 'BROKEN / DAMAGED'
                          : rec.defectReason)
                        : (rec.defectReason === 'NORMAL_WEAR' ? 'NORMAL WEAR (สึกหรอปกติ)'
                          : rec.defectReason === 'BURR_EXCESSIVE' ? 'BURR EXCESSIVE (ครีบสูงเกิน)'
                          : rec.defectReason === 'CHIPPED' ? 'CHIPPED (คมบิ่น/กะเทาะ)'
                          : rec.defectReason === 'GALLING_SCRATCHED' ? 'GALLING (ผิวเป็นรอย/เศษติด)'
                          : rec.defectReason === 'OUT_OF_TOLERANCE' ? 'OUT OF SPEC (หลุดสเปค Min)'
                          : rec.defectReason === 'BROKEN' ? 'BROKEN (แตกหักชำรุด)'
                          : rec.defectReason))
                    : (isEnglish ? 'NORMAL WEAR' : 'NORMAL WEAR (สึกหรอปกติ)');

                  const statusKey = resolveUnifiedStatusKey(rec);
                  const isScrapRow = statusKey === 'SCRAP';

                  const laborMinutes = isScrapRow
                    ? 0
                    : rec.laborTimeMinutes !== undefined
                    ? rec.laborTimeMinutes
                    : Math.round((rec.laborHours !== undefined ? rec.laborHours : 1) * 60);

                  const laborCost = isScrapRow
                    ? 0
                    : rec.laborCostThb !== undefined
                    ? rec.laborCostThb
                    : rec.costBreakdownSnapshot?.step2TotalLaborCost !== undefined
                    ? rec.costBreakdownSnapshot.step2TotalLaborCost
                    : CostSavingCalculationService.calculateTrueJobCostStepByStep(
                        CostSavingCalculationService.buildTrueJobCostInputFromProfile(
                          costSavingService.getActiveTrueCostProfile(),
                          {
                            totalHours: laborMinutes / 60,
                            quantityPieces: qty,
                            newPurchasePricePerPiece: 0,
                            overrides: rec.costOverrides
                          }
                        )
                      ).step2TotalLaborCost;

                  const exchangeRate = storageService.getUsdExchangeRate();
                  const scrapVal = resolveRecordScrapValuation(rec, partMaster, exchangeRate);
                  const explicitNewPrice = Number(rec.replacementCostThb || rec.newPartPriceTotal || rec.newPartPriceThb || 0);
                  const newPrice = isScrapRow && scrapVal.replacementCostThb > 0
                    ? scrapVal.replacementCostThb
                    : explicitNewPrice > 0
                    ? explicitNewPrice
                    : (canonicalPm ? Number((canonicalPm.purchasePriceThb * qty).toFixed(2)) : 0);

                  const spareCost = isScrapRow ? 0 : (rec.sparePartsCost !== undefined ? Number(rec.sparePartsCost) : 0);
                  const netSaving = isScrapRow
                    ? 0
                    : rec.netSavingThb !== undefined
                    ? rec.netSavingThb
                    : (newPrice > 0 ? Math.max(0, newPrice - (laborCost + spareCost)) : 0);

                  const savingPct = isScrapRow
                    ? (isEnglish ? '0% (Scrap)' : '0% (คัดทิ้ง)')
                    : rec.savingPercent !== undefined
                    ? (typeof rec.savingPercent === 'number' ? `${rec.savingPercent.toFixed(1)}%` : rec.savingPercent)
                    : (newPrice > 0 ? `${((netSaving / newPrice) * 100).toFixed(1)}%` : '0%');

                  const operator = rec.performedBy || rec.technicianName || 'Thanakorn Phonpayung';
                  const noteText = rec.note || rec.remarks || (isEnglish ? 'Sharpened with CBN #400 wheel' : 'ลับคมด้วยหิน CBN #400');

                  return (
                  <tr key={rec.id ? `log-${rec.id}-${idx}` : `idx-${idx}`} className="hover:bg-white/[0.04] transition-colors">
                    {/* 1. Row No */}
                    <td className="px-2 py-2 text-center font-bold text-cyan-400/80">
                      {idx + 1}
                    </td>

                    {/* 2. Status */}
                    <td className="px-2 py-2 text-center whitespace-nowrap">
                      {(() => {
                        const meta = getUnifiedStatusMeta(rec, language);
                        return (
                          <span
                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10.5px] font-mono font-bold whitespace-nowrap shadow-sm ${
                              meta.pillClass || meta.badgeClass
                            }`}
                            title={meta.label}
                          >
                            <span>{meta.icon}</span>
                            <span>{meta.shortLabel}</span>
                          </span>
                        );
                      })()}
                    </td>

                    {/* 3. Job Code */}
                    <td className="px-2 py-2 whitespace-nowrap">
                      <span className="font-bold text-cyan-300 block text-xs">{rec.jobCode || 'N/A'}</span>
                    </td>

                    {/* 4. Scheduled Date */}
                    <td className="px-2 py-2 text-slate-300 text-[11px] whitespace-nowrap">
                      {rec.regrindDate || (rec.timestamp ? rec.timestamp.substring(0, 10) : '-')}
                    </td>

                    {/* 4.1. Grind Finished Date */}
                    <td className="px-2 py-2 whitespace-nowrap">
                      {(() => {
                        const isFinished = statusKey === 'READY' || statusKey === 'COMPLETED' || statusKey === 'SCRAP';
                        return isFinished && rec.completedDate ? (
                          <span className="text-emerald-300 font-bold flex items-center gap-1">
                            <span>✓</span>
                            <span>{rec.completedDate.length >= 10 ? rec.completedDate.substring(0, 10) : rec.completedDate}</span>
                          </span>
                        ) : (
                          <span className="text-slate-500 font-mono text-[10px]">-</span>
                        );
                      })()}
                    </td>

                    {/* 5. Line */}
                    <td className="px-2 py-2 text-center whitespace-nowrap">
                      <span className="text-white font-bold block text-xs">{rec.lineId || rec.lineLastUsed || 'E1'}</span>
                    </td>

                    {/* 6. Die Code */}
                    <td className="px-2 py-2 text-slate-300 font-bold whitespace-nowrap">
                      {rec.dieCode || rec.finDie || 'FD-E1-07'}
                    </td>

                    {/* 7. Part Name */}
                    <td className="px-2 py-2 font-sans whitespace-nowrap">
                      <span className="font-bold text-slate-100 block text-xs">{rec.partName}</span>
                      <span className="text-[10px] text-cyan-400 font-mono">{rec.partCode}</span>
                    </td>

                    {/* 8. Drawing Code */}
                    <td className="px-2 py-2 font-mono text-cyan-200 font-bold whitespace-nowrap">
                      {drawingNo}
                    </td>

                    {/* 9. Qty */}
                    <td className="px-2 py-2 text-center font-bold text-slate-200 whitespace-nowrap">
                      {qty}
                    </td>

                    {/* 10. New Spec mm */}
                    <td className="px-2 py-2 text-right font-bold text-slate-300 whitespace-nowrap">
                      {newSpec.toFixed(2)} mm
                    </td>

                    {/* 11. Current Height mm */}
                    <td className="px-2 py-2 text-right font-bold text-amber-300 whitespace-nowrap">
                      {currentH.toFixed(2)} mm
                    </td>

                    {/* 12. Height After Regrind mm */}
                    <td className="px-2 py-2 text-right font-bold text-emerald-400 whitespace-nowrap">
                      {afterH.toFixed(2)} mm
                    </td>

                    {/* 13. Scrap Limit mm */}
                    <td className="px-2 py-2 text-right font-bold text-rose-400 whitespace-nowrap">
                      {scrapLimit.toFixed(2)} mm
                    </td>

                    {/* 14. Defect / Grind Reason */}
                    <td className="px-2 py-2 whitespace-nowrap">
                      <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-slate-800 text-amber-300 border border-slate-700">
                        {reasonLabel}
                      </span>
                    </td>

                    {/* 15. Labor Time (Minutes strictly) */}
                    <td className={`px-2 py-2 text-center font-bold whitespace-nowrap tabular-nums ${isScrapRow ? 'text-slate-500' : 'text-sky-300'}`}>
                      {laborMinutes}
                    </td>

                    {/* 16. Labor Cost THB */}
                    <td className={`px-2 py-2 text-right font-bold whitespace-nowrap tabular-nums ${isScrapRow ? 'text-slate-500' : 'text-amber-300'}`}>
                      ฿{laborCost.toLocaleString()}
                    </td>

                    {/* 17. New Part Price THB */}
                    <td className={`px-2 py-2 text-right font-bold whitespace-nowrap tabular-nums ${isScrapRow ? 'text-amber-300' : 'text-slate-200'}`}>
                      ฿{newPrice.toLocaleString()}
                    </td>

                    {/* 17.5. Dedicated Scrap Loss Valuation (Premature Loss vs Replacement) */}
                    <td className="px-2 py-2 text-right whitespace-nowrap tabular-nums">
                      {!isScrapRow ? (
                        <span className="text-slate-600">—</span>
                      ) : scrapVal.scrapClassification === 'PREMATURE_SCRAP' ? (
                        <div className="leading-tight" title={
                          isEnglish
                            ? `Premature Scrap · Remaining ${scrapVal.remainingLifePctBeforeScrap}% | Replacement ฿${scrapVal.replacementCostThb.toLocaleString()} | Utilized ฿${scrapVal.utilizedValueThb.toLocaleString()}`
                            : `ทิ้งก่อนครบอายุ · เหลือ ${scrapVal.remainingLifePctBeforeScrap}% | งบซื้อใหม่ ฿${scrapVal.replacementCostThb.toLocaleString()} | ใช้งานไปแล้ว ฿${scrapVal.utilizedValueThb.toLocaleString()}`
                        }>
                          <span className="block font-bold text-rose-400">
                            ฿{scrapVal.prematureScrapLossThb.toLocaleString(undefined, { minimumFractionDigits: Number.isInteger(scrapVal.prematureScrapLossThb) ? 0 : 2, maximumFractionDigits: 2 })}
                          </span>
                          <span className="block text-[9.5px] font-sans text-slate-400">
                            {isEnglish
                              ? `New ฿${Math.round(scrapVal.replacementCostThb).toLocaleString()} · ${scrapVal.remainingLifePctBeforeScrap}% left`
                              : `ซื้อใหม่ ฿${Math.round(scrapVal.replacementCostThb).toLocaleString()} · เหลือ ${scrapVal.remainingLifePctBeforeScrap}%`}
                          </span>
                        </div>
                      ) : (
                        <div className="leading-tight" title={
                          isEnglish
                            ? `Normal EOL · Replacement Budget ฿${scrapVal.replacementCostThb.toLocaleString()}`
                            : `หมดอายุตามรอบปกติ · งบซื้อใหม่ทดแทน ฿${scrapVal.replacementCostThb.toLocaleString()}`
                        }>
                          <span className="block font-bold text-amber-300">
                            {isEnglish ? '฿0 (EOL)' : '฿0 (ครบอายุ)'}
                          </span>
                          <span className="block text-[9.5px] font-sans text-slate-400">
                            {isEnglish
                              ? `New ฿${Math.round(scrapVal.replacementCostThb).toLocaleString()}`
                              : `ซื้อใหม่ ฿${Math.round(scrapVal.replacementCostThb).toLocaleString()}`}
                          </span>
                        </div>
                      )}
                    </td>

                    {/* 18. Net Saving THB */}
                    <td className={`px-2 py-2 text-right font-bold whitespace-nowrap tabular-nums ${isScrapRow ? 'text-rose-400' : 'text-emerald-400'}`}>
                      {isScrapRow ? (
                        <span title={isEnglish ? 'Non-regrindable / Replacement required' : 'ซ่อมไม่ได้ / ต้องเบิกซื้อใหม่ทดแทน'}>
                          ฿0
                        </span>
                      ) : (
                        `฿${netSaving.toLocaleString()}`
                      )}
                    </td>

                    {/* 19. Saving % */}
                    <td className={`px-2 py-2 text-center font-bold whitespace-nowrap tabular-nums ${isScrapRow ? 'text-rose-400 text-[10px]' : 'text-cyan-300'}`}>
                      {savingPct}
                    </td>

                    {/* 20. Operator Name */}
                    <td className="px-2 py-2 text-slate-200 font-sans whitespace-nowrap">
                      👤 {operator}
                    </td>

                    {/* 21. Remarks / Notes */}
                    <td className="px-2 py-2 text-slate-400 font-sans text-[11px] max-w-[200px] truncate" title={noteText}>
                      {noteText}
                    </td>

                    {/* 22. Actions */}
                    <td className="px-2 py-2 text-center whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleOpenTicketModal(rec)}
                        className="p-1.5 bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-300 border border-cyan-500/40 rounded-lg transition-all cursor-pointer flex items-center gap-1 mx-auto"
                        title={isEnglish ? 'View & Edit Ticket' : 'แก้ไข/ดูใบลงคิวงาน'}
                      >
                        <Eye className="w-3.5 h-3.5 text-cyan-400" />
                        <span className="text-[10px] font-bold">{isEnglish ? 'Edit' : 'แก้ไข'}</span>
                      </button>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination bar */}
        {filteredHistory.length > 0 && (
          <div className="shrink-0 flex items-center justify-between text-xs text-slate-400 pt-2 border-t border-white/5 font-mono">
            <span>
              {isEnglish
                ? `Showing 1 to ${Math.min(tablePageSize, filteredHistory.length)} of ${filteredHistory.length} entries`
                : `แสดง 1 ถึง ${Math.min(tablePageSize, filteredHistory.length)} จากทั้งหมด ${filteredHistory.length} รายการ`}
            </span>
            <div className="flex items-center gap-2">
              <span>{isEnglish ? 'Rows per page:' : 'แสดงแถว:'}</span>
              <select
                value={tablePageSize}
                onChange={e => setTablePageSize(Number(e.target.value))}
                className="bg-slate-900 border border-slate-700 rounded px-2 py-0.5 text-white cursor-pointer"
              >
                <option value={15}>15</option>
                <option value={25}>25</option>
                <option value={50}>50</option>
                <option value={100}>100</option>
              </select>
            </div>
          </div>
        )}
      </div>

      {/* Full Record Inspection Modal */}
      {inspectModalRecord && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4"
          onClick={e => e.stopPropagation()}
        >
          <div
            className="bg-[#0b101b] border-2 border-cyan-500/40 rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-2xl animate-scaleIn font-sans"
            onClick={e => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h3 className="text-base font-bold text-white flex items-center gap-2">
                  <FileText className="w-5 h-5 text-cyan-400" />
                  <span>
                    {isEnglish
                      ? `Regrind Job Record: ${inspectModalRecord.jobCode}`
                      : `บันทึกงานเจียระไน: ${inspectModalRecord.jobCode}`}
                  </span>
                </h3>
                <span className="text-xs text-slate-400 font-mono">
                  LINE {inspectModalRecord.lineId || inspectModalRecord.lineLastUsed} • {isEnglish ? 'Die' : 'แม่พิมพ์'}{' '}
                  {inspectModalRecord.dieCode || inspectModalRecord.finDie}
                </span>
              </div>
              <button
                onClick={() => setInspectModalRecord(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div className="bg-slate-950 p-3 rounded-xl border border-slate-800">
                <span className="text-slate-400 block">{isEnglish ? 'Status:' : 'สถานะ:'}</span>
                <span
                  className={`inline-block px-2.5 py-0.5 rounded-full font-bold font-mono text-[11px] mt-1 ${
                    inspectModalRecord.status === 'READY TO USE' || inspectModalRecord.status === 'COMPLETED'
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                      : inspectModalRecord.status === 'SCRAP' || inspectModalRecord.status === 'SCRAPPED'
                      ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                      : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                  }`}
                >
                  {getUnifiedStatusMeta(inspectModalRecord, language).label}
                </span>
              </div>
              <div className="bg-slate-950 p-3 rounded-xl border border-slate-800">
                <span className="text-slate-400 block">Serial / Lot:</span>
                <span className="font-mono text-cyan-300 mt-1 block">
                  {inspectModalRecord.partInstanceOrLot || inspectModalRecord.serialNumber || '-'}
                </span>
              </div>
              <div className="bg-slate-950 p-3 rounded-xl border border-slate-800">
                <span className="text-slate-400 block">{isEnglish ? 'Part Name & Code:' : 'ชื่อชิ้นส่วน & รหัส:'}</span>
                <span className="font-bold text-slate-200 mt-1 block">
                  {inspectModalRecord.partName} ({inspectModalRecord.partCode})
                </span>
              </div>
              <div className="bg-slate-950 p-3 rounded-xl border border-slate-800">
                <span className="text-slate-400 block">{isEnglish ? 'Operator:' : 'ช่างผู้ปฏิบัติงาน:'}</span>
                <span className="font-bold text-slate-200 mt-1 block">{inspectModalRecord.performedBy || '-'}</span>
              </div>
              <div className="bg-slate-950 p-3 rounded-xl border border-slate-800">
                <span className="text-slate-400 block">{isEnglish ? 'Before → After Length:' : 'ความยาวก่อน → หลังเจียร:'}</span>
                <span className="font-mono font-bold text-slate-100 mt-1 block">
                  {(inspectModalRecord.previousLength !== undefined
                    ? inspectModalRecord.previousLength
                    : inspectModalRecord.beforeGrindMm || 0
                  ).toFixed(2)}{' '}
                  mm &rarr;{' '}
                  {(inspectModalRecord.currentLength !== undefined
                    ? inspectModalRecord.currentLength
                    : inspectModalRecord.afterGrindMm || 0
                  ).toFixed(2)}{' '}
                  mm
                </span>
              </div>
              <div className="bg-slate-950 p-3 rounded-xl border border-slate-800">
                <span className="text-slate-400 block">{isEnglish ? 'Grind Removed:' : 'ระยะที่เจียรออก:'}</span>
                <span className="font-mono font-bold text-cyan-300 mt-1 block">
                  -{(inspectModalRecord.actualGrindingRemovedMm !== undefined
                    ? inspectModalRecord.actualGrindingRemovedMm
                    : inspectModalRecord.grindAmountMm !== undefined
                    ? inspectModalRecord.grindAmountMm
                    : inspectModalRecord.mmRemovedThisCycle || 0
                  ).toFixed(3)}{' '}
                  mm
                </span>
              </div>
              <div className="bg-slate-950 p-3 rounded-xl border border-slate-800">
                <span className="text-slate-400 block">{isEnglish ? 'Regrind Cycle:' : 'รอบการเจียร:'}</span>
                <span className="font-mono text-slate-200 mt-1 block">
                  {isEnglish ? 'Cycle' : 'รอบที่'} {inspectModalRecord.regrindCountAfter || inspectModalRecord.regrindCycleCount || 1} /{' '}
                  {inspectModalRecord.maxAllowedCycles || 4}
                </span>
              </div>
              <div className="bg-slate-950 p-3 rounded-xl border border-slate-800">
                <span className="text-slate-400 block">{isEnglish ? 'QC Result:' : 'ผลการตรวจรับ QC:'}</span>
                <span className="font-bold text-emerald-400 mt-1 block">
                  {inspectModalRecord.inspectionResult || inspectModalRecord.inspectionStatus || 'PASSED'}
                </span>
              </div>
            </div>

            {(() => {
              const pm = findMatchingPartMaster(partMasters, inspectModalRecord.partCode, inspectModalRecord.partName);
              const exRate = storageService.getUsdExchangeRate();
              const canonical = pm
                ? resolveCanonicalPartSpecs(pm, { lineId: inspectModalRecord.lineId, exchangeRate: exRate })
                : undefined;
              const isScrapRec = resolveUnifiedStatusKey(inspectModalRecord) === 'SCRAP';
              const scrapVal = resolveRecordScrapValuation(inspectModalRecord, pm, exRate);
              const qty = Math.max(1, inspectModalRecord.quantity || 1);
              const unitNew = canonical
                ? canonical.purchasePriceThb
                : (inspectModalRecord.newPartPriceThb !== undefined ? inspectModalRecord.newPartPriceThb / qty : 0);
              const totalNew = isScrapRec
                ? scrapVal.replacementCostThb
                : inspectModalRecord.replacementCostThb !== undefined
                ? inspectModalRecord.replacementCostThb
                : Number((unitNew * qty).toFixed(2));
              const laborMins = inspectModalRecord.laborTimeMinutes !== undefined
                ? inspectModalRecord.laborTimeMinutes
                : Math.round((inspectModalRecord.laborHours !== undefined ? inspectModalRecord.laborHours : 1) * 60);
              const fallbackCalc = !isScrapRec && inspectModalRecord.totalTrueCost === undefined && !inspectModalRecord.costBreakdownSnapshot
                ? CostSavingCalculationService.calculateTrueJobCostStepByStep(
                    CostSavingCalculationService.buildTrueJobCostInputFromProfile(
                      costSavingService.getActiveTrueCostProfile(),
                      {
                        totalHours: laborMins / 60,
                        quantityPieces: qty,
                        newPurchasePricePerPiece: unitNew,
                        overrides: inspectModalRecord.costOverrides
                      }
                    )
                  )
                : undefined;
              const snap = isScrapRec ? undefined : (inspectModalRecord.costBreakdownSnapshot || fallbackCalc);
              const totalGrind = isScrapRec
                ? 0
                : inspectModalRecord.totalTrueCost !== undefined
                ? inspectModalRecord.totalTrueCost
                : (snap?.step5GrandTotalJobCost ?? ((inspectModalRecord.laborCostThb || 0) + (Number(inspectModalRecord.sparePartsCost) || 0)));
              const netSav = isScrapRec
                ? 0
                : inspectModalRecord.netSavingThb !== undefined
                ? inspectModalRecord.netSavingThb
                : (totalNew > 0 ? Math.max(0, Number((totalNew - totalGrind).toFixed(2))) : 0);
              const savPct = isScrapRec ? 0 : (totalNew > 0 ? Number(((netSav / totalNew) * 100).toFixed(1)) : 0);

              return (
                <div className="space-y-2">
                  <CostEquationCard
                    isEnglish={isEnglish}
                    quantity={qty}
                    unitNewPriceThb={totalNew > 0 ? totalNew / qty : unitNew}
                    totalNewPriceThb={totalNew}
                    totalNewPriceUsd={scrapVal.replacementCostUsd}
                    totalGrindCostThb={totalGrind}
                    netSavingThb={netSav}
                    savingPct={savPct}
                    isScrapMode={isScrapRec}
                    scrapClassification={scrapVal.scrapClassification}
                    remainingLifePctBeforeScrap={scrapVal.remainingLifePctBeforeScrap}
                    utilizedValueThb={scrapVal.utilizedValueThb}
                    prematureScrapLossThb={scrapVal.prematureScrapLossThb}
                  />
                  {!isScrapRec && snap && (
                    <div className="bg-slate-950/90 border border-cyan-500/30 rounded-xl p-2.5 font-mono text-[10.5px] space-y-1 tabular-nums">
                      <div className="flex items-center justify-between border-b border-white/10 pb-1 text-slate-300">
                        <span className="font-bold">
                          {isEnglish ? 'Cost Snapshot Breakdown' : 'รายละเอียดต้นทุนที่บันทึกไว้'}
                        </span>
                        {inspectModalRecord.costProfileName && (
                          <span className="text-[9.5px] text-cyan-300">{inspectModalRecord.costProfileName}</span>
                        )}
                      </div>
                      <div className="flex justify-between text-cyan-300">
                        <span>{isEnglish ? '1. Machine & Power' : '1. เครื่องจักร & ไฟฟ้า'}</span>
                        <span>฿{snap.step1TotalMachineAndPower.toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between text-purple-300">
                        <span>{isEnglish ? `2. Labor (OT ${snap.otMultiplier}x)` : `2. ค่าแรง (OT ${snap.otMultiplier}x)`}</span>
                        <span>฿{snap.step2TotalLaborCost.toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between text-amber-300">
                        <span>{isEnglish ? '3. Wheel & Consumables' : '3. หินเจียร & ของใช้'}</span>
                        <span>฿{snap.step3TotalConsumables.toLocaleString()}</span>
                      </div>
                      <div className="flex justify-between text-blue-300">
                        <span>{isEnglish ? '4. QC & Overhead' : '4. ตรวจ QC & ส่วนกลาง'}</span>
                        <span>฿{snap.step4TotalQcAndOverhead.toLocaleString()}</span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="p-3 bg-slate-950 rounded-xl border border-slate-800 text-xs text-slate-300">
              <span className="text-slate-400 block mb-1 font-bold">{isEnglish ? 'Remarks / Notes:' : 'หมายเหตุ / ข้อมูลเพิ่มเติม:'}</span>
              <p className="italic text-slate-200">
                {inspectModalRecord.note || (isEnglish ? 'No additional remarks' : 'ไม่มีหมายเหตุเพิ่มเติม')}
              </p>
            </div>

            <div className="flex justify-end pt-2">
              <button
                onClick={() => setInspectModalRecord(null)}
                className="px-5 py-2 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                {isEnglish ? 'Close' : 'ปิดหน้าต่าง'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unified Regrind Job Modal */}
      <UnifiedRegrindJobModal
        isOpen={isJobModalOpen}
        existingTicket={editingTicket}
        onClose={() => {
          setIsJobModalOpen(false);
          setEditingTicket(null);
        }}
        onSaved={msg => {
          setIsJobModalOpen(false);
          setEditingTicket(null);
          reloadData();
          setNotification({ type: 'success', message: msg });
        }}
        initialLineId={initialLineId}
        onOpenFullGuide={onNavigate ? () => onNavigate('user-guide') : undefined}
      />
    </div>
  );
};
