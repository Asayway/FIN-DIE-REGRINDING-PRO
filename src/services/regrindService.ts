import {
  RegrindWorkTicket,
  RegrindQueueStatus,
  DefectReasonCode,
  MonthlyCalendarMatrix,
  PurchasingRequisitionItem,
  ToolingPartMasterItem
} from '../types/regrind';
import {
  REGRIND_TOOLING_MASTERS,
  INITIAL_REGRIND_WORK_TICKETS,
  INITIAL_PURCHASING_REQUISITIONS,
  INITIAL_JANUARY_2026_MATRIX
} from '../data/regrindData';
import { storageService } from './storageService';
import { ProductionLineId } from '../types';
import { safeStorage } from './safeStorage';
import {
  findMatchingPartMaster,
  normalizePartLookupKey,
  resolveCanonicalAliasCode,
  resolveCanonicalPartSpecs
} from '../utils/partMasterUtils';
import { CostSavingCalculationService, isOpenQueueStatusForCostRecalc } from './costSavingCalculationService';
import { costSavingService } from './costSavingService';
import { TrueCostFactorProfile } from '../types/costSaving';

const STORAGE_KEYS = {
  QUEUE: 'fin_die_regrind_queue_v3',
  MATRICES: 'fin_die_regrind_matrices_v2',
  PURCHASING_REQS: 'fin_die_purchasing_requisitions_v2',
  TOOLING_MASTERS: 'fin_die_regrind_masters_v2'
};

type RegrindListener = () => void;

class RegrindService {
  private listeners: Set<RegrindListener> = new Set();

  constructor() {
    this.ensureInitialized();
    safeStorage.onRemoteChange(keys => {
      if (
        keys.some(
          k =>
            k.startsWith('fin_die_') ||
            k === 'fin_press_part_masters' ||
            k === 'fin_press_life_standards' ||
            k === 'fin_press_regrind_standards' ||
            k === 'fin_press_regrinds' ||
            k === 'fin_press_spare_stocks' ||
            k === 'fin_press_settings'
        )
      ) {
        this.notify();
      }
    });
  }

  private isEnglishMode(): boolean {
    try {
      if (typeof window === 'undefined') return false;
      const lang = window.localStorage.getItem('app_language');
      return lang === 'EN' || lang === 'DUAL';
    } catch {
      return false;
    }
  }

  public subscribe(listener: RegrindListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    this.listeners.forEach(fn => {
      try {
        fn();
      } catch (err) {
        console.warn('Regrind listener warning:', err);
      }
    });
  }

  private ensureInitialized() {
    try {
      if (!safeStorage.getItem(STORAGE_KEYS.QUEUE)) {
        safeStorage.setItem(STORAGE_KEYS.QUEUE, JSON.stringify(INITIAL_REGRIND_WORK_TICKETS));
      }
      if (!safeStorage.getItem(STORAGE_KEYS.PURCHASING_REQS)) {
        safeStorage.setItem(STORAGE_KEYS.PURCHASING_REQS, JSON.stringify(INITIAL_PURCHASING_REQUISITIONS));
      }
      if (!safeStorage.getItem(STORAGE_KEYS.TOOLING_MASTERS)) {
        safeStorage.setItem(STORAGE_KEYS.TOOLING_MASTERS, JSON.stringify(REGRIND_TOOLING_MASTERS));
      }
      if (!safeStorage.getItem(STORAGE_KEYS.MATRICES)) {
        const matrixMap: Record<string, MonthlyCalendarMatrix> = {
          '2026-1': INITIAL_JANUARY_2026_MATRIX
        };
        safeStorage.setItem(STORAGE_KEYS.MATRICES, JSON.stringify(matrixMap));
      }
      // Repair legacy FD-* prices, stale mismatched scrap remarks (e.g. 17.90 vs 18.00 mm),
      // and recompute scrap valuations using unified min(dimRatio, cycleRatio) rule
      this.repairLegacyTicketsAndLogs();
      // Ensure all existing & initial queue tickets are mirrored into Master Logs across every status
      this.syncAllQueueTicketsToMasterLogs();
    } catch (e) {
      console.warn('Storage initialization fallback:', e);
    }
  }

  public repairLegacyTicketsAndLogs(): void {
    try {
      const tickets = this.getQueueTickets();
      if (!Array.isArray(tickets) || tickets.length === 0) return;

      const partMasters = storageService.getPartMasters();
      const lifeStandards = storageService.getLifeStandards();
      const regrindStandards = storageService.getRegrindMasterStandards();
      const lineConfigs = storageService.getLineConfigs();
      const exchangeRate = storageService.getUsdExchangeRate();

      let changed = false;
      const repaired = tickets.map(t => {
        const pm = findMatchingPartMaster(partMasters, t.partCode, t.partName);
        const canonical = pm
          ? resolveCanonicalPartSpecs(pm, {
              lineId: t.lineId,
              lifeStd: lifeStandards.find(
                l => l.configKey?.partCode === pm.partCode || l.partCode === pm.partCode || l.id === pm.partCode
              ),
              regrindStd: regrindStandards.find(
                s => s.partCode === pm.partCode || s.partName.trim().toLowerCase() === pm.partName.trim().toLowerCase()
              ),
              lineConfigs,
              exchangeRate
            })
          : undefined;

        const next = { ...t };
        let rowChanged = false;

        // Backfill canonical unit price if ticket has 0 / missing
        if (canonical && canonical.purchasePriceThb > 0 && (!next.newPartPricePerUnit || next.newPartPricePerUnit <= 0)) {
          next.newPartPricePerUnit = canonical.purchasePriceThb;
          if (canonical.purchasePriceUsd > 0 && !next.newPartPriceUsd) {
            next.newPartPriceUsd = canonical.purchasePriceUsd;
          }
          rowChanged = true;
        }

        const qty = Math.max(1, next.quantity || 1);
        const unitPrice = next.newPartPricePerUnit ?? canonical?.purchasePriceThb ?? 0;
        const nextTotalNew = unitPrice > 0 ? Number((unitPrice * qty).toFixed(2)) : (next.newPartPriceTotal ?? 0);
        if (unitPrice > 0 && next.newPartPriceTotal !== nextTotalNew) {
          next.newPartPriceTotal = nextTotalNew;
          rowChanged = true;
        }

        const isTicketScrap = Boolean(next.status === 'SCRAP' || next.status === 'CANCELLED' || next.isScrapped);
        if (isTicketScrap) {
          const nom = next.nominalLengthMm ?? canonical?.nominalLengthMm ?? 0;
          const min = next.minAllowedLengthMm ?? canonical?.minAllowedLengthMm ?? 0;
          const prev = next.previousLengthMm ?? nom;
          const after = next.lengthAfterGrindMm ?? prev;
          const maxCyc = next.maxRegrindAllowed ?? canonical?.maxRegrindCount ?? 0;
          const cycBefore = next.regrindCountBefore ?? 0;

          const scrapVal = CostSavingCalculationService.evaluateScrapCostValuation({
            unitNewPriceThb: unitPrice,
            unitNewPriceUsd: next.newPartPriceUsd ?? canonical?.purchasePriceUsd ?? 0,
            quantity: qty,
            nominalLengthMm: nom,
            minAllowedLengthMm: min,
            previousLengthMm: prev,
            regrindCountBefore: cycBefore,
            maxRegrindAllowed: maxCyc,
            isNonRegrindable: canonical ? (!canonical.regrindAllowed || canonical.disposeAfterOneUse) : false,
            defectReason: next.defectReason
          });

          if (
            next.replacementCostThb !== scrapVal.replacementCostThb ||
            next.prematureScrapLossThb !== scrapVal.prematureScrapLossThb ||
            next.scrapClassification !== scrapVal.scrapClassification ||
            next.remainingLifePctBeforeScrap !== scrapVal.remainingLifePctBeforeScrap
          ) {
            next.replacementCostThb = scrapVal.replacementCostThb;
            next.prematureScrapLossThb = scrapVal.prematureScrapLossThb;
            next.scrapClassification = scrapVal.scrapClassification;
            next.remainingLifePctBeforeScrap = scrapVal.remainingLifePctBeforeScrap;
            rowChanged = true;
          }

          // Clean stale mismatched scrap remarks (e.g. JOB-047 "17.90 mm ... below Min Spec 18.00 mm" on a 62.40/60.50 mm part)
          const hasStale1790Note = (str?: string) =>
            Boolean(str && /17\.90\s*mm/i.test(str) && /18\.00\s*mm/i.test(str) && min > 30);

          if (hasStale1790Note(next.scrapReason) || hasStale1790Note(next.remarks) || hasStale1790Note(next.defectNotes)) {
            const cleanRemark = this.isEnglishMode()
              ? `Scrapped (${scrapVal.scrapClassification === 'PREMATURE_SCRAP' ? `Premature · ${scrapVal.remainingLifePctBeforeScrap}% unused` : 'Normal EOL'}): Length ${after.toFixed(2)} mm / Min Spec ${min.toFixed(2)} mm`
              : `คัดทิ้ง (${scrapVal.scrapClassification === 'PREMATURE_SCRAP' ? `ทิ้งก่อนครบอายุ · เหลือ ${scrapVal.remainingLifePctBeforeScrap}%` : 'หมดอายุตามรอบปกติ'}): ความยาว ${after.toFixed(2)} mm / สเปค Min ${min.toFixed(2)} mm`;
            if (hasStale1790Note(next.scrapReason)) next.scrapReason = cleanRemark;
            if (hasStale1790Note(next.remarks)) next.remarks = cleanRemark;
            if (hasStale1790Note(next.defectNotes)) next.defectNotes = cleanRemark;
            rowChanged = true;
          }
        } else if (nextTotalNew > 0) {
          const activeProfile = costSavingService.getActiveTrueCostProfile();
          const hasSnapshot = Boolean(next.costBreakdownSnapshot && (next.totalTrueCost ?? 0) > 0);
          if (!hasSnapshot && isOpenQueueStatusForCostRecalc(next.status)) {
            const simInput = CostSavingCalculationService.buildTrueJobCostInputFromProfile(activeProfile, {
              totalHours: next.laborHours !== undefined && next.laborHours > 0 ? next.laborHours : 1,
              quantityPieces: Math.max(1, next.quantity || 1),
              newPurchasePricePerPiece: unitPrice,
              isScrapOrNonRegrindable: false,
              overrides: next.costOverrides,
              isEmergency: Boolean(next.isEmergency)
            });
            const simResult = CostSavingCalculationService.calculateTrueJobCostStepByStep(simInput);
            const totalCost = simResult.step5GrandTotalJobCost;
            const netSaving = Math.max(0, Number((nextTotalNew - totalCost).toFixed(2)));
            next.costProfileId = activeProfile.id;
            next.costProfileName = activeProfile.name;
            next.costBreakdownSnapshot = simResult;
            next.totalTrueCost = totalCost;
            next.netSavingTHB = netSaving;
            next.netSavingPct = Number(((netSaving / nextTotalNew) * 100).toFixed(2));
            rowChanged = true;
          } else if (next.totalTrueCost !== undefined && (next.netSavingTHB === undefined || next.netSavingTHB <= 0)) {
            const netSaving = Math.max(0, Number((nextTotalNew - next.totalTrueCost).toFixed(2)));
            next.netSavingTHB = netSaving;
            next.netSavingPct = Number(((netSaving / nextTotalNew) * 100).toFixed(2));
            rowChanged = true;
          }
        }

        if (rowChanged) changed = true;
        return next;
      });

      if (changed) {
        this.saveQueueTickets(repaired);
      }
    } catch (e) {
      console.warn('Legacy ticket repair warning:', e);
    }
  }

  // --- Tooling Masters ---
  private extractNumericTokens(raw?: string | number | null): number[] {
    if (raw === undefined || raw === null) return [];
    const matches = String(raw).match(/\d+(?:\.\d+)?/g);
    if (!matches) return [];
    return matches.map(Number).filter(n => Number.isFinite(n) && n > 0);
  }

  public getToolingMasters(): ToolingPartMasterItem[] {
    try {
      const partMasters = storageService.getPartMasters();
      const lifeStds = storageService.getLifeStandards();
      const regrindStds = storageService.getRegrindMasterStandards();
      const spareStocks = storageService.getSpareStocks();
      const lineConfigs = storageService.getLineConfigs();
      const exchangeRate = storageService.getUsdExchangeRate();

      // Merge data 100% from canonical Part Masters
      return partMasters.map(pm => {
        const std = regrindStds.find(s => s.partCode === pm.partCode || s.partCode.endsWith(`-${pm.partCode}`) || s.partName.toUpperCase() === pm.partName.toUpperCase());
        const lifeStd = lifeStds.find(l => l.configKey?.partCode === pm.partCode || l.partCode === pm.partCode || l.id?.includes(pm.partCode) || l.partName.toUpperCase() === pm.partName.toUpperCase());
        const stock = spareStocks.find(s => s.partCode === pm.partCode || s.partCode.endsWith(`-${pm.partCode}`));

        const canonical = resolveCanonicalPartSpecs(pm, {
          lifeStd,
          regrindStd: std,
          lineConfigs,
          exchangeRate
        });

        return {
          id: pm.partCode,
          partName: pm.partName,
          partCode: pm.partCode,
          category: (pm.category as any) || 'MISC',
          tubeSize: pm.tubeSizeCompat === 'Ø5' ? 'Ø5' : pm.tubeSizeCompat === 'Ø7' ? 'Ø7' : 'COMMON',
          nominalLengthMm: canonical.nominalLengthMm,
          minAllowedLengthMm: canonical.minAllowedLengthMm,
          grindingAmountPerTimeMm: canonical.grindMinMm,
          grindMinMm: canonical.grindMinMm,
          grindMaxMm: canonical.grindMaxMm,
          totalGrindingAllowanceMm: canonical.totalGrindingAllowanceMm,
          maxRegrindCount: canonical.maxRegrindCount,
          regrindCyclesLabel: canonical.regrindCyclesLabel,
          regrindAllowed: canonical.regrindAllowed,
          disposeAfterOneUse: canonical.disposeAfterOneUse,
          drawingNo: canonical.drawingNumber || '-',
          picCategory: (pm.category || 'punch').toLowerCase(),
          currentSpareStock: stock?.onHandQuantity ?? stock?.currentStockQty ?? 0,
          minSpareStock: stock?.minimumStock ?? stock?.safetyStockQty ?? 0,
          unitPriceThb: canonical.purchasePriceThb,
          supplierName: canonical.supplier,
          descriptionTh: pm.description || pm.partNameTh || ''
        };
      });
    } catch (e) {
      console.warn('Failed to link Regrind Masters with Part Master:', e);
      try {
        const raw = safeStorage.getItem(STORAGE_KEYS.TOOLING_MASTERS);
        return raw ? JSON.parse(raw) : REGRIND_TOOLING_MASTERS;
      } catch {
        return REGRIND_TOOLING_MASTERS;
      }
    }
  }

  public findMasterByPartName(partName: string): ToolingPartMasterItem | undefined {
    const raw = (partName || '').trim();
    const query = raw.toLowerCase();
    if (!query) return undefined;
    const queryNorm = normalizePartLookupKey(raw);
    const aliasCode = resolveCanonicalAliasCode(raw, raw)?.toLowerCase();
    const masters = this.getToolingMasters();
    return (
      masters.find(
        m =>
          m.partName.trim().toLowerCase() === query ||
          m.partCode.trim().toLowerCase() === query ||
          query.endsWith(`-${m.partCode.trim().toLowerCase()}`) ||
          (aliasCode && (m.partCode.trim().toLowerCase() === aliasCode || (m.drawingNo || '').trim().toLowerCase() === aliasCode))
      ) ||
      masters.find(m => normalizePartLookupKey(m.partName) === queryNorm)
    );
  }

