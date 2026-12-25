import {
  LineActiveConfiguration,
  PartLifeStandard,
  PartMaster,
  ProductionLineId,
  RegrindMasterStandard
} from '../types';

export const ALL_PRODUCTION_LINES: ProductionLineId[] = ['E1', 'E2', 'E3-1', 'E3-2', 'E3-3', 'E4', 'E5'];

export const extractNumericTokens = (raw?: string | number | null): number[] => {
  if (raw === undefined || raw === null) return [];
  const matches = String(raw).match(/\d+(?:\.\d+)?/g);
  if (!matches) return [];
  return matches.map(Number).filter(n => Number.isFinite(n) && n > 0);
};

export const normalizeToMillion = (val: any): number | undefined => {
  if (val === undefined || val === null || val === '' || val === '-') return undefined;
  const num = typeof val === 'number' ? val : parseFloat(String(val).replace(/,/g, ''));
  if (isNaN(num) || num <= 0) return undefined;
  if (num >= 10000) {
    return Number((num / 1_000_000).toFixed(4));
  }
  return num;
};

export const millionToShots = (val: any): number => {
  const num = typeof val === 'number' ? val : parseFloat(String(val).replace(/,/g, '')) || 0;
  if (num >= 10000) return Math.round(num);
  return Math.round(num * 1_000_000);
};

export const formatMillionShotsLabel = (millionVal?: number): string => {
  if (millionVal === undefined || !Number.isFinite(millionVal) || millionVal <= 0) return '—';
  const rounded = Number(millionVal.toFixed(2));
  return `${rounded}M`;
};

export const getPartDefaultSpecs = (partName: string) => {
  const upper = partName.toUpperCase();
  if (upper.includes('PIERCE PUNCH')) {
    return {
      newSpecMm: 46.20,
      scrapLimitMm: 44.80,
      perGrindMm: '0.10',
      totalGrindMm: '1.40',
      maxCycles: '12-13 time' as number | string,
      note: 'Change every 10 -15 Day (เปลี่ยนทุกๆ 10-15 วัน)'
    };
  }
  if (upper.includes('BURRING') && upper.includes('WIDE LOWER')) {
    return {
      newSpecMm: 28.00,
      scrapLimitMm: 26.50,
      perGrindMm: '0.10 -0.15',
      totalGrindMm: '1.50',
      maxCycles: '7-9 time' as number | string,
      note: 'Change every 10 -15 Day (เปลี่ยนทุกๆ 10-15 วัน)'
    };
  }
  if (upper.includes('BURRING PUNCH')) {
    return {
      newSpecMm: 62.50,
      scrapLimitMm: 61.00,
      perGrindMm: '0.10 -0.15',
      totalGrindMm: '1.50',
      maxCycles: '7-9 time' as number | string,
      note: 'Change every 10 -15 Day (เปลี่ยนทุกๆ 10-15 วัน)'
    };
  }
  if (upper.includes('IRONING') || upper.includes('BUCKING')) {
    return {
      newSpecMm: 35.00,
      scrapLimitMm: 33.50,
      perGrindMm: 'Dispose of after 1 use',
      totalGrindMm: '-',
      maxCycles: '-' as number | string,
      note: 'Dispose of after 1 use'
    };
  }
  if (upper.includes('LOUVER')) {
    return {
      newSpecMm: 50.00,
      scrapLimitMm: 48.00,
      perGrindMm: 'Dispose of after 1 use',
      totalGrindMm: '-',
      maxCycles: '-' as number | string,
      note: 'Dispose of after 1 use'
    };
  }
  if (upper.includes('REFLARE')) {
    return {
      newSpecMm: 75.00,
      scrapLimitMm: 72.00,
      perGrindMm: 'Dispose of after 1 use',
      totalGrindMm: '-',
      maxCycles: '-' as number | string,
      note: 'Dispose of after 1 use'
    };
  }
  if (upper.includes('ROW SLIT') || upper.includes('ROW SLID')) {
    return {
      newSpecMm: 75.00,
      scrapLimitMm: 73.50,
      perGrindMm: '0.10',
      totalGrindMm: '1.50',
      maxCycles: '15 time' as number | string,
      note: 'Change every 10 -15 Day (เปลี่ยนทุกๆ 10-15 วัน)'
    };
  }
  if (upper.includes('CUT OFF')) {
    return {
      newSpecMm: 75.00,
      scrapLimitMm: 73.50,
      perGrindMm: '0.10',
      totalGrindMm: '1.50',
      maxCycles: '14-15 time' as number | string,
      note: '-'
    };
  }
  if (upper.includes('SLIT')) {
    return {
      newSpecMm: 75.00,
      scrapLimitMm: 74.00,
      perGrindMm: '0.10',
      totalGrindMm: '1.00',
      maxCycles: '3-4 time' as number | string,
      note: '-'
    };
  }
  if (upper.includes('SIDE CUT PUNCH (3P)')) {
    return {
      newSpecMm: 28.00,
      scrapLimitMm: 26.60,
      perGrindMm: '0.10',
      totalGrindMm: '1.40',
      maxCycles: '7-9 time' as number | string,
      note: '-'
    };
  }
  if (upper.includes('SIDE CUT')) {
    return {
      newSpecMm: 28.00,
      scrapLimitMm: 26.50,
      perGrindMm: '0.10',
      totalGrindMm: '1.50',
      maxCycles: (upper.includes('WIDE LOWER') ? '14-15 time' : '8-10 time') as number | string,
      note: '-'
    };
  }
  if (upper.includes('HITCH FEED')) {
    return {
      newSpecMm: 0,
      scrapLimitMm: 0,
      perGrindMm: '-',
      totalGrindMm: '-',
      maxCycles: '-' as number | string,
      note: '-'
    };
  }
  return {
    newSpecMm: 28.00,
    scrapLimitMm: 26.50,
    perGrindMm: '0.10',
    totalGrindMm: '1.50',
    maxCycles: '4-5 time' as number | string,
    note: '-'
  };
};

