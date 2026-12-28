import React, { useState, useEffect, useMemo } from 'react';
import {
  Flame,
  Calendar as CalendarIcon,
  Wrench,
  X,
  Zap,
  Check,
  AlertTriangle,
  CheckCircle2,
  Play,
  Clock,
  PackageCheck,
  Upload,
  Camera,
  Image as ImageIcon,
  Trash2,
  Eye,
  ChevronDown,
  ChevronUp,
  TrendingUp,
  DollarSign,
  Calculator,
  HelpCircle,
  BookOpen,
  Lock,
  RotateCcw
} from 'lucide-react';
import { ProductionLineId, LINE_INFO_MAP, RegrindMasterStandard } from '../../types';
import { RegrindWorkTicket, DefectReasonCode } from '../../types/regrind';
import { JobCostOverrides, OvertimeMultiplierType, TechnicianSkillGrade, TrueCostFactorProfile } from '../../types/costSaving';
import { LineFilteredPartCombobox, FilteredLinePartItem, getFilteredPartsForLine } from '../common/LineFilteredPartCombobox';
import { regrindService } from '../../services/regrindService';
import { storageService } from '../../services/storageService';
import { costSavingService } from '../../services/costSavingService';
import { CostSavingCalculationService } from '../../services/costSavingCalculationService';
import { findMatchingPartMaster, formatMillionShotsLabel, resolveCanonicalPartSpecs, resolveApplicableLinesFromMaster } from '../../utils/partMasterUtils';
import { CostEquationCard } from '../common/CostEquationCard';
import { useLanguage } from '../../i18n';

const LINES_LIST: ProductionLineId[] = ['E1', 'E2', 'E3-1', 'E3-2', 'E3-3', 'E4', 'E5'];

const DEFAULT_REMARKS_PRESETS_TH: string[] = [
  'ลับคมด้วยหิน CBN #400',
  'ปาดหน้าขัดเงา Ra <= 0.1um',
  'รองชิมชดเชยระยะเจียร',
  'งานด่วนแทรกคิว #1'
];

const DEFAULT_REMARKS_PRESETS_EN: string[] = [
  'Sharpen with CBN #400 wheel',
  'Surface polish Ra <= 0.1um',
  'Add shim to compensate length',
  'Urgent Queue #1 Priority'
];

export interface UnifiedRegrindJobModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved: (message: string, createdOrUpdatedTicket?: RegrindWorkTicket) => void;
  /** Optional initial date (YYYY-MM-DD) */
  initialDateStr?: string;
  /** Optional initial production line */
  initialLineId?: ProductionLineId | '';
  /** Optional initial partCode or partName */
  initialPartCode?: string;
  initialPartName?: string;
  /** Default mode: false = Normal, true = Urgent/Emergency #1 */
  initialIsEmergency?: boolean;
  /** Category when opened from 31-day matrix ('REPAIR' | 'DEFECT_SCRAP') */
  matrixCategory?: 'REPAIR' | 'DEFECT_SCRAP';
  /** If editing or promoting an existing ticket, pass it here */
  existingTicket?: RegrindWorkTicket | null;
  /** Optional list of existing tickets on that same date/cell so user can click to inspect them */
  dayExistingTickets?: RegrindWorkTicket[];
  onSelectExistingTicket?: (ticket: RegrindWorkTicket) => void;
  /** Optional navigation handler to open the full User Guide page */
  onOpenFullGuide?: () => void;
}