  public auditTicketAgainstStandard(ticket: Partial<RegrindWorkTicket>): {
    matchedMaster?: ToolingPartMasterItem;
    hasSpecMismatch: boolean;
    mismatches: string[];
    isNonRegrindable: boolean;
    isRemovalOutOfRange: boolean;
    isUnderMinLimit: boolean;
    standardSpecSummary: string;
  } {
    const master =
      this.findMasterByPartName(ticket.partCode || '') ||
      this.findMasterByPartName(ticket.partName || '');

    if (!master) {
      return {
        matchedMaster: undefined,
        hasSpecMismatch: false,
        mismatches: [],
        isNonRegrindable: false,
        isRemovalOutOfRange: false,
        isUnderMinLimit: false,
        standardSpecSummary: '-'
      };
    }

    const isEn = this.isEnglishMode();
    const mismatches: string[] = [];
    const isNonRegrindable = !master.regrindAllowed || master.disposeAfterOneUse;

    if (isNonRegrindable) {
      mismatches.push(
        master.disposeAfterOneUse
          ? (isEn ? 'Standard specifies single-use only (Dispose after 1 use)' : 'Standard ระบุใช้งานครั้งเดียวแล้วทิ้ง (Dispose after 1 use)')
          : (isEn ? 'Standard specifies non-regrindable part (-)' : 'Standard ระบุเป็นชิ้นส่วนไม่เจียรซ้ำ (-)')
      );
    }

    if (
      typeof ticket.nominalLengthMm === 'number' &&
      master.nominalLengthMm > 0 &&
      Math.abs(ticket.nominalLengthMm - master.nominalLengthMm) > 0.02
    ) {
      mismatches.push(
        isEn
          ? `Ticket New Length (L₀) ${ticket.nominalLengthMm.toFixed(2)} ≠ Standard ${master.nominalLengthMm.toFixed(2)} mm`
          : `ความยาวใหม่ (L₀) ในใบงาน ${ticket.nominalLengthMm.toFixed(2)} ≠ Standard ${master.nominalLengthMm.toFixed(2)} mm`
      );
    }

    if (
      typeof ticket.minAllowedLengthMm === 'number' &&
      master.minAllowedLengthMm > 0 &&
      Math.abs(ticket.minAllowedLengthMm - master.minAllowedLengthMm) > 0.02
    ) {
      mismatches.push(
        isEn
          ? `Ticket Scrap Limit (L_min) ${ticket.minAllowedLengthMm.toFixed(2)} ≠ Standard ${master.minAllowedLengthMm.toFixed(2)} mm`
          : `Scrap Limit (L_min) ในใบงาน ${ticket.minAllowedLengthMm.toFixed(2)} ≠ Standard ${master.minAllowedLengthMm.toFixed(2)} mm`
      );
    }

    if (
      !isNonRegrindable &&
      typeof ticket.maxRegrindAllowed === 'number' &&
      master.maxRegrindCount > 0 &&
      ticket.maxRegrindAllowed !== master.maxRegrindCount
    ) {
      mismatches.push(
        isEn
          ? `Ticket Max Cycles ${ticket.maxRegrindAllowed} ≠ Standard ${master.maxRegrindCount} cycles`
          : `รอบสูงสุดในใบงาน ${ticket.maxRegrindAllowed} ≠ Standard ${master.maxRegrindCount} รอบ`
      );
    }

    const minRate = master.grindMinMm ?? master.grindingAmountPerTimeMm;
    const maxRate = master.grindMaxMm ?? master.grindingAmountPerTimeMm;
    const depth = ticket.grindDepthMm;
    const isRemovalOutOfRange =
      !isNonRegrindable &&
      typeof depth === 'number' &&
      depth > 0 &&
      minRate > 0 &&
      (depth < minRate - 1e-4 || depth > maxRate + 1e-4);

    if (isRemovalOutOfRange && typeof depth === 'number') {
      const rangeStr =
        Math.abs(minRate - maxRate) > 1e-4
          ? `${minRate.toFixed(2)}–${maxRate.toFixed(2)}`
          : `${minRate.toFixed(2)}`;
      mismatches.push(
        isEn
          ? `Removal depth ${depth.toFixed(2)} mm is outside Standard range (${rangeStr} mm/cycle)`
          : `ระยะเจียรออก ${depth.toFixed(2)} mm อยู่นอกช่วง Standard (${rangeStr} mm/ครั้ง)`
      );
    }

    const effMinLimit = master.minAllowedLengthMm > 0 ? master.minAllowedLengthMm : (ticket.minAllowedLengthMm ?? 0);
    const afterLen = ticket.lengthAfterGrindMm;
    const isUnderMinLimit =
      typeof afterLen === 'number' &&
      effMinLimit > 0 &&
      Number(afterLen.toFixed(3)) < Number(effMinLimit.toFixed(3)) - 1e-4;

    if (isUnderMinLimit && typeof afterLen === 'number') {
      mismatches.push(
        isEn
          ? `After-grind length ${afterLen.toFixed(2)} mm < Scrap Limit ${effMinLimit.toFixed(2)} mm`
          : `ความยาวหลังเจียร ${afterLen.toFixed(2)} mm < Scrap Limit ${effMinLimit.toFixed(2)} mm`
      );
    }

    const stepStr = isNonRegrindable
      ? (master.disposeAfterOneUse ? 'Dispose' : '-')
      : Math.abs(minRate - maxRate) > 1e-4
      ? `${minRate.toFixed(2)}–${maxRate.toFixed(2)} ${isEn ? 'mm/cycle' : 'mm/ครั้ง'}`
      : `${minRate.toFixed(2)} ${isEn ? 'mm/cycle' : 'mm/ครั้ง'}`;

    const standardSpecSummary = isNonRegrindable
      ? (isEn
          ? `L₀ ${master.nominalLengthMm.toFixed(2)} mm • Non-Regrindable (${stepStr})`
          : `L₀ ${master.nominalLengthMm.toFixed(2)} mm • ไม่เจียรซ้ำ (${stepStr})`)
      : (isEn
          ? `L₀ ${master.nominalLengthMm.toFixed(2)} → L_min ${master.minAllowedLengthMm.toFixed(2)} mm • ΔL ${stepStr} • Max ${master.maxRegrindCount} cycles`
          : `L₀ ${master.nominalLengthMm.toFixed(2)} → L_min ${master.minAllowedLengthMm.toFixed(2)} mm • ΔL ${stepStr} • Max ${master.maxRegrindCount} รอบ`);

    return {
      matchedMaster: master,
      hasSpecMismatch: mismatches.length > 0,
      mismatches,
      isNonRegrindable,
      isRemovalOutOfRange,
      isUnderMinLimit,
      standardSpecSummary
    };
  }

  // --- Queue Tickets & Sequencing Model ---
  private normalizeTickets(tickets: RegrindWorkTicket[]): RegrindWorkTicket[] {
    const seenIds = new Set<string>();
    const deduplicatedTickets = (tickets || []).map((t, idx) => {
      if (!t.id || seenIds.has(t.id)) {
        const uniqueId = t.id ? `${t.id}-dup-${idx + 1}` : `RGD-${new Date().getFullYear()}-${Date.now().toString().slice(-4)}-${idx + 1}`;
        return { ...t, id: uniqueId };
      }
      seenIds.add(t.id);
      return t;
    });

    const now = new Date();
    const currentYear = now.getFullYear();
    const currentMonth = String(now.getMonth() + 1).padStart(2, '0');
    const todayDay = now.getDate();

    const todayStr = now.toISOString().slice(0, 10);

    // Separate active vs completed/scrapped
    const active = deduplicatedTickets.filter(t => t.status === 'PENDING' || t.status === 'IN_PROCESS' || t.status === 'PAUSED' || t.status === 'POSTPONED');
    const inactive = deduplicatedTickets.filter(t => t.status === 'READY' || t.status === 'SCRAP' || t.status === 'COMPLETED' || t.status === 'CANCELLED');

    // Auto-roll over past active uncompleted tickets (where scheduledDate < todayStr and status is not finished)
    active.forEach((t) => {
      if (
        t.scheduledDate &&
        t.scheduledDate < todayStr &&
        t.status !== 'READY' &&
        t.status !== 'COMPLETED' &&
        t.status !== 'SCRAP' &&
        t.status !== 'CANCELLED'
      ) {
        if (!t.shiftedFromDate) {
          t.shiftedFromDate = t.scheduledDate;
        }
        if (!t.originalScheduledDate) {
          t.originalScheduledDate = t.scheduledDate;
        }
        t.status = 'POSTPONED';
        t.scheduledDate = todayStr;
        t.shiftedCount = (t.shiftedCount || 0) + 1;
        t.updatedAt = now.toISOString();
      }
    });

    // Sort active: Emergency first, then by existing queueOrder (or index fallback)
    active.sort((a, b) => {
      const aEmg = a.isEmergency || a.urgency === 'EMERGENCY' ? 0 : 1;
      const bEmg = b.isEmergency || b.urgency === 'EMERGENCY' ? 0 : 1;
      if (aEmg !== bEmg) return aEmg - bEmg;
      const aOrd = a.queueOrder ?? 9999;
      const bOrd = b.queueOrder ?? 9999;
      return aOrd - bOrd;
    });

    active.forEach((t, idx) => {
      t.queueOrder = idx + 1;
      if (!t.scheduledDate) {
        if (t.targetCompletionDate && t.targetCompletionDate.length >= 10) {
          t.scheduledDate = t.targetCompletionDate.slice(0, 10);
        } else {
          // Spread initial active tickets across today and upcoming days in current month
          const targetDay = Math.min(28, Math.max(1, todayDay + Math.floor(idx / 2)));
          t.scheduledDate = `${currentYear}-${currentMonth}-${String(targetDay).padStart(2, '0')}`;
          t.targetCompletionDate = `${t.scheduledDate}T17:00:00.000Z`;
        }
      }
      if (t.sequenceInDate === undefined) {
        t.sequenceInDate = idx + 1;
      }
    });

    inactive.forEach((t) => {
      if (!t.scheduledDate) {
        if (t.completedDate && t.completedDate.length >= 10) {
          t.scheduledDate = t.completedDate.slice(0, 10);
        } else if (t.receivedDate && t.receivedDate.length >= 10) {
          t.scheduledDate = t.receivedDate.slice(0, 10);
        } else {
          t.scheduledDate = `${currentYear}-${currentMonth}-${String(todayDay).padStart(2, '0')}`;
        }
      }
    });

    return [...active, ...inactive];
  }

  public getQueueTickets(): RegrindWorkTicket[] {
    try {
      const raw = safeStorage.getItem(STORAGE_KEYS.QUEUE);
      const parsed: RegrindWorkTicket[] = raw ? JSON.parse(raw) : INITIAL_REGRIND_WORK_TICKETS;
      return this.normalizeTickets(parsed);
    } catch {
      return this.normalizeTickets(INITIAL_REGRIND_WORK_TICKETS);
    }
  }

  public getSortedActiveQueue(): RegrindWorkTicket[] {
    return this.getQueueTickets()
      .filter(t => t.status === 'PENDING' || t.status === 'IN_PROCESS' || t.status === 'PAUSED')
      .sort((a, b) => (a.queueOrder ?? 9999) - (b.queueOrder ?? 9999));
  }

  public saveQueueTickets(tickets: RegrindWorkTicket[]): void {
    try {
      safeStorage.setItem(STORAGE_KEYS.QUEUE, JSON.stringify(tickets));
      this.notify();
    } catch (e) {
      console.warn('Queue tickets saved with memory fallback:', e);
    }
  }

  // --- Emergency / Urgent Job Preemption & Auto-Cascade Shift ---
  public markTicketAsEmergency(
    ticketId: string,
    options?: {
      preemptActiveJob?: boolean;
      shiftHours?: number;
      reason?: string;
    }
  ): { success: boolean; message: string; shiftedJobsCount: number } {
    const isEn = this.isEnglishMode();
    const tickets = this.getQueueTickets();
    const targetIdx = tickets.findIndex(t => t.id === ticketId);
    if (targetIdx === -1) {
      return { success: false, message: isEn ? 'Ticket not found for emergency preemption.' : 'ไม่พบใบงานที่ต้องการแทรกคิวด่วน', shiftedJobsCount: 0 };
    }

    const emergencyTicket = tickets[targetIdx];
    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);
    const shiftHours = options?.shiftHours ?? 2;
    const preemptActive = options?.preemptActiveJob ?? false;

    // Separate other active jobs in their exact current sequence order
    const otherActiveJobs = tickets
      .filter(t => t.id !== ticketId && (t.status === 'PENDING' || t.status === 'IN_PROCESS' || t.status === 'PAUSED'))
      .sort((a, b) => (a.queueOrder ?? 9999) - (b.queueOrder ?? 9999));

    const inactiveJobs = tickets.filter(
      t => t.id !== ticketId && t.status !== 'PENDING' && t.status !== 'IN_PROCESS' && t.status !== 'PAUSED'
    );

    // Flag the target job as Emergency #1 at the top of the queue
    if (emergencyTicket.originalQueueOrder === undefined && emergencyTicket.queueOrder !== undefined) {
      emergencyTicket.originalQueueOrder = emergencyTicket.queueOrder;
    }
    emergencyTicket.isEmergency = true;
    emergencyTicket.urgency = 'EMERGENCY';
    emergencyTicket.queueOrder = 1;
    emergencyTicket.sequenceInDate = 1;
    emergencyTicket.scheduledDate = emergencyTicket.scheduledDate || todayStr;
    if (preemptActive) {
      emergencyTicket.status = 'IN_PROCESS';
      emergencyTicket.inProcessDate = now.toISOString();
    } else if (emergencyTicket.status !== 'IN_PROCESS') {
      emergencyTicket.status = 'PENDING';
    }
    if (options?.reason) {
      emergencyTicket.remarks = `${isEn ? `[🚨 Urgent #1: ${options.reason}]` : `[🚨 คิวด่วนแทรก #1: ${options.reason}]`} ${emergencyTicket.remarks || ''}`.trim();
    }
    emergencyTicket.updatedAt = now.toISOString();

    // Shift all subsequent active jobs down by +1 while preserving their original sequence order
    let shiftedJobsCount = 0;
    otherActiveJobs.forEach((job, idx) => {
      const prevOrder = job.queueOrder ?? (idx + 1);
      if (job.originalQueueOrder === undefined) {
        job.originalQueueOrder = prevOrder;
      }

      // If preempting active job, pause any IN_PROCESS job so emergency job takes the grinder immediately
      if (preemptActive && job.status === 'IN_PROCESS') {
        job.status = 'PAUSED';
        job.pausedAt = now.toISOString();
      }

      job.queueOrder = idx + 2; // #2, #3, #4...
      job.shiftedCount = (job.shiftedCount || 0) + 1;
      job.preemptedByJobCode = emergencyTicket.jobCode;

      // Cascade shift targetCompletionDate by +shiftHours
      const baseTarget = job.targetCompletionDate ? new Date(job.targetCompletionDate) : new Date(now.getTime() + 4 * 3600 * 1000);
      const shiftedDate = new Date(baseTarget.getTime() + shiftHours * 3600 * 1000);
      job.targetCompletionDate = shiftedDate.toISOString();
      job.updatedAt = now.toISOString();
      shiftedJobsCount++;
    });

    const finalTickets = [emergencyTicket, ...otherActiveJobs, ...inactiveJobs];
    this.saveQueueTickets(finalTickets);
    this.syncAllQueueTicketsToMasterLogs(finalTickets);

    storageService.addAuditLog(
      'REGRIND',
      `Emergency Queue Preemption: ${emergencyTicket.jobCode} (${emergencyTicket.partName}) flagged to #1. Shifted ${shiftedJobsCount} subsequent jobs down (+${shiftHours}h SLA).`,
      `แทรกคิวด่วน #1: ใบงาน ${emergencyTicket.jobCode} (${emergencyTicket.partName}) ขึ้นเป็นคิวแรก และเลื่อนคิวเดิมลง ${shiftedJobsCount} รายการ (+${shiftHours} ชม.) โดยรักษาลำดับเดิม`,
      emergencyTicket.lineId
    );

    return {
      success: true,
      shiftedJobsCount,
      message: isEn
        ? `🚨 Promoted ${emergencyTicket.jobCode} (${emergencyTicket.partName}) to Urgent #1! Shifted ${shiftedJobsCount} subsequent job(s) (+${shiftHours}h) while preserving queue order.`
        : `🚨 ดันใบงาน ${emergencyTicket.jobCode} (${emergencyTicket.partName}) ขึ้นเป็นคิวด่วนอันดับ #1 สำเร็จ! เลื่อนลำดับคิวถัดไปลง ${shiftedJobsCount} งาน (+${shiftHours} ชม.) โดยรักษาลำดับเดิมครบถ้วน`
    };
  }