export const calculateRegrindMatrix = (newSpec: number, scrapLimit: number, perGrindInput: any) => {
  const raw = String(perGrindInput ?? '').trim();
  const isDispose = raw.toLowerCase().includes('dispose');
  if (isDispose || raw === '-') {
    return {
      totalGrindMm: '-',
      regrindCycles: isDispose ? 'Dispose' : '-'
    };
  }
  const nums = (raw.match(/\d+(?:\.\d+)?/g) || []).map(Number).filter(n => Number.isFinite(n) && n > 0);
  const total = Math.max(0, Number((newSpec - scrapLimit).toFixed(2)));
  const totalStr = total.toFixed(2);
  if (nums.length >= 2) {
    const minStep = Math.min(...nums);
    const maxStep = Math.max(...nums);
    const cLow = Math.floor(total / maxStep + 1e-6);
    const cHigh = Math.floor(total / minStep + 1e-6);
    return {
      totalGrindMm: totalStr,
      regrindCycles: cLow === cHigh ? `${cLow} time` : `${cLow}-${cHigh} time`
    };
  }
  const perGrindVal = nums[0] || 0;
  const cycles = perGrindVal > 0 ? Math.floor(total / perGrindVal + 1e-6) : 0;
  return {
    totalGrindMm: totalStr,
    regrindCycles: cycles
  };
};

export const lineIdToInstallKey = (lineId: ProductionLineId): 'e1' | 'e2' | 'e3_1' | 'e3_2' | 'e3_3' | 'e4' | 'e5' => {
  switch (lineId) {
    case 'E1': return 'e1';
    case 'E2': return 'e2';
    case 'E3-1': return 'e3_1';
    case 'E3-2': return 'e3_2';
    case 'E3-3': return 'e3_3';
    case 'E4': return 'e4';
    case 'E5': return 'e5';
    default: return 'e1';
  }
};

