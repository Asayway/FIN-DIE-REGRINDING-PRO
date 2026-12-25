import { PartLifeStandard, PartMaster, ProductionLineId, RegrindMasterStandard } from '../types';
import { safeStorage } from './safeStorage';
import { CostSavingCalculationService } from './costSavingCalculationService';
import {
  extractNumericTokens,
  millionToShots,
  normalizePartLookupKey,
  resolveCanonicalAliasCode,
  resolveCanonicalPartSpecs
} from '../utils/partMasterUtils';

const SYNC_KEYS = {
  PART_MASTERS: 'fin_press_part_masters',
  LIFE_STANDARDS: 'fin_press_life_standards',
  REGRIND_STANDARDS: 'fin_press_regrind_standards',
  LINE_CONFIGS: 'fin_press_line_configs',
  SETTINGS: 'fin_press_settings',
  SPARE_STOCKS: 'fin_press_spare_stocks',
  POSITION_LOCKS: 'fin_press_position_locks',
  LINE_MONITORING: 'fin_press_line_monitoring',
  REGRINDS: 'fin_press_regrinds',
  QUEUE: 'fin_die_regrind_queue_v3',
  PART_COST_MASTERS: 'fin_die_part_cost_masters_v1',
  REGRIND_TRANSACTIONS: 'fin_die_regrind_transactions_v1'
} as const;

export const parseMaxRegrindCycles = (
  raw: string | number | undefined | null,
  isNonRegrindable: boolean
): number => {
  if (isNonRegrindable) return 0;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) {
    return Math.round(raw);
  }
  const tokens = extractNumericTokens(raw);
  if (tokens.length > 0) {
    return Math.round(Math.max(...tokens));
  }
  return 0;
};

export const normalizePartText = (val?: string | null): string =>
  String(val || '').trim().toUpperCase();

export const matchesPartIdentity = (
  recordCode: string | undefined | null,
  recordName: string | undefined | null,
  pm: PartMaster
): boolean => {
  const pmCode = normalizePartText(pm.partCode);
  const pmDrawing = normalizePartText((pm as any).drawingNumber);
  const pmName = normalizePartText(pm.partName);

  const recCode = normalizePartText(recordCode);
  const recName = normalizePartText(recordName);

  if (recCode && pmCode) {
    if (recCode === pmCode || recCode.endsWith(`-${pmCode}`)) return true;
  }
  if (recCode && pmDrawing) {
    if (recCode === pmDrawing || recCode.endsWith(`-${pmDrawing}`)) return true;
  }
  if (recName && pmName && recName === pmName) {
    return true;
  }

  const aliasCode = resolveCanonicalAliasCode(recordCode, recordName);
  if (aliasCode && (pmCode === aliasCode || pmDrawing === aliasCode)) {
    return true;
  }

  const recNameNorm = normalizePartLookupKey(recordName);
  const pmNameNorm = normalizePartLookupKey(pm.partName);
  if (recNameNorm && pmNameNorm && recNameNorm === pmNameNorm) {
    return true;
  }
  return false;
};