  // Resume a Paused Job back to In-Process
  public resumePausedTicket(ticketId: string): { success: boolean; message: string } {
    const isEn = this.isEnglishMode();
    const tickets = this.getQueueTickets();
    const idx = tickets.findIndex(t => t.id === ticketId);
    if (idx === -1) return { success: false, message: isEn ? 'Work ticket not found' : 'ไม่พบใบงาน' };

    tickets[idx].status = 'IN_PROCESS';
    tickets[idx].updatedAt = new Date().toISOString();
    this.saveQueueTickets(tickets);
    this.syncTicketToMasterLogs(tickets[idx]);
    return {
      success: true,
      message: isEn
        ? `▶️ Resumed regrinding for ${tickets[idx].jobCode} (${tickets[idx].partName})`
        : `▶️ กลับมาดำเนินการเจียรใบงาน ${tickets[idx].jobCode} (${tickets[idx].partName}) ต่อเรียบร้อยแล้ว`
    };
  }

  private buildMasterLogPayloadFromTicket(
    ticket: RegrindWorkTicket,
    partMasters: ReturnType<typeof storageService.getPartMasters>,
    lifeStandards: ReturnType<typeof storageService.getLifeStandards>,
    regrindStandards: ReturnType<typeof storageService.getRegrindMasterStandards>,
    lineConfigs: ReturnType<typeof storageService.getLineConfigs>,
    exchangeRate: number
  ): any {
    const pm = findMatchingPartMaster(partMasters, ticket.partCode, ticket.partName);
    const canonicalPm = pm
      ? resolveCanonicalPartSpecs(pm, {
          lineId: ticket.lineId,
          lifeStd: lifeStandards.find(l => l.configKey?.partCode === pm.partCode || l.partCode === pm.partCode || l.id === pm.partCode),
          regrindStd: regrindStandards.find(s => s.partCode === pm.partCode || s.partName.trim().toLowerCase() === pm.partName.trim().toLowerCase()),
          lineConfigs,
          exchangeRate
        })
      : undefined;
    const isTicketScrap = Boolean(ticket.status === 'SCRAP' || ticket.status === 'CANCELLED' || ticket.isScrapped);
    const calcNewPrice =
      ticket.newPartPricePerUnit !== undefined && ticket.newPartPricePerUnit > 0
        ? ticket.newPartPricePerUnit
        : (canonicalPm ? canonicalPm.purchasePriceThb : 0);
    const qty = Math.max(1, ticket.quantity || 1);
    const calcTotalNewPrice =
      ticket.newPartPriceTotal !== undefined && ticket.newPartPriceTotal > 0
        ? ticket.newPartPriceTotal
        : Number((calcNewPrice * qty).toFixed(2));

    const scrapVal = isTicketScrap
      ? CostSavingCalculationService.evaluateScrapCostValuation({
          unitNewPriceThb: calcNewPrice,
          unitNewPriceUsd: ticket.newPartPriceUsd ?? canonicalPm?.purchasePriceUsd ?? 0,
          quantity: qty,
          nominalLengthMm: ticket.nominalLengthMm ?? canonicalPm?.nominalLengthMm ?? 0,
          minAllowedLengthMm: ticket.minAllowedLengthMm ?? canonicalPm?.minAllowedLengthMm ?? 0,
          previousLengthMm: ticket.previousLengthMm ?? 0,
          regrindCountBefore: ticket.regrindCountBefore ?? 0,
          maxRegrindAllowed: ticket.maxRegrindAllowed ?? canonicalPm?.maxRegrindCount ?? 0,
          isNonRegrindable: canonicalPm ? (!canonicalPm.regrindAllowed || canonicalPm.disposeAfterOneUse) : false,
          defectReason: ticket.defectReason
        })
      : null;

    const activeProfile = costSavingService.getActiveTrueCostProfile();
    const fallbackBreakdown = !isTicketScrap && !ticket.costBreakdownSnapshot
      ? CostSavingCalculationService.calculateTrueJobCostStepByStep(
          CostSavingCalculationService.buildTrueJobCostInputFromProfile(activeProfile, {
            totalHours: ticket.laborHours !== undefined && ticket.laborHours > 0 ? ticket.laborHours : 1,
            quantityPieces: qty,
            newPurchasePricePerPiece: calcNewPrice,
            isScrapOrNonRegrindable: false,
            overrides: ticket.costOverrides,
            isEmergency: Boolean(ticket.isEmergency)
          })
        )
      : undefined;
    const effectiveBreakdown = isTicketScrap ? undefined : (ticket.costBreakdownSnapshot || fallbackBreakdown);

    const calcLaborMinutes = isTicketScrap ? 0 : Math.round((ticket.laborHours !== undefined ? ticket.laborHours : 1) * 60);
    const calcLaborCost = isTicketScrap ? 0 : (effectiveBreakdown?.step2TotalLaborCost ?? 0);
    const calcSpareCost = isTicketScrap ? 0 : (ticket.sparePartsCost || 0);
    const calcTotalCost = isTicketScrap
      ? 0
      : (ticket.totalTrueCost !== undefined ? ticket.totalTrueCost : (effectiveBreakdown?.step5GrandTotalJobCost ?? 0));
    const calcNetSaving = isTicketScrap
      ? 0
      : (ticket.netSavingTHB !== undefined
          ? ticket.netSavingTHB
          : (calcTotalNewPrice > 0 ? Math.max(0, Number((calcTotalNewPrice - calcTotalCost).toFixed(2))) : 0));
    const calcSavingPercent = isTicketScrap
      ? '0%'
      : (calcTotalNewPrice > 0 ? `${((calcNetSaving / calcTotalNewPrice) * 100).toFixed(1)}%` : '0%');

    let mappedStatus: any = 'WAITING REGRIND';
    let inspectionRes: 'PASSED' | 'FAILED' | 'PENDING' | 'REWORK_REQUIRED' = 'PENDING';
    let inspectionStat = 'PENDING';

    if (ticket.status === 'COMPLETED') {
      mappedStatus = 'COMPLETED';
      inspectionRes = 'PASSED';
      inspectionStat = 'PASSED';
    } else if (ticket.status === 'READY') {
      mappedStatus = 'READY TO USE';
      inspectionRes = 'PENDING';
      inspectionStat = 'AWAITING_QC';
    } else if (ticket.status === 'IN_PROCESS') {
      mappedStatus = 'REGRINDING';
      inspectionRes = 'PENDING';
      inspectionStat = 'IN_PROCESS';
    } else if (ticket.status === 'SCRAP' || ticket.isScrapped) {
      mappedStatus = 'SCRAP';
      inspectionRes = 'FAILED';
      inspectionStat = 'FAILED_SCRAPPED';
    } else if (ticket.status === 'CANCELLED') {
      mappedStatus = 'SCRAP';
      inspectionRes = 'FAILED';
      inspectionStat = 'CANCELLED';
    } else if (ticket.status === 'POSTPONED') {
      mappedStatus = 'HOLD';
      inspectionRes = 'PENDING';
      inspectionStat = 'POSTPONED';
    } else if (ticket.status === 'PAUSED') {
      mappedStatus = 'WAITING REGRIND';
      inspectionRes = 'PENDING';
      inspectionStat = 'PAUSED';
    } else if (ticket.isEmergency || ticket.urgency === 'EMERGENCY') {
      mappedStatus = 'WAITING REGRIND';
      inspectionRes = 'PENDING';
      inspectionStat = 'EMERGENCY_URGENT';
    }

    const isFinishedStatus =
      ticket.status === 'READY' ||
      ticket.status === 'COMPLETED' ||
      ticket.status === 'SCRAP' ||
      ticket.status === 'CANCELLED';

    return {
      id: ticket.id,
      jobCode: ticket.jobCode,
      workOrder: ticket.jobCode,
      lineId: (ticket.lineId as ProductionLineId) || 'E1',
      lineLastUsed: (ticket.lineId as ProductionLineId) || 'E1',
      dieCode: ticket.dieCode || ticket.finDie || `FD-${ticket.lineId || 'E1'}-01`,
      finDie: ticket.dieCode || ticket.finDie || `FD-${ticket.lineId || 'E1'}-01`,
      partCode: ticket.partCode,
      partName: ticket.partName,
      drawingNo: pm?.drawingNumber || canonicalPm?.drawingNumber || ticket.partCode,
      drawingNumber: pm?.drawingNumber || canonicalPm?.drawingNumber,
      serialNumber: ticket.qrCode || `QR-${ticket.lineId}-${ticket.partCode}`,
      partInstanceOrLot: ticket.qrCode || `LOT-${ticket.lineId}-01`,
      quantity: ticket.quantity || 1,
      newSpecMm: ticket.nominalLengthMm ?? canonicalPm?.nominalLengthMm ?? 70.0,
      nominalLengthMm: ticket.nominalLengthMm ?? canonicalPm?.nominalLengthMm ?? 70.0,
      scrapLimitMm: ticket.minAllowedLengthMm ?? canonicalPm?.minAllowedLengthMm ?? 65.0,
      minAllowedLengthMm: ticket.minAllowedLengthMm ?? canonicalPm?.minAllowedLengthMm ?? 65.0,
      previousLength: ticket.previousLengthMm ?? (ticket.nominalLengthMm ?? 70.0),
      currentLength: ticket.lengthAfterGrindMm ?? (ticket.previousLengthMm ?? 69.80),
      actualGrindingRemovedMm: ticket.grindDepthMm ?? 0.20,
      mmRemovedThisCycle: ticket.grindDepthMm ?? 0.20,
      regrindCountBefore: ticket.regrindCountBefore ?? 0,
      regrindCountAfter: ticket.regrindCountAfter ?? 1,
      regrindCycleCount: ticket.regrindCountAfter ?? 1,
      remainingRegrindCount: (() => {
        if (isTicketScrap) return 0;
        const maxCyc = ticket.maxRegrindAllowed ?? 4;
        const cycAfter = ticket.regrindCountAfter ?? 1;
        const cycRem = Math.max(0, maxCyc - cycAfter);
        const curLen = ticket.lengthAfterGrindMm ?? ticket.previousLengthMm;
        const minLen = ticket.minAllowedLengthMm;
        const step = ticket.grindDepthMm ?? 0.1;
        if (typeof curLen === 'number' && typeof minLen === 'number' && step > 0) {
          if (Number(curLen.toFixed(3)) < Number(minLen.toFixed(3)) - 1e-4) return 0;
          const dimRem = Math.floor((curLen - minLen) / step + 1e-6);
          return Math.max(0, Math.min(cycRem, dimRem));
        }
        return cycRem;
      })(),
      maxAllowedCycles: ticket.maxRegrindAllowed ?? 4,
      maxRegrindAllowed: ticket.maxRegrindAllowed ?? 4,
      performedBy: ticket.assignedTechnician || 'Thanakorn Phonpayung',
      technicianName: ticket.assignedTechnician || 'Thanakorn Phonpayung',
      regrindDate: ticket.scheduledDate || (ticket.createdAt ? ticket.createdAt.slice(0, 10) : new Date().toISOString().slice(0, 10)),
      scheduledDate: ticket.scheduledDate,
      shiftedFromDate: ticket.shiftedFromDate,
      shiftedCount: ticket.shiftedCount,
      completedDate: isFinishedStatus ? (ticket.completedDate || ticket.updatedAt || new Date().toISOString()) : undefined,
      completionDate: isFinishedStatus ? (ticket.completedDate || ticket.updatedAt || new Date().toISOString()) : undefined,
      timestamp: ticket.updatedAt || ticket.createdAt || new Date().toISOString(),
      defectReason: ticket.defectReason || 'NORMAL_WEAR',
      laborTimeMinutes: calcLaborMinutes,
      laborHours: isTicketScrap ? 0 : (ticket.laborHours ?? 1),
      setupLaborHours: isTicketScrap ? 0 : effectiveBreakdown?.effectiveSetupHours,
      directLaborHours: isTicketScrap ? 0 : effectiveBreakdown?.effectiveDirectHours,
      laborCostThb: calcLaborCost,
      newPartPriceThb: calcNewPrice,
      newPartPriceTotal: calcTotalNewPrice,
      totalTrueCost: calcTotalCost,
      unitTrueCost: isTicketScrap ? 0 : (effectiveBreakdown?.step5CostPerPiece ?? Number((calcTotalCost / qty).toFixed(2))),
      wheelWearCost: isTicketScrap ? 0 : effectiveBreakdown?.step3WheelWearCost,
      dressingToolCost: isTicketScrap ? 0 : effectiveBreakdown?.step3DressingToolCost,
      sundriesCost: isTicketScrap ? 0 : effectiveBreakdown?.step3SundriesCost,
      coolantCost: isTicketScrap ? 0 : effectiveBreakdown?.step3CoolantCost,
      qcInspectionHours: isTicketScrap ? 0 : effectiveBreakdown?.effectiveQcHours,
      qcHourlyRate: isTicketScrap ? 0 : activeProfile.qcHourlyRate,
      overheadCost: isTicketScrap ? 0 : effectiveBreakdown?.step4OverheadCost,
      costProfileId: isTicketScrap ? undefined : (ticket.costProfileId || activeProfile.id),
      costProfileName: isTicketScrap ? undefined : (ticket.costProfileName || activeProfile.name),
      costOverrides: isTicketScrap ? undefined : ticket.costOverrides,
      costBreakdownSnapshot: isTicketScrap ? undefined : effectiveBreakdown,
      sparePartsCost: calcSpareCost,
      sparePartsUsed: isTicketScrap ? '' : (ticket.sparePartsUsed || ''),
      netSavingThb: calcNetSaving,
      netSavingTHB: calcNetSaving,
      netSavingPct: isTicketScrap ? 0 : (calcTotalNewPrice > 0 ? Number(((calcNetSaving / calcTotalNewPrice) * 100).toFixed(2)) : 0),
      savingPercent: calcSavingPercent,
      replacementCostThb: scrapVal?.replacementCostThb ?? ticket.replacementCostThb,
      prematureScrapLossThb: scrapVal?.prematureScrapLossThb ?? ticket.prematureScrapLossThb,
      scrapClassification: scrapVal?.scrapClassification ?? ticket.scrapClassification,
      remainingLifePctBeforeScrap: scrapVal?.remainingLifePctBeforeScrap ?? ticket.remainingLifePctBeforeScrap,
      surfaceRoughnessRa: ticket.surfaceRoughnessRa || 0.12,
      hardnessHrc: ticket.hardnessHrc || 62.0,
      inspectionResult: inspectionRes,
      inspectionStatus: inspectionStat,
      note: ticket.remarks || ticket.defectNotes || (this.isEnglishMode() ? `Job ${ticket.jobCode}` : `ใบงาน ${ticket.jobCode}`),
      remarks: ticket.remarks || ticket.defectNotes,
      isEmergency: Boolean(ticket.isEmergency || ticket.urgency === 'EMERGENCY'),
      urgency: ticket.urgency || (ticket.isEmergency ? 'EMERGENCY' : 'NORMAL'),
      isScrapped: isTicketScrap,
      status: mappedStatus
    };
  }