export const lineIdToShotKey = (
  lineId: ProductionLineId
): 'e1_pcm' | 'e2_gold' | 'e3_1_pcm' | 'e3_2_gold' | 'e3_3_gold' | 'e4_bare' | 'e5_bare' => {
  switch (lineId) {
    case 'E1': return 'e1_pcm';
    case 'E2': return 'e2_gold';
    case 'E3-1': return 'e3_1_pcm';
    case 'E3-2': return 'e3_2_gold';
    case 'E3-3': return 'e3_3_gold';
    case 'E4': return 'e4_bare';
    case 'E5': return 'e5_bare';
    default: return 'e1_pcm';
  }
};

export const resolveInstalledQtyForLine = (
  pm: PartMaster,
  lineId: ProductionLineId,
  lineConfigs: LineActiveConfiguration[]
): number => {
  const cfg = lineConfigs.find(c => c.lineId === lineId);
  const cfgQty = cfg?.installedPartQuantities?.[pm.partCode];
  if (typeof cfgQty === 'number' && Number.isFinite(cfgQty)) {
    return Math.max(0, cfgQty);
  }
  const installKey = lineIdToInstallKey(lineId);
  const pmQty = (pm as any).installQty?.[installKey];
  if (typeof pmQty === 'number' && Number.isFinite(pmQty)) {
    return Math.max(0, pmQty);
  }
  return 0;
};

export const resolveApplicableLinesFromMaster = (
  pm: PartMaster,
  lineConfigs: LineActiveConfiguration[]
): ProductionLineId[] => {
  const fromQty = ALL_PRODUCTION_LINES.filter(lId => resolveInstalledQtyForLine(pm, lId, lineConfigs) > 0);
  if (fromQty.length > 0) return fromQty;
  const explicit = ((pm as any).applicableLines || []) as string[];
  return explicit.filter((l): l is ProductionLineId => ALL_PRODUCTION_LINES.includes(l as ProductionLineId));
};

export const isPartInstalledOnLineStrict = (
  pm: PartMaster,
  lineId: ProductionLineId,
  lineConfigs: LineActiveConfiguration[]
): boolean => {
  const qtyOnLine = resolveInstalledQtyForLine(pm, lineId, lineConfigs);
  if (qtyOnLine > 0) return true;

  // Check if this part has explicit installation counts on ANY line
  const hasAnyPositiveQty = ALL_PRODUCTION_LINES.some(l => resolveInstalledQtyForLine(pm, l, lineConfigs) > 0);
  if (hasAnyPositiveQty) {
    return false;
  }

  // Fallback for parts with explicit applicableLines array (no qty numbers yet)
  const explicitLines: string[] = (pm as any).applicableLines || [];
  if (explicitLines.length > 0) {
    return explicitLines.includes(lineId);
  }

  // Brand-new unassigned custom part (zero installQty everywhere and no applicableLines)
  return true;
};

export const resolveLineShotLifeMillion = (
  pm: PartMaster,
  lineId?: ProductionLineId,
  lifeStd?: PartLifeStandard
): number | undefined => {
  const pmShot = (pm as any).shotLifeCycle;
  if (lineId) {
    const shotKey = lineIdToShotKey(lineId);
    const directShot = pmShot?.[shotKey];
    const normDirect = normalizeToMillion(directShot);
    if (normDirect !== undefined) return normDirect;

    const stdShot = (lifeStd as any)?.shotLifeStandards?.[lineId];
    const normStd = normalizeToMillion(stdShot);
    if (normStd !== undefined) return normStd;
  }

  const expectedNorm = normalizeToMillion(pm.expectedShotLife);
  if (expectedNorm !== undefined) return expectedNorm;

  if (pmShot) {
    for (const l of ALL_PRODUCTION_LINES) {
      const n = normalizeToMillion(pmShot[lineIdToShotKey(l)]);
      if (n !== undefined) return n;
    }
  }
  return normalizeToMillion(lifeStd?.lifeLimitShots);
};

