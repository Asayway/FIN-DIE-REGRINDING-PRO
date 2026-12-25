import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  Search, 
  Save, 
  CheckCircle2, 
  AlertTriangle, 
  Layers, 
  FileSpreadsheet, 
  X, 
  Edit3, 
  Sliders, 
  Wrench, 
  RotateCcw,
  Check,
  RefreshCw,
  Image as ImageIcon,
  ExternalLink,
  Plus,
  Minus,
  Sparkles,
  ShieldAlert,
  Flame,
  ArrowRight,
  Filter,
  History,
  Send,
  Undo2,
  CheckSquare
} from 'lucide-react';
import {
  ProductionLineId,
  LineActiveConfiguration,
  PartMaster,
  PartRepairStockItem,
  PartWorkpiecePhoto,
  RepairStockIssueRecord
} from '../types';
import { RegrindWorkTicket } from '../types/regrind';
import { storageService } from '../services/storageService';
import { regrindService } from '../services/regrindService';
import { useLanguage } from '../i18n';
import { StageManagementModal } from '../components/common/StageManagementModal';
import { TableHorizontalScrollToolbar, TableSectionTarget } from '../components/common/TableHorizontalScrollToolbar';
import { exportPartRepairStockExcel } from '../utils/excelExport';
import { DEFAULT_STAGE_GROUPS, deriveLogicalStage, sortStagesInOrder } from '../utils/stageUtils';
import { CanonicalStatusKey } from '../utils/statusHelper';
import { buildRepairStockRows, ComputedRepairStockRow } from '../utils/repairStockSync';

interface LineColDefinition {
  id: ProductionLineId;
  label: string;
  headerName: string;
  subName: string;
}

const LINE_COLUMNS: LineColDefinition[] = [
  { id: 'E1', label: 'E1', headerName: 'E1', subName: 'Ø7 Slit' },
  { id: 'E2', label: 'E2', headerName: 'E2', subName: 'Ø5 Slit' },
  { id: 'E3-1', label: 'E3-1', headerName: 'E3-1', subName: 'Slit 3P' },
  { id: 'E3-2', label: 'E3-2', headerName: 'E3-2', subName: 'WL+ 4P' },
  { id: 'E3-3', label: 'E3-3', headerName: 'E3-3', subName: 'New Cor 4P' },
  { id: 'E4', label: 'E4', headerName: 'E4', subName: 'Ø5 Slit' },
  { id: 'E5', label: 'E5', headerName: 'E5', subName: 'Ø5 Slit' },
];

interface StockQuantityMatrixViewProps {
  onNavigateToMaster?: () => void;
}