  private sortMasterLogRecordsNewestFirst<T extends { regrindDate?: string; scheduledDate?: string; timestamp?: string; completedDate?: string; jobCode?: string; id?: string }>(
    records: T[]
  ): T[] {
    return [...records].sort((a, b) => {
      const aDate = a.regrindDate || a.scheduledDate || (a.timestamp ? a.timestamp.slice(0, 10) : '');
      const bDate = b.regrindDate || b.scheduledDate || (b.timestamp ? b.timestamp.slice(0, 10) : '');
      if (bDate !== aDate) return bDate.localeCompare(aDate);

      const aTime = new Date(a.timestamp || a.completedDate || 0).getTime() || 0;
      const bTime = new Date(b.timestamp || b.completedDate || 0).getTime() || 0;
      if (bTime !== aTime) return bTime - aTime;

      return (b.jobCode || b.id || '').localeCompare(a.jobCode || a.id || '');
    });
  }

  // --- Centralized Live Two-Way Sync to Master Log Records in storageService ---
  public syncTicketToMasterLogs(ticket: RegrindWorkTicket): void {
    try {
      const existing = storageService.getRegrindRecords();
      const matchedExisting = existing.find(
        r => r.jobCode === ticket.jobCode || r.workOrder === ticket.jobCode || r.id === ticket.id
      );
      const remaining = existing.filter(
        r => r.jobCode !== ticket.jobCode && r.workOrder !== ticket.jobCode && r.id !== ticket.id
      );

      const updatedPayload = this.buildMasterLogPayloadFromTicket(
        ticket,
        storageService.getPartMasters(),
        storageService.getLifeStandards(),
        storageService.getRegrindMasterStandards(),
        storageService.getLineConfigs(),
        storageService.getUsdExchangeRate()
      );

      const mergedRecord: any = matchedExisting
        ? { ...matchedExisting, ...updatedPayload }
        : { ...updatedPayload };
      if (updatedPayload.completedDate === undefined) {
        delete mergedRecord.completedDate;
        delete mergedRecord.completionDate;
      }

      const sorted = this.sortMasterLogRecordsNewestFirst([mergedRecord, ...remaining]);
      storageService.saveRegrindRecords(sorted);
    } catch (err) {
      console.warn('Failed to sync ticket to storageService regrinds:', err);
    }
  }

  // Reconcile every ticket in the queue 1:1 with Master Logs (pruning deleted/orphaned records)
  public syncAllQueueTicketsToMasterLogs(ticketsInput?: RegrindWorkTicket[]): void {
    try {
      const tickets = ticketsInput || this.getQueueTickets();
      const existingRecords = storageService.getRegrindRecords();

      if (!tickets || tickets.length === 0) {
        if (existingRecords.length > 0) {
          storageService.saveRegrindRecords([]);
        }
        return;
      }

      const ticketByJobCode = new Map<string, RegrindWorkTicket>();
      const ticketById = new Map<string, RegrindWorkTicket>();
      tickets.forEach(t => {
        if (t.jobCode) ticketByJobCode.set(t.jobCode, t);
        if (t.id) ticketById.set(t.id, t);
      });

      const partMasters = storageService.getPartMasters();
      const lifeStandards = storageService.getLifeStandards();
      const regrindStandards = storageService.getRegrindMasterStandards();
      const lineConfigs = storageService.getLineConfigs();
      const exchangeRate = storageService.getUsdExchangeRate();

      // Index existing records strictly for tickets that still exist in the live Queue
      const existingByCanonicalKey = new Map<string, any>();
      existingRecords.forEach(r => {
        const matchedTicket =
          (r.jobCode ? ticketByJobCode.get(r.jobCode) : undefined) ||
          (r.workOrder ? ticketByJobCode.get(r.workOrder) : undefined) ||
          (r.id ? ticketById.get(r.id) : undefined);

        if (!matchedTicket) return; // Prune orphaned records that were deleted from Queue

        const canonicalKey = matchedTicket.jobCode || matchedTicket.id;
        if (!canonicalKey) return;
        const prev = existingByCanonicalKey.get(canonicalKey);
        if (!prev) {
          existingByCanonicalKey.set(canonicalKey, r);
        } else {
          const prevTs = new Date(prev.timestamp || prev.completedDate || 0).getTime() || 0;
          const curTs = new Date(r.timestamp || r.completedDate || 0).getTime() || 0;
          if (curTs >= prevTs) {
            existingByCanonicalKey.set(canonicalKey, r);
          }
        }
      });

      // Build 1:1 canonical records strictly from live Queue tickets
      const dedupedMap = new Map<string, any>();
      tickets.forEach(ticket => {
        const canonicalKey = ticket.jobCode || ticket.id;
        if (!canonicalKey) return;
        const payload = this.buildMasterLogPayloadFromTicket(
          ticket,
          partMasters,
          lifeStandards,
          regrindStandards,
          lineConfigs,
          exchangeRate
        );
        const cur = existingByCanonicalKey.get(canonicalKey);
        const merged: any = cur ? { ...cur, ...payload } : { ...payload };
        if (payload.completedDate === undefined) {
          delete merged.completedDate;
          delete merged.completionDate;
        }
        dedupedMap.set(canonicalKey, merged);
      });

      const nextRecords = this.sortMasterLogRecordsNewestFirst(Array.from(dedupedMap.values()));

      let hasChanges = nextRecords.length !== existingRecords.length;
      if (!hasChanges) {
        for (let i = 0; i < nextRecords.length; i++) {
          const a = existingRecords[i] as any;
          const b = nextRecords[i] as any;
          if (
            !a ||
            a.id !== b.id ||
            a.jobCode !== b.jobCode ||
            a.partName !== b.partName ||
            a.drawingNo !== b.drawingNo ||
            a.status !== b.status ||
            Boolean(a.isEmergency) !== Boolean(b.isEmergency) ||
            a.regrindDate !== b.regrindDate ||
            a.completedDate !== b.completedDate ||
            a.lineId !== b.lineId ||
            a.quantity !== b.quantity ||
            a.newSpecMm !== b.newSpecMm ||
            a.nominalLengthMm !== b.nominalLengthMm ||
            a.scrapLimitMm !== b.scrapLimitMm ||
            a.minAllowedLengthMm !== b.minAllowedLengthMm ||
            a.maxAllowedCycles !== b.maxAllowedCycles ||
            a.remainingRegrindCount !== b.remainingRegrindCount ||
            a.currentLength !== b.currentLength ||
            a.performedBy !== b.performedBy ||
            a.note !== b.note ||
            a.newPartPriceThb !== b.newPartPriceThb ||
            a.newPartPriceTotal !== b.newPartPriceTotal ||
            a.totalTrueCost !== b.totalTrueCost ||
            a.unitTrueCost !== b.unitTrueCost ||
            a.laborCostThb !== b.laborCostThb ||
            a.costProfileId !== b.costProfileId ||
            a.costProfileName !== b.costProfileName ||
            a.wheelWearCost !== b.wheelWearCost ||
            a.dressingToolCost !== b.dressingToolCost ||
            a.sundriesCost !== b.sundriesCost ||
            a.coolantCost !== b.coolantCost ||
            a.qcInspectionHours !== b.qcInspectionHours ||
            a.overheadCost !== b.overheadCost ||
            a.netSavingTHB !== b.netSavingTHB ||
            a.netSavingThb !== b.netSavingThb ||
            a.netSavingPct !== b.netSavingPct ||
            a.savingPercent !== b.savingPercent ||
            a.replacementCostThb !== b.replacementCostThb ||
            a.prematureScrapLossThb !== b.prematureScrapLossThb
          ) {
            hasChanges = true;
            break;
          }
        }
      }

      if (hasChanges) {
        storageService.saveRegrindRecords(nextRecords);
      }
    } catch (err) {
      console.warn('Failed to reconcile queue tickets with Master Logs:', err);
    }
  }

  /**
   * Recalculate True Cost snapshots on ALL OPEN queue tickets (PENDING, IN_PROCESS, PAUSED, POSTPONED, READY)
   * using the given (or currently active) TrueCostFactorProfile, preserving each ticket's per-job overrides.
   * Closed/historical jobs (COMPLETED, SCRAP, CANCELLED) remain locked at their historical snapshot.
   */
  public recalculateOpenQueueTicketsWithProfile(
    profileOverride?: TrueCostFactorProfile
  ): { updatedCount: number; totalOpenCount: number; oldTotalCost: number; newTotalCost: number; deltaCost: number } {
    const profile = profileOverride || costSavingService.getActiveTrueCostProfile();
    const tickets = this.getQueueTickets();
    let updatedCount = 0;
    let totalOpenCount = 0;
    let oldTotalCost = 0;
    let newTotalCost = 0;
    const now = new Date().toISOString();

    const nextTickets = tickets.map(ticket => {
      if (ticket.isScrapped || !isOpenQueueStatusForCostRecalc(ticket.status)) {
        return ticket;
      }

      totalOpenCount++;
      const qty = Math.max(1, ticket.quantity || 1);
      const unitNewPrice = Math.max(0, ticket.newPartPricePerUnit || 0);
      const totalNewPrice = ticket.newPartPriceTotal && ticket.newPartPriceTotal > 0
        ? ticket.newPartPriceTotal
        : Number((unitNewPrice * qty).toFixed(2));
      const oldCost = Number((ticket.totalTrueCost ?? ticket.costBreakdownSnapshot?.step5GrandTotalJobCost ?? 0).toFixed(2));

      const simInput = CostSavingCalculationService.buildTrueJobCostInputFromProfile(profile, {
        totalHours: ticket.laborHours !== undefined && ticket.laborHours > 0 ? ticket.laborHours : 1,
        quantityPieces: qty,
        newPurchasePricePerPiece: unitNewPrice,
        isScrapOrNonRegrindable: false,
        overrides: ticket.costOverrides,
        isEmergency: Boolean(ticket.isEmergency)
      });
      const simResult = CostSavingCalculationService.calculateTrueJobCostStepByStep(simInput);
      const nextCost = simResult.step5GrandTotalJobCost;
      const nextNetSaving = totalNewPrice > 0 ? Math.max(0, Number((totalNewPrice - nextCost).toFixed(2))) : 0;
      const nextNetSavingPct = totalNewPrice > 0 ? Number(((nextNetSaving / totalNewPrice) * 100).toFixed(2)) : 0;

      oldTotalCost += oldCost;
      newTotalCost += nextCost;

      const changed =
        Math.abs(nextCost - oldCost) >= 0.01 ||
        ticket.costProfileId !== profile.id ||
        ticket.costProfileName !== profile.name ||
        !ticket.costBreakdownSnapshot ||
        ticket.costBreakdownSnapshot.step2TotalLaborCost !== simResult.step2TotalLaborCost ||
        ticket.costBreakdownSnapshot.step1TotalMachineAndPower !== simResult.step1TotalMachineAndPower ||
        ticket.costBreakdownSnapshot.step3TotalConsumables !== simResult.step3TotalConsumables ||
        ticket.costBreakdownSnapshot.step4TotalQcAndOverhead !== simResult.step4TotalQcAndOverhead;

      if (!changed) return ticket;
      updatedCount++;
      return {
        ...ticket,
        costProfileId: profile.id,
        costProfileName: profile.name,
        costBreakdownSnapshot: simResult,
        totalTrueCost: nextCost,
        netSavingTHB: nextNetSaving,
        netSavingPct: nextNetSavingPct,
        updatedAt: now
      };
    });

    if (updatedCount > 0) {
      this.saveQueueTickets(nextTickets);
      this.syncAllQueueTicketsToMasterLogs();
    }

    oldTotalCost = Number(oldTotalCost.toFixed(2));
    newTotalCost = Number(newTotalCost.toFixed(2));
    return {
      updatedCount,
      totalOpenCount,
      oldTotalCost,
      newTotalCost,
      deltaCost: Number((newTotalCost - oldTotalCost).toFixed(2))
    };
  }

  // Update an existing Queue Ticket (Normal or Emergency) with full details
  public updateQueueTicket(
    ticketId: string,
    updates: Partial<RegrindWorkTicket> & { preemptActiveJob?: boolean; shiftHours?: number }
  ): { success: boolean; message: string; ticket?: RegrindWorkTicket } {
    const isEn = this.isEnglishMode();
    const tickets = this.getQueueTickets();
    const idx = tickets.findIndex(t => t.id === ticketId);
    if (idx === -1) return { success: false, message: isEn ? 'Ticket not found for update' : 'ไม่พบใบงานที่ต้องการแก้ไข' };

    const wasEmergency = Boolean(tickets[idx].isEmergency || tickets[idx].urgency === 'EMERGENCY');
    const willBeEmergency = Boolean(updates.isEmergency || updates.urgency === 'EMERGENCY');

    const updatedTicket: RegrindWorkTicket = {
      ...tickets[idx],
      ...updates,
      isEmergency: willBeEmergency,
      urgency: willBeEmergency ? 'EMERGENCY' : (updates.urgency || 'NORMAL'),
      updatedAt: new Date().toISOString()
    };

    tickets[idx] = updatedTicket;
    this.saveQueueTickets(tickets);

    // Synchronize 100% in real-time with Master Log Records in storageService
    this.syncTicketToMasterLogs(updatedTicket);

    if (willBeEmergency && !wasEmergency) {
      const emgRes = this.markTicketAsEmergency(ticketId, {
        preemptActiveJob: updates.preemptActiveJob ?? true,
        shiftHours: updates.shiftHours ?? 2,
        reason: updates.defectNotes || updates.remarks || (isEn ? 'Promoted to Urgent #1' : 'ปรับเป็นคิวด่วนแทรก #1')
      });
      return {
        success: true,
        message: emgRes.message,
        ticket: this.getQueueTickets().find(t => t.id === ticketId)
      };
    }

    return {
      success: true,
      message: isEn
        ? `✅ Updated queue ticket ${updatedTicket.jobCode} (${updatedTicket.partName} • LINE ${updatedTicket.lineId})`
        : `✅ อัปเดตรายละเอียดคิวงาน ${updatedTicket.jobCode} (${updatedTicket.partName} • LINE ${updatedTicket.lineId}) เรียบร้อยแล้ว`,
      ticket: updatedTicket
    };
  }

  // Delete a Queue Ticket (Strictly synced 1:1 with Master Logs & Repair Stock across all statuses)
  public deleteQueueTicket(ticketId: string): { success: boolean; message: string } {
    const isEn = this.isEnglishMode();
    const tickets = this.getQueueTickets();
    const target = tickets.find(t => t.id === ticketId);
    if (!target) return { success: false, message: isEn ? 'Ticket not found for deletion' : 'ไม่พบใบงานที่ต้องการลบ' };

    const remaining = tickets.filter(t => t.id !== ticketId);
    const active = remaining
      .filter(t => t.status === 'PENDING' || t.status === 'IN_PROCESS' || t.status === 'PAUSED')
      .sort((a, b) => (a.queueOrder ?? 9999) - (b.queueOrder ?? 9999));
    active.forEach((t, i) => {
      t.queueOrder = i + 1;
    });
    const inactive = remaining.filter(t => t.status !== 'PENDING' && t.status !== 'IN_PROCESS' && t.status !== 'PAUSED');
    const finalTickets = [...active, ...inactive];
    this.saveQueueTickets(finalTickets);

    // Strictly remove matching Master Log entry regardless of status (1:1 parity with Queue)
    const filteredLogs = storageService.getRegrindRecords().filter(
      r => r.id !== target.id && r.jobCode !== target.jobCode && r.workOrder !== target.jobCode
    );
    storageService.saveRegrindRecords(filteredLogs);
    this.syncAllQueueTicketsToMasterLogs(finalTickets);

    storageService.addAuditLog(
      'REGRIND',
      `Deleted queue ticket ${target.jobCode} (${target.partName}) and synced removal to Master Logs & Repair Stock`,
      `ลบใบงาน ${target.jobCode} (${target.partName}) พร้อมซิงค์ลบออกจากหน้าประวัติซ่อมและสต็อกอะไหล่หมุนเวียนเรียบร้อยแล้ว`,
      target.lineId
    );

    return {
      success: true,
      message: isEn
        ? `🗑️ Removed ticket ${target.jobCode} (${target.partName}) from Queue & History Logs`
        : `🗑️ ลบใบงาน ${target.jobCode} (${target.partName}) ออกจากตารางคิวและประวัติซ่อมเรียบร้อยแล้ว`
    };
  }