export interface CanonicalPartSpecsResult {
  partCode: string;
  partName: string;
  stageName: string;
  drawingNumber: string;
  nominalLengthMm: number;
  minAllowedLengthMm: number;
  perGrindLabel: string;
  grindMinMm: number;
  grindMaxMm: number;
  totalGrindingAllowanceMm: number;
  maxRegrindCount: number;
  regrindCyclesLabel: string;
  regrindAllowed: boolean;
  disposeAfterOneUse: boolean;
  note: string;
  purchasePriceThb: number;
  purchasePriceUsd: number;
  supplier: string;
  shotLifeMillion?: number;
  installedQtyOnLine: number;
  applicableLines: ProductionLineId[];
}

export const resolveCanonicalPartSpecs = (
  pm: PartMaster,
  options: {
    lineId?: ProductionLineId;
    lifeStd?: PartLifeStandard;
    regrindStd?: RegrindMasterStandard;
    lineConfigs?: LineActiveConfiguration[];
    exchangeRate?: number;
  } = {}
): CanonicalPartSpecsResult => {
  const { lineId, lifeStd, regrindStd, lineConfigs = [], exchangeRate = 34.5 } = options;
  const defaultSpecs = getPartDefaultSpecs(pm.partName);
  const isDie = pm.category === 'DIE' || pm.partName.toUpperCase().includes('DIE');
  const isBlade = pm.category === 'BLADE' || pm.partName.toUpperCase().includes('BLADE');

  const pmRegrind = (pm as any).regrindStandard;
  const perGrindRaw = String(
    pmRegrind?.perGrindMm ??
    (lifeStd as any)?.regrindStandard?.oneTimeRegrindMm ??
    defaultSpecs.perGrindMm ??
    ''
  ).trim();

  const totalGrindRaw = String(
    pmRegrind?.totalGrindMm ??
    (lifeStd as any)?.regrindStandard?.totalRegrindMm ??
    defaultSpecs.totalGrindMm ??
    ''
  ).trim();

  const cyclesRaw = String(
    pmRegrind?.regrindCycles ??
    (lifeStd as any)?.regrindStandard?.maxRegrindCount ??
    defaultSpecs.maxCycles ??
    ''
  ).trim();

  const note = String(
    pmRegrind?.note ??
    (lifeStd as any)?.notes ??
    defaultSpecs.note ??
    '-'
  ).trim();

  const isOneUseDispose =
    pm.maintenanceType === 'DISPOSE' ||
    perGrindRaw.toLowerCase().includes('dispose') ||
    note.toLowerCase().includes('dispose') ||
    regrindStd?.disposeAfterOneUse === true;

  const isDashNonRegrind =
    perGrindRaw === '-' ||
    totalGrindRaw === '-' ||
    (cyclesRaw === '-' && !isOneUseDispose);

  const isNonRegrindable = isOneUseDispose || isDashNonRegrind || regrindStd?.regrindAllowed === false;

  const pmNewSpec = typeof (pm as any).newSpecMm === 'number' && (pm as any).newSpecMm >= 0
    ? (pm as any).newSpecMm
    : undefined;
  const pmScrapLimit = typeof (pm as any).scrapLimitMm === 'number' && (pm as any).scrapLimitMm >= 0
    ? (pm as any).scrapLimitMm
    : undefined;

  const nominalLengthMm = pmNewSpec !== undefined
    ? pmNewSpec
    : (typeof (lifeStd as any)?.newSpecMm === 'number'
        ? (lifeStd as any).newSpecMm
        : (defaultSpecs.newSpecMm ?? regrindStd?.nominalLengthMm ?? (isDashNonRegrind ? 0 : isDie ? 45.0 : isBlade ? 120.0 : 70.0)));

  const stepTokens = extractNumericTokens(perGrindRaw);
  const fallbackStep = regrindStd?.grindingAmountPerTimeMm ?? (isDie ? 0.20 : 0.10);
  const grindMinMm = isNonRegrindable ? 0 : (stepTokens.length > 0 ? Math.min(...stepTokens) : fallbackStep);
  const grindMaxMm = isNonRegrindable ? 0 : (stepTokens.length > 0 ? Math.max(...stepTokens) : grindMinMm);

  const parsedTotalGrind = isNonRegrindable ? 0 : parseFloat(totalGrindRaw);
  const totalGrindFallback = isNonRegrindable
    ? 0
    : (Number.isFinite(parsedTotalGrind) && parsedTotalGrind > 0
        ? parsedTotalGrind
        : (regrindStd?.totalGrindingAllowanceMm ?? 1.50));

  const minAllowedLengthMm = pmScrapLimit !== undefined
    ? pmScrapLimit
    : (typeof (lifeStd as any)?.scrapLimitMm === 'number'
        ? (lifeStd as any).scrapLimitMm
        : (defaultSpecs.scrapLimitMm ?? regrindStd?.minAllowedLengthMm ?? Math.max(0, Number((nominalLengthMm - totalGrindFallback).toFixed(3)))));

  const effectiveTotalGrind = isNonRegrindable
    ? 0
    : (nominalLengthMm > minAllowedLengthMm
        ? Number((nominalLengthMm - minAllowedLengthMm).toFixed(3))
        : totalGrindFallback);

  const matrixCalc = calculateRegrindMatrix(nominalLengthMm, minAllowedLengthMm, perGrindRaw);
  const cycleTokens = extractNumericTokens(cyclesRaw);
  const derivedMaxCycles = (!isNonRegrindable && grindMinMm > 0 && effectiveTotalGrind > 0)
    ? Math.floor(effectiveTotalGrind / grindMinMm + 1e-6)
    : 0;

  const maxRegrindCount = isNonRegrindable
    ? 0
    : (cycleTokens.length > 0
        ? Math.max(...cycleTokens)
        : (regrindStd?.maxRegrindCount || derivedMaxCycles || 5));

  const regrindCyclesLabel = isNonRegrindable
    ? (isOneUseDispose ? 'Dispose' : '-')
    : (cyclesRaw || String(matrixCalc.regrindCycles) || `${maxRegrindCount} time`);

  // Bidirectional THB <-> USD resolution (returns 0 when unset — never synthetic 12,500)
  const safeRate = Number.isFinite(exchangeRate) && exchangeRate > 0 ? exchangeRate : 34.5;
  const rawThb = Number(pm.purchasePriceThb || (pm as any).unitPriceThb || pm.unitCostThb || 0);
  const rawUsd = Number(pm.purchasePriceUsd || (pm as any).unitPriceUsd || 0);
  const purchasePriceThb = rawThb > 0
    ? Number(rawThb.toFixed(2))
    : (rawUsd > 0 ? Number((rawUsd * safeRate).toFixed(2)) : 0);
  const purchasePriceUsd = rawUsd > 0
    ? Number(rawUsd.toFixed(2))
    : (rawThb > 0 ? Number((rawThb / safeRate).toFixed(2)) : 0);

  const supplier = pm.supplier && pm.supplier.trim().length > 0 ? pm.supplier.trim() : 'KISUNG';
  const shotLifeMillion = resolveLineShotLifeMillion(pm, lineId, lifeStd);
  const installedQtyOnLine = lineId ? resolveInstalledQtyForLine(pm, lineId, lineConfigs) : 0;
  const applicableLines = resolveApplicableLinesFromMaster(pm, lineConfigs);

  return {
    partCode: pm.partCode,
    partName: pm.partName,
    stageName: pm.stageName || '-',
    drawingNumber: (pm as any).drawingNumber || pm.partCode,
    nominalLengthMm,
    minAllowedLengthMm,
    perGrindLabel: perGrindRaw || '-',
    grindMinMm,
    grindMaxMm,
    totalGrindingAllowanceMm: effectiveTotalGrind,
    maxRegrindCount,
    regrindCyclesLabel,
    regrindAllowed: !isNonRegrindable,
    disposeAfterOneUse: isOneUseDispose,
    note,
    purchasePriceThb,
    purchasePriceUsd,
    supplier,
    shotLifeMillion,
    installedQtyOnLine,
    applicableLines
  };
};

