import {
  PartCostMasterItem,
  CostRateMasterItem,
  RateRevisionHistoryEntry,
  RegrindingTransactionItem,
  CostDashboardFilter,
  CostSummaryMetrics,
  PriceRevisionHistoryEntry,
  PartCategoryType,
  TrueCostFactorProfile,
  TrueCostFactorRevisionEntry
} from '../types/costSaving';
import { safeStorage } from './safeStorage';
import { storageService } from './storageService';
import { MOLD_DIE_MASTER_ITEMS_2025 } from '../data/moldDieMasterData';
import { CostSavingCalculationService, DEFAULT_SKILL_ALLOWANCES } from './costSavingCalculationService';
import { resolveCanonicalPartSpecs, findMatchingCostMaster } from '../utils/partMasterUtils';
import * as XLSX from 'xlsx';

const STORAGE_KEYS = {
  PART_COST_MASTERS: 'fin_die_part_cost_masters_v1',
  COST_RATE_MASTERS: 'fin_die_cost_rate_masters_v1',
  TRUE_COST_PROFILES: 'fin_die_true_cost_profiles_v1',
  ACTIVE_TRUE_COST_PROFILE_ID: 'fin_die_active_true_cost_profile_id_v1',
  REGRIND_TRANSACTIONS: 'fin_die_regrind_transactions_v1'
};

type CostListener = () => void;

class CostSavingService {
  private listeners: Set<CostListener> = new Set();

  constructor() {
    this.ensureInitialized();
    try {
      storageService.subscribe(() => this.notify());
      safeStorage.onRemoteChange(keys => {
        if (keys.some(k =>
          k.startsWith('fin_die_part_cost_') ||
          k.startsWith('fin_die_cost_rate_') ||
          k.startsWith('fin_die_true_cost_') ||
          k.startsWith('fin_die_active_true_cost_') ||
          k.startsWith('fin_die_regrind_transactions_')
        )) {
          this.notify();
        }
      });
    } catch (e) {
      console.warn('CostSavingService storageService subscription failed:', e);
    }
  }