  // Reorder a ticket in the queue (Up / Down / Specific Order) while preserving relative order of others
  public reorderQueueTicket(ticketId: string, newQueueOrder: number): { success: boolean; message: string } {
    const isEn = this.isEnglishMode();
    const tickets = this.getQueueTickets();
    const activeJobs = tickets
      .filter(t => t.status === 'PENDING' || t.status === 'IN_PROCESS' || t.status === 'PAUSED')
      .sort((a, b) => (a.queueOrder ?? 9999) - (b.queueOrder ?? 9999));
    const inactiveJobs = tickets.filter(t => t.status === 'READY' || t.status === 'SCRAP');

    const currentIndex = activeJobs.findIndex(t => t.id === ticketId);
    if (currentIndex === -1) return { success: false, message: isEn ? 'Ticket not found in active queue' : 'ไม่พบใบงานในคิว' };

    const boundedTargetIndex = Math.max(0, Math.min(activeJobs.length - 1, newQueueOrder - 1));
    if (currentIndex === boundedTargetIndex) {
      return { success: true, message: isEn ? 'Queue sequence unchanged' : 'ลำดับคิวคงเดิม' };
    }

    const [movedJob] = activeJobs.splice(currentIndex, 1);
    // If moved manually away from #1, clear emergency lock if placed below non-emergency jobs
    if (boundedTargetIndex > 0 && movedJob.isEmergency && !activeJobs[0]?.isEmergency) {
      movedJob.isEmergency = false;
      movedJob.urgency = 'HIGH';
    }
    activeJobs.splice(boundedTargetIndex, 0, movedJob);

    activeJobs.forEach((job, idx) => {
      job.queueOrder = idx + 1;
      job.updatedAt = new Date().toISOString();
    });

    this.saveQueueTickets([...activeJobs, ...inactiveJobs]);
    return {
      success: true,
      message: isEn
        ? `Moved ${movedJob.jobCode} (${movedJob.partName}) to Queue #${boundedTargetIndex + 1}`
        : `ปรับลำดับคิว ${movedJob.jobCode} (${movedJob.partName}) ไปยังคิวที่ #${boundedTargetIndex + 1} เรียบร้อยแล้ว`
    };
  }

  // Move / Drag-and-Drop Ticket Across Calendar Dates & Re-sequence Within Date
  public moveTicketToCalendarDate(
    ticketId: string,
    targetDateStr: string,
    targetIndexInDate?: number
  ): { success: boolean; message: string } {
    const isEn = this.isEnglishMode();
    const tickets = this.getQueueTickets();
    const targetTicket = tickets.find(t => t.id === ticketId);
    if (!targetTicket) return { success: false, message: isEn ? 'Work ticket not found' : 'ไม่พบใบงาน' };

    const oldDate = targetTicket.scheduledDate;
    if (oldDate && oldDate !== targetDateStr) {
      if (!targetTicket.shiftedFromDate) {
        targetTicket.shiftedFromDate = oldDate;
      }
      targetTicket.shiftedCount = (targetTicket.shiftedCount || 0) + 1;
    }
    targetTicket.scheduledDate = targetDateStr;
    targetTicket.targetCompletionDate = `${targetDateStr}T17:00:00.000Z`;
    targetTicket.updatedAt = new Date().toISOString();

    // Re-sequence jobs within targetDateStr
    const sameDateTickets = tickets
      .filter(t => t.id !== ticketId && t.scheduledDate === targetDateStr && t.status !== 'READY' && t.status !== 'SCRAP')
      .sort((a, b) => (a.sequenceInDate ?? a.queueOrder ?? 999) - (b.sequenceInDate ?? b.queueOrder ?? 999));

    const insertPos = targetIndexInDate !== undefined
      ? Math.max(0, Math.min(sameDateTickets.length, targetIndexInDate))
      : sameDateTickets.length;

    sameDateTickets.splice(insertPos, 0, targetTicket);
    sameDateTickets.forEach((t, idx) => {
      t.sequenceInDate = idx + 1;
    });

    // Recalculate global queueOrder for all active tickets based on:
    // 1. Emergency tickets on earliest date first
    // 2. Scheduled date chronologically
    // 3. sequenceInDate within that date
    const activeJobs = tickets.filter(t => t.status === 'PENDING' || t.status === 'IN_PROCESS' || t.status === 'PAUSED' || t.status === 'POSTPONED');
    const inactiveJobs = tickets.filter(t => t.status === 'READY' || t.status === 'SCRAP' || t.status === 'COMPLETED' || t.status === 'CANCELLED');

    activeJobs.sort((a, b) => {
      const aEmg = a.isEmergency || a.urgency === 'EMERGENCY' ? 0 : 1;
      const bEmg = b.isEmergency || b.urgency === 'EMERGENCY' ? 0 : 1;
      if (aEmg !== bEmg) return aEmg - bEmg;
      const dateCmp = (a.scheduledDate || '9999-99-99').localeCompare(b.scheduledDate || '9999-99-99');
      if (dateCmp !== 0) return dateCmp;
      return (a.sequenceInDate ?? a.queueOrder ?? 999) - (b.sequenceInDate ?? b.queueOrder ?? 999);
    });

    activeJobs.forEach((job, idx) => {
      job.queueOrder = idx + 1;
    });

    this.saveQueueTickets([...activeJobs, ...inactiveJobs]);
    this.syncTicketToMasterLogs(targetTicket);

    return {
      success: true,
      message: oldDate === targetDateStr
        ? (isEn
            ? `Reordered ${targetTicket.jobCode} on ${targetDateStr} to slot #${insertPos + 1}`
            : `จัดลำดับคิว ${targetTicket.jobCode} ในวันที่ ${targetDateStr} เป็นลำดับที่ #${insertPos + 1} เรียบร้อยแล้ว`)
        : (isEn
            ? `Moved ${targetTicket.jobCode} (${targetTicket.partName}) to ${targetDateStr} (Global Queue #${targetTicket.queueOrder})`
            : `ย้ายกำหนดการ ${targetTicket.jobCode} (${targetTicket.partName}) ไปยังวันที่ ${targetDateStr} (ลำดับคิวรวม #${targetTicket.queueOrder}) เรียบร้อยแล้ว`)
    };
  }

  // --- Summary Metrics ---
  public getSummaryMetrics() {
    const tickets = this.getQueueTickets();
    const currentMonth = new Date().getMonth() + 1;
    const currentYear = new Date().getFullYear();

    const pendingCount = tickets.filter(t => t.status === 'PENDING').length;
    const inProcessCount = tickets.filter(t => t.status === 'IN_PROCESS').length;
    const readyCount = tickets.filter(t => t.status === 'READY').length;
    
    // Scraps this month + all time
    const scrapsAll = tickets.filter(t => t.status === 'SCRAP' || t.isScrapped);
    const scrapsThisMonth = scrapsAll.filter(t => {
      const d = new Date(t.completedDate || t.updatedAt || t.createdAt);
      return d.getMonth() + 1 === currentMonth && d.getFullYear() === currentYear;
    }).length;

    // From calendar matrix if higher (e.g. historical January 2026)
    const janMatrix = this.getMonthlyMatrix(2026, 1);

    return {
      pendingCount,
      inProcessCount,
      readyCount,
      scrapsThisMonth: Math.max(scrapsThisMonth, janMatrix.grandTotalDefect > 0 ? janMatrix.grandTotalDefect : 0),
      scrapsAllTime: scrapsAll.length,
      totalJobsHandled: tickets.length,
      readyStockAvailable: readyCount + janMatrix.grandTotalRepair
    };
  }

  // --- Workflow Actions ---

  // 1. Start Grinding (Pending -> In-Process)
  public startGrinding(
    ticketId: string,
    technicianName: string,
    options?: { etaMinutes?: number; machineAssigned?: string }
  ): { success: boolean; message: string } {
    const tickets = this.getQueueTickets();
    const idx = tickets.findIndex(t => t.id === ticketId);
    if (idx === -1) return { success: false, message: 'Ticket not found' };

    const now = new Date();
    const etaMins = options?.etaMinutes || 30;
    const etaTarget = new Date(now.getTime() + etaMins * 60 * 1000).toISOString();

    tickets[idx].status = 'IN_PROCESS';
    tickets[idx].isScrapped = false;
    delete tickets[idx].completedDate;
    tickets[idx].assignedTechnician = technicianName;
    tickets[idx].inProcessDate = now.toISOString();
    tickets[idx].etaMinutes = etaMins;
    tickets[idx].etaTargetTime = etaTarget;
    if (options?.machineAssigned) {
      tickets[idx].machineAssigned = options.machineAssigned;
    }
    if (typeof tickets[idx].remarks === 'string' && tickets[idx].remarks.includes('ยกเลิก / คัดทิ้ง')) {
      tickets[idx].remarks = tickets[idx].remarks.replace(/ยกเลิก\s*\/\s*คัดทิ้ง.*?(?:\||$)/g, '').trim();
    }
    tickets[idx].updatedAt = now.toISOString();

    this.saveQueueTickets(tickets);
    this.syncTicketToMasterLogs(tickets[idx]);

    storageService.addAuditLog(
      'REGRIND',
      `Started Regrinding for ${tickets[idx].partName} (${tickets[idx].jobCode}) by technician ${technicianName} (ETA: ${etaMins}m)`,
      `เริ่มดำเนินการเจียรลับคมสำหรับ ${tickets[idx].partName} (${tickets[idx].jobCode}) โดยช่าง ${technicianName} (ETA: ${etaMins} นาที)`,
      tickets[idx].lineId
    );

    const isEn = this.isEnglishMode();
    return {
      success: true,
      message: isEn
        ? `⚡ Started regrinding ${tickets[idx].partName} (${tickets[idx].jobCode}) [Status: IN_PROCESS]`
        : `⚡ เริ่มดำเนินการเจียรลับคม ${tickets[idx].partName} (${tickets[idx].jobCode}) เรียบร้อยแล้ว (สถานะ: กำลังเจียร)`
    };
  }

  // 2. Complete Grinding (In-Process -> Ready to Use / Auto-Scrap on Dimension Fail)
  public completeGrinding(
    ticketId: string,
    payload: {
      remainingLengthMm: number;
      grindDepthMm: number;
      shimAddedMm: number;
      toolMaterial?: string;
      surfaceRoughnessRa?: number;
      hardnessHrc?: number;
      technicianName: string;
      verifiedBy?: string;
      remarks?: string;
    }
  ): { success: boolean; status: RegrindQueueStatus; message: string; prNumber?: string } {
    const isEn = this.isEnglishMode();
    const tickets = this.getQueueTickets();
    const idx = tickets.findIndex(t => t.id === ticketId);
    if (idx === -1) return { success: false, status: 'PENDING', message: 'Ticket not found' };

    const ticket = tickets[idx];
    const master = this.findMasterByPartName(ticket.partCode) || this.findMasterByPartName(ticket.partName);
    const minLimit = ticket.minAllowedLengthMm ?? master?.minAllowedLengthMm ?? 65.00;
    const maxCycles = ticket.maxRegrindAllowed ?? master?.maxRegrindCount ?? 4;
    const nextRegrindCount = (ticket.regrindCountBefore ?? 0) + 1;
    const remLenRounded = Number(payload.remainingLengthMm.toFixed(3));
    const minLimitRounded = Number(minLimit.toFixed(3));

    ticket.grindDepthMm = Number(payload.grindDepthMm.toFixed(3));
    ticket.lengthAfterGrindMm = remLenRounded;
    ticket.shimAddedMm = Number(payload.shimAddedMm.toFixed(3));
    if (payload.toolMaterial) ticket.toolMaterial = payload.toolMaterial;
    if (payload.surfaceRoughnessRa !== undefined) ticket.surfaceRoughnessRa = payload.surfaceRoughnessRa;
    if (payload.hardnessHrc !== undefined) ticket.hardnessHrc = payload.hardnessHrc;
    ticket.assignedTechnician = payload.technicianName || ticket.assignedTechnician;
    ticket.verifiedBy = payload.verifiedBy || 'QC Inspector';
    ticket.completedDate = new Date().toISOString();
    ticket.updatedAt = new Date().toISOString();
    ticket.regrindCountAfter = nextRegrindCount;
    if (payload.remarks) ticket.remarks = payload.remarks;

    // Check Dimension & Max Limit (Float-safe World-Class Standard)
    const isUnderDimensionLimit = remLenRounded < minLimitRounded - 1e-4;
    const isExceededMaxCycles = nextRegrindCount > maxCycles;

    if (isUnderDimensionLimit || isExceededMaxCycles) {
      // Force Auto-Scrap with MRO Scrap & Replacement Valuation
      const qty = Math.max(1, ticket.quantity || 1);
      const unitPriceThb = ticket.newPartPricePerUnit ?? master?.unitPriceThb ?? 0;
      const scrapVal = CostSavingCalculationService.evaluateScrapCostValuation({
        unitNewPriceThb: unitPriceThb,
        unitNewPriceUsd: ticket.newPartPriceUsd ?? 0,
        quantity: qty,
        nominalLengthMm: ticket.nominalLengthMm ?? master?.nominalLengthMm ?? 0,
        minAllowedLengthMm: minLimit,
        previousLengthMm: ticket.previousLengthMm ?? 0,
        regrindCountBefore: ticket.regrindCountBefore ?? 0,
        maxRegrindAllowed: maxCycles,
        isNonRegrindable: master ? (!master.regrindAllowed || master.disposeAfterOneUse) : false,
        defectReason: ticket.defectReason
      });

      ticket.status = 'SCRAP';
      ticket.isScrapped = true;
      ticket.scrapReason = isUnderDimensionLimit
        ? (isEn
            ? `After-grind length (${payload.remainingLengthMm.toFixed(2)} mm) below Scrap Limit (${minLimit.toFixed(2)} mm)`
            : `ความยาวหลังเจียร (${payload.remainingLengthMm.toFixed(2)} mm) ต่ำกว่าสเปคขั้นต่ำ (${minLimit.toFixed(2)} mm)`)
        : (isEn
            ? `Regrind cycles (${nextRegrindCount}) exceeded max limit (${maxCycles} cycles)`
            : `จำนวนรอบเจียร (${nextRegrindCount}) เกินขีดจำกัดสูงสุด (${maxCycles} ครั้ง)`);
      ticket.laborHours = 0;
      ticket.sparePartsCost = 0;
      ticket.totalTrueCost = 0;
      ticket.netSavingTHB = 0;
      ticket.netSavingPct = 0;
      ticket.newPartPricePerUnit = unitPriceThb;
      ticket.newPartPriceTotal = scrapVal.replacementCostThb;
      ticket.replacementCostThb = scrapVal.replacementCostThb;
      ticket.prematureScrapLossThb = scrapVal.prematureScrapLossThb;
      ticket.scrapClassification = scrapVal.scrapClassification;
      ticket.remainingLifePctBeforeScrap = scrapVal.remainingLifePctBeforeScrap;

      // Generate Purchasing Requisition
      const prItem = this.createPurchasingRequisition({
        partName: ticket.partName,
        partCode: ticket.partCode,
        quantity: qty,
        workTicketId: ticket.id,
        lineId: ticket.lineId,
        requestedBy: payload.technicianName,
        reason: 'SCRAPPED_TOOLING_REPLACEMENT'
      });

      ticket.purchasingAlertSent = true;
      ticket.purchasingPrNumber = prItem.prNumber;
      this.saveQueueTickets(tickets);
      this.syncTicketToMasterLogs(ticket);

      // Increment Daily Defect in Matrix
      const now = new Date();
      this.incrementDailyMatrixCount(now.getFullYear(), now.getMonth() + 1, 'DEFECT_SCRAP', ticket.partName, now.getDate(), 1);

      storageService.addAuditLog(
        'REGRIND',
        `Tooling Scrapped: ${ticket.partName} (${ticket.jobCode}) under spec length (${payload.remainingLengthMm}mm < ${minLimit}mm). Replacement Cost ฿${scrapVal.replacementCostThb.toLocaleString()}, Premature Loss ฿${scrapVal.prematureScrapLossThb.toLocaleString()}. Auto-generated PR ${prItem.prNumber}`,
        `ชิ้นส่วนหมดสเปค/ทิ้ง: ${ticket.partName} (${ticket.jobCode}) ความยาวต่ำกว่าเกณฑ์ (${payload.remainingLengthMm}mm < ${minLimit}mm) งบซื้อทดแทน ฿${scrapVal.replacementCostThb.toLocaleString()} มูลค่าสูญเสีย ฿${scrapVal.prematureScrapLossThb.toLocaleString()} สร้างใบสั่งซื้อ PR ${prItem.prNumber}`,
        ticket.lineId
      );

      return {
        success: true,
        status: 'SCRAP',
        message: isEn
          ? `⚠️ Part below spec limit (${payload.remainingLengthMm.toFixed(2)}mm < ${minLimit.toFixed(2)}mm). Marked SCRAP (฿0 repair saving, Replacement ฿${scrapVal.replacementCostThb.toLocaleString()}) and auto-issued PR ${prItem.prNumber}.`
          : `⚠️ ชิ้นส่วนต่ำกว่ามาตรฐาน (${payload.remainingLengthMm.toFixed(2)}mm < ${minLimit.toFixed(2)}mm) บันทึกเป็น SCRAP (ไม่คิดค่าซ่อม/ประหยัด ฿0, งบซื้อใหม่ ฿${scrapVal.replacementCostThb.toLocaleString()}) และส่งใบแจ้งจัดซื้อ ${prItem.prNumber} อัตโนมัติ`,
        prNumber: prItem.prNumber
      };
    } else {
      // Normal Pass -> Ready to Use
      ticket.status = 'READY';
      ticket.isScrapped = false;
      ticket.addedToSpareStock = true;

      this.saveQueueTickets(tickets);
      this.syncTicketToMasterLogs(ticket);

      // Auto-Adjust Spare Stock in storageService
      this.adjustSpareStockInWarehouse(ticket.partCode, 1);

      // Increment Daily Repair in Matrix
      const now = new Date();
      this.incrementDailyMatrixCount(now.getFullYear(), now.getMonth() + 1, 'REPAIR', ticket.partName, now.getDate(), 1);

      storageService.addAuditLog(
        'REGRIND',
        `Regrinding Completed: ${ticket.partName} (${ticket.jobCode}) Length: ${payload.remainingLengthMm}mm. Added +1 to Spare Stock`,
        `เจียรลับคมเสร็จสิ้น: ${ticket.partName} (${ticket.jobCode}) ความยาว ${payload.remainingLengthMm}mm เพิ่มเข้าสต๊อกพร้อมใช้ +1 ชิ้น`,
        ticket.lineId
      );

      return {
        success: true,
        status: 'READY',
        message: isEn
          ? `✅ Regrinding completed for ${ticket.partName} (${payload.remainingLengthMm.toFixed(2)} mm) and added to Ready Spare Stock.`
          : `✅ เจียรลับคม ${ticket.partName} สำเร็จ (ความยาว ${payload.remainingLengthMm.toFixed(2)} mm) เพิ่มเข้าสต๊อกพร้อมใช้เรียบร้อยแล้ว`
      };
    }
  }

