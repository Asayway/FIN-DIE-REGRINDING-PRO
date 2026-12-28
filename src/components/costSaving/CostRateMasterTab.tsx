import React, { useState } from 'react';
import {
  Calculator,
  CheckCircle2,
  Sparkles
} from 'lucide-react';
import { CostRateMasterItem, TrueCostFactorProfile } from '../../types/costSaving';
import { costSavingService } from '../../services/costSavingService';
import { regrindService } from '../../services/regrindService';
import { StepByStepJobCostSimulator } from './StepByStepJobCostSimulator';
import { useLanguage } from '../../i18n';

interface CostRateMasterTabProps {
  rates?: CostRateMasterItem[];
  costRates?: CostRateMasterItem[];
  onRefresh: () => void;
}

export const CostRateMasterTab: React.FC<CostRateMasterTabProps> = ({
  rates,
  costRates,
  onRefresh
}) => {
  const { language } = useLanguage();
  const isEn = language === 'EN';
  const [saveToast, setSaveToast] = useState<string | null>(null);
  const activeRates = rates || costRates || [];

  const showToast = (msg: string) => {
    setSaveToast(msg);
    setTimeout(() => setSaveToast(null), 5000);
  };

  const handleApplyRateToMachine = (machineId: string, calculatedMachineRate: number, calculatedLaborRate: number) => {
    const existing = costSavingService.getCostRateMasterById(machineId);
    if (existing) {
      const updated: CostRateMasterItem = {
        ...existing,
        machineCostRatePerHour: Number(calculatedMachineRate.toFixed(2)),
        operatorLaborRatePerHour: Number(calculatedLaborRate.toFixed(2)),
        updatedAt: new Date().toISOString()
      };
      const res = costSavingService.saveCostRateMaster(
        updated,
        'Cost Engineer',
        `Updated from True Cost Engine (Machine: ฿${calculatedMachineRate.toFixed(2)}/hr, Labor: ฿${calculatedLaborRate.toFixed(2)}/hr)`
      );
      if (res.success) {
        showToast(
          isEn
            ? `Updated machine rate for ${existing.machineName} (${machineId}).`
            : `อัปเดตอัตราต้นทุนเครื่องจักร ${existing.machineName} เรียบร้อยแล้ว`
        );
        onRefresh();
      }
    }
  };

  const handleProfileAppliedToQueue = (profile: TrueCostFactorProfile) => {
    const syncRes = regrindService.recalculateOpenQueueTicketsWithProfile(profile);
    const deltaLabel = syncRes.deltaCost >= 0
      ? `+฿${syncRes.deltaCost.toLocaleString()}`
      : `-฿${Math.abs(syncRes.deltaCost).toLocaleString()}`;
    showToast(
      isEn
        ? `Saved "${profile.name}" as active default. Recalculated ${syncRes.updatedCount} of ${syncRes.totalOpenCount} open queue jobs (${deltaLabel}). Closed & scrap jobs remain locked.`
        : `บันทึก "${profile.name}" เป็นค่ากลางแล้ว อัปเดตงานค้าง ${syncRes.updatedCount}/${syncRes.totalOpenCount} รายการ (${deltaLabel}) งานที่ปิดแล้วและงานคัดทิ้งถูกล็อกยอดเดิม`
    );
    onRefresh();
  };

  return (
    <div className="w-full space-y-5 animate-fadeIn font-sans text-white">
      {saveToast && (
        <div className="p-3 bg-emerald-950/90 border border-emerald-500/60 rounded-2xl flex items-center justify-between text-emerald-200 text-xs shadow-xl animate-fadeIn">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            <span className="font-bold">{saveToast}</span>
          </div>
          <button
            type="button"
            onClick={() => setSaveToast(null)}
            className="text-emerald-400 hover:text-white text-xs cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Top Banner Toolbar */}
      <div className="p-4 bg-[#0e1626] border border-white/10 rounded-3xl shadow-xl flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
            <Calculator className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-black text-white tracking-wide flex items-center gap-2 flex-wrap">
              <span>
                {isEn
                  ? 'True Cost Factor Master'
                  : 'ตั้งค่าต้นทุนงานเจียรมาตรฐาน'}
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-cyan-500/20 text-cyan-300 border border-cyan-500/40">
                SINGLE SOURCE OF TRUTH
              </span>
            </h3>
            <p className="text-xs text-slate-400">
              {isEn
                ? 'Manage saved cost profiles, preview live queue impact, and sync open jobs automatically.'
                : 'บันทึกโปรไฟล์ต้นทุนลงฐานข้อมูลกลาง ดูผลกระทบกับงานค้าง และอัปเดตใบงานคิวอัตโนมัติ'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 bg-slate-950 px-3 py-1.5 rounded-2xl border border-white/10 text-xs font-mono">
          <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
          <span className="text-slate-300">
            {isEn ? '5-Step Batch Costing Engine' : 'คำนวณ 5 ขั้นตอน · เหมาต่อใบงาน'}
          </span>
        </div>
      </div>

      {/* Persistent Profile-Driven True Cost Simulator & Impact Sync */}
      <StepByStepJobCostSimulator
        activeMachines={activeRates}
        onApplyRateToMachine={handleApplyRateToMachine}
        onProfileApplied={handleProfileAppliedToQueue}
        onNotify={showToast}
      />
    </div>
  );
};
