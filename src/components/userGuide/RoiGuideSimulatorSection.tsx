import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calculator,
  CheckCircle2,
  ClipboardList,
  Database,
  FileSpreadsheet,
  Layers,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Sliders,
  Sparkles,
  TrendingUp,
  Wrench,
  X
} from 'lucide-react';
import { useLanguage } from '../../i18n';
import {
  OvertimeMultiplierType,
  TechnicianSkillGrade,
  TrueCostFactorProfile
} from '../../types/costSaving';
import {
  CostSavingCalculationService,
  DEFAULT_SKILL_ALLOWANCES,
  isOpenQueueStatusForCostRecalc
} from '../../services/costSavingCalculationService';
import { costSavingService } from '../../services/costSavingService';
import { regrindService } from '../../services/regrindService';
import { storageService } from '../../services/storageService';
import { resolveCanonicalPartSpecs } from '../../utils/partMasterUtils';
import { RegrindingRecord, PartMaster } from '../../types';
import { RegrindWorkTicket } from '../../types/regrind';

interface RoiGuideSimulatorSectionProps {
  onNavigate?: (route: string) => void;
}

type SimSourceMode = 'MANUAL' | 'QUEUE' | 'LOG' | 'PART';

interface SimJobContext {
  sourceMode: SimSourceMode;
  sourceId: string;
  label: string;
  partName: string;
  partCode: string;
  quantityPieces: number;
  newPurchasePricePerPiece: number;
  totalHours: number;
  isScrap: boolean;
  recordedCost?: number;
  recordedSaving?: number;
  recordedNewValue?: number;
}

const compareProfileFactors = (a: TrueCostFactorProfile, b: TrueCostFactorProfile): boolean => {
  return (
    a.name !== b.name ||
    (a.description || '') !== (b.description || '') ||
    a.machineAssetValueThb !== b.machineAssetValueThb ||
    a.usefulLifeHours !== b.usefulLifeHours ||
    a.maintenanceReservePerHour !== b.maintenanceReservePerHour ||
    a.ratedPowerKw !== b.ratedPowerKw ||
    a.loadFactorPercent !== b.loadFactorPercent ||
    a.electricityPricePerKwh !== b.electricityPricePerKwh ||
    a.defaultMachineHours !== b.defaultMachineHours ||
    a.baseLaborRatePerHour !== b.baseLaborRatePerHour ||
    a.skillGrade !== b.skillGrade ||
    a.overtimeCondition !== b.overtimeCondition ||
    a.setupLaborHours !== b.setupLaborHours ||
    a.directLaborHours !== b.directLaborHours ||
    Boolean(a.includesLaborInMachineRate) !== Boolean(b.includesLaborInMachineRate) ||
    a.skillAllowances.GRADE_C !== b.skillAllowances.GRADE_C ||
    a.skillAllowances.GRADE_B !== b.skillAllowances.GRADE_B ||
    a.skillAllowances.GRADE_A !== b.skillAllowances.GRADE_A ||
    a.skillAllowances.GRADE_S !== b.skillAllowances.GRADE_S ||
    a.wheelWearCostPerJob !== b.wheelWearCostPerJob ||
    a.dressingToolWearCost !== b.dressingToolWearCost ||
    a.consumableSundriesCost !== b.consumableSundriesCost ||
    a.coolantCostPerJob !== b.coolantCostPerJob ||
    a.qcInspectionHours !== b.qcInspectionHours ||
    a.qcHourlyRate !== b.qcHourlyRate ||
    a.shopfloorOverheadFixedThb !== b.shopfloorOverheadFixedThb
  );
};

const formatThb = (val: number, decimals: number = 2): string => {
  const num = Number(val || 0);
  const absFormatted = Math.abs(num).toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
  return num < 0 ? `-฿${absFormatted}` : `฿${absFormatted}`;
};