  // 3. Reschedule / Snooze Ticket
  public rescheduleTicket(
    ticketId: string,
    payload: {
      newTargetDate: string;
      reason: string;
      technicianName: string;
    }
  ): { success: boolean; message: string } {
    const isEn = this.isEnglishMode();
    const tickets = this.getQueueTickets();
    const idx = tickets.findIndex(t => t.id === ticketId);
    if (idx === -1) return { success: false, message: 'Ticket not found' };

    const ticket = tickets[idx];
    const prevDate = ticket.targetCompletionDate || 'Not set';
    ticket.targetCompletionDate = payload.newTargetDate;
    ticket.remarks = `${ticket.remarks ? ticket.remarks + ' | ' : ''}${isEn ? `Rescheduled to ${payload.newTargetDate} (Reason: ${payload.reason})` : `เลื่อนกำหนดส่งเป็น ${payload.newTargetDate} (เหตุผล: ${payload.reason})`}`;
    ticket.updatedAt = new Date().toISOString();

    this.saveQueueTickets(tickets);
    this.syncTicketToMasterLogs(ticket);

    storageService.addAuditLog(
      'REGRIND',
      `Rescheduled ticket ${ticket.jobCode} for ${ticket.partName} to ${payload.newTargetDate}. Reason: ${payload.reason}`,
      `เลื่อนกำหนดส่งงาน ${ticket.jobCode} สำหรับ ${ticket.partName} เป็นวันที่ ${payload.newTargetDate} (เหตุผล: ${payload.reason}) โดย ${payload.technicianName}`,
      ticket.lineId
    );

    return {
      success: true,
      message: isEn
        ? `Rescheduled ticket ${ticket.jobCode} to ${payload.newTargetDate}`
        : `เลื่อนกำหนดส่งงาน ${ticket.jobCode} เป็น ${payload.newTargetDate} เรียบร้อยแล้ว`
    };
  }

  // 3.1 Quick Status: Mark Job Completed with QC PASS User Confirmation
  public confirmJobCompletionWithQcPass(
    ticketId: string,
    technicianName?: string,
    verifierName?: string,
    options?: {
      qcVerdict?: 'PASS' | 'PASS_WITH_MONITORING' | 'FAIL';
      comments?: string;
      specialInstructions?: string;
    }
  ): { success: boolean; message: string } {
    const isEn = this.isEnglishMode();
    try {
      const tickets = this.getQueueTickets();
      const idx = tickets.findIndex(t => t.id === ticketId);
      if (idx === -1) return { success: false, message: isEn ? 'Ticket not found in system' : 'ไม่พบใบงานในระบบ' };

      const ticket = tickets[idx];
      if (ticket.status === 'COMPLETED') {
        return { success: false, message: isEn ? 'This ticket is already closed with QC PASS recorded.' : 'ใบงานนี้ได้รับการปิดงานและบันทึกผล QC PASS เรียบร้อยแล้ว' };
      }

      if (ticket.status === 'SCRAP' || ticket.isScrapped) {
        return { success: false, message: isEn ? 'Scrapped tooling does not require QC approval.' : 'ชิ้นส่วนนี้ถูกคัดทิ้ง (Scrap) แล้ว ไม่ต้องผ่านขั้นตอนตรวจรับ QC' };
      }

      if (!ticket.jobCode || !ticket.partName) {
        return { success: false, message: isEn ? 'Missing required ticket fields (Job ID or Part Name).' : 'ข้อมูลสำคัญไม่ครบถ้วน (Job ID หรือ Part No. หายไป)' };
      }

      const nowIso = new Date().toISOString();
      const verdict = options?.qcVerdict || 'PASS';
      ticket.status = 'COMPLETED';
      ticket.completedDate = nowIso;
      ticket.updatedAt = nowIso;
      (ticket as any).qcStatus = verdict === 'FAIL' ? 'REWORK_REQUIRED' : 'APPROVED';
      (ticket as any).qcVerdict = verdict;
      (ticket as any).qcSource = 'User Confirmation Modal';
      if (technicianName) ticket.assignedTechnician = technicianName;
      ticket.verifiedBy = verifierName || ticket.verifiedBy || 'QC Inspector (User Confirmation)';
      
      const commentTxt = options?.comments || options?.specialInstructions || (isEn ? 'Good surface finish, sharpened within standard tolerance' : 'คุณภาพดี ลับคมเรียบร้อยได้สเปคมาตรฐาน');
      ticket.defectNotes = commentTxt;
      ticket.remarks = `${ticket.remarks ? ticket.remarks + ' | ' : ''}${isEn ? `Completed (${verdict})` : `ยืนยันจบงานสำเร็จ (${verdict})`} - ${commentTxt}`;

      this.saveQueueTickets(tickets);
      this.syncTicketToMasterLogs(ticket);

      if (!ticket.addedToSpareStock && verdict !== 'FAIL') {
        ticket.addedToSpareStock = true;
        this.adjustSpareStockInWarehouse(ticket.partCode, 1);
      }

      storageService.addAuditLog(
        'REGRIND',
        `Job Completion Confirmed (QC ${verdict}): Ticket ${ticket.jobCode} (${ticket.partName}) marked COMPLETED. Comment: ${commentTxt}`,
        `ยืนยันจบงาน (QC ${verdict}): ใบงาน ${ticket.jobCode} (${ticket.partName}) ปิดงานสำเร็จ ความเห็น: ${commentTxt}`,
        ticket.lineId
      );

      this.notify();

      return {
        success: true,
        message: isEn
          ? `✅ Job completion confirmed: ${ticket.jobCode} (${ticket.partName}) marked COMPLETED / QC ${verdict}.`
          : `✅ ยืนยันจบงานสำเร็จ: ${ticket.jobCode} (${ticket.partName}) สถานะ: COMPLETED / QC ${verdict} เรียบร้อยแล้ว`
      };
    } catch (err) {
      console.error('confirmJobCompletionWithQcPass error:', err);
      return { success: false, message: isEn ? 'Error saving completion record. Please try again.' : 'เกิดข้อผิดพลาดในการบันทึกข้อมูล กรุณาลองใหม่อีกครั้ง' };
    }
  }

  // Support Reopen / Correct Record
  public reopenTicket(ticketId: string, reason?: string): { success: boolean; message: string } {
    const isEn = this.isEnglishMode();
    const effectiveReason = reason || (isEn ? 'Retroactive record adjustment' : 'แก้ไขข้อมูลย้อนหลัง');
    try {
      const tickets = this.getQueueTickets();
      const idx = tickets.findIndex(t => t.id === ticketId);
      if (idx === -1) return { success: false, message: isEn ? 'Ticket not found in system' : 'ไม่พบใบงานในระบบ' };

      const ticket = tickets[idx];
      ticket.status = 'IN_PROCESS';
      ticket.isScrapped = false;
      delete ticket.completedDate;
      ticket.updatedAt = new Date().toISOString();
      ticket.remarks = `${ticket.remarks ? ticket.remarks + ' | ' : ''}${isEn ? `Reopened (${effectiveReason})` : `เปิดงานซ่อมใหม่ (Reopened: ${effectiveReason})`}`;

      this.saveQueueTickets(tickets);
      this.syncTicketToMasterLogs(ticket);

      storageService.addAuditLog(
        'REGRIND',
        `Ticket Reopened: ${ticket.jobCode} (${ticket.partName}) reopened. Reason: ${effectiveReason}`,
        `เปิดงานซ่อมใหม่: ใบงาน ${ticket.jobCode} (${ticket.partName}) ถูกเปิดใช้งานอีกครั้ง (เหตุผล: ${effectiveReason})`,
        ticket.lineId
      );

      this.notify();

      return {
        success: true,
        message: isEn
          ? `🔄 Reopened ticket ${ticket.jobCode} back to IN_PROCESS.`
          : `🔄 เปิดงานซ่อม ${ticket.jobCode} กลับมาสถานะกำลังดำเนินการ (In-Process) เรียบร้อยแล้ว`
      };
    } catch (err) {
      console.error('reopenTicket error:', err);
      return { success: false, message: isEn ? 'Failed to reopen work ticket' : 'เกิดข้อผิดพลาดในการเปิดงานซ่อมใหม่' };
    }
  }

  // 3.2 Quick Status: Mark Grinding Done
  public markTicketAsReady(ticketId: string, technicianName?: string): { success: boolean; message: string } {
    const isEn = this.isEnglishMode();
    const tickets = this.getQueueTickets();
    const idx = tickets.findIndex(t => t.id === ticketId);
    if (idx === -1) return { success: false, message: 'Ticket not found' };

    const ticket = tickets[idx];
    ticket.status = 'READY';
    ticket.isScrapped = false;
    ticket.updatedAt = new Date().toISOString();
    if (!ticket.completedDate) ticket.completedDate = new Date().toISOString();
    if (technicianName) ticket.assignedTechnician = technicianName;
    ticket.remarks = `${ticket.remarks ? ticket.remarks + ' | ' : ''}${isEn ? 'Grinding done, ready for QC' : 'เจียรเสร็จแล้ว พร้อมใช้งาน'}`;

    this.saveQueueTickets(tickets);
    this.syncTicketToMasterLogs(ticket);

    storageService.addAuditLog(
      'REGRIND',
      `Grinding Ready: Ticket ${ticket.jobCode} (${ticket.partName}) grinding completed (READY).`,
      `เจียรเสร็จแล้ว: ใบงาน ${ticket.jobCode} (${ticket.partName}) ลับคมเสร็จพร้อมใช้งาน (READY)`,
      ticket.lineId
    );

    return {
      success: true,
      message: isEn
        ? `🛠️ Marked ${ticket.jobCode} (${ticket.partName}) as Grinding Done / READY.`
        : `🛠️ บันทึกสถานะ "เจียรเสร็จแล้ว" สำหรับ ${ticket.jobCode} (${ticket.partName}) เรียบร้อยแล้ว`
    };
  }

  // 3.3 Quick Status: Mark Postponed
  public markTicketAsPostponed(ticketId: string, newDateStr?: string, reason?: string): { success: boolean; message: string } {
    const isEn = this.isEnglishMode();
    const tickets = this.getQueueTickets();
    const idx = tickets.findIndex(t => t.id === ticketId);
    if (idx === -1) return { success: false, message: 'Ticket not found' };

    const ticket = tickets[idx];
    if (!ticket.shiftedFromDate) {
      ticket.shiftedFromDate = ticket.scheduledDate || new Date().toISOString().slice(0, 10);
    }
    ticket.status = 'POSTPONED';
    ticket.shiftedCount = (ticket.shiftedCount || 0) + 1;
    if (newDateStr) ticket.scheduledDate = newDateStr;
    ticket.updatedAt = new Date().toISOString();
    ticket.remarks = `${ticket.remarks ? ticket.remarks + ' | ' : ''}${
      isEn
        ? `Postponed${newDateStr ? ` to ${newDateStr}` : ''}${reason ? ` (${reason})` : ''}`
        : `เลื่อนกำหนดการ${newDateStr ? ` เป็น ${newDateStr}` : ''}${reason ? ` (${reason})` : ''}`
    }`;

    this.saveQueueTickets(tickets);
    this.syncTicketToMasterLogs(ticket);

    storageService.addAuditLog(
      'REGRIND',
      `Ticket Postponed: ${ticket.jobCode} (${ticket.partName}) shifted/postponed${newDateStr ? ` to ${newDateStr}` : ''}.`,
      `เลื่อนคิวงาน: ใบงาน ${ticket.jobCode} (${ticket.partName}) ถูกเลื่อนกำหนดการ${newDateStr ? ` เป็น ${newDateStr}` : ''}`,
      ticket.lineId
    );

    return {
      success: true,
      message: isEn
        ? `🟡 Postponed ticket ${ticket.jobCode} (${ticket.partName}).`
        : `🟡 เลื่อนคิวงาน ${ticket.jobCode} (${ticket.partName}) เรียบร้อยแล้ว`
    };
  }