/**
 * Canonical mapping from legacy queue/2D-layout codes (FD-*) and stripped names
 * to canonical Part Master drawing codes (DWG-*).
 */
export const LEGACY_PART_ALIAS_TO_CANONICAL: Record<string, string> = {
  'FD-P7-BURR': 'DWG-PB-004',
  'BURRINGØ7': 'DWG-PB-004',
  'BURRINGPUNCHØ7': 'DWG-PB-004',
  'FD-P7-SLIT-BLADE': 'DWG-RS-001',
  'ROWSLITBLADEØ7': 'DWG-RS-001',
  'FD-P5-PIERCE': 'DWG-PB-001',
  'PIERCEØ5': 'DWG-PB-001',
  'PIERCEPUNCHØ5': 'DWG-PB-001',
  'FD-P7-PIERCE': 'DWG-PB-002',
  'PIERCEØ7': 'DWG-PB-002',
  'PIERCEPUNCHØ7': 'DWG-PB-002',
  'FD-P5-BURR': 'DWG-PB-003',
  'BURRINGØ5': 'DWG-PB-003',
  'BURRINGPUNCHØ5': 'DWG-PB-003',
  'FD-P5-SLIT-A': 'DWG-RS-002',
  'ROWSLITBLADEØ5A': 'DWG-RS-002',
  'FD-P5-SLIT-B': 'DWG-RS-003',
  'ROWSLITBLADEØ5B': 'DWG-RS-003',
  'FD-P7-SIDECUT-P': 'DWG-SC-002',
  'SIDECUTPUNCHØ7': 'DWG-SC-002',
  'FD-P7-SIDECUT-D': 'DWG-SC-004',
  'SIDECUTDIEØ7': 'DWG-SC-004',
  'FD-P5-SIDECUT-P': 'DWG-SC-001',
  'SIDECUTPUNCHØ5': 'DWG-SC-001',
  'FD-P5-SIDECUT-D': 'DWG-SC-003',
  'SIDECUTDIEØ5': 'DWG-SC-003',
  'FD-P7-CUTOFF-P': 'DWG-CO-004',
  'CUTOFFPUNCHØ7': 'DWG-CO-004',
  'FD-P7-CUTOFF-D': 'DWG-CO-006',
  'CUTOFFDIEØ7': 'DWG-CO-006'
};

