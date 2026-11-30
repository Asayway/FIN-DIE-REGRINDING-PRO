import {
  LineActiveConfiguration,
  PartMaster,
  PartRepairStockItem,
  PartWorkpiecePhoto,
  RepairStockIssueRecord,
  ProductionLineId
} from '../types';
import { RegrindWorkTicket } from '../types/regrind';
import { CanonicalStatusKey, resolveUnifiedStatusKey } from './statusHelper';
import { deriveLogicalStage } from './stageUtils';

export interface LivePartQueueBuckets {
  emergency: number;
  inProcess: number;
  waiting: number;
  postponed: number;
  readyForQc: number;
  completed: number;
  scrap: number;
  awaitingTotal: number;
  jobsByStatus: Record<CanonicalStatusKey, number>;
  completedByLine: Record<string, number>;
}

export interface ComputedRepairStockRow {
  no: number;
  partCode: string;
  partName: string;
  drawingCode: string;
  stageName: string;
  readyToUseQty: number;
  issuedQty: number;
  issuedByLine: Record<string, number>;
  activeIssueCount: number;
  totalIssueHistoryCount: number;
  readyForQcQty: number;
  inProcessQty: number;
  awaitingRepairQty: number;
  scrappedQty: number;
  totalCirculationQty: number;
  safetyStockTarget: number;
  lineAllocations: Record<string, number>;
  manualReadyDelta: number;
  manualAwaitingDelta: number;
  manualLineDeltas: Record<string, number>;
  isBelowSafety: boolean;
  isCriticalEmpty: boolean;
  notes: string;
  liveQueue: LivePartQueueBuckets;
  primaryPhoto?: PartWorkpiecePhoto;
}

export interface RepairStockPoolSummary {
  rows: ComputedRepairStockRow[];
  totalReady: number;
  totalQcPassed: number;
  totalIssued: number;
  totalReadyForQc: number;
  totalInProcess: number;
  totalAwaiting: number;
  totalEmergency: number;
  totalWaiting: number;
  totalPostponed: number;
  totalScrap: number;
  totalPool: number;
  lowBufferCount: number;
  partsWithEmergency: number;
  partsWithInProcess: number;
  partsWithWaiting: number;
  partsWithPostponed: number;
  partsWithReadyForQc: number;
  partsWithCompleted: number;
  partsWithIssued: number;
  partsWithScrap: number;
  partsWithAwaiting: number;
}

function createEmptyBuckets(): LivePartQueueBuckets {
  return {
    emergency: 0,
    inProcess: 0,
    waiting: 0,
    postponed: 0,
    readyForQc: 0,
    completed: 0,
    scrap: 0,
    awaitingTotal: 0,
    jobsByStatus: {
      EMERGENCY: 0,
      IN_PROCESS: 0,
      WAITING: 0,
      POSTPONED: 0,
      READY: 0,
      COMPLETED: 0,
      SCRAP: 0
    },
    completedByLine: {}
  };
}