  // 3.4 Quick Status: Mark Cancelled
  public markTicketAsCancelled(ticketId: string, reason?: string): { success: boolean; message: string } {
    const isEn = this.isEnglishMode();
    const tickets = this.getQueueTickets();
    const idx = tickets.findIndex(t => t.id === ticketId);
    if (idx === -1) return { success: false, message: 'Ticket not found' };

    const ticket = tickets[idx];
    ticket.status = 'CANCELLED';
    ticket.isScrapped = true;
    ticket.updatedAt = new Date().toISOString();
    ticket.remarks = `${ticket.remarks ? ticket.remarks + ' | ' : ''}${isEn ? `Cancelled${reason ? ` (${reason})` : ''}` : `ยกเลิกงาน${reason ? ` (${reason})` : ''}`}`;

    this.saveQueueTickets(tickets);
    this.syncTicketToMasterLogs(ticket);

    storageService.addAuditLog(
      'REGRIND',
      `Ticket Cancelled: ${ticket.jobCode} (${ticket.partName}) cancelled. Reason: ${reason || 'User cancelled'}.`,
      `ยกเลิกงาน: ใบงาน ${ticket.jobCode} (${ticket.partName}) ถูกยกเลิก`,
      ticket.lineId
    );

    return {
      success: true,
      message: isEn
        ? `🚫 Cancelled ticket ${ticket.jobCode} (${ticket.partName}).`
        : `🚫 ยกเลิกใบงาน ${ticket.jobCode} (${ticket.partName}) เรียบร้อยแล้ว`
    };
  }

  // 4. Direct Scrap Action
  public scrapItem(
    ticketId: string,
    reasonCode: DefectReasonCode,
    customReason: string,
    technicianName: string
  ): { success: boolean; message: string; prNumber: string } {
    const isEn = this.isEnglishMode();
    const tickets = this.getQueueTickets();
    const idx = tickets.findIndex(t => t.id === ticketId);
    if (idx === -1) return { success: false, message: 'Ticket not found', prNumber: '' };

    const ticket = tickets[idx];
    const master = this.findMasterByPartName(ticket.partCode || '') || this.findMasterByPartName(ticket.partName || '');
    const qty = Math.max(1, ticket.quantity || 1);
    const unitPriceThb = ticket.newPartPricePerUnit ?? master?.unitPriceThb ?? 0;
    const scrapVal = CostSavingCalculationService.evaluateScrapCostValuation({
      unitNewPriceThb: unitPriceThb,
      unitNewPriceUsd: ticket.newPartPriceUsd ?? 0,
      quantity: qty,
      nominalLengthMm: ticket.nominalLengthMm ?? master?.nominalLengthMm ?? 0,
      minAllowedLengthMm: ticket.minAllowedLengthMm ?? master?.minAllowedLengthMm ?? 0,
      previousLengthMm: ticket.previousLengthMm ?? 0,
      regrindCountBefore: ticket.regrindCountBefore ?? 0,
      maxRegrindAllowed: ticket.maxRegrindAllowed ?? master?.maxRegrindCount ?? 0,
      isNonRegrindable: master ? (!master.regrindAllowed || master.disposeAfterOneUse) : false,
      defectReason: reasonCode
    });

    ticket.status = 'SCRAP';
    ticket.isScrapped = true;
    ticket.defectReason = reasonCode;
    ticket.scrapReason = customReason || 'Scrapped by technician decision';
    ticket.assignedTechnician = technicianName || ticket.assignedTechnician;
    ticket.completedDate = new Date().toISOString();
    ticket.updatedAt = new Date().toISOString();
    ticket.laborHours = 0;
    ticket.sparePartsCost = 0;
    ticket.totalTrueCost = 0;
    ticket.netSavingTHB = 0;
    ticket.netSavingPct = 0;
    ticket.newPartPricePerUnit = unitPriceThb;
    ticket.newPartPriceTotal = scrapVal.replacementCostThb;
    ticket.replacementCostThb = scrapVal.replacementCostThb;
    ticket.prematureScrapLossThb = scrapVal.prematureScrapLossThb;
    ticket.scrapClassification = scrapVal.scrapClassification;
    ticket.remainingLifePctBeforeScrap = scrapVal.remainingLifePctBeforeScrap;

    const prItem = this.createPurchasingRequisition({
      partName: ticket.partName,
      partCode: ticket.partCode,
      quantity: qty,
      workTicketId: ticket.id,
      lineId: ticket.lineId,
      requestedBy: technicianName,
      reason: 'SCRAPPED_TOOLING_REPLACEMENT'
    });

    ticket.purchasingAlertSent = true;
    ticket.purchasingPrNumber = prItem.prNumber;
    this.saveQueueTickets(tickets);
    this.syncTicketToMasterLogs(ticket);

    const now = new Date();
    this.incrementDailyMatrixCount(now.getFullYear(), now.getMonth() + 1, 'DEFECT_SCRAP', ticket.partName, now.getDate(), 1);

    storageService.addAuditLog(
      'REGRIND',
      `Manual Scrap: ${ticket.partName} (${ticket.jobCode}) Reason: ${customReason}. PR ${prItem.prNumber} generated`,
      `บันทึกตัดทิ้ง/หมดสเปค: ${ticket.partName} (${ticket.jobCode}) สาเหตุ: ${customReason} สร้างใบขอสั่งซื้อ PR ${prItem.prNumber}`,
      ticket.lineId
    );

    return {
      success: true,
      message: isEn
        ? `Marked ${ticket.partName} as SCRAP and issued purchase requisition ${prItem.prNumber}.`
        : `บันทึกตัดทิ้ง (Scrap) ${ticket.partName} เรียบร้อยแล้ว พร้อมส่งใบแจ้งจัดซื้อ ${prItem.prNumber}`,
      prNumber: prItem.prNumber
    };
  }

