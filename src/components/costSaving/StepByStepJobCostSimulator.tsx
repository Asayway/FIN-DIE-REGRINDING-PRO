import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  Copy,
  Check,
  RotateCcw,
  Sliders,
  AlertTriangle,
  Save,
  Plus,
  Trash2,
  History,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  RefreshCw,
  Layers,
  X
} from 'lucide-react';
import {
  TrueJobCostSimulationInput,
  TrueCostFactorProfile,
  CostRateMasterItem,
  TechnicianSkillGrade
} from '../../types/costSaving';
import {
  CostSavingCalculationService,
  DEFAULT_SKILL_ALLOWANCES
} from '../../services/costSavingCalculationService';
import { costSavingService } from '../../services/costSavingService';
import { regrindService } from '../../services/regrindService';
import { CostStepLadderChart } from './CostStepLadderChart';
import { useLanguage } from '../../i18n';

interface StepByStepJobCostSimulatorProps {
  activeMachines?: CostRateMasterItem[];
  onApplyRateToMachine?: (machineId: string, calculatedMachineRate: number, calculatedLaborRate: number) => void;
  onProfileApplied?: (profile: TrueCostFactorProfile) => void;
  onNotify?: (message: string) => void;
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

export const StepByStepJobCostSimulator: React.FC<StepByStepJobCostSimulatorProps> = ({
  onProfileApplied,
  onNotify
}) => {
  const { language } = useLanguage();
  const isEn = language === 'EN';

  const [profiles, setProfiles] = useState<TrueCostFactorProfile[]>(() => costSavingService.getTrueCostProfiles());
  const [activeProfileId, setActiveProfileId] = useState<string>(() => costSavingService.getActiveTrueCostProfileId());
  const [selectedProfileId, setSelectedProfileId] = useState<string>(() => costSavingService.getActiveTrueCostProfileId());
  const [draftProfile, setDraftProfile] = useState<TrueCostFactorProfile>(() => costSavingService.getActiveTrueCostProfile());
  const [allTickets, setAllTickets] = useState(() => regrindService.getQueueTickets());

  // Simulation-only batch benchmark
  const [quantityPieces, setQuantityPieces] = useState<number>(10);
  const [newPurchasePricePerPiece, setNewPurchasePricePerPiece] = useState<number>(850);

  // UI states
  const [copiedNotice, setCopiedNotice] = useState(false);
  const [showImpactDetails, setShowImpactDetails] = useState(false);
  const [showSkillEditor, setShowSkillEditor] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showNewProfileForm, setShowNewProfileForm] = useState(false);
  const [newProfileName, setNewProfileName] = useState('');
  const [newProfileDesc, setNewProfileDesc] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const refreshFromServices = useCallback(() => {
    const nextProfiles = costSavingService.getTrueCostProfiles();
    const nextActiveId = costSavingService.getActiveTrueCostProfileId();
    setProfiles(nextProfiles);
    setActiveProfileId(nextActiveId);
    setAllTickets(regrindService.getQueueTickets());
    return { nextProfiles, nextActiveId };
  }, []);

  useEffect(() => {
    const unsubCost = costSavingService.subscribe(() => {
      refreshFromServices();
    });
    const unsubRegrind = regrindService.subscribe(() => {
      setAllTickets(regrindService.getQueueTickets());
    });
    return () => {
      unsubCost();
      unsubRegrind();
    };
  }, [refreshFromServices]);

  const selectedSavedProfile = useMemo(() => {
    return profiles.find(p => p.id === selectedProfileId) || profiles[0];
  }, [profiles, selectedProfileId]);

  const isDirty = useMemo(() => {
    if (!selectedSavedProfile) return false;
    return compareProfileFactors(draftProfile, selectedSavedProfile);
  }, [draftProfile, selectedSavedProfile]);

  const isViewingActive = selectedProfileId === activeProfileId;

  // Keep draft aligned when a different profile is selected
  const handleSelectProfile = (id: string) => {
    const target = profiles.find(p => p.id === id);
    if (!target) return;
    setSelectedProfileId(id);
    setDraftProfile(JSON.parse(JSON.stringify(target)));
    setFormError(null);
    setConfirmDeleteId(null);
  };

  // Active queue tickets for quick import
  const queueTickets = useMemo(() => {
    return allTickets.filter(t => t.status === 'IN_PROCESS' || t.status === 'PENDING' || t.status === 'PAUSED' || t.status === 'POSTPONED' || t.status === 'READY');
  }, [allTickets]);

  // Simulation Input derived strictly from draftProfile
  const simulationInput: TrueJobCostSimulationInput = useMemo(() => {
    return {
      machineAssetValueThb: draftProfile.machineAssetValueThb,
      usefulLifeHours: draftProfile.usefulLifeHours,
      maintenanceReservePerHour: draftProfile.maintenanceReservePerHour,
      ratedPowerKw: draftProfile.ratedPowerKw,
      loadFactorPercent: draftProfile.loadFactorPercent,
      electricityPricePerKwh: draftProfile.electricityPricePerKwh,
      machineRunningHours: draftProfile.defaultMachineHours,

      baseLaborRatePerHour: draftProfile.baseLaborRatePerHour,
      skillGrade: draftProfile.skillGrade,
      skillAllowances: draftProfile.skillAllowances || DEFAULT_SKILL_ALLOWANCES,
      overtimeCondition: draftProfile.overtimeCondition,
      setupLaborHours: draftProfile.setupLaborHours,
      directLaborHours: draftProfile.directLaborHours,
      includesLaborInMachineRate: draftProfile.includesLaborInMachineRate,

      wheelWearCostPerJob: draftProfile.wheelWearCostPerJob,
      dressingToolWearCost: draftProfile.dressingToolWearCost,
      consumableSundriesCost: draftProfile.consumableSundriesCost,
      coolantCostPerJob: draftProfile.coolantCostPerJob,

      qcInspectionHours: draftProfile.qcInspectionHours,
      qcHourlyRate: draftProfile.qcHourlyRate,
      shopfloorOverheadFixedThb: draftProfile.shopfloorOverheadFixedThb,

      quantityPieces,
      newPurchasePricePerPiece
    };
  }, [draftProfile, quantityPieces, newPurchasePricePerPiece]);

  const results = useMemo(() => {
    return CostSavingCalculationService.calculateTrueJobCostStepByStep(simulationInput);
  }, [simulationInput]);

  // Live preview of impact on open queue jobs
  const impactPreview = useMemo(() => {
    return CostSavingCalculationService.computeOpenQueueImpactPreview(allTickets, draftProfile);
  }, [allTickets, draftProfile]);

  // Bidirectional auto-sync: Machine Hours === Setup Hours + Direct Hours
  const handleMachineHoursChange = (val: number) => {
    const cleanTotal = Math.max(0, Number((val || 0).toFixed(2)));
    setDraftProfile(prev => {
      const nextSetup = cleanTotal < prev.setupLaborHours ? cleanTotal : prev.setupLaborHours;
      const nextDirect = Number(Math.max(0, cleanTotal - nextSetup).toFixed(2));
      return {
        ...prev,
        defaultMachineHours: cleanTotal,
        setupLaborHours: nextSetup,
        directLaborHours: nextDirect
      };
    });
  };

  const handleSetupHoursChange = (val: number) => {
    const cleanSetup = Math.max(0, Number((val || 0).toFixed(2)));
    setDraftProfile(prev => ({
      ...prev,
      setupLaborHours: cleanSetup,
      defaultMachineHours: Number((cleanSetup + prev.directLaborHours).toFixed(2))
    }));
  };