export const normalizePartLookupKey = (raw?: string | null): string =>
  String(raw || '')
    .toUpperCase()
    .replace(/[\s()\-_/.,]+/g, '')
    .trim();

export const resolveCanonicalAliasCode = (
  partCode?: string | null,
  partName?: string | null
): string | undefined => {
  const codeUpper = String(partCode || '').trim().toUpperCase();
  if (codeUpper && LEGACY_PART_ALIAS_TO_CANONICAL[codeUpper]) {
    return LEGACY_PART_ALIAS_TO_CANONICAL[codeUpper];
  }
  const codeNorm = normalizePartLookupKey(partCode);
  if (codeNorm && LEGACY_PART_ALIAS_TO_CANONICAL[codeNorm]) {
    return LEGACY_PART_ALIAS_TO_CANONICAL[codeNorm];
  }
  const nameNorm = normalizePartLookupKey(partName);
  if (nameNorm && LEGACY_PART_ALIAS_TO_CANONICAL[nameNorm]) {
    return LEGACY_PART_ALIAS_TO_CANONICAL[nameNorm];
  }
  return undefined;
};

/**
 * Shared canonical Part Master matcher across Modal, Master Logs, Dashboard,
 * Regrind Service, and Excel/CSV export.
 */
export function findMatchingPartMaster(
  partMasters: PartMaster[],
  partCode?: string | null,
  partName?: string | null
): PartMaster | undefined {
  if (!Array.isArray(partMasters) || partMasters.length === 0) return undefined;

  const codeUpper = String(partCode || '').trim().toUpperCase();
  const nameUpper = String(partName || '').trim().toUpperCase();
  const codeNorm = normalizePartLookupKey(partCode);
  const nameNorm = normalizePartLookupKey(partName);

  // 1. Exact partCode or drawingNumber match
  if (codeUpper) {
    const exactCode = partMasters.find(pm => {
      const pmCode = String(pm.partCode || '').trim().toUpperCase();
      const pmDwg = String(pm.drawingNumber || '').trim().toUpperCase();
      return pmCode === codeUpper || (pmDwg && pmDwg === codeUpper);
    });
    if (exactCode) return exactCode;

    // 2. Stripped prefix match (e.g. "E1-DWG-PB-004" ends with "-DWG-PB-004")
    const suffixMatch = partMasters.find(pm => {
      const pmCode = String(pm.partCode || '').trim().toUpperCase();
      const pmDwg = String(pm.drawingNumber || '').trim().toUpperCase();
      return (
        (pmCode && codeUpper.endsWith(`-${pmCode}`)) ||
        (pmDwg && codeUpper.endsWith(`-${pmDwg}`))
      );
    });
    if (suffixMatch) return suffixMatch;
  }

  // 3. Explicit legacy FD-* / stripped-name alias map
  const aliasCode = resolveCanonicalAliasCode(partCode, partName);
  if (aliasCode) {
    const aliasMatch = partMasters.find(pm => {
      const pmCode = String(pm.partCode || '').trim().toUpperCase();
      const pmDwg = String(pm.drawingNumber || '').trim().toUpperCase();
      return pmCode === aliasCode || (pmDwg && pmDwg === aliasCode);
    });
    if (aliasMatch) return aliasMatch;
  }

  // 4. Exact uppercase partName match
  if (nameUpper) {
    const exactName = partMasters.find(
      pm => String(pm.partName || '').trim().toUpperCase() === nameUpper
    );
    if (exactName) return exactName;
  }

  // 5. Punctuation/whitespace/parentheses-normalized match
  if (nameNorm || codeNorm) {
    const normMatch = partMasters.find(pm => {
      const pmNameNorm = normalizePartLookupKey(pm.partName);
      return (
        (nameNorm && pmNameNorm === nameNorm) ||
        (codeNorm && pmNameNorm === codeNorm)
      );
    });
    if (normMatch) return normMatch;
  }

  return undefined;
}