  // 4. Auto-Queue Receiver from 2D Die Layout / Part Replacement
  public receiveFromDieLayout(params: {
    lineId: ProductionLineId;
    partName: string;
    partCode: string;
    stageName?: string;
    positionId?: string;
    removedPartRegrindCount?: number;
    defectReason?: DefectReasonCode;
    notes?: string;
    technicianName?: string;
  }): RegrindWorkTicket {
    const tickets = this.getQueueTickets();
    const master = this.findMasterByPartName(params.partName) || this.findMasterByPartName(params.partCode);

    const year = new Date().getFullYear();
    let maxNum = 0;
    tickets.forEach(t => {
      const match = t.id?.match(/RGD-\d{4}-(\d+)/);
      if (match) {
        const n = parseInt(match[1], 10);
        if (n > maxNum) maxNum = n;
      }
    });
    const nextNum = Math.max(tickets.length + 1, maxNum + 1);
    let newId = `RGD-${year}-${String(nextNum).padStart(4, '0')}`;
    if (tickets.some(t => t.id === newId)) {
      newId = `RGD-${year}-${String(nextNum).padStart(4, '0')}-${Date.now().toString().slice(-4)}`;
    }
    const jobCode = `JOB-RGD-${year}-${String(nextNum).padStart(3, '0')}`;
    const qrCode = `QR-${params.lineId}-${params.positionId || 'P'}-${Date.now().toString().slice(-4)}`;

    const nominal = master?.nominalLengthMm ?? 70.00;
    const minLimit = master?.minAllowedLengthMm ?? 65.00;
    const grindEst = master?.grindingAmountPerTimeMm ?? 0.25;
    const regrindBefore = params.removedPartRegrindCount ?? 0;
    const prevLength = Number(Math.max(minLimit, nominal - (regrindBefore * grindEst)).toFixed(3));
    const afterLength = Number((prevLength - grindEst).toFixed(3));

    const newTicket: RegrindWorkTicket = {
      id: newId,
      jobCode,
      qrCode,
      partName: master?.partName || params.partName,
      partCode: master?.partCode || params.partCode,
      lineId: params.lineId,
      stageName: params.stageName || 'Stage 1: Punching',
      positionId: params.positionId || 'P-01',
      picCategory: master?.picCategory || 'burring_7',
      status: 'PENDING',
      urgency: 'HIGH',
      source: 'AUTO_FROM_DIE_LAYOUT',
      receivedDate: new Date().toISOString(),
      receivedBy: params.technicianName || 'Die Line Operator',
      defectReason: params.defectReason || 'NORMAL_WEAR',
      defectNotes: params.notes || (this.isEnglishMode() ? 'Auto-queued for regrinding from 2D Die Layout' : 'ส่งเข้าคิวเจียรลับคมอัตโนมัติจากหน้าจอ 2D Die Layout'),
      nominalLengthMm: nominal,
      minAllowedLengthMm: minLimit,
      previousLengthMm: prevLength,
      grindDepthMm: grindEst,
      lengthAfterGrindMm: afterLength,
      shimAddedMm: grindEst,
      surfaceRoughnessRa: 0.12,
      hardnessHrc: 63,
      regrindCountBefore: regrindBefore,
      regrindCountAfter: regrindBefore + 1,
      maxRegrindAllowed: master?.maxRegrindCount ?? 4,
      isScrapped: false,
      remarks: this.isEnglishMode()
        ? `Auto-received from 2D Layout (${params.lineId} - ${params.positionId})`
        : `รับอัตโนมัติจากหน้า 2D Layout (${params.lineId} - ${params.positionId})`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    tickets.unshift(newTicket);
    this.saveQueueTickets(tickets);

    storageService.addAuditLog(
      'REGRIND',
      `Auto-Queue Integration: Received ${newTicket.partName} (${newTicket.positionId}) from Line ${params.lineId} into Regrind Queue`,
      `ระบบรับเข้าอัตโนมัติ: รับชิ้นส่วน ${newTicket.partName} (${newTicket.positionId}) จากไลน์ ${params.lineId} เข้าสู่คิวรอเจียร`,
      params.lineId
    );

    return newTicket;
  }

  // 5. Manual Ticket Creation
  public createManualTicket(data: Partial<RegrindWorkTicket>): RegrindWorkTicket {
    const isEn = this.isEnglishMode();
    const tickets = this.getQueueTickets();
    const master = this.findMasterByPartName(data.partName || '') || this.findMasterByPartName(data.partCode || '');

    const year = new Date().getFullYear();
    let maxNum = 0;
    tickets.forEach(t => {
      const idMatch = t.id?.match(/RGD-\d{4}-(\d+)/);
      if (idMatch) {
        const n = parseInt(idMatch[1], 10);
        if (n > maxNum) maxNum = n;
      }
      const jcMatch = t.jobCode?.match(/JOB-RGD-\d{4}-(\d+)/);
      if (jcMatch) {
        const n = parseInt(jcMatch[1], 10);
        if (n > maxNum) maxNum = n;
      }
    });
    const nextNum = Math.max(tickets.length + 1, maxNum + 1);
    let newId = `RGD-${year}-${String(nextNum).padStart(4, '0')}`;
    if (tickets.some(t => t.id === newId)) {
      newId = `RGD-${year}-${String(nextNum).padStart(4, '0')}-${Date.now().toString().slice(-4)}`;
    }
    let jobCode = `JOB-RGD-${year}-${String(nextNum).padStart(3, '0')}`;
    if (tickets.some(t => t.jobCode === jobCode)) {
      jobCode = `JOB-RGD-${year}-${String(nextNum + 1).padStart(3, '0')}-${Date.now().toString().slice(-3)}`;
    }
    const qrCode = data.qrCode || `QR-${data.lineId || 'E1'}-${Date.now().toString().slice(-4)}`;

    const nominal = data.nominalLengthMm ?? master?.nominalLengthMm ?? 70.00;
    const minLimit = data.minAllowedLengthMm ?? master?.minAllowedLengthMm ?? 65.00;
    const grindEst = data.grindDepthMm ?? master?.grindingAmountPerTimeMm ?? 0.25;
    const prevLen = data.previousLengthMm ?? nominal;
    const afterLen = data.lengthAfterGrindMm ?? Number((prevLen - grindEst).toFixed(3));
    const regrindBefore = data.regrindCountBefore ?? 0;

    const initialStatus = data.status || 'PENDING';
    const isInitialScrap = Boolean(data.isScrapped || initialStatus === 'SCRAP' || initialStatus === 'CANCELLED');

    const newTicket: RegrindWorkTicket = {
      id: newId,
      jobCode,
      qrCode,
      partName: master?.partName || data.partName || 'Tooling Part',
      partCode: master?.partCode || data.partCode || 'TOOL-CUSTOM',
      lineId: data.lineId || 'E1',
      dieCode: data.dieCode || data.finDie,
      finDie: data.finDie || data.dieCode,
      stageName: data.stageName || 'Tooling Room',
      positionId: data.positionId || 'SHOP-01',
      picCategory: master?.picCategory || data.picCategory || 'burring_7',
      status: initialStatus,
      urgency: data.urgency || 'NORMAL',
      source: 'MANUAL_ENTRY',
      receivedDate: new Date().toISOString(),
      receivedBy: data.receivedBy || 'Tooling Tech',
      defectReason: data.defectReason || 'NORMAL_WEAR',
      defectNotes: data.defectNotes || (isEn ? 'Manual walk-in regrind work order' : 'บันทึกเปิดงานเจียรลับคมด้วยตนเอง (Manual Walk-in)'),
      nominalLengthMm: nominal,
      minAllowedLengthMm: minLimit,
      previousLengthMm: prevLen,
      grindDepthMm: grindEst,
      lengthAfterGrindMm: afterLen,
      shimAddedMm: data.shimAddedMm ?? grindEst,
      surfaceRoughnessRa: 0.12,
      hardnessHrc: 63,
      regrindCountBefore: regrindBefore,
      regrindCountAfter: data.regrindCountAfter ?? (regrindBefore + 1),
      maxRegrindAllowed: data.maxRegrindAllowed ?? master?.maxRegrindCount ?? 4,
      isScrapped: isInitialScrap,
      isEmergency: isInitialScrap ? false : Boolean(data.isEmergency || data.urgency === 'EMERGENCY'),
      scheduledDate: data.scheduledDate || (data.targetCompletionDate ? data.targetCompletionDate.slice(0, 10) : new Date().toISOString().slice(0, 10)),
      assignedTechnician: data.assignedTechnician || 'Thanakorn Phonpayung',
      remarks: data.remarks || 'Manual ticket created',
      targetCompletionDate: data.targetCompletionDate || (data.scheduledDate ? `${data.scheduledDate}T17:00:00.000Z` : new Date(Date.now() + 24 * 3600 * 1000).toISOString()),
      quantity: data.quantity || 1,
      isDelayed: false,
      laborHours: isInitialScrap ? 0 : (data.laborHours !== undefined ? data.laborHours : 1.0),
      sparePartsUsed: isInitialScrap ? '' : (data.sparePartsUsed || ''),
      sparePartsCost: isInitialScrap ? 0 : (data.sparePartsCost !== undefined ? data.sparePartsCost : 0),
      newPartPricePerUnit: data.newPartPricePerUnit,
      newPartPriceTotal: data.newPartPriceTotal,
      newPartPriceUsd: data.newPartPriceUsd,
      totalTrueCost: isInitialScrap ? 0 : data.totalTrueCost,
      netSavingTHB: isInitialScrap ? 0 : data.netSavingTHB,
      netSavingPct: isInitialScrap ? 0 : data.netSavingPct,
      replacementCostThb: data.replacementCostThb,
      prematureScrapLossThb: data.prematureScrapLossThb,
      scrapClassification: data.scrapClassification,
      remainingLifePctBeforeScrap: data.remainingLifePctBeforeScrap,
      shotLifeMillion: data.shotLifeMillion,
      supplier: data.supplier,
      costProfileId: isInitialScrap ? undefined : data.costProfileId,
      costProfileName: isInitialScrap ? undefined : data.costProfileName,
      costOverrides: isInitialScrap ? undefined : data.costOverrides,
      costBreakdownSnapshot: isInitialScrap ? undefined : data.costBreakdownSnapshot,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    const activeCount = tickets.filter(t => t.status === 'PENDING' || t.status === 'IN_PROCESS' || t.status === 'PAUSED').length;
    newTicket.queueOrder = isInitialScrap ? 0 : activeCount + 1;
    newTicket.sequenceInDate = tickets.filter(t => t.scheduledDate === newTicket.scheduledDate).length + 1;

    tickets.push(newTicket);
    this.saveQueueTickets(tickets);
    this.syncTicketToMasterLogs(newTicket);

    // If flagged as emergency, immediately promote to #1 and shift subsequent jobs down while preserving their sequence order
    if (newTicket.isEmergency || newTicket.urgency === 'EMERGENCY') {
      this.markTicketAsEmergency(newTicket.id, {
        preemptActiveJob: Boolean((data as any).preemptActiveJob),
        shiftHours: 2,
        reason: data.defectNotes || data.remarks || (isEn ? 'Urgent queue insertion' : 'งานด่วนแทรกคิว')
      });
    }

    storageService.addAuditLog(
      'REGRIND',
      `Manual Work Order created: ${newTicket.partName} (${newTicket.jobCode}) on Line ${newTicket.lineId}`,
      `เปิดใบงานเจียรลับคมใหม่: ${newTicket.partName} (${newTicket.jobCode}) สำหรับไลน์ ${newTicket.lineId}`,
      newTicket.lineId
    );

    return newTicket;
  }

  // --- Midnight Auto-Rollover Logic (Module 2 Requirement) ---
  public executeMidnightAutoRollover(): { rolledOverCount: number; message: string } {
    const isEn = this.isEnglishMode();
    const tickets = this.getQueueTickets();
    const now = new Date();
    const todayStr = now.toISOString().split('T')[0];
    const todayDay = now.getDate();
    const currentMonth = now.getMonth() + 1;
    const currentYear = now.getFullYear();

    let rolledOverCount = 0;

    const updatedTickets = tickets.map(ticket => {
      // If job is not READY and not SCRAP
      if (ticket.status !== 'READY' && ticket.status !== 'SCRAP') {
        const targetDate = ticket.targetCompletionDate ? new Date(ticket.targetCompletionDate) : new Date(ticket.createdAt);
        // If target date is before today or overdue
        if (targetDate < now) {
          rolledOverCount++;
          const updatedRemarks = ticket.remarks ? (ticket.remarks.includes('[Delayed]') ? ticket.remarks : `[Delayed] ${ticket.remarks}`) : '[Delayed] Auto-Rolled Over';
          
          // Move quantity in matrix if matrix data exists
          const oldDay = targetDate.getDate();
          if (oldDay !== todayDay) {
            this.updateMatrixCell(currentYear, currentMonth, 'REPAIR', ticket.partName, oldDay, 0);
            this.incrementDailyMatrixCount(currentYear, currentMonth, 'REPAIR', ticket.partName, todayDay, ticket.quantity || 1);
          }

          return {
            ...ticket,
            targetCompletionDate: `${todayStr}T17:00:00.000Z`,
            isDelayed: true,
            remarks: updatedRemarks,
            defectNotes: ticket.defectNotes ? (ticket.defectNotes.includes('[Delayed]') ? ticket.defectNotes : `[Delayed] ${ticket.defectNotes}`) : '[Delayed] Midnight Auto-Rollover',
            updatedAt: new Date().toISOString()
          };
        }
      }
      return ticket;
    });

    if (rolledOverCount > 0) {
      this.saveQueueTickets(updatedTickets);
      this.syncAllQueueTicketsToMasterLogs(updatedTickets);
      storageService.addAuditLog(
        'REGRIND',
        `Midnight Auto-Rollover Executed: ${rolledOverCount} pending/in-process jobs updated to today with [Delayed] status tag`,
        `ระบบทำงาน Auto-Rollover เที่ยงคืนสำเร็จ: ปรับปรุง ${rolledOverCount} ใบงานค้างเป็นวันที่ปัจจุบันพร้อมติดป้าย [Delayed]`,
        'E1'
      );
    }

    return {
      rolledOverCount,
      message: rolledOverCount > 0
        ? (isEn
            ? `⚡ Midnight Auto-Rollover complete: shifted ${rolledOverCount} overdue job(s) to today (${todayStr}) with [Delayed] tag.`
            : `⚡ ระบบ Auto-Rollover เที่ยงคืนทำงานสำเร็จ: ย้ายใบงานค้าง (${rolledOverCount} รายการ) มาเป็นวันที่ปัจจุบัน (${todayStr}) พร้อมติดแท็ก [Delayed] เรียบร้อยแล้ว`)
        : (isEn
            ? '✅ No overdue jobs found. Queue schedule is up to date.'
            : `✅ ไม่พบใบงานค้างเกินกำหนด ข้อมูลคิวปัจจุบันอัปเดตตรงตามวันที่ปัจจุบันเรียบร้อยแล้ว`)
    };
  }

  // --- Create Ticket From Matrix Modal (Module 1 Requirement) ---
  public createTicketFromMatrix(params: {
    partName: string;
    day: number;
    month: number;
    year: number;
    quantity: number;
    targetCompletionDate: string;
    note: string;
    technicianName?: string;
  }): RegrindWorkTicket {
    const master = this.findMasterByPartName(params.partName);
    const ticket = this.createManualTicket({
      partName: master?.partName || params.partName,
      partCode: master?.partCode || 'TOOL-MTRX',
      quantity: params.quantity || 1,
      targetCompletionDate: params.targetCompletionDate || `${params.year}-${String(params.month).padStart(2, '0')}-${String(params.day).padStart(2, '0')}T17:00:00`,
      remarks: params.note || 'Created from Planning Board Matrix',
      defectNotes: params.note || (this.isEnglishMode() ? 'Daily regrind job' : 'งานเจียรลับคมประจำวัน'),
      receivedBy: params.technicianName || 'Planning Engineer'
    });

    // Update Matrix cell
    this.incrementDailyMatrixCount(params.year, params.month, 'REPAIR', ticket.partName, params.day, params.quantity || 1);
    return ticket;
  }

  // --- Spare Stock Auto Adjustment ---
  private adjustSpareStockInWarehouse(partCode: string, qtyDelta: number) {
    try {
      const stocks = storageService.getSpareStocks();
      const item = stocks.find(s => s.partCode === partCode || s.partCode.includes(partCode) || partCode.includes(s.partCode));
      if (item) {
        item.currentStockQty += qtyDelta;
        safeStorage.setItem('fin_press_spare_stocks', JSON.stringify(stocks));
      }
    } catch (e) {
      console.warn('Could not auto-adjust warehouse stock:', e);
    }
  }

  // --- Purchasing Requisitions ---
  public getPurchasingRequisitions(): PurchasingRequisitionItem[] {
    try {
      const raw = safeStorage.getItem(STORAGE_KEYS.PURCHASING_REQS);
      return raw ? JSON.parse(raw) : INITIAL_PURCHASING_REQUISITIONS;
    } catch {
      return INITIAL_PURCHASING_REQUISITIONS;
    }
  }

  public createPurchasingRequisition(params: {
    partName: string;
    partCode: string;
    quantity: number;
    workTicketId: string;
    lineId: ProductionLineId;
    requestedBy: string;
    reason: 'SCRAPPED_TOOLING_REPLACEMENT' | 'SAFETY_STOCK_DEPLETED';
  }): PurchasingRequisitionItem {
    const list = this.getPurchasingRequisitions();
    const master = this.findMasterByPartName(params.partName) || this.findMasterByPartName(params.partCode);
    const unitPrice = master?.unitPriceThb || 3500;

    const prNumber = `PR-${new Date().getFullYear()}-${String(list.length + 195).padStart(4, '0')}`;
    const newItem: PurchasingRequisitionItem = {
      id: `PR-ITEM-${Date.now()}`,
      prNumber,
      partName: params.partName,
      partCode: params.partCode,
      quantityRequested: params.quantity || 10,
      reason: params.reason,
      workTicketId: params.workTicketId,
      lineId: params.lineId,
      estimatedCostThb: unitPrice * (params.quantity || 10),
      requestedBy: params.requestedBy,
      requestedAt: new Date().toISOString(),
      status: 'PENDING_APPROVAL',
      urgency: 'HIGH'
    };

    list.unshift(newItem);
    safeStorage.setItem(STORAGE_KEYS.PURCHASING_REQS, JSON.stringify(list));
    this.notify();
    return newItem;
  }

  // --- 31-Day Calendar Matrix Storage ---
  public getMonthlyMatrix(
    year: number = new Date().getFullYear(),
    month: number = new Date().getMonth() + 1
  ): MonthlyCalendarMatrix {
    try {
      const raw = safeStorage.getItem(STORAGE_KEYS.MATRICES);
      const matrixMap: Record<string, MonthlyCalendarMatrix> = raw ? JSON.parse(raw) : {};
      const targetYear = year || new Date().getFullYear();
      const targetMonth = month || (new Date().getMonth() + 1);
      const key = `${targetYear}-${targetMonth}`;

      if (matrixMap[key]) {
        return matrixMap[key];
      }

      // Generate matrix for requested month & year with all masters
      const masters = this.getToolingMasters();
      const repairRows = masters.map(m => ({
        partName: m.partName,
        partCode: m.partCode,
        picCategory: m.picCategory,
        category: 'REPAIR' as const,
        dailyCounts: {} as Record<number, number>,
        total: 0
      }));

      const defectRows = masters.slice(0, 7).map(m => ({
        partName: m.partName,
        partCode: m.partCode,
        picCategory: m.picCategory,
        category: 'DEFECT_SCRAP' as const,
        dailyCounts: {} as Record<number, number>,
        total: 0
      }));

      // Copy template sample data if initial 2026/1 template
      if (targetYear === 2026 && targetMonth === 1 && INITIAL_JANUARY_2026_MATRIX) {
        INITIAL_JANUARY_2026_MATRIX.repairRows.forEach(tmpl => {
          const found = repairRows.find(r => r.partCode === tmpl.partCode || r.partName === tmpl.partName);
          if (found) {
            found.dailyCounts = { ...tmpl.dailyCounts };
            found.total = tmpl.total;
          }
        });
        INITIAL_JANUARY_2026_MATRIX.defectRows.forEach(tmpl => {
          const found = defectRows.find(r => r.partCode === tmpl.partCode || r.partName === tmpl.partName);
          if (found) {
            found.dailyCounts = { ...tmpl.dailyCounts };
            found.total = tmpl.total;
          }
        });
      } else {
        // Fall back to sample template counts if month is empty so graphs are rich
        INITIAL_JANUARY_2026_MATRIX.repairRows.forEach(tmpl => {
          const found = repairRows.find(r => r.partCode === tmpl.partCode || r.partName === tmpl.partName);
          if (found) {
            found.dailyCounts = { ...tmpl.dailyCounts };
            found.total = tmpl.total;
          }
        });
        INITIAL_JANUARY_2026_MATRIX.defectRows.forEach(tmpl => {
          const found = defectRows.find(r => r.partCode === tmpl.partCode || r.partName === tmpl.partName);
          if (found) {
            found.dailyCounts = { ...tmpl.dailyCounts };
            found.total = tmpl.total;
          }
        });
      }

      // Dynamically aggregate actual regrind records from storageService
      const records = storageService.getRegrindRecords();
      records.forEach(r => {
        const rDateStr = r.regrindDate || (r.timestamp ? r.timestamp.substring(0, 10) : '');
        if (!rDateStr) return;
        const [rY, rM, rD] = rDateStr.split('-').map(Number);
        if (rY === targetYear && rM === targetMonth && rD >= 1 && rD <= 31) {
          const targetRows = r.status === 'SCRAP' ? defectRows : repairRows;
          const foundRow = targetRows.find(row => row.partCode === r.partCode || row.partName === r.partName);
          if (foundRow) {
            foundRow.dailyCounts[rD] = (foundRow.dailyCounts[rD] || 0) + 1;
            foundRow.total = Object.values(foundRow.dailyCounts).reduce((a, b) => a + b, 0);
          }
        }
      });

      const monthNames = ['', 'JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];
      const grandTotalRepair = repairRows.reduce((sum, r) => sum + r.total, 0);
      const grandTotalDefect = defectRows.reduce((sum, r) => sum + r.total, 0);

      const generatedMatrix: MonthlyCalendarMatrix = {
        year: targetYear,
        month: targetMonth,
        monthLabelEn: `${monthNames[targetMonth] || 'MONTH'} ${targetYear}`,
        repairRows,
        defectRows,
        grandTotalRepair,
        grandTotalDefect
      };

      matrixMap[key] = generatedMatrix;
      safeStorage.setItem(STORAGE_KEYS.MATRICES, JSON.stringify(matrixMap));
      return generatedMatrix;
    } catch {
      return INITIAL_JANUARY_2026_MATRIX;
    }
  }

  public saveMonthlyMatrix(matrix: MonthlyCalendarMatrix): void {
    try {
      const raw = safeStorage.getItem(STORAGE_KEYS.MATRICES);
      const matrixMap: Record<string, MonthlyCalendarMatrix> = raw ? JSON.parse(raw) : {};
      const key = `${matrix.year}-${matrix.month}`;
      matrixMap[key] = matrix;
      safeStorage.setItem(STORAGE_KEYS.MATRICES, JSON.stringify(matrixMap));
      this.notify();
    } catch (e) {
      console.warn('Failed to save monthly matrix:', e);
    }
  }

  public updateMatrixCell(
    year: number,
    month: number,
    category: 'REPAIR' | 'DEFECT_SCRAP',
    partName: string,
    day: number,
    count: number
  ): void {
    const matrix = this.getMonthlyMatrix(year, month);
    const rows = category === 'REPAIR' ? matrix.repairRows : matrix.defectRows;
    let row = rows.find(r => r.partName.toLowerCase() === partName.toLowerCase());

    if (!row) {
      // Auto-create missing row dynamically from Part Masters or fallback name
      const master = this.findMasterByPartName(partName);
      row = {
        partName: master?.partName || partName,
        partCode: master?.partCode || 'TOOL-MTRX',
        picCategory: master?.picCategory || 'burring_7',
        category,
        dailyCounts: {},
        total: 0
      };
      rows.push(row);
    }

    if (count > 0) {
      row.dailyCounts[day] = count;
    } else {
      delete row.dailyCounts[day];
    }
    row.total = Object.values(row.dailyCounts).reduce((a, b) => a + b, 0);

    if (category === 'REPAIR') {
      matrix.grandTotalRepair = matrix.repairRows.reduce((sum, r) => sum + r.total, 0);
    } else {
      matrix.grandTotalDefect = matrix.defectRows.reduce((sum, r) => sum + r.total, 0);
    }

    this.saveMonthlyMatrix(matrix);
  }

  public incrementDailyMatrixCount(
    year: number,
    month: number,
    category: 'REPAIR' | 'DEFECT_SCRAP',
    partName: string,
    day: number,
    incrementBy: number = 1
  ): void {
    const matrix = this.getMonthlyMatrix(year, month);
    const rows = category === 'REPAIR' ? matrix.repairRows : matrix.defectRows;
    let row = rows.find(r => r.partName.toLowerCase() === partName.toLowerCase());

    const current = row ? (row.dailyCounts[day] || 0) : 0;
    this.updateMatrixCell(year, month, category, partName, day, current + incrementBy);
  }
}

export const regrindService = new RegrindService();