export const StockQuantityMatrixView: React.FC<StockQuantityMatrixViewProps> = ({
  onNavigateToMaster
}) => {
  const { language } = useLanguage();
  const isEn = language === 'EN' || language === 'DUAL';
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const tableElRef = useRef<HTMLTableElement>(null);
  const sec1Ref = useRef<HTMLTableCellElement>(null);
  const sec2Ref = useRef<HTMLTableCellElement>(null);
  const sec3Ref = useRef<HTMLTableCellElement>(null);
  const sec4Ref = useRef<HTMLTableCellElement>(null);
  const sec5Ref = useRef<HTMLTableCellElement>(null);

  const scrollSections = useMemo<TableSectionTarget[]>(
    () => [
      { id: 'sec1', label: isEn ? '1. Part Info' : '1. ชิ้นส่วน', thRef: sec1Ref },
      { id: 'sec2', label: isEn ? '2. Repair Status' : '2. สถานะซ่อม (7 ช่อง)', thRef: sec2Ref },
      { id: 'sec3', label: isEn ? '3. Line Allocation' : '3. สต็อกแยกไลน์', thRef: sec3Ref },
      { id: 'sec4', label: isEn ? '4. Safety Buffer' : '4. เกณฑ์สำรอง', thRef: sec4Ref },
      { id: 'sec5', label: isEn ? '5. Remarks' : '5. หมายเหตุ', thRef: sec5Ref }
    ],
    [isEn]
  );

  const [lines, setLines] = useState<LineActiveConfiguration[]>([]);
  const [partMasters, setPartMasters] = useState<PartMaster[]>([]);
  const [queueTickets, setQueueTickets] = useState<RegrindWorkTicket[]>([]);
  const [storedRepairStocks, setStoredRepairStocks] = useState<Record<string, PartRepairStockItem>>({});
  const [issueRecords, setIssueRecords] = useState<RepairStockIssueRecord[]>([]);
  const [workpiecePhotos, setWorkpiecePhotos] = useState<Record<string, PartWorkpiecePhoto[]>>({});
  
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [selectedStageFilter, setSelectedStageFilter] = useState<string>('ALL');
  const [statusQuickFilter, setStatusQuickFilter] = useState<'ALL' | 'LOW' | 'ISSUED' | CanonicalStatusKey>('ALL');
  
  const [isEditing, setIsEditing] = useState(false);
  const [editValues, setEditValues] = useState<Record<string, Partial<PartRepairStockItem>>>({});
  const [readyInputDrafts, setReadyInputDrafts] = useState<Record<string, string>>({});
  const cancelReadyEditRef = useRef<string | null>(null);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  // Issue Stock Modal State
  const [issueModalRow, setIssueModalRow] = useState<ComputedRepairStockRow | null>(null);
  const [issueFormLine, setIssueFormLine] = useState<ProductionLineId>('E1');
  const [issueFormQty, setIssueFormQty] = useState<number>(1);
  const [issueFormRequester, setIssueFormRequester] = useState<string>('');
  const [issueFormDieCode, setIssueFormDieCode] = useState<string>('');
  const [issueFormNote, setIssueFormNote] = useState<string>('');
  const [issueFormError, setIssueFormError] = useState<string | null>(null);

  // Issue History & Edit/Reverse Modal State
  const [isHistoryModalOpen, setIsHistoryModalOpen] = useState(false);
  const [historyPartFilter, setHistoryPartFilter] = useState<string | null>(null);
  const [historySearch, setHistorySearch] = useState('');
  const [historyLineFilter, setHistoryLineFilter] = useState<string>('ALL');
  const [historyStatusFilter, setHistoryStatusFilter] = useState<'ALL' | 'ACTIVE' | 'REVERSED'>('ALL');
  const [editingIssueId, setEditingIssueId] = useState<string | null>(null);
  const [editIssueQty, setEditIssueQty] = useState<number>(1);
  const [editIssueLine, setEditIssueLine] = useState<ProductionLineId>('E1');
  const [editIssueReason, setEditIssueReason] = useState<string>('');
  const [editIssueError, setEditIssueError] = useState<string | null>(null);
  const [reversingIssueId, setReversingIssueId] = useState<string | null>(null);
  const [reverseIssueReason, setReverseIssueReason] = useState<string>('');

  // Photo Preview Modal
  const [previewPhoto, setPreviewPhoto] = useState<{ url: string; title: string; partCode: string } | null>(null);

  // Stage Grouping Manager Modal State
  const [isStageManagerOpen, setIsStageManagerOpen] = useState(false);
  const [isDiscardConfirmOpen, setIsDiscardConfirmOpen] = useState(false);

  const loadData = () => {
    setLines(storageService.getLineConfigs());
    setPartMasters(storageService.getPartMasters());
    setQueueTickets(regrindService.getQueueTickets());
    setStoredRepairStocks(storageService.getPartRepairStocks());
    setIssueRecords(storageService.getRepairStockIssues());
    setWorkpiecePhotos(storageService.getAllPartWorkpiecePhotos());
  };

  useEffect(() => {
    loadData();
    const unsubStorage = storageService.subscribe(loadData);
    const unsubRegrind = regrindService.subscribe(loadData);
    return () => {
      unsubStorage();
      unsubRegrind();
    };
  }, []);

  // Stage color badge style
  const getStageColor = (stage: string) => {
    const stg = (stage || '').toUpperCase();
    if (stg.includes('PIERCE') || stg.includes('BURRING')) return 'border-[#FFCC00] text-[#FFCC00]';
    if (stg.includes('IRONING')) return 'border-blue-400 text-blue-400';
    if (stg.includes('LOUVER') || stg.includes('SLIT')) return 'border-emerald-400 text-emerald-400';
    if (stg.includes('REFLAIRE') || stg.includes('REFLARE')) return 'border-purple-400 text-purple-400';
    if (stg.includes('NOTCH') || stg.includes('PUNCH')) return 'border-sky-400 text-sky-400';
    if (stg.includes('CUT OFF') || stg.includes('SIDE CUT')) return 'border-rose-400 text-rose-400';
    if (stg.includes('FORMING')) return 'border-teal-400 text-teal-400';
    if (stg.includes('PILOT') || stg.includes('FEED')) return 'border-orange-400 text-orange-400';
    return 'border-slate-500 text-slate-300';
  };

  // Unique list of stages for dropdown
  const stageOptions = useMemo(() => {
    const rawGroups = storageService.getStageGroups();
    const seen = new Set<string>();
    const uniqueList: string[] = [];

    rawGroups.forEach(g => {
      const normalized = g.trim().toUpperCase();
      if (normalized && !seen.has(normalized)) {
        seen.add(normalized);
        uniqueList.push(g.trim());
      }
    });

    partMasters.forEach(pm => {
      const derived = pm.stageName || deriveLogicalStage(pm.partName, pm.stageName);
      if (derived && derived !== '-') {
        const normalized = derived.trim().toUpperCase();
        if (!seen.has(normalized)) {
          seen.add(normalized);
          uniqueList.push(derived.trim());
        }
      }
    });

    return sortStagesInOrder(uniqueList);
  }, [partMasters]);

  // Build live synchronized repair stock pool across all canonical Queue statuses + issue ledger + manual adjustments
  const stockPoolSummary = useMemo(() => {
    return buildRepairStockRows({
      partMasters,
      queueTickets,
      storedRepairStocks,
      lines,
      issueRecords,
      workpiecePhotos,
      isEditing,
      editValues
    });
  }, [partMasters, queueTickets, storedRepairStocks, lines, issueRecords, workpiecePhotos, isEditing, editValues]);

  const repairStockRows = stockPoolSummary.rows;

  const activeIssueCount = useMemo(
    () => issueRecords.filter(r => r.status !== 'REVERSED').length,
    [issueRecords]
  );

  // Filtered rows (supports All, Below Safety, Issued, and every canonical Queue status)
  const filteredRows = useMemo(() => {
    return repairStockRows.filter(row => {
      const matchSearch =
        row.partName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        row.partCode.toLowerCase().includes(searchTerm.toLowerCase()) ||
        row.drawingCode.toLowerCase().includes(searchTerm.toLowerCase()) ||
        row.stageName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        row.no.toString() === searchTerm.trim();

      if (!matchSearch) return false;

      if (selectedStageFilter !== 'ALL') {
        if (row.stageName.toUpperCase() !== selectedStageFilter.toUpperCase()) {
          return false;
        }
      }

      switch (statusQuickFilter) {
        case 'LOW':
          return row.isBelowSafety;
        case 'ISSUED':
          return row.issuedQty > 0;
        case 'EMERGENCY':
          return row.liveQueue.emergency > 0;
        case 'IN_PROCESS':
          return row.inProcessQty > 0;
        case 'WAITING':
          return row.liveQueue.waiting > 0;
        case 'POSTPONED':
          return row.liveQueue.postponed > 0;
        case 'READY':
          return row.readyForQcQty > 0;
        case 'COMPLETED':
          return row.readyToUseQty > 0 || row.liveQueue.completed > 0;
        case 'SCRAP':
          return row.scrappedQty > 0;
        default:
          return true;
      }
    });
  }, [repairStockRows, searchTerm, selectedStageFilter, statusQuickFilter]);

  const kpis = stockPoolSummary;

  const filteredHistoryRecords = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    return issueRecords.filter(rec => {
      if (historyPartFilter && rec.partCode !== historyPartFilter) return false;
      if (historyLineFilter !== 'ALL' && rec.lineId !== historyLineFilter) return false;
      if (historyStatusFilter === 'ACTIVE' && rec.status === 'REVERSED') return false;
      if (historyStatusFilter === 'REVERSED' && rec.status !== 'REVERSED') return false;
      if (!q) return true;
      return (
        rec.partName.toLowerCase().includes(q) ||
        rec.partCode.toLowerCase().includes(q) ||
        rec.requestedBy.toLowerCase().includes(q) ||
        (rec.dieCode || '').toLowerCase().includes(q) ||
        (rec.note || '').toLowerCase().includes(q)
      );
    });
  }, [issueRecords, historyPartFilter, historyLineFilter, historyStatusFilter, historySearch]);

  const handleOpenIssueModal = (row: ComputedRepairStockRow) => {
    let bestLine: ProductionLineId = 'E1';
    let bestQty = -1;
    LINE_COLUMNS.forEach(col => {
      const q = row.lineAllocations[col.id] || 0;
      if (q > bestQty) {
        bestQty = q;
        bestLine = col.id;
      }
    });
    setIssueModalRow(row);
    setIssueFormLine(bestLine);
    setIssueFormQty(row.readyToUseQty > 0 ? 1 : 0);
    setIssueFormRequester(storageService.getCurrentUser().name);
    setIssueFormDieCode('');
    setIssueFormNote('');
    setIssueFormError(null);
  };

  const handleSubmitIssue = (e: React.FormEvent) => {
    e.preventDefault();
    if (!issueModalRow) return;
    const qty = Math.floor(Number(issueFormQty) || 0);
    if (qty <= 0) {
      setIssueFormError(isEn ? 'Please enter a valid quantity (>= 1).' : 'กรุณาระบุจำนวนที่ต้องการเบิกอย่างน้อย 1 ชิ้น');
      return;
    }
    if (qty > issueModalRow.readyToUseQty) {
      setIssueFormError(
        isEn
          ? `Cannot issue ${qty} EA — only ${issueModalRow.readyToUseQty} EA ready in stock.`
          : `ไม่สามารถเบิก ${qty} ชิ้นได้ เนื่องจากมียอดพร้อมเบิกคงเหลือ ${issueModalRow.readyToUseQty} ชิ้น`
      );
      return;
    }

    storageService.issueRepairStock({
      partCode: issueModalRow.partCode,
      partName: issueModalRow.partName,
      stageName: issueModalRow.stageName,
      lineId: issueFormLine,
      quantity: qty,
      requestedBy: issueFormRequester,
      dieCode: issueFormDieCode,
      note: issueFormNote
    });

    setSaveSuccessMsg(
      isEn
        ? `Issued ${qty} EA of "${issueModalRow.partName}" to Line ${issueFormLine}`
        : `บันทึกเบิกใช้งาน "${issueModalRow.partName}" จำนวน ${qty} ชิ้น (ไลน์ ${issueFormLine}) เรียบร้อยแล้ว`
    );
    setIssueModalRow(null);
    setTimeout(() => setSaveSuccessMsg(null), 4000);
  };

  const handleOpenHistoryModal = (partCode?: string | null) => {
    setHistoryPartFilter(partCode || null);
    setHistorySearch('');
    setHistoryLineFilter('ALL');
    setHistoryStatusFilter('ALL');
    setEditingIssueId(null);
    setReversingIssueId(null);
    setEditIssueError(null);
    setIsHistoryModalOpen(true);
  };

  const handleStartEditIssue = (rec: RepairStockIssueRecord) => {
    setReversingIssueId(null);
    setEditingIssueId(rec.id);
    setEditIssueQty(rec.quantity);
    setEditIssueLine(rec.lineId);
    setEditIssueReason('');
    setEditIssueError(null);
  };

  const handleSaveEditIssue = (rec: RepairStockIssueRecord) => {
    const qty = Math.floor(Number(editIssueQty) || 0);
    if (qty <= 0) {
      setEditIssueError(
        isEn
          ? 'Quantity must be at least 1 (use Return All to cancel entire issue).'
          : 'จำนวนต้องมีอย่างน้อย 1 ชิ้น (หากต้องการคืนทั้งหมดให้กดปุ่มคืนสต็อกทั้งหมด)'
      );
      return;
    }
    const partRow = repairStockRows.find(r => r.partCode === rec.partCode);
    const availableReady = partRow?.readyToUseQty ?? 0;
    const maxAllowed = rec.quantity + availableReady;
    if (qty > maxAllowed) {
      setEditIssueError(
        isEn
          ? `Max allowed is ${maxAllowed} EA (current ${rec.quantity} + ready ${availableReady}).`
          : `แก้ไขได้สูงสุด ${maxAllowed} ชิ้น (ยอดเบิกเดิม ${rec.quantity} + พร้อมเบิกคงเหลือ ${availableReady})`
      );
      return;
    }

    storageService.updateRepairStockIssueQty(rec.id, qty, {
      lineId: editIssueLine,
      editReason: editIssueReason
    });

    const diff = qty - rec.quantity;
    setEditingIssueId(null);
    setEditIssueError(null);
    setSaveSuccessMsg(
      isEn
        ? `Updated issue for "${rec.partName}" to ${qty} EA (${diff < 0 ? `+${Math.abs(diff)} returned` : diff > 0 ? `+${diff} issued` : 'updated'})`
        : `แก้ไขยอดเบิก "${rec.partName}" เป็น ${qty} ชิ้นเรียบร้อยแล้ว (${diff < 0 ? `คืนสต็อก +${Math.abs(diff)} ชิ้น` : diff > 0 ? `เบิกเพิ่ม ${diff} ชิ้น` : 'อัปเดตรายละเอียด'})`
    );
    setTimeout(() => setSaveSuccessMsg(null), 4000);
  };

  const handleConfirmReverseIssue = (rec: RepairStockIssueRecord) => {
    storageService.reverseRepairStockIssue(rec.id, reverseIssueReason);
    setReversingIssueId(null);
    setReverseIssueReason('');
    setSaveSuccessMsg(
      isEn
        ? `Returned ${rec.quantity} EA of "${rec.partName}" back to Ready Stock`
        : `คืนอะไหล่ "${rec.partName}" จำนวน ${rec.quantity} ชิ้น กลับเข้าสต็อกพร้อมเบิกเรียบร้อยแล้ว`
    );
    setTimeout(() => setSaveSuccessMsg(null), 4000);
  };

  // Set single row ready stock to an exact non-negative integer, preserving delta against (live Queue QC-Passed - active Issued)
  const handleSetReadyQty = (row: ComputedRepairStockRow, targetQty: number, labelNote?: string) => {
    const newQty = Math.max(0, Math.floor(Number.isFinite(targetQty) ? targetQty : 0));
    if (newQty === row.readyToUseQty) return;
    const nextManualReadyDelta = newQty - (row.liveQueue.completed - row.issuedQty);
    const updatedItem: PartRepairStockItem = {
      id: row.partCode,
      partCode: row.partCode,
      partName: row.partName,
      stageName: row.stageName,
      readyToUseQty: newQty,
      readyForQcQty: row.readyForQcQty,
      inProcessQty: row.inProcessQty,
      awaitingRepairQty: row.awaitingRepairQty,
      scrappedQty: row.scrappedQty,
      totalCirculationQty: newQty + row.readyForQcQty + row.inProcessQty + row.awaitingRepairQty,
      safetyStockTarget: row.safetyStockTarget,
      lineAllocations: row.lineAllocations,
      manualReadyDelta: nextManualReadyDelta,
      manualAwaitingDelta: row.manualAwaitingDelta,
      manualLineDeltas: row.manualLineDeltas,
      notes: row.notes,
      updatedAt: new Date().toISOString()
    };

    storageService.savePartRepairStock(updatedItem);
    const suffix = labelNote ? ` (${labelNote})` : '';
    setSaveSuccessMsg(
      isEn
        ? `Updated ready stock "${row.partName}": ${newQty} EA${suffix}`
        : `ปรับสต็อกพร้อมเบิก "${row.partName}": ${newQty} ชิ้น${suffix}`
    );
    setTimeout(() => setSaveSuccessMsg(null), 3000);
  };

  // Quick adjust single row ready stock (+1 or -1)
  const handleQuickAdjustReady = (row: ComputedRepairStockRow, delta: number) => {
    handleSetReadyQty(row, Math.max(0, row.readyToUseQty + delta), delta > 0 ? '+1' : '-1');
  };

  // Start Full Edit Mode
  const handleStartEdit = () => {
    const initial: Record<string, Partial<PartRepairStockItem>> = {};
    repairStockRows.forEach(r => {
      initial[r.partCode] = {
        readyToUseQty: r.readyToUseQty,
        readyForQcQty: r.readyForQcQty,
        inProcessQty: r.inProcessQty,
        awaitingRepairQty: r.awaitingRepairQty,
        safetyStockTarget: r.safetyStockTarget,
        lineAllocations: { ...r.lineAllocations },
        notes: r.notes
      };
    });
    setEditValues(initial);
    setIsEditing(true);
    setHasUnsavedChanges(false);
  };

  // Cancel Edit
  const handleCancelEdit = () => {
    if (hasUnsavedChanges) {
      setIsDiscardConfirmOpen(true);
      return;
    }
    setIsEditing(false);
    setEditValues({});
    setHasUnsavedChanges(false);
  };

  const handleConfirmDiscard = () => {
    setIsDiscardConfirmOpen(false);
    setIsEditing(false);
    setEditValues({});
    setHasUnsavedChanges(false);
  };

  // Save All Changes (storing manual deltas so future Queue changes keep syncing cleanly)
  const handleSaveAll = () => {
    try {
      const allStocks = storageService.getPartRepairStocks();
      repairStockRows.forEach(r => {
        const edited = editValues[r.partCode] || {};
        const readyToUseQty = edited.readyToUseQty ?? r.readyToUseQty;
        const readyForQcQty = edited.readyForQcQty ?? r.readyForQcQty;
        const inProcessQty = edited.inProcessQty ?? r.inProcessQty;
        const awaitingRepairQty = edited.awaitingRepairQty ?? r.awaitingRepairQty;
        const safetyStockTarget = edited.safetyStockTarget ?? r.safetyStockTarget;
        const lineAllocations = edited.lineAllocations ?? r.lineAllocations;
        const notes = edited.notes ?? r.notes;

        const manualReadyDelta = readyToUseQty - (r.liveQueue.completed - r.issuedQty);
        const manualAwaitingDelta = awaitingRepairQty - r.liveQueue.awaitingTotal;
        const manualLineDeltas: Record<string, number> = {};
        LINE_COLUMNS.forEach(col => {
          const editedLineVal = lineAllocations[col.id] || 0;
          const netLiveLineVal = (r.liveQueue.completedByLine[col.id] || 0) - (r.issuedByLine[col.id] || 0);
          const diff = editedLineVal - netLiveLineVal;
          if (diff !== 0) {
            manualLineDeltas[col.id] = diff;
          }
        });

        allStocks[r.partCode] = {
          id: r.partCode,
          partCode: r.partCode,
          partName: r.partName,
          stageName: r.stageName,
          readyToUseQty,
          readyForQcQty,
          inProcessQty,
          awaitingRepairQty,
          scrappedQty: r.scrappedQty,
          totalCirculationQty: readyToUseQty + readyForQcQty + inProcessQty + awaitingRepairQty,
          safetyStockTarget,
          lineAllocations,
          manualReadyDelta,
          manualAwaitingDelta,
          manualLineDeltas,
          notes,
          updatedAt: new Date().toISOString()
        };
      });

      storageService.saveAllPartRepairStocks(allStocks);
      storageService.addAuditLog(
        'STOCK',
        `Updated Stock Part Repair matrix for ${repairStockRows.length} parts`,
        `บันทึกข้อมูลสต็อกอะไหล่หมุนเวียนงานซ่อม ${repairStockRows.length} รายการเรียบร้อยแล้ว`
      );

      setIsEditing(false);
      setEditValues({});
      setHasUnsavedChanges(false);
      setSaveSuccessMsg(isEn ? `Saved repair spare stock for ${repairStockRows.length} parts.` : `บันทึกสต็อกอะไหล่หมุนเวียนงานซ่อม ${repairStockRows.length} รายการสำเร็จแล้ว`);
      setTimeout(() => setSaveSuccessMsg(null), 4000);
      loadData();
    } catch (err: any) {
      setSaveSuccessMsg(isEn ? `Save failed: ${err.message}` : `บันทึกไม่สำเร็จ: ${err.message}`);
    }
  };

  // Export Excel (always queries latest live catalog + queue + issue ledger across all items)
  const handleExportExcel = () => {
    const freshSummary = buildRepairStockRows({
      partMasters: storageService.getPartMasters(),
      queueTickets: regrindService.getQueueTickets(),
      storedRepairStocks: storageService.getPartRepairStocks(),
      lines: storageService.getLineConfigs(),
      issueRecords: storageService.getRepairStockIssues(),
      workpiecePhotos: storageService.getAllPartWorkpiecePhotos(),
      isEditing: false
    });
    exportPartRepairStockExcel(freshSummary.rows, LINE_COLUMNS, language);
  };

  return (
    <div className="space-y-3 font-sans text-white animate-fadeIn pb-8">

      {/* ======================================================== */}
      {/* 1. TOP HEADER & KPI SUMMARY STRIP (Industrial LG Dark) */}
      {/* ======================================================== */}
      <div className="bg-[#111622] border border-[#232f48] p-3 shadow-lg rounded-sm">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 mb-3">
          <div>
            <div className="flex items-center gap-2">
              <span className="p-1.5 bg-[#00FF00]/10 border border-[#00FF00]/40 rounded text-[#00FF00]">
                <Wrench className="w-4 h-4" />
              </span>
              <h2 className="text-base sm:text-lg font-bold font-mono tracking-wide text-white uppercase flex items-center gap-2">
                <span>REPAIR SPARE STOCK</span>
                <span className="text-xs px-2 py-0.5 rounded bg-cyan-950 text-cyan-400 border border-cyan-800 font-mono font-normal">
                  {isEn ? 'Regrind Circulation Pool' : 'สต็อกอะไหล่หมุนเวียนเฉพาะงานซ่อมเจียร'}
                </span>
              </h2>
            </div>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">
              {isEn
                ? <>Track rotating repair spare parts across 3 live states: <span className="text-emerald-400 font-semibold">Ready to Issue</span>, <span className="text-purple-400 font-semibold">In-Process Grinding</span>, and <span className="text-amber-400 font-semibold">Awaiting Regrind</span> (isolated from brand-new warehouse inventory).</>
                : <>ติดตามและควบคุมจำนวนอะไหล่หมุนเวียนงานซ่อมแยก 3 สถานะ: <span className="text-emerald-400 font-semibold">พร้อมเบิกใช้งาน</span>, <span className="text-purple-400 font-semibold">กำลังเจียรบนแท่นเครื่อง</span>, และ <span className="text-amber-400 font-semibold">รอส่งซ่อม</span> (แยกอิสระจากสต็อกของใหม่ ไม่ปะปนกับคลังใหญ่)</>}
            </p>
          </div>

          <div className="flex items-center gap-2 self-start lg:self-center">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#162132] border border-[#2d3e58] text-[11px] font-mono text-cyan-300">
              <Sparkles className="w-3.5 h-3.5 text-cyan-400 animate-pulse" />
              <span>{isEn ? 'Auto-Synced from Regrind Queue' : 'ซิงค์อัตโนมัติจากระบบคิวงาน'}</span>
            </span>
          </div>
        </div>

        {/* 6 KPI Summary Cards Synced with All Queue Statuses */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-1 font-mono tabular-nums">
          {/* Card 1: Ready to Use (QC Passed + Manual) */}
          <button
            type="button"
            onClick={() => setStatusQuickFilter(prev => prev === 'COMPLETED' ? 'ALL' : 'COMPLETED')}
            className={`text-left bg-[#0f1d17] border p-2.5 rounded-sm relative overflow-hidden cursor-pointer transition-colors ${
              statusQuickFilter === 'COMPLETED' ? 'border-emerald-400 ring-1 ring-emerald-400/60' : 'border-emerald-500/40 hover:border-emerald-400/70'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-emerald-400 font-bold uppercase tracking-wider">{isEn ? 'READY TO ISSUE' : 'พร้อมเบิกใช้งาน'}</span>
              <span className="text-[11px]">🟢</span>
            </div>
            <div className="text-xl sm:text-2xl font-black text-emerald-300 mt-1">
              {kpis.totalReady.toLocaleString()} <span className="text-xs font-normal text-slate-400">EA</span>
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5 truncate">
              {isEn
                ? `QC ${kpis.totalQcPassed} · Issued ${kpis.totalIssued}`
                : `QC ผ่าน ${kpis.totalQcPassed} · เบิกแล้ว ${kpis.totalIssued}`}
            </div>
          </button>

          {/* Card 2: Ready for QC */}
          <button
            type="button"
            onClick={() => setStatusQuickFilter(prev => prev === 'READY' ? 'ALL' : 'READY')}
            className={`text-left bg-[#0e1c2b] border p-2.5 rounded-sm relative overflow-hidden cursor-pointer transition-colors ${
              statusQuickFilter === 'READY' ? 'border-sky-400 ring-1 ring-sky-400/60' : 'border-sky-500/40 hover:border-sky-400/70'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-sky-300 font-bold uppercase tracking-wider">{isEn ? 'READY FOR QC' : 'เจียรเสร็จ / รอ QC'}</span>
              <span className="text-[11px]">🔵</span>
            </div>
            <div className="text-xl sm:text-2xl font-black text-sky-200 mt-1">
              {kpis.totalReadyForQc.toLocaleString()} <span className="text-xs font-normal text-slate-400">EA</span>
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">{isEn ? `Awaiting QC (${kpis.partsWithReadyForQc} parts)` : `รอตรวจรับ QC (${kpis.partsWithReadyForQc} พาร์ท)`}</div>
          </button>

          {/* Card 3: In-Process Grinding */}
          <button
            type="button"
            onClick={() => setStatusQuickFilter(prev => prev === 'IN_PROCESS' ? 'ALL' : 'IN_PROCESS')}
            className={`text-left bg-[#1c152e] border p-2.5 rounded-sm relative overflow-hidden cursor-pointer transition-colors ${
              statusQuickFilter === 'IN_PROCESS' ? 'border-purple-400 ring-1 ring-purple-400/60' : 'border-purple-500/40 hover:border-purple-400/70'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-purple-300 font-bold uppercase tracking-wider">{isEn ? 'GRINDING' : 'กำลังเจียรบนเครื่อง'}</span>
              <span className="text-[11px]">⚡</span>
            </div>
            <div className="text-xl sm:text-2xl font-black text-purple-200 mt-1">
              {kpis.totalInProcess.toLocaleString()} <span className="text-xs font-normal text-slate-400">EA</span>
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">{isEn ? `Synced from ${kpis.partsWithInProcess} part(s)` : `ซิงค์จาก ${kpis.partsWithInProcess} รายการในคิว`}</div>
          </button>

          {/* Card 4: Queued / Awaiting (Urgent + Waiting + Postponed) */}
          <button
            type="button"
            onClick={() => setStatusQuickFilter(prev => prev === 'WAITING' ? 'ALL' : 'WAITING')}
            className={`text-left bg-[#241c10] border p-2.5 rounded-sm relative overflow-hidden cursor-pointer transition-colors ${
              statusQuickFilter === 'WAITING' || statusQuickFilter === 'EMERGENCY' || statusQuickFilter === 'POSTPONED'
                ? 'border-amber-400 ring-1 ring-amber-400/60'
                : 'border-amber-500/40 hover:border-amber-400/70'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-amber-300 font-bold uppercase tracking-wider">{isEn ? 'QUEUED / AWAITING' : 'รอส่งซ่อม / รอคิว'}</span>
              <span className="text-[11px]">⏳</span>
            </div>
            <div className="text-xl sm:text-2xl font-black text-amber-200 mt-1">
              {kpis.totalAwaiting.toLocaleString()} <span className="text-xs font-normal text-slate-400">EA</span>
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5 truncate">
              {isEn
                ? `🚨${kpis.totalEmergency} · ⏳${kpis.totalWaiting} · 🟡${kpis.totalPostponed} EA`
                : `🚨ด่วน ${kpis.totalEmergency} · ⏳รอ ${kpis.totalWaiting} · 🟡เลื่อน ${kpis.totalPostponed}`}
            </div>
          </button>

          {/* Card 5: Total Circulation Pool */}
          <div className="bg-[#121c2c] border border-cyan-500/40 p-2.5 rounded-sm relative overflow-hidden">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-cyan-300 font-bold uppercase tracking-wider">{isEn ? 'TOTAL POOL' : 'รวมสต็อกหมุนเวียน'}</span>
              <Layers className="w-3.5 h-3.5 text-cyan-400" />
            </div>
            <div className="text-xl sm:text-2xl font-black text-cyan-200 mt-1">
              {kpis.totalPool.toLocaleString()} <span className="text-xs font-normal text-slate-400">EA</span>
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">{isEn ? 'Active circulation across queue' : 'ยอดหมุนเวียนรวมทุกสถานะงานซ่อม'}</div>
          </div>

          {/* Card 6: Low Buffer & Scrap Alerts */}
          <button
            type="button"
            onClick={() => setStatusQuickFilter(prev => prev === 'LOW' ? 'ALL' : 'LOW')}
            className={`text-left border p-2.5 rounded-sm relative overflow-hidden cursor-pointer transition-all ${
              kpis.lowBufferCount > 0 
                ? 'bg-[#2a111a] border-rose-500/60 hover:bg-[#341622]' 
                : 'bg-[#141b24] border-slate-700 hover:bg-[#1a222e]'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className={`text-[11px] font-bold uppercase tracking-wider ${kpis.lowBufferCount > 0 ? 'text-rose-400' : 'text-slate-400'}`}>
                {isEn ? 'LOW STOCK / SCRAP' : 'ต่ำกว่าเกณฑ์ / คัดทิ้ง'}
              </span>
              <ShieldAlert className={`w-3.5 h-3.5 ${kpis.lowBufferCount > 0 ? 'text-rose-400' : 'text-slate-400'}`} />
            </div>
            <div className={`text-xl sm:text-2xl font-black mt-1 ${kpis.lowBufferCount > 0 ? 'text-rose-300' : 'text-slate-400'}`}>
              {kpis.lowBufferCount} <span className="text-xs font-normal text-slate-400">{isEn ? 'parts' : 'พาร์ท'}</span>
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">
              {isEn ? `Scrapped in queue: ${kpis.totalScrap} EA` : `คัดทิ้งในคิว ${kpis.totalScrap} EA`}
            </div>
          </button>
        </div>
      </div>

      {/* Alert Banner for Success */}
      {saveSuccessMsg && (
        <div className="bg-[#111111] border border-[#00FF00] text-[#00FF00] px-3 py-2 flex items-center justify-between shadow-lg">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-[#00FF00] flex-shrink-0" />
            <span className="text-xs font-mono font-bold">{saveSuccessMsg}</span>
          </div>
          <button onClick={() => setSaveSuccessMsg(null)} className="text-slate-400 hover:text-white cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ======================================================== */}
      {/* 2. SEARCH, FILTER & ACTIONS BAR */}
      {/* ======================================================== */}
      <div className="bg-[#111111] border border-[#334155] p-2.5 space-y-2.5 shadow-md">
        <div className="flex flex-col xl:flex-row items-stretch xl:items-center justify-between gap-2.5">
          {/* Left Side: Stage filter & Search */}
          <div className="flex flex-wrap items-center gap-2 flex-1">
            {/* Stage Dropdown */}
            <div className="flex items-center gap-1.5 bg-[#1a1a1a] border border-[#475569] px-2.5 py-1 text-xs min-w-[200px]">
              <Layers className="w-3.5 h-3.5 text-[#00FF00]" />
              <select
                value={selectedStageFilter}
                onChange={e => setSelectedStageFilter(e.target.value)}
                className="bg-transparent text-[#00FF00] font-mono text-xs font-bold focus:outline-none cursor-pointer w-full"
              >
                <option value="ALL" className="bg-[#111111] text-white">
                  {language === 'TH' ? 'ทุกสเตจ (All Stages)' : 'All Stages'}
                </option>
                {stageOptions.map(stage => (
                  <option key={stage} value={stage} className="bg-[#111111] text-white">
                    {stage}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="button"
              onClick={() => setIsStageManagerOpen(true)}
              className="px-2.5 py-1.5 bg-[#1a1a1a] hover:bg-[#252525] text-[#00FF00] border border-[#475569] text-xs font-bold rounded flex items-center gap-1 cursor-pointer transition-all whitespace-nowrap"
              title={isEn ? 'Open Stage Grouping & Management' : 'เปิดหน้าต่างจัดกลุ่มและจัดการ Stage'}
            >
              <Sliders className="w-3.5 h-3.5 text-[#00FF00]" />
              <span>⚙️ {language === 'TH' ? 'จัดกลุ่ม Stage' : 'Group Stages'}</span>
            </button>

            {/* Quick Status Filters Synced Across All Canonical Queue Statuses */}
            <div className="flex flex-wrap items-center gap-1 text-[11px] font-mono tabular-nums">
              <button
                type="button"
                onClick={() => setStatusQuickFilter('ALL')}
                className={`px-2 py-1 rounded border transition-colors cursor-pointer whitespace-nowrap ${
                  statusQuickFilter === 'ALL'
                    ? 'bg-slate-700 text-white border-slate-500 font-bold'
                    : 'bg-[#181818] text-slate-400 border-slate-700 hover:text-white'
                }`}
              >
                {isEn ? `All (${repairStockRows.length})` : `ทั้งหมด (${repairStockRows.length})`}
              </button>
              <button
                type="button"
                onClick={() => setStatusQuickFilter('LOW')}
                className={`px-2 py-1 rounded border transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                  statusQuickFilter === 'LOW'
                    ? 'bg-rose-950 text-rose-300 border-rose-600 font-bold'
                    : 'bg-[#181818] text-slate-400 border-slate-700 hover:text-rose-300'
                }`}
              >
                <span>⚠️</span>
                <span>{isEn ? `Low Stock (${kpis.lowBufferCount})` : `ต่ำกว่าเกณฑ์ (${kpis.lowBufferCount})`}</span>
              </button>
              <button
                type="button"
                onClick={() => setStatusQuickFilter('EMERGENCY')}
                className={`px-2 py-1 rounded border transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                  statusQuickFilter === 'EMERGENCY'
                    ? 'bg-rose-950 text-rose-200 border-rose-500 font-bold'
                    : 'bg-[#181818] text-slate-400 border-slate-700 hover:text-rose-300'
                }`}
              >
                <span>🚨</span>
                <span>{isEn ? `Urgent #1 (${kpis.totalEmergency} EA)` : `งานด่วน #1 (${kpis.totalEmergency} EA)`}</span>
              </button>
              <button
                type="button"
                onClick={() => setStatusQuickFilter('IN_PROCESS')}
                className={`px-2 py-1 rounded border transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                  statusQuickFilter === 'IN_PROCESS'
                    ? 'bg-purple-950 text-purple-200 border-purple-500 font-bold'
                    : 'bg-[#181818] text-slate-400 border-slate-700 hover:text-purple-300'
                }`}
              >
                <span>⚡</span>
                <span>{isEn ? `Grinding (${kpis.totalInProcess} EA)` : `กำลังเจียร (${kpis.totalInProcess} EA)`}</span>
              </button>
              <button
                type="button"
                onClick={() => setStatusQuickFilter('WAITING')}
                className={`px-2 py-1 rounded border transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                  statusQuickFilter === 'WAITING'
                    ? 'bg-cyan-950 text-cyan-200 border-cyan-500 font-bold'
                    : 'bg-[#181818] text-slate-400 border-slate-700 hover:text-cyan-300'
                }`}
              >
                <span>⏳</span>
                <span>{isEn ? `Waiting (${kpis.totalWaiting} EA)` : `รอคิวเจียร (${kpis.totalWaiting} EA)`}</span>
              </button>
              <button
                type="button"
                onClick={() => setStatusQuickFilter('POSTPONED')}
                className={`px-2 py-1 rounded border transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                  statusQuickFilter === 'POSTPONED'
                    ? 'bg-amber-950 text-amber-200 border-amber-500 font-bold'
                    : 'bg-[#181818] text-slate-400 border-slate-700 hover:text-amber-300'
                }`}
              >
                <span>🟡</span>
                <span>{isEn ? `Postponed (${kpis.totalPostponed} EA)` : `งานเลื่อน (${kpis.totalPostponed} EA)`}</span>
              </button>
              <button
                type="button"
                onClick={() => setStatusQuickFilter('READY')}
                className={`px-2 py-1 rounded border transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                  statusQuickFilter === 'READY'
                    ? 'bg-sky-950 text-sky-200 border-sky-500 font-bold'
                    : 'bg-[#181818] text-slate-400 border-slate-700 hover:text-sky-300'
                }`}
              >
                <span>🔵</span>
                <span>{isEn ? `Ready QC (${kpis.totalReadyForQc} EA)` : `รอตรวจ QC (${kpis.totalReadyForQc} EA)`}</span>
              </button>
              <button
                type="button"
                onClick={() => setStatusQuickFilter('COMPLETED')}
                className={`px-2 py-1 rounded border transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                  statusQuickFilter === 'COMPLETED'
                    ? 'bg-emerald-950 text-emerald-200 border-emerald-500 font-bold'
                    : 'bg-[#181818] text-slate-400 border-slate-700 hover:text-emerald-300'
                }`}
              >
                <span>🟢</span>
                <span>{isEn ? `Ready (${kpis.totalReady} EA)` : `พร้อมเบิก (${kpis.totalReady} EA)`}</span>
              </button>
              <button
                type="button"
                onClick={() => setStatusQuickFilter('ISSUED')}
                className={`px-2 py-1 rounded border transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                  statusQuickFilter === 'ISSUED'
                    ? 'bg-orange-950 text-orange-200 border-orange-500 font-bold'
                    : 'bg-[#181818] text-slate-400 border-slate-700 hover:text-orange-300'
                }`}
              >
                <span>📦</span>
                <span>{isEn ? `Issued (${kpis.totalIssued} EA)` : `เบิกใช้แล้ว (${kpis.totalIssued} EA)`}</span>
              </button>
              <button
                type="button"
                onClick={() => setStatusQuickFilter('SCRAP')}
                className={`px-2 py-1 rounded border transition-colors cursor-pointer flex items-center gap-1 whitespace-nowrap ${
                  statusQuickFilter === 'SCRAP'
                    ? 'bg-rose-950 text-rose-200 border-rose-500 font-bold'
                    : 'bg-[#181818] text-slate-400 border-slate-700 hover:text-rose-300'
                }`}
              >
                <span>❌</span>
                <span>{isEn ? `Scrapped (${kpis.totalScrap} EA)` : `คัดทิ้ง (${kpis.totalScrap} EA)`}</span>
              </button>
            </div>

            {/* Search Input */}
            <div className="relative w-full sm:w-64">
              <Search className="absolute left-2.5 top-2.5 w-3.5 h-3.5 text-slate-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={isEn ? 'Search Part Name or Stage...' : 'ค้นหาชื่อชิ้นส่วน หรือ Stage...'}
                className="w-full pl-8 pr-7 py-1 bg-[#1a1a1a] border border-[#475569] text-xs text-white placeholder-slate-500 font-mono focus:outline-none focus:border-[#00FF00]"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2 top-2 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Right Side: Actions */}
          <div className="flex flex-wrap items-center gap-2 font-mono">
            {isEditing ? (
              <>
                <button
                  type="button"
                  onClick={handleCancelEdit}
                  className="px-3 py-1.5 bg-[#222222] hover:bg-[#333333] text-slate-300 text-xs font-bold border border-[#666666] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Cancel' : 'ยกเลิก'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveAll}
                  className="px-4 py-1.5 bg-[#00FF00] hover:bg-[#00dd00] text-black font-black text-xs flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>
                    {isEn
                      ? `Save Changes (${hasUnsavedChanges ? 'Modified' : 'Ready'})`
                      : `บันทึกการแก้ไข (${hasUnsavedChanges ? 'มีการเปลี่ยนแปลง' : 'พร้อมบันทึก'})`}
                  </span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => handleOpenHistoryModal(null)}
                  className="px-3 py-1.5 bg-[#1b1610] hover:bg-[#2a2117] text-orange-300 border border-orange-500/60 rounded-lg text-xs font-bold font-sans flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  title={isEn ? 'Open Issue History & Edit/Return Ledger' : 'เปิดประวัติการเบิกใช้งาน และแก้ไข/คืนยอดเบิก'}
                >
                  <History className="w-3.5 h-3.5" />
                  <span>
                    {isEn
                      ? `Issue Log (${issueRecords.length})`
                      : `ประวัติเบิก (${activeIssueCount}${issueRecords.length > activeIssueCount ? `/${issueRecords.length}` : ''})`}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={handleExportExcel}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold font-sans flex items-center gap-1.5 shadow-sm active:scale-95 transition-all cursor-pointer whitespace-nowrap shrink-0"
                  title={isEn ? 'Export Excel Report (.xlsx)' : 'ส่งออกรายงาน Excel (.xlsx)'}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Excel</span>
                </button>
                <button
                  type="button"
                  onClick={handleStartEdit}
                  className="px-3.5 py-1.5 bg-[#1a1a1a] hover:bg-[#262626] text-[#00FF00] border border-[#00FF00] font-black text-xs flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Edit Cells' : 'แก้ไขตัวเลขในตาราง (Edit Cells)'}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* ======================================================== */}
      {/* 3. INDUSTRIAL TABLE WITH LOCKED STICKY HEADERS */}
      {/* ======================================================== */}
      <div className="bg-[#111111] border border-[#334155] shadow-xl overflow-hidden">
        {/* Table Subheader Bar */}
        <div className="p-2.5 bg-[#171d29] border-b border-[#334155] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#00FF00]" />
            <span className="text-xs font-bold text-white font-mono uppercase tracking-wider">
              {isEn
                ? `REPAIR SPARE STOCK MATRIX (${filteredRows.length} / ${repairStockRows.length} items)`
                : `STOCK PART REPAIR MATRIX (${filteredRows.length} / ${repairStockRows.length} รายการ)`}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400 font-mono">
            <span>🟢 {isEn ? 'QC Passed (Ready)' : 'พร้อมเบิก (QC ผ่าน)'}</span>
            <span>🔵 {isEn ? 'Ready for QC' : 'รอตรวจ QC'}</span>
            <span>⚡ {isEn ? 'Grinding' : 'กำลังเจียร'}</span>
            <span>⏳ {isEn ? 'Urgent / Waiting / Postponed' : 'งานด่วน / รอคิว / เลื่อน'}</span>
            <span>❌ {isEn ? 'Scrapped' : 'คัดทิ้ง'}</span>
          </div>
        </div>

        {/* Top Synchronized Horizontal Scrollbar + Arrow & Section Quick-Jump Bar */}
        <TableHorizontalScrollToolbar
          scrollContainerRef={tableScrollRef}
          tableRef={tableElRef}
          sections={scrollSections}
          accentColor="emerald"
          isEn={isEn}
        />

        {/* Scrollable Container with Sticky Table Headers */}
        <div
          ref={tableScrollRef}
          className="overflow-x-auto overflow-y-auto max-h-[calc(100vh-270px)] scrollbar-thin relative custom-scrollbar"
        >
          <table 
            ref={tableElRef}
            className="w-full text-left text-xs font-mono min-w-full" 
            style={{ borderCollapse: 'separate', borderSpacing: 0 }}
          >
            {/* Top Multi-Header Row (Locked at top) */}
            <thead>
              {/* Row 1 Header: Main Divisions (Sticky top-0) */}
              <tr className="text-white select-none">
                <th 
                  ref={sec1Ref}
                  colSpan={4} 
                  className="sticky top-0 z-20 bg-[#283244] text-white font-black py-1.5 px-2 border-b border-r border-[#475569] text-left uppercase tracking-wider text-[11px] shadow-xs"
                >
                  1. PART IDENTIFICATION & SPEC
                </th>
                <th 
                  ref={sec2Ref}
                  colSpan={7} 
                  className="sticky top-0 z-20 bg-[#1e2a38] text-cyan-300 font-black py-1.5 px-2 border-b border-r border-[#475569] text-center uppercase tracking-wider text-[11px] shadow-xs"
                >
                  {isEn ? '2. REPAIRED PART STATUS (ALL QUEUE STATES & ISSUED)' : '2. REPAIRED PART STATUS (สต็อกงานซ่อมซิงค์ครบทุกสถานะคิว & เบิกใช้)'}
                </th>
                <th 
                  ref={sec3Ref}
                  colSpan={7} 
                  className="sticky top-0 z-20 bg-[#1e3428] text-[#00FF7F] font-black py-1.5 px-2 border-b border-r border-[#475569] text-center uppercase tracking-wider text-[11px] shadow-xs"
                >
                  3. READY STOCK BY LINE ALLOCATION (EA)
                </th>
                <th 
                  ref={sec4Ref}
                  colSpan={2} 
                  className="sticky top-0 z-20 bg-[#352a1e] text-amber-300 font-black py-1.5 px-2 border-b border-r border-[#475569] text-center uppercase tracking-wider text-[11px] shadow-xs"
                >
                  4. SAFETY BUFFER & STATUS
                </th>
                <th 
                  ref={sec5Ref}
                  colSpan={2} 
                  className="sticky top-0 z-20 bg-[#283244] text-[#FFCC00] font-black py-1.5 px-2 border-b border-[#475569] text-center uppercase tracking-wider text-[11px] shadow-xs min-w-[170px]"
                >
                  5. REMARKS & ACTIONS
                </th>
              </tr>

              {/* Sub Columns Header: Row 2 (Sticky top-27px) */}
              <tr className="text-white font-bold text-[10px] select-none">
                {/* Col 1: No */}
                <th className="sticky top-[27px] z-20 py-1 px-1 w-8 text-center border-b border-r border-[#475569] bg-[#334155]">
                  No
                </th>

                {/* Col 2: Stage */}
                <th className="sticky top-[27px] z-20 py-1 px-1.5 min-w-[130px] w-36 text-center border-b border-r border-[#475569] bg-[#334155]">
                  Stage
                </th>

                {/* Col 3: Photo / Spec */}
                <th className="sticky top-[27px] z-20 py-1 px-1 w-16 text-center border-b border-r border-[#475569] bg-[#334155]">
                  <div>{isEn ? 'Photo' : 'รูปชิ้นงาน'}</div>
                  <div className="text-[8px] text-slate-300 font-normal">Photo/Spec</div>
                </th>

                {/* Col 4: Part Name & DWG No. */}
                <th className="sticky top-[27px] z-20 py-1 px-2 min-w-[160px] text-left border-b border-r border-[#475569] bg-[#334155]">
                  Part Name & DWG No.
                </th>

                {/* Col 5: Ready EA */}
                <th className="sticky top-[27px] z-20 py-1 px-1.5 text-center border-b border-r border-[#475569] bg-[#143224] text-emerald-300 min-w-[115px]">
                  <div className="font-black text-[11px]">{isEn ? 'Ready' : 'พร้อมเบิก'}</div>
                  <div className="text-[8px] text-emerald-200 font-normal">QC Passed - Issued</div>
                </th>

                {/* Col 6: Issued to Production EA */}
                <th className="sticky top-[27px] z-20 py-1 px-1.5 text-center border-b border-r border-[#475569] bg-[#2e1e12] text-orange-300 min-w-[100px]">
                  <div className="font-black text-[11px]">{isEn ? 'Issued' : 'เบิกใช้แล้ว'}</div>
                  <div className="text-[8px] text-orange-200 font-normal">Dispatched / Edit</div>
                </th>

                {/* Col 6: Ready for QC EA */}
                <th className="sticky top-[27px] z-20 py-1 px-1.5 text-center border-b border-r border-[#475569] bg-[#122a40] text-sky-300 min-w-[85px]">
                  <div className="font-black text-[11px]">{isEn ? 'Ready QC' : 'รอตรวจ QC'}</div>
                  <div className="text-[8px] text-sky-200 font-normal">Awaiting QC</div>
                </th>

                {/* Col 7: In-Process EA */}
                <th className="sticky top-[27px] z-20 py-1 px-1.5 text-center border-b border-r border-[#475569] bg-[#2a1a38] text-purple-300 min-w-[90px]">
                  <div className="font-black text-[11px]">{isEn ? 'Grinding' : 'กำลังเจียร'}</div>
                  <div className="text-[8px] text-purple-200 font-normal">In-Process</div>
                </th>

                {/* Col 8: Awaiting / Urgent / Postponed EA */}
                <th className="sticky top-[27px] z-20 py-1 px-1.5 text-center border-b border-r border-[#475569] bg-[#382a14] text-amber-300 min-w-[105px]">
                  <div className="font-black text-[11px]">{isEn ? 'Queued' : 'รอส่งซ่อม/คิว'}</div>
                  <div className="text-[8px] text-amber-200 font-normal">Urg/Wait/Post</div>
                </th>

                {/* Col 9: Scrapped EA */}
                <th className="sticky top-[27px] z-20 py-1 px-1.5 text-center border-b border-r border-[#475569] bg-[#361722] text-rose-300 min-w-[75px]">
                  <div className="font-black text-[11px]">{isEn ? 'Scrap' : 'คัดทิ้ง'}</div>
                  <div className="text-[8px] text-rose-200 font-normal">Scrapped</div>
                </th>

                {/* Col 10: Total Circulation EA */}
                <th className="sticky top-[27px] z-20 py-1 px-1.5 text-center border-b border-r border-[#475569] bg-[#1e2a3a] text-cyan-300 min-w-[85px]">
                  <div className="font-black text-[11px]">{isEn ? 'Total Pool' : 'รวมหมุนเวียน'}</div>
                  <div className="text-[8px] text-cyan-200 font-normal">Total Pool</div>
                </th>

                {/* Cols 9 - 15: Ready per line E1 - E5 */}
                {LINE_COLUMNS.map(col => (
                  <th key={col.id} className="sticky top-[27px] z-20 py-0.5 px-1 text-center border-b border-r border-[#475569] bg-[#203426] text-[#00FF7F] min-w-[48px]">
                    <div className="font-bold text-white text-[10px]">{col.id}</div>
                    <div className="text-[8px] text-slate-300 font-normal leading-tight">{col.subName}</div>
                  </th>
                ))}

                {/* Col 16: Safety Stock Target */}
                <th className="sticky top-[27px] z-20 py-1 px-1.5 text-center border-b border-r border-[#475569] bg-[#3a2d1e] text-amber-300 min-w-[85px]">
                  <div>{isEn ? 'Safety Min' : 'เกณฑ์สำรอง'}</div>
                  <div className="text-[8px] text-slate-300 font-normal">Safety Target</div>
                </th>

                {/* Col 17: Status */}
                <th className="sticky top-[27px] z-20 py-1 px-1.5 text-center border-b border-r border-[#475569] bg-[#3a2d1e] text-amber-300 min-w-[110px]">
                  <div>{isEn ? 'Status' : 'สถานะความพร้อม'}</div>
                  <div className="text-[8px] text-slate-300 font-normal">Buffer Status</div>
                </th>

                {/* Col 18: Notes */}
                <th className="sticky top-[27px] z-20 py-1 px-2 text-left border-b border-r border-[#475569] bg-[#334155] min-w-[140px]">
                  {isEn ? 'Repair Notes' : 'หมายเหตุงานซ่อม'}
                </th>

                {/* Col 19: Actions */}
                <th className="sticky top-[27px] z-20 py-1 px-1 text-center border-b border-[#475569] bg-[#334155] min-w-[80px]">
                  Actions
                </th>
              </tr>
            </thead>

            {/* Table Body */}
            <tbody>
              {filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={22} className="py-10 text-center text-slate-400 bg-[#161b24] border-b border-[#334155]">
                    {isEn ? 'No repair stock parts matching filter criteria' : 'ไม่พบรายการอะไหล่ซ่อมที่ตรงกับเงื่อนไขการค้นหา'}
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  let rowBgClass = "bg-[#141a24] hover:bg-[#1a2332]";
                  if (row.isCriticalEmpty) {
                    rowBgClass = "bg-[#291218] hover:bg-[#341620]";
                  } else if (row.isBelowSafety) {
                    rowBgClass = "bg-[#271d13] hover:bg-[#322518]";
                  }

                  const editedRow = isEditing ? (editValues[row.partCode] || {}) : {};

                  return (
                    <tr 
                      key={row.partCode} 
                      className={`${rowBgClass} border-b border-[#242f44] transition-colors`}
                    >
                      {/* Col 1: No */}
                      <td className="py-1 px-1 text-center text-slate-400 font-bold border-r border-[#242f44]">
                        {row.no}
                      </td>

                      {/* Col 2: Stage */}
                      <td className="py-1 px-1 text-center border-r border-[#242f44]">
                        <span className={`inline-block px-1.5 py-0.5 text-[9px] font-bold border bg-[#0d1117] uppercase rounded-xs ${getStageColor(row.stageName)}`}>
                          {row.stageName}
                        </span>
                      </td>

                      {/* Col 3: รูปชิ้นงาน (Photo / Spec) */}
                      <td className="py-1 px-1 text-center border-r border-[#242f44]">
                        {row.primaryPhoto ? (
                          <div 
                            onClick={() => setPreviewPhoto({ url: row.primaryPhoto.dataUrl, title: row.partName, partCode: row.partCode })}
                            className="group relative inline-block cursor-pointer"
                            title={isEn ? 'Click to enlarge part photo' : 'คลิกเพื่อดูรูปชิ้นงานขยายใหญ่'}
                          >
                            <img 
                              src={row.primaryPhoto.dataUrl} 
                              alt={row.partName} 
                              className="w-8 h-8 object-cover rounded border border-emerald-500/70 shadow-xs group-hover:scale-110 transition-transform" 
                            />
                            <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-emerald-400 border border-black shadow-xs"></span>
                          </div>
                        ) : (
                          <div className="w-8 h-8 rounded border border-dashed border-slate-700 mx-auto flex items-center justify-center text-slate-600 bg-[#0d121b]">
                            <ImageIcon className="w-3.5 h-3.5" />
                          </div>
                        )}
                      </td>

                      {/* Col 4: Part Name & Drawing No. */}
                      <td className="py-1 px-2 text-left border-r border-[#242f44]">
                        <div className="font-bold text-white text-xs hover:text-[#00FF00] transition-colors">
                          {row.partName}
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono flex items-center gap-1.5 mt-0.5">
                          <span className="text-cyan-400">{row.drawingCode}</span>
                          <span className="text-slate-600">|</span>
                          <span className="text-slate-500">{row.partCode}</span>
                        </div>
                      </td>

                      {/* Col 5: พร้อมเบิกใช้งาน (Ready to Use EA = Live QC Passed + Manual Delta) */}
                      <td className="py-1 px-1.5 text-center border-r border-[#242f44] bg-[#0e1d17] tabular-nums">
                        {isEditing ? (
                          <input
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            value={
                              readyInputDrafts[row.partCode] !== undefined
                                ? readyInputDrafts[row.partCode]
                                : String(editedRow.readyToUseQty !== undefined ? editedRow.readyToUseQty : row.readyToUseQty)
                            }
                            onFocus={(e) => {
                              const currentVal = editedRow.readyToUseQty !== undefined ? editedRow.readyToUseQty : row.readyToUseQty;
                              setReadyInputDrafts(prev => ({ ...prev, [row.partCode]: String(currentVal) }));
                              e.target.select();
                            }}
                            onChange={(e) => {
                              const digits = e.target.value.replace(/[^0-9]/g, '');
                              setReadyInputDrafts(prev => ({ ...prev, [row.partCode]: digits }));
                              const val = digits === '' ? 0 : Math.max(0, parseInt(digits, 10) || 0);
                              setEditValues(prev => ({
                                ...prev,
                                [row.partCode]: {
                                  ...(prev[row.partCode] || {}),
                                  readyToUseQty: val
                                }
                              }));
                              setHasUnsavedChanges(true);
                            }}
                            onBlur={() => {
                              setReadyInputDrafts(prev => {
                                const next = { ...prev };
                                delete next[row.partCode];
                                return next;
                              });
                            }}
                            className="w-16 bg-[#16271f] border border-emerald-500 text-emerald-300 font-black text-center text-xs py-0.5 focus:outline-none rounded font-mono tabular-nums"
                          />
                        ) : (
                          <div className="flex flex-col items-center justify-center gap-0.5">
                            <div className="flex items-center justify-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleQuickAdjustReady(row, -1)}
                                disabled={row.readyToUseQty <= 0}
                                className="w-5 h-5 rounded bg-[#16271f] hover:bg-[#1f3a2c] text-emerald-400 disabled:opacity-30 disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer text-xs font-bold shrink-0"
                                title={isEn ? 'Decrease ready stock by 1' : 'เบิกออก / ลดสต็อกพร้อมเบิก 1 ชิ้น'}
                              >
                                -
                              </button>
                              <input
                                type="text"
                                inputMode="numeric"
                                pattern="[0-9]*"
                                aria-label={isEn ? `Ready stock for ${row.partName}` : `จำนวนพร้อมเบิก ${row.partName}`}
                                title={isEn ? 'Type number freely and press Enter (or click outside) to save' : 'พิมพ์ตัวเลขได้อิสระ แล้วกด Enter หรือคลิกออกเพื่อบันทึก'}
                                value={
                                  readyInputDrafts[row.partCode] !== undefined
                                    ? readyInputDrafts[row.partCode]
                                    : String(row.readyToUseQty)
                                }
                                onFocus={(e) => {
                                  setReadyInputDrafts(prev => ({ ...prev, [row.partCode]: String(row.readyToUseQty) }));
                                  e.target.select();
                                }}
                                onChange={(e) => {
                                  const digits = e.target.value.replace(/[^0-9]/g, '');
                                  setReadyInputDrafts(prev => ({ ...prev, [row.partCode]: digits }));
                                }}
                                onBlur={() => {
                                  if (cancelReadyEditRef.current === row.partCode) {
                                    cancelReadyEditRef.current = null;
                                    setReadyInputDrafts(prev => {
                                      const next = { ...prev };
                                      delete next[row.partCode];
                                      return next;
                                    });
                                    return;
                                  }
                                  const draft = readyInputDrafts[row.partCode];
                                  setReadyInputDrafts(prev => {
                                    const next = { ...prev };
                                    delete next[row.partCode];
                                    return next;
                                  });
                                  if (draft !== undefined && draft.trim() !== '') {
                                    const parsed = Math.max(0, parseInt(draft, 10) || 0);
                                    if (parsed !== row.readyToUseQty) {
                                      const diff = parsed - row.readyToUseQty;
                                      handleSetReadyQty(row, parsed, `${diff > 0 ? '+' : ''}${diff}`);
                                    }
                                  }
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    (e.target as HTMLInputElement).blur();
                                  } else if (e.key === 'Escape') {
                                    cancelReadyEditRef.current = row.partCode;
                                    setReadyInputDrafts(prev => {
                                      const next = { ...prev };
                                      delete next[row.partCode];
                                      return next;
                                    });
                                    (e.target as HTMLInputElement).blur();
                                  } else if (e.key === 'ArrowUp') {
                                    e.preventDefault();
                                    const cur = parseInt(readyInputDrafts[row.partCode] ?? String(row.readyToUseQty), 10) || 0;
                                    setReadyInputDrafts(prev => ({ ...prev, [row.partCode]: String(cur + 1) }));
                                  } else if (e.key === 'ArrowDown') {
                                    e.preventDefault();
                                    const cur = parseInt(readyInputDrafts[row.partCode] ?? String(row.readyToUseQty), 10) || 0;
                                    setReadyInputDrafts(prev => ({ ...prev, [row.partCode]: String(Math.max(0, cur - 1)) }));
                                  }
                                }}
                                className={`w-12 bg-transparent hover:bg-[#16271f] focus:bg-[#16271f] border border-transparent hover:border-emerald-500/40 focus:border-emerald-400 focus:outline-none rounded px-1 py-0.5 text-center font-black font-mono tabular-nums text-xs transition-colors ${
                                  row.readyToUseQty === 0
                                    ? 'text-rose-400'
                                    : row.isBelowSafety
                                      ? 'text-amber-400'
                                      : 'text-emerald-300'
                                }`}
                              />
                              <button
                                type="button"
                                onClick={() => handleQuickAdjustReady(row, 1)}
                                className="w-5 h-5 rounded bg-[#16271f] hover:bg-[#1f3a2c] text-emerald-400 flex items-center justify-center transition-colors cursor-pointer text-xs font-bold shrink-0"
                                title={isEn ? 'Increase ready stock by 1' : 'เพิ่มสต็อกพร้อมเบิก 1 ชิ้น'}
                              >
                                +
                              </button>
                            </div>
                            {(row.liveQueue.completed > 0 || row.issuedQty > 0) && (
                              <span
                                className="text-[9px] text-emerald-300/80 font-mono whitespace-nowrap"
                                title={
                                  isEn
                                    ? `Cumulative QC Passed: ${row.liveQueue.completed} | Issued: ${row.issuedQty}`
                                    : `ผ่าน QC สะสม: ${row.liveQueue.completed} | เบิกใช้แล้ว: ${row.issuedQty}`
                                }
                              >
                                QC: {row.liveQueue.completed}{row.issuedQty > 0 ? ` · เบิก: ${row.issuedQty}` : ''}
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Col 6: เบิกใช้แล้ว (Issued to Production EA + Quick Issue / History) */}
                      <td className="py-1 px-1.5 text-center border-r border-[#242f44] bg-[#1d150f] tabular-nums">
                        <div className="flex flex-col items-center justify-center gap-0.5">
                          <div className="flex items-center justify-center gap-1">
                            {row.totalIssueHistoryCount > 0 ? (
                              <button
                                type="button"
                                onClick={() => handleOpenHistoryModal(row.partCode)}
                                className={`px-1.5 py-0.5 rounded text-xs font-black cursor-pointer transition-colors ${
                                  row.issuedQty > 0
                                    ? 'text-orange-300 bg-orange-950/60 hover:bg-orange-900/80 border border-orange-500/40'
                                    : 'text-slate-400 bg-slate-800/50 hover:bg-slate-700/70 border border-slate-700'
                                }`}
                                title={isEn ? 'View & edit issue history for this part' : 'คลิกดูประวัติและแก้ไขยอดเบิกของชิ้นส่วนนี้'}
                              >
                                {row.issuedQty}
                              </button>
                            ) : (
                              <span className="text-xs font-bold text-slate-500">0</span>
                            )}
                            {!isEditing && row.readyToUseQty > 0 && (
                              <button
                                type="button"
                                onClick={() => handleOpenIssueModal(row)}
                                className="px-1.5 py-0.5 rounded bg-orange-600/85 hover:bg-orange-500 text-white text-[10px] font-bold font-sans transition-colors cursor-pointer whitespace-nowrap"
                                title={isEn ? 'Issue ready stock to production line' : 'เบิกชิ้นส่วนไปใช้งาน'}
                              >
                                {isEn ? 'Issue' : 'เบิก'}
                              </button>
                            )}
                          </div>
                          {row.activeIssueCount > 0 && (
                            <span className="text-[9px] text-orange-300/80 font-mono">
                              {isEn ? `${row.activeIssueCount} tx` : `${row.activeIssueCount} รายการ`}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Col 6: รอตรวจ QC (Ready for QC EA) */}
                      <td className="py-1 px-1.5 text-center border-r border-[#242f44] bg-[#0f1d2b] tabular-nums">
                        <span className={`text-xs font-bold ${row.readyForQcQty > 0 ? 'text-sky-300 font-black' : 'text-slate-500'}`}>
                          {row.readyForQcQty}
                        </span>
                      </td>

                      {/* Col 7: กำลังเจียร (In-Process EA) */}
                      <td className="py-1 px-1.5 text-center border-r border-[#242f44] bg-[#1a1426] tabular-nums">
                        {isEditing ? (
                          <input
                            type="number"
                            min="0"
                            value={editedRow.inProcessQty !== undefined ? editedRow.inProcessQty : row.inProcessQty}
                            onChange={(e) => {
                              const val = Math.max(0, parseInt(e.target.value, 10) || 0);
                              setEditValues(prev => ({
                                ...prev,
                                [row.partCode]: {
                                  ...(prev[row.partCode] || {}),
                                  inProcessQty: val
                                }
                              }));
                              setHasUnsavedChanges(true);
                            }}
                            className="w-16 bg-[#241a36] border border-purple-500 text-purple-200 font-bold text-center text-xs py-0.5 focus:outline-none rounded"
                          />
                        ) : (
                          <span
                            className={`text-xs ${row.inProcessQty > 0 ? 'text-purple-300 font-black' : 'text-slate-500'}`}
                            title={row.inProcessQty > 0 ? (isEn ? `Synced from grinding queue: ${row.inProcessQty} EA` : `ซิงค์จากคิวกำลังเจียร: ${row.inProcessQty} ชิ้น`) : undefined}
                          >
                            {row.inProcessQty}
                          </span>
                        )}
                      </td>

                      {/* Col 8: รอส่งซ่อม / รอคิว (Urgent #1 + Waiting + Postponed EA) */}
                      <td className="py-1 px-1.5 text-center border-r border-[#242f44] bg-[#22190f] tabular-nums">
                        {isEditing ? (
                          <input
                            type="number"
                            min="0"
                            value={editedRow.awaitingRepairQty !== undefined ? editedRow.awaitingRepairQty : row.awaitingRepairQty}
                            onChange={(e) => {
                              const val = Math.max(0, parseInt(e.target.value, 10) || 0);
                              setEditValues(prev => ({
                                ...prev,
                                [row.partCode]: {
                                  ...(prev[row.partCode] || {}),
                                  awaitingRepairQty: val
                                }
                              }));
                              setHasUnsavedChanges(true);
                            }}
                            className="w-16 bg-[#302213] border border-amber-500 text-amber-200 font-bold text-center text-xs py-0.5 focus:outline-none rounded"
                          />
                        ) : (
                          <div className="flex flex-col items-center justify-center gap-0.5 font-bold">
                            <span className={`text-xs ${row.awaitingRepairQty > 0 ? 'text-amber-300 font-black' : 'text-slate-500'}`}>
                              {row.awaitingRepairQty}
                            </span>
                            {(row.liveQueue.emergency > 0 || row.liveQueue.waiting > 0 || row.liveQueue.postponed > 0) && (
                              <span className="text-[9px] text-amber-200/80 font-mono whitespace-nowrap">
                                {[
                                  row.liveQueue.emergency > 0 ? `🚨${row.liveQueue.emergency}` : '',
                                  row.liveQueue.waiting > 0 ? `⏳${row.liveQueue.waiting}` : '',
                                  row.liveQueue.postponed > 0 ? `🟡${row.liveQueue.postponed}` : ''
                                ].filter(Boolean).join(' ')}
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Col 9: คัดทิ้ง (Scrapped EA) */}
                      <td className="py-1 px-1.5 text-center border-r border-[#242f44] bg-[#241218] tabular-nums">
                        <span className={`text-xs font-bold ${row.scrappedQty > 0 ? 'text-rose-300 font-black' : 'text-slate-500'}`}>
                          {row.scrappedQty}
                        </span>
                      </td>

                      {/* Col 10: รวมหมุนเวียน (Total Circulation EA) */}
                      <td className="py-1 px-1.5 text-center border-r border-[#242f44] bg-[#121c29] tabular-nums">
                        <span className="font-black text-cyan-300 text-xs">
                          {row.totalCirculationQty}
                        </span>
                      </td>

                      {/* Cols 9 - 15: Ready per line E1 - E5 */}
                      {LINE_COLUMNS.map(col => {
                        const lineVal = row.lineAllocations[col.id] || 0;
                        return (
                          <td key={col.id} className="py-1 px-1 text-center border-r border-[#242f44]">
                            {isEditing ? (
                              <input
                                type="number"
                                min="0"
                                value={editedRow.lineAllocations?.[col.id] ?? lineVal}
                                onChange={(e) => {
                                  const val = Math.max(0, parseInt(e.target.value, 10) || 0);
                                  setEditValues(prev => ({
                                    ...prev,
                                    [row.partCode]: {
                                      ...(prev[row.partCode] || {}),
                                      lineAllocations: {
                                        ...(prev[row.partCode]?.lineAllocations || row.lineAllocations),
                                        [col.id]: val
                                      }
                                    }
                                  }));
                                  setHasUnsavedChanges(true);
                                }}
                                className="w-11 bg-[#101924] border border-slate-600 text-center text-[10px] text-white py-0.5 rounded focus:border-[#00FF00]"
                              />
                            ) : (
                              <span className={`text-xs ${lineVal > 0 ? 'text-slate-200 font-semibold' : 'text-slate-600'}`}>
                                {lineVal > 0 ? lineVal : '-'}
                              </span>
                            )}
                          </td>
                        );
                      })}

                      {/* Col 16: Safety Stock Target */}
                      <td className="py-1 px-1.5 text-center border-r border-[#242f44] bg-[#1d1710]">
                        {isEditing ? (
                          <input
                            type="number"
                            min="0"
                            value={editedRow.safetyStockTarget !== undefined ? editedRow.safetyStockTarget : row.safetyStockTarget}
                            onChange={(e) => {
                              const val = Math.max(0, parseInt(e.target.value, 10) || 0);
                              setEditValues(prev => ({
                                ...prev,
                                [row.partCode]: {
                                  ...(prev[row.partCode] || {}),
                                  safetyStockTarget: val
                                }
                              }));
                              setHasUnsavedChanges(true);
                            }}
                            className="w-14 bg-[#2b2116] border border-amber-500 text-amber-300 font-bold text-center text-xs py-0.5 focus:outline-none rounded"
                          />
                        ) : (
                          <span className="text-amber-300 font-mono text-xs font-bold">
                            {row.safetyStockTarget} EA
                          </span>
                        )}
                      </td>

                      {/* Col 17: Status Badge */}
                      <td className="py-1 px-1.5 text-center border-r border-[#242f44]">
                        {row.isCriticalEmpty ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-rose-950 text-rose-300 border border-rose-700 animate-pulse whitespace-nowrap">
                            {isEn ? '🔴 Out of Ready Stock' : '🔴 หมดสต็อกพร้อมเบิก'}
                          </span>
                        ) : row.isBelowSafety ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-amber-950 text-amber-300 border border-amber-700 whitespace-nowrap">
                            {isEn ? '🟡 Below Safety Stock' : '🟡 ต่ำกว่าเกณฑ์สำรอง'}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-950 text-emerald-300 border border-emerald-700 whitespace-nowrap">
                            {isEn ? '🟢 Normal Ready' : '🟢 พร้อมเบิกปกติ'}
                          </span>
                        )}
                      </td>

                      {/* Col 18: Notes */}
                      <td className="py-1 px-2 text-left border-r border-[#242f44]">
                        {isEditing ? (
                          <input
                            type="text"
                            value={editedRow.notes !== undefined ? editedRow.notes : row.notes}
                            placeholder={isEn ? 'Enter repair notes...' : 'ระบุหมายเหตุงานซ่อม...'}
                            onChange={(e) => {
                              const val = e.target.value;
                              setEditValues(prev => ({
                                ...prev,
                                [row.partCode]: {
                                  ...(prev[row.partCode] || {}),
                                  notes: val
                                }
                              }));
                              setHasUnsavedChanges(true);
                            }}
                            className="w-full bg-[#101622] border border-slate-600 px-1.5 py-0.5 text-xs text-slate-200 rounded focus:border-[#00FF00]"
                          />
                        ) : (
                          <span className="text-[11px] text-slate-400 truncate block max-w-[160px]" title={row.notes}>
                            {row.notes || '-'}
                          </span>
                        )}
                      </td>

                      {/* Col 22: Actions */}
                      <td className="py-1 px-1 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleOpenIssueModal(row)}
                            disabled={row.readyToUseQty <= 0}
                            className="p-1 rounded bg-[#231911] hover:bg-[#352417] text-orange-300 hover:text-white border border-orange-600/50 disabled:opacity-30 disabled:cursor-not-allowed cursor-pointer transition-colors"
                            title={isEn ? 'Issue ready parts to line' : 'เบิกชิ้นส่วนไปใช้งานจริง'}
                          >
                            <Send className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenHistoryModal(row.partCode)}
                            className={`p-1 rounded border cursor-pointer transition-colors ${
                              row.totalIssueHistoryCount > 0
                                ? 'bg-[#1c1a28] hover:bg-[#2a273d] text-amber-300 border-amber-500/40'
                                : 'bg-[#161c28] hover:bg-[#20293b] text-slate-500 border-slate-700'
                            }`}
                            title={isEn ? 'View / Edit Issue History' : 'ดูประวัติการเบิก / แก้ไขยอดเบิก'}
                          >
                            <History className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (onNavigateToMaster) {
                                onNavigateToMaster();
                              }
                            }}
                            className="p-1 rounded bg-[#162132] hover:bg-[#203048] text-cyan-300 hover:text-white border border-[#2d3e58] cursor-pointer transition-colors"
                            title={isEn ? 'Open details in Part Master' : 'เปิดดูรายละเอียดใน Part Master'}
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ======================================================== */}
      {/* 4. MODALS */}
      {/* ======================================================== */}
      {/* Photo Preview Modal */}
      {previewPhoto && (
        <div 
          onClick={() => setPreviewPhoto(null)} 
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4 backdrop-blur-xs animate-fadeIn"
        >
          <div 
            onClick={e => e.stopPropagation()} 
            className="bg-[#111622] border border-cyan-500/50 rounded-lg max-w-lg w-full overflow-hidden shadow-2xl p-4 space-y-3"
          >
            <div className="flex items-center justify-between border-b border-slate-700 pb-2">
              <div>
                <h3 className="font-bold text-sm text-white font-mono">{previewPhoto.title}</h3>
                <span className="text-xs text-cyan-400 font-mono">{previewPhoto.partCode}</span>
              </div>
              <button 
                onClick={() => setPreviewPhoto(null)}
                className="text-slate-400 hover:text-white p-1 rounded hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="bg-black/60 rounded-md p-2 flex items-center justify-center max-h-[380px] overflow-hidden">
              <img 
                src={previewPhoto.url} 
                alt={previewPhoto.title} 
                className="max-h-[360px] w-auto object-contain rounded" 
              />
            </div>
            <div className="flex justify-end pt-1">
              <button 
                onClick={() => setPreviewPhoto(null)}
                className="px-4 py-1.5 bg-slate-800 hover:bg-slate-700 text-white text-xs font-mono font-bold rounded cursor-pointer"
              >
                {isEn ? 'Close' : 'ปิดหน้าต่าง'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Issue Ready Stock Modal */}
      {issueModalRow && (
        <div
          onClick={() => setIssueModalRow(null)}
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4 backdrop-blur-xs animate-fadeIn"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="bg-[#111622] border border-orange-500/50 rounded-lg max-w-lg w-full overflow-hidden shadow-2xl"
          >
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#232f48] bg-[#161c2a]">
              <div>
                <h3 className="font-bold text-sm text-white">
                  {isEn ? 'Issue Ready Spare Parts' : 'เบิกจ่ายอะไหล่พร้อมใช้งาน'}
                </h3>
                <p className="text-xs text-slate-400 font-mono mt-0.5">
                  {issueModalRow.partName} · {issueModalRow.partCode}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIssueModalRow(null)}
                className="text-slate-400 hover:text-white p-1 rounded hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmitIssue} className="p-4 space-y-3">
              {/* Live Stock Context Strip */}
              <div className="grid grid-cols-3 gap-2 font-mono tabular-nums text-center">
                <div className="bg-[#0d1420] border border-[#232f48] rounded p-2">
                  <div className="text-[10px] text-slate-400">{isEn ? 'QC Passed' : 'ผ่าน QC สะสม'}</div>
                  <div className="text-base font-bold text-cyan-300 mt-0.5">{issueModalRow.liveQueue.completed} EA</div>
                </div>
                <div className="bg-[#0d1420] border border-[#232f48] rounded p-2">
                  <div className="text-[10px] text-slate-400">{isEn ? 'Already Issued' : 'เบิกใช้แล้ว'}</div>
                  <div className="text-base font-bold text-orange-300 mt-0.5">{issueModalRow.issuedQty} EA</div>
                </div>
                <div className="bg-[#0d1b15] border border-emerald-500/40 rounded p-2">
                  <div className="text-[10px] text-emerald-300">{isEn ? 'Available Ready' : 'พร้อมเบิกคงเหลือ'}</div>
                  <div className="text-base font-black text-emerald-300 mt-0.5">{issueModalRow.readyToUseQty} EA</div>
                </div>
              </div>

              {/* Line Allocation Preview */}
              <div className="bg-[#0b1019] border border-[#232f48] rounded p-2">
                <div className="text-[10px] text-slate-400 mb-1.5 font-mono">
                  {isEn ? 'Ready stock by line:' : 'ยอดพร้อมเบิกแยกตามไลน์ (คลิกเลือกไลน์ปลายทาง):'}
                </div>
                <div className="grid grid-cols-7 gap-1 font-mono tabular-nums">
                  {LINE_COLUMNS.map(col => {
                    const lineQty = issueModalRow.lineAllocations[col.id] || 0;
                    const selected = issueFormLine === col.id;
                    return (
                      <button
                        key={col.id}
                        type="button"
                        onClick={() => setIssueFormLine(col.id)}
                        className={`py-1.5 px-1 rounded border text-center cursor-pointer transition-colors ${
                          selected
                            ? 'bg-orange-950 border-orange-400 text-orange-200 font-bold'
                            : 'bg-[#121824] border-[#232f48] text-slate-300 hover:border-slate-500'
                        }`}
                      >
                        <div className="text-[10px] font-bold">{col.id}</div>
                        <div className={`text-xs font-black ${lineQty > 0 ? 'text-emerald-300' : 'text-slate-500'}`}>
                          {lineQty}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 font-medium mb-1">
                    {isEn ? 'Issue Quantity (EA)' : 'จำนวนที่เบิกใช้งานจริง (EA)'}
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={Math.max(1, issueModalRow.readyToUseQty)}
                    value={issueFormQty}
                    onChange={e => {
                      setIssueFormQty(Math.max(0, parseInt(e.target.value, 10) || 0));
                      setIssueFormError(null);
                    }}
                    className="w-full bg-[#0d121c] border border-[#334155] focus:border-orange-400 rounded px-3 py-1.5 text-sm font-mono font-bold text-white focus:outline-none"
                  />
                  <div className="flex items-center gap-1 mt-1.5">
                    {[1, 5, 10].map(preset => (
                      <button
                        key={preset}
                        type="button"
                        disabled={issueModalRow.readyToUseQty < preset}
                        onClick={() => {
                          setIssueFormQty(preset);
                          setIssueFormError(null);
                        }}
                        className="px-2 py-0.5 rounded bg-[#182030] hover:bg-[#232e44] disabled:opacity-30 text-[11px] font-mono text-slate-200 border border-[#2d3b55] cursor-pointer"
                      >
                        {preset}
                      </button>
                    ))}
                    <button
                      type="button"
                      disabled={issueModalRow.readyToUseQty <= 0}
                      onClick={() => {
                        setIssueFormQty(issueModalRow.readyToUseQty);
                        setIssueFormError(null);
                      }}
                      className="px-2 py-0.5 rounded bg-[#182030] hover:bg-[#232e44] disabled:opacity-30 text-[11px] font-mono text-emerald-300 border border-emerald-600/40 cursor-pointer"
                    >
                      {isEn ? `All (${issueModalRow.readyToUseQty})` : `ทั้งหมด (${issueModalRow.readyToUseQty})`}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-slate-300 font-medium mb-1">
                    {isEn ? 'Requester / Technician' : 'ผู้เบิก / ผู้รับชิ้นงาน'}
                  </label>
                  <input
                    type="text"
                    value={issueFormRequester}
                    onChange={e => setIssueFormRequester(e.target.value)}
                    placeholder={isEn ? 'Operator name...' : 'ระบุชื่อผู้เบิก...'}
                    className="w-full bg-[#0d121c] border border-[#334155] focus:border-orange-400 rounded px-3 py-1.5 text-sm text-white focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 font-medium mb-1">
                    {isEn ? 'Die / Machine Code (Optional)' : 'รหัสแม่พิมพ์ / เครื่องจักร (ถ้ามี)'}
                  </label>
                  <input
                    type="text"
                    value={issueFormDieCode}
                    onChange={e => setIssueFormDieCode(e.target.value)}
                    placeholder="e.g. FD-E5-01"
                    className="w-full bg-[#0d121c] border border-[#334155] focus:border-orange-400 rounded px-3 py-1.5 text-xs font-mono text-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 font-medium mb-1">
                    {isEn ? 'Dispatch Note (Optional)' : 'หมายเหตุการเบิก / นำไปติดตั้ง'}
                  </label>
                  <input
                    type="text"
                    value={issueFormNote}
                    onChange={e => setIssueFormNote(e.target.value)}
                    placeholder={isEn ? 'Reason / shift note...' : 'เช่น เปลี่ยนรอบ PM / หน้างานขอเบิก'}
                    className="w-full bg-[#0d121c] border border-[#334155] focus:border-orange-400 rounded px-3 py-1.5 text-xs text-white focus:outline-none"
                  />
                </div>
              </div>

              {issueFormQty > (issueModalRow.lineAllocations[issueFormLine] || 0) &&
                issueFormQty <= issueModalRow.readyToUseQty && (
                  <div className="text-[11px] text-amber-300 bg-amber-950/50 border border-amber-600/40 rounded px-2.5 py-1.5">
                    {isEn
                      ? `Line ${issueFormLine} has ${issueModalRow.lineAllocations[issueFormLine] || 0} EA directly allocated; remaining pieces will draw from shared ready pool.`
                      : `ไลน์ ${issueFormLine} มียอดจัดสรรตรง ${issueModalRow.lineAllocations[issueFormLine] || 0} ชิ้น ส่วนที่เหลือจะตัดจากยอดพร้อมเบิกรวม`}
                  </div>
                )}

              {issueFormError && (
                <div className="text-xs text-rose-300 bg-rose-950/60 border border-rose-600/50 rounded px-2.5 py-1.5">
                  {issueFormError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#232f48]">
                <button
                  type="button"
                  onClick={() => setIssueModalRow(null)}
                  className="px-4 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold rounded cursor-pointer"
                >
                  {isEn ? 'Cancel' : 'ยกเลิก'}
                </button>
                <button
                  type="submit"
                  disabled={issueModalRow.readyToUseQty <= 0}
                  className="px-4 py-1.5 bg-orange-600 hover:bg-orange-500 disabled:opacity-40 text-white text-xs font-bold rounded flex items-center gap-1.5 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Confirm Issue' : 'ยืนยันบันทึกเบิกใช้'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Issue History & Edit/Reverse Modal */}
      {isHistoryModalOpen && (
        <div
          onClick={() => setIsHistoryModalOpen(false)}
          className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4 backdrop-blur-xs animate-fadeIn"
        >
          <div
            onClick={e => e.stopPropagation()}
            className="bg-[#111622] border border-[#2d3b55] rounded-lg max-w-5xl w-full max-h-[88vh] flex flex-col overflow-hidden shadow-2xl"
          >
            {/* Modal Header */}
            <div className="flex items-center justify-between px-4 py-3 border-b border-[#232f48] bg-[#161c2a] shrink-0">
              <div>
                <h3 className="font-bold text-sm sm:text-base text-white flex items-center gap-2">
                  <History className="w-4 h-4 text-orange-400" />
                  <span>
                    {isEn
                      ? 'Repair Stock Issue History & Adjustments'
                      : 'ประวัติการเบิกอะไหล่ซ่อมไปใช้งาน & แก้ไข/คืนยอด'}
                  </span>
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  {historyPartFilter
                    ? isEn
                      ? `Showing records for ${historyPartFilter} · Edit quantity or return unused pieces to ready stock`
                      : `กำลังแสดงรายการของ ${historyPartFilter} · สามารถแก้ไขจำนวนเบิกหรือกดคืนเข้าสต็อกพร้อมเบิกได้ทันที`
                    : isEn
                    ? 'Edit issued quantities or reverse dispatches back into Ready Stock with automatic Audit Log tracking'
                    : 'ตรวจสอบ แก้ไขจำนวนที่เบิกไปแล้ว หรือยกเลิกคืนเข้าสต็อกพร้อมเบิก พร้อมบันทึก Audit Log อัตโนมัติ'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsHistoryModalOpen(false)}
                className="text-slate-400 hover:text-white p-1 rounded hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Filter Strip */}
            <div className="px-4 py-2.5 bg-[#0e131e] border-b border-[#232f48] flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                {historyPartFilter && (
                  <button
                    type="button"
                    onClick={() => setHistoryPartFilter(null)}
                    className="px-2.5 py-1 rounded bg-cyan-950/70 hover:bg-cyan-900 text-cyan-300 border border-cyan-500/40 text-xs font-medium cursor-pointer"
                  >
                    {isEn ? 'Show All Parts' : 'ดูประวัติทุกชิ้นส่วน'}
                  </button>
                )}
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2" />
                  <input
                    type="text"
                    value={historySearch}
                    onChange={e => setHistorySearch(e.target.value)}
                    placeholder={isEn ? 'Search part, requester, note...' : 'ค้นหาชิ้นส่วน, ผู้เบิก, หมายเหตุ...'}
                    className="pl-8 pr-3 py-1 bg-[#141a28] border border-[#334155] rounded text-xs text-white focus:outline-none focus:border-orange-400 w-56"
                  />
                </div>
                <select
                  value={historyLineFilter}
                  onChange={e => setHistoryLineFilter(e.target.value)}
                  className="bg-[#141a28] border border-[#334155] rounded px-2 py-1 text-xs text-slate-200 font-mono focus:outline-none"
                >
                  <option value="ALL">{isEn ? 'All Lines' : 'ทุกไลน์'}</option>
                  {LINE_COLUMNS.map(c => (
                    <option key={c.id} value={c.id}>{c.id}</option>
                  ))}
                </select>
                <div className="flex items-center gap-1 p-0.5 bg-[#141a28] border border-[#334155] rounded text-xs">
                  {(['ALL', 'ACTIVE', 'REVERSED'] as const).map(st => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setHistoryStatusFilter(st)}
                      className={`px-2 py-0.5 rounded cursor-pointer transition-colors ${
                        historyStatusFilter === st
                          ? 'bg-orange-600 text-white font-bold'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {st === 'ALL'
                        ? isEn ? 'All' : 'ทั้งหมด'
                        : st === 'ACTIVE'
                        ? isEn ? 'Active' : 'เบิกใช้งาน'
                        : isEn ? 'Returned' : 'คืนสต็อกแล้ว'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-slate-300">
                <span>
                  {isEn ? 'Active Issued:' : 'เบิกสุทธิในมุมมอง:'}{' '}
                  <strong className="text-orange-300">
                    {filteredHistoryRecords
                      .filter(r => r.status !== 'REVERSED')
                      .reduce((s, r) => s + r.quantity, 0)}{' '}
                    EA
                  </strong>
                </span>
                <span className="text-slate-600">·</span>
                <span>{filteredHistoryRecords.length} {isEn ? 'records' : 'รายการ'}</span>
              </div>
            </div>

            {/* Records List */}
            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {filteredHistoryRecords.length === 0 ? (
                <div className="py-12 text-center text-slate-400 text-xs">
                  {isEn
                    ? 'No issue records found. Use the Issue button on any Ready part row to log dispatches.'
                    : 'ยังไม่มีประวัติการเบิกใช้งาน กดปุ่ม "เบิก" ในคอลัมน์เบิกใช้แล้วเพื่อบันทึกการส่งงานไปใช้งานจริง'}
                </div>
              ) : (
                filteredHistoryRecords.map(rec => {
                  const isReversed = rec.status === 'REVERSED';
                  const isEditingThis = editingIssueId === rec.id;
                  const isReversingThis = reversingIssueId === rec.id;
                  const partRow = repairStockRows.find(r => r.partCode === rec.partCode);
                  const maxEditableQty = rec.quantity + (partRow?.readyToUseQty ?? 0);

                  return (
                    <div
                      key={rec.id}
                      className={`border rounded p-3 transition-colors ${
                        isReversed
                          ? 'bg-[#12151f] border-[#23293a] opacity-75'
                          : 'bg-[#141a26] border-[#29354d]'
                      }`}
                    >
                      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className={`font-bold ${isReversed ? 'line-through text-slate-400' : 'text-white'}`}>
                              {rec.partName}
                            </span>
                            <span className="text-slate-500 font-mono">{rec.partCode}</span>
                            <span className="text-slate-600">·</span>
                            <span className="font-mono font-bold text-cyan-300">LINE {rec.lineId}</span>
                            <span className="text-slate-600">·</span>
                            <span
                              className={`font-mono font-black ${
                                isReversed ? 'line-through text-slate-400' : 'text-orange-300'
                              }`}
                            >
                              {rec.quantity} EA
                            </span>
                            {rec.originalQuantity !== rec.quantity && !isReversed && (
                              <span className="text-[11px] text-amber-300/80 font-mono">
                                ({isEn ? `orig ${rec.originalQuantity}` : `เดิม ${rec.originalQuantity}`})
                              </span>
                            )}
                            <span className="text-slate-600">·</span>
                            <span className={isReversed ? 'text-slate-400' : 'text-emerald-300'}>
                              {isReversed
                                ? isEn
                                  ? 'Returned to Stock'
                                  : 'คืนเข้าสต็อกแล้ว'
                                : isEn
                                ? 'Issued Active'
                                : 'เบิกใช้งานแล้ว'}
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400 font-mono">
                            <span>{new Date(rec.issuedAt).toLocaleString(isEn ? 'en-GB' : 'th-TH')}</span>
                            <span className="text-slate-600">·</span>
                            <span>{isEn ? 'By:' : 'ผู้เบิก:'} {rec.requestedBy}</span>
                            {rec.dieCode && (
                              <>
                                <span className="text-slate-600">·</span>
                                <span>Die: {rec.dieCode}</span>
                              </>
                            )}
                            {rec.note && (
                              <>
                                <span className="text-slate-600">·</span>
                                <span className="text-slate-300 font-sans">{rec.note}</span>
                              </>
                            )}
                            {isReversed && rec.reversalReason && (
                              <>
                                <span className="text-slate-600">·</span>
                                <span className="text-rose-300 font-sans">
                                  {isEn ? 'Return reason:' : 'เหตุผลคืน:'} {rec.reversalReason}
                                </span>
                              </>
                            )}
                          </div>
                        </div>

                        {!isReversed && !isEditingThis && !isReversingThis && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleStartEditIssue(rec)}
                              className="px-2.5 py-1 rounded bg-[#1d2738] hover:bg-[#27354d] text-cyan-300 border border-cyan-600/40 text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>{isEn ? 'Edit Qty' : 'แก้ไขจำนวน'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingIssueId(null);
                                setReversingIssueId(rec.id);
                                setReverseIssueReason('');
                              }}
                              className="px-2.5 py-1 rounded bg-[#2b171d] hover:bg-[#3c1e27] text-rose-300 border border-rose-600/40 text-xs font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
                            >
                              <Undo2 className="w-3.5 h-3.5" />
                              <span>{isEn ? 'Return All' : 'คืนสต็อกทั้งหมด'}</span>
                            </button>
                          </div>
                        )}
                      </div>

                      {/* Inline Edit Quantity Controls */}
                      {isEditingThis && (
                        <div className="mt-2.5 pt-2.5 border-t border-[#29354d] bg-[#0e1420] rounded p-2.5 space-y-2">
                          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 items-end">
                            <div>
                              <label className="block text-[11px] text-slate-400 mb-1">
                                {isEn ? `New Qty (1–${maxEditableQty})` : `จำนวนใหม่ (1–${maxEditableQty})`}
                              </label>
                              <input
                                type="number"
                                min={1}
                                max={maxEditableQty}
                                value={editIssueQty}
                                onChange={e => {
                                  setEditIssueQty(Math.max(0, parseInt(e.target.value, 10) || 0));
                                  setEditIssueError(null);
                                }}
                                className="w-full bg-[#141c2c] border border-cyan-500/60 rounded px-2.5 py-1 text-xs font-mono font-bold text-white focus:outline-none"
                              />
                            </div>
                            <div>
                              <label className="block text-[11px] text-slate-400 mb-1">
                                {isEn ? 'Line' : 'ไลน์ใช้งาน'}
                              </label>
                              <select
                                value={editIssueLine}
                                onChange={e => setEditIssueLine(e.target.value as ProductionLineId)}
                                className="w-full bg-[#141c2c] border border-[#334155] rounded px-2 py-1 text-xs font-mono text-white focus:outline-none"
                              >
                                {LINE_COLUMNS.map(c => (
                                  <option key={c.id} value={c.id}>{c.id}</option>
                                ))}
                              </select>
                            </div>
                            <div className="sm:col-span-2">
                              <label className="block text-[11px] text-slate-400 mb-1">
                                {isEn ? 'Adjustment Reason (Optional)' : 'เหตุผลการแก้ไขยอด (ถ้ามี)'}
                              </label>
                              <input
                                type="text"
                                value={editIssueReason}
                                onChange={e => setEditIssueReason(e.target.value)}
                                placeholder={isEn ? 'e.g. Returned 5 unused pieces' : 'เช่น คืนชิ้นส่วนที่ไม่ได้ใช้งาน 5 ชิ้น'}
                                className="w-full bg-[#141c2c] border border-[#334155] rounded px-2.5 py-1 text-xs text-white focus:outline-none"
                              />
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-mono text-slate-300">
                              {editIssueQty < rec.quantity
                                ? isEn
                                  ? `Will return +${rec.quantity - editIssueQty} EA back to Ready Stock`
                                  : `จะคืนยอด +${rec.quantity - editIssueQty} ชิ้น กลับเข้าพร้อมเบิก`
                                : editIssueQty > rec.quantity
                                ? isEn
                                  ? `Will issue +${editIssueQty - rec.quantity} additional EA from Ready Stock`
                                  : `จะตัดเบิกเพิ่มอีก ${editIssueQty - rec.quantity} ชิ้น จากสต็อกพร้อมเบิก`
                                : isEn
                                ? 'No quantity change'
                                : 'จำนวนคงเดิม'}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingIssueId(null);
                                  setEditIssueError(null);
                                }}
                                className="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs cursor-pointer"
                              >
                                {isEn ? 'Cancel' : 'ยกเลิก'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSaveEditIssue(rec)}
                                className="px-3 py-1 rounded bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>{isEn ? 'Save Edit' : 'บันทึกแก้ไข'}</span>
                              </button>
                            </div>
                          </div>

                          {editIssueError && (
                            <div className="text-xs text-rose-300 bg-rose-950/60 border border-rose-600/40 rounded px-2.5 py-1">
                              {editIssueError}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Inline Confirm Full Reversal */}
                      {isReversingThis && (
                        <div className="mt-2.5 pt-2.5 border-t border-rose-600/30 bg-[#1d1117] rounded p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <input
                            type="text"
                            value={reverseIssueReason}
                            onChange={e => setReverseIssueReason(e.target.value)}
                            placeholder={
                              isEn
                                ? `Return reason for ${rec.quantity} EA (optional)...`
                                : `ระบุเหตุผลที่คืนสต็อก ${rec.quantity} ชิ้น (ถ้ามี)...`
                            }
                            className="flex-1 bg-[#140d11] border border-rose-500/40 rounded px-2.5 py-1 text-xs text-white focus:outline-none"
                          />
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setReversingIssueId(null)}
                              className="px-3 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs cursor-pointer"
                            >
                              {isEn ? 'Cancel' : 'ยกเลิก'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleConfirmReverseIssue(rec)}
                              className="px-3 py-1 rounded bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                            >
                              <Undo2 className="w-3.5 h-3.5" />
                              <span>{isEn ? `Confirm Return ${rec.quantity} EA` : `ยืนยันคืน ${rec.quantity} ชิ้น`}</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Stage Management Modal */}
      {isStageManagerOpen && (
        <StageManagementModal
          isOpen={isStageManagerOpen}
          onClose={() => setIsStageManagerOpen(false)}
        />
      )}

      {/* Discard Unsaved Changes Modal */}
      {isDiscardConfirmOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={e => e.stopPropagation()}
        >
          <div className="bg-[#0f172a] border border-amber-500/40 rounded-2xl max-w-md w-full p-5 shadow-2xl space-y-4 text-xs">
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-xl bg-amber-950/60 border border-amber-500/40 text-amber-400 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-black text-white">
                  {isEn ? 'Discard Unsaved Changes?' : 'ยกเลิกการแก้ไขที่ยังไม่บันทึก?'}
                </h4>
                <p className="text-slate-300 leading-relaxed">
                  {isEn
                    ? 'You have unsaved changes. Discard changes and exit edit mode?'
                    : 'คุณมีการแก้ไขที่ยังไม่ได้บันทึก ต้องการยกเลิกใช่หรือไม่?'}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => setIsDiscardConfirmOpen(false)}
                className="px-4 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold cursor-pointer whitespace-nowrap"
              >
                {isEn ? 'Keep Editing' : 'กลับไปแก้ไขต่อ'}
              </button>
              <button
                type="button"
                onClick={handleConfirmDiscard}
                className="px-4 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold cursor-pointer whitespace-nowrap"
              >
                {isEn ? 'Discard Changes' : 'ยืนยันละทิ้งการแก้ไข'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