export function findMatchingCostMaster<T extends { partNo?: string; drawingNo?: string; partName?: string }>(
  costMasters: T[],
  partCode?: string | null,
  partName?: string | null
): T | undefined {
  if (!Array.isArray(costMasters) || costMasters.length === 0) return undefined;

  const codeUpper = String(partCode || '').trim().toUpperCase();
  const nameNorm = normalizePartLookupKey(partName);

  if (codeUpper) {
    const exact = costMasters.find(m => {
      const no = String(m.partNo || '').trim().toUpperCase();
      const dwg = String(m.drawingNo || '').trim().toUpperCase();
      return no === codeUpper || (dwg && dwg === codeUpper);
    });
    if (exact) return exact;

    const suffix = costMasters.find(m => {
      const no = String(m.partNo || '').trim().toUpperCase();
      const dwg = String(m.drawingNo || '').trim().toUpperCase();
      return (no && codeUpper.endsWith(`-${no}`)) || (dwg && codeUpper.endsWith(`-${dwg}`));
    });
    if (suffix) return suffix;
  }

  const aliasCode = resolveCanonicalAliasCode(partCode, partName);
  if (aliasCode) {
    const aliasMatch = costMasters.find(m => {
      const no = String(m.partNo || '').trim().toUpperCase();
      const dwg = String(m.drawingNo || '').trim().toUpperCase();
      return no === aliasCode || (dwg && dwg === aliasCode);
    });
    if (aliasMatch) return aliasMatch;
  }

  if (nameNorm) {
    return costMasters.find(m => normalizePartLookupKey(m.partName) === nameNorm);
  }

  return undefined;
}