export function buildRepairStockRows(params: {
  partMasters: PartMaster[];
  queueTickets: RegrindWorkTicket[];
  storedRepairStocks: Record<string, PartRepairStockItem>;
  lines: LineActiveConfiguration[];
  issueRecords?: RepairStockIssueRecord[];
  workpiecePhotos?: Record<string, PartWorkpiecePhoto[]>;
  isEditing?: boolean;
  editValues?: Record<string, Partial<PartRepairStockItem>>;
}): RepairStockPoolSummary {
  const {
    partMasters,
    queueTickets,
    storedRepairStocks,
    lines,
    issueRecords = [],
    workpiecePhotos = {},
    isEditing = false,
    editValues = {}
  } = params;

  // Map each PartMaster index by partCode, drawingNumber, and partName so each ticket maps to at most 1 part (zero double-counting)
  const codeToPartCode = new Map<string, string>();
  const drawingToPartCode = new Map<string, string>();
  const nameToPartCode = new Map<string, string>();

  partMasters.forEach(pm => {
    const cleanCode = (pm.partCode || '').trim().toUpperCase();
    const cleanDrawing = ((pm as any).drawingNumber || '').trim().toUpperCase();
    const cleanName = (pm.partName || '').trim().toUpperCase();
    if (cleanCode && !codeToPartCode.has(cleanCode)) codeToPartCode.set(cleanCode, pm.partCode);
    if (cleanDrawing && !drawingToPartCode.has(cleanDrawing)) drawingToPartCode.set(cleanDrawing, pm.partCode);
    if (cleanName && !nameToPartCode.has(cleanName)) nameToPartCode.set(cleanName, pm.partCode);
  });

  const bucketsByPartCode = new Map<string, LivePartQueueBuckets>();

  queueTickets.forEach(ticket => {
    const tCode = (ticket.partCode || '').trim().toUpperCase();
    const tName = (ticket.partName || '').trim().toUpperCase();
    const matchedPartCode =
      (tCode ? codeToPartCode.get(tCode) : undefined) ||
      (tCode ? drawingToPartCode.get(tCode) : undefined) ||
      (tName ? nameToPartCode.get(tName) : undefined);

    if (!matchedPartCode) return;

    let bucket = bucketsByPartCode.get(matchedPartCode);
    if (!bucket) {
      bucket = createEmptyBuckets();
      bucketsByPartCode.set(matchedPartCode, bucket);
    }

    const statusKey = resolveUnifiedStatusKey(ticket);
    const qty = Math.max(1, Number(ticket.quantity) || 1);
    const lineId = (ticket.lineId || 'E1') as ProductionLineId;

    bucket.jobsByStatus[statusKey] += 1;

    switch (statusKey) {
      case 'EMERGENCY':
        bucket.emergency += qty;
        bucket.awaitingTotal += qty;
        break;
      case 'IN_PROCESS':
        bucket.inProcess += qty;
        break;
      case 'WAITING':
        bucket.waiting += qty;
        bucket.awaitingTotal += qty;
        break;
      case 'POSTPONED':
        bucket.postponed += qty;
        bucket.awaitingTotal += qty;
        break;
      case 'READY':
        bucket.readyForQc += qty;
        break;
      case 'COMPLETED':
        bucket.completed += qty;
        bucket.completedByLine[lineId] = (bucket.completedByLine[lineId] || 0) + qty;
        break;
      case 'SCRAP':
        bucket.scrap += qty;
        break;
    }
  });

  const issuedByPartCode = new Map<
    string,
    {
      activeQty: number;
      activeCount: number;
      historyCount: number;
      byLine: Record<string, number>;
    }
  >();

  issueRecords.forEach(rec => {
    const rCode = (rec.partCode || '').trim().toUpperCase();
    const rName = (rec.partName || '').trim().toUpperCase();
    const matchedPartCode =
      (rCode ? codeToPartCode.get(rCode) : undefined) ||
      (rCode ? drawingToPartCode.get(rCode) : undefined) ||
      (rName ? nameToPartCode.get(rName) : undefined) ||
      rec.partCode;
    if (!matchedPartCode) return;

    let entry = issuedByPartCode.get(matchedPartCode);
    if (!entry) {
      entry = { activeQty: 0, activeCount: 0, historyCount: 0, byLine: {} };
      issuedByPartCode.set(matchedPartCode, entry);
    }

    entry.historyCount += 1;
    if (rec.status !== 'REVERSED') {
      const qty = Math.max(0, Number(rec.quantity) || 0);
      entry.activeQty += qty;
      entry.activeCount += 1;
      const lineKey = rec.lineId || 'E1';
      entry.byLine[lineKey] = (entry.byLine[lineKey] || 0) + qty;
    }
  });

  const summary: RepairStockPoolSummary = {
    rows: [],
    totalReady: 0,
    totalQcPassed: 0,
    totalIssued: 0,
    totalReadyForQc: 0,
    totalInProcess: 0,
    totalAwaiting: 0,
    totalEmergency: 0,
    totalWaiting: 0,
    totalPostponed: 0,
    totalScrap: 0,
    totalPool: 0,
    lowBufferCount: 0,
    partsWithEmergency: 0,
    partsWithInProcess: 0,
    partsWithWaiting: 0,
    partsWithPostponed: 0,
    partsWithReadyForQc: 0,
    partsWithCompleted: 0,
    partsWithIssued: 0,
    partsWithScrap: 0,
    partsWithAwaiting: 0
  };

  summary.rows = partMasters.map((pm, index) => {
    const pCode = pm.partCode;
    const cleanCode = pCode.trim().toUpperCase();
    const cleanName = pm.partName.trim().toUpperCase();
    const stored = storedRepairStocks[pCode] || storedRepairStocks[cleanCode];
    const liveQueue = bucketsByPartCode.get(pCode) || createEmptyBuckets();
    const issueInfo = issuedByPartCode.get(pCode) || {
      activeQty: 0,
      activeCount: 0,
      historyCount: 0,
      byLine: {}
    };

    let installedTotal = 0;
    lines.forEach(lc => {
      installedTotal += lc.installedPartQuantities?.[pCode] || 0;
    });

    const defaultSafetyTarget = installedTotal > 0 ? Math.max(10, Math.round(installedTotal * 0.15)) : 10;
    const safetyStockTarget = stored?.safetyStockTarget ?? defaultSafetyTarget;

    // Ready to Issue = Cumulative QC Passed (COMPLETED) - Active Issued Qty + user physical count delta
    const manualReadyDelta =
      stored?.manualReadyDelta !== undefined
        ? stored.manualReadyDelta
        : (stored?.readyToUseQty ?? 0);

    // Awaiting Regrind = Live Queued (EMERGENCY + WAITING + POSTPONED) + optional user manual adjustment delta
    const manualAwaitingDelta = stored?.manualAwaitingDelta ?? 0;

    // Line Allocations = Live QC Passed by lineId - Active Issued by lineId + optional user manual line deltas
    const manualLineDeltas: Record<string, number> = stored?.manualLineDeltas
      ? { ...stored.manualLineDeltas }
      : { ...(stored?.lineAllocations || {}) };

    const issuedQty = issueInfo.activeQty;
    let readyToUseQty = Math.max(0, liveQueue.completed - issuedQty + manualReadyDelta);
    let readyForQcQty = liveQueue.readyForQc;
    let inProcessQty = liveQueue.inProcess;
    let awaitingRepairQty = Math.max(0, liveQueue.awaitingTotal + manualAwaitingDelta);
    let scrappedQty = liveQueue.scrap;

    const lineAllocations: Record<string, number> = {};
    const allLineKeys = new Set<string>([
      ...Object.keys(liveQueue.completedByLine),
      ...Object.keys(issueInfo.byLine),
      ...Object.keys(manualLineDeltas)
    ]);
    allLineKeys.forEach(lKey => {
      const computedVal = Math.max(
        0,
        (liveQueue.completedByLine[lKey] || 0) - (issueInfo.byLine[lKey] || 0) + (manualLineDeltas[lKey] || 0)
      );
      if (computedVal > 0) {
        lineAllocations[lKey] = computedVal;
      }
    });

    let effectiveSafetyTarget = safetyStockTarget;
    let notes = stored?.notes || '';

    if (isEditing && editValues[pCode]) {
      const e = editValues[pCode];
      if (e.readyToUseQty !== undefined) readyToUseQty = e.readyToUseQty;
      if (e.readyForQcQty !== undefined) readyForQcQty = e.readyForQcQty;
      if (e.inProcessQty !== undefined) inProcessQty = e.inProcessQty;
      if (e.awaitingRepairQty !== undefined) awaitingRepairQty = e.awaitingRepairQty;
      if (e.safetyStockTarget !== undefined) effectiveSafetyTarget = e.safetyStockTarget;
      if (e.lineAllocations !== undefined) {
        Object.keys(e.lineAllocations).forEach(k => {
          lineAllocations[k] = e.lineAllocations![k];
        });
      }
      if (e.notes !== undefined) notes = e.notes;
    }

    const totalCirculationQty = readyToUseQty + readyForQcQty + inProcessQty + awaitingRepairQty;
    const isBelowSafety = readyToUseQty < effectiveSafetyTarget;
    const isCriticalEmpty = readyToUseQty === 0;

    const photos = workpiecePhotos[cleanCode] || workpiecePhotos[cleanName] || [];
    const primaryPhoto = photos.find(p => p.isPrimary) || photos[0];

    summary.totalReady += readyToUseQty;
    summary.totalQcPassed += liveQueue.completed;
    summary.totalIssued += issuedQty;
    summary.totalReadyForQc += readyForQcQty;
    summary.totalInProcess += inProcessQty;
    summary.totalAwaiting += awaitingRepairQty;
    summary.totalEmergency += liveQueue.emergency;
    summary.totalWaiting += liveQueue.waiting;
    summary.totalPostponed += liveQueue.postponed;
    summary.totalScrap += scrappedQty;
    summary.totalPool += totalCirculationQty;
    if (isBelowSafety) summary.lowBufferCount += 1;
    if (liveQueue.emergency > 0) summary.partsWithEmergency += 1;
    if (inProcessQty > 0) summary.partsWithInProcess += 1;
    if (liveQueue.waiting > 0) summary.partsWithWaiting += 1;
    if (liveQueue.postponed > 0) summary.partsWithPostponed += 1;
    if (readyForQcQty > 0) summary.partsWithReadyForQc += 1;
    if (liveQueue.completed > 0) summary.partsWithCompleted += 1;
    if (issuedQty > 0) summary.partsWithIssued += 1;
    if (scrappedQty > 0) summary.partsWithScrap += 1;
    if (awaitingRepairQty > 0) summary.partsWithAwaiting += 1;

    return {
      no: index + 1,
      partCode: pCode,
      partName: pm.partName,
      drawingCode: (pm as any).drawingNumber || pCode,
      stageName: pm.stageName || deriveLogicalStage(pm.partName, pm.stageName),
      readyToUseQty,
      issuedQty,
      issuedByLine: issueInfo.byLine,
      activeIssueCount: issueInfo.activeCount,
      totalIssueHistoryCount: issueInfo.historyCount,
      readyForQcQty,
      inProcessQty,
      awaitingRepairQty,
      scrappedQty,
      totalCirculationQty,
      safetyStockTarget: effectiveSafetyTarget,
      lineAllocations,
      manualReadyDelta,
      manualAwaitingDelta,
      manualLineDeltas,
      isBelowSafety,
      isCriticalEmpty,
      notes,
      liveQueue,
      primaryPhoto
    };
  });

  return summary;
}