const readJsonArray = (key: string): any[] | null => {
  try {
    const raw = safeStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const getExchangeRateFromStorage = (): number => {
  try {
    const raw = safeStorage.getItem(SYNC_KEYS.SETTINGS);
    if (!raw) return 34.5;
    const parsed = JSON.parse(raw);
    const rate = Number(parsed?.usdExchangeRate);
    return Number.isFinite(rate) && rate > 0 ? rate : 34.5;
  } catch {
    return 34.5;
  }
};

export const sanitizePartMasterPrices = (part: PartMaster): PartMaster => {
  const synced: any = { ...part };
  const thbRaw = synced.purchasePriceThb ?? synced.unitPriceThb ?? synced.unitCostThb;
  const usdRaw = synced.purchasePriceUsd ?? synced.unitPriceUsd;
  const thb = thbRaw !== undefined && thbRaw !== '' && Number.isFinite(Number(thbRaw)) ? Number(thbRaw) : undefined;
  const usd = usdRaw !== undefined && usdRaw !== '' && Number.isFinite(Number(usdRaw)) ? Number(usdRaw) : undefined;

  if (thb !== undefined) {
    synced.purchasePriceThb = thb;
    synced.unitPriceThb = thb;
    synced.unitCostThb = thb;
  }
  if (usd !== undefined) {
    synced.purchasePriceUsd = usd;
    synced.unitPriceUsd = usd;
  }

  if (synced.newSpecMm !== undefined && synced.newSpecMm !== '' && Number.isFinite(Number(synced.newSpecMm))) {
    synced.newSpecMm = Number(synced.newSpecMm);
  }
  if (synced.scrapLimitMm !== undefined && synced.scrapLimitMm !== '' && Number.isFinite(Number(synced.scrapLimitMm))) {
    synced.scrapLimitMm = Number(synced.scrapLimitMm);
  }

  if (synced.regrindStandard && typeof synced.regrindStandard === 'object') {
    const perGrind = String(synced.regrindStandard.perGrindMm ?? '').trim();
    const isDispose = perGrind.toLowerCase().includes('dispose');
    const isDash = perGrind === '-' || String(synced.regrindStandard.totalGrindMm ?? '').trim() === '-';
    const isNonRegrind = isDispose || isDash;
    synced.maintenanceType = isNonRegrind ? 'DISPOSE' : 'REGRIND';
    synced.regrindStandard = {
      ...synced.regrindStandard,
      perGrindMm: perGrind || synced.regrindStandard.perGrindMm,
      totalGrindMm: isNonRegrind
        ? '-'
        : String(synced.regrindStandard.totalGrindMm ?? '').trim(),
      regrindCycles: isNonRegrind
        ? (isDispose ? 'Dispose' : '-')
        : synced.regrindStandard.regrindCycles
    };
  }

  if (synced.shotLifeCycle && typeof synced.shotLifeCycle === 'object') {
    const specNum = typeof synced.newSpecMm === 'number' ? synced.newSpecMm : undefined;
    const scrapNum = typeof synced.scrapLimitMm === 'number' ? synced.scrapLimitMm : undefined;
    if (specNum !== undefined) synced.shotLifeCycle.partsSpec = `${specNum.toFixed(2)} mm`;
    if (scrapNum !== undefined) synced.shotLifeCycle.lowerSpecScrapLimit = `${scrapNum.toFixed(2)} mm`;
  }

  return synced as PartMaster;
};

export interface SyncDownstreamOptions {
  skipLifeStandardsWrite?: boolean;
  skipRegrindStandardsWrite?: boolean;
  markUserModified?: boolean;
}

/**
 * Full closed-loop downstream sync whenever one or more Part Masters are updated.
 * Propagates specs, cycles, supplier, shot life, and prices across:
 * 1. LIFE_STANDARDS
 * 2. REGRIND_STANDARDS
 * 3. PART_COST_MASTERS
 * 4. QUEUE tickets (ALL statuses — active, ready, completed, scrap, cancelled)
 * 5. REGRINDS Master Logs (1:1 recalculated)
 * 6. REGRIND_TRANSACTIONS (Cost Saving history recalculated)
 * 7. SPARE_STOCKS, POSITION_LOCKS, LINE_MONITORING
 */
export const syncPartMastersDownstream = (
  updatedParts: PartMaster[],
  options: SyncDownstreamOptions = {}
): void => {
  if (!Array.isArray(updatedParts) || updatedParts.length === 0) return;

  const {
    skipLifeStandardsWrite = false,
    skipRegrindStandardsWrite = false,
    markUserModified = true
  } = options;

  const nowIso = new Date().toISOString();
  const exchangeRate = getExchangeRateFromStorage();
  const lineConfigs = readJsonArray(SYNC_KEYS.LINE_CONFIGS) || [];
  const lifeStds = readJsonArray(SYNC_KEYS.LIFE_STANDARDS) || [];
  const regrindStds = readJsonArray(SYNC_KEYS.REGRIND_STANDARDS) || [];

  const canonicalByPartCode = new Map<string, ReturnType<typeof resolveCanonicalPartSpecs>>();

  const findCanonicalForPart = (pm: PartMaster, lineId?: ProductionLineId) => {
    const lifeStd = lifeStds.find((l: any) =>
      matchesPartIdentity(l?.partCode || l?.configKey?.partCode || l?.id, l?.partName, pm)
    );
    const regrindStd = regrindStds.find((r: any) =>
      matchesPartIdentity(r?.partCode, r?.partName, pm)
    );
    return resolveCanonicalPartSpecs(pm, {
      lineId,
      lifeStd,
      regrindStd,
      lineConfigs,
      exchangeRate
    });
  };

  updatedParts.forEach(pm => {
    canonicalByPartCode.set(pm.partCode, findCanonicalForPart(pm));
  });

  // 1. Sync LIFE_STANDARDS
  if (!skipLifeStandardsWrite && lifeStds.length > 0) {
    let lifeChanged = false;
    updatedParts.forEach(pm => {
      const canonical = canonicalByPartCode.get(pm.partCode)!;
      const pmShot = (pm as any).shotLifeCycle;
      lifeStds.forEach((ls: any) => {
        if (!matchesPartIdentity(ls?.partCode || ls?.configKey?.partCode || ls?.id, ls?.partName, pm)) {
          return;
        }
        ls.partName = pm.partName;
        ls.stagePunchDie = pm.stageName || ls.stagePunchDie;
        ls.newSpecMm = canonical.nominalLengthMm;
        ls.scrapLimitMm = canonical.minAllowedLengthMm;
        ls.scrapLimit = `${canonical.minAllowedLengthMm}`;
        ls.regrindDepthPerTime = canonical.grindMinMm;
        ls.maxTotalGrindingLimit = canonical.totalGrindingAllowanceMm;
        if (pmShot) {
          ls.shotLifeStandards = {
            ...(ls.shotLifeStandards || {}),
            ...(pmShot.e1_pcm !== undefined ? { E1: millionToShots(pmShot.e1_pcm) } : {}),
            ...(pmShot.e2_gold !== undefined ? { E2: millionToShots(pmShot.e2_gold) } : {}),
            ...(pmShot.e3_1_pcm !== undefined ? { 'E3-1': millionToShots(pmShot.e3_1_pcm) } : {}),
            ...(pmShot.e3_2_gold !== undefined ? { 'E3-2': millionToShots(pmShot.e3_2_gold) } : {}),
            ...(pmShot.e3_3_gold !== undefined ? { 'E3-3': millionToShots(pmShot.e3_3_gold) } : {}),
            ...(pmShot.e4_bare !== undefined ? { E4: millionToShots(pmShot.e4_bare) } : {}),
            ...(pmShot.e5_bare !== undefined ? { E5: millionToShots(pmShot.e5_bare) } : {})
          };
          if (pmShot.e1_pcm !== undefined) {
            ls.lifeLimitShots = millionToShots(pmShot.e1_pcm);
          }
        }
        ls.regrindStandard = {
          ...(ls.regrindStandard || {}),
          oneTimeRegrindMm: canonical.disposeAfterOneUse
            ? 'Dispose of after 1 use'
            : canonical.perGrindLabel,
          totalRegrindMm: canonical.totalGrindingAllowanceMm,
          maxTotalGrindingLimit: canonical.totalGrindingAllowanceMm,
          regrindDepthPerTime: canonical.grindMinMm,
          maxRegrindCount: canonical.maxRegrindCount,
          disposeAfterUse: canonical.disposeAfterOneUse,
          regrindIntervalNote: canonical.note
        };
        if (canonical.note && canonical.note !== '-') {
          ls.notes = canonical.note;
        }
        if (markUserModified) ls.isUserModified = true;
        ls.updatedAt = nowIso;
        lifeChanged = true;
      });
    });
    if (lifeChanged) {
      safeStorage.setItem(SYNC_KEYS.LIFE_STANDARDS, JSON.stringify(lifeStds));
    }
  }

  // 2. Sync REGRIND_STANDARDS (all numeric & flag fields)
  if (!skipRegrindStandardsWrite && regrindStds.length > 0) {
    let regrindStdChanged = false;
    updatedParts.forEach(pm => {
      const canonical = canonicalByPartCode.get(pm.partCode)!;
      regrindStds.forEach((std: any) => {
        if (!matchesPartIdentity(std?.partCode, std?.partName, pm)) {
          return;
        }
        std.partName = pm.partName;
        std.stagePunchDie = pm.stageName || std.stagePunchDie;
        std.newSpecMm = canonical.nominalLengthMm;
        std.scrapLimitMm = canonical.minAllowedLengthMm;
        std.scrapLimit = `${canonical.minAllowedLengthMm}`;
        std.nominalLengthMm = canonical.nominalLengthMm;
        std.minAllowedLengthMm = canonical.minAllowedLengthMm;
        std.grindingAmountPerTimeMm = canonical.regrindAllowed ? canonical.grindMinMm : 0;
        std.grindMinMm = canonical.regrindAllowed ? canonical.grindMinMm : 0;
        std.grindMaxMm = canonical.regrindAllowed ? canonical.grindMaxMm : 0;
        std.totalGrindingAllowanceMm = canonical.regrindAllowed ? canonical.totalGrindingAllowanceMm : 0;
        std.maxRegrindCount = canonical.maxRegrindCount;
        std.regrindAllowed = canonical.regrindAllowed;
        std.disposeAfterOneUse = canonical.disposeAfterOneUse;
        std.regrindStandard = {
          ...(std.regrindStandard || {}),
          oneTimeRegrindMm: canonical.disposeAfterOneUse
            ? 'Dispose of after 1 use'
            : canonical.perGrindLabel,
          totalRegrindMm: canonical.regrindAllowed ? canonical.totalGrindingAllowanceMm.toFixed(2) : '-',
          maxRegrindCount: canonical.regrindCyclesLabel,
          regrindIntervalNote: canonical.note
        };
        if (markUserModified) std.isUserModified = true;
        regrindStdChanged = true;
      });
    });
    if (regrindStdChanged) {
      safeStorage.setItem(SYNC_KEYS.REGRIND_STANDARDS, JSON.stringify(regrindStds));
    }
  }

  // 3. Sync PART_COST_MASTERS (if stored)
  const costMasters = readJsonArray(SYNC_KEYS.PART_COST_MASTERS);
  if (costMasters && costMasters.length > 0) {
    let costMastersChanged = false;
    updatedParts.forEach(pm => {
      const canonical = canonicalByPartCode.get(pm.partCode)!;
      costMasters.forEach((cm: any) => {
        if (!matchesPartIdentity(cm?.partNo || cm?.drawingNo, cm?.partName, pm)) {
          return;
        }
        cm.partName = pm.partName;
        cm.stage = pm.stageName || cm.stage;
        cm.drawingNo = canonical.drawingNumber;
        cm.newPurchasePrice = canonical.purchasePriceThb;
        cm.purchasePriceUsd = canonical.purchasePriceUsd;
        cm.supplier = canonical.supplier;
        if (canonical.shotLifeMillion && canonical.shotLifeMillion > 0) {
          cm.expectedNewToolLife = Math.round(canonical.shotLifeMillion * 1_000_000);
        }
        cm.nominalLengthMm = canonical.nominalLengthMm;
        cm.minAllowedLengthMm = canonical.minAllowedLengthMm;
        cm.maxRegrindCount = canonical.maxRegrindCount;
        cm.disposeAfterOneUse = canonical.disposeAfterOneUse;
        costMastersChanged = true;
      });
    });
    if (costMastersChanged) {
      safeStorage.setItem(SYNC_KEYS.PART_COST_MASTERS, JSON.stringify(costMasters));
    }
  }

  // 4. Sync ALL QUEUE TICKETS (active, paused, postponed, ready, completed, scrap, cancelled)
  const queueTickets = readJsonArray(SYNC_KEYS.QUEUE);
  if (queueTickets && queueTickets.length > 0) {
    let queueChanged = false;
    queueTickets.forEach((ticket: any) => {
      const matchedPm = updatedParts.find(pm =>
        matchesPartIdentity(ticket?.partCode, ticket?.partName, pm)
      );
      if (!matchedPm) return;

      const canonical = findCanonicalForPart(matchedPm, ticket?.lineId);
      const qty = Math.max(1, Number(ticket.quantity) || 1);
      const newUnitThb = canonical.purchasePriceThb;
      const newUnitUsd = canonical.purchasePriceUsd;
      const newTotalThb = Number((newUnitThb * qty).toFixed(2));
      const isTicketScrap = Boolean(
        ticket.status === 'SCRAP' ||
        ticket.status === 'CANCELLED' ||
        ticket.isScrapped ||
        !canonical.regrindAllowed ||
        canonical.disposeAfterOneUse
      );

      ticket.partName = matchedPm.partName;
      ticket.nominalLengthMm = canonical.nominalLengthMm;
      ticket.minAllowedLengthMm = canonical.minAllowedLengthMm;
      ticket.maxRegrindAllowed = canonical.maxRegrindCount;
      ticket.supplier = canonical.supplier;
      if (canonical.shotLifeMillion !== undefined) {
        ticket.shotLifeMillion = canonical.shotLifeMillion;
      }
      ticket.newPartPricePerUnit = newUnitThb;
      ticket.newPartPriceUsd = newUnitUsd;
      ticket.newPartPriceTotal = newTotalThb;

      const cycleAfter = Number(ticket.regrindCountAfter ?? (Number(ticket.regrindCountBefore ?? 0) + 1));
      const afterLen = typeof ticket.lengthAfterGrindMm === 'number'
        ? ticket.lengthAfterGrindMm
        : (typeof ticket.previousLengthMm === 'number' && typeof ticket.grindDepthMm === 'number'
            ? Number((ticket.previousLengthMm - ticket.grindDepthMm).toFixed(3))
            : canonical.nominalLengthMm);
      const step = Number(ticket.grindDepthMm) > 0 ? Number(ticket.grindDepthMm) : (canonical.grindMinMm || 0.1);
      const isUnderMin = canonical.minAllowedLengthMm > 0 && Number(afterLen.toFixed(3)) < Number(canonical.minAllowedLengthMm.toFixed(3)) - 1e-4;
      const cycRem = Math.max(0, canonical.maxRegrindCount - cycleAfter);
      const dimRem = isUnderMin || canonical.minAllowedLengthMm <= 0
        ? 0
        : Math.floor((afterLen - canonical.minAllowedLengthMm) / Math.max(0.01, step) + 1e-6);
      ticket.remainingCycles = (isTicketScrap || isUnderMin) ? 0 : Math.max(0, Math.min(cycRem, dimRem));

      if (ticket.status === 'SCRAP' || ticket.status === 'CANCELLED' || ticket.isScrapped) {
        const scrapVal = CostSavingCalculationService.evaluateScrapCostValuation({
          unitNewPriceThb: newUnitThb,
          unitNewPriceUsd: newUnitUsd,
          quantity: qty,
          nominalLengthMm: canonical.nominalLengthMm,
          minAllowedLengthMm: canonical.minAllowedLengthMm,
          previousLengthMm: Number(ticket.previousLengthMm) || 0,
          regrindCountBefore: Number(ticket.regrindCountBefore) || 0,
          maxRegrindAllowed: canonical.maxRegrindCount,
          isNonRegrindable: !canonical.regrindAllowed || canonical.disposeAfterOneUse,
          defectReason: ticket.defectReason
        });
        ticket.totalTrueCost = 0;
        ticket.netSavingTHB = 0;
        ticket.netSavingPct = 0;
        ticket.replacementCostThb = scrapVal.replacementCostThb;
        ticket.prematureScrapLossThb = scrapVal.prematureScrapLossThb;
        ticket.scrapClassification = scrapVal.scrapClassification;
        ticket.remainingLifePctBeforeScrap = scrapVal.remainingLifePctBeforeScrap;
      } else {
        const fallbackLaborCost = Math.round(((Number(ticket.laborHours ?? 1) * 60) / 60) * 180);
        const trueCost = Number(
          ticket.totalTrueCost !== undefined ? ticket.totalTrueCost : (fallbackLaborCost + (Number(ticket.sparePartsCost) || 0))
        );
        const netSaving = newTotalThb > 0 ? Number((newTotalThb - trueCost).toFixed(2)) : 0;
        const savingPct = newTotalThb > 0 ? Number(((netSaving / newTotalThb) * 100).toFixed(2)) : 0;
        ticket.totalTrueCost = trueCost;
        ticket.netSavingTHB = netSaving;
        ticket.netSavingPct = savingPct;
      }

      ticket.updatedAt = nowIso;
      queueChanged = true;
    });

    if (queueChanged) {
      safeStorage.setItem(SYNC_KEYS.QUEUE, JSON.stringify(queueTickets));
    }
  }

  // 5. Sync REGRINDS Master Logs (ALL records recalculated)
  const regrindLogs = readJsonArray(SYNC_KEYS.REGRINDS);
  if (regrindLogs && regrindLogs.length > 0) {
    let logsChanged = false;
    regrindLogs.forEach((rec: any) => {
      const matchedPm = updatedParts.find(pm =>
        matchesPartIdentity(rec?.partCode || rec?.drawingNo, rec?.partName, pm)
      );
      if (!matchedPm) return;

      const canonical = findCanonicalForPart(matchedPm, rec?.lineId);
      const qty = Math.max(1, Number(rec.quantity) || 1);
      const newUnitThb = canonical.purchasePriceThb;
      const newTotalThb = Number((newUnitThb * qty).toFixed(2));
      const isRecScrap = Boolean(rec.status === 'SCRAP' || rec.status === 'CANCELLED' || rec.isScrapped);

      rec.partName = matchedPm.partName;
      rec.drawingNo = canonical.drawingNumber;
      rec.drawingNumber = canonical.drawingNumber;
      rec.newSpecMm = canonical.nominalLengthMm;
      rec.nominalLengthMm = canonical.nominalLengthMm;
      rec.scrapLimitMm = canonical.minAllowedLengthMm;
      rec.minAllowedLengthMm = canonical.minAllowedLengthMm;
      rec.maxAllowedCycles = canonical.maxRegrindCount;
      rec.maxRegrindAllowed = canonical.maxRegrindCount;
      rec.newPartPriceThb = newUnitThb;
      rec.newPartPriceTotal = newTotalThb;

      const curLen = typeof rec.currentLength === 'number' ? rec.currentLength : Number(rec.previousLength ?? canonical.nominalLengthMm);
      const step = Number(rec.actualGrindingRemovedMm ?? rec.mmRemovedThisCycle) > 0
        ? Number(rec.actualGrindingRemovedMm ?? rec.mmRemovedThisCycle)
        : (canonical.grindMinMm || 0.1);
      const cycAfter = Number(rec.regrindCountAfter ?? rec.regrindCycleCount ?? 1);
      const isUnderMin = canonical.minAllowedLengthMm > 0 && Number(curLen.toFixed(3)) < Number(canonical.minAllowedLengthMm.toFixed(3)) - 1e-4;
      const cycRem = Math.max(0, canonical.maxRegrindCount - cycAfter);
      const dimRem = isUnderMin || canonical.minAllowedLengthMm <= 0
        ? 0
        : Math.floor((curLen - canonical.minAllowedLengthMm) / Math.max(0.01, step) + 1e-6);
      rec.remainingRegrindCount = (isRecScrap || isUnderMin || !canonical.regrindAllowed)
        ? 0
        : Math.max(0, Math.min(cycRem, dimRem));

      if (isRecScrap) {
        const scrapVal = CostSavingCalculationService.evaluateScrapCostValuation({
          unitNewPriceThb: newUnitThb,
          unitNewPriceUsd: canonical.purchasePriceUsd,
          quantity: qty,
          nominalLengthMm: canonical.nominalLengthMm,
          minAllowedLengthMm: canonical.minAllowedLengthMm,
          previousLengthMm: Number(rec.previousLength) || 0,
          regrindCountBefore: Number(rec.regrindCountBefore) || 0,
          maxRegrindAllowed: canonical.maxRegrindCount,
          isNonRegrindable: !canonical.regrindAllowed || canonical.disposeAfterOneUse,
          defectReason: rec.defectReason
        });
        rec.totalTrueCost = 0;
        rec.netSavingThb = 0;
        rec.netSavingTHB = 0;
        rec.netSavingPct = 0;
        rec.savingPercent = '0%';
        rec.replacementCostThb = scrapVal.replacementCostThb;
        rec.prematureScrapLossThb = scrapVal.prematureScrapLossThb;
        rec.scrapClassification = scrapVal.scrapClassification;
        rec.remainingLifePctBeforeScrap = scrapVal.remainingLifePctBeforeScrap;
      } else {
        const fallbackLaborCost = Math.round(((Number(rec.laborHours ?? 1) * 60) / 60) * 180);
        const trueCost = Number(
          rec.totalTrueCost !== undefined ? rec.totalTrueCost : (fallbackLaborCost + (Number(rec.sparePartsCost) || 0))
        );
        const netSaving = newTotalThb > 0 ? Number((newTotalThb - trueCost).toFixed(2)) : 0;
        const savingPctNum = newTotalThb > 0 ? Number(((netSaving / newTotalThb) * 100).toFixed(2)) : 0;
        rec.totalTrueCost = trueCost;
        rec.netSavingThb = netSaving;
        rec.netSavingTHB = netSaving;
        rec.netSavingPct = savingPctNum;
        rec.savingPercent = newTotalThb > 0 ? `${((netSaving / newTotalThb) * 100).toFixed(1)}%` : '0%';
      }

      rec.timestamp = nowIso;
      logsChanged = true;
    });

    if (logsChanged) {
      safeStorage.setItem(SYNC_KEYS.REGRINDS, JSON.stringify(regrindLogs));
    }
  }

  // 6. Sync REGRIND_TRANSACTIONS (Cost Saving history recalculated)
  const transactions = readJsonArray(SYNC_KEYS.REGRIND_TRANSACTIONS);
  if (transactions && transactions.length > 0) {
    let txChanged = false;
    transactions.forEach((tx: any) => {
      const matchedPm = updatedParts.find(pm =>
        matchesPartIdentity(tx?.partNo, tx?.partName, pm)
      );
      if (!matchedPm) return;

      const canonical = findCanonicalForPart(matchedPm, tx?.machineLine);
      const expectedNewToolLife = canonical.shotLifeMillion && canonical.shotLifeMillion > 0
        ? Math.round(canonical.shotLifeMillion * 1_000_000)
        : 15_000_000;

      const calc = CostSavingCalculationService.computeTransactionMetrics({
        actualMachineHours: Number(tx.actualMachineHours) || 0,
        actualSetupHours: Number(tx.actualSetupHours) || 0,
        actualLaborHours: Number(tx.actualLaborHours ?? tx.laborHours) || 0,
        laborHours: Number(tx.laborHours ?? tx.actualLaborHours) || 0,
        machineCostRateRef: Number(tx.machineCostRateRef) || 0,
        laborRateRef: Number(tx.laborRateRef) || 0,
        includesLaborInMachineRate: Boolean(tx.includesLaborInMachineRate),
        actualConsumablesCost: tx.actualConsumablesCost,
        actualExternalRepairCost: tx.actualExternalRepairCost ?? tx.repairCost,
        actualTransportationCost: tx.actualTransportationCost ?? tx.transportationCost,
        actualQcCost: tx.actualQcCost,
        sparePartsCost: tx.sparePartsCost,
        sparePartsUsed: tx.sparePartsUsed,
        otherCost: tx.otherDirectCost ?? tx.otherCost,
        repairCost: Number(tx.repairCost) || 0,
        transportationCost: Number(tx.transportationCost) || 0,
        internalLaborCost: Number(tx.internalLaborCost) || 0,
        estimatedTotalRepairCost: tx.estimatedTotalRepairCost,
        downtimeCost: Number(tx.downtimeCost) || 0,
        qualityLossCost: Number(tx.qualityLossCost) || 0,
        newPurchasePrice: canonical.purchasePriceThb,
        expectedNewToolLife,
        expectedLifeAfterRepair: Number(tx.expectedLifeAfterRepair) || 1_500_000,
        actualLifeAfterRepair: tx.actualLifeAfterRepair,
        regrindingNo: Number(tx.regrindingNo) || 1,
        maxRegrindCount: canonical.maxRegrindCount,
        nominalLengthMm: canonical.nominalLengthMm,
        minAllowedLengthMm: canonical.minAllowedLengthMm,
        remainingLengthMm: tx.remainingLengthMm,
        disposeAfterOneUse: canonical.disposeAfterOneUse,
        qualityResult: tx.qualityResult
      });

      tx.partName = matchedPm.partName;
      tx.newPurchaseEquivalentCost = calc.newPurchaseEquivalentCost;
      tx.grossSaving = calc.grossSaving;
      tx.netSaving = calc.netSaving;
      tx.savingPercentage = calc.savingPercentage;
      tx.costPerShotNewTool = calc.newToolCostPerShot;
      tx.costPerShotRegrind = calc.regrindingCostPerShot;
      tx.fairTargetShots = calc.fairTargetShots;
      tx.fairNewToolCost = calc.fairNewToolCost;
      tx.fairRegrindEquivalentCost = calc.fairRegrindEquivalentCost;
      tx.fairNormalizedSaving = calc.fairNormalizedSaving;
      tx.fairAssumptions = calc.fairAssumptions;
      tx.updatedAt = nowIso;
      txChanged = true;
    });

    if (txChanged) {
      safeStorage.setItem(SYNC_KEYS.REGRIND_TRANSACTIONS, JSON.stringify(transactions));
    }
  }

  // 7. Sync SPARE_STOCKS, POSITION_LOCKS, LINE_MONITORING
  const stocks = readJsonArray(SYNC_KEYS.SPARE_STOCKS);
  if (stocks && stocks.length > 0) {
    let stocksChanged = false;
    updatedParts.forEach(pm => {
      stocks.forEach((stk: any) => {
        if (matchesPartIdentity(stk?.partCode, stk?.partName, pm) && stk.partName !== pm.partName) {
          stk.partName = pm.partName;
          stocksChanged = true;
        }
      });
    });
    if (stocksChanged) safeStorage.setItem(SYNC_KEYS.SPARE_STOCKS, JSON.stringify(stocks));
  }

  const locks = readJsonArray(SYNC_KEYS.POSITION_LOCKS);
  if (locks && locks.length > 0) {
    let locksChanged = false;
    updatedParts.forEach(pm => {
      locks.forEach((lock: any) => {
        if (matchesPartIdentity(lock?.partCode, lock?.partName, pm) && lock.partName !== pm.partName) {
          lock.partName = pm.partName;
          locksChanged = true;
        }
      });
    });
    if (locksChanged) safeStorage.setItem(SYNC_KEYS.POSITION_LOCKS, JSON.stringify(locks));
  }

  try {
    const rawMon = safeStorage.getItem(SYNC_KEYS.LINE_MONITORING);
    if (rawMon) {
      const allMonitoring = JSON.parse(rawMon);
      if (allMonitoring && typeof allMonitoring === 'object') {
        let monChanged = false;
        updatedParts.forEach(pm => {
          const canonical = canonicalByPartCode.get(pm.partCode)!;
          Object.values(allMonitoring).forEach((line: any) => {
            line?.items?.forEach((item: any) => {
              if (!matchesPartIdentity(item?.partCode, item?.partName, pm)) return;
              if (
                item.partName !== pm.partName ||
                (pm.stageName && item.stagePunchDie !== pm.stageName) ||
                item.newSpecMm !== canonical.nominalLengthMm ||
                item.scrapLimitMm !== canonical.minAllowedLengthMm ||
                item.maxRegrindCount !== canonical.maxRegrindCount
              ) {
                item.partName = pm.partName;
                if (pm.stageName) item.stagePunchDie = pm.stageName;
                item.newSpecMm = canonical.nominalLengthMm;
                item.scrapLimitMm = canonical.minAllowedLengthMm;
                item.maxRegrindCount = canonical.maxRegrindCount;
                monChanged = true;
              }
            });
          });
        });
        if (monChanged) {
          safeStorage.setItem(SYNC_KEYS.LINE_MONITORING, JSON.stringify(allMonitoring));
        }
      }
    }
  } catch {
    // ignore monitoring sync failure
  }
};