export const RoiGuideSimulatorSection: React.FC<RoiGuideSimulatorSectionProps> = ({
  onNavigate
}) => {
  const { language } = useLanguage();
  const isEn = language === 'EN';

  // Live service state
  const [profiles, setProfiles] = useState<TrueCostFactorProfile[]>(() =>
    costSavingService.getTrueCostProfiles()
  );
  const [activeProfileId, setActiveProfileId] = useState<string>(() =>
    costSavingService.getActiveTrueCostProfileId()
  );
  const [selectedProfileId, setSelectedProfileId] = useState<string>(() =>
    costSavingService.getActiveTrueCostProfileId()
  );
  const [draftProfile, setDraftProfile] = useState<TrueCostFactorProfile>(() =>
    costSavingService.getActiveTrueCostProfile()
  );

  const [queueTickets, setQueueTickets] = useState<RegrindWorkTicket[]>(() =>
    regrindService.getQueueTickets()
  );
  const [regrindLogs, setRegrindLogs] = useState<RegrindingRecord[]>(() =>
    storageService.getRegrindRecords()
  );
  const [partMasters, setPartMasters] = useState<PartMaster[]>(() =>
    storageService.getPartMasters()
  );

  // Real-job / What-if simulation context
  const [simContext, setSimContext] = useState<SimJobContext>(() => {
    const active = costSavingService.getActiveTrueCostProfile();
    return {
      sourceMode: 'MANUAL',
      sourceId: 'preset-burring',
      label: 'BURRING PUNCH (Ø7) — Batch 10 pcs',
      partName: 'BURRING PUNCH (Ø7)',
      partCode: 'DWG-PB-004',
      quantityPieces: 10,
      newPurchasePricePerPiece: 1250,
      totalHours: active.defaultMachineHours || 1.5,
      isScrap: false
    };
  });

  // UI state
  const [showNewProfileForm, setShowNewProfileForm] = useState(false);
  const [newProfileName, setNewProfileName] = useState('');
  const [newProfileDesc, setNewProfileDesc] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saveBanner, setSaveBanner] = useState<string | null>(null);
  const [recordSearch, setRecordSearch] = useState('');
  const [showAllImpactRows, setShowAllImpactRows] = useState(false);

  const syncFromServices = useCallback(() => {
    const nextProfiles = costSavingService.getTrueCostProfiles();
    const nextActiveId = costSavingService.getActiveTrueCostProfileId();
    setProfiles(nextProfiles);
    setActiveProfileId(nextActiveId);
    setQueueTickets(regrindService.getQueueTickets());
    setRegrindLogs(storageService.getRegrindRecords());
    setPartMasters(storageService.getPartMasters());
    return { nextProfiles, nextActiveId };
  }, []);

  useEffect(() => {
    const unsubCost = costSavingService.subscribe(() => {
      syncFromServices();
    });
    const unsubRegrind = regrindService.subscribe(() => {
      setQueueTickets(regrindService.getQueueTickets());
    });
    const unsubStorage = storageService.subscribe(() => {
      setRegrindLogs(storageService.getRegrindRecords());
      setPartMasters(storageService.getPartMasters());
    });
    return () => {
      unsubCost();
      unsubRegrind();
      unsubStorage();
    };
  }, [syncFromServices]);

  const selectedSavedProfile = useMemo(() => {
    return profiles.find(p => p.id === selectedProfileId) || profiles[0];
  }, [profiles, selectedProfileId]);

  const activeSavedProfile = useMemo(() => {
    return profiles.find(p => p.id === activeProfileId) || profiles[0];
  }, [profiles, activeProfileId]);

  const isDirty = useMemo(() => {
    if (!selectedSavedProfile) return false;
    return compareProfileFactors(draftProfile, selectedSavedProfile);
  }, [draftProfile, selectedSavedProfile]);

  const openQueueTickets = useMemo(() => {
    return queueTickets.filter(t => !t.isScrapped && isOpenQueueStatusForCostRecalc(t.status));
  }, [queueTickets]);

  const searchableLogs = useMemo(() => {
    const q = recordSearch.trim().toLowerCase();
    const sorted = [...regrindLogs].sort((a, b) =>
      String(b.regrindDate || b.timestamp || '').localeCompare(String(a.regrindDate || a.timestamp || ''))
    );
    if (!q) return sorted.slice(0, 60);
    return sorted
      .filter(
        r =>
          (r.jobCode || '').toLowerCase().includes(q) ||
          (r.partName || '').toLowerCase().includes(q) ||
          (r.partCode || '').toLowerCase().includes(q)
      )
      .slice(0, 60);
  }, [regrindLogs, recordSearch]);

  const searchableQueue = useMemo(() => {
    const q = recordSearch.trim().toLowerCase();
    if (!q) return queueTickets;
    return queueTickets.filter(
      t =>
        (t.jobCode || '').toLowerCase().includes(q) ||
        (t.partName || '').toLowerCase().includes(q) ||
        (t.partCode || '').toLowerCase().includes(q) ||
        (t.lineId || '').toLowerCase().includes(q)
    );
  }, [queueTickets, recordSearch]);

  const searchableParts = useMemo(() => {
    const q = recordSearch.trim().toLowerCase();
    if (!q) return partMasters;
    return partMasters.filter(
      pm =>
        (pm.partName || '').toLowerCase().includes(q) ||
        (pm.partCode || '').toLowerCase().includes(q) ||
        (pm.drawingNumber || '').toLowerCase().includes(q)
    );
  }, [partMasters, recordSearch]);

  // Helper to resolve canonical part price/specs from PartMaster
  const resolveCanonicalPriceForPart = useCallback(
    (partCode?: string, partName?: string): { unitPrice: number; isDispose: boolean; drawing: string } => {
      const pm = partMasters.find(
        p =>
          (partCode && p.partCode.toUpperCase() === partCode.toUpperCase()) ||
          (partName && p.partName.toUpperCase() === partName.toUpperCase())
      );
      if (!pm) {
        return { unitPrice: 1250, isDispose: false, drawing: partCode || '' };
      }
      const lifeStandards = storageService.getLifeStandards();
      const regrindStandards = storageService.getRegrindMasterStandards();
      const lineConfigs = storageService.getLineConfigs();
      const exchangeRate = storageService.getUsdExchangeRate();
      const canonical = resolveCanonicalPartSpecs(pm, {
        lifeStd: lifeStandards.find(
          l => l.configKey?.partCode === pm.partCode || l.partCode === pm.partCode || l.id === pm.partCode
        ),
        regrindStd: regrindStandards.find(
          r => r.partCode === pm.partCode || r.partName?.toUpperCase() === pm.partName.toUpperCase()
        ),
        lineConfigs,
        exchangeRate
      });
      return {
        unitPrice: canonical.purchasePriceThb || pm.purchasePriceThb || pm.unitCostThb || 1250,
        isDispose: Boolean(canonical.disposeAfterOneUse || pm.maintenanceType === 'DISPOSE'),
        drawing: canonical.drawingNumber || pm.drawingNumber || pm.partCode
      };
    },
    [partMasters]
  );

  // Live simulation result with draftProfile
  const simResult = useMemo(() => {
    const input = CostSavingCalculationService.buildTrueJobCostInputFromProfile(draftProfile, {
      totalHours: simContext.totalHours,
      quantityPieces: simContext.quantityPieces,
      newPurchasePricePerPiece: simContext.newPurchasePricePerPiece,
      isScrapOrNonRegrindable: simContext.isScrap
    });
    const res = CostSavingCalculationService.calculateTrueJobCostStepByStep(input);
    const totalCost = res.step5GrandTotalJobCost;
    const avoidedValue = res.step5TotalNewToolEquivalentCost;
    const netSaving = simContext.isScrap ? 0 : res.step5NetCostSaving;
    const savingPct = simContext.isScrap ? 0 : res.step5SavingPercentage;
    const roiPct =
      !simContext.isScrap && totalCost > 0
        ? Number(((netSaving / totalCost) * 100).toFixed(1))
        : 0;
    return {
      ...res,
      roiPct,
      avoidedValue,
      netSaving,
      savingPct
    };
  }, [draftProfile, simContext]);

  // Active saved profile baseline for delta comparison
  const baselineResult = useMemo(() => {
    const baseProfile = activeSavedProfile || draftProfile;
    const input = CostSavingCalculationService.buildTrueJobCostInputFromProfile(baseProfile, {
      totalHours: simContext.totalHours,
      quantityPieces: simContext.quantityPieces,
      newPurchasePricePerPiece: simContext.newPurchasePricePerPiece,
      isScrapOrNonRegrindable: simContext.isScrap
    });
    const res = CostSavingCalculationService.calculateTrueJobCostStepByStep(input);
    const roiPct =
      !simContext.isScrap && res.step5GrandTotalJobCost > 0
        ? Number(((res.step5NetCostSaving / res.step5GrandTotalJobCost) * 100).toFixed(1))
        : 0;
    return { ...res, roiPct };
  }, [activeSavedProfile, draftProfile, simContext]);

  // Open queue impact preview including Before / After ROI %
  const queueImpactWithRoi = useMemo(() => {
    const preview = CostSavingCalculationService.computeOpenQueueImpactPreview(queueTickets, draftProfile);
    let oldTotalAvoided = 0;
    let oldTotalCostAll = 0;
    let newTotalCostAll = 0;

    const enrichedRows = openQueueTickets.map(ticket => {
      const qty = Math.max(1, ticket.quantity || 1);
      const unitNewPrice = Math.max(
        0,
        ticket.newPartPricePerUnit ||
          resolveCanonicalPriceForPart(ticket.partCode, ticket.partName).unitPrice ||
          0
      );
      const totalAvoided =
        ticket.newPartPriceTotal && ticket.newPartPriceTotal > 0
          ? ticket.newPartPriceTotal
          : Number((unitNewPrice * qty).toFixed(2));
      const oldCost = Number(
        (ticket.totalTrueCost ?? ticket.costBreakdownSnapshot?.step5GrandTotalJobCost ?? 0).toFixed(2)
      );
      const simInput = CostSavingCalculationService.buildTrueJobCostInputFromProfile(draftProfile, {
        totalHours: ticket.laborHours !== undefined && ticket.laborHours > 0 ? ticket.laborHours : 1,
        quantityPieces: qty,
        newPurchasePricePerPiece: unitNewPrice,
        isScrapOrNonRegrindable: false,
        overrides: ticket.costOverrides,
        isEmergency: Boolean(ticket.isEmergency)
      });
      const simOut = CostSavingCalculationService.calculateTrueJobCostStepByStep(simInput);
      const newCost = simOut.step5GrandTotalJobCost;
      const newSaving = Math.max(0, Number((totalAvoided - newCost).toFixed(2)));
      const newRoiPct = newCost > 0 ? Number(((newSaving / newCost) * 100).toFixed(1)) : 0;
      const deltaCost = Number((newCost - oldCost).toFixed(2));

      oldTotalAvoided += totalAvoided;
      oldTotalCostAll += oldCost;
      newTotalCostAll += newCost;

      return {
        ticketId: ticket.id,
        jobCode: ticket.jobCode,
        partName: ticket.partName,
        lineId: ticket.lineId,
        qty,
        hours: ticket.laborHours || 1,
        totalAvoided,
        oldCost,
        newCost,
        deltaCost,
        newSaving,
        newRoiPct
      };
    });

    const oldSavingTotal = Math.max(0, oldTotalAvoided - oldTotalCostAll);
    const newSavingTotal = Math.max(0, oldTotalAvoided - newTotalCostAll);
    const oldAvgRoi = oldTotalCostAll > 0 ? Number(((oldSavingTotal / oldTotalCostAll) * 100).toFixed(1)) : 0;
    const newAvgRoi = newTotalCostAll > 0 ? Number(((newSavingTotal / newTotalCostAll) * 100).toFixed(1)) : 0;

    return {
      ...preview,
      oldTotalAvoided: Number(oldTotalAvoided.toFixed(2)),
      oldAvgRoi,
      newAvgRoi,
      deltaRoi: Number((newAvgRoi - oldAvgRoi).toFixed(1)),
      rows: enrichedRows
    };
  }, [queueTickets, openQueueTickets, draftProfile, resolveCanonicalPriceForPart]);

  // Handlers for loading real records into simulator
  const handleLoadQueueTicket = (ticketId: string) => {
    const t = queueTickets.find(x => x.id === ticketId);
    if (!t) return;
    const qty = Math.max(1, t.quantity || 1);
    const resolved = resolveCanonicalPriceForPart(t.partCode, t.partName);
    const unitPrice =
      t.newPartPricePerUnit && t.newPartPricePerUnit > 0
        ? t.newPartPricePerUnit
        : t.newPartPriceTotal && t.newPartPriceTotal > 0
          ? Number((t.newPartPriceTotal / qty).toFixed(2))
          : resolved.unitPrice;
    const totalHours = Math.max(
      0.1,
      Number((t.laborHours && t.laborHours > 0 ? t.laborHours : draftProfile.defaultMachineHours || 1.5).toFixed(2))
    );
    const setupHrs = Math.min(draftProfile.setupLaborHours, totalHours);
    const directHrs = Number(Math.max(0, totalHours - setupHrs).toFixed(2));

    setDraftProfile(prev => ({
      ...prev,
      defaultMachineHours: totalHours,
      setupLaborHours: setupHrs,
      directLaborHours: directHrs,
      skillGrade: t.costOverrides?.skillGrade || prev.skillGrade,
      overtimeCondition: t.costOverrides?.overtimeCondition || prev.overtimeCondition,
      qcInspectionHours: t.costOverrides?.qcInspectionHours ?? prev.qcInspectionHours
    }));

    setSimContext({
      sourceMode: 'QUEUE',
      sourceId: t.id,
      label: `${t.jobCode} · ${t.partName}`,
      partName: t.partName,
      partCode: t.partCode,
      quantityPieces: qty,
      newPurchasePricePerPiece: unitPrice,
      totalHours,
      isScrap: Boolean(t.isScrapped || t.status === 'SCRAP'),
      recordedCost: t.totalTrueCost,
      recordedSaving: t.netSavingTHB,
      recordedNewValue: t.newPartPriceTotal || unitPrice * qty
    });
    setSaveBanner(null);
  };

  const handleLoadRegrindLog = (logId: string) => {
    const r = regrindLogs.find(x => x.id === logId);
    if (!r) return;
    const qty = Math.max(1, r.quantity || 1);
    const resolved = resolveCanonicalPriceForPart(r.partCode, r.partName);
    const unitPrice =
      r.newPartPriceThb && r.newPartPriceThb > 0
        ? r.newPartPriceThb
        : r.newPartPriceTotal && r.newPartPriceTotal > 0
          ? Number((r.newPartPriceTotal / qty).toFixed(2))
          : resolved.unitPrice;
    const hoursFromMinutes = r.laborTimeMinutes && r.laborTimeMinutes > 0 ? r.laborTimeMinutes / 60 : undefined;
    const totalHours = Math.max(
      0.1,
      Number((r.laborHours && r.laborHours > 0 ? r.laborHours : hoursFromMinutes || draftProfile.defaultMachineHours || 1.5).toFixed(2))
    );
    const setupHrs = Math.min(draftProfile.setupLaborHours, totalHours);
    const directHrs = Number(Math.max(0, totalHours - setupHrs).toFixed(2));
    const isScrap = Boolean(r.isScrappedAfterRegrind || r.status === 'SCRAP' || r.inspectionResult === 'FAILED');

    setDraftProfile(prev => ({
      ...prev,
      defaultMachineHours: totalHours,
      setupLaborHours: setupHrs,
      directLaborHours: directHrs,
      skillGrade: r.costOverrides?.skillGrade || prev.skillGrade,
      overtimeCondition: r.costOverrides?.overtimeCondition || prev.overtimeCondition,
      qcInspectionHours: r.costOverrides?.qcInspectionHours ?? prev.qcInspectionHours
    }));

    setSimContext({
      sourceMode: 'LOG',
      sourceId: r.id,
      label: `${r.jobCode} · ${r.partName}`,
      partName: r.partName,
      partCode: r.partCode,
      quantityPieces: qty,
      newPurchasePricePerPiece: unitPrice,
      totalHours,
      isScrap,
      recordedCost: r.totalTrueCost ?? r.cost ?? r.laborCostThb,
      recordedSaving: r.netSavingTHB ?? r.netSavingThb,
      recordedNewValue: r.newPartPriceTotal ?? unitPrice * qty
    });
    setSaveBanner(null);
  };

  const handleLoadPartMaster = (partCode: string) => {
    const pm = partMasters.find(p => p.partCode === partCode);
    if (!pm) return;
    const resolved = resolveCanonicalPartSpecs(pm, {
      lifeStd: storageService.getLifeStandards().find(
        l => l.configKey?.partCode === pm.partCode || l.partCode === pm.partCode || l.id === pm.partCode
      ),
      regrindStd: storageService.getRegrindMasterStandards().find(
        r => r.partCode === pm.partCode || r.partName?.toUpperCase() === pm.partName.toUpperCase()
      ),
      lineConfigs: storageService.getLineConfigs(),
      exchangeRate: storageService.getUsdExchangeRate()
    });
    const unitPrice = resolved.purchasePriceThb || pm.purchasePriceThb || pm.unitCostThb || 1250;
    const qty = resolved.installedQtyOnLine && resolved.installedQtyOnLine > 0 ? Math.min(10, resolved.installedQtyOnLine) : 1;

    setSimContext({
      sourceMode: 'PART',
      sourceId: pm.partCode,
      label: `${pm.partCode} · ${pm.partName}`,
      partName: pm.partName,
      partCode: pm.partCode,
      quantityPieces: qty,
      newPurchasePricePerPiece: unitPrice,
      totalHours: draftProfile.defaultMachineHours || 1.5,
      isScrap: Boolean(resolved.disposeAfterOneUse || pm.maintenanceType === 'DISPOSE')
    });
    setSaveBanner(null);
  };

  const applyPresetExample = (preset: 'BATCH_DASHBOARD' | 'DIE_SINGLE' | 'SCRAP_CASE') => {
    if (preset === 'BATCH_DASHBOARD') {
      const hrs = 1.5;
      setSimContext({
        sourceMode: 'MANUAL',
        sourceId: 'preset-batch',
        label: isEn ? 'Example 1 · 10-pc Punch Batch' : 'ตัวอย่างที่ 1 · งานพั้นช์ชุด 10 ชิ้น',
        partName: 'BURRING PUNCH (Ø7)',
        partCode: 'DWG-PB-004',
        quantityPieces: 10,
        newPurchasePricePerPiece: 1250,
        totalHours: hrs,
        isScrap: false
      });
      setDraftProfile(prev => {
        const setup = Math.min(0.5, hrs);
        return {
          ...prev,
          defaultMachineHours: hrs,
          setupLaborHours: setup,
          directLaborHours: Number((hrs - setup).toFixed(2))
        };
      });
    } else if (preset === 'DIE_SINGLE') {
      const hrs = 2.5;
      setSimContext({
        sourceMode: 'MANUAL',
        sourceId: 'preset-die',
        label: isEn ? 'Example 2 · Precision Die (1 pc)' : 'ตัวอย่างที่ 2 · งาน Die แม่พิมพ์ (1 ชิ้น)',
        partName: 'CUT OFF DIE (Ø5)',
        partCode: 'DWG-CO-006',
        quantityPieces: 1,
        newPurchasePricePerPiece: 6250,
        totalHours: hrs,
        isScrap: false
      });
      setDraftProfile(prev => {
        const setup = Math.min(0.5, hrs);
        return {
          ...prev,
          defaultMachineHours: hrs,
          setupLaborHours: setup,
          directLaborHours: Number((hrs - setup).toFixed(2))
        };
      });
    } else {
      setSimContext({
        sourceMode: 'MANUAL',
        sourceId: 'preset-scrap',
        label: isEn ? 'Example 3 · Scrap Case (0% ROI)' : 'ตัวอย่างที่ 3 · งานคัดทิ้ง Scrap (ROI 0%)',
        partName: 'CUT OFF DIE (Ø7)',
        partCode: 'DWG-CO-008',
        quantityPieces: 2,
        newPurchasePricePerPiece: 6250,
        totalHours: 0,
        isScrap: true
      });
    }
    setSaveBanner(null);
  };

  // Bidirectional sync for machine / setup / direct hours + simulation context totalHours
  const handleTotalHoursChange = (val: number) => {
    const clean = Math.max(0, Number((val || 0).toFixed(2)));
    setSimContext(prev => ({ ...prev, totalHours: clean }));
    setDraftProfile(prev => {
      const nextSetup = clean < prev.setupLaborHours ? clean : prev.setupLaborHours;
      const nextDirect = Number(Math.max(0, clean - nextSetup).toFixed(2));
      return {
        ...prev,
        defaultMachineHours: clean,
        setupLaborHours: nextSetup,
        directLaborHours: nextDirect
      };
    });
  };

  const handleSetupHoursChange = (val: number) => {
    const cleanSetup = Math.max(0, Number((val || 0).toFixed(2)));
    setDraftProfile(prev => {
      const nextTotal = Number((cleanSetup + prev.directLaborHours).toFixed(2));
      setSimContext(ctx => ({ ...ctx, totalHours: nextTotal }));
      return {
        ...prev,
        setupLaborHours: cleanSetup,
        defaultMachineHours: nextTotal
      };
    });
  };

  const handleDirectHoursChange = (val: number) => {
    const cleanDirect = Math.max(0, Number((val || 0).toFixed(2)));
    setDraftProfile(prev => {
      const nextTotal = Number((prev.setupLaborHours + cleanDirect).toFixed(2));
      setSimContext(ctx => ({ ...ctx, totalHours: nextTotal }));
      return {
        ...prev,
        directLaborHours: cleanDirect,
        defaultMachineHours: nextTotal
      };
    });
  };

  const handleSkillAllowanceChange = (grade: TechnicianSkillGrade, val: number) => {
    const clean = Math.max(0, Number(val) || 0);
    setDraftProfile(prev => ({
      ...prev,
      skillAllowances: {
        ...prev.skillAllowances,
        [grade]: clean
      }
    }));
  };

  const handleSelectProfile = (id: string) => {
    const target = profiles.find(p => p.id === id);
    if (!target) return;
    setSelectedProfileId(id);
    setDraftProfile(JSON.parse(JSON.stringify(target)));
    setSimContext(prev => ({ ...prev, totalHours: target.defaultMachineHours || prev.totalHours }));
    setFormError(null);
    setSaveBanner(null);
  };

  const handleDiscardEdits = () => {
    if (!selectedSavedProfile) return;
    setDraftProfile(JSON.parse(JSON.stringify(selectedSavedProfile)));
    setSimContext(prev => ({ ...prev, totalHours: selectedSavedProfile.defaultMachineHours || prev.totalHours }));
    setFormError(null);
    setSaveBanner(null);
  };

  const validateDraft = (): string | null => {
    if (!draftProfile.name.trim()) {
      return isEn ? 'Profile name cannot be empty.' : 'กรุณาระบุชื่อโปรไฟล์ Factor';
    }
    if (!Number.isFinite(draftProfile.usefulLifeHours) || draftProfile.usefulLifeHours <= 0) {
      return isEn ? 'Useful life hours must be greater than 0.' : 'อายุใช้งานเครื่องจักรต้องมากกว่า 0 ชม.';
    }
    return null;
  };

  const handleSaveAllFactors = (recalculateOpenQueue: boolean) => {
    setFormError(null);
    setSaveBanner(null);
    const err = validateDraft();
    if (err) {
      setFormError(err);
      return;
    }

    const res = costSavingService.saveTrueCostProfile(draftProfile, {
      makeActive: true,
      updatedBy: 'User Guide ROI Simulator',
      revisionSummary: recalculateOpenQueue
        ? `Updated from ROI Guide & recalculated open queue (${draftProfile.name})`
        : `Updated central factor profile from ROI Guide (${draftProfile.name})`
    });

    if (!res.success || !res.profile) {
      setFormError(res.message);
      return;
    }

    let queueMsg = '';
    if (recalculateOpenQueue) {
      const recalc = regrindService.recalculateOpenQueueTicketsWithProfile(res.profile);
      queueMsg = isEn
        ? ` Recalculated ${recalc.updatedCount} of ${recalc.totalOpenCount} open queue jobs (${formatThb(recalc.oldTotalCost)} → ${formatThb(recalc.newTotalCost)}).`
        : ` อัปเดตต้นทุนคิวงานเปิดอยู่ ${recalc.updatedCount}/${recalc.totalOpenCount} ใบงาน (${formatThb(recalc.oldTotalCost)} → ${formatThb(recalc.newTotalCost)}) แล้ว`;
    }

    const { nextProfiles, nextActiveId } = syncFromServices();
    const saved = nextProfiles.find(p => p.id === res.profile!.id) || res.profile;
    setSelectedProfileId(saved.id);
    setActiveProfileId(nextActiveId);
    setDraftProfile(JSON.parse(JSON.stringify(saved)));

    setSaveBanner(
      isEn
        ? `Saved all factors to active profile "${saved.name}".${queueMsg}`
        : `บันทึก Factor ทั้งหมดเป็นค่ากลาง "${saved.name}" เรียบร้อยแล้ว${queueMsg}`
    );
  };

  const handleCreateNewProfile = () => {
    setFormError(null);
    const trimmed = newProfileName.trim();
    if (!trimmed) {
      setFormError(isEn ? 'Enter a new profile name.' : 'กรุณากรอกชื่อโปรไฟล์ใหม่');
      return;
    }
    const candidate: TrueCostFactorProfile = {
      ...JSON.parse(JSON.stringify(draftProfile)),
      id: `profile-${Date.now()}`,
      name: trimmed,
      description: newProfileDesc.trim(),
      isDefault: false,
      isSystemPreset: false,
      revisionHistory: []
    };
    const res = costSavingService.saveTrueCostProfile(candidate, {
      makeActive: false,
      updatedBy: 'User Guide ROI Simulator',
      revisionSummary: `Created profile "${trimmed}" from ROI Guide`
    });
    if (!res.success || !res.profile) {
      setFormError(res.message);
      return;
    }
    syncFromServices();
    setSelectedProfileId(res.profile.id);
    setDraftProfile(JSON.parse(JSON.stringify(res.profile)));
    setNewProfileName('');
    setNewProfileDesc('');
    setShowNewProfileForm(false);
    setSaveBanner(
      isEn ? `Created profile "${res.profile.name}".` : `สร้างโปรไฟล์ใหม่ "${res.profile.name}" เรียบร้อยแล้ว`
    );
  };

  const skillGrades: { id: TechnicianSkillGrade; label: string }[] = [
    { id: 'GRADE_C', label: 'C · Junior' },
    { id: 'GRADE_B', label: 'B · Standard' },
    { id: 'GRADE_A', label: 'A · Senior' },
    { id: 'GRADE_S', label: 'S · Master' }
  ];

  const otOptions: { id: OvertimeMultiplierType; labelTh: string; labelEn: string }[] = [
    { id: 'NORMAL', labelTh: 'ปกติ (1.0x)', labelEn: 'Normal (1.0x)' },
    { id: 'OT_1_5X', labelTh: 'OT วันธรรมดา (1.5x)', labelEn: 'Weekday OT (1.5x)' },
    { id: 'OT_2_0X', labelTh: 'OT วันหยุด (2.0x)', labelEn: 'Weekend (2.0x)' },
    { id: 'OT_3_0X', labelTh: 'OT นักขัตฤกษ์ (3.0x)', labelEn: 'Holiday OT (3.0x)' }
  ];

  const roiDeltaVsBaseline = Number((simResult.roiPct - baselineResult.roiPct).toFixed(1));
  const costDeltaVsBaseline = Number(
    (simResult.step5GrandTotalJobCost - baselineResult.step5GrandTotalJobCost).toFixed(2)
  );
  const hourlyDepreciation =
    draftProfile.usefulLifeHours > 0
      ? Number((draftProfile.machineAssetValueThb / draftProfile.usefulLifeHours).toFixed(2))
      : 0;
  const hourlyElectricity = Number(
    (draftProfile.ratedPowerKw * (draftProfile.loadFactorPercent / 100) * draftProfile.electricityPricePerKwh).toFixed(2)
  );

  return (
    <section
      id="roi-guide-calculator"
      className="rounded-2xl bg-[#0c1018]/95 border border-purple-500/30 p-4 sm:p-6 space-y-6"
    >
      {/* ================================================================= */}
      {/* SUB-SECTION HEADER & QUICK NAVIGATION                              */}
      {/* ================================================================= */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-white/10 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-purple-300">
            <span className="inline-flex items-center gap-1.5 font-bold uppercase tracking-wider">
              <TrendingUp className="w-3.5 h-3.5" />
              {isEn ? 'Sub-Section · ROI Principles & Factor Simulator' : 'หัวข้อย่อย · การคำนวณ ROI & ตัวจำลอง Factor'}
            </span>
            <span className="text-slate-600">·</span>
            <span className="text-emerald-300">
              {isEn
                ? `Active Profile: ${activeSavedProfile?.name || '-'}`
                : `โปรไฟล์กลางที่ใช้อยู่: ${activeSavedProfile?.name || '-'}`}
            </span>
            {isDirty && (
              <>
                <span className="text-slate-600">·</span>
                <span className="text-amber-300 font-bold">
                  {isEn ? 'Draft modified (unsaved)' : 'แก้ไขค่าแล้ว (ยังไม่บันทึก)'}
                </span>
              </>
            )}
          </div>
          <h2 className="text-base sm:text-lg font-extrabold text-white tracking-tight">
            {isEn
              ? 'How ROI % Is Calculated — Formula Guide, Worked Examples & Live Central Factor Editor'
              : 'หลักการคำนวณ ROI % · ตัวอย่างคำนวณทีละขั้น · ปรับค่า Factor ทั้งหมดเชื่อมงานจริง'}
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed max-w-4xl">
            {isEn
              ? 'Uses the exact 5-Step True Cost engine behind the Cost & ROI Dashboard. Load a live queue ticket, repair log, or Part Master item below, tune any machine/labor/consumable/QC factor, preview open-queue impact, and save directly to the central database.'
              : 'ใช้สูตรคำนวณต้นทุน 5 ขั้นตอนชุดเดียวกับหน้าแดชบอร์ด Cost & ROI สามารถเลือกใบงานจริงจากคิว ประวัติซ่อม หรือ Part Master มาทดสอบปรับ Factor ทุกตัว ดูผลกระทบก่อน-หลัง และกดบันทึกเข้าฐานข้อมูลกลางได้ทันที'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onNavigate && (
            <>
              <button
                type="button"
                onClick={() => onNavigate('cost-saving-management')}
                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-white/15 text-xs font-semibold text-purple-300 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>{isEn ? 'Cost Dashboard' : 'เปิดหน้า Cost & ROI'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('cost-rate-master')}
                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-white/15 text-xs font-semibold text-cyan-300 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>{isEn ? 'Rate Master' : 'หน้าอัตราเครื่องจักร'}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </>
          )}
        </div>
      </div>

      {/* ================================================================= */}
      {/* PART A: CORE ROI EQUATIONS & ROI % VS SAVING % COMPARISON         */}
      {/* ================================================================= */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-white">
            <Calculator className="w-4 h-4 text-cyan-400" />
            <span>
              {isEn
                ? '1. Core Equations: What Is ROI % vs Saving %?'
                : '1. หลักการและสมการหลัก: ความต่างระหว่าง ROI % กับ Saving %'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-slate-400 font-mono mr-1">
              {isEn ? 'Worked Presets:' : 'เลือกดูตัวอย่าง:'}
            </span>
            <button
              type="button"
              onClick={() => applyPresetExample('BATCH_DASHBOARD')}
              className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-white/15 text-[11px] font-semibold text-cyan-300 cursor-pointer whitespace-nowrap shrink-0"
            >
              {isEn ? 'Ex 1: Punch 10 pcs' : 'ตัวอย่าง 1: พั้นช์ 10 ชิ้น'}
            </button>
            <button
              type="button"
              onClick={() => applyPresetExample('DIE_SINGLE')}
              className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-white/15 text-[11px] font-semibold text-emerald-300 cursor-pointer whitespace-nowrap shrink-0"
            >
              {isEn ? 'Ex 2: Die 1 pc' : 'ตัวอย่าง 2: Die 1 ชิ้น'}
            </button>
            <button
              type="button"
              onClick={() => applyPresetExample('SCRAP_CASE')}
              className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-white/15 text-[11px] font-semibold text-rose-300 cursor-pointer whitespace-nowrap shrink-0"
            >
              {isEn ? 'Ex 3: Scrap (0%)' : 'ตัวอย่าง 3: คัดทิ้ง Scrap'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {/* Formula 1: Avoided & Net Saving */}
          <div className="p-3.5 rounded-xl bg-[#080c15] border border-white/10 space-y-2">
            <div className="text-[11px] font-mono uppercase tracking-wide text-slate-400">
              {isEn ? 'Step A · Value Avoided & Net Saving' : 'ขั้น A · มูลค่าซื้อใหม่ & ประหยัดสุทธิ'}
            </div>
            <div className="font-mono tabular-nums text-xs text-slate-200 space-y-1">
              <div>
                {isEn ? 'New Value' : 'มูลค่าซื้อใหม่'} = <span className="text-sky-300">{isEn ? 'Unit Price × Qty' : 'ราคาใหม่ต่อชิ้น × จำนวน'}</span>
              </div>
              <div>
                {isEn ? 'Net Saving' : 'ประหยัดสุทธิ'} = <span className="text-emerald-300">{isEn ? 'New Value − Total Repair Cost' : 'มูลค่าซื้อใหม่ − ต้นทุนซ่อมรวม'}</span>
              </div>
            </div>
            <div className="pt-2 border-t border-white/10 font-mono tabular-nums text-[11px] text-slate-400">
              {isEn ? 'Current sim:' : 'จากตัวจำลอง:'}{' '}
              <span className="text-sky-300">{formatThb(simResult.avoidedValue)}</span> −{' '}
              <span className="text-amber-300">{formatThb(simResult.step5GrandTotalJobCost)}</span> ={' '}
              <span className={simResult.netSaving >= 0 ? 'text-emerald-300 font-bold' : 'text-rose-400 font-bold'}>
                {formatThb(simResult.netSaving)}
              </span>
            </div>
          </div>

          {/* Formula 2: Saving % */}
          <div className="p-3.5 rounded-xl bg-[#080c15] border border-emerald-500/25 space-y-2">
            <div className="text-[11px] font-mono uppercase tracking-wide text-emerald-300">
              {isEn ? 'Metric 1 · Saving % (vs New Purchase)' : 'ค่าที่ 1 · Saving % (เทียบราคาซื้อใหม่)'}
            </div>
            <div className="font-mono tabular-nums text-xs text-white">
              Saving % = (<span className="text-emerald-300">Net Saving</span> ÷{' '}
              <span className="text-sky-300">{isEn ? 'New Value' : 'มูลค่าซื้อใหม่'}</span>) × 100
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              {isEn
                ? 'Shows what percentage of new procurement budget was saved (capped < 100%). Example on Dashboard: ฿12,791.36 ÷ ฿15,623.72 = 81.9%.'
                : 'บอกสัดส่วนที่ประหยัดงบซื้อใหม่ได้กี่เปอร์เซ็นต์ (ไม่เกิน 100%) เช่น หน้าหลัก: ฿12,791.36 ÷ ฿15,623.72 = 81.9%'}
            </p>
            <div className="pt-2 border-t border-white/10 font-mono tabular-nums text-[11px] text-emerald-300 font-bold">
              {simResult.avoidedValue > 0 && !simContext.isScrap
                ? `(${formatThb(simResult.netSaving)} ÷ ${formatThb(simResult.avoidedValue)}) × 100 = ${simResult.savingPct.toFixed(1)}%`
                : '0.0%'}
            </div>
          </div>

          {/* Formula 3: ROI % */}
          <div className="p-3.5 rounded-xl bg-[#080c15] border border-purple-500/35 space-y-2">
            <div className="text-[11px] font-mono uppercase tracking-wide text-purple-300">
              {isEn ? 'Metric 2 · ROI % (Return on Repair Cost)' : 'ค่าที่ 2 · ROI % (ผลตอบแทนต่อทุนซ่อม)'}
            </div>
            <div className="font-mono tabular-nums text-xs text-white">
              ROI % = (<span className="text-emerald-300">Net Saving</span> ÷{' '}
              <span className="text-amber-300">{isEn ? 'Total Repair Cost' : 'ต้นทุนซ่อมจริง'}</span>) × 100
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              {isEn
                ? 'Measures return earned per ฿1 spent regrinding. Example on Dashboard: ฿12,791.36 ÷ ฿2,832.36 × 100 = 451.6% (each ฿1 saves ฿4.52).'
                : 'วัดว่าเงินซ่อมที่จ่ายไปทุก ฿1 สร้างยอดประหยัดสุทธิกลับมาได้กี่ % (เกิน 100% ได้) เช่น ฿12,791.36 ÷ ฿2,832.36 × 100 = 451.6%'}
            </p>
            <div className="pt-2 border-t border-white/10 font-mono tabular-nums text-[11px] text-purple-300 font-bold">
              {simResult.step5GrandTotalJobCost > 0 && !simContext.isScrap
                ? `(${formatThb(simResult.netSaving)} ÷ ${formatThb(simResult.step5GrandTotalJobCost)}) × 100 = ${simResult.roiPct.toFixed(1)}%`
                : isEn
                  ? '0.0% (Scrap / Zero repair cost)'
                  : '0.0% (งานคัดทิ้ง / ต้นทุนซ่อมเป็น 0)'}
            </div>
          </div>
        </div>

        {/* Scrap policy note */}
        <div className="p-3 rounded-xl bg-rose-950/20 border border-rose-500/25 flex items-start gap-2.5 text-xs text-slate-300">
          <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
          <div className="leading-relaxed">
            <strong className="text-rose-300">
              {isEn ? 'SCRAP / Non-Regrindable Rule: ' : 'ข้อยกเว้นกรณีคัดทิ้ง (SCRAP / ใช้ครั้งเดียวทิ้ง): '}
            </strong>
            {isEn
              ? 'Scrapped jobs or non-regrindable items always return Total Repair Cost = ฿0, Net Saving = ฿0, Saving % = 0%, and ROI % = 0%. Instead, the system records Replacement Cost (Price × Qty) and Premature Scrap Loss separately.'
              : 'งานที่คัดทิ้ง (SCRAP) หรือชิ้นส่วนห้ามเจียรซ่อม ระบบจะตั้ง ต้นทุนซ่อม = ฿0, Net Saving = ฿0 และ ROI = 0% เสมอ เพื่อไม่ให้เกิดยอดประหยัดลวง และจะบันทึกแยกเป็น "มูลค่าจัดซื้อทดแทน" และ "มูลค่าความเสียหายก่อนครบอายุ" แทน'}
          </div>
        </div>
      </div>

      {/* ================================================================= */}
      {/* PART B: LIVE WORKED CALCULATION (STEPS 1-5 WITH SUBSTITUTED MATH) */}
      {/* ================================================================= */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-white">
            <Sparkles className="w-4 h-4 text-emerald-400" />
            <span>
              {isEn
                ? `2. Live Step-by-Step Worked Calculation — ${simContext.partName} (${simContext.quantityPieces} pcs)`
                : `2. ตัวอย่างแทนค่าคำนวณสดทีละขั้น (Step 1–5) — ${simContext.partName} (${simContext.quantityPieces} ชิ้น)`}
            </span>
          </div>
          <span className="text-[11px] font-mono text-slate-400 tabular-nums">
            {isEn ? 'Total Hours:' : 'เวลาทำงานรวม:'} {simContext.totalHours} {isEn ? 'hr' : 'ชม.'} ·{' '}
            {isEn ? 'New Unit Price:' : 'ราคาซื้อใหม่:'} {formatThb(simContext.newPurchasePricePerPiece)}/
            {isEn ? 'pc' : 'ชิ้น'}
          </span>
        </div>

        {/* 4 Summary Telemetry Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3 rounded-xl bg-[#080c15] border border-white/10">
            <div className="text-[11px] text-slate-400 font-medium">
              {isEn ? 'Total Repair Cost (Step 1–4)' : 'ต้นทุนซ่อมเจียรจริง (รวมขั้น 1–4)'}
            </div>
            <div className="mt-1 flex items-baseline justify-between gap-2 font-mono tabular-nums">
              <span className="text-lg font-extrabold text-amber-300">
                {formatThb(simResult.step5GrandTotalJobCost)}
              </span>
              {Math.abs(costDeltaVsBaseline) >= 0.01 && (
                <span
                  className={`text-[11px] font-bold ${
                    costDeltaVsBaseline > 0 ? 'text-rose-400' : 'text-emerald-400'
                  }`}
                >
                  {costDeltaVsBaseline > 0 ? '+' : ''}
                  {formatThb(costDeltaVsBaseline)}
                </span>
              )}
            </div>
            <div className="text-[10.5px] font-mono tabular-nums text-slate-500 mt-0.5">
              {formatThb(simResult.step5CostPerPiece)} / {isEn ? 'pc' : 'ชิ้น'}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-[#080c15] border border-white/10">
            <div className="text-[11px] text-slate-400 font-medium">
              {isEn ? 'New Purchase Value Avoided' : 'มูลค่าซื้อใหม่ที่ทดแทนได้'}
            </div>
            <div className="mt-1 font-mono tabular-nums text-lg font-extrabold text-sky-300">
              {formatThb(simResult.avoidedValue)}
            </div>
            <div className="text-[10.5px] font-mono tabular-nums text-slate-500 mt-0.5">
              {formatThb(simContext.newPurchasePricePerPiece)} × {simContext.quantityPieces} {isEn ? 'pcs' : 'ชิ้น'}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-[#080c15] border border-emerald-500/25">
            <div className="text-[11px] text-slate-400 font-medium">
              {isEn ? 'Net Saving & Saving %' : 'ยอดประหยัดสุทธิ (Net Saving)'}
            </div>
            <div className="mt-1 flex items-baseline justify-between gap-2 font-mono tabular-nums">
              <span
                className={`text-lg font-extrabold ${
                  simResult.netSaving > 0 ? 'text-emerald-300' : simContext.isScrap ? 'text-slate-400' : 'text-rose-400'
                }`}
              >
                {formatThb(simResult.netSaving)}
              </span>
              <span className="text-xs font-bold text-emerald-400">
                {simResult.savingPct.toFixed(1)}%
              </span>
            </div>
            <div className="text-[10.5px] font-mono tabular-nums text-slate-500 mt-0.5">
              {simContext.isScrap
                ? isEn
                  ? 'Scrap item: excluded from saving'
                  : 'งานคัดทิ้ง: ไม่นำมานับยอดประหยัด'
                : simResult.netSaving <= 0
                  ? isEn
                    ? 'Cost ≥ New Price (Consider Replace)'
                    : 'ต้นทุนซ่อม ≥ ซื้อใหม่ (ควรพิจารณาเปลี่ยน)'
                  : isEn
                    ? `${(100 - simResult.savingPct).toFixed(1)}% cost ratio vs new`
                    : `สัดส่วนต้นทุน ${(100 - simResult.savingPct).toFixed(1)}% ของราคาใหม่`}
            </div>
          </div>

          <div className="p-3 rounded-xl bg-[#080c15] border border-purple-500/35">
            <div className="text-[11px] text-purple-300 font-medium">
              {isEn ? 'Calculated ROI %' : 'ผลตอบแทนการซ่อม (ROI %)'}
            </div>
            <div className="mt-1 flex items-baseline justify-between gap-2 font-mono tabular-nums">
              <span className="text-lg font-extrabold text-purple-300">
                {simResult.roiPct.toFixed(1)}%
              </span>
              {Math.abs(roiDeltaVsBaseline) >= 0.1 && (
                <span
                  className={`text-[11px] font-bold ${
                    roiDeltaVsBaseline >= 0 ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {roiDeltaVsBaseline >= 0 ? '+' : ''}
                  {roiDeltaVsBaseline.toFixed(1)}%
                </span>
              )}
            </div>
            <div className="text-[10.5px] font-mono tabular-nums text-slate-500 mt-0.5">
              {!simContext.isScrap && simResult.step5GrandTotalJobCost > 0
                ? isEn
                  ? `Every ฿1 spent returns ฿${(simResult.netSaving / simResult.step5GrandTotalJobCost).toFixed(2)}`
                  : `จ่ายซ่อม ฿1 ได้ประหยัด ฿${(simResult.netSaving / simResult.step5GrandTotalJobCost).toFixed(2)}`
                : isEn
                  ? 'Baseline comparison'
                  : 'เทียบกับโปรไฟล์มาตรฐานเดิม'}
            </div>
          </div>
        </div>

        {/* Worked Step 1-5 Equation Table */}
        <div className="rounded-xl bg-[#080c15] border border-white/10 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[11px] font-mono text-slate-400 bg-white/[0.02]">
                  <th className="py-2.5 px-3 w-36">{isEn ? 'Step' : 'ขั้นตอน'}</th>
                  <th className="py-2.5 px-3">{isEn ? 'Formula & Substituted Values' : 'สูตรและตัวเลขแทนค่าจริงจาก Factor'}</th>
                  <th className="py-2.5 px-3 text-right w-32">{isEn ? 'Result (THB)' : 'ผลลัพธ์ (บาท)'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 font-mono tabular-nums">
                <tr>
                  <td className="py-2.5 px-3 font-sans font-bold text-cyan-300">
                    Step 1 · {isEn ? 'Machine & Power' : 'เครื่องจักร & ไฟ'}
                  </td>
                  <td className="py-2.5 px-3 text-slate-300 text-[11px]">
                    ({formatThb(hourlyDepreciation, 2)}/h {isEn ? 'Depr' : 'เสื่อม'} + {formatThb(hourlyElectricity, 2)}/h{' '}
                    {isEn ? 'Elec' : 'ไฟ'} [{draftProfile.ratedPowerKw}kW×{draftProfile.loadFactorPercent}%×฿{draftProfile.electricityPricePerKwh}] +{' '}
                    {formatThb(draftProfile.maintenanceReservePerHour, 2)}/h PM) × {simContext.totalHours}h
                  </td>
                  <td className="py-2.5 px-3 text-right font-bold text-cyan-300">
                    {formatThb(simResult.step1TotalMachineAndPower)}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-3 font-sans font-bold text-purple-300">
                    Step 2 · {isEn ? 'Labor & OT' : 'ค่าแรง, ทักษะ, OT'}
                  </td>
                  <td className="py-2.5 px-3 text-slate-300 text-[11px]">
                    {draftProfile.includesLaborInMachineRate ? (
                      <span>
                        Setup ({draftProfile.setupLaborHours}h × ฿{simResult.effectiveOtRatePerHour}) ={' '}
                        {formatThb(simResult.step2SetupLaborCost)} · Direct = ฿0{' '}
                        <span className="text-amber-300">
                          [{isEn ? 'Included in Machine Rate' : 'ป้องกันคิดซ้ำกับค่าเครื่อง'}]
                        </span>
                      </span>
                    ) : (
                      <span>
                        (Base ฿{draftProfile.baseLaborRatePerHour} + Skill ฿{simResult.skillAllowancePerHour}) × OT{' '}
                        {simResult.otMultiplier}x = ฿{simResult.effectiveOtRatePerHour}/h × (Setup{' '}
                        {simResult.effectiveSetupHours ?? draftProfile.setupLaborHours}h + Direct{' '}
                        {simResult.effectiveDirectHours ?? draftProfile.directLaborHours}h)
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 text-right font-bold text-purple-300">
                    {formatThb(simResult.step2TotalLaborCost)}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-3 font-sans font-bold text-amber-300">
                    Step 3 · {isEn ? 'Consumables' : 'หินเจียร & สิ้นเปลือง'}
                  </td>
                  <td className="py-2.5 px-3 text-slate-300 text-[11px]">
                    CBN {formatThb(draftProfile.wheelWearCostPerJob)} + Dress {formatThb(draftProfile.dressingToolWearCost)} + Sundries{' '}
                    {formatThb(draftProfile.consumableSundriesCost)} + Coolant {formatThb(draftProfile.coolantCostPerJob)}{' '}
                    <span className="text-slate-500">({isEn ? 'per job' : 'ต่อใบงาน'})</span>
                  </td>
                  <td className="py-2.5 px-3 text-right font-bold text-amber-300">
                    {formatThb(simResult.step3TotalConsumables)}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-3 font-sans font-bold text-emerald-300">
                    Step 4 · {isEn ? 'QC & Overhead' : 'QC & โสหุ้ย'}
                  </td>
                  <td className="py-2.5 px-3 text-slate-300 text-[11px]">
                    (QC {draftProfile.qcInspectionHours}h × ฿{draftProfile.qcHourlyRate}/h) + Overhead{' '}
                    {formatThb(draftProfile.shopfloorOverheadFixedThb)}
                  </td>
                  <td className="py-2.5 px-3 text-right font-bold text-emerald-300">
                    {formatThb(simResult.step4TotalQcAndOverhead)}
                  </td>
                </tr>
                <tr className="bg-white/[0.03]">
                  <td className="py-2.5 px-3 font-sans font-extrabold text-white">
                    Step 5 · {isEn ? 'Total & ROI %' : 'รวมสุทธิ & ROI %'}
                  </td>
                  <td className="py-2.5 px-3 text-[11px] text-slate-200">
                    Total = {formatThb(simResult.step5GrandTotalJobCost)} · Saving ={' '}
                    <span className="text-emerald-300">{formatThb(simResult.netSaving)}</span> ({simResult.savingPct.toFixed(1)}%) ·{' '}
                    <span className="text-purple-300 font-bold">ROI = {simResult.roiPct.toFixed(1)}%</span>
                  </td>
                  <td className="py-2.5 px-3 text-right font-extrabold text-purple-300">
                    {simResult.roiPct.toFixed(1)}% ROI
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* ================================================================= */}
      {/* PART C: REAL RECORD LINKER + ALL-FACTOR WORKBENCH                 */}
      {/* ================================================================= */}
      <div className="space-y-4 pt-2 border-t border-white/10">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-bold text-white">
            <Sliders className="w-4 h-4 text-purple-400" />
            <span>
              {isEn
                ? '3. Link Real Job / Part Master & Tune All Cost Factors'
                : '3. เชื่อมโยงใบงานจริง / Part Master และปรับตั้งค่า Factor ทั้งหมด'}
            </span>
          </div>

          {/* Real Record Source Linker Bar */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg bg-[#080c15] border border-white/10 p-0.5 text-[11px] font-semibold">
              {([
                { id: 'QUEUE', th: `คิวงาน (${queueTickets.length})`, en: `Queue (${queueTickets.length})` },
                { id: 'LOG', th: `ประวัติซ่อม (${regrindLogs.length})`, en: `Logs (${regrindLogs.length})` },
                { id: 'PART', th: `Part Master (${partMasters.length})`, en: `Parts (${partMasters.length})` },
                { id: 'MANUAL', th: 'กำหนดเอง', en: 'Manual' }
              ] as const).map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSimContext(prev => ({ ...prev, sourceMode: tab.id }))}
                  className={`px-2.5 py-1 rounded-md cursor-pointer transition-colors whitespace-nowrap shrink-0 ${
                    simContext.sourceMode === tab.id
                      ? 'bg-purple-500/25 text-purple-200 border border-purple-400/40'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {isEn ? tab.en : tab.th}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Real Job Picker Row + Job Benchmark Overrides */}
        <div className="p-3.5 rounded-xl bg-[#080c15] border border-white/10 space-y-3">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-end">
            {simContext.sourceMode !== 'MANUAL' && (
              <>
                <div className="lg:col-span-3">
                  <label className="text-[11px] font-mono text-slate-400 block mb-1">
                    {isEn ? 'Search job / part code' : 'ค้นหาเลขใบงาน / ชื่อพาร์ท'}
                  </label>
                  <input
                    type="text"
                    value={recordSearch}
                    onChange={e => setRecordSearch(e.target.value)}
                    placeholder={isEn ? 'e.g. RGD- or BURRING...' : 'เช่น RGD-, BURRING, DIE...'}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-white/15 text-xs text-white focus:border-purple-400 focus:outline-none"
                  />
                </div>
                <div className="lg:col-span-9">
                  <label className="text-[11px] font-mono text-purple-300 block mb-1">
                    {simContext.sourceMode === 'QUEUE'
                      ? isEn
                        ? 'Select Real Queue Work Ticket'
                        : 'เลือกใบงานจริงจากตารางคิวเจียร'
                      : simContext.sourceMode === 'LOG'
                        ? isEn
                          ? 'Select Historical Repair Log'
                          : 'เลือกใบงานจริงจากประวัติงานซ่อม'
                        : isEn
                          ? 'Select Part Master Item'
                          : 'เลือกชิ้นส่วนจากทะเบียน Part Master'}
                  </label>
                  <select
                    value=""
                    onChange={e => {
                      const val = e.target.value;
                      if (!val) return;
                      if (simContext.sourceMode === 'QUEUE') handleLoadQueueTicket(val);
                      else if (simContext.sourceMode === 'LOG') handleLoadRegrindLog(val);
                      else if (simContext.sourceMode === 'PART') handleLoadPartMaster(val);
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-purple-500/40 text-xs text-white font-semibold focus:border-purple-400 focus:outline-none cursor-pointer"
                  >
                    <option value="">
                      {isEn
                        ? `-- Click to load record (Current: ${simContext.label}) --`
                        : `-- กดเพื่อดึงข้อมูลจริงเข้าตัวจำลอง (ปัจจุบัน: ${simContext.label}) --`}
                    </option>
                    {simContext.sourceMode === 'QUEUE' &&
                      searchableQueue.map(t => (
                        <option key={t.id} value={t.id}>
                          {t.jobCode} · {t.partName} ({t.lineId}) · {t.quantity || 1} pcs · {t.laborHours || 1}h [{t.status}]
                        </option>
                      ))}
                    {simContext.sourceMode === 'LOG' &&
                      searchableLogs.map(r => (
                        <option key={r.id} value={r.id}>
                          {r.jobCode} · {r.partName} ({r.lineId}) · {r.regrindDate || '-'} · {r.quantity || 1} pcs [
                          {r.status || 'RECORDED'}]
                        </option>
                      ))}
                    {simContext.sourceMode === 'PART' &&
                      searchableParts.map(pm => (
                        <option key={pm.partCode} value={pm.partCode}>
                          {pm.partCode} · {pm.partName} · ฿{(pm.purchasePriceThb || pm.unitCostThb || 0).toLocaleString()}
                        </option>
                      ))}
                  </select>
                </div>
              </>
            )}
          </div>

          {/* Editable Job Parameters (Part Name, Qty, New Unit Price, Total Hours, Scrap Toggle) */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-12 gap-2.5 pt-2 border-t border-white/10 items-end">
            <div className="col-span-2 sm:col-span-3 lg:col-span-4">
              <label className="text-[10.5px] font-mono text-slate-400 block mb-1">
                {isEn ? 'Simulated Part Name' : 'ชื่อชิ้นส่วนที่กำลังจำลอง'}
              </label>
              <input
                type="text"
                value={simContext.partName}
                onChange={e => setSimContext(prev => ({ ...prev, partName: e.target.value }))}
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-white/15 text-xs text-white font-semibold focus:border-cyan-400 focus:outline-none"
              />
            </div>
            <div className="lg:col-span-2">
              <label className="text-[10.5px] font-mono text-slate-400 block mb-1">
                {isEn ? 'Quantity (pcs)' : 'จำนวนชิ้นงาน (Qty)'}
              </label>
              <input
                type="number"
                min={1}
                step={1}
                value={simContext.quantityPieces}
                onChange={e =>
                  setSimContext(prev => ({
                    ...prev,
                    quantityPieces: Math.max(1, parseInt(e.target.value, 10) || 1)
                  }))
                }
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-white/15 text-xs text-cyan-300 font-mono font-bold tabular-nums focus:border-cyan-400 focus:outline-none"
              />
            </div>
            <div className="lg:col-span-2">
              <label className="text-[10.5px] font-mono text-slate-400 block mb-1">
                {isEn ? 'New Price / pc (฿)' : 'ราคาซื้อใหม่/ชิ้น (฿)'}
              </label>
              <input
                type="number"
                min={0}
                step={50}
                value={simContext.newPurchasePricePerPiece}
                onChange={e =>
                  setSimContext(prev => ({
                    ...prev,
                    newPurchasePricePerPiece: Math.max(0, parseFloat(e.target.value) || 0)
                  }))
                }
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-white/15 text-xs text-sky-300 font-mono font-bold tabular-nums focus:border-cyan-400 focus:outline-none"
              />
            </div>
            <div className="lg:col-span-2">
              <label className="text-[10.5px] font-mono text-slate-400 block mb-1">
                {isEn ? 'Total Hours (hr)' : 'ชั่วโมงซ่อมรวม (ชม.)'}
              </label>
              <input
                type="number"
                min={0}
                step={0.1}
                value={simContext.totalHours}
                onChange={e => handleTotalHoursChange(parseFloat(e.target.value) || 0)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-950 border border-white/15 text-xs text-emerald-300 font-mono font-bold tabular-nums focus:border-cyan-400 focus:outline-none"
              />
            </div>
            <div className="lg:col-span-2 flex items-center h-[34px]">
              <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={simContext.isScrap}
                  onChange={e => setSimContext(prev => ({ ...prev, isScrap: e.target.checked }))}
                  className="rounded border-white/20 bg-slate-950 text-rose-500 focus:ring-0 cursor-pointer"
                />
                <span className={simContext.isScrap ? 'text-rose-300 font-bold' : ''}>
                  {isEn ? 'Scrap Job' : 'จำลองงานคัดทิ้ง'}
                </span>
              </label>
            </div>
          </div>

          {/* Recorded snapshot comparison if loaded from real Queue / Log */}
          {simContext.recordedCost !== undefined && (
            <div className="pt-2 border-t border-white/10 flex flex-wrap items-center gap-4 text-[11px] font-mono tabular-nums text-slate-400">
              <span>
                {isEn ? 'Saved in Record:' : 'ค่าที่บันทึกไว้เดิมในใบงาน:'}{' '}
                <strong className="text-slate-200">{formatThb(simContext.recordedCost)}</strong>
              </span>
              {simContext.recordedSaving !== undefined && (
                <span>
                  {isEn ? 'Recorded Saving:' : 'Saving เดิม:'}{' '}
                  <strong className="text-emerald-300">{formatThb(simContext.recordedSaving)}</strong>
                </span>
              )}
              {simContext.recordedCost > 0 && simContext.recordedSaving !== undefined && (
                <span>
                  {isEn ? 'Recorded ROI:' : 'ROI เดิม:'}{' '}
                  <strong className="text-purple-300">
                    {((simContext.recordedSaving / simContext.recordedCost) * 100).toFixed(1)}%
                  </strong>
                </span>
              )}
              <span>→</span>
              <span>
                {isEn ? 'Simulated Now:' : 'ผลลัพธ์จาก Factor ที่ปรับตอนนี้:'}{' '}
                <strong className="text-purple-300">{simResult.roiPct.toFixed(1)}% ROI</strong>
              </span>
            </div>
          )}
        </div>

        {/* Profile Selector & Name/Description Controls */}
        <div className="p-3.5 rounded-xl bg-[#080c15] border border-white/10 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
              <Layers className="w-4 h-4 text-cyan-400 shrink-0" />
              <select
                value={selectedProfileId}
                onChange={e => handleSelectProfile(e.target.value)}
                className="px-2.5 py-1.5 bg-slate-950 border border-cyan-500/40 rounded-lg text-xs text-white font-bold focus:outline-none focus:border-cyan-400 cursor-pointer min-w-[200px]"
              >
                {profiles.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.id === activeProfileId ? (isEn ? ' [Active]' : ' [ค่ากลาง]') : ''}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={draftProfile.name}
                onChange={e => setDraftProfile(prev => ({ ...prev, name: e.target.value }))}
                placeholder={isEn ? 'Profile Name' : 'ชื่อโปรไฟล์ Factor'}
                className="px-2.5 py-1.5 bg-slate-950 border border-white/15 rounded-lg text-xs text-cyan-200 font-bold focus:outline-none focus:border-cyan-400 min-w-[180px]"
              />
              <input
                type="text"
                value={draftProfile.description || ''}
                onChange={e => setDraftProfile(prev => ({ ...prev, description: e.target.value }))}
                placeholder={isEn ? 'Notes / Shift description' : 'คำอธิบายโปรไฟล์ / กะทำงาน'}
                className="px-2.5 py-1.5 bg-slate-950 border border-white/15 rounded-lg text-xs text-slate-300 focus:outline-none focus:border-cyan-400 flex-1 min-w-[200px]"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isDirty && (
                <button
                  type="button"
                  onClick={handleDiscardEdits}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-slate-300 border border-white/15 flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Revert Edits' : 'คืนค่าเดิม'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setNewProfileName(`${draftProfile.name} (Copy)`);
                  setNewProfileDesc(draftProfile.description || '');
                  setShowNewProfileForm(prev => !prev);
                }}
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-900 hover:bg-slate-800 text-cyan-300 border border-cyan-500/35 flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{isEn ? 'Save As New' : 'บันทึกเป็นโปรไฟล์ใหม่'}</span>
              </button>
            </div>
          </div>

          {showNewProfileForm && (
            <div className="p-3 rounded-lg bg-slate-950 border border-cyan-500/35 flex flex-wrap items-end gap-2">
              <div className="flex-1 min-w-[180px]">
                <label className="text-[10.5px] font-mono text-cyan-300 block mb-1">
                  {isEn ? 'New Profile Name' : 'ชื่อโปรไฟล์ใหม่'}
                </label>
                <input
                  type="text"
                  value={newProfileName}
                  onChange={e => setNewProfileName(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-[#080c15] border border-white/15 rounded-lg text-xs text-white focus:outline-none"
                />
              </div>
              <div className="flex-1 min-w-[200px]">
                <label className="text-[10.5px] font-mono text-cyan-300 block mb-1">
                  {isEn ? 'Description' : 'คำอธิบาย'}
                </label>
                <input
                  type="text"
                  value={newProfileDesc}
                  onChange={e => setNewProfileDesc(e.target.value)}
                  className="w-full px-2.5 py-1.5 bg-[#080c15] border border-white/15 rounded-lg text-xs text-slate-200 focus:outline-none"
                />
              </div>
              <button
                type="button"
                onClick={handleCreateNewProfile}
                className="px-3 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-bold text-xs cursor-pointer whitespace-nowrap shrink-0"
              >
                {isEn ? 'Create Profile' : 'สร้างโปรไฟล์'}
              </button>
              <button
                type="button"
                onClick={() => setShowNewProfileForm(false)}
                className="p-1.5 rounded-lg bg-slate-900 text-slate-400 hover:text-white cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* All-Factor 4-Column Workbench */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {/* Column 1: Step 1 Machine & Electricity */}
          <div className="p-3.5 rounded-xl bg-[#080c15] border border-cyan-500/30 space-y-3">
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <span className="text-xs font-bold text-cyan-300 flex items-center gap-1.5">
                <Wrench className="w-3.5 h-3.5" />
                <span>Step 1 · {isEn ? 'Machine & Power' : 'เครื่องจักร & ไฟฟ้า'}</span>
              </span>
              <span className="font-mono tabular-nums text-[11px] font-bold text-cyan-300">
                {formatThb(simResult.totalMachineRatePerHour)}/{isEn ? 'hr' : 'ชม.'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="col-span-2">
                <label className="text-[10.5px] font-mono text-slate-400 block mb-0.5">
                  {isEn ? 'Default Machine Hours (hr)' : 'ชั่วโมงเครื่องจักรมาตรฐาน (ชม.)'}
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  value={draftProfile.defaultMachineHours}
                  onChange={e => handleTotalHoursChange(parseFloat(e.target.value) || 0)}
                  className="w-full px-2 py-1 rounded-lg bg-slate-950 border border-white/15 text-cyan-300 font-mono font-bold tabular-nums focus:border-cyan-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[10.5px] font-mono text-slate-400 block mb-0.5">
                  {isEn ? 'Asset Value (฿)' : 'ราคาเครื่อง (฿)'}
                </label>
                <input
                  type="number"
                  step="50000"
                  min="0"
                  value={draftProfile.machineAssetValueThb}
                  onChange={e =>
                    setDraftProfile(prev => ({
                      ...prev,
                      machineAssetValueThb: Math.max(0, parseFloat(e.target.value) || 0)
                    }))
                  }
                  className="w-full px-2 py-1 rounded-lg bg-slate-950 border border-white/15 text-white font-mono tabular-nums focus:border-cyan-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[10.5px] font-mono text-slate-400 block mb-0.5">
                  {isEn ? 'Useful Life (hr)' : 'อายุใช้งาน (ชม.)'}
                </label>
                <input
                  type="number"
                  step="1000"
                  min="1"
                  value={draftProfile.usefulLifeHours}
                  onChange={e =>
                    setDraftProfile(prev => ({
                      ...prev,
                      usefulLifeHours: Math.max(1, parseFloat(e.target.value) || 1)
                    }))
                  }
                  className="w-full px-2 py-1 rounded-lg bg-slate-950 border border-white/15 text-white font-mono tabular-nums focus:border-cyan-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[10.5px] font-mono text-slate-400 block mb-0.5">
                  {isEn ? 'Maint. (฿/hr)' : 'สำรองซ่อม (฿/ชม.)'}
                </label>
                <input
                  type="number"
                  step="5"
                  min="0"
                  value={draftProfile.maintenanceReservePerHour}
                  onChange={e =>
                    setDraftProfile(prev => ({
                      ...prev,
                      maintenanceReservePerHour: Math.max(0, parseFloat(e.target.value) || 0)
                    }))
                  }
                  className="w-full px-2 py-1 rounded-lg bg-slate-950 border border-white/15 text-white font-mono tabular-nums focus:border-cyan-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[10.5px] font-mono text-slate-400 block mb-0.5">
                  {isEn ? 'Rated Power (kW)' : 'กำลังไฟ (kW)'}
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  value={draftProfile.ratedPowerKw}
                  onChange={e =>
                    setDraftProfile(prev => ({
                      ...prev,
                      ratedPowerKw: Math.max(0, parseFloat(e.target.value) || 0)
                    }))
                  }
                  className="w-full px-2 py-1 rounded-lg bg-slate-950 border border-white/15 text-white font-mono tabular-nums focus:border-cyan-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[10.5px] font-mono text-slate-400 block mb-0.5">
                  {isEn ? 'Load Factor (%)' : 'โหลดเครื่อง (%)'}
                </label>
                <input
                  type="number"
                  step="5"
                  min="0"
                  max="100"
                  value={draftProfile.loadFactorPercent}
                  onChange={e =>
                    setDraftProfile(prev => ({
                      ...prev,
                      loadFactorPercent: Math.min(100, Math.max(0, parseFloat(e.target.value) || 0))
                    }))
                  }
                  className="w-full px-2 py-1 rounded-lg bg-slate-950 border border-white/15 text-white font-mono tabular-nums focus:border-cyan-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[10.5px] font-mono text-slate-400 block mb-0.5">
                  {isEn ? 'Tariff (฿/kWh)' : 'ค่าไฟ (฿/หน่วย)'}
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  value={draftProfile.electricityPricePerKwh}
                  onChange={e =>
                    setDraftProfile(prev => ({
                      ...prev,
                      electricityPricePerKwh: Math.max(0, parseFloat(e.target.value) || 0)
                    }))
                  }
                  className="w-full px-2 py-1 rounded-lg bg-slate-950 border border-white/15 text-white font-mono tabular-nums focus:border-cyan-400 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Column 2: Step 2 Labor, Skill Allowances & OT */}
          <div className="p-3.5 rounded-xl bg-[#080c15] border border-purple-500/30 space-y-3">
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <span className="text-xs font-bold text-purple-300 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Step 2 · {isEn ? 'Labor, Skill & OT' : 'ค่าแรง, ทักษะ, OT'}</span>
              </span>
              <span className="font-mono tabular-nums text-[11px] font-bold text-purple-300">
                {formatThb(simResult.effectiveOtRatePerHour)}/{isEn ? 'hr' : 'ชม.'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div>
                <label className="text-[10.5px] font-mono text-slate-400 block mb-0.5">
                  {isEn ? 'Setup (hr)' : 'ตั้งเครื่อง (ชม.)'}
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  value={draftProfile.setupLaborHours}
                  onChange={e => handleSetupHoursChange(parseFloat(e.target.value) || 0)}
                  className="w-full px-2 py-1 rounded-lg bg-slate-950 border border-white/15 text-white font-mono tabular-nums focus:border-purple-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[10.5px] font-mono text-slate-400 block mb-0.5">
                  {isEn ? 'Direct Grind (hr)' : 'เจียรตรง (ชม.)'}
                </label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  value={draftProfile.directLaborHours}
                  onChange={e => handleDirectHoursChange(parseFloat(e.target.value) || 0)}
                  className="w-full px-2 py-1 rounded-lg bg-slate-950 border border-white/15 text-white font-mono tabular-nums focus:border-purple-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[10.5px] font-mono text-slate-400 block mb-0.5">
                  {isEn ? 'Base Wage (฿/hr)' : 'ค่าแรงฐาน (฿/ชม.)'}
                </label>
                <input
                  type="number"
                  step="5"
                  min="0"
                  value={draftProfile.baseLaborRatePerHour}
                  onChange={e =>
                    setDraftProfile(prev => ({
                      ...prev,
                      baseLaborRatePerHour: Math.max(0, parseFloat(e.target.value) || 0)
                    }))
                  }
                  className="w-full px-2 py-1 rounded-lg bg-slate-950 border border-white/15 text-white font-mono tabular-nums focus:border-purple-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[10.5px] font-mono text-slate-400 block mb-0.5">
                  {isEn ? 'OT Condition' : 'เงื่อนไข OT'}
                </label>
                <select
                  value={draftProfile.overtimeCondition}
                  onChange={e =>
                    setDraftProfile(prev => ({
                      ...prev,
                      overtimeCondition: e.target.value as OvertimeMultiplierType
                    }))
                  }
                  className="w-full px-2 py-1 rounded-lg bg-slate-950 border border-white/15 text-white text-[11px] font-semibold focus:border-purple-400 focus:outline-none cursor-pointer"
                >
                  {otOptions.map(o => (
                    <option key={o.id} value={o.id}>
                      {isEn ? o.labelEn : o.labelTh}
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-span-2">
                <label className="text-[10.5px] font-mono text-slate-400 block mb-0.5">
                  {isEn ? 'Active Technician Skill Grade' : 'ระดับทักษะช่างมาตรฐาน'}
                </label>
                <select
                  value={draftProfile.skillGrade}
                  onChange={e =>
                    setDraftProfile(prev => ({
                      ...prev,
                      skillGrade: e.target.value as TechnicianSkillGrade
                    }))
                  }
                  className="w-full px-2 py-1 rounded-lg bg-slate-950 border border-white/15 text-purple-200 text-[11px] font-semibold focus:border-purple-400 focus:outline-none cursor-pointer"
                >
                  {skillGrades.map(g => (
                    <option key={g.id} value={g.id}>
                      {g.label} (+฿{draftProfile.skillAllowances?.[g.id] ?? DEFAULT_SKILL_ALLOWANCES[g.id]}/hr)
                    </option>
                  ))}
                </select>
              </div>
              <div className="col-span-2 grid grid-cols-4 gap-1.5 pt-1">
                {skillGrades.map(g => (
                  <div key={g.id}>
                    <label className="text-[9.5px] font-mono text-slate-500 block">
                      {g.id.replace('GRADE_', '')} +฿
                    </label>
                    <input
                      type="number"
                      step="5"
                      min="0"
                      value={draftProfile.skillAllowances?.[g.id] ?? DEFAULT_SKILL_ALLOWANCES[g.id]}
                      onChange={e => handleSkillAllowanceChange(g.id, parseFloat(e.target.value) || 0)}
                      className="w-full px-1.5 py-1 rounded bg-slate-950 border border-white/10 text-slate-200 font-mono text-[11px] tabular-nums focus:border-purple-400 focus:outline-none"
                    />
                  </div>
                ))}
              </div>
              <div className="col-span-2 pt-1">
                <label className="inline-flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={Boolean(draftProfile.includesLaborInMachineRate)}
                    onChange={e =>
                      setDraftProfile(prev => ({
                        ...prev,
                        includesLaborInMachineRate: e.target.checked
                      }))
                    }
                    className="rounded border-white/20 bg-slate-950 text-purple-500 focus:ring-0 cursor-pointer"
                  />
                  <span>
                    {isEn ? 'Machine rate already includes direct labor' : 'อัตราเครื่องจักรรวมค่าแรงเจียรตรงแล้ว'}
                  </span>
                </label>
              </div>
            </div>
          </div>

          {/* Column 3: Step 3 Wheel & Consumables */}
          <div className="p-3.5 rounded-xl bg-[#080c15] border border-amber-500/30 space-y-3">
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <span className="text-xs font-bold text-amber-300 flex items-center gap-1.5">
                <ClipboardList className="w-3.5 h-3.5" />
                <span>Step 3 · {isEn ? 'Consumables' : 'หินเจียร & สิ้นเปลือง'}</span>
              </span>
              <span className="font-mono tabular-nums text-[11px] font-bold text-amber-300">
                {formatThb(simResult.step3TotalConsumables)}
              </span>
            </div>

            <div className="space-y-2 text-xs">
              <div>
                <label className="text-[10.5px] font-mono text-slate-400 block mb-0.5">
                  {isEn ? 'CBN / Diamond Wheel Wear (฿/job)' : 'ค่าสึกหรอหินเจียร CBN / เพชร (฿/งาน)'}
                </label>
                <input
                  type="number"
                  step="5"
                  min="0"
                  value={draftProfile.wheelWearCostPerJob}
                  onChange={e =>
                    setDraftProfile(prev => ({
                      ...prev,
                      wheelWearCostPerJob: Math.max(0, parseFloat(e.target.value) || 0)
                    }))
                  }
                  className="w-full px-2 py-1 rounded-lg bg-slate-950 border border-white/15 text-white font-mono tabular-nums focus:border-amber-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[10.5px] font-mono text-slate-400 block mb-0.5">
                  {isEn ? 'Dressing Tool Wear (฿/job)' : 'ค่าหัวกรีดแต่งหิน Diamond Dresser (฿/งาน)'}
                </label>
                <input
                  type="number"
                  step="5"
                  min="0"
                  value={draftProfile.dressingToolWearCost}
                  onChange={e =>
                    setDraftProfile(prev => ({
                      ...prev,
                      dressingToolWearCost: Math.max(0, parseFloat(e.target.value) || 0)
                    }))
                  }
                  className="w-full px-2 py-1 rounded-lg bg-slate-950 border border-white/15 text-white font-mono tabular-nums focus:border-amber-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[10.5px] font-mono text-slate-400 block mb-0.5">
                  {isEn ? 'Consumable Sundries (฿/job)' : 'ผ้าเช็ด / แปรง / ผงขัด (฿/งาน)'}
                </label>
                <input
                  type="number"
                  step="1"
                  min="0"
                  value={draftProfile.consumableSundriesCost}
                  onChange={e =>
                    setDraftProfile(prev => ({
                      ...prev,
                      consumableSundriesCost: Math.max(0, parseFloat(e.target.value) || 0)
                    }))
                  }
                  className="w-full px-2 py-1 rounded-lg bg-slate-950 border border-white/15 text-white font-mono tabular-nums focus:border-amber-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[10.5px] font-mono text-slate-400 block mb-0.5">
                  {isEn ? 'Coolant Fluid (฿/job)' : 'ค่าน้ำยาหล่อเย็น Coolant (฿/งาน)'}
                </label>
                <input
                  type="number"
                  step="5"
                  min="0"
                  value={draftProfile.coolantCostPerJob}
                  onChange={e =>
                    setDraftProfile(prev => ({
                      ...prev,
                      coolantCostPerJob: Math.max(0, parseFloat(e.target.value) || 0)
                    }))
                  }
                  className="w-full px-2 py-1 rounded-lg bg-slate-950 border border-white/15 text-white font-mono tabular-nums focus:border-amber-400 focus:outline-none"
                />
              </div>
            </div>
          </div>

          {/* Column 4: Step 4 QC & Factory Overhead */}
          <div className="p-3.5 rounded-xl bg-[#080c15] border border-emerald-500/30 space-y-3">
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <span className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                <FileSpreadsheet className="w-3.5 h-3.5" />
                <span>Step 4 · {isEn ? 'QC & Overhead' : 'ตรวจ QC & โสหุ้ย'}</span>
              </span>
              <span className="font-mono tabular-nums text-[11px] font-bold text-emerald-300">
                {formatThb(simResult.step4TotalQcAndOverhead)}
              </span>
            </div>

            <div className="space-y-2 text-xs">
              <div>
                <label className="text-[10.5px] font-mono text-slate-400 block mb-0.5">
                  {isEn ? 'QC Inspection Hours (hr/job)' : 'เวลาตรวจวัด QC (ชม./งาน)'}
                </label>
                <input
                  type="number"
                  step="0.05"
                  min="0"
                  value={draftProfile.qcInspectionHours}
                  onChange={e =>
                    setDraftProfile(prev => ({
                      ...prev,
                      qcInspectionHours: Math.max(0, parseFloat(e.target.value) || 0)
                    }))
                  }
                  className="w-full px-2 py-1 rounded-lg bg-slate-950 border border-white/15 text-white font-mono tabular-nums focus:border-emerald-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[10.5px] font-mono text-slate-400 block mb-0.5">
                  {isEn ? 'QC Hourly Rate (฿/hr)' : 'อัตราค่าแรงตรวจ QC (฿/ชม.)'}
                </label>
                <input
                  type="number"
                  step="10"
                  min="0"
                  value={draftProfile.qcHourlyRate}
                  onChange={e =>
                    setDraftProfile(prev => ({
                      ...prev,
                      qcHourlyRate: Math.max(0, parseFloat(e.target.value) || 0)
                    }))
                  }
                  className="w-full px-2 py-1 rounded-lg bg-slate-950 border border-white/15 text-white font-mono tabular-nums focus:border-emerald-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="text-[10.5px] font-mono text-slate-400 block mb-0.5">
                  {isEn ? 'Shopfloor Overhead (฿/job)' : 'โสหุ้ยโรงซ่อมคงที่ (฿/งาน)'}
                </label>
                <input
                  type="number"
                  step="10"
                  min="0"
                  value={draftProfile.shopfloorOverheadFixedThb}
                  onChange={e =>
                    setDraftProfile(prev => ({
                      ...prev,
                      shopfloorOverheadFixedThb: Math.max(0, parseFloat(e.target.value) || 0)
                    }))
                  }
                  className="w-full px-2 py-1 rounded-lg bg-slate-950 border border-white/15 text-white font-mono tabular-nums focus:border-emerald-400 focus:outline-none"
                />
              </div>

              <div className="p-2 rounded-lg bg-slate-950 border border-white/10 font-mono tabular-nums text-[11px] space-y-1">
                <div className="flex justify-between text-slate-400">
                  <span>{isEn ? 'QC Cost' : 'ค่าตรวจ QC'}</span>
                  <span className="text-white">{formatThb(simResult.step4QcCost)}</span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>{isEn ? 'Overhead' : 'โสหุ้ยคงที่'}</span>
                  <span className="text-white">{formatThb(simResult.step4OverheadCost)}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ================================================================= */}
      {/* PART D: OPEN QUEUE BEFORE/AFTER PREVIEW & CENTRAL SAVE ACTIONS     */}
      {/* ================================================================= */}
      <div className="space-y-3 pt-2 border-t border-white/10">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-xs font-bold text-white">
              <Database className="w-4 h-4 text-emerald-400" />
              <span>
                {isEn
                  ? '4. Open Queue Impact Preview (Before / After) & Save Factors'
                  : '4. พรีวิวผลกระทบต่อคิวงานจริงที่เปิดอยู่ (Before / After) และบันทึกค่าทั้งหมด'}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 font-mono tabular-nums">
              {isEn
                ? `Open Queue: ${queueImpactWithRoi.affectedCount}/${queueImpactWithRoi.totalOpenCount} jobs change · Cost: ${formatThb(queueImpactWithRoi.oldTotalCost)} → ${formatThb(queueImpactWithRoi.newTotalCost)} · Avg ROI: ${queueImpactWithRoi.oldAvgRoi}% → ${queueImpactWithRoi.newAvgRoi}% (Closed & Scrap logs stay locked)`
                : `คิวงานเปิดอยู่: เปลี่ยน ${queueImpactWithRoi.affectedCount}/${queueImpactWithRoi.totalOpenCount} ใบงาน · ต้นทุนรวม ${formatThb(queueImpactWithRoi.oldTotalCost)} → ${formatThb(queueImpactWithRoi.newTotalCost)} · ROI เฉลี่ย ${queueImpactWithRoi.oldAvgRoi}% → ${queueImpactWithRoi.newAvgRoi}% (ประวัติปิดงานแล้วไม่ถูกแก้ย้อนหลัง)`}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleSaveAllFactors(false)}
              className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-emerald-400/50 text-xs font-bold text-emerald-300 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{isEn ? 'Save Central Factors' : 'บันทึก Factor กลาง'}</span>
            </button>

            <button
              type="button"
              onClick={() => handleSaveAllFactors(true)}
              className="px-4 py-2 rounded-lg bg-emerald-400 hover:bg-emerald-300 border border-emerald-300 text-xs font-extrabold text-slate-950 flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>
                {isEn ? 'Save All & Recalculate Open Queue' : 'บันทึกทั้งหมด & อัปเดตคิวงานเปิดอยู่'}
              </span>
            </button>
          </div>
        </div>

        {formError && (
          <div className="p-3 rounded-xl bg-rose-950/50 border border-rose-500/40 text-xs text-rose-200 flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        {saveBanner && (
          <div className="p-3 rounded-xl bg-emerald-950/40 border border-emerald-500/40 text-xs text-emerald-200 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>{saveBanner}</span>
            </div>
            <button
              type="button"
              onClick={() => setSaveBanner(null)}
              className="text-slate-400 hover:text-white cursor-pointer"
              aria-label="Dismiss"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Compact Open Queue Impact Table */}
        {queueImpactWithRoi.rows.length > 0 ? (
          <div className="rounded-xl bg-[#080c15] border border-white/10 overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-[11px] font-mono text-slate-400 bg-white/[0.02]">
                    <th className="py-2 px-3">{isEn ? 'Job Code' : 'รหัสใบงาน'}</th>
                    <th className="py-2 px-3">{isEn ? 'Part Name' : 'ชื่อชิ้นส่วน'}</th>
                    <th className="py-2 px-3 text-right">{isEn ? 'Qty / Hr' : 'จำนวน / ชม.'}</th>
                    <th className="py-2 px-3 text-right">{isEn ? 'Old Cost' : 'ต้นทุนเดิม'}</th>
                    <th className="py-2 px-3 text-right">{isEn ? 'New Cost' : 'ต้นทุนใหม่'}</th>
                    <th className="py-2 px-3 text-right">{isEn ? 'Delta' : 'ส่วนต่าง'}</th>
                    <th className="py-2 px-3 text-right">{isEn ? 'New ROI %' : 'ROI ใหม่'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 font-mono tabular-nums text-[11px]">
                  {(showAllImpactRows ? queueImpactWithRoi.rows : queueImpactWithRoi.rows.slice(0, 6)).map(row => (
                    <tr
                      key={row.ticketId}
                      onClick={() => handleLoadQueueTicket(row.ticketId)}
                      className="hover:bg-white/[0.03] cursor-pointer transition-colors"
                      title={isEn ? 'Click to load this job into simulator' : 'คลิกเพื่อดึงใบงานนี้เข้าสู่ตัวจำลอง'}
                    >
                      <td className="py-2 px-3 font-bold text-cyan-300 whitespace-nowrap">{row.jobCode}</td>
                      <td className="py-2 px-3 font-sans text-slate-200 max-w-[240px] truncate">{row.partName}</td>
                      <td className="py-2 px-3 text-right text-slate-400">
                        {row.qty} · {row.hours}h
                      </td>
                      <td className="py-2 px-3 text-right text-slate-400">{formatThb(row.oldCost)}</td>
                      <td className="py-2 px-3 text-right text-white font-semibold">{formatThb(row.newCost)}</td>
                      <td
                        className={`py-2 px-3 text-right font-bold ${
                          row.deltaCost > 0.01
                            ? 'text-rose-400'
                            : row.deltaCost < -0.01
                              ? 'text-emerald-400'
                              : 'text-slate-500'
                        }`}
                      >
                        {Math.abs(row.deltaCost) < 0.01
                          ? '฿0.00'
                          : `${row.deltaCost > 0 ? '+' : ''}${formatThb(row.deltaCost)}`}
                      </td>
                      <td className="py-2 px-3 text-right font-bold text-purple-300">{row.newRoiPct.toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {queueImpactWithRoi.rows.length > 6 && (
              <div className="px-3 py-2 border-t border-white/10 flex items-center justify-between text-[11px] text-slate-400">
                <span>
                  {isEn
                    ? `Click any row to load that job into the simulator above.`
                    : `คลิกที่แถวใบงานใดก็ได้เพื่อดึงตัวเลขของใบงานนั้นขึ้นมาจำลอง`}
                </span>
                <button
                  type="button"
                  onClick={() => setShowAllImpactRows(prev => !prev)}
                  className="text-cyan-300 hover:text-cyan-200 font-semibold cursor-pointer"
                >
                  {showAllImpactRows
                    ? isEn
                      ? 'Show fewer'
                      : 'ย่อรายการ'
                    : isEn
                      ? `Show all ${queueImpactWithRoi.rows.length} open jobs`
                      : `ดูทั้งหมด ${queueImpactWithRoi.rows.length} ใบงาน`}
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="p-4 rounded-xl bg-[#080c15] border border-white/10 text-xs text-slate-400 flex flex-wrap items-center justify-between gap-2">
            <span>
              {isEn
                ? 'No open queue tickets currently pending recalculation. Saved factor changes still apply automatically to all future regrinding jobs.'
                : 'ยังไม่มีใบงานค้างในคิวเจียรขณะนี้ (หากกดบันทึก Factor กลาง ค่าทั้งหมดจะถูกนำไปใช้กับใบงานใหม่ในอนาคตทันที)'}
            </span>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('smart-queue-schedule')}
                className="px-3 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-white/15 text-cyan-300 font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                {isEn ? 'Go to Queue' : 'ไปหน้าคิวงาน'}
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