  public subscribe(listener: CostListener): () => void {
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
        console.warn('CostSavingService listener error:', err);
      }
    });
  }

  private ensureInitialized() {
    try {
      if (!safeStorage.getItem(STORAGE_KEYS.PART_COST_MASTERS)) {
        const initialMasters = this.generateInitialPartCostMasters();
        safeStorage.setItem(STORAGE_KEYS.PART_COST_MASTERS, JSON.stringify(initialMasters));
      }

      if (!safeStorage.getItem(STORAGE_KEYS.COST_RATE_MASTERS)) {
        const initialRates = this.generateInitialCostRateMasters();
        safeStorage.setItem(STORAGE_KEYS.COST_RATE_MASTERS, JSON.stringify(initialRates));
      }

      if (!safeStorage.getItem(STORAGE_KEYS.TRUE_COST_PROFILES)) {
        const initialProfiles = this.generateInitialTrueCostProfiles();
        safeStorage.setItem(STORAGE_KEYS.TRUE_COST_PROFILES, JSON.stringify(initialProfiles));
      }

      if (!safeStorage.getItem(STORAGE_KEYS.ACTIVE_TRUE_COST_PROFILE_ID)) {
        safeStorage.setItem(STORAGE_KEYS.ACTIVE_TRUE_COST_PROFILE_ID, 'profile-weekday-ot');
      }

      if (!safeStorage.getItem(STORAGE_KEYS.REGRIND_TRANSACTIONS)) {
        const initialTx = this.generateInitialTransactions();
        safeStorage.setItem(STORAGE_KEYS.REGRIND_TRANSACTIONS, JSON.stringify(initialTx));
      } else {
        this.repairLegacyTransactions();
      }
    } catch (e) {
      console.warn('CostSavingService storage init warning:', e);
    }
  }

  private repairLegacyTransactions() {
    try {
      const raw = safeStorage.getItem(STORAGE_KEYS.REGRIND_TRANSACTIONS);
      if (!raw) return;
      const list: RegrindingTransactionItem[] = JSON.parse(raw);
      if (!Array.isArray(list) || list.length === 0) return;

      const masters = this.getPartCostMasters();
      let changed = false;

      const repaired = list.map(tx => {
        const isPassed = tx.qualityResult === 'PASS' || tx.qualityResult === 'CONDITIONAL';
        if (!isPassed) return tx;
        const hasFalselyZeroedScrap =
          tx.netSaving === 0 &&
          (tx.totalRepairCost === 0 || (tx.fairAssumptions || '').includes('SCRAP'));
        if (!hasFalselyZeroedScrap) return tx;

        const partMaster = findMatchingCostMaster(masters, tx.partNo, tx.partName);
        if (!partMaster || !partMaster.newPurchasePrice) return tx;

        const calc = CostSavingCalculationService.computeTransactionMetrics({
          actualMachineHours: tx.actualMachineHours || 0,
          actualSetupHours: tx.actualSetupHours || 0,
          actualLaborHours: tx.actualLaborHours ?? tx.laborHours ?? 0,
          laborHours: tx.laborHours ?? tx.actualLaborHours ?? 0,
          machineCostRateRef: tx.machineCostRateRef || 0,
          laborRateRef: tx.laborRateRef || 0,
          includesLaborInMachineRate: tx.includesLaborInMachineRate,
          actualConsumablesCost: tx.actualConsumablesCost,
          actualExternalRepairCost: tx.actualExternalRepairCost,
          actualTransportationCost: tx.actualTransportationCost ?? tx.transportationCost,
          actualQcCost: tx.actualQcCost,
          sparePartsCost: tx.sparePartsCost,
          otherCost: tx.otherDirectCost ?? tx.otherCost,
          estimatedTotalRepairCost: tx.estimatedTotalRepairCost,
          downtimeCost: tx.downtimeCost || 0,
          qualityLossCost: tx.qualityLossCost || 0,
          newPurchasePrice: partMaster.newPurchasePrice,
          expectedNewToolLife: partMaster.expectedNewToolLife,
          actualNewToolLife: partMaster.actualNewToolLife,
          expectedLifeAfterRepair: tx.expectedLifeAfterRepair || 1_500_000,
          actualLifeAfterRepair: tx.actualLifeAfterRepair,
          regrindingNo: tx.regrindingNo || 1,
          maxRegrindCount: partMaster.maxRegrindCount,
          nominalLengthMm: partMaster.nominalLengthMm,
          minAllowedLengthMm: partMaster.minAllowedLengthMm,
          remainingLengthMm: tx.remainingLengthMm,
          disposeAfterOneUse: false,
          qualityResult: tx.qualityResult
        });

        changed = true;
        return {
          ...tx,
          machineCost: calc.machineCost,
          laborCost: calc.laborCost,
          directRepairCost: calc.directRepairCost,
          repairCost: calc.directRepairCost,
          totalRepairCost: calc.totalRepairCost,
          newPurchaseEquivalentCost: calc.newPurchaseEquivalentCost,
          grossSaving: calc.grossSaving,
          netSaving: calc.netSaving,
          savingPercentage: calc.savingPercentage,
          costPerShotNewTool: calc.newToolCostPerShot,
          costPerShotRegrind: calc.regrindingCostPerShot,
          fairTargetShots: calc.fairTargetShots,
          fairNewToolCost: calc.fairNewToolCost,
          fairRegrindEquivalentCost: calc.fairRegrindEquivalentCost,
          fairNormalizedSaving: calc.fairNormalizedSaving,
          fairAssumptions: calc.fairAssumptions
        };
      });

      if (changed) {
        safeStorage.setItem(STORAGE_KEYS.REGRIND_TRANSACTIONS, JSON.stringify(repaired));
      }
    } catch (e) {
      console.warn('CostSavingService legacy tx repair warning:', e);
    }
  }

  /**
   * Seed standard factory-approved Cost Rate Masters (Single Grinding Machine)
   */
  private generateInitialCostRateMasters(): CostRateMasterItem[] {
    const now = '2025-01-01T08:00:00Z';
    return [
      {
        id: 'CR-GRIND-01',
        machineId: 'GRIND-01',
        machineName: 'OKAMOTO High-Precision Surface Grinder #1',
        machineCostRatePerHour: 205.63,
        operatorLaborRatePerHour: 135.00,
        consumablesCostRatePerHour: 38.26,
        qcCostRatePerHour: 120.00,
        includesLaborInMachineRate: false,
        rateCalculationMethod: 'STANDARD_FACTORY_APPROVED',
        currency: 'THB',
        effectiveDate: '2025-01-01',
        updatedBy: 'Somchai Prasert (Industrial Eng.)',
        isActive: true,
        notes: 'อัตรามาตรฐานโรงงานเครื่องเจียรหลัก: ค่าเสื่อม ฿120/ชม. (2.4M/20,000h) + ค่าไฟ ฿50.63/ชม. (15kW @75% LF) + PM ฿35/ชม., ค่าแรงช่าง ฿135/ชม. (Base ฿85 + Senior ฿50), สิ้นเปลือง ฿38.26/ชม.',
        rateRevisionHistory: [
          {
            id: 'REV-CR-01-001',
            revisionDate: now,
            oldMachineRate: 205.63,
            newMachineRate: 205.63,
            oldLaborRate: 135.00,
            newLaborRate: 135.00,
            changedBy: 'Somchai Prasert',
            reason: 'Baseline rate configuration 2025 (OKAMOTO Surface Grinder)',
            effectiveDate: '2025-01-01',
            includesLaborInMachineRate: false
          }
        ],
        createdAt: now,
        updatedAt: now
      }
    ];
  }

  // =========================================================================
  // Cost Rate Master CRUD
  // =========================================================================

  public getCostRateMasters(): CostRateMasterItem[] {
    try {
      const raw = safeStorage.getItem(STORAGE_KEYS.COST_RATE_MASTERS);
      if (!raw) return this.generateInitialCostRateMasters();
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 1) {
        // Filter to keep only GRIND-01 or reset to single machine
        const single = parsed.filter(r => r.machineId === 'GRIND-01');
        if (single.length > 0) return single;
      }
      if (!Array.isArray(parsed) || parsed.length === 0) {
        return this.generateInitialCostRateMasters();
      }
      return parsed;
    } catch {
      return this.generateInitialCostRateMasters();
    }
  }

  public getCostRateMasterById(id: string): CostRateMasterItem | undefined {
    const list = this.getCostRateMasters();
    return list.find(r => r.id === id || r.machineId === id);
  }

  public saveCostRateMaster(
    item: CostRateMasterItem,
    updatedBy: string = 'Authorized Engineer',
    revisionReason?: string
  ): { success: boolean; message: string; data?: CostRateMasterItem } {
    try {
      const list = this.getCostRateMasters();
      const existingIdx = list.findIndex(r => r.id === item.id || r.machineId.toUpperCase() === item.machineId.toUpperCase());
      const now = new Date().toISOString();
      const nowFormatted = now.slice(0, 10);

      if (existingIdx >= 0) {
        const existing = list[existingIdx];
        const revisions = [...(existing.rateRevisionHistory || [])];

        if (
          existing.machineCostRatePerHour !== item.machineCostRatePerHour ||
          existing.operatorLaborRatePerHour !== item.operatorLaborRatePerHour ||
          existing.consumablesCostRatePerHour !== item.consumablesCostRatePerHour ||
          existing.consumablesFixedCostPerJob !== item.consumablesFixedCostPerJob ||
          existing.qcCostRatePerHour !== item.qcCostRatePerHour ||
          existing.includesLaborInMachineRate !== item.includesLaborInMachineRate ||
          existing.ratedPowerKw !== item.ratedPowerKw ||
          existing.electricityPricePerKwh !== item.electricityPricePerKwh
        ) {
          revisions.unshift({
            id: `REV-CR-${Date.now()}`,
            revisionDate: now,
            oldMachineRate: existing.machineCostRatePerHour,
            newMachineRate: item.machineCostRatePerHour,
            oldLaborRate: existing.operatorLaborRatePerHour,
            newLaborRate: item.operatorLaborRatePerHour,
            changedBy: updatedBy,
            reason: revisionReason || 'Rate Adjustment / Policy Change',
            effectiveDate: item.effectiveDate || nowFormatted,
            includesLaborInMachineRate: item.includesLaborInMachineRate,
            ratedPowerKw: item.ratedPowerKw,
            loadFactorPercent: item.loadFactorPercent,
            electricityPricePerKwh: item.electricityPricePerKwh,
            consumablesVariableRatePerHour: item.consumablesCostRatePerHour,
            consumablesFixedCostPerJob: item.consumablesFixedCostPerJob
          });
        }

        const updated: CostRateMasterItem = {
          ...item,
          rateRevisionHistory: revisions,
          updatedAt: now
        };

        list[existingIdx] = updated;
        safeStorage.setItem(STORAGE_KEYS.COST_RATE_MASTERS, JSON.stringify(list));
        this.notify();
        return { success: true, message: `อัปเดตอัตราต้นทุนเครื่องจักร "${item.machineName}" สำเร็จ`, data: updated };
      } else {
        const duplicate = list.some(r => r.machineId.toUpperCase() === item.machineId.toUpperCase());
        if (duplicate) {
          return { success: false, message: `Machine ID "${item.machineId}" มีอยู่ในระบบแล้ว` };
        }

        const newEntry: CostRateMasterItem = {
          ...item,
          id: item.id || `CR-${item.machineId}-${Date.now()}`,
          rateRevisionHistory: [
            {
              id: `REV-CR-${Date.now()}`,
              revisionDate: now,
              oldMachineRate: item.machineCostRatePerHour,
              newMachineRate: item.machineCostRatePerHour,
              oldLaborRate: item.operatorLaborRatePerHour,
              newLaborRate: item.operatorLaborRatePerHour,
              changedBy: updatedBy,
              reason: revisionReason || 'Initial Registration',
              effectiveDate: item.effectiveDate || nowFormatted,
              includesLaborInMachineRate: item.includesLaborInMachineRate,
              ratedPowerKw: item.ratedPowerKw,
              loadFactorPercent: item.loadFactorPercent,
              electricityPricePerKwh: item.electricityPricePerKwh,
              consumablesVariableRatePerHour: item.consumablesCostRatePerHour,
              consumablesFixedCostPerJob: item.consumablesFixedCostPerJob
            }
          ],
          createdAt: now,
          updatedAt: now
        };

        list.push(newEntry);
        safeStorage.setItem(STORAGE_KEYS.COST_RATE_MASTERS, JSON.stringify(list));
        this.notify();
        return { success: true, message: `บันทึกอัตราต้นทุนเครื่องจักรใหม่ "${item.machineName}" สำเร็จ`, data: newEntry };
      }
    } catch (err: any) {
      return { success: false, message: `ข้อผิดพลาดในการบันทึกอัตราต้นทุน: ${err.message}` };
    }
  }

  public toggleCostRateMasterActive(id: string): { success: boolean; message: string } {
    try {
      const list = this.getCostRateMasters();
      const idx = list.findIndex(r => r.id === id);
      if (idx < 0) return { success: false, message: 'ไม่พบรายการอัตราต้นทุน' };

      list[idx].isActive = !list[idx].isActive;
      list[idx].updatedAt = new Date().toISOString();
      safeStorage.setItem(STORAGE_KEYS.COST_RATE_MASTERS, JSON.stringify(list));
      this.notify();
      return { success: true, message: `เปลี่ยนสถานะ "${list[idx].machineName}" เรียบร้อยแล้ว` };
    } catch (err: any) {
      return { success: false, message: `ข้อผิดพลาด: ${err.message}` };
    }
  }

  // =========================================================================
  // True Cost Factor Profiles (Single Source of Truth — Central JSON DB)
  // =========================================================================

  private generateInitialTrueCostProfiles(): TrueCostFactorProfile[] {
    const now = '2025-01-01T08:00:00Z';
    const baseCommon = {
      machineAssetValueThb: 2400000,
      usefulLifeHours: 20000,
      maintenanceReservePerHour: 35,
      ratedPowerKw: 15.0,
      loadFactorPercent: 75,
      electricityPricePerKwh: 4.5,
      defaultMachineHours: 1.5,
      baseLaborRatePerHour: 85,
      skillGrade: 'GRADE_A' as const,
      skillAllowances: { ...DEFAULT_SKILL_ALLOWANCES },
      setupLaborHours: 0.5,
      directLaborHours: 1.0,
      includesLaborInMachineRate: false,
      wheelWearCostPerJob: 25,
      dressingToolWearCost: 10,
      consumableSundriesCost: 12.39,
      coolantCostPerJob: 10,
      qcInspectionHours: 0.25,
      qcHourlyRate: 120,
      shopfloorOverheadFixedThb: 50,
      updatedBy: 'Cost Engineer',
      createdAt: now,
      updatedAt: now
    };

    const makeSeedRevision = (profile: Omit<TrueCostFactorProfile, 'revisionHistory'>, summary: string): TrueCostFactorRevisionEntry => {
      const calc = CostSavingCalculationService.calculateTrueJobCostStepByStep(
        CostSavingCalculationService.buildTrueJobCostInputFromProfile(
          { ...profile, revisionHistory: [] },
          { totalHours: profile.defaultMachineHours, quantityPieces: 1, newPurchasePricePerPiece: 0 }
        )
      );
      return {
        id: `REV-${profile.id}-001`,
        revisionDate: now,
        changedBy: 'Cost Engineer',
        summary,
        totalMachineRatePerHour: calc.totalMachineRatePerHour,
        effectiveOtRatePerHour: calc.effectiveOtRatePerHour,
        batchConsumablesTotal: calc.step3TotalConsumables,
        batchQcAndOverheadTotal: calc.step4TotalQcAndOverhead
      };
    };

    const weekdayOt: Omit<TrueCostFactorProfile, 'revisionHistory'> = {
      ...baseCommon,
      id: 'profile-weekday-ot',
      name: 'ค่ามาตรฐานหน้างาน (OT 1.5x)',
      description: 'โปรไฟล์ตั้งต้นโรงซ่อม OKAMOTO #1 ช่าง Senior + OT วันธรรมดา 1.5x',
      isDefault: true,
      isSystemPreset: true,
      overtimeCondition: 'OT_1_5X'
    };

    const normalShift: Omit<TrueCostFactorProfile, 'revisionHistory'> = {
      ...baseCommon,
      id: 'profile-normal-shift',
      name: 'กะปกติ (1.0x)',
      description: 'อัตราค่าแรงเวลางานปกติ ไม่มีค่าล่วงเวลา',
      isDefault: false,
      isSystemPreset: true,
      overtimeCondition: 'NORMAL'
    };

    const holidayOt: Omit<TrueCostFactorProfile, 'revisionHistory'> = {
      ...baseCommon,
      id: 'profile-holiday-ot',
      name: 'กะวันหยุด (OT 2.0x)',
      description: 'ทำงานล่วงเวลาวันหยุดเสาร์-อาทิตย์ 2.0x',
      isDefault: false,
      isSystemPreset: true,
      overtimeCondition: 'OT_2_0X'
    };

    const heavyForming: Omit<TrueCostFactorProfile, 'revisionHistory'> = {
      ...baseCommon,
      id: 'profile-heavy-forming',
      name: 'งานฟอร์มมิ่งหนัก (Master)',
      description: 'งานละเอียดสูง ใช้เครื่องกำลังไฟสูง ช่าง Master + หินเจียรหนัก',
      isDefault: false,
      isSystemPreset: true,
      machineAssetValueThb: 3800000,
      usefulLifeHours: 24000,
      maintenanceReservePerHour: 55,
      ratedPowerKw: 22.0,
      loadFactorPercent: 80,
      defaultMachineHours: 3.5,
      baseLaborRatePerHour: 120,
      skillGrade: 'GRADE_S',
      overtimeCondition: 'OT_1_5X',
      setupLaborHours: 1.0,
      directLaborHours: 2.5,
      wheelWearCostPerJob: 95,
      dressingToolWearCost: 35,
      consumableSundriesCost: 45,
      coolantCostPerJob: 40,
      qcInspectionHours: 0.5
    };

    return [
      { ...weekdayOt, revisionHistory: [makeSeedRevision(weekdayOt, 'Initial baseline profile')] },
      { ...normalShift, revisionHistory: [makeSeedRevision(normalShift, 'Initial normal shift preset')] },
      { ...holidayOt, revisionHistory: [makeSeedRevision(holidayOt, 'Initial weekend OT preset')] },
      { ...heavyForming, revisionHistory: [makeSeedRevision(heavyForming, 'Initial heavy forming preset')] }
    ];
  }

  private normalizeTrueCostProfile(raw: Partial<TrueCostFactorProfile>): TrueCostFactorProfile {
    const now = new Date().toISOString();
    const skillAllowances = {
      GRADE_C: Math.max(0, Number(raw.skillAllowances?.GRADE_C ?? DEFAULT_SKILL_ALLOWANCES.GRADE_C)),
      GRADE_B: Math.max(0, Number(raw.skillAllowances?.GRADE_B ?? DEFAULT_SKILL_ALLOWANCES.GRADE_B)),
      GRADE_A: Math.max(0, Number(raw.skillAllowances?.GRADE_A ?? DEFAULT_SKILL_ALLOWANCES.GRADE_A)),
      GRADE_S: Math.max(0, Number(raw.skillAllowances?.GRADE_S ?? DEFAULT_SKILL_ALLOWANCES.GRADE_S))
    };
    const setupLaborHours = Math.max(0, Number(raw.setupLaborHours ?? 0.5));
    const directLaborHours = Math.max(0, Number(raw.directLaborHours ?? 1.0));
    const defaultMachineHours = Number(Math.max(0.01, raw.defaultMachineHours ?? (setupLaborHours + directLaborHours)).toFixed(2));

    return {
      id: raw.id || `profile-${Date.now()}`,
      name: (raw.name || 'โปรไฟล์ต้นทุน').trim(),
      description: raw.description || '',
      isDefault: Boolean(raw.isDefault),
      isSystemPreset: Boolean(raw.isSystemPreset),

      machineAssetValueThb: Math.max(0, Number(raw.machineAssetValueThb ?? 2400000)),
      usefulLifeHours: Math.max(1, Number(raw.usefulLifeHours ?? 20000)),
      maintenanceReservePerHour: Math.max(0, Number(raw.maintenanceReservePerHour ?? 35)),
      ratedPowerKw: Math.max(0, Number(raw.ratedPowerKw ?? 15)),
      loadFactorPercent: Math.min(100, Math.max(0, Number(raw.loadFactorPercent ?? 75))),
      electricityPricePerKwh: Math.max(0, Number(raw.electricityPricePerKwh ?? 4.5)),
      defaultMachineHours,

      baseLaborRatePerHour: Math.max(0, Number(raw.baseLaborRatePerHour ?? 85)),
      skillGrade: raw.skillGrade || 'GRADE_A',
      skillAllowances,
      overtimeCondition: raw.overtimeCondition || 'NORMAL',
      setupLaborHours,
      directLaborHours,
      includesLaborInMachineRate: Boolean(raw.includesLaborInMachineRate),

      wheelWearCostPerJob: Math.max(0, Number(raw.wheelWearCostPerJob ?? 25)),
      dressingToolWearCost: Math.max(0, Number(raw.dressingToolWearCost ?? 10)),
      consumableSundriesCost: Math.max(0, Number(raw.consumableSundriesCost ?? 12.39)),
      coolantCostPerJob: Math.max(0, Number(raw.coolantCostPerJob ?? 10)),

      qcInspectionHours: Math.max(0, Number(raw.qcInspectionHours ?? 0.25)),
      qcHourlyRate: Math.max(0, Number(raw.qcHourlyRate ?? 120)),
      shopfloorOverheadFixedThb: Math.max(0, Number(raw.shopfloorOverheadFixedThb ?? 50)),

      updatedBy: raw.updatedBy || 'Cost Engineer',
      createdAt: raw.createdAt || now,
      updatedAt: raw.updatedAt || now,
      revisionHistory: Array.isArray(raw.revisionHistory) ? raw.revisionHistory : []
    };
  }

  public getTrueCostProfiles(): TrueCostFactorProfile[] {
    try {
      const raw = safeStorage.getItem(STORAGE_KEYS.TRUE_COST_PROFILES);
      if (!raw) {
        return this.generateInitialTrueCostProfiles();
      }
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed) || parsed.length === 0) {
        return this.generateInitialTrueCostProfiles();
      }
      return parsed.map(p => this.normalizeTrueCostProfile(p));
    } catch {
      return this.generateInitialTrueCostProfiles();
    }
  }

  public getActiveTrueCostProfileId(): string {
    const profiles = this.getTrueCostProfiles();
    const storedId = safeStorage.getItem(STORAGE_KEYS.ACTIVE_TRUE_COST_PROFILE_ID);
    if (storedId && profiles.some(p => p.id === storedId)) return storedId;
    const defaultProfile = profiles.find(p => p.isDefault) || profiles[0];
    return defaultProfile.id;
  }

  public getActiveTrueCostProfile(): TrueCostFactorProfile {
    const profiles = this.getTrueCostProfiles();
    const activeId = this.getActiveTrueCostProfileId();
    return profiles.find(p => p.id === activeId) || profiles[0];
  }

  private syncSummaryCostRateFromProfile(profile: TrueCostFactorProfile, reason: string) {
    try {
      const calc = CostSavingCalculationService.calculateTrueJobCostStepByStep(
        CostSavingCalculationService.buildTrueJobCostInputFromProfile(profile, {
          totalHours: profile.defaultMachineHours,
          quantityPieces: 1,
          newPurchasePricePerPiece: 0
        })
      );
      const rates = this.getCostRateMasters();
      const target = rates.find(r => r.machineId === 'GRIND-01') || rates[0];
      if (!target) return;
      const machineHours = Math.max(0.01, profile.defaultMachineHours || 1);
      const updatedRate: CostRateMasterItem = {
        ...target,
        machineCostRatePerHour: calc.totalMachineRatePerHour,
        operatorLaborRatePerHour: calc.effectiveOtRatePerHour,
        consumablesCostRatePerHour: Number((calc.step3TotalConsumables / machineHours).toFixed(2)),
        consumablesFixedCostPerJob: calc.step3TotalConsumables,
        qcCostRatePerHour: profile.qcHourlyRate,
        includesLaborInMachineRate: profile.includesLaborInMachineRate,
        ratedPowerKw: profile.ratedPowerKw,
        loadFactorPercent: profile.loadFactorPercent,
        electricityPricePerKwh: profile.electricityPricePerKwh,
        maintenanceCostPerHour: profile.maintenanceReservePerHour,
        updatedBy: profile.updatedBy || 'Cost Engineer',
        updatedAt: new Date().toISOString()
      };
      this.saveCostRateMaster(updatedRate, profile.updatedBy || 'Cost Engineer', reason);
    } catch (e) {
      console.warn('Failed to sync GRIND-01 summary rate from profile:', e);
    }
  }

  public saveTrueCostProfile(
    profile: TrueCostFactorProfile,
    options?: {
      makeActive?: boolean;
      revisionSummary?: string;
      updatedBy?: string;
    }
  ): { success: boolean; message: string; profile?: TrueCostFactorProfile } {
    try {
      const list = this.getTrueCostProfiles();
      const normalized = this.normalizeTrueCostProfile(profile);
      const now = new Date().toISOString();
      const calc = CostSavingCalculationService.calculateTrueJobCostStepByStep(
        CostSavingCalculationService.buildTrueJobCostInputFromProfile(normalized, {
          totalHours: normalized.defaultMachineHours,
          quantityPieces: 1,
          newPurchasePricePerPiece: 0
        })
      );
      const revEntry: TrueCostFactorRevisionEntry = {
        id: `REV-${Date.now()}`,
        revisionDate: now,
        changedBy: options?.updatedBy || normalized.updatedBy || 'Cost Engineer',
        summary: options?.revisionSummary || `Updated factors (${normalized.name})`,
        totalMachineRatePerHour: calc.totalMachineRatePerHour,
        effectiveOtRatePerHour: calc.effectiveOtRatePerHour,
        batchConsumablesTotal: calc.step3TotalConsumables,
        batchQcAndOverheadTotal: calc.step4TotalQcAndOverhead
      };

      const existingIdx = list.findIndex(p => p.id === normalized.id);
      let savedProfile: TrueCostFactorProfile;
      if (existingIdx >= 0) {
        savedProfile = {
          ...normalized,
          updatedBy: options?.updatedBy || normalized.updatedBy || 'Cost Engineer',
          updatedAt: now,
          revisionHistory: [revEntry, ...(list[existingIdx].revisionHistory || [])].slice(0, 30)
        };
        list[existingIdx] = savedProfile;
      } else {
        savedProfile = {
          ...normalized,
          createdAt: now,
          updatedAt: now,
          updatedBy: options?.updatedBy || normalized.updatedBy || 'Cost Engineer',
          revisionHistory: [revEntry]
        };
        list.push(savedProfile);
      }

      if (options?.makeActive) {
        for (const p of list) {
          p.isDefault = p.id === savedProfile.id;
        }
        safeStorage.setItem(STORAGE_KEYS.ACTIVE_TRUE_COST_PROFILE_ID, savedProfile.id);
      }

      safeStorage.setItem(STORAGE_KEYS.TRUE_COST_PROFILES, JSON.stringify(list));

      if (options?.makeActive || savedProfile.id === this.getActiveTrueCostProfileId()) {
        this.syncSummaryCostRateFromProfile(savedProfile, revEntry.summary);
      }

      this.notify();
      return { success: true, message: `บันทึกโปรไฟล์ "${savedProfile.name}" สำเร็จ`, profile: savedProfile };
    } catch (err: any) {
      return { success: false, message: `บันทึกโปรไฟล์ไม่สำเร็จ: ${err.message}` };
    }
  }

  public setActiveTrueCostProfile(id: string): { success: boolean; message: string; profile?: TrueCostFactorProfile } {
    try {
      const list = this.getTrueCostProfiles();
      const target = list.find(p => p.id === id);
      if (!target) return { success: false, message: 'ไม่พบโปรไฟล์ที่เลือก' };

      const updated = list.map(p => ({ ...p, isDefault: p.id === id }));
      safeStorage.setItem(STORAGE_KEYS.TRUE_COST_PROFILES, JSON.stringify(updated));
      safeStorage.setItem(STORAGE_KEYS.ACTIVE_TRUE_COST_PROFILE_ID, id);
      const activeTarget = updated.find(p => p.id === id)!;
      this.syncSummaryCostRateFromProfile(activeTarget, `Switched active profile to ${activeTarget.name}`);
      this.notify();
      return { success: true, message: `สลับโปรไฟล์หลักเป็น "${activeTarget.name}" แล้ว`, profile: activeTarget };
    } catch (err: any) {
      return { success: false, message: `ไม่สามารถสลับโปรไฟล์ได้: ${err.message}` };
    }
  }

  public deleteTrueCostProfile(id: string): { success: boolean; message: string } {
    try {
      const list = this.getTrueCostProfiles();
      if (list.length <= 1) {
        return { success: false, message: 'ต้องมีโปรไฟล์ต้นทุนอย่างน้อย 1 โปรไฟล์' };
      }
      const target = list.find(p => p.id === id);
      if (!target) return { success: false, message: 'ไม่พบโปรไฟล์ที่ต้องการลบ' };
      if (id === this.getActiveTrueCostProfileId()) {
        return { success: false, message: 'ไม่สามารถลบโปรไฟล์ที่กำลังใช้งานอยู่ได้ กรุณาสลับไปโปรไฟล์อื่นก่อน' };
      }
      const next = list.filter(p => p.id !== id);
      safeStorage.setItem(STORAGE_KEYS.TRUE_COST_PROFILES, JSON.stringify(next));
      this.notify();
      return { success: true, message: `ลบโปรไฟล์ "${target.name}" แล้ว` };
    } catch (err: any) {
      return { success: false, message: `ลบโปรไฟล์ไม่สำเร็จ: ${err.message}` };
    }
  }

  /**
   * Seed authentic canonical part cost masters using the 79 canonical tooling items
   */
  private generateInitialPartCostMasters(): PartCostMasterItem[] {
    const list: PartCostMasterItem[] = [];

    MOLD_DIE_MASTER_ITEMS_2025.forEach((item, idx) => {
      const isDie = item.partName.toUpperCase().includes('DIE');
      const isBlade = item.partName.toUpperCase().includes('BLADE');
      const isPin = item.partName.toUpperCase().includes('PIN');
      const isCorner = item.partName.toUpperCase().includes('CORNER');
      const isCenter = item.partName.toUpperCase().includes('CENTER');

      const partType = isDie ? 'DIE' 
        : isBlade ? 'BLADE' 
        : isPin ? 'PIN' 
        : isCorner ? 'CORNER_CUT' 
        : isCenter ? 'CENTER_PUNCH' 
        : 'PUNCH';

      const isDisposable = item.regrindStandard.perGrindMm.toLowerCase().includes('dispose') ||
        item.regrindStandard.note.toLowerCase().includes('dispose');

      const newPrice = isDie ? 22000 
        : isBlade ? 28000 
        : isPin ? 4800 
        : isCorner ? 16500 
        : 12500;

      const cycles = isDisposable ? 0 : (parseInt(item.regrindStandard.regrindCycles) || 12);
      const totalGrindMm = parseFloat(item.regrindStandard.totalGrindMm) || (isDisposable ? 0 : 1.50);
      const nominalLengthMm = 45.00;
      const minAllowedLengthMm = Number((nominalLengthMm - totalGrindMm).toFixed(2));

      list.push({
        id: `PCM-${item.drawingNo}`,
        partNo: item.drawingNo,
        partName: item.partName,
        partType,
        machineLine: 'ALL',
        newPurchasePrice: newPrice,
        expectedNewToolLife: 15_000_000,
        actualNewToolLife: 15_200_000,
        supplier: 'MISUMI (THAILAND) CO., LTD.',
        currency: 'THB',
        effectiveDate: '2025-01-01',
        drawingNo: item.drawingNo,
        nominalLengthMm,
        minAllowedLengthMm,
        maxRegrindCount: cycles,
        disposeAfterOneUse: isDisposable,
        priceRevisionHistory: [
          {
            id: `REV-${item.drawingNo}-001`,
            revisionDate: '2025-01-01',
            oldPrice: newPrice,
            newPrice: newPrice,
            currency: 'THB',
            changedBy: 'Somchai Prasert (Die Engineering)',
            reason: 'Baseline engineering procurement contract 2025',
            effectiveDate: '2025-01-01'
          }
        ],
        notes: item.regrindStandard.note,
        createdAt: '2025-01-01T08:00:00Z',
        updatedAt: '2025-01-01T08:00:00Z'
      });
    });

    return list;
  }

  /**
   * Seed realistic historical regrinding transactions spanning 2025-2026
   */
  private generateInitialTransactions(): RegrindingTransactionItem[] {
    const masters = this.generateInitialPartCostMasters();
    const rateMasters = this.generateInitialCostRateMasters();
    const defaultRate = rateMasters[0];
    const transactions: RegrindingTransactionItem[] = [];

    const sampleSpecs = [
      { drawingNo: 'DWG-PB-001', line: 'E1', date: '2026-01-12', cycle: 1, mHrs: 1.8, lHrs: 1.5, mRate: 350, lRate: 180, incLabor: false, cons: 50, extRepair: 0, transport: 100, qcCost: 0, other: 0, quality: 'PASS', actualLife: 1540000, dtCost: 0, qLossCost: 0 },
      { drawingNo: 'DWG-PB-001', line: 'E1', date: '2026-02-18', cycle: 2, mHrs: 1.8, lHrs: 1.5, mRate: 350, lRate: 180, incLabor: false, cons: 50, extRepair: 0, transport: 100, qcCost: 0, other: 0, quality: 'PASS', actualLife: 1490000, dtCost: 0, qLossCost: 0 },
      { drawingNo: 'DWG-PB-002', line: 'E2', date: '2026-01-20', cycle: 1, mHrs: 2.0, lHrs: 1.8, mRate: 350, lRate: 180, incLabor: false, cons: 60, extRepair: 0, transport: 120, qcCost: 50, other: 0, quality: 'PASS', actualLife: 1520000, dtCost: 0, qLossCost: 0 },
      { drawingNo: 'DWG-PB-003', line: 'E2', date: '2026-02-05', cycle: 3, mHrs: 2.2, lHrs: 2.0, mRate: 350, lRate: 180, incLabor: false, cons: 80, extRepair: 0, transport: 150, qcCost: 80, other: 0, quality: 'PASS', actualLife: 1480000, dtCost: 300, qLossCost: 150 },
      { drawingNo: 'DWG-IR-006', line: 'E4', date: '2026-03-10', cycle: 2, mHrs: 2.5, lHrs: 2.2, mRate: 580, lRate: 220, incLabor: false, cons: 100, extRepair: 0, transport: 150, qcCost: 100, other: 0, quality: 'PASS', actualLife: 1500000, dtCost: 0, qLossCost: 0 },
      { drawingNo: 'DWG-IR-007', line: 'E4', date: '2026-03-24', cycle: 1, mHrs: 2.8, lHrs: 2.5, mRate: 580, lRate: 220, incLabor: false, cons: 120, extRepair: 0, transport: 200, qcCost: 120, other: 0, quality: 'PASS', actualLife: 1600000, dtCost: 0, qLossCost: 0 },
      { drawingNo: 'DWG-LV-010', line: 'E5', date: '2026-04-14', cycle: 4, mHrs: 2.0, lHrs: 1.8, mRate: 350, lRate: 180, incLabor: false, cons: 70, extRepair: 0, transport: 120, qcCost: 60, other: 0, quality: 'CONDITIONAL', actualLife: 1320000, dtCost: 450, qLossCost: 200 },
      { drawingNo: 'DWG-LV-011', line: 'E5', date: '2026-05-02', cycle: 2, mHrs: 2.2, lHrs: 2.0, mRate: 350, lRate: 180, incLabor: false, cons: 80, extRepair: 0, transport: 120, qcCost: 70, other: 0, quality: 'PASS', actualLife: 1510000, dtCost: 0, qLossCost: 0 },
      { drawingNo: 'DWG-RF-014', line: 'E3-1', date: '2026-05-20', cycle: 1, mHrs: 2.4, lHrs: 2.0, mRate: 350, lRate: 180, incLabor: false, cons: 90, extRepair: 0, transport: 150, qcCost: 80, other: 0, quality: 'PASS', actualLife: 1550000, dtCost: 0, qLossCost: 0 },
      { drawingNo: 'DWG-RF-015', line: 'E3-1', date: '2026-06-11', cycle: 2, mHrs: 2.5, lHrs: 2.2, mRate: 350, lRate: 180, incLabor: false, cons: 100, extRepair: 0, transport: 150, qcCost: 90, other: 0, quality: 'PASS', actualLife: 1480000, dtCost: 0, qLossCost: 0 },
      { drawingNo: 'DWG-CO-024', line: 'E1', date: '2026-07-08', cycle: 3, mHrs: 3.0, lHrs: 2.8, mRate: 580, lRate: 220, incLabor: false, cons: 150, extRepair: 0, transport: 200, qcCost: 150, other: 0, quality: 'PASS', actualLife: 1530000, dtCost: 0, qLossCost: 0 },
      { drawingNo: 'DWG-CO-025', line: 'E2', date: '2026-08-15', cycle: 5, mHrs: 3.2, lHrs: 3.0, mRate: 580, lRate: 220, incLabor: false, cons: 180, extRepair: 0, transport: 200, qcCost: 180, other: 0, quality: 'CONDITIONAL', actualLife: 1380000, dtCost: 600, qLossCost: 350 },
      { drawingNo: 'DWG-SC-030', line: 'E4', date: '2026-09-04', cycle: 2, mHrs: 2.6, lHrs: 2.4, mRate: 350, lRate: 180, incLabor: false, cons: 110, extRepair: 0, transport: 180, qcCost: 100, other: 0, quality: 'PASS', actualLife: 1520000, dtCost: 0, qLossCost: 0 },
      { drawingNo: 'DWG-CC-036', line: 'E5', date: '2026-09-22', cycle: 1, mHrs: 2.5, lHrs: 2.2, mRate: 350, lRate: 180, incLabor: false, cons: 100, extRepair: 0, transport: 160, qcCost: 90, other: 0, quality: 'PASS', actualLife: 1560000, dtCost: 0, qLossCost: 0 },
      { drawingNo: 'DWG-PB-001', line: 'E1', date: '2026-10-05', cycle: 3, mHrs: 1.8, lHrs: 1.5, mRate: 350, lRate: 180, incLabor: false, cons: 50, extRepair: 0, transport: 100, qcCost: 50, other: 0, quality: 'PASS', actualLife: undefined, dtCost: 0, qLossCost: 0 },
      { drawingNo: 'DWG-PB-002', line: 'E1', date: '2026-10-18', cycle: 2, mHrs: 2.0, lHrs: 1.8, mRate: 350, lRate: 180, incLabor: false, cons: 60, extRepair: 0, transport: 110, qcCost: 60, other: 0, quality: 'PASS', actualLife: undefined, dtCost: 0, qLossCost: 0 }
    ];

    sampleSpecs.forEach((spec, idx) => {
      const master = masters.find(m => m.drawingNo === spec.drawingNo) || masters[0];
      const repairId = `REP-2026-${String(idx + 1).padStart(4, '0')}`;
      const hasActualLife = spec.actualLife !== undefined && spec.actualLife > 0;
      const expectedLife = 1_500_000;

      const calc = CostSavingCalculationService.computeTransactionMetrics({
        actualMachineHours: spec.mHrs,
        actualLaborHours: spec.lHrs,
        machineCostRateRef: spec.mRate,
        laborRateRef: spec.lRate,
        includesLaborInMachineRate: spec.incLabor,
        actualConsumablesCost: spec.cons,
        actualExternalRepairCost: spec.extRepair,
        actualTransportationCost: spec.transport,
        actualQcCost: spec.qcCost,
        otherCost: spec.other,
        downtimeCost: spec.dtCost,
        qualityLossCost: spec.qLossCost,
        newPurchasePrice: master.newPurchasePrice,
        expectedNewToolLife: master.expectedNewToolLife,
        actualNewToolLife: master.actualNewToolLife,
        expectedLifeAfterRepair: expectedLife,
        actualLifeAfterRepair: spec.actualLife,
        regrindingNo: spec.cycle,
        maxRegrindCount: master.maxRegrindCount
      });

      transactions.push({
        id: `TX-${repairId}`,
        repairId,
        partNo: master.partNo,
        partName: master.partName,
        machineLine: spec.line as any,
        repairDate: spec.date,
        regrindingNo: spec.cycle,
        rateMasterId: spec.mRate === 580 ? 'CR-GRIND-02' : 'CR-GRIND-01',
        rateMasterMachineName: spec.mRate === 580 ? 'WASINO CNC Optical Profile Grinder #2' : 'OKAMOTO High-Precision Surface Grinder #1',
        actualMachineHours: spec.mHrs,
        actualSetupHours: 0.5,
        actualLaborHours: spec.lHrs,
        machineCostRateRef: spec.mRate,
        laborRateRef: spec.lRate,
        includesLaborInMachineRate: spec.incLabor,
        machineCost: calc.machineCost,
        laborCost: calc.laborCost,
        actualConsumablesCost: spec.cons,
        actualExternalRepairCost: spec.extRepair,
        actualTransportationCost: spec.transport,
        actualQcCost: spec.qcCost,
        otherDirectCost: spec.other,
        directRepairCost: calc.directRepairCost,
        repairCost: calc.directRepairCost,
        transportationCost: spec.transport,
        internalLaborCost: calc.laborCost,
        otherCost: spec.other,
        estimatedMachineHours: spec.mHrs,
        estimatedSetupHours: 0.5,
        estimatedLaborHours: spec.lHrs,
        estimatedConsumablesCost: spec.cons,
        estimatedTotalRepairCost: calc.directRepairCost,
        costVarianceThb: calc.costVarianceThb,
        costVariancePercentage: calc.costVariancePercentage,
        totalRepairCost: calc.totalRepairCost,
        shotCountBeforeRepair: (spec.cycle - 1) * 1_500_000,
        shotCountAfterRepair: (spec.cycle - 1) * 1_500_000,
        expectedLifeAfterRepair: expectedLife,
        actualLifeAfterRepair: spec.actualLife,
        hasActualLife,
        supplier: 'SAN-EI PRECISION TOOLING (THAILAND)',
        qualityResult: spec.quality as any,
        downtimeCost: spec.dtCost,
        qualityLossCost: spec.qLossCost,
        newPurchaseEquivalentCost: calc.newPurchaseEquivalentCost,
        grossSaving: calc.grossSaving,
        netSaving: calc.netSaving,
        savingPercentage: calc.savingPercentage,
        costPerShotNewTool: calc.newToolCostPerShot,
        costPerShotRegrind: calc.regrindingCostPerShot,
        costPerShotIsEstimated: calc.costPerShotIsEstimated,
        fairTargetShots: calc.fairTargetShots,
        fairNewToolCost: calc.fairNewToolCost,
        fairRegrindEquivalentCost: calc.fairRegrindEquivalentCost,
        fairNormalizedSaving: calc.fairNormalizedSaving,
        fairAssumptions: calc.fairAssumptions,
        remainingLengthMm: Number((master.nominalLengthMm - (spec.cycle * 0.12)).toFixed(2)),
        grindDepthMm: 0.12,
        remarks: spec.dtCost > 0 ? 'พบ Downtime เล็กน้อยระหว่างสลับแม่พิมพ์' : 'งานเจียรสมบูรณ์ตามสเปค',
        createdAt: `${spec.date}T10:00:00Z`,
        updatedAt: `${spec.date}T10:00:00Z`
      });
    });

    return transactions;
  }



  // =========================================================================
  // Part Cost Master CRUD
  // =========================================================================

  public getPartCostMasters(): PartCostMasterItem[] {
    try {
      const raw = safeStorage.getItem(STORAGE_KEYS.PART_COST_MASTERS);
      const storedList: PartCostMasterItem[] = raw ? JSON.parse(raw) : this.generateInitialPartCostMasters();

      const masterParts = storageService.getPartMasters();
      if (!masterParts || masterParts.length === 0) {
        return storedList;
      }

      const lifeStandards = storageService.getLifeStandards();
      const regrindStandards = storageService.getRegrindMasterStandards();
      const lineConfigs = storageService.getLineConfigs();
      const exchangeRate = storageService.getUsdExchangeRate();

      const mapByCode = new Map<string, PartCostMasterItem>();
      storedList.forEach(item => {
        const key = (item.partNo || item.drawingNo || '').toUpperCase();
        if (key) mapByCode.set(key, item);
      });

      const mergedList: PartCostMasterItem[] = masterParts.map((pm) => {
        const key = pm.partCode.toUpperCase();
        const existing = mapByCode.get(key) || mapByCode.get((pm.drawingNumber || '').toUpperCase());
        const lifeStd = lifeStandards.find(
          l => l.configKey?.partCode === pm.partCode || l.partCode === pm.partCode || l.id === pm.partCode
        );
        const regrindStd = regrindStandards.find(
          r => r.partCode === pm.partCode || r.partName?.toUpperCase() === pm.partName.toUpperCase()
        );

        const canonical = resolveCanonicalPartSpecs(pm, {
          lifeStd,
          regrindStd,
          lineConfigs,
          exchangeRate
        });

        const isDie = pm.partName.toUpperCase().includes('DIE');
        const isBlade = pm.partName.toUpperCase().includes('BLADE');
        const isPin = pm.partName.toUpperCase().includes('PIN');
        const isCorner = pm.partName.toUpperCase().includes('CORNER');
        const isCenter = pm.partName.toUpperCase().includes('CENTER');

        const partType: PartCategoryType = isDie ? 'DIE'
          : isBlade ? 'BLADE'
          : isPin ? 'PIN'
          : isCorner ? 'CORNER_CUT'
          : isCenter ? 'CENTER_PUNCH'
          : 'PUNCH';

        const shotLifeInShots = canonical.shotLifeMillion && canonical.shotLifeMillion > 0
          ? Math.round(canonical.shotLifeMillion * 1_000_000)
          : (existing?.expectedNewToolLife ?? 0);

        const machineLineLabel: PartCostMasterItem['machineLine'] =
          canonical.applicableLines.length === 1
            ? canonical.applicableLines[0]
            : (existing?.machineLine || 'ALL');

        if (existing) {
          return {
            ...existing,
            partNo: pm.partCode,
            partName: pm.partName,
            stage: pm.stageName,
            drawingNo: canonical.drawingNumber,
            partType: existing.partType || partType,
            machineLine: machineLineLabel,
            newPurchasePrice: canonical.purchasePriceThb,
            purchasePriceUsd: canonical.purchasePriceUsd,
            supplier: canonical.supplier,
            expectedNewToolLife: shotLifeInShots,
            nominalLengthMm: canonical.nominalLengthMm,
            minAllowedLengthMm: canonical.minAllowedLengthMm,
            maxRegrindCount: canonical.maxRegrindCount,
            disposeAfterOneUse: canonical.disposeAfterOneUse
          };
        } else {
          return {
            id: `PCM-${pm.partCode}`,
            partNo: pm.partCode,
            partName: pm.partName,
            stage: pm.stageName,
            partType,
            machineLine: machineLineLabel,
            newPurchasePrice: canonical.purchasePriceThb,
            purchasePriceUsd: canonical.purchasePriceUsd,
            expectedNewToolLife: shotLifeInShots,
            actualNewToolLife: shotLifeInShots,
            supplier: canonical.supplier,
            currency: 'THB',
            effectiveDate: '2025-01-01',
            drawingNo: canonical.drawingNumber,
            nominalLengthMm: canonical.nominalLengthMm,
            minAllowedLengthMm: canonical.minAllowedLengthMm,
            maxRegrindCount: canonical.maxRegrindCount,
            disposeAfterOneUse: canonical.disposeAfterOneUse,
            priceRevisionHistory: [
              {
                id: `REV-${pm.partCode}-001`,
                revisionDate: '2025-01-01',
                oldPrice: canonical.purchasePriceThb,
                newPrice: canonical.purchasePriceThb,
                currency: 'THB',
                changedBy: 'Auto Linked Part Master',
                reason: 'Automatic sync from Part Master Dictionary',
                effectiveDate: '2025-01-01'
              }
            ],
            notes: 'Auto linked from Part Master',
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          };
        }
      });

      return mergedList;
    } catch {
      return this.generateInitialPartCostMasters();
    }
  }

  public getPartCostMasterByPartNo(partNo: string, partName?: string): PartCostMasterItem | undefined {
    const list = this.getPartCostMasters();
    return findMatchingCostMaster(list, partNo, partName);
  }

  public savePartCostMaster(
    item: PartCostMasterItem,
    updatedBy: string = 'Authorized Engineer',
    revisionReason?: string
  ): { success: boolean; message: string; data?: PartCostMasterItem } {
    try {
      const list = this.getPartCostMasters();
      const existingIdx = list.findIndex(p => p.id === item.id || p.partNo.toUpperCase() === item.partNo.toUpperCase());

      const now = new Date().toISOString();
      const nowFormatted = now.slice(0, 10);

      if (existingIdx >= 0) {
        const existing = list[existingIdx];
        const revisions = [...(existing.priceRevisionHistory || [])];

        // If price or currency changed, log revision history entry
        if (existing.newPurchasePrice !== item.newPurchasePrice || existing.currency !== item.currency) {
          const revEntry: PriceRevisionHistoryEntry = {
            id: `REV-${item.partNo}-${Date.now()}`,
            revisionDate: now,
            oldPrice: existing.newPurchasePrice,
            newPrice: item.newPurchasePrice,
            currency: item.currency,
            changedBy: updatedBy,
            reason: revisionReason || 'Manual Price Update / Contract Revision',
            effectiveDate: item.effectiveDate || nowFormatted
          };
          revisions.unshift(revEntry);
        }

        const updated: PartCostMasterItem = {
          ...item,
          priceRevisionHistory: revisions,
          updatedAt: now
        };

        list[existingIdx] = updated;
        safeStorage.setItem(STORAGE_KEYS.PART_COST_MASTERS, JSON.stringify(list));

        // Bidirectional sync back to canonical PartMaster
        try {
          const pmList = storageService.getPartMasters();
          const pmMatch = pmList.find(
            p => p.partCode.toUpperCase() === item.partNo.toUpperCase() ||
              (item.drawingNo && (p.drawingNumber || '').toUpperCase() === item.drawingNo.toUpperCase())
          );
          if (pmMatch) {
            const rate = storageService.getUsdExchangeRate();
            const thb = Number(item.newPurchasePrice || 0);
            const usd = item.purchasePriceUsd !== undefined && item.purchasePriceUsd > 0
              ? Number(item.purchasePriceUsd)
              : (thb > 0 ? Number((thb / rate).toFixed(2)) : 0);
            storageService.savePartMaster({
              ...pmMatch,
              purchasePriceThb: thb,
              purchasePriceUsd: usd,
              supplier: item.supplier || pmMatch.supplier
            });
          }
        } catch {
          // Ignore sync failure
        }

        this.notify();
        return { success: true, message: `อัปเดต Part Cost Master "${item.partNo}" สำเร็จ`, data: updated };
      } else {
        // Prevent duplicate Part No
        const duplicate = list.some(p => p.partNo.toUpperCase() === item.partNo.toUpperCase());
        if (duplicate) {
          return { success: false, message: `รหัส Part No. "${item.partNo}" มีอยู่ในระบบแล้ว` };
        }

        const newEntry: PartCostMasterItem = {
          ...item,
          id: item.id || `PCM-${item.partNo}-${Date.now()}`,
          priceRevisionHistory: [
            {
              id: `REV-${item.partNo}-${Date.now()}`,
              revisionDate: now,
              oldPrice: item.newPurchasePrice,
              newPrice: item.newPurchasePrice,
              currency: item.currency,
              changedBy: updatedBy,
              reason: revisionReason || 'Initial Registration',
              effectiveDate: item.effectiveDate || nowFormatted
            }
          ],
          createdAt: now,
          updatedAt: now
        };

        list.push(newEntry);
        safeStorage.setItem(STORAGE_KEYS.PART_COST_MASTERS, JSON.stringify(list));
        this.notify();
        return { success: true, message: `บันทึกชิ้นส่วนใหม่ "${item.partNo}" สำเร็จ`, data: newEntry };
      }
    } catch (err: any) {
      return { success: false, message: `ข้อผิดพลาดในการบันทึก: ${err.message}` };
    }
  }

  public deletePartCostMaster(id: string): { success: boolean; message: string } {
    try {
      const list = this.getPartCostMasters();
      const idx = list.findIndex(p => p.id === id || p.partNo === id);
      if (idx < 0) return { success: false, message: 'ไม่พบรายการที่ต้องการลบ' };

      const removed = list.splice(idx, 1)[0];
      safeStorage.setItem(STORAGE_KEYS.PART_COST_MASTERS, JSON.stringify(list));
      this.notify();
      return { success: true, message: `ลบรายการราคา "${removed.partNo}" เรียบร้อยแล้ว` };
    } catch (err: any) {
      return { success: false, message: `เกิดข้อผิดพลาดในการลบ: ${err.message}` };
    }
  }

  // =========================================================================
  // Regrinding Transactions CRUD
  // =========================================================================

  public getTransactions(filter?: CostDashboardFilter): RegrindingTransactionItem[] {
    try {
      const raw = safeStorage.getItem(STORAGE_KEYS.REGRIND_TRANSACTIONS);
      let list: RegrindingTransactionItem[] = raw ? JSON.parse(raw) : this.generateInitialTransactions();

      if (!filter) return list;

      return list.filter(tx => {
        // Line filter
        if (filter.lineId && filter.lineId !== 'ALL' && tx.machineLine !== filter.lineId) {
          return false;
        }

        // Part No filter
        if (filter.partNo && filter.partNo !== 'ALL' && tx.partNo.toUpperCase() !== filter.partNo.toUpperCase()) {
          return false;
        }

        // Quality status filter
        if (filter.qualityStatus && filter.qualityStatus !== 'ALL' && tx.qualityResult !== filter.qualityStatus) {
          return false;
        }

        // Actual vs Estimated filter
        if (filter.dataTypeFilter === 'ACTUAL_ONLY' && !tx.hasActualLife) {
          return false;
        }
        if (filter.dataTypeFilter === 'ESTIMATED_ONLY' && tx.hasActualLife) {
          return false;
        }

        // Date range filter
        if (filter.startDate && tx.repairDate < filter.startDate) {
          return false;
        }
        if (filter.endDate && tx.repairDate > filter.endDate) {
          return false;
        }

        // Period filter (Month / Quarter / Year)
        if (filter.periodType === 'YEARLY' && filter.year) {
          const yr = new Date(tx.repairDate).getFullYear();
          if (yr !== filter.year) return false;
        } else if (filter.periodType === 'MONTHLY' && filter.year && filter.month) {
          const d = new Date(tx.repairDate);
          if (d.getFullYear() !== filter.year || (d.getMonth() + 1) !== filter.month) return false;
        } else if (filter.periodType === 'QUARTERLY' && filter.year && filter.quarter) {
          const d = new Date(tx.repairDate);
          const q = Math.floor(d.getMonth() / 3) + 1;
          if (d.getFullYear() !== filter.year || q !== filter.quarter) return false;
        }

        return true;
      });
    } catch {
      return this.generateInitialTransactions();
    }
  }

  public getTransactionById(id: string): RegrindingTransactionItem | undefined {
    const list = this.getTransactions();
    return list.find(t => t.id === id || t.repairId === id);
  }

  /**
   * Save or Update a Regrinding Transaction with duplicate check and automated formula evaluation
   */
  public saveTransaction(txInput: Partial<RegrindingTransactionItem>): {
    success: boolean;
    message: string;
    data?: RegrindingTransactionItem;
  } {
    try {
      const list = this.getTransactions();
      const masters = this.getPartCostMasters();

      if (!txInput.partNo) {
        return { success: false, message: 'กรุณาระบุ Part No.' };
      }
      if (!txInput.repairDate) {
        return { success: false, message: 'กรุณาระบุวันที่ซ่อม (Repair Date)' };
      }

      const partMaster = findMatchingCostMaster(masters, txInput.partNo, txInput.partName);
      const newPurchasePrice = partMaster ? partMaster.newPurchasePrice : 15000;
      const expectedNewToolLife = partMaster ? partMaster.expectedNewToolLife : 15_000_000;
      const actualNewToolLife = partMaster?.actualNewToolLife;
      const maxRegrindCount = partMaster ? partMaster.maxRegrindCount : 12;

      // Duplicate prevention rule:
      // A transaction is considered duplicate if the same repairId exists (on edit, different id)
      // or if another transaction exists with the exact same partNo + regrindingNo + repairDate
      const isEdit = !!txInput.id;
      const isDuplicateRepairId = list.some(t => (!isEdit || t.id !== txInput.id) && t.repairId.toUpperCase() === txInput.repairId?.toUpperCase());
      if (isDuplicateRepairId && txInput.repairId) {
        return { success: false, message: `รหัสใบซ่อม (Repair ID: "${txInput.repairId}") มีอยู่ในระบบแล้ว ห้ามบันทึกซ้ำ` };
      }

      const isDuplicatePartCycleDate = list.some(t => 
        (!isEdit || t.id !== txInput.id) &&
        t.partNo.toUpperCase() === txInput.partNo?.toUpperCase() &&
        t.regrindingNo === txInput.regrindingNo &&
        t.repairDate === txInput.repairDate
      );
      if (isDuplicatePartCycleDate) {
        return { 
          success: false, 
          message: `พบรายการซ้ำ: Part No "${txInput.partNo}" รอบเจียรที่ ${txInput.regrindingNo} ในวันที่ ${txInput.repairDate} ได้ถูกบันทึกไปแล้ว` 
        };
      }

      const hasActualLife = typeof txInput.actualLifeAfterRepair === 'number' && txInput.actualLifeAfterRepair > 0;
      const expectedLife = txInput.expectedLifeAfterRepair || 1_500_000;

      // Execute calculation pipeline
      const calc = CostSavingCalculationService.computeTransactionMetrics({
        actualMachineHours: txInput.actualMachineHours || 0,
        actualSetupHours: txInput.actualSetupHours || 0,
        actualLaborHours: txInput.actualLaborHours ?? txInput.laborHours ?? 0,
        laborHours: txInput.laborHours ?? txInput.actualLaborHours ?? 0,
        machineCostRateRef: txInput.machineCostRateRef || 0,
        laborRateRef: txInput.laborRateRef || 0,
        includesLaborInMachineRate: txInput.includesLaborInMachineRate,
        actualConsumablesCost: txInput.actualConsumablesCost,
        actualExternalRepairCost: txInput.actualExternalRepairCost || txInput.repairCost,
        actualTransportationCost: txInput.actualTransportationCost || txInput.transportationCost,
        actualQcCost: txInput.actualQcCost,
        sparePartsCost: txInput.sparePartsCost,
        sparePartsUsed: txInput.sparePartsUsed,
        otherCost: txInput.otherDirectCost || txInput.otherCost,
        repairCost: txInput.repairCost || 0,
        transportationCost: txInput.transportationCost || 0,
        internalLaborCost: txInput.internalLaborCost || 0,
        estimatedTotalRepairCost: txInput.estimatedTotalRepairCost,
        downtimeCost: txInput.downtimeCost || 0,
        qualityLossCost: txInput.qualityLossCost || 0,
        newPurchasePrice,
        expectedNewToolLife,
        actualNewToolLife,
        expectedLifeAfterRepair: expectedLife,
        actualLifeAfterRepair: txInput.actualLifeAfterRepair,
        regrindingNo: txInput.regrindingNo || 1,
        maxRegrindCount,
        nominalLengthMm: partMaster?.nominalLengthMm,
        minAllowedLengthMm: partMaster?.minAllowedLengthMm,
        remainingLengthMm: txInput.remainingLengthMm,
        disposeAfterOneUse: partMaster?.disposeAfterOneUse,
        qualityResult: txInput.qualityResult
      });

      const now = new Date().toISOString();
      const repairId = txInput.repairId?.trim() || `REP-${Date.now().toString().slice(-6)}`;

      const completeRecord: RegrindingTransactionItem = {
        id: txInput.id || `TX-${repairId}-${Date.now()}`,
        repairId,
        partNo: txInput.partNo,
        partName: txInput.partName || partMaster?.partName || txInput.partNo,
        machineLine: txInput.machineLine || 'E1',
        repairDate: txInput.repairDate,
        regrindingNo: Number(txInput.regrindingNo || 1),

        // Rate Master References & Hours
        rateMasterId: txInput.rateMasterId,
        rateMasterMachineName: txInput.rateMasterMachineName || txInput.supplier,
        actualMachineHours: Number(txInput.actualMachineHours || 0),
        actualSetupHours: Number(txInput.actualSetupHours || 0),
        actualLaborHours: Number(txInput.actualLaborHours ?? txInput.laborHours ?? 0),
        laborHours: Number(txInput.laborHours ?? txInput.actualLaborHours ?? 0),
        machineCostRateRef: Number(txInput.machineCostRateRef || 0),
        laborRateRef: Number(txInput.laborRateRef || 0),
        includesLaborInMachineRate: !!txInput.includesLaborInMachineRate,

        // Spare Parts Used & Cost
        sparePartsUsed: txInput.sparePartsUsed || '',
        sparePartsCost: Number(txInput.sparePartsCost || 0),

        // Computed Costs
        machineCost: calc.machineCost,
        laborCost: calc.laborCost,
        actualConsumablesCost: Number(txInput.actualConsumablesCost || txInput.otherCost || 0),
        actualExternalRepairCost: Number(txInput.actualExternalRepairCost || txInput.repairCost || 0),
        actualTransportationCost: Number(txInput.actualTransportationCost || txInput.transportationCost || 0),
        actualQcCost: Number(txInput.actualQcCost || 0),
        otherDirectCost: Number(txInput.otherDirectCost || txInput.otherCost || 0),
        directRepairCost: calc.directRepairCost,

        // Legacy compatibility
        repairCost: calc.directRepairCost,
        transportationCost: Number(txInput.actualTransportationCost || txInput.transportationCost || 0),
        internalLaborCost: calc.laborCost,
        otherCost: Number(txInput.otherDirectCost || txInput.otherCost || 0),

        // Estimates vs Actuals
        estimatedMachineHours: txInput.estimatedMachineHours,
        estimatedSetupHours: txInput.estimatedSetupHours,
        estimatedLaborHours: txInput.estimatedLaborHours,
        estimatedConsumablesCost: txInput.estimatedConsumablesCost,
        estimatedTotalRepairCost: calc.estimatedTotalRepairCost,
        costVarianceThb: calc.costVarianceThb,
        costVariancePercentage: calc.costVariancePercentage,

        totalRepairCost: calc.totalRepairCost,
        shotCountBeforeRepair: Number(txInput.shotCountBeforeRepair || 0),
        shotCountAfterRepair: Number(txInput.shotCountAfterRepair || 0),
        expectedLifeAfterRepair: expectedLife,
        actualLifeAfterRepair: txInput.actualLifeAfterRepair,
        hasActualLife,
        supplier: txInput.supplier || 'Internal Tool Room',
        qualityResult: txInput.qualityResult || 'PASS',
        downtimeCost: Number(txInput.downtimeCost || 0),
        qualityLossCost: Number(txInput.qualityLossCost || 0),
        newPurchaseEquivalentCost: calc.newPurchaseEquivalentCost,
        grossSaving: calc.grossSaving,
        netSaving: calc.netSaving,
        savingPercentage: calc.savingPercentage,
        costPerShotNewTool: calc.newToolCostPerShot,
        costPerShotRegrind: calc.regrindingCostPerShot,
        costPerShotIsEstimated: calc.costPerShotIsEstimated,
        fairTargetShots: calc.fairTargetShots,
        fairNewToolCost: calc.fairNewToolCost,
        fairRegrindEquivalentCost: calc.fairRegrindEquivalentCost,
        fairNormalizedSaving: calc.fairNormalizedSaving,
        fairAssumptions: calc.fairAssumptions,
        remainingLengthMm: txInput.remainingLengthMm,
        grindDepthMm: txInput.grindDepthMm,
        surfaceRoughnessRa: txInput.surfaceRoughnessRa,
        remarks: txInput.remarks,
        technicianName: txInput.technicianName,
        inspectorName: txInput.inspectorName,
        createdAt: txInput.createdAt || now,
        updatedAt: now
      };

      if (isEdit) {
        const idx = list.findIndex(t => t.id === txInput.id);
        if (idx >= 0) {
          list[idx] = completeRecord;
        } else {
          list.unshift(completeRecord);
        }
      } else {
        list.unshift(completeRecord);
      }

      safeStorage.setItem(STORAGE_KEYS.REGRIND_TRANSACTIONS, JSON.stringify(list));
      this.notify();

      return {
        success: true,
        message: `บันทึกธุรกรรมการเจียร ${completeRecord.repairId} (${completeRecord.partNo}) สำเร็จแล้ว ประหยัดสุทธิ: ฿${completeRecord.netSaving.toLocaleString()}`,
        data: completeRecord
      };
    } catch (err: any) {
      return { success: false, message: `ข้อผิดพลาดในการบันทึกธุรกรรม: ${err.message}` };
    }
  }

  public deleteTransaction(id: string): { success: boolean; message: string } {
    try {
      const list = this.getTransactions();
      const filtered = list.filter(t => t.id !== id && t.repairId !== id);
      if (filtered.length === list.length) {
        return { success: false, message: 'ไม่พบรายการที่ต้องการลบ' };
      }
      safeStorage.setItem(STORAGE_KEYS.REGRIND_TRANSACTIONS, JSON.stringify(filtered));
      this.notify();
      return { success: true, message: 'ลบรายการธุรกรรมเรียบร้อยแล้ว' };
    } catch (err: any) {
      return { success: false, message: `ลบไม่สำเร็จ: ${err.message}` };
    }
  }

  /**
   * Rule 6: Get chronological regrinding history for a specific part
   */
  public getPartHistory(partNo: string): {
    part: PartCostMasterItem | undefined;
    history: Array<RegrindingTransactionItem & {
      cumulativeRepairCost: number;
      cumulativeShotsAchieved: number;
      remainingLifePercent: number;
    }>;
    totalSavingsThb: number;
    totalRepairCostThb: number;
    totalShotsAchieved: number;
  } {
    const part = this.getPartCostMasterByPartNo(partNo);
    const allTx = this.getTransactions();
    const partTx = allTx
      .filter(t => t.partNo.toUpperCase() === partNo.toUpperCase())
      .sort((a, b) => new Date(a.repairDate).getTime() - new Date(b.repairDate).getTime());

    let runningCost = 0;
    let runningShots = 0;
    let totalSavingsThb = 0;

    const maxCycles = part?.maxRegrindCount || 12;

    const enriched = partTx.map(tx => {
      runningCost += tx.totalRepairCost || 0;
      const shotsThisCycle = tx.hasActualLife ? (tx.actualLifeAfterRepair || 0) : (tx.expectedLifeAfterRepair || 0);
      runningShots += shotsThisCycle;
      totalSavingsThb += tx.netSaving || 0;

      const remainingCycles = Math.max(0, maxCycles - tx.regrindingNo);
      const remainingLifePercent = maxCycles > 0 ? Math.round((remainingCycles / maxCycles) * 100) : 0;

      return {
        ...tx,
        cumulativeRepairCost: Number(runningCost.toFixed(2)),
        cumulativeShotsAchieved: runningShots,
        remainingLifePercent
      };
    });

    return {
      part,
      history: enriched,
      totalSavingsThb: Number(totalSavingsThb.toFixed(2)),
      totalRepairCostThb: Number(runningCost.toFixed(2)),
      totalShotsAchieved: runningShots
    };
  }

  // =========================================================================
  // Rule 8: Exporting Reports to Excel (.xlsx) and CSV
  // =========================================================================

  public exportToExcel(
    transactions: RegrindingTransactionItem[],
    metrics: CostSummaryMetrics,
    periodLabel: string = 'All-Time'
  ): { success: boolean; message?: string } {
    try {
      const wb = XLSX.utils.book_new();

      // Sheet 1: Summary Sheet
      const summaryData = [
        ['FIN DIE REGRINDING PRO - COST SAVING & REGRINDING EXECUTIVE REPORT'],
        ['Generated At:', new Date().toLocaleString()],
        ['Period Filter:', periodLabel],
        [''],
        ['EXECUTIVE KPI SUMMARY', 'VALUE', 'UNIT', 'REMARKS'],
        ['Total Regrinding Transactions', metrics.totalTransactions, 'Transactions', 'จำนวนครั้งที่เจียรทั้งหมด'],
        ['Total Regrinding Cost', metrics.totalRegrindingCost, 'THB', 'ต้นทุนค่าเจียรและค่าใช้จ่ายรวม'],
        ['New Purchase Equivalent Cost', metrics.newPurchaseEquivalentCost, 'THB', 'มูลค่าอ้างอิงหากจัดซื้อใหม่'],
        ['Gross Saving', metrics.grossSaving, 'THB', 'ยอดประหยัดขั้นต้น (Equivalent - Repair)'],
        ['Net Saving', metrics.netSaving, 'THB', 'ยอดประหยัดสุทธิ (หัก Downtime & Loss)'],
        ['Saving Percentage', `${metrics.savingPercentage}%`, '%', 'อัตราส่วนประหยัดสุทธิ'],
        [''],
        ['DATA INTEGRITY BREAKDOWN', 'VALUE', 'REMARKS'],
        ['Actual Life Records (Actual)', metrics.actualTransactionsCount, `Net Saving: ฿${metrics.actualNetSaving.toLocaleString()}`],
        ['Estimated Life Records (Expected)', metrics.estimatedTransactionsCount, `Net Saving: ฿${metrics.estimatedNetSaving.toLocaleString()} (แสดงค่าประมาณ)`],
        [''],
        ['COST COMPONENT BREAKDOWN', 'AMOUNT (THB)'],
        ['Direct Repair Cost', metrics.directRepairCost],
        ['Transportation Cost', metrics.transportationCost],
        ['Internal Labor Cost', metrics.internalLaborCost],
        ['Other Costs (Coating/Shims)', metrics.otherCost],
        ['Downtime Impact Cost', metrics.downtimeCost],
        ['Quality Scrap Loss Cost', metrics.qualityLossCost]
      ];
      const wsSummary = XLSX.utils.aoa_to_sheet(summaryData);
      XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary KPI');

      // Sheet 2: Transaction Details Sheet
      const rows = transactions.map(t => ({
        'Repair ID': t.repairId,
        'Part No': t.partNo,
        'Part Name': t.partName,
        'Line': t.machineLine,
        'Repair Date': t.repairDate,
        'Regrind Cycle': t.regrindingNo,
        'Labor Hours (ชม.)': t.actualLaborHours || t.laborHours || 0,
        'Spare Parts Used (อะไหล่ที่ใช้)': t.sparePartsUsed || '-',
        'Spare Parts Cost (THB)': t.sparePartsCost || 0,
        'Repair Cost (THB)': t.repairCost,
        'Transport Cost (THB)': t.transportationCost,
        'Labor Cost (THB)': t.internalLaborCost,
        'Other Cost (THB)': t.otherCost,
        'Total Repair Cost (THB)': t.totalRepairCost,
        'Downtime Cost (THB)': t.downtimeCost,
        'Quality Loss Cost (THB)': t.qualityLossCost,
        'New Purchase Equivalent (THB)': t.newPurchaseEquivalentCost,
        'Gross Saving (THB)': t.grossSaving,
        'Net Saving (THB)': t.netSaving,
        'Saving %': `${t.savingPercentage}%`,
        'Life Type': t.hasActualLife ? 'ACTUAL' : 'ESTIMATED (ประมาณการ)',
        'Shots After Repair': t.hasActualLife ? t.actualLifeAfterRepair : t.expectedLifeAfterRepair,
        'Cost Per Shot - New (THB)': t.costPerShotNewTool,
        'Cost Per Shot - Regrind (THB)': t.costPerShotRegrind,
        'Quality Result': t.qualityResult,
        'Supplier': t.supplier,
        'Fair Target Shots': t.fairTargetShots,
        'Fair Normalized Saving (THB)': t.fairNormalizedSaving,
        'Remarks': t.remarks || ''
      }));

      const wsDetails = XLSX.utils.json_to_sheet(rows);
      XLSX.utils.book_append_sheet(wb, wsDetails, 'Transaction Details');

      // Trigger browser download
      XLSX.writeFile(wb, `FinDie_Cost_Saving_Report_${periodLabel.replace(/\s+/g, '_')}_${Date.now()}.xlsx`);
      return { success: true };
    } catch (err: any) {
      console.error('Excel Export Error:', err);
      return { success: false, message: `ไม่สามารถส่งออก Excel ได้: ${err.message}` };
    }
  }

  public exportToCsv(transactions: RegrindingTransactionItem[]): { success: boolean; message?: string } {
    try {
      const headers = [
        'Repair_ID',
        'Part_No',
        'Part_Name',
        'Line',
        'Repair_Date',
        'Regrind_Cycle',
        'Labor_Hours',
        'Spare_Parts_Used',
        'Spare_Parts_Cost_THB',
        'Repair_Cost_THB',
        'Transport_Cost_THB',
        'Labor_Cost_THB',
        'Other_Cost_THB',
        'Total_Repair_Cost_THB',
        'Downtime_Cost_THB',
        'Quality_Loss_Cost_THB',
        'New_Purchase_Equivalent_THB',
        'Gross_Saving_THB',
        'Net_Saving_THB',
        'Saving_Percent',
        'Data_Status',
        'Shots_Used',
        'Cost_Per_Shot_New',
        'Cost_Per_Shot_Regrind',
        'Quality_Result',
        'Supplier',
        'Fair_Normalized_Saving_THB'
      ];

      const csvRows = [headers.join(',')];

      transactions.forEach(t => {
        const row = [
          t.repairId,
          `"${t.partNo}"`,
          `"${t.partName.replace(/"/g, '""')}"`,
          t.machineLine,
          t.repairDate,
          t.regrindingNo,
          t.actualLaborHours || t.laborHours || 0,
          `"${(t.sparePartsUsed || '').replace(/"/g, '""')}"`,
          t.sparePartsCost || 0,
          t.repairCost,
          t.transportationCost,
          t.internalLaborCost,
          t.otherCost,
          t.totalRepairCost,
          t.downtimeCost,
          t.qualityLossCost,
          t.newPurchaseEquivalentCost,
          t.grossSaving,
          t.netSaving,
          t.savingPercentage,
          t.hasActualLife ? 'ACTUAL' : 'ESTIMATED',
          t.hasActualLife ? t.actualLifeAfterRepair : t.expectedLifeAfterRepair,
          t.costPerShotNewTool,
          t.costPerShotRegrind,
          t.qualityResult,
          `"${t.supplier}"`,
          t.fairNormalizedSaving
        ];
        csvRows.push(row.join(','));
      });

      const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `FinDie_Cost_Saving_Data_${Date.now()}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      return { success: true };
    } catch (err: any) {
      console.error('CSV Export Error:', err);
      return { success: false, message: `ไม่สามารถส่งออก CSV ได้: ${err.message}` };
    }
  }
}

export const costSavingService = new CostSavingService();
