import { PartMaster, RegrindingRecord } from '../types';
import {
  CostSavingCalculationService,
  ScrapClassification
} from '../services/costSavingCalculationService';
import { resolveCanonicalPartSpecs } from './partMasterUtils';
import { resolveUnifiedStatusKey } from './statusHelper';

export interface ResolvedScrapValuation {
  isScrap: boolean;
  replacementCostThb: number;
  replacementCostUsd: number;
  utilizedValueThb: number;
  prematureScrapLossThb: number;
  remainingLifePctBeforeScrap: number;
  scrapClassification: ScrapClassification;
}

/**
 * Resolves dual ISO/MRO scrap valuation for any RegrindingRecord (including legacy records
 * that were saved before `prematureScrapLossThb` / `scrapClassification` were stored).
 *
 * - Replacement Cost = New Purchase Price × Qty (procurement budget needed to replace).
 * - Utilized Value = Portion of part value consumed across its service life.
 * - Premature Scrap Loss = Unused value lost when scrapped before end-of-life.
 */
export function resolveRecordScrapValuation(
  rec: RegrindingRecord,
  partMaster?: PartMaster,
  exchangeRate?: number
): ResolvedScrapValuation {
  const isScrap = resolveUnifiedStatusKey(rec) === 'SCRAP';
  if (!isScrap) {
    return {
      isScrap: false,
      replacementCostThb: 0,
      replacementCostUsd: 0,
      utilizedValueThb: 0,
      prematureScrapLossThb: 0,
      remainingLifePctBeforeScrap: 0,
      scrapClassification: 'NORMAL_EOL'
    };
  }

  const canonicalPm = partMaster
    ? resolveCanonicalPartSpecs(partMaster, {
        lineId: rec.lineId || rec.lineLastUsed,
        exchangeRate: exchangeRate ?? 34.5
      })
    : undefined;

  const qty = Math.max(1, Number(rec.quantity) || 1);

  const explicitTotalThb =
    rec.replacementCostThb !== undefined && Number(rec.replacementCostThb) > 0
      ? Number(rec.replacementCostThb)
      : rec.newPartPriceTotal !== undefined && Number(rec.newPartPriceTotal) > 0
      ? Number(rec.newPartPriceTotal)
      : rec.newPartPriceThb !== undefined && Number(rec.newPartPriceThb) > 0
      ? Number(rec.newPartPriceThb)
      : 0;

  const recAny = rec as RegrindingRecord & {
    newPartPricePerUnit?: number;
    newPartPriceUsd?: number;
    nominalLengthMm?: number;
    minAllowedLengthMm?: number;
    maxRegrindAllowed?: number;
  };

  const unitNewPriceThb =
    explicitTotalThb > 0
      ? explicitTotalThb / qty
      : canonicalPm && canonicalPm.purchasePriceThb > 0
      ? canonicalPm.purchasePriceThb
      : Number(recAny.newPartPricePerUnit) || 0;

  const unitNewPriceUsd =
    canonicalPm && canonicalPm.purchasePriceUsd > 0
      ? canonicalPm.purchasePriceUsd
      : Number(recAny.newPartPriceUsd) || 0;

  const nominalLengthMm =
    rec.newSpecMm !== undefined && Number(rec.newSpecMm) > 0
      ? Number(rec.newSpecMm)
      : recAny.nominalLengthMm !== undefined && Number(recAny.nominalLengthMm) > 0
      ? Number(recAny.nominalLengthMm)
      : canonicalPm?.nominalLengthMm ?? 0;

  const minAllowedLengthMm =
    rec.scrapLimitMm !== undefined && Number(rec.scrapLimitMm) > 0
      ? Number(rec.scrapLimitMm)
      : recAny.minAllowedLengthMm !== undefined && Number(recAny.minAllowedLengthMm) > 0
      ? Number(recAny.minAllowedLengthMm)
      : canonicalPm?.minAllowedLengthMm ?? 0;

  const previousLengthMm =
    rec.previousLength !== undefined && Number(rec.previousLength) > 0
      ? Number(rec.previousLength)
      : rec.beforeGrindMm !== undefined && Number(rec.beforeGrindMm) > 0
      ? Number(rec.beforeGrindMm)
      : nominalLengthMm;

  const maxRegrindAllowed =
    rec.maxAllowedCycles !== undefined && Number(rec.maxAllowedCycles) > 0
      ? Number(rec.maxAllowedCycles)
      : recAny.maxRegrindAllowed !== undefined && Number(recAny.maxRegrindAllowed) > 0
      ? Number(recAny.maxRegrindAllowed)
      : canonicalPm?.maxRegrindCount ?? 0;

  const regrindCountBefore =
    rec.regrindCountBefore !== undefined
      ? Math.max(0, Number(rec.regrindCountBefore))
      : rec.regrindCycleCount !== undefined
      ? Math.max(0, Number(rec.regrindCycleCount) - 1)
      : 0;

  const isNonRegrindable = canonicalPm
    ? !canonicalPm.regrindAllowed || canonicalPm.disposeAfterOneUse
    : false;

  const computed = CostSavingCalculationService.evaluateScrapCostValuation({
    unitNewPriceThb,
    unitNewPriceUsd,
    quantity: qty,
    nominalLengthMm,
    minAllowedLengthMm,
    previousLengthMm,
    regrindCountBefore,
    maxRegrindAllowed,
    isNonRegrindable,
    defectReason: rec.defectReason
  });

  // Always prefer computed dual values unless explicit non-zero stored values exist AND match replacement cost
  const replacementCostThb = computed.replacementCostThb;
  const hasStoredScrapCalc =
    rec.scrapClassification !== undefined &&
    rec.prematureScrapLossThb !== undefined &&
    Number(rec.remainingLifePctBeforeScrap) >= 0 &&
    explicitTotalThb > 0;

  if (hasStoredScrapCalc) {
    const premature = Number(
      Math.min(replacementCostThb, Math.max(0, Number(rec.prematureScrapLossThb))).toFixed(2)
    );
    const utilized = Number(Math.max(0, replacementCostThb - premature).toFixed(2));
    return {
      isScrap: true,
      replacementCostThb,
      replacementCostUsd: computed.replacementCostUsd,
      utilizedValueThb: utilized,
      prematureScrapLossThb: premature,
      remainingLifePctBeforeScrap: Number(rec.remainingLifePctBeforeScrap ?? computed.remainingLifePctBeforeScrap),
      scrapClassification: rec.scrapClassification!
    };
  }

  return {
    isScrap: true,
    replacementCostThb: computed.replacementCostThb,
    replacementCostUsd: computed.replacementCostUsd,
    utilizedValueThb: computed.utilizedValueThb,
    prematureScrapLossThb: computed.prematureScrapLossThb,
    remainingLifePctBeforeScrap: computed.remainingLifePctBeforeScrap,
    scrapClassification: computed.scrapClassification
  };
}

export function getScrapClassificationLabel(
  classification: ScrapClassification,
  isEnglish: boolean
): string {
  if (classification === 'PREMATURE_SCRAP') {
    return isEnglish ? 'Premature Scrap' : 'ทิ้งก่อนครบอายุ';
  }
  return isEnglish ? 'Normal EOL' : 'หมดอายุตามรอบปกติ';
}