export const UnifiedRegrindJobModal: React.FC<UnifiedRegrindJobModalProps> = ({
  isOpen,
  onClose,
  onSaved,
  initialDateStr,
  initialLineId = '',
  initialPartCode,
  initialPartName,
  initialIsEmergency = false,
  matrixCategory = 'REPAIR',
  existingTicket = null,
  dayExistingTickets = [],
  onSelectExistingTicket,
  onOpenFullGuide
}) => {
  const { language } = useLanguage();
  const isEnglish = language === 'EN' || language === 'DUAL';
  const todayStr = new Date().toISOString().slice(0, 10);
  const [showQuickGuide, setShowQuickGuide] = useState<boolean>(false);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);

  // Unified Mode: Normal vs Urgent/Emergency #1
  const [isEmergency, setIsEmergency] = useState<boolean>(initialIsEmergency);
  const [executionMode, setExecutionMode] = useState<'QUEUE_TICKET' | 'START_NOW' | 'SCRAP_NOW'>('QUEUE_TICKET');

  // Persisted Active True Cost Profile & Per-Job Overrides
  const [activeCostProfile, setActiveCostProfile] = useState<TrueCostFactorProfile>(() =>
    costSavingService.getActiveTrueCostProfile()
  );
  const [costOverrides, setCostOverrides] = useState<JobCostOverrides>({});

  useEffect(() => {
    const syncProfile = () => {
      setActiveCostProfile(costSavingService.getActiveTrueCostProfile());
    };
    syncProfile();
    const unsub = costSavingService.subscribe(syncProfile);
    return () => unsub();
  }, []);

  // Core Fields (key required inputs start blank/unconfirmed on generic new job)
  const [scheduledDate, setScheduledDate] = useState<string>(initialDateStr || todayStr);
  const [lineId, setLineId] = useState<ProductionLineId | ''>(initialLineId || '');
  const [dieCode, setDieCode] = useState<string>('');
  const [partCode, setPartCode] = useState<string>(initialPartCode || '');
  const [partName, setPartName] = useState<string>(initialPartName || '');
  const [serialOrLot, setSerialOrLot] = useState<string>('');
  const [quantityInput, setQuantityInput] = useState<string>('');
  const quantity = useMemo(() => {
    const parsed = parseInt(quantityInput, 10);
    return Number.isFinite(parsed) && parsed >= 1 ? parsed : 0;
  }, [quantityInput]);

  // Dimensional & Cycle Fields
  const [nominalLengthMm, setNominalLengthMm] = useState<number>(0);
  const [minAllowedLengthMm, setMinAllowedLengthMm] = useState<number>(0);
  const [previousLengthMm, setPreviousLengthMm] = useState<number>(0);
  const [grindDepthMm, setGrindDepthMm] = useState<number>(0);
  const [grindDepthInput, setGrindDepthInput] = useState<string>('');
  const [resultLengthMm, setResultLengthMm] = useState<number>(0);
  const [regrindCountBefore, setRegrindCountBefore] = useState<number>(0);
  const [maxRegrindAllowed, setMaxRegrindAllowed] = useState<number>(4);

  // Emergency Preemption Settings (when isEmergency === true)
  const [preemptActiveJob, setPreemptActiveJob] = useState<boolean>(true);
  const [shiftHours, setShiftHours] = useState<number>(2);

  // Operator, Reason & Remarks
  const [technician, setTechnician] = useState<string>('Thanakorn Phonpayung');
  const [defectReason, setDefectReason] = useState<DefectReasonCode | null>(null);
  const [customDefectReason, setCustomDefectReason] = useState<string>('');
  const [remarks, setRemarks] = useState<string>('');

  // Labor & Cost Control
  const [laborHours, setLaborHours] = useState<number>(0);
  const [laborInput, setLaborInput] = useState<string>('');
  const [laborTimeUnit, setLaborTimeUnit] = useState<'HOURS' | 'MINUTES'>('HOURS');
  const [sparePartsUsed, setSparePartsUsed] = useState<string>('');
  const [sparePartsCost, setSparePartsCost] = useState<number>(0);
  const [showCostBreakdown, setShowCostBreakdown] = useState<boolean>(false);

  // Real Workpiece Evidence Photos State
  const [workpiecePhotos, setWorkpiecePhotos] = useState<string[]>([]);
  const [zoomedPhotoUrl, setZoomedPhotoUrl] = useState<string | null>(null);

  // Load existing photos when modal opens
  useEffect(() => {
    if (isOpen && partCode) {
      const existing = storageService.getPartWorkpiecePhotos(partCode);
      if (existing && existing.length > 0) {
        setWorkpiecePhotos(existing.map(p => p.dataUrl));
      } else {
        setWorkpiecePhotos([]);
      }
    } else if (isOpen) {
      setWorkpiecePhotos([]);
    }
  }, [isOpen, partCode]);

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;

    Array.from(files).forEach((file: File) => {
      const reader = new FileReader();
      reader.onload = (event) => {
        const base64 = event.target?.result as string;
        if (base64) {
          setWorkpiecePhotos(prev => [base64, ...prev]);
          storageService.savePartWorkpiecePhoto(partCode || 'GENERAL-TOOLING', {
            dataUrl: base64,
            fileName: file.name,
            caption: isEnglish ? `Regrind evidence photo (${scheduledDate})` : `แนบรูปงานซ่อมเจียร วันที่ ${scheduledDate}`,
            uploadedBy: technician,
            isPrimary: workpiecePhotos.length === 0
          });
        }
      };
      reader.readAsDataURL(file);
    });
  };

  const handleRemovePhoto = (indexToRemove: number) => {
    setWorkpiecePhotos(prev => prev.filter((_, idx) => idx !== indexToRemove));
  };

  const [masterSyncRev, setMasterSyncRev] = useState(0);
  useEffect(() => {
    return storageService.subscribe(() => setMasterSyncRev(v => v + 1));
  }, []);

  const standards: RegrindMasterStandard[] = useMemo(() => {
    return storageService.getRegrindMasterStandards();
  }, [isOpen, masterSyncRev]);

  const selectedPartCostMaster = useMemo(() => {
    const partMasters = storageService.getPartMasters();
    const lifeStandards = storageService.getLifeStandards();
    const lineConfigs = storageService.getLineConfigs();
    const exchangeRate = storageService.getUsdExchangeRate();

    const pm = findMatchingPartMaster(partMasters, partCode, partName);

    if (pm) {
      const lifeStd = lifeStandards.find(
        l => l.configKey?.partCode === pm.partCode || l.partCode === pm.partCode || l.id === pm.partCode
      );
      const regrindStd = standards.find(
        s => s.partCode === pm.partCode || s.partName.trim().toLowerCase() === pm.partName.trim().toLowerCase()
      );
      const canonical = resolveCanonicalPartSpecs(pm, {
        lineId: lineId || undefined,
        lifeStd,
        regrindStd,
        lineConfigs,
        exchangeRate
      });

      return {
        newPurchasePrice: canonical.purchasePriceThb,
        purchasePriceUsd: canonical.purchasePriceUsd,
        expectedNewToolLife: canonical.shotLifeMillion ? Math.round(canonical.shotLifeMillion * 1_000_000) : 0,
        shotLifeMillion: canonical.shotLifeMillion,
        installedQtyOnLine: canonical.installedQtyOnLine,
        applicableLines: canonical.applicableLines,
        supplier: canonical.supplier,
        nominalLengthMm: canonical.nominalLengthMm,
        minAllowedLengthMm: canonical.minAllowedLengthMm,
        maxRegrindCount: canonical.maxRegrindCount
      };
    }

    const costMasters = costSavingService.getPartCostMasters();
    const cm = costMasters.find(
      c => c.partNo === partCode || (partName && c.partName.toLowerCase() === partName.toLowerCase())
    );

    return {
      newPurchasePrice: cm?.newPurchasePrice ?? 0,
      purchasePriceUsd: cm?.purchasePriceUsd ?? 0,
      expectedNewToolLife: cm?.expectedNewToolLife ?? 0,
      shotLifeMillion: cm?.expectedNewToolLife ? Number((cm.expectedNewToolLife / 1_000_000).toFixed(2)) : undefined,
      installedQtyOnLine: 0,
      applicableLines: [] as ProductionLineId[],
      supplier: cm?.supplier || '—',
      nominalLengthMm,
      minAllowedLengthMm,
      maxRegrindCount: maxRegrindAllowed
    };
  }, [isOpen, masterSyncRev, partCode, partName, lineId, standards, nominalLengthMm, minAllowedLengthMm, maxRegrindAllowed]);

  // Keep spec bounds live-synced whenever Part Master changes while modal is open
  useEffect(() => {
    if (!isOpen || !partCode) return;
    if (
      typeof selectedPartCostMaster.nominalLengthMm === 'number' &&
      Math.abs(selectedPartCostMaster.nominalLengthMm - nominalLengthMm) > 1e-4
    ) {
      setNominalLengthMm(selectedPartCostMaster.nominalLengthMm);
    }
    if (
      typeof selectedPartCostMaster.minAllowedLengthMm === 'number' &&
      Math.abs(selectedPartCostMaster.minAllowedLengthMm - minAllowedLengthMm) > 1e-4
    ) {
      setMinAllowedLengthMm(selectedPartCostMaster.minAllowedLengthMm);
    }
    if (
      typeof selectedPartCostMaster.maxRegrindCount === 'number' &&
      selectedPartCostMaster.maxRegrindCount !== maxRegrindAllowed
    ) {
      setMaxRegrindAllowed(selectedPartCostMaster.maxRegrindCount);
    }
  }, [
    isOpen,
    masterSyncRev,
    partCode,
    selectedPartCostMaster.nominalLengthMm,
    selectedPartCostMaster.minAllowedLengthMm,
    selectedPartCostMaster.maxRegrindCount
  ]);

  const getDieCodeForLine = (lId: string): string => {
    if (!lId) return '';
    try {
      const lineConfigs = storageService.getLineConfigs();
      const cfg = lineConfigs.find(c => c.lineId === lId);
      return cfg?.dieCode || `FD-${lId}-01`;
    } catch {
      return `FD-${lId}-01`;
    }
  };

  // Initialize form whenever modal opens or props change
  useEffect(() => {
    if (!isOpen) return;
    setValidationErrors([]);

    if (existingTicket) {
      const emg = Boolean(existingTicket.isEmergency || existingTicket.urgency === 'EMERGENCY' || initialIsEmergency);
      setIsEmergency(emg);
      setExecutionMode(existingTicket.status === 'SCRAP' ? 'SCRAP_NOW' : 'QUEUE_TICKET');
      setScheduledDate(existingTicket.scheduledDate || existingTicket.targetCompletionDate?.slice(0, 10) || initialDateStr || todayStr);
      const fallbackLine: ProductionLineId = (initialLineId && LINES_LIST.includes(initialLineId as any) ? initialLineId : 'E1') as ProductionLineId;
      const existingLine: ProductionLineId = LINES_LIST.includes(existingTicket.lineId as any)
        ? (existingTicket.lineId as ProductionLineId)
        : fallbackLine;
      setLineId(existingLine);
      setDieCode(existingTicket.dieCode || getDieCodeForLine(existingLine));
      setPartCode(existingTicket.partCode);
      setPartName(existingTicket.partName);
      setSerialOrLot(existingTicket.qrCode || `LOT-${existingTicket.lineId}-01`);
      setQuantityInput(String(existingTicket.quantity || 1));

      const pmList = storageService.getPartMasters();
      const lifeStdList = storageService.getLifeStandards();
      const regrindStdList = storageService.getRegrindMasterStandards();
      const lineCfgList = storageService.getLineConfigs();
      const exRate = storageService.getUsdExchangeRate();
      const livePm = findMatchingPartMaster(pmList, existingTicket.partCode, existingTicket.partName);
      const liveCanonical = livePm
        ? resolveCanonicalPartSpecs(livePm, {
            lineId: existingLine,
            lifeStd: lifeStdList.find(
              l => l.configKey?.partCode === livePm.partCode || l.partCode === livePm.partCode || l.id === livePm.partCode
            ),
            regrindStd: regrindStdList.find(
              s => s.partCode === livePm.partCode || s.partName.trim().toLowerCase() === livePm.partName.trim().toLowerCase()
            ),
            lineConfigs: lineCfgList,
            exchangeRate: exRate
          })
        : undefined;

      const nom = liveCanonical ? liveCanonical.nominalLengthMm : (existingTicket.nominalLengthMm ?? 70.0);
      const minLim = liveCanonical ? liveCanonical.minAllowedLengthMm : (existingTicket.minAllowedLengthMm ?? 65.0);
      const prev = existingTicket.previousLengthMm ?? nom;
      const depth = existingTicket.grindDepthMm ?? (liveCanonical?.grindMinMm || 0.20);
      const afterLen = existingTicket.lengthAfterGrindMm ?? Number((prev - depth).toFixed(3));
      setNominalLengthMm(nom);
      setMinAllowedLengthMm(minLim);
      setPreviousLengthMm(prev);
      setGrindDepthMm(depth);
      setGrindDepthInput(depth > 0 ? String(depth) : '');
      setResultLengthMm(Number(afterLen.toFixed(3)));
      setRegrindCountBefore(existingTicket.regrindCountBefore ?? 0);
      setMaxRegrindAllowed(liveCanonical ? liveCanonical.maxRegrindCount : (existingTicket.maxRegrindAllowed ?? 4));
      setTechnician(existingTicket.assignedTechnician || 'Thanakorn Phonpayung');
      setDefectReason(existingTicket.defectReason || 'NORMAL_WEAR');
      setCustomDefectReason((existingTicket as any).defectReasonCustom || '');
      setRemarks(
        existingTicket.remarks ||
          existingTicket.defectNotes ||
          ''
      );
      const hrs = existingTicket.laborHours !== undefined ? existingTicket.laborHours : 1.0;
      setLaborHours(hrs);
      setLaborInput(hrs > 0 ? String(hrs) : '');
      setLaborTimeUnit('HOURS');
      setSparePartsUsed(existingTicket.sparePartsUsed || '');
      setSparePartsCost(existingTicket.sparePartsCost || 0);
      setCostOverrides(existingTicket.costOverrides ? { ...existingTicket.costOverrides } : {});
      setPreemptActiveJob(true);
      setShiftHours(2);
    } else {
      const hasExplicitPart = Boolean(initialPartCode || initialPartName);
      let resolvedExplicitLine: ProductionLineId | '' = '';
      if (!initialLineId && hasExplicitPart) {
        const partMasters = storageService.getPartMasters();
        const lineConfigs = storageService.getLineConfigs();
        const explicitPm = findMatchingPartMaster(partMasters, initialPartCode, initialPartName);
        if (explicitPm) {
          const applicable = resolveApplicableLinesFromMaster(explicitPm, lineConfigs);
          if (applicable.length > 0) {
            resolvedExplicitLine = applicable[0];
          }
        }
      }
      const targetLine: ProductionLineId | '' =
        initialLineId && LINES_LIST.includes(initialLineId as any)
          ? (initialLineId as ProductionLineId)
          : resolvedExplicitLine;

      setIsEmergency(initialIsEmergency);
      setExecutionMode(matrixCategory === 'DEFECT_SCRAP' ? 'SCRAP_NOW' : 'QUEUE_TICKET');
      setScheduledDate(initialDateStr || todayStr);
      setLineId(targetLine);
      setDieCode(targetLine ? getDieCodeForLine(targetLine) : '');
      setQuantityInput('');
      setTechnician('Thanakorn Phonpayung');
      setDefectReason(matrixCategory === 'DEFECT_SCRAP' ? 'CHIPPED' : null);
      setCustomDefectReason('');
      setLaborHours(0);
      setLaborInput('');
      setLaborTimeUnit('HOURS');
      setSparePartsUsed('');
      setSparePartsCost(0);
      setCostOverrides({});
      setPreemptActiveJob(true);
      setShiftHours(2);
      setRegrindCountBefore(0);

      if (targetLine && hasExplicitPart) {
        const lineParts = getFilteredPartsForLine(targetLine, standards);
        const matchedPart =
          (initialPartCode ? lineParts.find(p => p.partCode === initialPartCode) : undefined) ||
          (initialPartName ? lineParts.find(p => p.partName.toLowerCase() === initialPartName.toLowerCase()) : undefined);

        if (matchedPart) {
          applySelectedPartSpecs(matchedPart, targetLine, false);
        } else {
          setPartCode('');
          setPartName('');
          setSerialOrLot('');
          setNominalLengthMm(0);
          setMinAllowedLengthMm(0);
          setPreviousLengthMm(0);
          setGrindDepthMm(0);
          setGrindDepthInput('');
          setResultLengthMm(0);
          setMaxRegrindAllowed(4);
        }
      } else {
        setPartCode('');
        setPartName('');
        setSerialOrLot('');
        setNominalLengthMm(0);
        setMinAllowedLengthMm(0);
        setPreviousLengthMm(0);
        setGrindDepthMm(0);
        setGrindDepthInput('');
        setResultLengthMm(0);
        setMaxRegrindAllowed(4);
      }

      setRemarks(
        initialIsEmergency
          ? (isEnglish ? 'Urgent Queue #1 Priority' : 'งานด่วนแทรกคิว #1')
          : matrixCategory === 'DEFECT_SCRAP'
          ? (isEnglish ? 'Damaged / Scrap' : 'ชำรุดคัดทิ้ง (Scrap)')
          : ''
      );
    }
  }, [isOpen, existingTicket, initialDateStr, initialLineId, initialPartCode, initialPartName, initialIsEmergency, matrixCategory]);

  const applySelectedPartSpecs = (
    item: FilteredLinePartItem,
    currentLine: ProductionLineId | '' = lineId,
    preserveBlankDepth: boolean = !existingTicket
  ) => {
    setPartCode(item.partCode);
    setPartName(item.partName);
    setNominalLengthMm(item.nominalLengthMm);
    setMinAllowedLengthMm(item.minAllowedLengthMm);
    setPreviousLengthMm(item.nominalLengthMm);
    const nextDepth = preserveBlankDepth ? 0 : item.grindingAmountPerTimeMm;
    setGrindDepthMm(nextDepth);
    setGrindDepthInput(preserveBlankDepth ? '' : nextDepth > 0 ? String(nextDepth) : '');
    setResultLengthMm(Number((item.nominalLengthMm - nextDepth).toFixed(3)));
    setMaxRegrindAllowed(item.maxRegrindCount);
    setSerialOrLot(`LOT-${currentLine || item.lineId}-${item.partCode.replace(/[^A-Za-z0-9]/g, '').slice(-5)}`);
    setValidationErrors([]);
  };

  const handleLineChange = (newLine: ProductionLineId | '') => {
    setLineId(newLine);
    setDieCode(newLine ? getDieCodeForLine(newLine) : '');
    setValidationErrors([]);
    if (!newLine) {
      setPartCode('');
      setPartName('');
      setSerialOrLot('');
      setNominalLengthMm(0);
      setMinAllowedLengthMm(0);
      setPreviousLengthMm(0);
      setGrindDepthMm(0);
      setGrindDepthInput('');
      setResultLengthMm(0);
      setMaxRegrindAllowed(4);
    } else if (!existingTicket && (partCode || partName)) {
      const nextParts = getFilteredPartsForLine(newLine, standards);
      const matchInNext = nextParts.find(
        p => p.partCode === partCode || p.partName.trim().toLowerCase() === partName.trim().toLowerCase()
      );
      if (matchInNext) {
        applySelectedPartSpecs(matchInNext, newLine, true);
      } else {
        setPartCode('');
        setPartName('');
        setSerialOrLot('');
        setNominalLengthMm(0);
        setMinAllowedLengthMm(0);
        setPreviousLengthMm(0);
        setGrindDepthMm(0);
        setGrindDepthInput('');
        setResultLengthMm(0);
        setMaxRegrindAllowed(4);
      }
    }
  };

  // Helper to sanitize numeric inputs to avoid unwanted leading zeros (e.g. "05" -> 5)
  const sanitizeNumberInput = (rawVal: string, fallback: number = 0): number => {
    if (!rawVal || rawVal.trim() === '') return fallback;
    // Strip leading zeros if followed by non-dot digit
    const cleaned = rawVal.replace(/^0+([1-9])/, '$1');
    const parsed = parseFloat(cleaned);
    return isNaN(parsed) ? fallback : parsed;
  };

  const handlePrevLengthChange = (valStrOrNum: string | number) => {
    const val = typeof valStrOrNum === 'number' ? valStrOrNum : sanitizeNumberInput(valStrOrNum, 0);
    setPreviousLengthMm(val);
    setResultLengthMm(Number((val - grindDepthMm).toFixed(3)));
    setValidationErrors([]);
  };

  const handleGrindDepthChange = (valStrOrNum: string | number) => {
    const rawStr = typeof valStrOrNum === 'number' ? String(valStrOrNum) : valStrOrNum;
    setGrindDepthInput(rawStr);
    const val = typeof valStrOrNum === 'number' ? valStrOrNum : sanitizeNumberInput(valStrOrNum, 0);
    setGrindDepthMm(val);
    setResultLengthMm(Number((previousLengthMm - val).toFixed(3)));
    setValidationErrors([]);
  };

  const remarksPresets = isEnglish ? DEFAULT_REMARKS_PRESETS_EN : DEFAULT_REMARKS_PRESETS_TH;

  const DEFECT_REASONS_LIST: { code: DefectReasonCode; labelTh: string; labelEn: string; icon: string; descTh: string; descEn: string }[] = [
    { code: 'NORMAL_WEAR', labelTh: 'สึกหรอปกติ', labelEn: 'Normal Wear', icon: '🟢', descTh: 'ครบชั่วโมงทำงาน / ครบโควตารอบการปั๊ม', descEn: 'Normal EOL wear cycle limit' },
    { code: 'BURR_EXCESSIVE', labelTh: 'ครีบสูงเกิน', labelEn: 'Excessive Burr', icon: '⚠️', descTh: 'ชิ้นงานมีครีบคมเกินสเปค ต้องลับคมพั้นช์', descEn: 'Burr height exceeding product spec' },
    { code: 'CHIPPED', labelTh: 'คมบิ่น / กะเทาะ', labelEn: 'Edge Chipped', icon: '🔴', descTh: 'ปลายคมบิ่น ต้องเจียรปาดหน้าเปิดคมใหม่', descEn: 'Micro-fractures on cutting edge' },
    { code: 'GALLING_SCRATCHED', labelTh: 'ผิวเป็นรอย / เศษติด', labelEn: 'Galling Scratched', icon: '🟡', descTh: 'มีเศษอะลูมิเนียมเกาะ หรือผิวสเตชั่นเป็นรอย', descEn: 'Aluminum sticking or galling scratches' },
    { code: 'OUT_OF_TOLERANCE', labelTh: 'หลุดสเปค Min', labelEn: 'Out of Tolerance', icon: '🟠', descTh: 'ขนาดมิติชิ้นงานหลุดค่าพิกัดมาตรฐาน', descEn: 'Dimensional tolerance limit breached' },
    { code: 'BROKEN', labelTh: 'แตกหักชำรุด', labelEn: 'Broken / Damaged', icon: '🛑', descTh: 'อะไหล่แตกหัก ชำรุด แนะนำคัดทิ้ง (Scrap)', descEn: 'Severe fracture or broken part' },
  ];

  const currentPartSpec = useMemo(() => {
    if (!lineId || (!partCode && !partName)) return undefined;
    const lineParts = getFilteredPartsForLine(lineId, standards);
    const fromLine =
      lineParts.find(p => p.partCode === partCode) ||
      lineParts.find(p => p.partName.trim().toLowerCase() === partName.trim().toLowerCase());
    if (fromLine) return fromLine;

    const fallbackMaster =
      regrindService.findMasterByPartName(partCode) ||
      regrindService.findMasterByPartName(partName);
    if (!fallbackMaster) return undefined;

    return {
      partCode: fallbackMaster.partCode,
      partName: fallbackMaster.partName,
      lineId,
      tubeSizeCompat: (fallbackMaster.tubeSize as any) || 'ALL',
      category: fallbackMaster.category,
      partTypeLabel: fallbackMaster.category,
      nominalLengthMm: fallbackMaster.nominalLengthMm,
      grindingAmountPerTimeMm: fallbackMaster.grindingAmountPerTimeMm,
      grindMinMm: fallbackMaster.grindMinMm ?? fallbackMaster.grindingAmountPerTimeMm,
      grindMaxMm: fallbackMaster.grindMaxMm ?? fallbackMaster.grindingAmountPerTimeMm,
      totalGrindingAllowanceMm: fallbackMaster.totalGrindingAllowanceMm,
      minAllowedLengthMm: fallbackMaster.minAllowedLengthMm,
      maxRegrindCount: fallbackMaster.maxRegrindCount,
      regrindCyclesLabel: fallbackMaster.regrindCyclesLabel,
      regrindAllowed: fallbackMaster.regrindAllowed,
      disposeAfterOneUse: fallbackMaster.disposeAfterOneUse,
      isStandardRegrindTool: true
    } as FilteredLinePartItem;
  }, [lineId, partCode, partName, standards]);

  const stdGrindMin = currentPartSpec?.grindMinMm ?? currentPartSpec?.grindingAmountPerTimeMm ?? 0;
  const stdGrindMax = currentPartSpec?.grindMaxMm ?? stdGrindMin;
  const isNonRegrindablePart = Boolean(currentPartSpec && (!currentPartSpec.regrindAllowed || currentPartSpec.disposeAfterOneUse));
  const isGrindDepthOutOfRange =
    !isNonRegrindablePart &&
    stdGrindMin > 0 &&
    grindDepthMm > 0 &&
    (grindDepthMm < stdGrindMin - 1e-4 || grindDepthMm > stdGrindMax + 1e-4);

  const hasStandardSpecDeviation = Boolean(
    currentPartSpec &&
      !isNonRegrindablePart &&
      ((currentPartSpec.nominalLengthMm > 0 && Math.abs(nominalLengthMm - currentPartSpec.nominalLengthMm) > 0.02) ||
        (currentPartSpec.minAllowedLengthMm > 0 && Math.abs(minAllowedLengthMm - currentPartSpec.minAllowedLengthMm) > 0.02) ||
        (currentPartSpec.maxRegrindCount > 0 && maxRegrindAllowed !== currentPartSpec.maxRegrindCount))
  );

  const handleSyncToStandardSpec = () => {
    if (!currentPartSpec) return;
    setNominalLengthMm(currentPartSpec.nominalLengthMm);
    setMinAllowedLengthMm(currentPartSpec.minAllowedLengthMm);
    setMaxRegrindAllowed(currentPartSpec.maxRegrindCount);
    const nextDepth = isNonRegrindablePart ? 0 : (currentPartSpec.grindMinMm ?? currentPartSpec.grindingAmountPerTimeMm);
    setGrindDepthMm(nextDepth);
    setGrindDepthInput(nextDepth > 0 ? String(nextDepth) : '');
    setResultLengthMm(Number((previousLengthMm - nextDepth).toFixed(3)));
  };

  // Required-Field Completion States (soft gray when unfilled -> soft light green when filled)
  const minAllowedDateStr = '2025-01-01';
  const isBefore2025 = Boolean(scheduledDate) && scheduledDate < minAllowedDateStr;
  const isHistoricalPastDate = Boolean(scheduledDate) && scheduledDate < todayStr && scheduledDate >= minAllowedDateStr;

  const isDateFilled = Boolean(scheduledDate) && !isBefore2025;
  const isLineFilled = Boolean(lineId);
  const isQtyFilled = quantity >= 1;
  const isPartSelected = Boolean(partCode && partName);
  const isDefectReasonFilled = defectReason !== null;
  const isBeforeGrindFilled = isPartSelected && previousLengthMm > 0;
  const isBeforeGrindExceedsNewSpec =
    isPartSelected &&
    nominalLengthMm > 0 &&
    previousLengthMm > nominalLengthMm + 1e-4;
  const isBeforeGrindValid = isBeforeGrindFilled && !isBeforeGrindExceedsNewSpec;
  const isGrindDepthFilled = isPartSelected && (grindDepthMm > 0 || (isNonRegrindablePart && grindDepthInput !== ''));
  const isLaborFilled = laborHours > 0;
  const isTechFilled = technician.trim().length > 0;

  const requiredChecks = [
    isDateFilled,
    isLineFilled,
    isQtyFilled,
    isPartSelected,
    isDefectReasonFilled,
    isBeforeGrindValid,
    isGrindDepthFilled || isNonRegrindablePart,
    isLaborFilled,
    isTechFilled
  ];
  const filledRequiredCount = requiredChecks.filter(Boolean).length;
  const totalRequiredCount = requiredChecks.length;

  const UNFILLED_FIELD_CLS =
    'bg-slate-500/25 border-slate-400/50 text-white placeholder-slate-300/75 hover:border-slate-300/75 focus:border-cyan-400';
  const FILLED_FIELD_CLS =
    'bg-emerald-400/18 border-emerald-400/60 text-white hover:border-emerald-300/80 focus:border-emerald-300 shadow-[inset_0_0_12px_rgba(52,211,153,0.08)]';

  const nextCycle = regrindCountBefore + 1;
  const isUnderMinLength = isPartSelected && Number(resultLengthMm.toFixed(3)) < Number(minAllowedLengthMm.toFixed(3)) - 1e-4;
  const isOverMaxCycle = isPartSelected && nextCycle > maxRegrindAllowed;
  const isEngineeringScrap = isPartSelected && (isUnderMinLength || isOverMaxCycle || isNonRegrindablePart);
  const isSaveLocked = isEngineeringScrap || isBeforeGrindExceedsNewSpec;
  const isScrapCostMode = isPartSelected && (isEngineeringScrap || executionMode === 'SCRAP_NOW');

  // Recompute requiredChecks cleanly so scrap jobs do not demand grinding labor hours or depth
  const effectiveRequiredChecks = [
    isDateFilled,
    isLineFilled,
    isQtyFilled,
    isPartSelected,
    isDefectReasonFilled,
    isBeforeGrindExceedsNewSpec ? false : (isBeforeGrindFilled || isScrapCostMode),
    isGrindDepthFilled || isNonRegrindablePart || isScrapCostMode,
    isLaborFilled || isScrapCostMode,
    isTechFilled
  ];
  const effectiveFilledRequiredCount = effectiveRequiredChecks.filter(Boolean).length;
  const effectiveTotalRequiredCount = effectiveRequiredChecks.length;

  const cycleRemaining = Math.max(0, maxRegrindAllowed - nextCycle);
  const effectiveStepForRemaining = Math.max(0.01, grindDepthMm > 0 ? grindDepthMm : (stdGrindMin || 0.1));
  const dimRemaining = !isPartSelected || isUnderMinLength || isBeforeGrindExceedsNewSpec
    ? 0
    : Math.floor((resultLengthMm - minAllowedLengthMm) / effectiveStepForRemaining + 1e-6);
  const remainingCycles = (!isPartSelected || isUnderMinLength || isNonRegrindablePart || isBeforeGrindExceedsNewSpec)
    ? 0
    : Math.max(0, Math.min(cycleRemaining, dimRemaining));
  const remainingWearMm = Number(Math.max(0, resultLengthMm - minAllowedLengthMm).toFixed(2));
  const totalWearRangeMm = Number(Math.max(0.01, nominalLengthMm - minAllowedLengthMm).toFixed(2));
  const dimRemainingRatio = totalWearRangeMm > 0
    ? Math.min(1, Math.max(0, remainingWearMm / totalWearRangeMm))
    : 1;
  const cycleRemainingRatio = maxRegrindAllowed > 0
    ? Math.min(1, Math.max(0, (maxRegrindAllowed - regrindCountBefore) / maxRegrindAllowed))
    : 1;
  const remainingPercent = (!isPartSelected || isUnderMinLength || isOverMaxCycle || isNonRegrindablePart || isBeforeGrindExceedsNewSpec || (maxRegrindAllowed > 0 && regrindCountBefore >= maxRegrindAllowed))
    ? 0
    : Number((Math.min(dimRemainingRatio, cycleRemainingRatio) * 100).toFixed(1));

  const hasJobCostOverrides = Boolean(
    costOverrides.overtimeCondition !== undefined ||
    costOverrides.skillGrade !== undefined ||
    costOverrides.setupLaborHours !== undefined ||
    costOverrides.qcInspectionHours !== undefined
  );

  const isCompletedSnapshotLocked = Boolean(
    existingTicket &&
    existingTicket.status === 'COMPLETED' &&
    existingTicket.costBreakdownSnapshot &&
    Math.abs((laborHours > 0 ? laborHours : 1.0) - (existingTicket.laborHours ?? 1.0)) < 1e-4 &&
    Math.max(1, quantity || 1) === Math.max(1, existingTicket.quantity || 1) &&
    JSON.stringify(costOverrides || {}) === JSON.stringify(existingTicket.costOverrides || {})
  );

  // Live 5-Step True Cost & Savings Engine driven by Active Persisted Profile + Per-Job Overrides
  // (or locked historical snapshot for unmodified COMPLETED jobs)
  const liveCostResult = useMemo(() => {
    if (isCompletedSnapshotLocked && existingTicket?.costBreakdownSnapshot && !isScrapCostMode) {
      return existingTicket.costBreakdownSnapshot;
    }
    const unitPrice = selectedPartCostMaster.newPurchasePrice || 0;
    const calcHours = laborHours > 0 ? laborHours : 1.0;
    const calcQty = Math.max(1, quantity || 1);
    const simInput = CostSavingCalculationService.buildTrueJobCostInputFromProfile(activeCostProfile, {
      totalHours: calcHours,
      quantityPieces: calcQty,
      newPurchasePricePerPiece: unitPrice,
      isScrapOrNonRegrindable: isScrapCostMode,
      overrides: costOverrides,
      isEmergency
    });
    return CostSavingCalculationService.calculateTrueJobCostStepByStep(simInput);
  }, [
    isCompletedSnapshotLocked,
    existingTicket,
    activeCostProfile,
    costOverrides,
    laborHours,
    quantity,
    selectedPartCostMaster,
    isEmergency,
    isScrapCostMode
  ]);

  // ISO / MRO Global Standard Scrap & Replacement Valuation
  const scrapValuation = useMemo(() => {
    return CostSavingCalculationService.evaluateScrapCostValuation({
      unitNewPriceThb: selectedPartCostMaster.newPurchasePrice || 0,
      unitNewPriceUsd: selectedPartCostMaster.purchasePriceUsd || 0,
      quantity: Math.max(1, quantity || 1),
      nominalLengthMm,
      minAllowedLengthMm,
      previousLengthMm,
      regrindCountBefore,
      maxRegrindAllowed,
      isNonRegrindable: isNonRegrindablePart,
      defectReason: defectReason || undefined
    });
  }, [
    selectedPartCostMaster,
    quantity,
    nominalLengthMm,
    minAllowedLengthMm,
    previousLengthMm,
    regrindCountBefore,
    maxRegrindAllowed,
    isNonRegrindablePart,
    defectReason
  ]);

  const executeSubmit = (targetMode?: 'QUEUE_TICKET' | 'START_NOW' | 'SCRAP_NOW' | boolean) => {
    const mode = typeof targetMode === 'string' ? targetMode : (targetMode === true ? 'START_NOW' : executionMode);
    const isStartImmediate = mode === 'START_NOW';
    const isScrapIntent = mode === 'SCRAP_NOW';

    // Auto-Scrap Rule: If calculated dimension is below min spec, cycles exceed max allowed, or part is non-regrindable,
    // the system designates this as SCRAP and bypasses grinding/QC.
    const isAutoScrapTriggered = isUnderMinLength || isOverMaxCycle || isNonRegrindablePart;
    const isScrap = isScrapIntent || isAutoScrapTriggered;

    // Validate all required fields cleanly without window.alert
    const missing: string[] = [];
    if (!scheduledDate) {
      missing.push(isEnglish ? 'Date' : 'วันที่');
    } else if (isBefore2025) {
      missing.push(isEnglish ? 'Date must be >= 2025-01-01' : 'วันที่ต้องตั้งแต่ 2025-01-01 เป็นต้นไป');
    }
    if (!isLineFilled) missing.push(isEnglish ? 'Production Line' : 'ไลน์ (Line)');
    if (!isQtyFilled) missing.push(isEnglish ? 'Quantity (Pcs)' : 'จำนวนชิ้นงานที่ซ่อม');
    if (!isPartSelected) missing.push(isEnglish ? 'Tooling Part Name' : 'ชื่อรายการชิ้นงาน');
    if (!isDefectReasonFilled) missing.push(isEnglish ? 'Defect Reason' : 'สาเหตุการส่งเจียร');
    if (!isBeforeGrindFilled && !isScrap) {
      missing.push(isEnglish ? '2. Before Grind (mm)' : '2. ก่อนเจียร (mm)');
    } else if (isBeforeGrindExceedsNewSpec && !isScrap) {
      missing.push(
        isEnglish
          ? `2. Before Grind (${previousLengthMm.toFixed(2)} mm) exceeds New Spec (${nominalLengthMm.toFixed(2)} mm)`
          : `2. ก่อนเจียร (${previousLengthMm.toFixed(2)} mm) สูงเกินสเปคงานใหม่ (${nominalLengthMm.toFixed(2)} mm)`
      );
    }
    if (!isScrap && grindDepthMm <= 0) {
      missing.push(isEnglish ? '3. Grind Depth (mm)' : '3. ระยะที่จะเจียรลง (mm)');
    }
    if (!isScrap && laborHours <= 0) {
      missing.push(isEnglish ? 'Labor / Repair Time' : 'เวลาในการซ่อม');
    }
    if (!isTechFilled) missing.push(isEnglish ? 'Assigned Technician' : 'ช่างผู้รับผิดชอบ');

    if (missing.length > 0) {
      setValidationErrors(missing);
      return;
    }
    setValidationErrors([]);

    const resolvedLineId = lineId as ProductionLineId;
    const resolvedQty = Math.max(1, quantity);
    const resolvedDefectReason: DefectReasonCode = defectReason || 'NORMAL_WEAR';
    const resolvedLaborHours = isScrap ? 0 : (laborHours > 0 ? laborHours : 0.5);

    let cleanRemarks = remarks;
    if (!isScrap && typeof cleanRemarks === 'string' && (cleanRemarks.includes('ยกเลิก / คัดทิ้ง') || cleanRemarks.includes('Cancelled / Scrapped'))) {
      cleanRemarks = cleanRemarks.replace(/(?:ยกเลิก\s*\/\s*คัดทิ้ง|Cancelled\s*\/\s*Scrapped).*?(?:\||$)/g, '').trim();
    }

    const scrapReasonCalculated = isNonRegrindablePart
      ? (isEnglish
          ? `Cancelled / Scrapped: Non-regrindable part (${currentPartSpec?.disposeAfterOneUse ? 'Dispose after 1 use' : 'No Regrind'})`
          : `ยกเลิก / คัดทิ้ง: ชิ้นส่วนห้ามเจียรซ้ำ (${currentPartSpec?.disposeAfterOneUse ? 'ใช้ครั้งเดียวทิ้ง' : 'ไม่เจียรซ้ำ'})`)
      : isUnderMinLength
      ? (isEnglish
          ? `Cancelled / Scrapped (Scrap Limit): After-grind length (${resultLengthMm.toFixed(2)} mm) below Min Spec (${minAllowedLengthMm.toFixed(2)} mm)`
          : `ยกเลิก / คัดทิ้ง (ครบลิมิตเจียร): ความยาวหลังเจียร (${resultLengthMm.toFixed(2)} mm) ต่ำกว่าสเปค Min (${minAllowedLengthMm.toFixed(2)} mm)`)
      : isOverMaxCycle
      ? (isEnglish
          ? `Cancelled / Scrapped (Scrap Limit): Regrind cycle (${nextCycle}) exceeds max limit (${maxRegrindAllowed} cycles)`
          : `ยกเลิก / คัดทิ้ง (ครบลิมิตเจียร): รอบการเจียร (${nextCycle} ครั้ง) เกินขีดจำกัดสูงสุด (${maxRegrindAllowed} ครั้ง)`)
      : (cleanRemarks || remarks || (isEnglish ? 'Scrapped per technician inspection' : 'ชำรุดคัดทิ้งตามคำสั่งช่าง'));

    const effectiveRemarks = isScrap ? scrapReasonCalculated : (cleanRemarks || remarks);

    const parsedDate = new Date(scheduledDate);
    const year = parsedDate.getFullYear() || 2026;
    const month = (parsedDate.getMonth() + 1) || 1;
    const day = parsedDate.getDate() || 1;

    const unitNewPrice = selectedPartCostMaster.newPurchasePrice || 0;
    const unitPriceUsd = selectedPartCostMaster.purchasePriceUsd || 0;
    const totalNewPrice = unitNewPrice > 0 ? Number((unitNewPrice * resolvedQty).toFixed(2)) : 0;
    const totalTrueCost = isScrap ? 0 : liveCostResult.step5GrandTotalJobCost;
    const netSaving = isScrap
      ? 0
      : (totalNewPrice > 0 ? Math.max(0, Number((totalNewPrice - totalTrueCost).toFixed(2))) : 0);
    const netSavingPct = isScrap
      ? 0
      : (totalNewPrice > 0 ? Number(((netSaving / totalNewPrice) * 100).toFixed(2)) : 0);

    // Case 1: Editing Existing Queue Ticket
    if (existingTicket) {
      const res = regrindService.updateQueueTicket(existingTicket.id, {
        lineId: resolvedLineId,
        dieCode,
        finDie: dieCode,
        qrCode: serialOrLot || existingTicket.qrCode,
        partCode,
        partName,
        quantity: resolvedQty,
        scheduledDate,
        targetCompletionDate: `${scheduledDate}T17:00:00.000Z`,
        assignedTechnician: technician,
        isEmergency,
        urgency: isEmergency ? 'EMERGENCY' : 'NORMAL',
        previousLengthMm,
        grindDepthMm,
        lengthAfterGrindMm: resultLengthMm,
        nominalLengthMm,
        minAllowedLengthMm,
        regrindCountBefore,
        regrindCountAfter: nextCycle,
        maxRegrindAllowed,
        defectReason: isScrap ? (isUnderMinLength ? 'OUT_OF_TOLERANCE' : resolvedDefectReason) : resolvedDefectReason,
        defectNotes: effectiveRemarks,
        remarks: effectiveRemarks,
        laborHours: resolvedLaborHours,
        sparePartsUsed: isScrap ? '' : sparePartsUsed,
        sparePartsCost: isScrap ? 0 : sparePartsCost,
        newPartPricePerUnit: unitNewPrice,
        newPartPriceTotal: totalNewPrice,
        newPartPriceUsd: unitPriceUsd,
        totalTrueCost,
        netSavingTHB: netSaving,
        netSavingPct,
        costProfileId: isScrap ? undefined : (isCompletedSnapshotLocked ? existingTicket.costProfileId : activeCostProfile.id),
        costProfileName: isScrap ? undefined : (isCompletedSnapshotLocked ? existingTicket.costProfileName : activeCostProfile.name),
        costOverrides: isScrap ? undefined : (hasJobCostOverrides ? costOverrides : undefined),
        costBreakdownSnapshot: isScrap ? undefined : liveCostResult,
        replacementCostThb: isScrap ? scrapValuation.replacementCostThb : undefined,
        prematureScrapLossThb: isScrap ? scrapValuation.prematureScrapLossThb : undefined,
        scrapClassification: isScrap ? scrapValuation.scrapClassification : undefined,
        remainingLifePctBeforeScrap: isScrap ? scrapValuation.remainingLifePctBeforeScrap : undefined,
        shotLifeMillion: selectedPartCostMaster.shotLifeMillion,
        supplier: selectedPartCostMaster.supplier,
        preemptActiveJob,
        shiftHours
      });

      if (isScrap) {
        const scr = regrindService.scrapItem(existingTicket.id, isUnderMinLength ? 'OUT_OF_TOLERANCE' : resolvedDefectReason, scrapReasonCalculated, technician);
        regrindService.incrementDailyMatrixCount(year, month, 'DEFECT_SCRAP', partName, day, resolvedQty);
        onSaved(
          isEnglish
            ? `❌ ${scr.message} (Replacement budget: ฿${scrapValuation.replacementCostThb.toLocaleString()} · Net Saving: ฿0)`
            : `❌ ${scr.message} (งบซื้อทดแทน: ฿${scrapValuation.replacementCostThb.toLocaleString()} · ไม่คิดค่าเจียร/Saving ฿0)`,
          res.ticket
        );
      } else if (isStartImmediate) {
        const startRes = regrindService.startGrinding(existingTicket.id, technician, { etaMinutes: 30 });
        regrindService.incrementDailyMatrixCount(year, month, 'REPAIR', partName, day, resolvedQty);
        const latest = regrindService.getQueueTickets().find(t => t.id === existingTicket.id);
        onSaved(`⚡ ${startRes.message}`, latest || res.ticket);
      } else {
        regrindService.incrementDailyMatrixCount(year, month, 'REPAIR', partName, day, resolvedQty);
        onSaved(res.message, res.ticket);
      }
      onClose();
      return;
    }

    // Case 2: Creating New Ticket (syncTicketToMasterLogs keeps Master Logs 100% aligned)
    const createdTicket = regrindService.createManualTicket({
      lineId: resolvedLineId,
      dieCode,
      finDie: dieCode,
      qrCode: serialOrLot,
      partCode,
      partName,
      quantity: resolvedQty,
      assignedTechnician: technician,
      scheduledDate,
      targetCompletionDate: `${scheduledDate}T17:00:00.000Z`,
      urgency: isEmergency ? 'EMERGENCY' : 'NORMAL',
      isEmergency,
      defectReason: isScrap ? (isUnderMinLength ? 'OUT_OF_TOLERANCE' : resolvedDefectReason) : resolvedDefectReason,
      defectNotes: effectiveRemarks || (isEmergency ? (isEnglish ? 'Urgent Queue #1' : 'งานด่วนแทรกคิว #1') : (isEnglish ? `Scheduled ${scheduledDate}` : `กำหนดเจียร ${scheduledDate}`)),
      remarks: effectiveRemarks || (isEnglish ? `Regrind ticket ${scheduledDate}` : `บันทึกงานเจียร ${scheduledDate}`),
      nominalLengthMm,
      minAllowedLengthMm,
      previousLengthMm,
      grindDepthMm,
      lengthAfterGrindMm: resultLengthMm,
      regrindCountBefore,
      regrindCountAfter: nextCycle,
      maxRegrindAllowed,
      laborHours: resolvedLaborHours,
      sparePartsUsed: isScrap ? '' : sparePartsUsed,
      sparePartsCost: isScrap ? 0 : sparePartsCost,
      newPartPricePerUnit: unitNewPrice,
      newPartPriceTotal: totalNewPrice,
      newPartPriceUsd: unitPriceUsd,
      totalTrueCost,
      netSavingTHB: netSaving,
      netSavingPct,
      costProfileId: isScrap ? undefined : activeCostProfile.id,
      costProfileName: isScrap ? undefined : activeCostProfile.name,
      costOverrides: isScrap ? undefined : (hasJobCostOverrides ? costOverrides : undefined),
      costBreakdownSnapshot: isScrap ? undefined : liveCostResult,
      replacementCostThb: isScrap ? scrapValuation.replacementCostThb : undefined,
      prematureScrapLossThb: isScrap ? scrapValuation.prematureScrapLossThb : undefined,
      scrapClassification: isScrap ? scrapValuation.scrapClassification : undefined,
      remainingLifePctBeforeScrap: isScrap ? scrapValuation.remainingLifePctBeforeScrap : undefined,
      isScrapped: isScrap,
      status: isScrap ? 'SCRAP' : 'PENDING',
      shotLifeMillion: selectedPartCostMaster.shotLifeMillion,
      supplier: selectedPartCostMaster.supplier,
      ...(isEmergency && !isScrap ? { preemptActiveJob } : {})
    } as any);

    if (isEmergency && !isScrap) {
      regrindService.markTicketAsEmergency(createdTicket.id, {
        preemptActiveJob,
        shiftHours,
        reason: remarks || (isEnglish ? 'Urgent Queue #1' : 'งานด่วนแทรกคิว #1')
      });
    }

    if (isScrap) {
      const scr = regrindService.scrapItem(createdTicket.id, isUnderMinLength ? 'OUT_OF_TOLERANCE' : resolvedDefectReason, scrapReasonCalculated, technician);
      regrindService.incrementDailyMatrixCount(
        year,
        month,
        'DEFECT_SCRAP',
        partName,
        day,
        resolvedQty
      );
      onSaved(
        isEnglish
          ? `❌ Scrapped ${createdTicket.jobCode} (${partName}) · ${scr.prNumber} · Replacement: ฿${scrapValuation.replacementCostThb.toLocaleString()} (Net Saving ฿0)`
          : `❌ บันทึกคัดทิ้ง ${createdTicket.jobCode} (${partName}) · ออกใบขอซื้อ ${scr.prNumber} · งบซื้อทดแทน ฿${scrapValuation.replacementCostThb.toLocaleString()} (ไม่คิดค่าเจียร)`,
        createdTicket
      );
    } else if (isStartImmediate) {
      // Start Grinding Immediately upon creation (startGrinding calls syncTicketToMasterLogs)
      regrindService.startGrinding(createdTicket.id, technician, { etaMinutes: 30 });
      regrindService.incrementDailyMatrixCount(
        year,
        month,
        matrixCategory === 'DEFECT_SCRAP' ? 'DEFECT_SCRAP' : 'REPAIR',
        partName,
        day,
        resolvedQty
      );
      const latest = regrindService.getQueueTickets().find(t => t.id === createdTicket.id);
      onSaved(
        isEnglish
          ? `⚡ Created & started grinding ${createdTicket.jobCode} (${partName}) — Status: Grinding`
          : `⚡ บันทึกและเริ่มเจียร ${createdTicket.jobCode} (${partName}) ทันทีเรียบร้อยแล้ว (สถานะ: กำลังเจียร)`,
        latest || createdTicket
      );
    } else {
      regrindService.incrementDailyMatrixCount(
        year,
        month,
        matrixCategory === 'DEFECT_SCRAP' ? 'DEFECT_SCRAP' : 'REPAIR',
        partName,
        day,
        resolvedQty
      );
      onSaved(
        isEmergency
          ? (isEnglish
              ? `🚨 Urgent ticket ${createdTicket.jobCode} (${partName}) inserted at Queue #1`
              : `🚨 บันทึกงานด่วน ${createdTicket.jobCode} (${partName}) แทรกคิว #1 เรียบร้อย`)
          : (isEnglish
              ? `✅ Queued regrind ticket ${createdTicket.jobCode} (${partName})`
              : `✅ บันทึกงานเจียร ${createdTicket.jobCode} (${partName}) เรียบร้อย`),
        createdTicket
      );
    }

    onClose();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    executeSubmit(executionMode);
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-2 sm:p-4 overflow-hidden"
      onClick={e => e.stopPropagation()}
    >
      <div
        className={`bg-[#0b101b] border-2 ${
          isEmergency ? 'border-rose-500/70 shadow-[0_0_50px_rgba(244,63,94,0.3)]' : 'border-cyan-500/50 shadow-[0_0_50px_rgba(6,182,212,0.15)]'
        } rounded-2xl sm:rounded-3xl max-w-5xl w-full max-h-[98vh] flex flex-col overflow-hidden text-slate-200 shadow-2xl animate-scaleIn`}
        onClick={e => e.stopPropagation()}
      >
        {/* Sleek Header (Fixed Top - Compact) */}
        <div
          className={`shrink-0 px-3.5 sm:px-5 py-2 sm:py-2.5 border-b flex items-center justify-between gap-3 ${
            isEmergency
              ? 'bg-gradient-to-r from-rose-950/70 via-slate-900 to-slate-900 border-rose-500/30'
              : 'bg-gradient-to-r from-cyan-950/60 via-slate-900 to-slate-900 border-cyan-500/20'
          }`}
        >
          <div className="flex items-center gap-2.5">
            <div
              className={`p-1.5 rounded-xl border ${
                isEmergency
                  ? 'bg-rose-500/20 text-rose-400 border-rose-500/40 shadow-[0_0_15px_rgba(244,63,94,0.3)]'
                  : 'bg-cyan-500/20 text-cyan-400 border-cyan-500/40 shadow-[0_0_15px_rgba(6,182,212,0.2)]'
              }`}
            >
              {isEmergency ? <Flame className="w-4 h-4 sm:w-5 sm:h-5 animate-pulse" /> : <Wrench className="w-4 h-4 sm:w-5 sm:h-5" />}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-xs sm:text-sm font-black text-white">
                  {existingTicket
                    ? (isEnglish ? `Edit Regrind Ticket (${existingTicket.jobCode})` : `แก้ไขใบงานเจียร (${existingTicket.jobCode})`)
                    : (isEnglish ? 'Create Regrind Job & Queue Entry' : 'บันทึกงานเจียระไน & จัดคิวชิ้นงาน')}
                </h3>
                <span
                  className={`text-[10px] sm:text-[11px] px-2 py-0.2 rounded-full font-bold ${
                    isEmergency
                      ? 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                      : 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                  }`}
                >
                  {isEmergency
                    ? (isEnglish ? '🚨 Urgent #1' : '🚨 คิวด่วน #1')
                    : (isEnglish ? '🟢 Normal Queue' : '🟢 คิวปกติ')}
                </span>
                <span className="text-[10px] sm:text-[11px] px-1.5 py-0.2 rounded bg-slate-800 text-slate-300 font-mono font-bold border border-white/10">
                  {lineId ? `LINE ${lineId}` : isEnglish ? 'LINE —' : 'รอเลือกไลน์'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span
              className={`text-[11px] font-mono tabular-nums font-bold whitespace-nowrap ${
                isBeforeGrindExceedsNewSpec
                  ? 'text-rose-300'
                  : effectiveFilledRequiredCount === effectiveTotalRequiredCount
                  ? 'text-emerald-300'
                  : 'text-amber-300'
              }`}
            >
              {isEnglish
                ? `${effectiveFilledRequiredCount}/${effectiveTotalRequiredCount} done`
                : `ครบ ${effectiveFilledRequiredCount}/${effectiveTotalRequiredCount}`}
            </span>

            <button
              type="button"
              onClick={() => setShowQuickGuide(prev => !prev)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold flex items-center gap-1 cursor-pointer transition-colors border whitespace-nowrap shrink-0 ${
                showQuickGuide
                  ? 'bg-cyan-400 text-slate-950 border-cyan-300'
                  : 'bg-slate-800/90 hover:bg-slate-700 text-cyan-300 border-cyan-500/35'
              }`}
              title={isEnglish ? 'Entry Guide' : 'คำแนะนำการลงข้อมูล'}
            >
              <HelpCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{isEnglish ? 'Guide' : 'คู่มือ'}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1 text-slate-400 hover:text-white rounded-lg hover:bg-white/10 transition-colors cursor-pointer shrink-0"
              title={isEnglish ? 'Close' : 'ปิด'}
            >
              <X className="w-4 h-4 sm:w-5 sm:h-5" />
            </button>
          </div>
        </div>

        {/* Collapsible Live Quick Guide Banner (Non-destructive to entered form inputs) */}
        {showQuickGuide && (
          <div className="shrink-0 px-3.5 sm:px-5 py-2.5 bg-slate-950 border-b border-cyan-500/30 text-xs space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 font-bold text-cyan-300">
                <BookOpen className="w-4 h-4 shrink-0" />
                <span>
                  {isEnglish
                    ? `Live Entry Checkpoints${partName ? ` for ${partName}` : ''}${lineId ? ` (LINE ${lineId})` : ''}`
                    : `เช็กลิสต์ลงข้อมูลไม่ให้ผิดพลาด${partName ? `สำหรับ ${partName}` : ''}${lineId ? ` (LINE ${lineId})` : ''}`}
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {onOpenFullGuide && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowQuickGuide(false);
                      onClose();
                      onOpenFullGuide();
                    }}
                    className="px-2.5 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-500/40 text-[11px] font-bold cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {isEnglish ? 'Open Full User Guide →' : 'เปิดหน้าคู่มือฉบับเต็ม →'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowQuickGuide(false)}
                  className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0"
                >
                  {isEnglish ? 'Hide' : 'ซ่อน'}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[11px]">
              <div className="p-2 rounded-lg bg-[#0b101b] border border-white/10 space-y-0.5">
                <div className="font-bold text-amber-300">
                  {isEnglish ? '1. Grind Depth ≠ Final Height' : '1. อย่าใส่ความสูงหลังเจียรในช่อง "จะเจียรลง"'}
                </div>
                <p className="text-slate-300 font-mono tabular-nums">
                  {isNonRegrindablePart
                    ? (isEnglish
                        ? 'This part is Non-Regrindable (Dispose after 1 use) → use 🗑️ Scrap.'
                        : 'พาร์ทนี้ห้ามเจียรซ้ำ (Dispose after 1 use) → กด "🗑️ คัดทิ้ง" เท่านั้น')
                    : (isEnglish
                        ? `Enter removal only (Std ${stdGrindMin.toFixed(2)}–${stdGrindMax.toFixed(2)} mm). Min Spec: ${minAllowedLengthMm.toFixed(2)} mm.`
                        : `กรอกเฉพาะระยะปาดออก (Std ${stdGrindMin.toFixed(2)}–${stdGrindMax.toFixed(2)} mm) · ห้ามต่ำกว่า ${minAllowedLengthMm.toFixed(2)} mm`)}
                </p>
              </div>

              <div className="p-2 rounded-lg bg-[#0b101b] border border-white/10 space-y-0.5">
                <div className="font-bold text-cyan-300">
                  {isEnglish ? '2. Select Line First & Check Unit' : '2. เลือกลายน์ก่อน & เช็กหน่วย นาที/ชม.'}
                </div>
                <p className="text-slate-300">
                  {isEnglish
                    ? 'Confirm Line (E1–E5) and Qty before picking the part; switch Min/Hr before typing labor time.'
                    : 'ตรวจสอบไลน์ (E1–E5) และจำนวนชิ้นจริงก่อนเลือกพาร์ท และกดสลับ นาที/ชม. ให้ตรงก่อนพิมพ์เวลา'}
                </p>
              </div>

              <div className="p-2 rounded-lg bg-[#0b101b] border border-white/10 space-y-0.5">
                <div className="font-bold text-emerald-300">
                  {isEnglish ? '3. Queue vs Start vs Scrap' : '3. เลือกปุ่มบันทึกให้ตรงหน้างาน'}
                </div>
                <p className="text-slate-300">
                  {isEnglish
                    ? 'Add to Queue = schedule later · Start Now = on grinder now · Scrap = below Scrap Limit.'
                    : 'ลงคิวรอ = วางแผนคิว · เริ่มเจียรทันที = กำลังเจียรบนเครื่อง · คัดทิ้ง = ต่ำกว่า Min Spec'}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Scrollable Form Body (Compact Fit) */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-2.5 sm:p-3.5 pb-3 space-y-2.5 custom-scrollbar text-xs">

          {/* Inline Validation Alert Banner (replaces browser alert) */}
          {validationErrors.length > 0 && (
            <div className="px-3 py-2 rounded-xl bg-rose-950/80 border border-rose-500/70 text-rose-100 text-xs flex items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold">
                    {isEnglish
                      ? 'Please fill in all required soft-gray fields before saving:'
                      : 'กรุณากรอกช่องบังคับที่ยังเป็นสีเทาจางให้ครบก่อนบันทึก:'}
                  </div>
                  <div className="text-[11px] text-rose-200 mt-0.5">
                    {validationErrors.join(' · ')}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setValidationErrors([])}
                className="p-0.5 text-rose-300 hover:text-white cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Main Grid Wrapper: 2 Columns for Desktop */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-2.5 items-start">
            
            {/* LEFT COLUMN: Inputs (7/12 cols) */}
            <div className="lg:col-span-7 flex flex-col justify-start space-y-2">
              
              {/* Mode Switcher */}
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-950/60 rounded-xl border border-white/10 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsEmergency(false)}
                  className={`py-1 rounded-lg font-black text-[11px] flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                    !isEmergency
                      ? 'bg-gradient-to-r from-cyan-500 to-cyan-400 text-slate-950 shadow-md'
                      : 'text-slate-300 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{isEnglish ? 'Normal Queue' : 'คิวปกติ'}</span>
                </button>
 
                <button
                  type="button"
                  onClick={() => setIsEmergency(true)}
                  className={`py-1.5 rounded-lg font-black text-xs flex items-center justify-center gap-1.5 cursor-pointer transition-all ${
                    isEmergency
                      ? 'bg-gradient-to-r from-rose-600 to-rose-500 text-white shadow-md'
                      : 'text-slate-300 hover:text-rose-300 hover:bg-white/5'
                  }`}
                >
                  <Zap className="w-3.5 h-3.5 shrink-0" />
                  <span>{isEnglish ? 'Urgent #1' : 'คิวด่วน #1'}</span>
                </button>
              </div>

              {/* Same-day existing queues preview (if any) */}
              {dayExistingTickets.length > 0 && !existingTicket && (
                <div className="p-2 rounded-xl bg-slate-950/80 border border-white/10 space-y-1 text-xs shrink-0">
                  <span className="text-slate-300 font-bold block flex items-center gap-1.5">
                    <CalendarIcon className="w-3.5 h-3.5 text-cyan-400" />
                    {isEnglish
                      ? `Scheduled on ${scheduledDate} (${dayExistingTickets.length} jobs):`
                      : `คิววันที่ ${scheduledDate} (${dayExistingTickets.length} คิว):`}
                  </span>
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {dayExistingTickets.map((t, idx) => (
                      <button
                        key={`${t.id}-${idx}`}
                        type="button"
                        onClick={() => onSelectExistingTicket?.(t)}
                        className="px-2 py-0.5 bg-slate-900 border border-white/15 text-slate-200 hover:border-cyan-400 text-xs font-mono font-bold cursor-pointer transition-colors rounded"
                      >
                        #{t.queueOrder ?? idx + 1} {t.partName} ({t.lineId})
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Date, Line, Die, and Quantity combined in a high-visibility 4-column grid */}
              <div className="p-2.5 rounded-xl bg-slate-950/90 border border-white/15 space-y-2 shrink-0">
                <div className="grid grid-cols-4 gap-2">
                  <div className="col-span-1">
                    <label className="block text-slate-100 font-extrabold mb-1 text-[11px] sm:text-xs">
                      {isEnglish ? '📅 Date' : '📅 วันที่'} <span className="text-rose-400">*</span>
                    </label>
                    <input
                      type="date"
                      min="2025-01-01"
                      value={scheduledDate || ''}
                      onChange={e => {
                        setScheduledDate(e.target.value);
                        setValidationErrors([]);
                      }}
                      className={`w-full px-2 py-1.5 border-2 rounded-lg font-mono font-bold text-xs sm:text-[13px] focus:outline-none transition-colors ${
                        isBefore2025
                          ? 'bg-rose-500/15 border-rose-500 text-rose-200'
                          : isDateFilled
                          ? FILLED_FIELD_CLS
                          : UNFILLED_FIELD_CLS
                      }`}
                      required
                    />
                  </div>

                  <div className="col-span-1">
                    <label className="block text-slate-100 font-extrabold mb-1 text-[11px] sm:text-xs">
                      {isEnglish ? '🏭 Line' : '🏭 ไลน์'} <span className="text-rose-400">*</span>
                    </label>
                    <select
                      value={lineId}
                      onChange={e => handleLineChange(e.target.value as ProductionLineId | '')}
                      className={`w-full px-2 py-1.5 border-2 rounded-lg font-black text-xs sm:text-[13px] focus:outline-none cursor-pointer transition-colors ${
                        isLineFilled ? FILLED_FIELD_CLS : UNFILLED_FIELD_CLS
                      }`}
                    >
                      <option value="" className="bg-slate-900 text-slate-300">
                        {isEnglish ? '-- Select Line --' : '-- เลือกไลน์ --'}
                      </option>
                      {LINES_LIST.map(l => (
                        <option key={l} value={l} className="bg-slate-900 text-white">
                          LINE {l}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="col-span-1">
                    <label className="block text-slate-400 font-bold mb-1 text-[11px] sm:text-xs">
                      {isEnglish ? '🔧 Die Code' : '🔧 แม่พิมพ์'}
                    </label>
                    <input
                      type="text"
                      value={dieCode ? dieCode.replace(/^'+/, '') : '—'}
                      readOnly
                      className="w-full px-2.5 py-1.5 bg-slate-900/75 border border-white/10 rounded-lg text-slate-300 font-mono tabular-nums text-xs sm:text-[13px] font-bold"
                    />
                  </div>

                  <div className="col-span-1">
                    <label className="block text-slate-100 font-extrabold mb-1 text-[11px] sm:text-xs">
                      {isEnglish ? '🔢 Qty (Pcs)' : '🔢 จำนวน'} <span className="text-rose-400">*</span>
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={quantityInput}
                      placeholder={isEnglish ? 'Enter qty' : 'ระบุจำนวน'}
                      onChange={e => {
                        setQuantityInput(e.target.value);
                        setValidationErrors([]);
                      }}
                      className={`w-full px-2 py-1.5 border-2 rounded-lg font-mono font-black text-xs sm:text-[13px] text-center focus:outline-none transition-colors ${
                        isQtyFilled ? FILLED_FIELD_CLS : UNFILLED_FIELD_CLS
                      }`}
                    />
                  </div>
                </div>

                {/* Line-Filtered Part Combobox */}
                <div className="pt-0.5">
                  <LineFilteredPartCombobox
                    lineId={lineId}
                    selectedPartCode={partCode}
                    selectedPartName={partName}
                    standards={standards}
                    label={isEnglish ? 'Select Die Tooling Part (Part Name & Line)' : 'เลือกชื่อรายการชิ้นงาน / อะไหล่ทูลลิ่ง'}
                    accentColor={isEmergency ? 'rose' : 'cyan'}
                    allowEmptySelection={!existingTicket}
                    fieldState={isPartSelected ? 'filled' : 'unfilled'}
                    onSelectPart={item => applySelectedPartSpecs(item, lineId)}
                  />
                </div>

                {/* Compact Non-Duplicated Part Master Reference Strip */}
                <div className="mt-2 px-3 py-2 rounded-xl bg-slate-900/60 border border-white/10 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div className="min-w-0">
                    <span className="text-[10.5px] text-slate-400 block">
                      {isEnglish ? 'Installed' : 'ติดตั้งบนไลน์'}
                    </span>
                    <strong className="font-mono tabular-nums text-cyan-300 font-bold block mt-0.5">
                      {isPartSelected && selectedPartCostMaster.installedQtyOnLine > 0
                        ? `${selectedPartCostMaster.installedQtyOnLine} ${isEnglish ? 'pcs' : 'ชิ้น'}`
                        : '—'}
                    </strong>
                  </div>

                  <div className="min-w-0">
                    <span className="text-[10.5px] text-slate-400 block">
                      {isEnglish ? 'New Unit Price' : 'ราคาซื้อใหม่'}
                    </span>
                    {!isPartSelected ? (
                      <strong className="font-mono tabular-nums text-slate-400 font-bold block mt-0.5">—</strong>
                    ) : selectedPartCostMaster.newPurchasePrice > 0 || selectedPartCostMaster.purchasePriceUsd > 0 ? (
                      <strong className="font-mono tabular-nums text-emerald-300 font-bold block mt-0.5 whitespace-nowrap">
                        ฿{selectedPartCostMaster.newPurchasePrice.toLocaleString()}
                        {selectedPartCostMaster.purchasePriceUsd > 0 && (
                          <span className="text-sky-300 font-normal text-[10.5px] ml-1">
                            (${selectedPartCostMaster.purchasePriceUsd.toLocaleString(undefined, { minimumFractionDigits: 0, maximumFractionDigits: 2 })})
                          </span>
                        )}
                      </strong>
                    ) : (
                      <strong className="text-[11px] text-amber-300 font-bold block mt-0.5">
                        {isEnglish ? 'Unset' : 'ยังไม่ระบุ'}
                      </strong>
                    )}
                  </div>

                  <div className="min-w-0">
                    <span className="text-[10.5px] text-slate-400 block">Shot Life</span>
                    <strong className="font-mono tabular-nums text-slate-200 font-bold block mt-0.5">
                      {isPartSelected ? formatMillionShotsLabel(selectedPartCostMaster.shotLifeMillion) : '—'}
                    </strong>
                  </div>

                  <div className="min-w-0">
                    <span className="text-[10.5px] text-slate-400 block">
                      {isEnglish ? 'Maker' : 'ผู้ผลิต'}
                    </span>
                    <strong
                      className="text-slate-200 font-bold block mt-0.5 truncate"
                      title={isPartSelected ? selectedPartCostMaster.supplier : undefined}
                    >
                      {isPartSelected ? (selectedPartCostMaster.supplier || '—') : '—'}
                    </strong>
                  </div>
                </div>
              </div>

              {/* Historical Past Date Info Indicator */}
              {isHistoricalPastDate && (
                <div className="p-2 rounded-xl bg-amber-950/80 border border-amber-500/60 text-amber-200 text-xs flex items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <CalendarIcon className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>
                      {isEnglish
                        ? `📅 Backdated Historical Entry (${scheduledDate})`
                        : `📅 ลงบันทึกข้อมูลย้อนหลัง (Historical Record) วันที่ ${scheduledDate}`}
                    </span>
                  </div>
                  <span className="px-2 py-0.5 rounded-lg bg-amber-500/20 border border-amber-500/40 text-xs font-bold text-amber-300 font-mono">
                    {isEnglish ? 'Since Jan 2025 OK' : 'ย้อนหลัง Jan 2025 OK'}
                  </span>
                </div>
              )}

              {/* Alert if date is before Jan 2025 */}
              {isBefore2025 && (
                <div className="p-2 rounded-xl bg-rose-950/85 border border-rose-500/70 text-rose-200 text-xs flex items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                    <span>
                      {isEnglish
                        ? 'Dates prior to Jan 2025 are not allowed'
                        : 'ไม่อนุญาตให้ลงวันที่ย้อนหลังเกิน Jan 2025'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setScheduledDate('2025-01-01')}
                    className="px-2.5 py-1 rounded-lg bg-rose-500/30 hover:bg-rose-500/50 text-rose-100 font-bold text-xs shrink-0 cursor-pointer"
                  >
                    {isEnglish ? 'Set to 2025-01-01' : 'ปรับเป็น 2025-01-01'}
                  </button>
                </div>
              )}

              {/* SECTION 3: ⚠️ DEFECT REASONS (Required) */}
              <div
                className={`p-2 sm:p-2.5 rounded-xl border-2 shrink-0 transition-colors ${
                  isDefectReasonFilled
                    ? 'bg-emerald-400/14 border-emerald-400/55'
                    : 'bg-slate-500/22 border-slate-400/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <label className="text-slate-100 font-extrabold text-xs flex items-center gap-1.5">
                    <span>⚠️</span>
                    <span>
                      {isEnglish
                        ? 'Regrind & Defect Reason'
                        : 'สาเหตุการส่งเจียร / สภาพปัญหา'}
                    </span>
                    <span className="text-rose-400">*</span>
                  </label>
                  <span
                    className={`text-[10.5px] font-bold ${
                      isDefectReasonFilled ? 'text-emerald-300' : 'text-slate-300'
                    }`}
                  >
                    {isDefectReasonFilled
                      ? isEnglish
                        ? 'Selected'
                        : 'เลือกแล้ว'
                      : isEnglish
                      ? 'Pick 1 reason'
                      : 'กรุณาเลือก 1 สาเหตุ'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {DEFECT_REASONS_LIST.map(item => {
                    const isSelected = defectReason === item.code;
                    const displayLabel = isEnglish ? item.labelEn : item.labelTh;
                    const displayDesc = isEnglish ? item.descEn : item.descTh;
                    return (
                      <button
                        key={item.code}
                        type="button"
                        onClick={() => {
                          setDefectReason(item.code);
                          setValidationErrors([]);
                        }}
                        className={`py-1.5 px-2 border rounded-xl flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                          isSelected
                            ? 'bg-emerald-400/25 border-emerald-300 text-emerald-100 shadow-sm ring-1 ring-emerald-400/50 font-black'
                            : isDefectReasonFilled
                            ? 'bg-slate-900/70 border-white/10 text-slate-300 hover:border-slate-400 hover:text-white font-bold'
                            : 'bg-slate-600/30 border-slate-400/40 text-slate-100 hover:bg-slate-500/35 hover:border-slate-300/70 font-bold'
                        }`}
                        title={displayDesc}
                      >
                        <span className="text-sm shrink-0">{item.icon}</span>
                        <span className="text-[11px] font-bold leading-tight whitespace-nowrap">
                          {displayLabel}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Free-form Custom Defect Reason / Additional Info Field */}
                <div className="mt-1.5">
                  <input
                    type="text"
                    value={customDefectReason}
                    onChange={e => setCustomDefectReason(e.target.value)}
                    placeholder={isEnglish ? 'Additional defect details (optional)...' : 'รายละเอียดอาการเพิ่มเติม (ถ้ามี)...'}
                    className="w-full px-2.5 py-1.5 bg-slate-900/80 border border-white/10 hover:border-slate-500 focus:border-cyan-400 rounded-lg text-white font-semibold text-xs placeholder-slate-500 focus:outline-none transition-colors"
                  />
                </div>
              </div>

              {/* SECTION 4: Remarks */}
              <div className="p-2 sm:p-2.5 rounded-xl bg-slate-950/85 border border-white/10 space-y-1.5 shrink-0">
                <label className="block text-slate-300 font-bold text-xs leading-tight">
                  {isEnglish ? 'Remarks / Work Notes' : 'หมายเหตุเพิ่มเติม'}
                </label>
                <input
                  type="text"
                  value={remarks || ''}
                  onChange={e => setRemarks(e.target.value)}
                  placeholder={isEnglish ? 'Enter work notes or select a quick preset below...' : 'พิมพ์บันทึกหมายเหตุ / รายละเอียดงานเพิ่มเติม (กรอกอิสระหรือกดเลือกข้อความด่วนด้านล่าง)...'}
                  className="w-full px-2.5 py-1 bg-slate-900/80 border border-white/10 hover:border-slate-500 focus:border-cyan-400 rounded-lg text-white font-semibold text-xs placeholder-slate-500 focus:outline-none transition-all"
                />
                <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                  {remarksPresets.map((preset, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() => setRemarks(preset)}
                      className={`px-2 py-0.5 rounded-md text-[10px] sm:text-[11px] font-bold border cursor-pointer transition-all ${
                        remarks === preset
                          ? 'bg-cyan-500 text-slate-950 border-cyan-400 font-black shadow-sm'
                          : 'bg-slate-900/80 border-white/10 text-slate-300 hover:text-white hover:bg-slate-800'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

            </div>

            {/* RIGHT COLUMN: Calculations & Remaining Data (5/12 cols) */}
            <div className="lg:col-span-5 flex flex-col justify-start space-y-2">
              
              {/* SECTION 2: 📐 COMPLETE SPEC & REGRIND BREAKDOWN CALCULATOR */}
              <div className="p-2.5 sm:p-3 rounded-2xl bg-slate-950/90 border border-white/15 space-y-2">
                <div className="flex items-center justify-between flex-wrap gap-1 border-b border-white/10 pb-1.5">
                  <div className="flex items-center gap-1.5">
                    <span className="text-cyan-300 font-black text-sm">📐</span>
                    <h4 className="font-black text-white text-xs sm:text-sm leading-none">
                      {isEnglish ? 'Dimension & Grind Removal Spec' : 'การคำนวณสเปคมิติ & ระยะเจียร'}
                    </h4>
                  </div>

                  <div className="flex items-center gap-1 font-mono text-xs">
                    <span className="text-slate-300 font-bold">{isEnglish ? 'Scrap Limit:' : 'Min Spec:'}</span>
                    <span className="px-2 py-0.5 rounded-md bg-slate-900 text-amber-300 font-black border border-amber-500/35 tabular-nums">
                      {isPartSelected ? `${minAllowedLengthMm.toFixed(2)} mm` : '—'}
                    </span>
                  </div>
                </div>

                {/* 4 Interactive Spec Flow Cards */}
                <div className="grid grid-cols-2 gap-2">
                  {/* Card 1: New Spec (Read-Only) */}
                  <div className="p-2.5 rounded-xl bg-slate-950 border border-white/10 flex flex-col justify-between">
                    <span className="text-[11px] font-bold text-slate-400 flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-slate-500 inline-block" />
                      {isEnglish ? '1. New Spec L₀' : '1. สเปคงานใหม่'}
                    </span>
                    <div className="mt-1 flex items-baseline justify-between px-2.5 py-1 rounded-lg bg-slate-900/75 border border-white/10">
                      <span className="text-sm sm:text-base font-black text-slate-300 font-mono tabular-nums">
                        {isPartSelected ? nominalLengthMm.toFixed(2) : '—'}
                      </span>
                      <span className="text-[10px] font-bold text-slate-500 font-mono">mm</span>
                    </div>
                  </div>

                  {/* Card 2: Before Grind (Required) */}
                  <div
                    className={`p-2.5 rounded-xl border-2 flex flex-col justify-between transition-colors ${
                      isBeforeGrindExceedsNewSpec
                        ? 'bg-rose-500/15 border-rose-500/80 text-white shadow-[inset_0_0_12px_rgba(244,63,94,0.12)]'
                        : isBeforeGrindFilled
                        ? FILLED_FIELD_CLS
                        : UNFILLED_FIELD_CLS
                    }`}
                  >
                    <label className="text-[11px] font-bold text-slate-100 flex items-center gap-1">
                      <span
                        className={`w-2 h-2 rounded-full ${
                          isBeforeGrindExceedsNewSpec
                            ? 'bg-rose-400'
                            : isBeforeGrindFilled
                            ? 'bg-emerald-400'
                            : 'bg-slate-400'
                        } inline-block`}
                      />
                      {isEnglish ? '2. Before Grind (mm)' : '2. ก่อนเจียร (mm)'}
                      <span className="text-rose-400">*</span>
                    </label>
                    <div className="mt-1">
                      <input
                        type="number"
                        step="0.01"
                        value={previousLengthMm === 0 ? '' : previousLengthMm}
                        placeholder="0.00"
                        onFocus={e => e.target.select()}
                        onChange={e => handlePrevLengthChange(e.target.value)}
                        aria-invalid={isBeforeGrindExceedsNewSpec}
                        className={`w-full px-2.5 py-1 border rounded-lg font-mono text-sm sm:text-base font-black focus:outline-none text-center transition-colors ${
                          isBeforeGrindExceedsNewSpec
                            ? 'bg-rose-500/20 border-rose-400 text-rose-100 focus:border-rose-300'
                            : isBeforeGrindFilled
                            ? 'bg-emerald-500/15 border-emerald-400/50 text-white focus:border-emerald-300'
                            : 'bg-slate-600/30 border-slate-400/45 text-white placeholder-slate-300/75 focus:border-cyan-400'
                        }`}
                      />
                    </div>
                    {isBeforeGrindExceedsNewSpec && (
                      <div className="mt-1 text-[10px] font-bold text-rose-300 leading-tight flex items-center gap-1">
                        <AlertTriangle className="w-3 h-3 shrink-0" />
                        <span>
                          {isEnglish
                            ? `Exceeds New Spec (≤ ${nominalLengthMm.toFixed(2)} mm)`
                            : `เกินสเปคงานใหม่ (≤ ${nominalLengthMm.toFixed(2)} mm)`}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Card 3: Grind Depth (Required) */}
                  <div
                    className={`p-2.5 rounded-xl border-2 flex flex-col justify-between transition-colors ${
                      isGrindDepthOutOfRange
                        ? 'bg-amber-400/18 border-amber-400/80 text-white'
                        : isGrindDepthFilled
                        ? FILLED_FIELD_CLS
                        : UNFILLED_FIELD_CLS
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <label className="text-[11px] font-bold text-slate-100 flex items-center gap-1">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            isGrindDepthOutOfRange
                              ? 'bg-amber-400'
                              : isGrindDepthFilled
                              ? 'bg-emerald-400'
                              : 'bg-slate-400'
                          } inline-block`}
                        />
                        {isEnglish ? '3. Grind Depth (mm)' : '3. จะเจียรลง (mm)'}
                        {!isNonRegrindablePart && <span className="text-rose-400">*</span>}
                      </label>
                      {!isNonRegrindablePart && stdGrindMin > 0 && (
                        <span className="text-[9.5px] font-mono text-cyan-300/90 font-bold">
                          Std: {Math.abs(stdGrindMin - stdGrindMax) > 1e-4 ? `${stdGrindMin.toFixed(2)}-${stdGrindMax.toFixed(2)}` : stdGrindMin.toFixed(2)}
                        </span>
                      )}
                    </div>
                    <div className="mt-1">
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={grindDepthInput}
                        placeholder={stdGrindMin > 0 ? stdGrindMin.toFixed(2) : '0.10'}
                        onFocus={e => e.target.select()}
                        onChange={e => handleGrindDepthChange(e.target.value)}
                        className={`w-full px-2.5 py-1 border rounded-lg font-mono text-sm sm:text-base font-black text-center focus:outline-none transition-colors ${
                          isGrindDepthOutOfRange
                            ? 'bg-amber-500/20 border-amber-400 text-amber-200'
                            : isGrindDepthFilled
                            ? 'bg-emerald-500/15 border-emerald-400/50 text-white focus:border-emerald-300'
                            : 'bg-slate-600/30 border-slate-400/45 text-white placeholder-slate-300/75 focus:border-cyan-400'
                        }`}
                      />
                    </div>
                  </div>

                  {/* Card 4: After Grind (Auto-calculated, Read-Only) */}
                  <div
                    className={`p-2.5 rounded-xl border flex flex-col justify-between cursor-default select-none ${
                      isUnderMinLength || isBeforeGrindExceedsNewSpec
                        ? 'border-rose-500/80 bg-rose-950/20'
                        : 'bg-slate-950 border-white/15'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-[11px] font-bold flex items-center gap-1">
                        <span
                          className={`w-2 h-2 rounded-full ${
                            isUnderMinLength || isBeforeGrindExceedsNewSpec ? 'bg-rose-400' : 'bg-cyan-400'
                          } inline-block`}
                        />
                        <span className={isUnderMinLength || isBeforeGrindExceedsNewSpec ? 'text-rose-300' : 'text-slate-300'}>
                          {isEnglish ? '4. After Grind (mm)' : '4. หลังเจียร (mm)'}
                        </span>
                      </span>
                      <span
                        className="inline-flex items-center gap-0.5 text-[9.5px] font-mono font-bold text-slate-400 whitespace-nowrap shrink-0"
                        title={isEnglish ? 'Auto-calculated from Before Grind - Grind Depth' : 'คำนวณอัตโนมัติจาก ก่อนเจียร - ระยะเจียรลง'}
                      >
                        <Lock className="w-2.5 h-2.5" />
                        {isEnglish ? 'Auto' : 'คำนวณอัตโนมัติ'}
                      </span>
                    </div>
                    <div
                      aria-readonly="true"
                      className={`mt-1 flex items-baseline justify-between px-2.5 py-1 rounded-lg border ${
                        isUnderMinLength || isBeforeGrindExceedsNewSpec
                          ? 'bg-rose-950/40 border-rose-500/70'
                          : 'bg-slate-900/75 border-white/10'
                      }`}
                    >
                      <span
                        className={`text-sm sm:text-base font-black font-mono tabular-nums ${
                          isUnderMinLength || isBeforeGrindExceedsNewSpec ? 'text-rose-300' : 'text-cyan-300'
                        }`}
                      >
                        {isPartSelected ? resultLengthMm.toFixed(2) : '—'}
                      </span>
                      <span
                        className={`text-[10px] font-bold font-mono ${
                          isUnderMinLength || isBeforeGrindExceedsNewSpec ? 'text-rose-400/80' : 'text-slate-500'
                        }`}
                      >
                        {isBeforeGrindExceedsNewSpec ? (isEnglish ? 'invalid' : 'เกินสเปค') : 'mm'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Cycle Count & Remaining Grinds Summary Bar */}
                <div className="p-2.5 rounded-xl bg-slate-950/95 border border-white/15 flex flex-col gap-1.5 text-xs">
                  <div className="flex items-center justify-between flex-wrap gap-1.5">
                    <div className="flex items-center gap-1.5">
                      <span className="text-slate-300 font-bold">{isEnglish ? 'Cycle:' : 'รอบเจียร:'}</span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={0}
                          max={20}
                          value={regrindCountBefore}
                          onFocus={e => e.target.select()}
                          onChange={e => {
                            const cleaned = e.target.value.replace(/^0+([1-9])/, '$1');
                            setRegrindCountBefore(Math.max(0, parseInt(cleaned, 10) || 0));
                          }}
                          className="w-11 px-1.5 py-0.5 bg-slate-900 border-2 border-slate-700 rounded-lg text-white font-mono font-black text-center text-sm focus:border-cyan-400 focus:outline-none"
                        />
                        <span className="font-mono text-slate-200 text-xs">
                          &rarr; <strong className="text-cyan-300">{isEnglish ? `Cycle #${nextCycle}` : `รอบที่ ${nextCycle}`}</strong>/{maxRegrindAllowed}
                        </span>
                      </div>
                    </div>

                    {/* Remaining Grinds Calculation Badge */}
                    <div className="flex items-center gap-1 font-mono text-xs">
                      <span className={`px-2 py-0.5 rounded-md font-black ${
                        isBeforeGrindExceedsNewSpec
                          ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                          : remainingCycles > 0 && !isUnderMinLength
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                      }`}>
                        {isBeforeGrindExceedsNewSpec
                          ? (isEnglish ? 'Invalid Before Grind' : 'ค่าก่อนเจียรเกินสเปค')
                          : (
                            <>
                              {isEnglish ? 'Remaining:' : 'เหลือเจียร:'} <strong>{remainingCycles} {isEnglish ? 'cycles' : 'ครั้ง'}</strong>
                            </>
                          )}
                      </span>
                    </div>
                  </div>

                  {/* Usable Wear Life Gauge Bar */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-300">
                      <span className="font-bold">{isEnglish ? 'Remaining Life' : 'อายุคงเหลือ'}</span>
                      <span className={`font-black ${isBeforeGrindExceedsNewSpec ? 'text-rose-400' : 'text-cyan-300'}`}>
                        {isBeforeGrindExceedsNewSpec ? '—' : `${remainingPercent.toFixed(0)}%`}
                      </span>
                    </div>
                    <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden border border-white/10">
                      <div
                        className={`h-full transition-all duration-300 ${
                          remainingPercent > 50
                            ? 'bg-emerald-400'
                            : remainingPercent > 20
                            ? 'bg-amber-400'
                            : 'bg-rose-500'
                        }`}
                        style={{ width: `${remainingPercent}%` }}
                      />
                    </div>
                  </div>
                </div>

                {hasStandardSpecDeviation && currentPartSpec && (
                  <div className="p-2 rounded-xl bg-amber-950/75 border border-amber-500/60 text-amber-200 text-[11px] flex items-center justify-between gap-2">
                    <span className="leading-tight">
                      {isEnglish
                        ? `⚠️ Ticket specs (${nominalLengthMm.toFixed(2)} → ${minAllowedLengthMm.toFixed(2)} mm, Max ${maxRegrindAllowed}) differ from Standard (${currentPartSpec.nominalLengthMm.toFixed(2)} → ${currentPartSpec.minAllowedLengthMm.toFixed(2)} mm, Max ${currentPartSpec.maxRegrindCount})`
                        : `⚠️ สเปกในใบงาน (${nominalLengthMm.toFixed(2)} → ${minAllowedLengthMm.toFixed(2)} mm, Max ${maxRegrindAllowed}) ต่างจาก Standard (${currentPartSpec.nominalLengthMm.toFixed(2)} → ${currentPartSpec.minAllowedLengthMm.toFixed(2)} mm, Max ${currentPartSpec.maxRegrindCount})`}
                    </span>
                    <button
                      type="button"
                      onClick={handleSyncToStandardSpec}
                      className="px-2 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-[10px] shrink-0 cursor-pointer"
                    >
                      {isEnglish ? 'Sync to Standard' : 'อัปเดตตาม Standard'}
                    </button>
                  </div>
                )}

                {isGrindDepthOutOfRange && (
                  <div className="p-2 rounded-xl bg-amber-950/70 border border-amber-500/60 text-amber-200 text-[11px] font-semibold flex items-center gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span className="leading-tight">
                      {isEnglish
                        ? `Grind depth ${grindDepthMm.toFixed(2)} mm is outside Standard range (${Math.abs(stdGrindMin - stdGrindMax) > 1e-4 ? `${stdGrindMin.toFixed(2)}–${stdGrindMax.toFixed(2)}` : stdGrindMin.toFixed(2)} mm/cycle)`
                        : `ระยะเจียรลง ${grindDepthMm.toFixed(2)} mm อยู่นอกเกณฑ์ Standard (${Math.abs(stdGrindMin - stdGrindMax) > 1e-4 ? `${stdGrindMin.toFixed(2)}–${stdGrindMax.toFixed(2)}` : stdGrindMin.toFixed(2)} mm/ครั้ง)`}
                    </span>
                  </div>
                )}

                {isNonRegrindablePart && (
                  <div className="p-2 rounded-xl bg-rose-950/85 border border-rose-500/70 text-rose-200 text-xs font-bold flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                    <span className="leading-tight">
                      {isEnglish
                        ? `🚫 Standard marks this part Non-Regrindable (${currentPartSpec?.disposeAfterOneUse ? 'Dispose after 1 use' : 'No Regrind'}) — Recommend "🗑️ Scrap"`
                        : `🚫 Standard ระบุไม่ให้เจียรซ้ำ (${currentPartSpec?.disposeAfterOneUse ? 'Dispose after 1 use' : 'ไม่เจียรซ้ำ'}) — แนะนำกด "🗑️ คัดทิ้ง"`}
                    </span>
                  </div>
                )}

                {(isUnderMinLength || isOverMaxCycle) && !isNonRegrindablePart && (
                  <div className="p-2 rounded-xl bg-rose-950/90 border border-rose-500/70 text-rose-200 text-xs font-bold flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                    <span className="leading-tight">
                      {isUnderMinLength
                        ? (isEnglish
                            ? `⚠️ SCRAP LIMIT: After-grind height ${resultLengthMm.toFixed(2)} mm < Min Spec ${minAllowedLengthMm.toFixed(2)} mm`
                            : `⚠️ สภาพชิ้นงาน: SCRAP (สูงหลังเจียร ${resultLengthMm.toFixed(2)} mm < สเปคขั้นต่ำ ${minAllowedLengthMm.toFixed(2)} mm)`)
                        : (isEnglish
                            ? `⚠️ Regrind cycle #${nextCycle} exceeds max limit (${maxRegrindAllowed} cycles)`
                            : `⚠️ รอบเจียรครั้งที่ ${nextCycle} เกินโควตาสูงสุด (${maxRegrindAllowed} ครั้ง)`)}
                    </span>
                  </div>
                )}
              </div>

              {/* Integrated True Cost / Scrap Valuation & Labor Time Calculator Block */}
              <div className={`p-2 sm:p-2.5 rounded-xl bg-slate-950/95 border space-y-2 shrink-0 ${
                isScrapCostMode ? 'border-rose-500/45' : 'border-white/15'
              }`}>
                
                {/* Live Equation Cost Comparison Card (Matches Queue Status Popup) */}
                <CostEquationCard
                  isEnglish={isEnglish}
                  isPartSelected={isPartSelected}
                  quantity={Math.max(1, quantity)}
                  unitNewPriceThb={selectedPartCostMaster.newPurchasePrice}
                  totalNewPriceThb={
                    isScrapCostMode
                      ? scrapValuation.replacementCostThb
                      : liveCostResult.step5TotalNewToolEquivalentCost
                  }
                  totalNewPriceUsd={
                    isScrapCostMode
                      ? scrapValuation.replacementCostUsd
                      : selectedPartCostMaster.purchasePriceUsd > 0
                      ? Number((selectedPartCostMaster.purchasePriceUsd * Math.max(1, quantity)).toFixed(2))
                      : 0
                  }
                  totalGrindCostThb={isScrapCostMode ? 0 : liveCostResult.step5GrandTotalJobCost}
                  netSavingThb={isScrapCostMode ? 0 : liveCostResult.step5NetCostSaving}
                  savingPct={isScrapCostMode ? 0 : liveCostResult.step5SavingPercentage}
                  isScrapMode={isScrapCostMode}
                  scrapClassification={scrapValuation.scrapClassification}
                  remainingLifePctBeforeScrap={scrapValuation.remainingLifePctBeforeScrap}
                  utilizedValueThb={scrapValuation.utilizedValueThb}
                  prematureScrapLossThb={scrapValuation.prematureScrapLossThb}
                />

                {/* Labor Time & Tech Input Controls */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center text-xs">
                  <div>
                    <div className="flex items-center justify-between mb-0.5">
                      <span className="text-slate-100 font-extrabold text-[11px]">
                        {isScrapCostMode
                          ? (isEnglish ? 'Grind Time (Scrap = 0)' : 'เวลาในการเจียร (คัดทิ้ง = 0)')
                          : isEnglish
                          ? (laborTimeUnit === 'MINUTES' ? 'Grinding Time (min)' : 'Labor Hours (hr)')
                          : (laborTimeUnit === 'MINUTES' ? 'เวลาในการซ่อม (นาที)' : 'เวลาในการซ่อม (ชม.)')}
                        {!isScrapCostMode && <span className="text-rose-400 ml-0.5">*</span>}
                      </span>
                      {!isScrapCostMode && (
                        <div className="flex items-center gap-1 bg-slate-900 p-0.5 rounded border border-slate-700">
                          <button
                            type="button"
                            onClick={() => {
                              setLaborTimeUnit('MINUTES');
                              if (laborHours > 0) {
                                setLaborInput(String(Math.round(laborHours * 60)));
                              }
                            }}
                            className={`px-1.5 py-0.2 rounded text-[9px] font-bold cursor-pointer ${
                              laborTimeUnit === 'MINUTES' ? 'bg-cyan-500 text-slate-950 font-black' : 'text-slate-400'
                            }`}
                          >
                            {isEnglish ? 'Min' : 'นาที'}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setLaborTimeUnit('HOURS');
                              if (laborHours > 0) {
                                setLaborInput(String(Number(laborHours.toFixed(2))));
                              }
                            }}
                            className={`px-1.5 py-0.2 rounded text-[9px] font-bold cursor-pointer ${
                              laborTimeUnit === 'HOURS' ? 'bg-cyan-500 text-slate-950 font-black' : 'text-slate-400'
                            }`}
                          >
                            {isEnglish ? 'Hr' : 'ชม.'}
                          </button>
                        </div>
                      )}
                    </div>

                    {isScrapCostMode ? (
                      <div className="px-2.5 py-1.5 rounded-lg bg-slate-900/70 border border-rose-500/30 text-[11px] font-mono font-bold text-slate-400 flex items-center justify-between">
                        <span>0.00 {isEnglish ? 'hr' : 'ชม.'}</span>
                        <span className="text-[10px] text-rose-300 font-sans">
                          {isEnglish ? 'No grinding charged' : 'ไม่คิดค่าซ่อม/เครื่อง'}
                        </span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          step={laborTimeUnit === 'MINUTES' ? '5' : '0.25'}
                          min="0"
                          value={laborInput}
                          placeholder={laborTimeUnit === 'MINUTES' ? '30' : '1.0'}
                          onChange={e => {
                            const raw = e.target.value;
                            setLaborInput(raw);
                            const val = parseFloat(raw);
                            const hrs = Number.isFinite(val) && val > 0 ? (laborTimeUnit === 'MINUTES' ? val / 60 : val) : 0;
                            setLaborHours(hrs);
                            setValidationErrors([]);
                          }}
                          className={`w-20 px-2 py-1 border-2 rounded-lg font-mono font-black text-xs text-center focus:outline-none transition-colors ${
                            isLaborFilled ? FILLED_FIELD_CLS : UNFILLED_FIELD_CLS
                          }`}
                        />
                        <span className="text-slate-300 font-mono text-[11px] font-bold">
                          {isEnglish ? (laborTimeUnit === 'MINUTES' ? 'min' : 'hr') : (laborTimeUnit === 'MINUTES' ? 'นาที' : 'ชม.')}
                        </span>
                        <span className="text-[10px] text-slate-400 font-mono ml-auto tabular-nums">
                          (= {laborHours.toFixed(2)} {isEnglish ? 'hr' : 'ชม.'})
                        </span>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="text-slate-100 font-extrabold text-[11px] block mb-0.5">
                      {isEnglish ? 'Assigned Technician' : 'ช่างผู้รับผิดชอบ'} <span className="text-rose-400">*</span>
                    </label>
                    <input
                      type="text"
                      value={technician}
                      onChange={e => {
                        setTechnician(e.target.value);
                        setValidationErrors([]);
                      }}
                      placeholder={isEnglish ? 'Enter technician name...' : 'ระบุชื่อช่าง...'}
                      className={`w-full px-2.5 py-1 border-2 rounded-lg font-bold text-xs focus:outline-none transition-colors ${
                        isTechFilled ? FILLED_FIELD_CLS : UNFILLED_FIELD_CLS
                      }`}
                      required
                    />
                  </div>
                </div>

                {/* Preset Time Buttons (Hidden when part is SCRAP / Non-regrindable) */}
                {!isScrapCostMode && (
                  <div className="pt-1 border-t border-white/10 flex items-center gap-1 flex-wrap text-xs">
                    <span className="text-[10px] text-slate-400 font-medium mr-1">{isEnglish ? 'Quick Select:' : 'เลือกด่วน:'}</span>
                    {(isEnglish
                      ? [
                          { label: '15m', hours: 0.25 },
                          { label: '30m', hours: 0.5 },
                          { label: '45m', hours: 0.75 },
                          { label: '1h', hours: 1.0 },
                          { label: '1.5h', hours: 1.5 },
                          { label: '2h', hours: 2.0 },
                        ]
                      : [
                          { label: '15 น.', hours: 0.25 },
                          { label: '30 น.', hours: 0.5 },
                          { label: '45 น.', hours: 0.75 },
                          { label: '1 ชม.', hours: 1.0 },
                          { label: '1.5 ชม.', hours: 1.5 },
                          { label: '2 ชม.', hours: 2.0 },
                        ]
                    ).map(p => {
                      const isMatch = isLaborFilled && Math.abs(laborHours - p.hours) < 0.01;
                      return (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => {
                            setLaborHours(p.hours);
                            setLaborInput(
                              laborTimeUnit === 'MINUTES'
                                ? String(Math.round(p.hours * 60))
                                : String(p.hours)
                            );
                            setValidationErrors([]);
                          }}
                          className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold cursor-pointer transition-all border ${
                            isMatch
                              ? 'bg-emerald-400 text-slate-950 border-emerald-300 font-black'
                              : 'bg-slate-800 text-slate-300 border-slate-700 hover:text-white'
                          }`}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Per-Job Cost Factor Override Strip (hidden in Scrap mode) */}
                {!isScrapCostMode && (
                  <div className="pt-1.5 border-t border-white/10 space-y-1.5 text-[10.5px] font-mono">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5">
                        <span className="text-slate-300 font-bold">
                          {isEnglish ? 'Cost Profile:' : 'โปรไฟล์ต้นทุน:'}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30 font-bold">
                          {activeCostProfile.name}
                        </span>
                        <span className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold border ${
                          hasJobCostOverrides
                            ? 'bg-purple-500/20 text-purple-300 border-purple-500/40'
                            : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                        }`}>
                          {hasJobCostOverrides
                            ? (isEnglish ? 'Custom Job Override' : 'ปรับเฉพาะใบงาน')
                            : (isEnglish ? 'Using Default' : 'ตามค่ากลาง')}
                        </span>
                      </div>

                      {hasJobCostOverrides && (
                        <button
                          type="button"
                          onClick={() => setCostOverrides({})}
                          className="text-[10px] text-amber-300 hover:text-amber-200 flex items-center gap-1 cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>{isEnglish ? 'Reset to default' : 'กลับใช้ค่ากลาง'}</span>
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                      <div>
                        <label className="text-[9.5px] text-slate-400 block mb-0.5">
                          {isEnglish ? 'OT Rate' : 'ล่วงเวลา'}
                        </label>
                        <select
                          value={costOverrides.overtimeCondition ?? activeCostProfile.overtimeCondition}
                          onChange={e => {
                            const val = e.target.value as OvertimeMultiplierType;
                            setCostOverrides(prev => ({
                              ...prev,
                              overtimeCondition: val === activeCostProfile.overtimeCondition ? undefined : val
                            }));
                          }}
                          className="w-full px-1.5 py-1 bg-slate-950 border border-purple-500/35 rounded text-[10.5px] text-purple-200 font-bold focus:outline-none cursor-pointer"
                        >
                          <option value="NORMAL">{isEnglish ? '1.0x Normal' : '1.0x ปกติ'}</option>
                          <option value="OT_1_5X">{isEnglish ? '1.5x Weekday' : '1.5x ธรรมดา'}</option>
                          <option value="OT_2_0X">{isEnglish ? '2.0x Holiday' : '2.0x หยุด'}</option>
                          <option value="OT_3_0X">{isEnglish ? '3.0x Special' : '3.0x พิเศษ'}</option>
                        </select>
                      </div>

                      <div>
                        <label className="text-[9.5px] text-slate-400 block mb-0.5">
                          {isEnglish ? 'Skill Grade' : 'ระดับช่าง'}
                        </label>
                        <select
                          value={costOverrides.skillGrade ?? activeCostProfile.skillGrade}
                          onChange={e => {
                            const val = e.target.value as TechnicianSkillGrade;
                            setCostOverrides(prev => ({
                              ...prev,
                              skillGrade: val === activeCostProfile.skillGrade ? undefined : val
                            }));
                          }}
                          className="w-full px-1.5 py-1 bg-slate-950 border border-purple-500/35 rounded text-[10.5px] text-purple-200 font-bold focus:outline-none cursor-pointer"
                        >
                          <option value="GRADE_C">Junior (+฿{activeCostProfile.skillAllowances.GRADE_C})</option>
                          <option value="GRADE_B">Standard (+฿{activeCostProfile.skillAllowances.GRADE_B})</option>
                          <option value="GRADE_A">Senior (+฿{activeCostProfile.skillAllowances.GRADE_A})</option>
                          <option value="GRADE_S">Master (+฿{activeCostProfile.skillAllowances.GRADE_S})</option>
                        </select>
                      </div>

                      <div>
                        <label className="text-[9.5px] text-slate-400 block mb-0.5">
                          {isEnglish ? 'Setup (hr)' : 'ตั้งเครื่อง (ชม.)'}
                        </label>
                        <input
                          type="number"
                          step="0.05"
                          min="0"
                          value={costOverrides.setupLaborHours ?? activeCostProfile.setupLaborHours}
                          onChange={e => {
                            const raw = parseFloat(e.target.value);
                            const val = Number.isFinite(raw) ? Math.max(0, raw) : 0;
                            setCostOverrides(prev => ({
                              ...prev,
                              setupLaborHours: Math.abs(val - activeCostProfile.setupLaborHours) < 1e-4 ? undefined : val
                            }));
                          }}
                          className="w-full px-1.5 py-1 bg-slate-950 border border-cyan-500/35 rounded text-[10.5px] text-cyan-200 font-bold focus:outline-none tabular-nums"
                        />
                      </div>

                      <div>
                        <label className="text-[9.5px] text-slate-400 block mb-0.5">
                          {isEnglish ? 'QC Time (hr)' : 'ตรวจ QC (ชม.)'}
                        </label>
                        <input
                          type="number"
                          step="0.05"
                          min="0"
                          value={costOverrides.qcInspectionHours ?? activeCostProfile.qcInspectionHours}
                          onChange={e => {
                            const raw = parseFloat(e.target.value);
                            const val = Number.isFinite(raw) ? Math.max(0, raw) : 0;
                            setCostOverrides(prev => ({
                              ...prev,
                              qcInspectionHours: Math.abs(val - activeCostProfile.qcInspectionHours) < 1e-4 ? undefined : val
                            }));
                          }}
                          className="w-full px-1.5 py-1 bg-slate-950 border border-blue-500/35 rounded text-[10.5px] text-blue-200 font-bold focus:outline-none tabular-nums"
                        />
                      </div>
                    </div>
                  </div>
                )}

                {/* Collapsible Breakdown Table (5-Step Grinding Cost OR 4-Step Scrap Valuation) */}
                <div className="pt-1 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => setShowCostBreakdown(!showCostBreakdown)}
                    className={`w-full py-1 px-2 bg-slate-900 hover:bg-slate-850 rounded-lg border text-[11px] font-mono font-bold flex items-center justify-between cursor-pointer transition-colors ${
                      isScrapCostMode
                        ? 'text-rose-300 border-rose-500/30'
                        : 'text-cyan-300 border-cyan-500/30'
                    }`}
                  >
                    <span className="flex items-center gap-1.5">
                      <Calculator className={`w-3.5 h-3.5 ${isScrapCostMode ? 'text-rose-400' : 'text-cyan-400'}`} />
                      <span>
                        {isScrapCostMode
                          ? (showCostBreakdown
                              ? (isEnglish ? 'Hide Scrap Valuation Details' : 'ซ่อนรายละเอียดมูลค่าคัดทิ้ง')
                              : (isEnglish ? 'Show Scrap Valuation Details' : 'ดูรายละเอียดมูลค่าคัดทิ้ง'))
                          : (showCostBreakdown
                              ? (isEnglish ? 'Hide Cost Breakdown' : 'ซ่อนรายละเอียดต้นทุน 5 ขั้นตอน')
                              : (isEnglish ? 'Show Cost Breakdown' : 'ดูรายละเอียดต้นทุน 5 ขั้นตอน'))}
                      </span>
                    </span>
                    {showCostBreakdown ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                  </button>

                  {showCostBreakdown && (
                    isScrapCostMode ? (
                      <div className="mt-2 bg-slate-950 p-2 rounded-xl border border-rose-500/30 font-mono text-[10.5px] space-y-1.5 animate-fadeIn">
                        <div className="grid grid-cols-12 gap-1 text-slate-400 font-bold border-b border-white/10 pb-1">
                          <span className="col-span-8">{isEnglish ? 'MRO Scrap Valuation Item' : 'รายการประเมินมูลค่างานคัดทิ้ง'}</span>
                          <span className="col-span-4 text-right">{isEnglish ? 'Amount (THB)' : 'จำนวนเงิน (THB)'}</span>
                        </div>

                        <div className="grid grid-cols-12 gap-1 text-slate-300">
                          <span className="col-span-8 truncate">
                            {isEnglish
                              ? `1. New Replacement Budget (${Math.max(1, quantity)} pcs)`
                              : `1. งบจัดซื้อชิ้นส่วนใหม่ทดแทน (${Math.max(1, quantity)} ชิ้น)`}
                          </span>
                          <span className="col-span-4 text-right text-amber-300 font-bold tabular-nums">
                            ฿{scrapValuation.replacementCostThb.toLocaleString()}
                          </span>
                        </div>

                        <div className="grid grid-cols-12 gap-1 text-slate-300">
                          <span className="col-span-8 truncate">
                            {isEnglish ? '2. Utilized Tool Value (Consumed Life)' : '2. มูลค่าที่ใช้งานคุ้มค่าไปแล้ว'}
                          </span>
                          <span className="col-span-4 text-right text-emerald-300 font-bold tabular-nums">
                            ฿{scrapValuation.utilizedValueThb.toLocaleString()}
                          </span>
                        </div>

                        <div className="grid grid-cols-12 gap-1 text-slate-300">
                          <span className="col-span-8 truncate">
                            {isEnglish
                              ? `3. Premature Scrap Loss (${scrapValuation.remainingLifePctBeforeScrap}% unused)`
                              : `3. มูลค่าสูญเสียก่อนอายุ (เหลือ ${scrapValuation.remainingLifePctBeforeScrap}%)`}
                          </span>
                          <span className={`col-span-4 text-right font-bold tabular-nums ${
                            scrapValuation.prematureScrapLossThb > 0 ? 'text-rose-300' : 'text-slate-400'
                          }`}>
                            ฿{scrapValuation.prematureScrapLossThb.toLocaleString()}
                          </span>
                        </div>

                        <div className="grid grid-cols-12 gap-1 text-white font-bold pt-1 border-t border-white/10">
                          <span className="col-span-8">
                            {isEnglish ? '4. Regrind Cost & Net Saving (Locked)' : '4. ค่าเจียรซ่อม & ยอดประหยัดสุทธิ'}
                          </span>
                          <span className="col-span-4 text-right text-slate-300 font-black tabular-nums">฿0 / ฿0</span>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-2 bg-slate-950 p-2.5 rounded-xl border border-cyan-500/30 font-mono text-[10.5px] space-y-2 animate-fadeIn tabular-nums">
                        <div className="grid grid-cols-12 gap-1 text-slate-400 font-bold border-b border-white/10 pb-1">
                          <span className="col-span-8">{isEnglish ? 'Cost Calculation Step' : 'รายการคำนวณต้นทุนจริง'}</span>
                          <span className="col-span-4 text-right">{isEnglish ? 'Amount (THB)' : 'จำนวนเงิน (฿)'}</span>
                        </div>

                        <div className="space-y-0.5">
                          <div className="grid grid-cols-12 gap-1 text-cyan-300 font-bold">
                            <span className="col-span-8">
                              {isEnglish
                                ? `1. Machine & Power (${liveCostResult.effectiveMachineHours ?? laborHours} hr × ฿${liveCostResult.totalMachineRatePerHour})`
                                : `1. เครื่องจักร & ไฟฟ้า (${liveCostResult.effectiveMachineHours ?? laborHours} ชม. × ฿${liveCostResult.totalMachineRatePerHour})`}
                            </span>
                            <span className="col-span-4 text-right">฿{liveCostResult.step1TotalMachineAndPower.toLocaleString()}</span>
                          </div>
                          <div className="text-[9.5px] text-slate-400 pl-2">
                            {isEnglish
                              ? `Depr ฿${liveCostResult.step1MachineDepreciationCost} + Power ฿${liveCostResult.step1ElectricityCost} + PM ฿${liveCostResult.step1MaintenanceCost}`
                              : `เสื่อม ฿${liveCostResult.step1MachineDepreciationCost} + ไฟ ฿${liveCostResult.step1ElectricityCost} + บำรุง ฿${liveCostResult.step1MaintenanceCost}`}
                          </div>
                        </div>

                        <div className="space-y-0.5">
                          <div className="grid grid-cols-12 gap-1 text-purple-300 font-bold">
                            <span className="col-span-8">
                              {isEnglish
                                ? `2. Labor, OT ${liveCostResult.otMultiplier}x & Skill (฿${liveCostResult.effectiveOtRatePerHour}/hr)`
                                : `2. ค่าแรงช่าง, OT ${liveCostResult.otMultiplier}x & สกิล (฿${liveCostResult.effectiveOtRatePerHour}/ชม.)`}
                            </span>
                            <span className="col-span-4 text-right">฿{liveCostResult.step2TotalLaborCost.toLocaleString()}</span>
                          </div>
                          <div className="text-[9.5px] text-slate-400 pl-2">
                            {isEnglish
                              ? `Setup ${liveCostResult.effectiveSetupHours ?? 0}h (฿${liveCostResult.step2SetupLaborCost}) + Direct ${liveCostResult.effectiveDirectHours ?? 0}h (฿${liveCostResult.step2DirectLaborCost})${liveCostResult.laborDoubleCountingPrevented ? ' [Included in machine]' : ''}`
                              : `ตั้งเครื่อง ${liveCostResult.effectiveSetupHours ?? 0} ชม. (฿${liveCostResult.step2SetupLaborCost}) + เจียร ${liveCostResult.effectiveDirectHours ?? 0} ชม. (฿${liveCostResult.step2DirectLaborCost})${liveCostResult.laborDoubleCountingPrevented ? ' [รวมในค่าเครื่องแล้ว]' : ''}`}
                          </div>
                        </div>

                        <div className="space-y-0.5">
                          <div className="grid grid-cols-12 gap-1 text-amber-300 font-bold">
                            <span className="col-span-8">
                              {isEnglish ? '3. Wheel & Consumables (Batch)' : '3. หินเจียร & ของใช้ (เหมา/งาน)'}
                            </span>
                            <span className="col-span-4 text-right">฿{liveCostResult.step3TotalConsumables.toLocaleString()}</span>
                          </div>
                          <div className="text-[9.5px] text-slate-400 pl-2">
                            {isEnglish
                              ? `CBN ฿${liveCostResult.step3WheelWearCost} + Dresser ฿${liveCostResult.step3DressingToolCost} + Sundries ฿${liveCostResult.step3SundriesCost} + Coolant ฿${liveCostResult.step3CoolantCost}`
                              : `หิน ฿${liveCostResult.step3WheelWearCost} + กรีดเพชร ฿${liveCostResult.step3DressingToolCost} + ของใช้ ฿${liveCostResult.step3SundriesCost} + หล่อเย็น ฿${liveCostResult.step3CoolantCost}`}
                          </div>
                        </div>

                        <div className="space-y-0.5">
                          <div className="grid grid-cols-12 gap-1 text-blue-300 font-bold">
                            <span className="col-span-8">
                              {isEnglish ? '4. QC & Workshop Overhead (Batch)' : '4. ตรวจ QC & ส่วนกลาง (เหมา/งาน)'}
                            </span>
                            <span className="col-span-4 text-right">฿{liveCostResult.step4TotalQcAndOverhead.toLocaleString()}</span>
                          </div>
                          <div className="text-[9.5px] text-slate-400 pl-2">
                            {isEnglish
                              ? `QC ${liveCostResult.effectiveQcHours ?? 0}h (฿${liveCostResult.step4QcCost}) + Overhead ฿${liveCostResult.step4OverheadCost}`
                              : `QC ${liveCostResult.effectiveQcHours ?? 0} ชม. (฿${liveCostResult.step4QcCost}) + ส่วนกลาง ฿${liveCostResult.step4OverheadCost}`}
                          </div>
                        </div>

                        <div className="grid grid-cols-12 gap-1 text-white font-bold pt-1.5 border-t border-white/10">
                          <span className="col-span-8">
                            {isEnglish ? '5. Grand Total True Cost' : '5. รวมต้นทุนเจียรจริงสุทธิ'}
                          </span>
                          <span className="col-span-4 text-right text-emerald-400 font-black">
                            ฿{liveCostResult.step5GrandTotalJobCost.toLocaleString()}
                          </span>
                        </div>
                        <div className="text-[9.5px] text-emerald-300/80 text-right">
                          {isEnglish
                            ? `Unit cost: ฿${liveCostResult.step5CostPerPiece.toLocaleString()} / pc`
                            : `เฉลี่ยต่อชิ้น: ฿${liveCostResult.step5CostPerPiece.toLocaleString()} / ชิ้น`}
                        </div>
                      </div>
                    )
                  )}
                </div>

              </div>

              {/* Emergency Settings (if isEmergency === true) */}
              {isEmergency && (
                <div className="p-2 rounded-xl bg-rose-950/35 border-2 border-rose-500/50 space-y-1 animate-fadeIn text-xs shrink-0">
                  <label className="flex items-center gap-2 cursor-pointer leading-tight">
                    <input
                      type="checkbox"
                      checked={preemptActiveJob}
                      onChange={e => setPreemptActiveJob(e.target.checked)}
                      className="w-4 h-4 accent-rose-500 rounded cursor-pointer"
                    />
                    <span className="text-rose-200 font-extrabold text-xs">
                      {isEnglish ? 'Preempt Active Job as Queue #1' : 'แทรกเป็นคิว #1 ทันที'}
                    </span>
                  </label>
                </div>
              )}

              {/* SECTION 5: Real Workpiece Photos */}
              <div className="p-2 sm:p-2.5 rounded-xl bg-slate-950/85 border border-white/10 space-y-1.5 shrink-0">
                <div className="flex items-center justify-between border-b border-white/10 pb-1 flex-wrap gap-1">
                  <label className="text-slate-300 font-bold text-xs leading-tight flex items-center gap-1.5">
                    <Camera className="w-3.5 h-3.5 text-slate-400" />
                    <span>{isEnglish ? 'Workpiece Photos' : 'รูปประกอบงานเจียรจริง'}</span>
                  </label>
                  <label className="px-2.5 py-0.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-cyan-500/35 font-bold text-[11px] flex items-center gap-1 cursor-pointer transition-all active:scale-95">
                    <Upload className="w-3 h-3" />
                    <span>{isEnglish ? 'Attach Photo' : 'แนบรูปงานจริง'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      onChange={handlePhotoUpload}
                      className="hidden"
                    />
                  </label>
                </div>

                {/* Photos Preview Grid */}
                {workpiecePhotos.length === 0 ? (
                  <div className="border border-dashed border-slate-800 hover:border-slate-600 rounded-xl py-2 px-3 text-center bg-slate-900/40 flex items-center justify-center gap-2">
                    <ImageIcon className="w-4 h-4 text-slate-500 shrink-0" />
                    <p className="text-[10.5px] text-slate-400">
                      {isEnglish
                        ? 'No photos attached yet (click "Attach Photo" to upload inspection evidence)'
                        : 'ยังไม่มีรูปแนบ (กด "แนบรูปงานจริง" เพื่อเพิ่มภาพถ่ายสภาพชิ้นงาน)'}
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-4 gap-1.5">
                    {workpiecePhotos.map((photoUrl, idx) => (
                      <div key={idx} className="relative group rounded-lg overflow-hidden border border-white/15 h-16 bg-slate-900">
                        <img src={photoUrl} alt={`Workpiece ${idx + 1}`} className="w-full h-full object-cover" />
                        {idx === 0 && (
                          <span className="absolute top-0.5 left-0.5 px-1 bg-emerald-500 text-slate-950 font-black text-[8px] rounded shadow">
                            {isEnglish ? 'Primary' : 'รูปหลัก'}
                          </span>
                        )}
                        <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1">
                          <button
                            type="button"
                            onClick={() => setZoomedPhotoUrl(photoUrl)}
                            className="p-1 bg-cyan-500 text-slate-950 rounded hover:scale-110 cursor-pointer"
                            title={isEnglish ? 'Zoom Photo' : 'ขยายดูรูปใหญ่'}
                          >
                            <Eye className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemovePhoto(idx)}
                            className="p-1 bg-rose-500 text-white rounded hover:scale-110 cursor-pointer"
                            title={isEnglish ? 'Remove Photo' : 'ลบรูป'}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

            </div>
          </div>
        </form>

        {/* Action Footer (Fixed at Bottom of Modal - Compact) */}
        <div className="shrink-0 px-3.5 sm:px-5 py-2 sm:py-2.5 border-t border-white/15 bg-slate-950/95 backdrop-blur-md flex items-center justify-between gap-2.5 flex-wrap sm:flex-nowrap">
          <div className="text-xs font-mono text-slate-300 flex items-center gap-2 flex-wrap">
            <span>{isEnglish ? 'After Grind:' : 'หลังเจียร:'}</span>
            <strong className={`text-base font-black tabular-nums ${isSaveLocked ? 'text-rose-400' : 'text-emerald-300'}`}>
              {isPartSelected ? `${resultLengthMm.toFixed(2)} mm` : '—'}
            </strong>
            {isBeforeGrindExceedsNewSpec ? (
              <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[10px] font-bold font-sans whitespace-nowrap">
                {isEnglish
                  ? `⚠️ Before Grind > New Spec (≤ ${nominalLengthMm.toFixed(2)} mm)`
                  : `⚠️ ก่อนเจียรเกินสเปคใหม่ (≤ ${nominalLengthMm.toFixed(2)} mm)`}
              </span>
            ) : isEngineeringScrap ? (
              <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 border border-rose-500/40 text-[10px] font-bold font-sans whitespace-nowrap">
                {isNonRegrindablePart
                  ? (isEnglish ? '🚫 Non-Regrindable' : '🚫 ห้ามเจียรซ้ำ')
                  : isUnderMinLength
                  ? (isEnglish ? '⚠️ Below Min Spec' : '⚠️ ต่ำกว่าสเปค')
                  : (isEnglish ? '⚠️ Max Cycles Reached' : '⚠️ เกินรอบเจียร')}
              </span>
            ) : null}
          </div>

          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap justify-end ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-300 hover:text-white text-xs font-bold cursor-pointer transition-colors border border-white/10 whitespace-nowrap"
            >
              {isEnglish ? 'Cancel' : 'ยกเลิก'}
            </button>

            <button
              type="button"
              disabled={isSaveLocked}
              onClick={() => {
                if (isSaveLocked) return;
                setExecutionMode('QUEUE_TICKET');
                executeSubmit('QUEUE_TICKET');
              }}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 border transition-all whitespace-nowrap ${
                isSaveLocked
                  ? 'border-slate-700 bg-slate-900/50 text-slate-500 opacity-50 cursor-not-allowed'
                  : 'cursor-pointer border-cyan-500/40 bg-slate-900/90 hover:bg-cyan-950/50 text-cyan-300 hover:text-cyan-200 active:scale-95 shadow-sm'
              }`}
              title={
                isBeforeGrindExceedsNewSpec
                  ? (isEnglish
                      ? `Disabled: Before Grind cannot exceed New Spec (${nominalLengthMm.toFixed(2)} mm)`
                      : `ปิดใช้งาน: ระยะก่อนเจียรต้องไม่เกินสเปคงานใหม่ (${nominalLengthMm.toFixed(2)} mm)`)
                  : isEngineeringScrap
                  ? (isEnglish
                      ? 'Disabled: Part is below Min Spec, exceeds max cycles, or is non-regrindable'
                      : 'ปิดใช้งาน: ชิ้นงานต่ำกว่าสเปค Min / เกินรอบเจียร / ห้ามเจียรซ้ำ')
                  : (isEnglish ? 'Save to Regrind Queue' : 'บันทึกเข้าคิวงาน')
              }
            >
              {isSaveLocked ? <Lock className="w-3.5 h-3.5 text-slate-500" /> : <Check className="w-3.5 h-3.5 text-cyan-400" />}
              <span>{existingTicket ? (isEnglish ? 'Save Changes' : 'บันทึกแก้ไข') : (isEnglish ? '⏳ Add to Queue' : '⏳ ลงคิวรอ')}</span>
            </button>

            <button
              type="button"
              disabled={isSaveLocked}
              onClick={() => {
                if (isSaveLocked) return;
                setExecutionMode('START_NOW');
                executeSubmit('START_NOW');
              }}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-black flex items-center gap-1 transition-all whitespace-nowrap ${
                isSaveLocked
                  ? 'bg-slate-800 text-slate-500 border border-slate-700 opacity-50 cursor-not-allowed'
                  : 'cursor-pointer shadow-lg bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-400 hover:from-emerald-400 hover:via-teal-400 hover:to-cyan-300 text-slate-950 shadow-emerald-500/30 active:scale-95'
              }`}
              title={
                isBeforeGrindExceedsNewSpec
                  ? (isEnglish
                      ? `Disabled: Before Grind cannot exceed New Spec (${nominalLengthMm.toFixed(2)} mm)`
                      : `ปิดใช้งาน: ระยะก่อนเจียรต้องไม่เกินสเปคงานใหม่ (${nominalLengthMm.toFixed(2)} mm)`)
                  : isEngineeringScrap
                  ? (isEnglish
                      ? 'Disabled: Cannot grind part below Min Spec or non-regrindable'
                      : 'ปิดใช้งาน: ไม่สามารถเริ่มเจียรงานที่ตกสเปคหรือห้ามเจียรซ้ำได้')
                  : (isEnglish ? 'Save & Start Grinding Immediately' : 'บันทึกและเริ่มเจียรทันที')
              }
            >
              {isSaveLocked ? <Lock className="w-3 h-3 text-slate-500" /> : <Play className="w-3 h-3 fill-slate-950 text-slate-950" />}
              <span>{isEnglish ? '⚡ Start Now' : '⚡ เริ่มเจียรทันที'}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setExecutionMode('SCRAP_NOW');
                executeSubmit('SCRAP_NOW');
              }}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-black flex items-center gap-1 cursor-pointer shadow-lg bg-gradient-to-r from-rose-600 to-rose-700 hover:from-rose-500 hover:to-rose-600 text-white shadow-rose-900/40 transition-all active:scale-95 whitespace-nowrap ${
                isEngineeringScrap ? 'ring-2 ring-rose-400/70' : ''
              }`}
              title={isEnglish ? 'Record as Scrapped & Issue Replacement PR' : 'บันทึกคัดทิ้ง & ออกใบขอซื้อทดแทน (PR)'}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>
                {isEngineeringScrap
                  ? (isEnglish ? '🗑️ Confirm Scrap & PR' : '🗑️ คัดทิ้ง & เบิกทดแทน')
                  : (isEnglish ? '🗑️ Scrap' : '🗑️ คัดทิ้ง')}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Zoomed Photo Modal Overlay */}
      {zoomedPhotoUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn"
          onClick={() => setZoomedPhotoUrl(null)}
        >
          <div className="relative max-w-3xl w-full bg-slate-950 border border-white/20 rounded-2xl p-2 flex flex-col items-center shadow-2xl">
            <button
              type="button"
              onClick={() => setZoomedPhotoUrl(null)}
              className="absolute top-3 right-3 p-1.5 bg-rose-500 text-white rounded-full hover:bg-rose-600 transition-all cursor-pointer z-10"
              title={isEnglish ? 'Close Preview' : 'ปิดภาพขยาย'}
            >
              <X className="w-5 h-5" />
            </button>
            <img src={zoomedPhotoUrl} alt={isEnglish ? 'Workpiece preview' : 'รูปงานจริงขยาย'} className="max-h-[80vh] w-auto object-contain rounded-xl" />
            <span className="mt-2 text-xs font-mono text-cyan-300 font-bold">
              {isEnglish ? '📸 Real Workpiece Evidence Photo' : '📸 รูปถ่ายสภาพงานจริงก่อน-หลังเจียร (Real Workpiece Evidence)'}
            </span>
          </div>
        </div>
      )}
    </div>
  );
};