  const handleDirectHoursChange = (val: number) => {
    const cleanDirect = Math.max(0, Number((val || 0).toFixed(2)));
    setDraftProfile(prev => ({
      ...prev,
      directLaborHours: cleanDirect,
      defaultMachineHours: Number((prev.setupLaborHours + cleanDirect).toFixed(2))
    }));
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

  const handleImportFromQueueTicket = (ticketId: string) => {
    const ticket = queueTickets.find(t => t.id === ticketId);
    if (!ticket) return;
    const totalHours = Math.max(0.1, Number((ticket.laborHours || 1.5).toFixed(2)));
    const setupHrs = Math.min(draftProfile.setupLaborHours, totalHours);
    const directHrs = Number(Math.max(0, totalHours - setupHrs).toFixed(2));

    setDraftProfile(prev => ({
      ...prev,
      defaultMachineHours: Number((setupHrs + directHrs).toFixed(2)),
      setupLaborHours: setupHrs,
      directLaborHours: directHrs,
      skillGrade: ticket.costOverrides?.skillGrade || prev.skillGrade,
      overtimeCondition: ticket.costOverrides?.overtimeCondition || prev.overtimeCondition,
      qcInspectionHours: ticket.costOverrides?.qcInspectionHours ?? prev.qcInspectionHours
    }));
    setQuantityPieces(Math.max(1, ticket.quantity || 1));
    if ((ticket.newPartPricePerUnit || 0) > 0) {
      setNewPurchasePricePerPiece(ticket.newPartPricePerUnit || 0);
    }
  };

  // Persist current draft to Central DB (and recalculate open queue if active or requested)
  const handleSaveProfile = (makeActive: boolean) => {
    setFormError(null);
    if (!draftProfile.name.trim()) {
      setFormError(isEn ? 'Please enter a profile name.' : 'กรุณาระบุชื่อโปรไฟล์');
      return;
    }
    if (draftProfile.usefulLifeHours <= 0) {
      setFormError(isEn ? 'Machine useful life must be greater than 0.' : 'อายุใช้งานเครื่องจักรต้องมากกว่า 0 ชม.');
      return;
    }

    const res = costSavingService.saveTrueCostProfile(draftProfile, {
      makeActive,
      updatedBy: 'Cost Engineer',
      revisionSummary: makeActive
        ? `Saved & applied to open queue (${draftProfile.name})`
        : `Saved factor changes (${draftProfile.name})`
    });

    if (!res.success || !res.profile) {
      setFormError(res.message);
      return;
    }

    const { nextProfiles, nextActiveId } = refreshFromServices();
    const saved = nextProfiles.find(p => p.id === res.profile!.id) || res.profile;
    setSelectedProfileId(saved.id);
    setActiveProfileId(nextActiveId);
    setDraftProfile(JSON.parse(JSON.stringify(saved)));

    if (makeActive || saved.id === nextActiveId) {
      onProfileApplied?.(saved);
    } else {
      onNotify?.(isEn ? `Saved profile "${saved.name}".` : `บันทึกโปรไฟล์ "${saved.name}" เรียบร้อยแล้ว`);
    }
  };

  const handleSetActiveProfile = () => {
    if (isDirty) {
      handleSaveProfile(true);
      return;
    }
    const res = costSavingService.setActiveTrueCostProfile(selectedProfileId);
    if (!res.success || !res.profile) {
      setFormError(res.message);
      return;
    }
    refreshFromServices();
    setDraftProfile(JSON.parse(JSON.stringify(res.profile)));
    onProfileApplied?.(res.profile);
  };

  const handleCreateNewProfile = () => {
    setFormError(null);
    const trimmedName = newProfileName.trim();
    if (!trimmedName) {
      setFormError(isEn ? 'Enter a name for the new profile.' : 'กรุณากรอกชื่อโปรไฟล์ใหม่');
      return;
    }
    const newId = `profile-${Date.now()}`;
    const candidate: TrueCostFactorProfile = {
      ...JSON.parse(JSON.stringify(draftProfile)),
      id: newId,
      name: trimmedName,
      description: newProfileDesc.trim(),
      isDefault: false,
      isSystemPreset: false,
      revisionHistory: []
    };
    const res = costSavingService.saveTrueCostProfile(candidate, {
      makeActive: false,
      updatedBy: 'Cost Engineer',
      revisionSummary: `Created profile "${trimmedName}"`
    });
    if (!res.success || !res.profile) {
      setFormError(res.message);
      return;
    }
    refreshFromServices();
    setSelectedProfileId(res.profile.id);
    setDraftProfile(JSON.parse(JSON.stringify(res.profile)));
    setNewProfileName('');
    setNewProfileDesc('');
    setShowNewProfileForm(false);
    onNotify?.(isEn ? `Created profile "${res.profile.name}".` : `สร้างโปรไฟล์ใหม่ "${res.profile.name}" แล้ว`);
  };

  const handleDeleteProfile = (id: string) => {
    const res = costSavingService.deleteTrueCostProfile(id);
    if (!res.success) {
      setFormError(res.message);
      setConfirmDeleteId(null);
      return;
    }
    const { nextProfiles, nextActiveId } = refreshFromServices();
    const fallback = nextProfiles.find(p => p.id === nextActiveId) || nextProfiles[0];
    setSelectedProfileId(fallback.id);
    setDraftProfile(JSON.parse(JSON.stringify(fallback)));
    setConfirmDeleteId(null);
    onNotify?.(res.message);
  };

  const handleDiscardEdits = () => {
    if (selectedSavedProfile) {
      setDraftProfile(JSON.parse(JSON.stringify(selectedSavedProfile)));
      setFormError(null);
    }
  };

  const isLoss = results.step5NetCostSaving < 0;
  const formattedNetSaving = isLoss
    ? `-฿${Math.abs(results.step5NetCostSaving).toLocaleString()}`
    : `฿${results.step5NetCostSaving.toLocaleString()}`;

  const handleCopySummary = () => {
    const text = isEn
      ? `=== True Grinding Cost Summary (${draftProfile.name}) ===
Batch: ${quantityPieces} pcs (New Equivalent: ฿${results.step5TotalNewToolEquivalentCost.toLocaleString()})
1. Machine & Power: ฿${results.step1TotalMachineAndPower.toLocaleString()} (฿${results.totalMachineRatePerHour}/hr × ${draftProfile.defaultMachineHours} hr)
   - Depreciation: ฿${results.step1MachineDepreciationCost.toLocaleString()}
   - Electricity (${draftProfile.ratedPowerKw}kW @${draftProfile.loadFactorPercent}%): ฿${results.step1ElectricityCost.toLocaleString()}
   - Maintenance: ฿${results.step1MaintenanceCost.toLocaleString()}
2. Labor, OT & Skill: ฿${results.step2TotalLaborCost.toLocaleString()} (฿${results.effectiveOtRatePerHour}/hr, OT ${results.otMultiplier}x, Skill +฿${results.skillAllowancePerHour}/hr)
   - Setup: ฿${results.step2SetupLaborCost.toLocaleString()}
   - Direct: ฿${results.step2DirectLaborCost.toLocaleString()}${results.laborDoubleCountingPrevented ? ' [Included in Machine Rate]' : ''}
3. Wheel & Consumables (Batch): ฿${results.step3TotalConsumables.toLocaleString()}
   - CBN/Diamond Wheel: ฿${results.step3WheelWearCost.toLocaleString()}
   - Dressing Tool: ฿${results.step3DressingToolCost.toLocaleString()}
   - Sundries: ฿${results.step3SundriesCost.toLocaleString()}
   - Coolant: ฿${results.step3CoolantCost.toLocaleString()}
4. QC & Overhead (Batch): ฿${results.step4TotalQcAndOverhead.toLocaleString()}
---------------------------------------------------------------
* Grand Total Job Cost: ฿${results.step5GrandTotalJobCost.toLocaleString()}
* Unit Cost / pc: ฿${results.step5CostPerPiece.toLocaleString()}
* Net Saving vs New: ${formattedNetSaving} (${results.step5SavingPercentage}%)`
      : `=== สรุปต้นทุนงานเจียรจริง (${draftProfile.name}) ===
จำนวนชิ้นงาน: ${quantityPieces} ชิ้น (มูลค่าซื้อใหม่เทียบเคียง: ฿${results.step5TotalNewToolEquivalentCost.toLocaleString()})
1. เครื่องจักร & ไฟฟ้า: ฿${results.step1TotalMachineAndPower.toLocaleString()} (฿${results.totalMachineRatePerHour}/ชม. × ${draftProfile.defaultMachineHours} ชม.)
   - ค่าเสื่อมเครื่อง: ฿${results.step1MachineDepreciationCost.toLocaleString()}
   - ค่าไฟฟ้า (${draftProfile.ratedPowerKw}kW @${draftProfile.loadFactorPercent}%): ฿${results.step1ElectricityCost.toLocaleString()}
   - สำรองซ่อมบำรุง: ฿${results.step1MaintenanceCost.toLocaleString()}
2. ค่าแรงช่าง, OT & สกิล: ฿${results.step2TotalLaborCost.toLocaleString()} (฿${results.effectiveOtRatePerHour}/ชม., OT ${results.otMultiplier}x, สกิล +฿${results.skillAllowancePerHour}/ชม.)
   - ตั้งเครื่อง: ฿${results.step2SetupLaborCost.toLocaleString()}
   - เจียรตรง: ฿${results.step2DirectLaborCost.toLocaleString()}${results.laborDoubleCountingPrevented ? ' [รวมในค่าเครื่องแล้ว]' : ''}
3. หินเจียร & วัสดุสิ้นเปลือง (เหมาต่อใบงาน): ฿${results.step3TotalConsumables.toLocaleString()}
   - หินเจียร CBN: ฿${results.step3WheelWearCost.toLocaleString()}
   - หัวกรีดเพชร: ฿${results.step3DressingToolCost.toLocaleString()}
   - ผ้า/แปรง/ผงขัด: ฿${results.step3SundriesCost.toLocaleString()}
   - น้ำยาหล่อเย็น: ฿${results.step3CoolantCost.toLocaleString()}
4. ตรวจ QC & ส่วนกลางโรงซ่อม (เหมาต่อใบงาน): ฿${results.step4TotalQcAndOverhead.toLocaleString()}
---------------------------------------------------------------
* ต้นทุนรวมสุทธิ: ฿${results.step5GrandTotalJobCost.toLocaleString()}
* ต้นทุนเฉลี่ยต่อชิ้น: ฿${results.step5CostPerPiece.toLocaleString()}
* ยอดประหยัดสุทธิ: ${formattedNetSaving} (${results.step5SavingPercentage}%)`;

    navigator.clipboard.writeText(text);
    setCopiedNotice(true);
    setTimeout(() => setCopiedNotice(false), 3000);
  };

  const skillGrades: { id: TechnicianSkillGrade; label: string }[] = [
    { id: 'GRADE_C', label: 'Junior' },
    { id: 'GRADE_B', label: 'Standard' },
    { id: 'GRADE_A', label: 'Senior' },
    { id: 'GRADE_S', label: 'Master' }
  ];

  const hasImpactDelta = Math.abs(impactPreview.deltaCost) >= 0.01;

  return (
    <div className="bg-[#0b101b] border border-cyan-500/40 rounded-3xl p-4 sm:p-6 shadow-2xl space-y-5 relative">

      {/* Header & Profile Persistence Bar */}
      <div className="space-y-3 border-b border-white/10 pb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-cyan-500/20 via-blue-500/20 to-emerald-500/20 border border-cyan-400/40 flex items-center justify-center text-cyan-300 shadow-lg shadow-cyan-500/20">
              <Sliders className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base sm:text-lg font-black text-white tracking-wide">
                  {isEn ? 'True Cost Factor Profiles' : 'โปรไฟล์ตัวแปรคำนวณต้นทุน'}
                </h3>
                {isViewingActive && (
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                    {isEn ? 'ACTIVE DEFAULT' : 'ใช้งานอยู่'}
                  </span>
                )}
                {isDirty && (
                  <span className="px-2 py-0.5 rounded text-[10px] font-mono font-bold bg-amber-500/20 text-amber-300 border border-amber-500/40">
                    {isEn ? 'UNSAVED CHANGES' : 'ยังไม่บันทึก'}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-400 mt-0.5">
                {draftProfile.description || (isEn
                  ? 'Changes are saved centrally and sync automatically to all open queue tickets.'
                  : 'บันทึกถาวรลงฐานข้อมูลกลางและอัปเดตใบงานค้างอัตโนมัติ')}
              </p>
            </div>
          </div>

          {queueTickets.length > 0 && (
            <select
              onChange={e => {
                if (e.target.value) {
                  handleImportFromQueueTicket(e.target.value);
                  e.target.value = '';
                }
              }}
              defaultValue=""
              className="px-2.5 py-1.5 bg-slate-950 border border-emerald-500/40 rounded-xl text-xs text-emerald-300 font-mono focus:outline-none cursor-pointer"
            >
              <option value="" disabled>
                {isEn ? 'Import hours from queue ticket...' : 'ดึงเวลาจริงจากใบงานคิว...'}
              </option>
              {queueTickets.map(t => (
                <option key={t.id} value={t.id}>
                  {t.jobCode} - {t.partName} ({t.lineId}) [{t.laborHours || 1} {isEn ? 'hr' : 'ชม.'}]
                </option>
              ))}
            </select>
          )}
        </div>

        {/* Profile Selector & Action Buttons */}
        <div className="bg-[#0e1626] border border-white/10 rounded-2xl p-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 flex-wrap flex-1 min-w-[260px]">
            <Layers className="w-4 h-4 text-cyan-400 shrink-0" />
            <select
              value={selectedProfileId}
              onChange={e => handleSelectProfile(e.target.value)}
              className="px-3 py-1.5 bg-slate-950 border border-cyan-500/40 rounded-xl text-xs text-white font-bold focus:outline-none focus:border-cyan-400 cursor-pointer min-w-[220px]"
            >
              {profiles.map(p => (
                <option key={p.id} value={p.id}>
                  {p.name}{p.id === activeProfileId ? (isEn ? ' [Active]' : ' [ค่ากลาง]') : ''}
                </option>
              ))}
            </select>

            <input
              type="text"
              value={draftProfile.name}
              onChange={e => setDraftProfile(prev => ({ ...prev, name: e.target.value }))}
              placeholder={isEn ? 'Profile name' : 'ชื่อโปรไฟล์'}
              className="px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-xl text-xs text-cyan-200 font-bold focus:outline-none focus:border-cyan-400 min-w-[180px]"
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {isDirty && (
              <button
                type="button"
                onClick={handleDiscardEdits}
                className="px-2.5 py-1.5 rounded-xl text-xs font-bold bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-600 flex items-center gap-1 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{isEn ? 'Revert' : 'ยกเลิกที่แก้'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setNewProfileName(`${draftProfile.name} (ใหม่)`);
                setNewProfileDesc(draftProfile.description || '');
                setShowNewProfileForm(!showNewProfileForm);
              }}
              className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 text-cyan-300 border border-cyan-500/40 flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isEn ? 'Save As New' : 'บันทึกเป็นใหม่'}</span>
            </button>

            {!isViewingActive && (
              <button
                type="button"
                onClick={handleSetActiveProfile}
                className="px-3 py-1.5 rounded-xl text-xs font-bold bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-400/50 flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{isEn ? 'Set Active & Sync Queue' : 'ตั้งเป็นค่ากลาง & ซิงค์คิว'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => handleSaveProfile(isViewingActive)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-black flex items-center gap-1.5 cursor-pointer transition-all whitespace-nowrap border ${
                isDirty || isViewingActive
                  ? 'bg-emerald-400 hover:bg-emerald-300 text-slate-950 border-emerald-300 shadow-md shadow-emerald-500/20'
                  : 'bg-slate-800 hover:bg-slate-700 text-white border-slate-600'
              }`}
            >
              <Save className="w-3.5 h-3.5" />
              <span>
                {isViewingActive
                  ? (isEn ? 'Save & Update Open Queue' : 'บันทึก & อัปเดตงานค้าง')
                  : (isEn ? 'Save Profile' : 'บันทึกโปรไฟล์')}
              </span>
            </button>

            {!isViewingActive && profiles.length > 1 && (
              confirmDeleteId === selectedProfileId ? (
                <div className="flex items-center gap-1 bg-rose-950/80 border border-rose-500/60 px-2 py-1 rounded-xl">
                  <button
                    type="button"
                    onClick={() => handleDeleteProfile(selectedProfileId)}
                    className="text-[11px] font-bold text-rose-300 hover:text-white cursor-pointer"
                  >
                    {isEn ? 'Confirm' : 'ยืนยันลบ'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(null)}
                    className="text-[11px] text-slate-400 hover:text-white cursor-pointer pl-1"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(selectedProfileId)}
                  className="p-1.5 rounded-xl bg-slate-900 hover:bg-rose-950/60 text-slate-400 hover:text-rose-300 border border-slate-700 hover:border-rose-500/40 cursor-pointer"
                  title={isEn ? 'Delete profile' : 'ลบโปรไฟล์'}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )
            )}
          </div>
        </div>

        {/* Inline Save-as-New Profile Panel */}
        {showNewProfileForm && (
          <div className="bg-cyan-950/30 border border-cyan-500/40 rounded-2xl p-3 flex flex-wrap items-end gap-2.5">
            <div className="flex-1 min-w-[200px]">
              <label className="text-[10px] text-cyan-300 font-mono block mb-1">
                {isEn ? 'New Profile Name' : 'ชื่อโปรไฟล์ใหม่'}
              </label>
              <input
                type="text"
                value={newProfileName}
                onChange={e => setNewProfileName(e.target.value)}
                className="w-full px-2.5 py-1.5 bg-slate-950 border border-cyan-500/40 rounded-lg text-xs text-white font-bold focus:outline-none"
              />
            </div>
            <div className="flex-1 min-w-[220px]">
              <label className="text-[10px] text-cyan-300 font-mono block mb-1">
                {isEn ? 'Description' : 'คำอธิบาย'}
              </label>
              <input
                type="text"
                value={newProfileDesc}
                onChange={e => setNewProfileDesc(e.target.value)}
                placeholder={isEn ? 'e.g. Weekend night shift rate' : 'เช่น อัตรากะดึกวันหยุด'}
                className="w-full px-2.5 py-1.5 bg-slate-950 border border-slate-700 rounded-lg text-xs text-slate-200 focus:outline-none"
              />
            </div>
            <button
              type="button"
              onClick={handleCreateNewProfile}
              className="px-3.5 py-1.5 rounded-lg bg-cyan-400 hover:bg-cyan-300 text-slate-950 font-black text-xs cursor-pointer"
            >
              {isEn ? 'Create' : 'สร้างโปรไฟล์'}
            </button>
            <button
              type="button"
              onClick={() => setShowNewProfileForm(false)}
              className="px-2.5 py-1.5 rounded-lg bg-slate-800 text-slate-300 text-xs cursor-pointer"
            >
              {isEn ? 'Cancel' : 'ยกเลิก'}
            </button>
          </div>
        )}

        {formError && (
          <div className="px-3 py-2 rounded-xl bg-rose-950/60 border border-rose-500/50 text-xs text-rose-200 font-mono flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{formError}</span>
          </div>
        )}

        {/* Live Open Queue Impact Preview Bar */}
        <div className={`rounded-2xl border px-3.5 py-2.5 text-xs font-mono ${
          hasImpactDelta
            ? 'bg-amber-950/25 border-amber-500/45 text-amber-100'
            : 'bg-slate-950/70 border-white/10 text-slate-300'
        }`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 flex-wrap">
              <RefreshCw className={`w-3.5 h-3.5 shrink-0 ${hasImpactDelta ? 'text-amber-400' : 'text-emerald-400'}`} />
              <span>
                {isEn
                  ? `Open Queue Impact: ${impactPreview.affectedCount} of ${impactPreview.totalOpenCount} open jobs will change`
                  : `ผลกระทบงานค้าง: ${impactPreview.affectedCount}/${impactPreview.totalOpenCount} ใบงานจะเปลี่ยนยอด`}
              </span>
              <span className="text-slate-400">
                (฿{impactPreview.oldTotalCost.toLocaleString()} → ฿{impactPreview.newTotalCost.toLocaleString()})
              </span>
              <span className={`font-black tabular-nums ${
                impactPreview.deltaCost > 0
                  ? 'text-rose-300'
                  : impactPreview.deltaCost < 0
                    ? 'text-emerald-300'
                    : 'text-slate-400'
              }`}>
                {impactPreview.deltaCost > 0
                  ? `+฿${impactPreview.deltaCost.toLocaleString()}`
                  : impactPreview.deltaCost < 0
                    ? `-฿${Math.abs(impactPreview.deltaCost).toLocaleString()}`
                    : '฿0'}
              </span>
              <span className="text-[10.5px] text-slate-400">
                {isEn ? '· Closed & Scrap locked' : '· งานปิดแล้ว/คัดทิ้งไม่เปลี่ยน'}
              </span>
            </div>

            {impactPreview.items.length > 0 && (
              <button
                type="button"
                onClick={() => setShowImpactDetails(!showImpactDetails)}
                className="text-[11px] font-bold text-cyan-300 hover:text-cyan-200 flex items-center gap-1 cursor-pointer"
              >
                <span>{showImpactDetails ? (isEn ? 'Hide list' : 'ซ่อนรายการ') : (isEn ? 'View affected jobs' : 'ดูรายการใบงาน')}</span>
                {showImpactDetails ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              </button>
            )}
          </div>

          {showImpactDetails && impactPreview.items.length > 0 && (
            <div className="mt-2.5 pt-2 border-t border-white/10 max-h-40 overflow-y-auto custom-scrollbar space-y-1">
              {impactPreview.items.map(item => (
                <div key={item.ticketId} className="grid grid-cols-12 gap-2 text-[11px] py-0.5">
                  <span className="col-span-3 text-cyan-300 font-bold truncate">{item.jobCode}</span>
                  <span className="col-span-4 text-slate-300 truncate">{item.partName}</span>
                  <span className="col-span-3 text-right text-slate-400 tabular-nums">
                    ฿{item.oldCost.toLocaleString()} → ฿{item.newCost.toLocaleString()}
                  </span>
                  <span className={`col-span-2 text-right font-bold tabular-nums ${
                    item.deltaCost > 0 ? 'text-rose-300' : 'text-emerald-300'
                  }`}>
                    {item.deltaCost > 0 ? '+' : '-'}฿{Math.abs(item.deltaCost).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 4-Step Input Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">

        {/* STEP 1: MACHINE & ELECTRICITY */}
        <div className="bg-[#0e1626] border border-cyan-500/40 rounded-2xl p-4 shadow-xl flex flex-col justify-between space-y-3">
          <div>
            <div className="flex items-center justify-between border-b border-cyan-500/20 pb-2">
              <span className="text-xs font-black text-cyan-300 font-mono flex items-center gap-1.5">
                <span className="w-5 h-5 rounded-full bg-cyan-500/20 text-cyan-300 flex items-center justify-center text-[10px] font-bold">1</span>
                <span>{isEn ? 'Machine & Power' : 'เครื่องจักร & ไฟฟ้า'}</span>
              </span>
              <span className="text-[10px] font-mono text-cyan-400 font-bold bg-cyan-950/60 px-2 py-0.5 rounded border border-cyan-500/30 tabular-nums">
                ฿{results.totalMachineRatePerHour}/{isEn ? 'hr' : 'ชม.'}
              </span>
            </div>

            <div className="space-y-2 mt-3 text-xs">
              <div>
                <div className="flex items-center justify-between">
                  <label className="text-[10px] text-slate-400 font-bold block">
                    {isEn ? 'Total Machine Hours' : 'ชั่วโมงเดินเครื่องรวม'}
                  </label>
                  <span className="text-[9.5px] font-mono text-cyan-400">
                    {isEn ? 'Auto-synced' : 'ซิงค์ Setup+เจียร'}
                  </span>
                </div>
                <div className="flex items-center gap-2 mt-0.5">
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={draftProfile.defaultMachineHours}
                    onChange={e => handleMachineHoursChange(parseFloat(e.target.value) || 0)}
                    className="w-full px-2.5 py-1 bg-slate-950 border border-slate-700 rounded-lg text-cyan-300 font-mono font-black text-sm focus:border-cyan-400 focus:outline-none tabular-nums"
                  />
                  <span className="text-[11px] text-slate-400 font-mono">{isEn ? 'hr' : 'ชม.'}</span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <div>
                  <label className="text-[9.5px] text-slate-400 block font-mono">{isEn ? 'Asset Price' : 'ราคาเครื่อง'}</label>
                  <input
                    type="number"
                    step="50000"
                    min="0"
                    value={draftProfile.machineAssetValueThb}
                    onChange={e => setDraftProfile(prev => ({ ...prev, machineAssetValueThb: Math.max(0, parseFloat(e.target.value) || 0) }))}
                    className="w-full px-1.5 py-1 bg-slate-950 border border-slate-700 rounded-lg text-white font-mono text-xs focus:border-cyan-400 focus:outline-none tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[9.5px] text-slate-400 block font-mono">{isEn ? 'Life (hr)' : 'อายุ (ชม.)'}</label>
                  <input
                    type="number"
                    step="1000"
                    min="1"
                    value={draftProfile.usefulLifeHours}
                    onChange={e => setDraftProfile(prev => ({ ...prev, usefulLifeHours: Math.max(1, parseFloat(e.target.value) || 1) }))}
                    className="w-full px-1.5 py-1 bg-slate-950 border border-slate-700 rounded-lg text-white font-mono text-xs focus:border-cyan-400 focus:outline-none tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[9.5px] text-slate-400 block font-mono">{isEn ? 'Maint/hr' : 'ซ่อม/ชม.'}</label>
                  <input
                    type="number"
                    step="5"
                    min="0"
                    value={draftProfile.maintenanceReservePerHour}
                    onChange={e => setDraftProfile(prev => ({ ...prev, maintenanceReservePerHour: Math.max(0, parseFloat(e.target.value) || 0) }))}
                    className="w-full px-1.5 py-1 bg-slate-950 border border-slate-700 rounded-lg text-white font-mono text-xs focus:border-cyan-400 focus:outline-none tabular-nums"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <div>
                  <label className="text-[9.5px] text-slate-400 block font-mono">{isEn ? 'Power kW' : 'กำลังไฟ kW'}</label>
                  <input
                    type="number"
                    step="1"
                    min="0"
                    value={draftProfile.ratedPowerKw}
                    onChange={e => setDraftProfile(prev => ({ ...prev, ratedPowerKw: Math.max(0, parseFloat(e.target.value) || 0) }))}
                    className="w-full px-1.5 py-1 bg-slate-950 border border-slate-700 rounded-lg text-white font-mono text-xs focus:border-cyan-400 focus:outline-none tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[9.5px] text-slate-400 block font-mono">{isEn ? 'Load %' : 'โหลด %'}</label>
                  <input
                    type="number"
                    step="5"
                    min="0"
                    max="100"
                    value={draftProfile.loadFactorPercent}
                    onChange={e => setDraftProfile(prev => ({ ...prev, loadFactorPercent: Math.min(100, Math.max(0, parseFloat(e.target.value) || 0)) }))}
                    className="w-full px-1.5 py-1 bg-slate-950 border border-slate-700 rounded-lg text-white font-mono text-xs focus:border-cyan-400 focus:outline-none tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[9.5px] text-slate-400 block font-mono">{isEn ? '฿/kWh' : 'ค่าไฟ/หน่วย'}</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={draftProfile.electricityPricePerKwh}
                    onChange={e => setDraftProfile(prev => ({ ...prev, electricityPricePerKwh: Math.max(0, parseFloat(e.target.value) || 0) }))}
                    className="w-full px-1.5 py-1 bg-slate-950 border border-slate-700 rounded-lg text-white font-mono text-xs focus:border-cyan-400 focus:outline-none tabular-nums"
                  />
                </div>
              </div>

              <div className="bg-slate-950/70 p-2 rounded-xl border border-white/5 space-y-1 text-[10.5px] font-mono tabular-nums">
                <div className="flex justify-between text-slate-400">
                  <span>{isEn ? 'Depreciation' : 'ค่าเสื่อมราคา'}</span>
                  <span className="text-white">฿{results.step1MachineDepreciationCost.toLocaleString()}</span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>{isEn ? `Power (${draftProfile.ratedPowerKw}kW)` : `ค่าไฟฟ้า (${draftProfile.ratedPowerKw}kW)`}</span>
                  <span className="text-white">฿{results.step1ElectricityCost.toLocaleString()}</span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>{isEn ? 'Maintenance' : 'สำรองบำรุงรักษา'}</span>
                  <span className="text-white">฿{results.step1MaintenanceCost.toLocaleString()}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-cyan-500/20 flex items-center justify-between text-xs font-mono tabular-nums">
            <span className="font-bold text-slate-300">{isEn ? 'Step 1 Total' : 'รวมขั้นที่ 1'}</span>
            <span className="text-cyan-300 font-black text-sm">฿{results.step1TotalMachineAndPower.toLocaleString()}</span>
          </div>
        </div>

        {/* STEP 2: LABOR, OT & SKILL */}
        <div className="bg-[#0e1626] border border-purple-500/40 rounded-2xl p-4 shadow-xl flex flex-col justify-between space-y-3">
          <div>
            <div className="flex items-center justify-between border-b border-purple-500/20 pb-2">
              <span className="text-xs font-black text-purple-300 font-mono flex items-center gap-1.5">
                <span className="w-5 h-5 rounded-full bg-purple-500/20 text-purple-300 flex items-center justify-center text-[10px] font-bold">2</span>
                <span>{isEn ? 'Labor, OT & Skill' : 'ค่าแรง, OT & สกิล'}</span>
              </span>
              <span className="text-[10px] font-mono text-purple-300 font-bold bg-purple-950/60 px-2 py-0.5 rounded border border-purple-500/30 tabular-nums">
                ฿{results.effectiveOtRatePerHour}/{isEn ? 'hr' : 'ชม.'}
              </span>
            </div>

            <div className="space-y-2 mt-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-slate-400 block font-mono">{isEn ? 'Setup (hr)' : 'ตั้งเครื่อง (ชม.)'}</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={draftProfile.setupLaborHours}
                    onChange={e => handleSetupHoursChange(parseFloat(e.target.value) || 0)}
                    className="w-full px-2 py-1 bg-slate-950 border border-slate-700 rounded-lg text-white font-mono text-xs focus:border-purple-400 focus:outline-none tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 block font-mono">{isEn ? 'Direct Grind (hr)' : 'เจียรจริง (ชม.)'}</label>
                  <input
                    type="number"
                    step="0.1"
                    min="0"
                    value={draftProfile.directLaborHours}
                    onChange={e => handleDirectHoursChange(parseFloat(e.target.value) || 0)}
                    className="w-full px-2 py-1 bg-slate-950 border border-slate-700 rounded-lg text-white font-mono text-xs focus:border-purple-400 focus:outline-none tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] text-slate-400 block font-mono">{isEn ? 'Base Wage (฿/hr)' : 'ค่าแรงพื้นฐาน (฿/ชม.)'}</label>
                <input
                  type="number"
                  step="5"
                  min="0"
                  value={draftProfile.baseLaborRatePerHour}
                  onChange={e => setDraftProfile(prev => ({ ...prev, baseLaborRatePerHour: Math.max(0, parseFloat(e.target.value) || 0) }))}
                  className="w-full px-2.5 py-1 bg-slate-950 border border-slate-700 rounded-lg text-white font-mono font-bold text-xs focus:border-purple-400 focus:outline-none tabular-nums"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[10px] text-slate-400 font-mono">{isEn ? 'Skill Grade' : 'ระดับทักษะช่าง'}</label>
                  <button
                    type="button"
                    onClick={() => setShowSkillEditor(!showSkillEditor)}
                    className="text-[9.5px] font-mono text-purple-300 hover:text-purple-200 underline cursor-pointer"
                  >
                    {showSkillEditor ? (isEn ? 'Done' : 'ปิด') : (isEn ? 'Edit rates' : 'ปรับเรทสกิล')}
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-1 font-mono text-[10px]">
                  {skillGrades.map(g => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setDraftProfile(prev => ({ ...prev, skillGrade: g.id }))}
                      className={`py-1 px-1.5 rounded-lg border text-center transition-all cursor-pointer tabular-nums ${
                        draftProfile.skillGrade === g.id
                          ? 'bg-purple-500 text-slate-950 border-purple-400 font-bold'
                          : 'bg-slate-950 text-slate-400 border-slate-800 hover:border-purple-500/40'
                      }`}
                    >
                      {g.label} (+฿{draftProfile.skillAllowances[g.id] ?? 0})
                    </button>
                  ))}
                </div>

                {showSkillEditor && (
                  <div className="mt-1.5 p-2 bg-slate-950 rounded-lg border border-purple-500/30 grid grid-cols-2 gap-1.5 text-[10px] font-mono">
                    {skillGrades.map(g => (
                      <label key={g.id} className="flex items-center justify-between gap-1 text-slate-300">
                        <span>{g.label}</span>
                        <input
                          type="number"
                          min="0"
                          step="5"
                          value={draftProfile.skillAllowances[g.id] ?? 0}
                          onChange={e => handleSkillAllowanceChange(g.id, parseFloat(e.target.value) || 0)}
                          className="w-14 px-1 py-0.5 bg-slate-900 border border-slate-700 rounded text-right text-white tabular-nums"
                        />
                      </label>
                    ))}
                  </div>
                )}
              </div>

              <div>
                <label className="text-[10px] text-slate-400 block font-mono mb-1">{isEn ? 'OT Multiplier' : 'อัตราล่วงเวลา'}</label>
                <div className="grid grid-cols-4 gap-1 font-mono text-[10px]">
                  {[
                    { id: 'NORMAL' as const, label: isEn ? '1.0x Normal' : '1.0x ปกติ' },
                    { id: 'OT_1_5X' as const, label: isEn ? '1.5x Weekday' : '1.5x ธรรมดา' },
                    { id: 'OT_2_0X' as const, label: isEn ? '2.0x Holiday' : '2.0x หยุด' },
                    { id: 'OT_3_0X' as const, label: isEn ? '3.0x Special' : '3.0x พิเศษ' }
                  ].map(ot => (
                    <button
                      key={ot.id}
                      type="button"
                      onClick={() => setDraftProfile(prev => ({ ...prev, overtimeCondition: ot.id }))}
                      className={`py-1 rounded-lg border transition-all cursor-pointer ${
                        draftProfile.overtimeCondition === ot.id
                          ? 'bg-purple-500 text-slate-950 border-purple-400 font-bold'
                          : 'bg-slate-950 text-slate-400 border-slate-800 hover:border-purple-500/40'
                      }`}
                    >
                      {ot.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center gap-2 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={draftProfile.includesLaborInMachineRate}
                  onChange={e => setDraftProfile(prev => ({ ...prev, includesLaborInMachineRate: e.target.checked }))}
                  className="w-3.5 h-3.5 accent-purple-500 rounded cursor-pointer"
                />
                <span className="text-[10.5px] text-slate-300">
                  {isEn ? 'Machine rate includes operator labor' : 'ค่าเครื่องรวมค่าแรงช่างแล้ว'}
                </span>
              </label>
            </div>
          </div>

          <div className="pt-2 border-t border-purple-500/20 flex items-center justify-between text-xs font-mono tabular-nums">
            <span className="font-bold text-slate-300">{isEn ? 'Step 2 Total' : 'รวมขั้นที่ 2'}</span>
            <span className="text-purple-300 font-black text-sm">฿{results.step2TotalLaborCost.toLocaleString()}</span>
          </div>
        </div>

        {/* STEP 3: CONSUMABLES (BATCH) */}
        <div className="bg-[#0e1626] border border-amber-500/40 rounded-2xl p-4 shadow-xl flex flex-col justify-between space-y-3">
          <div>
            <div className="flex items-center justify-between border-b border-amber-500/20 pb-2">
              <span className="text-xs font-black text-amber-300 font-mono flex items-center gap-1.5">
                <span className="w-5 h-5 rounded-full bg-amber-500/20 text-amber-300 flex items-center justify-center text-[10px] font-bold">3</span>
                <span>{isEn ? 'Wheel & Consumables' : 'หินเจียร & ของใช้'}</span>
              </span>
              <span className="text-[10px] font-mono text-amber-300 font-bold bg-amber-950/60 px-2 py-0.5 rounded border border-amber-500/30">
                {isEn ? 'PER JOB' : 'เหมา/ใบงาน'}
              </span>
            </div>

            <div className="space-y-2 mt-3 text-xs">
              <div>
                <label className="text-[10px] text-slate-400 block font-mono">
                  {isEn ? '1. CBN / Diamond Wheel (฿)' : '1. สึกหรอหินเจียร CBN (฿)'}
                </label>
                <input
                  type="number"
                  step="5"
                  min="0"
                  value={draftProfile.wheelWearCostPerJob}
                  onChange={e => setDraftProfile(prev => ({ ...prev, wheelWearCostPerJob: Math.max(0, parseFloat(e.target.value) || 0) }))}
                  className="w-full px-2.5 py-1 bg-slate-950 border border-slate-700 rounded-lg text-amber-300 font-mono font-bold text-xs focus:border-amber-400 focus:outline-none tabular-nums"
                />
              </div>

              <div>
                <label className="text-[10px] text-slate-400 block font-mono">
                  {isEn ? '2. Dressing Tool Wear (฿)' : '2. หัวกรีดเพชร (฿)'}
                </label>
                <input
                  type="number"
                  step="5"
                  min="0"
                  value={draftProfile.dressingToolWearCost}
                  onChange={e => setDraftProfile(prev => ({ ...prev, dressingToolWearCost: Math.max(0, parseFloat(e.target.value) || 0) }))}
                  className="w-full px-2.5 py-1 bg-slate-950 border border-slate-700 rounded-lg text-white font-mono text-xs focus:border-amber-400 focus:outline-none tabular-nums"
                />
              </div>

              <div>
                <label className="text-[10px] text-slate-400 block font-mono">
                  {isEn ? '3. Wipes, Brushes & Paste (฿)' : '3. ผ้าเช็ด, แปรง & ผงขัด (฿)'}
                </label>
                <input
                  type="number"
                  step="1"
                  min="0"
                  value={draftProfile.consumableSundriesCost}
                  onChange={e => setDraftProfile(prev => ({ ...prev, consumableSundriesCost: Math.max(0, parseFloat(e.target.value) || 0) }))}
                  className="w-full px-2.5 py-1 bg-slate-950 border border-slate-700 rounded-lg text-white font-mono text-xs focus:border-amber-400 focus:outline-none tabular-nums"
                />
              </div>

              <div>
                <label className="text-[10px] text-slate-400 block font-mono">
                  {isEn ? '4. Synthetic Coolant (฿)' : '4. น้ำยาหล่อเย็น (฿)'}
                </label>
                <input
                  type="number"
                  step="5"
                  min="0"
                  value={draftProfile.coolantCostPerJob}
                  onChange={e => setDraftProfile(prev => ({ ...prev, coolantCostPerJob: Math.max(0, parseFloat(e.target.value) || 0) }))}
                  className="w-full px-2.5 py-1 bg-slate-950 border border-slate-700 rounded-lg text-white font-mono text-xs focus:border-amber-400 focus:outline-none tabular-nums"
                />
              </div>

              <div className="bg-slate-950/70 p-2 rounded-xl border border-white/5 text-[10.5px] font-mono text-slate-400">
                {isEn
                  ? 'Charged once per job batch regardless of piece count.'
                  : 'คิดเหมาต่อ 1 ใบงาน ไม่คูณตามจำนวนชิ้น'}
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-amber-500/20 flex items-center justify-between text-xs font-mono tabular-nums">
            <span className="font-bold text-slate-300">{isEn ? 'Step 3 Total' : 'รวมขั้นที่ 3'}</span>
            <span className="text-amber-300 font-black text-sm">฿{results.step3TotalConsumables.toLocaleString()}</span>
          </div>
        </div>

        {/* STEP 4: QC & OVERHEAD (BATCH) */}
        <div className="bg-[#0e1626] border border-blue-500/40 rounded-2xl p-4 shadow-xl flex flex-col justify-between space-y-3">
          <div>
            <div className="flex items-center justify-between border-b border-blue-500/20 pb-2">
              <span className="text-xs font-black text-blue-300 font-mono flex items-center gap-1.5">
                <span className="w-5 h-5 rounded-full bg-blue-500/20 text-blue-300 flex items-center justify-center text-[10px] font-bold">4</span>
                <span>{isEn ? 'QC & Overhead' : 'ตรวจ QC & ส่วนกลาง'}</span>
              </span>
              <span className="text-[10px] font-mono text-blue-300 font-bold bg-blue-950/60 px-2 py-0.5 rounded border border-blue-500/30">
                {isEn ? 'PER JOB' : 'เหมา/ใบงาน'}
              </span>
            </div>

            <div className="space-y-2 mt-3 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] text-slate-400 block font-mono">{isEn ? 'QC Hours' : 'เวลาตรวจ QC'}</label>
                  <input
                    type="number"
                    step="0.05"
                    min="0"
                    value={draftProfile.qcInspectionHours}
                    onChange={e => setDraftProfile(prev => ({ ...prev, qcInspectionHours: Math.max(0, parseFloat(e.target.value) || 0) }))}
                    className="w-full px-2 py-1 bg-slate-950 border border-slate-700 rounded-lg text-white font-mono text-xs focus:border-blue-400 focus:outline-none tabular-nums"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400 block font-mono">{isEn ? 'QC Rate/hr' : 'ค่าตรวจ/ชม.'}</label>
                  <input
                    type="number"
                    step="10"
                    min="0"
                    value={draftProfile.qcHourlyRate}
                    onChange={e => setDraftProfile(prev => ({ ...prev, qcHourlyRate: Math.max(0, parseFloat(e.target.value) || 0) }))}
                    className="w-full px-2 py-1 bg-slate-950 border border-slate-700 rounded-lg text-white font-mono text-xs focus:border-blue-400 focus:outline-none tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="text-[10px] text-slate-400 block font-mono">
                  {isEn ? 'Workshop Overhead (฿/job)' : 'ค่าน้ำ/ไฟ/แอร์ส่วนกลาง (฿/ใบงาน)'}
                </label>
                <input
                  type="number"
                  step="10"
                  min="0"
                  value={draftProfile.shopfloorOverheadFixedThb}
                  onChange={e => setDraftProfile(prev => ({ ...prev, shopfloorOverheadFixedThb: Math.max(0, parseFloat(e.target.value) || 0) }))}
                  className="w-full px-2.5 py-1 bg-slate-950 border border-slate-700 rounded-lg text-white font-mono text-xs focus:border-blue-400 focus:outline-none tabular-nums"
                />
              </div>

              <div className="bg-slate-950/70 p-2.5 rounded-xl border border-white/5 space-y-1 text-[10.5px] font-mono tabular-nums">
                <div className="flex justify-between text-slate-400">
                  <span>{isEn ? 'QC Inspection' : 'ค่าตรวจขนาด QC'}</span>
                  <span className="text-white font-bold">฿{results.step4QcCost.toLocaleString()}</span>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>{isEn ? 'Utilities & Overhead' : 'ส่วนกลางโรงซ่อม'}</span>
                  <span className="text-white font-bold">฿{results.step4OverheadCost.toLocaleString()}</span>
                </div>
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-blue-500/20 flex items-center justify-between text-xs font-mono tabular-nums">
            <span className="font-bold text-slate-300">{isEn ? 'Step 4 Total' : 'รวมขั้นที่ 4'}</span>
            <span className="text-blue-300 font-black text-sm">฿{results.step4TotalQcAndOverhead.toLocaleString()}</span>
          </div>
        </div>
      </div>

      {/* Step-Ladder Chart */}
      <CostStepLadderChart results={results} quantityPieces={quantityPieces} />

      {/* STEP 5: GRAND TOTAL ROLL-UP */}
      <div className="bg-gradient-to-r from-[#0d1627] via-[#091522] to-[#0c1c1f] border-2 border-emerald-500/50 rounded-2xl p-5 shadow-2xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
          <div className="flex items-center gap-2">
            <span className="w-6 h-6 rounded-full bg-emerald-500/20 text-[#00FF7F] border border-emerald-500/40 flex items-center justify-center text-xs font-black">
              5
            </span>
            <h4 className="text-sm sm:text-base font-black text-white font-mono">
              {isEn ? 'Step 5: True Cost Summary & Economics' : 'สรุปต้นทุนจริงและความคุ้มค่า'}
            </h4>
          </div>

          <button
            type="button"
            onClick={handleCopySummary}
            className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-cyan-300 border border-cyan-500/40 rounded-xl text-xs font-mono font-bold flex items-center gap-1.5 cursor-pointer transition-all shadow whitespace-nowrap shrink-0"
          >
            {copiedNotice ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5 text-cyan-400" />}
            <span>{copiedNotice ? (isEn ? 'Copied!' : 'คัดลอกแล้ว') : (isEn ? 'Copy Summary' : 'คัดลอกสรุป')}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 bg-slate-950/80 p-3 rounded-xl border border-white/10 text-xs">
          <div>
            <label className="text-[10.5px] text-slate-400 font-mono block">{isEn ? 'Batch Quantity' : 'จำนวนชิ้นทดสอบ'}</label>
            <div className="flex items-center gap-1.5 mt-1">
              <input
                type="number"
                min="1"
                value={quantityPieces}
                onChange={e => setQuantityPieces(Math.max(1, parseInt(e.target.value, 10) || 1))}
                className="w-full px-2.5 py-1 bg-slate-900 border border-slate-700 rounded-lg text-emerald-300 font-mono font-black text-sm focus:border-emerald-400 focus:outline-none text-center tabular-nums"
              />
              <span className="text-slate-400 font-mono">{isEn ? 'pcs' : 'ชิ้น'}</span>
            </div>
          </div>

          <div>
            <label className="text-[10.5px] text-slate-400 font-mono block">{isEn ? 'New Part Unit Price' : 'ราคาซื้อใหม่/ชิ้น'}</label>
            <div className="flex items-center gap-1.5 mt-1">
              <input
                type="number"
                step="100"
                min="0"
                value={newPurchasePricePerPiece}
                onChange={e => setNewPurchasePricePerPiece(Math.max(0, parseFloat(e.target.value) || 0))}
                className="w-full px-2.5 py-1 bg-slate-900 border border-slate-700 rounded-lg text-white font-mono font-bold text-sm focus:border-emerald-400 focus:outline-none tabular-nums"
              />
              <span className="text-slate-400 font-mono">฿</span>
            </div>
          </div>

          <div>
            <label className="text-[10.5px] text-slate-400 font-mono block">{isEn ? 'Batch New Value' : 'มูลค่าซื้อใหม่รวม'}</label>
            <div className="text-sm sm:text-base font-black text-white font-mono mt-1.5 tabular-nums">
              ฿{results.step5TotalNewToolEquivalentCost.toLocaleString()}
            </div>
          </div>

          <div>
            <label className={`text-[10px] font-mono block font-bold ${isLoss ? 'text-rose-400' : 'text-emerald-400'}`}>
              {isLoss ? (isEn ? 'Loss Rate' : 'อัตราขาดทุน') : (isEn ? 'Saving Rate' : 'อัตราประหยัด')}
            </label>
            <div className={`text-sm sm:text-base font-black font-mono mt-1.5 tabular-nums ${isLoss ? 'text-rose-400' : 'text-[#00FF7F]'}`}>
              {results.step5SavingPercentage}%
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-slate-950/90 border border-white/15 rounded-xl p-3 shadow-lg">
            <span className="text-[10.5px] text-slate-400 font-mono block">{isEn ? 'Grand Total Job Cost' : 'ต้นทุนเจียรรวม'}</span>
            <div className="text-xl sm:text-2xl font-black text-cyan-300 font-mono mt-1 tracking-tight tabular-nums">
              ฿{results.step5GrandTotalJobCost.toLocaleString()}
            </div>
          </div>

          <div className="bg-slate-950/90 border border-white/15 rounded-xl p-3 shadow-lg">
            <span className="text-[10.5px] text-slate-400 font-mono block">{isEn ? 'Unit Cost / Pc' : 'ต้นทุนต่อชิ้น'}</span>
            <div className="text-xl sm:text-2xl font-black text-amber-300 font-mono mt-1 tracking-tight tabular-nums">
              ฿{results.step5CostPerPiece.toLocaleString()}
            </div>
          </div>

          <div className="bg-slate-950/90 border border-white/15 rounded-xl p-3 shadow-lg">
            <span className="text-[10.5px] text-slate-400 font-mono block">{isEn ? 'Avoided Purchase' : 'งบซื้อใหม่เทียบเคียง'}</span>
            <div className="text-xl sm:text-2xl font-black text-white font-mono mt-1 tracking-tight tabular-nums">
              ฿{results.step5TotalNewToolEquivalentCost.toLocaleString()}
            </div>
          </div>

          <div className={`rounded-xl p-3 shadow-lg border-2 ${
            isLoss ? 'bg-rose-950/35 border-rose-500/70' : 'bg-slate-950/90 border-emerald-500/60'
          }`}>
            <span className={`text-[10px] font-mono block font-bold ${isLoss ? 'text-rose-300' : 'text-emerald-300'}`}>
              {isLoss ? (isEn ? 'Net Loss' : 'ขาดทุนสุทธิ') : (isEn ? 'Net Saving' : 'ประหยัดสุทธิ')}
            </span>
            <div className={`text-xl sm:text-2xl font-black font-mono mt-1 tracking-tight tabular-nums ${
              isLoss ? 'text-rose-400' : 'text-[#00FF7F]'
            }`}>
              {formattedNetSaving}
            </div>
          </div>
        </div>

        {/* Revision History Toggle */}
        <div className="pt-2 border-t border-white/10">
          <button
            type="button"
            onClick={() => setShowHistory(!showHistory)}
            className="text-xs font-mono text-slate-300 hover:text-white flex items-center gap-1.5 cursor-pointer"
          >
            <History className="w-3.5 h-3.5 text-cyan-400" />
            <span>
              {isEn
                ? `Revision History (${draftProfile.revisionHistory?.length || 0})`
                : `ประวัติการแก้ไขโปรไฟล์ (${draftProfile.revisionHistory?.length || 0})`}
            </span>
            {showHistory ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>

          {showHistory && (
            <div className="mt-2 bg-slate-950/80 border border-white/10 rounded-xl p-2.5 overflow-x-auto max-h-48 overflow-y-auto custom-scrollbar">
              <table className="w-full text-left text-[11px] font-mono tabular-nums">
                <thead>
                  <tr className="border-b border-white/10 text-slate-400">
                    <th className="py-1.5 px-2">{isEn ? 'Date' : 'วันที่'}</th>
                    <th className="py-1.5 px-2">{isEn ? 'Summary' : 'รายการแก้ไข'}</th>
                    <th className="py-1.5 px-2 text-right">{isEn ? 'Machine/hr' : 'เครื่อง/ชม.'}</th>
                    <th className="py-1.5 px-2 text-right">{isEn ? 'Labor/hr' : 'ช่าง/ชม.'}</th>
                    <th className="py-1.5 px-2 text-right">{isEn ? 'Consumables' : 'ของใช้/งาน'}</th>
                    <th className="py-1.5 px-2 text-right">{isEn ? 'QC+OH' : 'QC+ส่วนกลาง'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {(draftProfile.revisionHistory || []).map(rev => (
                    <tr key={rev.id}>
                      <td className="py-1.5 px-2 text-slate-400 whitespace-nowrap">{rev.revisionDate.slice(0, 16).replace('T', ' ')}</td>
                      <td className="py-1.5 px-2 text-slate-200">{rev.summary}</td>
                      <td className="py-1.5 px-2 text-right text-cyan-300">฿{rev.totalMachineRatePerHour.toLocaleString()}</td>
                      <td className="py-1.5 px-2 text-right text-purple-300">฿{rev.effectiveOtRatePerHour.toLocaleString()}</td>
                      <td className="py-1.5 px-2 text-right text-amber-300">฿{rev.batchConsumablesTotal.toLocaleString()}</td>
                      <td className="py-1.5 px-2 text-right text-blue-300">฿{rev.batchQcAndOverheadTotal.toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
