import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Database,
  Search,
  CheckCircle2,
  Sliders,
  Layers,
  Sparkles,
  Factory,
  Info,
  Download,
  FileSpreadsheet,
  Printer,
  ChevronRight,
  ChevronDown,
  Wrench,
  ShieldCheck,
  RotateCw,
  Gauge,
  Tag,
  Hash,
  Eye,
  Filter,
  Check,
  X,
  Plus,
  Edit3,
  Trash2,
  AlertTriangle,
  ArrowUp,
  ArrowDown,
  ChevronsUp,
  ChevronsDown,
  Repeat,
  Calculator,
  QrCode,
  Barcode,
  Camera,
  Upload,
  Image as ImageIcon
} from 'lucide-react';
import { PartMaster, PartLifeStandard, LineActiveConfiguration, ProductionLineId } from '../types';
import { storageService } from '../services/storageService';

import { DeleteConfirmationModal } from '../components/common/DeleteConfirmationModal';
import { StageManagementModal } from '../components/common/StageManagementModal';
import { PartRegrindLadderModal } from '../components/common/Part3DBlueprintModal';
import { PartQrLabelModal } from '../components/common/PartQrLabelModal';
import { exportPartMasterExcel } from '../utils/excelExport';
import { DEFAULT_STAGE_GROUPS, deriveLogicalStage, sortStagesInOrder } from '../utils/stageUtils';
import {
  normalizeToMillion,
  millionToShots,
  getPartDefaultSpecs,
  calculateRegrindMatrix,
  extractNumericTokens
} from '../utils/partMasterUtils';
import { parseMaxRegrindCycles } from '../services/partMasterSync';
import { useLanguage } from '../i18n';
import piercePunch3dImg from '../assets/images/burring_punch_3d_1798093832680.jpg';
import ironingPunch3dImg from '../assets/images/ironing_punch_3d_1798094333062.jpg';
import rowSlitBlade3dImg from '../assets/images/row_slit_blade_3d_1798094723509.jpg';
import burringPunch3dImg from '../assets/images/burring_punch_cad_3d_1798094981516.jpg';
import cutOffPunch3dImg from '../assets/images/cut_off_punch_cad_3d_1798095341353.jpg';
import cutOffDie3dImg from '../assets/images/cut_off_die_cad_3d_1798095341195.jpg';
import ironingDie3dImg from '../assets/images/ironing_die_cad_3d_1798095821377.jpg';
import reflarePunch3dImg from '../assets/images/reflare_punch_cad_3d_1798095821975.jpg';
import sideCutPunchDie3dImg from '../assets/images/side_cut_punch_die_cad_3d_1798096508455.jpg';
import hitchFeedPin3dImg from '../assets/images/hitch_feed_pin_cad_3d_1798096509682.jpg';
import slitDie3dImg from '../assets/images/slit_die_cad_3d_1798096862256.jpg';
import slitPunch3dImg from '../assets/images/slit_punch_cad_3d_1798096861416.jpg';
import reflareDie3dImg from '../assets/images/reflare_die_cad_3d_1798097619528.jpg';
import louverPunchU3dImg from '../assets/images/louver_punch_u_fins_3d_1798097984204.jpg';
import louverPunchL3dImg from '../assets/images/louver_punch_l_fins_3d_1798097985205.jpg';
import s1PunchA3dImg from '../assets/images/s1_punch_a_3d.jpg';
import s1PunchB3dImg from '../assets/images/s1_punch_b_3d.jpg';
import s1PunchC3dImg from '../assets/images/s1_punch_c_3d.jpg';
import s1PunchD3dImg from '../assets/images/s1_punch_d_3d.jpg';
import s1PunchE3dImg from '../assets/images/s1_punch_e_3d.jpg';
import s1PunchF3dImg from '../assets/images/s1_punch_f_3d.jpg';
import s1PunchG3dImg from '../assets/images/s1_punch_g_3d.jpg';
import s1PunchH3dImg from '../assets/images/s1_punch_h_3d.jpg';
import s1DieA3dImg from '../assets/images/s1_die_a_3d.jpg';
import s1DieB3dImg from '../assets/images/s1_die_b_3d.jpg';
import s1DieC3dImg from '../assets/images/s1_die_c_3d.jpg';
import s1DieD3dImg from '../assets/images/s1_die_d_3d.jpg';
import s1DieE3dImg from '../assets/images/s1_die_e_3d.jpg';
import s1DieF3dImg from '../assets/images/s1_die_f_3d.jpg';
import ccPunchA3dImg from '../assets/images/cc_punch_a_3d.jpg';
import ccPunchB3dImg from '../assets/images/cc_punch_b_3d.jpg';
import ccPunchC3dImg from '../assets/images/cc_punch_c_3d.jpg';
import ccPunchD3dImg from '../assets/images/cc_punch_d_3d.jpg';
import ccPunchE3dImg from '../assets/images/cc_punch_e_3d.jpg';
import ccPunchF3dImg from '../assets/images/cc_punch_f_3d.jpg';
import ccDieA3dImg from '../assets/images/cc_die_a_3d.jpg';
import ccDieB3dImg from '../assets/images/cc_die_b_3d.jpg';
import ccDieC3dImg from '../assets/images/cc_die_c_3d.jpg';
import ccDieD3dImg from '../assets/images/cc_die_d_3d.jpg';
import ccDieE3dImg from '../assets/images/cc_die_e_3d.jpg';
import ccDieF3dImg from '../assets/images/cc_die_f_3d.jpg';
import s5PunchA3dImg from '../assets/images/s5_punch_a_3d.jpg';
import s5PunchB3dImg from '../assets/images/s5_punch_b_3d.jpg';
import s5PunchC3dImg from '../assets/images/s5_punch_c_3d.jpg';
import s5PunchD3dImg from '../assets/images/s5_punch_d_3d.jpg';
import s5DieA3dImg from '../assets/images/s5_die_a_3d.jpg';
import s5DieB3dImg from '../assets/images/s5_die_b_3d.jpg';
import s5DieC3dImg from '../assets/images/s5_die_c_3d.jpg';

export interface UnifiedPartMasterRow {
  no: number;
  partCode: string;
  partName: string;
  stage: string;
  drawingNo: string;
  material?: string;
  maintenanceType?: 'REGRIND' | 'DISPOSE';
  newSpecMm?: number;
  scrapLimitMm?: number;
  applicableLines?: string[];
  installQty: {
    e1?: number;
    e2?: number;
    e3_1?: number;
    e3_2?: number;
    e3_3?: number;
    e4?: number;
    e5?: number;
    totalQty: number;
  };
  shotLifeCycle: {
    e1_pcm?: number;
    e2_gold?: number;
    e3_1_pcm?: number;
    e3_2_gold?: number;
    e3_3_gold?: number;
    e4_bare?: number;
    e5_bare?: number;
    partsSpec?: string;
    lowerSpecScrapLimit?: string | number;
  };
  regrindStandard?: {
    perGrindMm?: string;
    totalGrindMm?: string | number;
    regrindCycles?: number | string;
    note?: string;
  };
  purchasePriceThb?: number;
  purchasePriceUsd?: number;
  expectedShotLife?: number;
  supplier?: string;
}

export const USD_EXCHANGE_RATE = 34.5;

export {
  normalizeToMillion,
  millionToShots,
  getPartDefaultSpecs,
  calculateRegrindMatrix
};

export const PartMasterView: React.FC = () => {
  const { language } = useLanguage();
  const isEn = language === 'EN' || language === 'DUAL';
  const tableScrollRef = useRef<HTMLDivElement>(null);
  const tableElRef = useRef<HTMLTableElement>(null);

  const [partMasters, setPartMasters] = useState<PartMaster[]>([]);
  const [lifeStandards, setLifeStandards] = useState<PartLifeStandard[]>([]);
  const [lineConfigs, setLineConfigs] = useState<LineActiveConfiguration[]>([]);
  const [exchangeRate, setExchangeRate] = useState<number>(() => storageService.getUsdExchangeRate());
  const [exchangeRateInput, setExchangeRateInput] = useState<string>(() => String(storageService.getUsdExchangeRate()));

  // Collapsible Column Groups State (Persisted in localStorage)
  const [collapsedGroups, setCollapsedGroups] = useState<{
    shotCycle: boolean;
    regrindMatrix: boolean;
    pricing: boolean;
  }>(() => {
    try {
      const saved = localStorage.getItem('fin_press_part_master_collapsed_groups_v1');
      if (saved) return JSON.parse(saved);
    } catch {
      // fallback
    }
    return { shotCycle: false, regrindMatrix: false, pricing: false };
  });

  const toggleGroupCollapse = (groupKey: 'shotCycle' | 'regrindMatrix' | 'pricing') => {
    setCollapsedGroups(prev => {
      const next = { ...prev, [groupKey]: !prev[groupKey] };
      try {
        localStorage.setItem('fin_press_part_master_collapsed_groups_v1', JSON.stringify(next));
      } catch {
        // Safe storage fallback
      }
      return next;
    });
  };

  const expandAllGroups = () => {
    const next = { shotCycle: false, regrindMatrix: false, pricing: false };
    setCollapsedGroups(next);
    try {
      localStorage.setItem('fin_press_part_master_collapsed_groups_v1', JSON.stringify(next));
    } catch {
      // Safe storage fallback
    }
  };

  const isAnyGroupCollapsed = collapsedGroups.shotCycle || collapsedGroups.regrindMatrix || collapsedGroups.pricing;
  const totalVisibleCols =
    5 +
    (collapsedGroups.shotCycle ? 1 : 7) +
    (collapsedGroups.regrindMatrix ? 1 : 6) +
    (collapsedGroups.pricing ? 1 : 3) +
    1;
  
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedStage, setSelectedStage] = useState<string>('ALL');
  const [selectedLineFilter, setSelectedLineFilter] = useState<string>('ALL');
  const [selectedPartForDetail, setSelectedPartForDetail] = useState<UnifiedPartMasterRow | null>(null);
  const [selectedPartForLadder, setSelectedPartForLadder] = useState<UnifiedPartMasterRow | null>(null);
  const [selectedPartForQrModal, setSelectedPartForQrModal] = useState<UnifiedPartMasterRow | null>(null);
  const [showRegrindOnly, setShowRegrindOnly] = useState(false);
  const [selectedPartForPhoto, setSelectedPartForPhoto] = useState<UnifiedPartMasterRow | null>(null);
  const [photoVersion, setPhotoVersion] = useState(0);
  const [activePhotoId, setActivePhotoId] = useState<string | null>(null);
  const [editingPhotoCaptionId, setEditingPhotoCaptionId] = useState<string | null>(null);
  const [photoCaptionDraft, setPhotoCaptionDraft] = useState('');
  const [confirmDeletePhotoId, setConfirmDeletePhotoId] = useState<string | null>(null);
  const [isPhotoProcessing, setIsPhotoProcessing] = useState(false);

  const getPartPrimaryPhoto = (partKey: string) => {
    const photos = storageService.getPartWorkpiecePhotos(partKey);
    if (!photos || photos.length === 0) return null;
    return photos.find(p => p.isPrimary) || photos[0];
  };

  const openPhotoModal = (item: UnifiedPartMasterRow) => {
    const primary = getPartPrimaryPhoto(item.partCode);
    setSelectedPartForPhoto(item);
    setActivePhotoId(primary?.id || null);
    setEditingPhotoCaptionId(null);
    setPhotoCaptionDraft(primary?.caption || '');
    setConfirmDeletePhotoId(null);
  };

  const closePhotoModal = () => {
    setSelectedPartForPhoto(null);
    setActivePhotoId(null);
    setEditingPhotoCaptionId(null);
    setPhotoCaptionDraft('');
    setConfirmDeletePhotoId(null);
  };

  const readOptimizedImageDataUrl = (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => reject(new Error('Failed to read image file'));
      reader.onload = (event) => {
        const rawUrl = event.target?.result as string;
        if (!rawUrl) {
          reject(new Error('Empty image data'));
          return;
        }
        if (file.type === 'image/svg+xml' || file.size < 180 * 1024) {
          resolve(rawUrl);
          return;
        }
        const img = new Image();
        img.onerror = () => resolve(rawUrl);
        img.onload = () => {
          const maxDim = 1280;
          let { width, height } = img;
          if (width > maxDim || height > maxDim) {
            const ratio = Math.min(maxDim / width, maxDim / height);
            width = Math.max(1, Math.round(width * ratio));
            height = Math.max(1, Math.round(height * ratio));
          }
          try {
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              resolve(rawUrl);
              return;
            }
            ctx.drawImage(img, 0, 0, width, height);
            const mime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
            const out = canvas.toDataURL(mime, mime === 'image/jpeg' ? 0.85 : undefined);
            resolve(out.length < rawUrl.length ? out : rawUrl);
          } catch {
            resolve(rawUrl);
          }
        };
        img.src = rawUrl;
      };
      reader.readAsDataURL(file);
    });
  };

  const handleUploadPhotoForPart = async (
    partKey: string,
    e: React.ChangeEvent<HTMLInputElement>,
    replacePhotoId?: string
  ) => {
    const input = e.target;
    const files = input.files;
    if (!files || files.length === 0) return;
    const file = files[0];
    input.value = '';

    if (!file.type.startsWith('image/')) {
      showToast(
        isEn ? 'Please select a valid image file.' : 'กรุณาเลือกไฟล์รูปภาพที่ถูกต้องเท่านั้น',
        'error'
      );
      return;
    }

    setIsPhotoProcessing(true);
    try {
      const base64 = await readOptimizedImageDataUrl(file);
      if (replacePhotoId) {
        const updated = storageService.updatePartWorkpiecePhoto(replacePhotoId, {
          dataUrl: base64,
          fileName: file.name,
          uploadedAt: new Date().toISOString()
        });
        if (updated) {
          setActivePhotoId(replacePhotoId);
          setPhotoVersion(v => v + 1);
          showToast(
            isEn ? 'Photo updated successfully.' : 'เปลี่ยนรูปถ่ายชิ้นงานเรียบร้อยแล้ว',
            'success'
          );
        } else {
          const saved = storageService.savePartWorkpiecePhoto(partKey, {
            dataUrl: base64,
            fileName: file.name,
            caption: isEn ? `Workpiece photo ${partKey}` : `รูปถ่ายชิ้นงาน ${partKey}`,
            uploadedBy: 'Master Admin',
            isPrimary: true
          });
          setActivePhotoId(saved.id);
          setPhotoVersion(v => v + 1);
          showToast(
            isEn ? 'Photo uploaded successfully.' : 'อัปโหลดรูปถ่ายชิ้นงานเรียบร้อยแล้ว',
            'success'
          );
        }
      } else {
        const saved = storageService.savePartWorkpiecePhoto(partKey, {
          dataUrl: base64,
          fileName: file.name,
          caption: isEn ? `Workpiece photo ${partKey}` : `รูปถ่ายชิ้นงาน ${partKey}`,
          uploadedBy: 'Master Admin',
          isPrimary: true
        });
        setActivePhotoId(saved.id);
        setPhotoVersion(v => v + 1);
        showToast(
          isEn ? 'Photo uploaded successfully.' : 'อัปโหลดรูปถ่ายชิ้นงานเรียบร้อยแล้ว',
          'success'
        );
      }
      setConfirmDeletePhotoId(null);
    } catch {
      showToast(
        isEn ? 'Unable to save photo. Please try again.' : 'ไม่สามารถบันทึกรูปภาพได้ กรุณาลองใหม่อีกครั้ง',
        'error'
      );
    } finally {
      setIsPhotoProcessing(false);
    }
  };

  const handleSavePhotoCaption = (photoId: string) => {
    const ok = storageService.updatePartWorkpiecePhoto(photoId, {
      caption: photoCaptionDraft.trim()
    });
    if (ok) {
      setPhotoVersion(v => v + 1);
      setEditingPhotoCaptionId(null);
      showToast(
        isEn ? 'Photo caption updated.' : 'บันทึกคำอธิบายรูปเรียบร้อยแล้ว',
        'success'
      );
    }
  };

  const handleSetPrimaryPhoto = (partKey: string, photoId: string) => {
    storageService.setPrimaryPartWorkpiecePhoto(partKey, photoId);
    setActivePhotoId(photoId);
    setPhotoVersion(v => v + 1);
    showToast(
      isEn ? 'Primary photo updated.' : 'ตั้งเป็นรูปหลักเรียบร้อยแล้ว',
      'success'
    );
  };

  const handleDeletePhotoForPart = (partKey: string, photoId: string) => {
    const deleted = storageService.deletePartWorkpiecePhoto(photoId);
    if (deleted) {
      const remaining = storageService.getPartWorkpiecePhotos(partKey);
      const nextPrimary = remaining.find(p => p.isPrimary) || remaining[0] || null;
      setActivePhotoId(nextPrimary?.id || null);
      setEditingPhotoCaptionId(null);
      setPhotoCaptionDraft(nextPrimary?.caption || '');
      setConfirmDeletePhotoId(null);
      setPhotoVersion(v => v + 1);
      showToast(
        isEn ? 'Photo deleted.' : 'ลบรูปถ่ายเรียบร้อยแล้ว',
        'success'
      );
    } else {
      showToast(
        isEn ? 'Could not delete photo.' : 'ไม่สามารถลบรูปภาพนี้ได้',
        'error'
      );
    }
  };

  // Inline Add New Part Row State (Top of table, no popup)
  const [isAddingInline, setIsAddingInline] = useState(false);
  const [newRowData, setNewRowData] = useState({
    stage: 'Stage 1: Piercing & Burring',
    partName: '',
    partCode: '',
    e1_pcm: 5.0,
    e2_gold: 5.0,
    e3_1_pcm: 5.0,
    e3_2_gold: 5.0,
    e3_3_gold: 5.0,
    e4_bare: 4.0,
    e5_bare: 4.0,
    newSpecMm: 46.20,
    scrapLimitMm: 44.80,
    perGrindMm: '0.10 mm',
    totalGrindMm: '1.40',
    regrindCycles: 14 as number | string,
    note: 'Standard regular sharpen',
    purchasePriceThb: 0,
    purchasePriceUsd: 0,
    expectedShotLife: 15.0,
    supplier: 'KISUNG'
  });

  // Inline Row Editing State (Direct cell editing on row)
  const [inlineEditingPartCode, setInlineEditingPartCode] = useState<string | null>(null);
  const [inlineEditRowData, setInlineEditRowData] = useState<any | null>(null);

  // Table Batch Edit Mode State (Edit cells across table)
  const [isEditing, setIsEditing] = useState(false);
  const [editValues, setEditValues] = useState<Record<string, any>>({});
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  // Stage Grouping Manager Modal State
  const [isStageManagerOpen, setIsStageManagerOpen] = useState(false);

  // Delete, Discard & Swap Row Modals
  const [deleteTargetPart, setDeleteTargetPart] = useState<UnifiedPartMasterRow | null>(null);
  const [isDiscardConfirmOpen, setIsDiscardConfirmOpen] = useState(false);
  const [swapTargetPart, setSwapTargetPart] = useState<UnifiedPartMasterRow | null>(null);
  const [swapTargetPosInput, setSwapTargetPosInput] = useState('');
  const [toastMessage, setToastMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Load from database / storageService
  const loadDatabaseData = () => {
    setPartMasters(storageService.getPartMasters());
    setLifeStandards(storageService.getLifeStandards());
    setLineConfigs(storageService.getLineConfigs());
    const latestRate = storageService.getUsdExchangeRate();
    setExchangeRate(latestRate);
    setExchangeRateInput(prev => {
      const parsedPrev = parseFloat(prev);
      return Number.isFinite(parsedPrev) && Math.abs(parsedPrev - latestRate) < 1e-6 ? prev : String(latestRate);
    });
    setPhotoVersion(v => v + 1);
  };

  useEffect(() => {
    loadDatabaseData();
    const unsub = storageService.subscribe(loadDatabaseData);
    return () => unsub();
  }, []);

  // Auto-seed 3D CAD renders for PIERCE PUNCH and IRONING PUNCH across all lines
  useEffect(() => {
    if (partMasters.length === 0) return;

    const loadResizedDataUrl = (assetUrl: string): Promise<string> =>
      new Promise(resolve => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onerror = () => resolve(assetUrl);
        img.onload = () => {
          try {
            const size = 640;
            const canvas = document.createElement('canvas');
            canvas.width = size;
            canvas.height = size;
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(img, 0, 0, size, size);
              resolve(canvas.toDataURL('image/jpeg', 0.86));
              return;
            }
          } catch {
            // fallback
          }
          resolve(assetUrl);
        };
        img.src = assetUrl;
      });

    let cancelled = false;

    const syncSeeded3dPhotos = async () => {
      const allPhotos = storageService.getAllPartWorkpiecePhotos();

      // Remove misplaced previous 3D CAD Studio seed from BURRING items if still present
      partMasters.forEach(pm => {
        const upperName = (pm.partName || '').toUpperCase();
        if (!upperName.includes('BURRING')) return;
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        const existingList = allPhotos[cleanKey];
        if (!Array.isArray(existingList)) return;
        existingList
          .filter(p => p.uploadedBy === '3D CAD Studio' && p.fileName === 'burring_punch_3d.jpg')
          .forEach(p => {
            storageService.deletePartWorkpiecePhoto(p.id);
          });
      });

      // Remove previous Louver Punch U/L CAD Studio seeds so the 4-fin-per-side renders replace them cleanly
      partMasters.forEach(pm => {
        const upperName = (pm.partName || '').toUpperCase();
        if (!upperName.includes('LOUVER PUNCH')) return;
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        const existingList = allPhotos[cleanKey];
        if (!Array.isArray(existingList)) return;
        existingList
          .filter(
            p =>
              p.uploadedBy === '3D CAD Studio' &&
              (p.fileName === 'louver_punch_u_cad_3d.jpg' || p.fileName === 'louver_punch_l_cad_3d.jpg')
          )
          .forEach(p => {
            storageService.deletePartWorkpiecePhoto(p.id);
          });
      });

      const latestPhotos = storageService.getAllPartWorkpiecePhotos();
      let burringV2AlreadySeeded = false;
      let louverFinsV2AlreadySeeded = false;
      try {
        burringV2AlreadySeeded = localStorage.getItem('fin_press_burring_3d_v2_seeded') === '1';
        louverFinsV2AlreadySeeded = localStorage.getItem('fin_press_louver_fins_v2_seeded') === '1';
      } catch {
        burringV2AlreadySeeded = false;
        louverFinsV2AlreadySeeded = false;
      }

      const missingPierce = partMasters.filter(pm => {
        const upperName = (pm.partName || '').toUpperCase();
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        return upperName.includes('PIERCE PUNCH') && cleanKey.length > 0 && !(cleanKey in latestPhotos);
      });
      const missingIroning = partMasters.filter(pm => {
        const upperName = (pm.partName || '').toUpperCase();
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        return upperName.includes('IRONING PUNCH') && cleanKey.length > 0 && !(cleanKey in latestPhotos);
      });
      const missingRowSlitBlade = partMasters.filter(pm => {
        const upperName = (pm.partName || '').toUpperCase();
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        const isRowSlitBlade = (upperName.includes('ROW SLIT') || upperName.includes('ROW SLID')) && upperName.includes('BLADE');
        return isRowSlitBlade && cleanKey.length > 0 && !(cleanKey in latestPhotos);
      });
      const missingBurring = partMasters.filter(pm => {
        const upperName = (pm.partName || '').toUpperCase();
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        if (!upperName.includes('BURRING') || cleanKey.length === 0) return false;
        const existing = latestPhotos[cleanKey];
        if (!(cleanKey in latestPhotos)) return true;
        return !burringV2AlreadySeeded && (!Array.isArray(existing) || existing.length === 0);
      });
      const missingCutOffPunch = partMasters.filter(pm => {
        const upperName = (pm.partName || '').toUpperCase();
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        return upperName.includes('CUT OFF PUNCH') && cleanKey.length > 0 && !(cleanKey in latestPhotos);
      });
      const missingCutOffDie = partMasters.filter(pm => {
        const upperName = (pm.partName || '').toUpperCase();
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        return upperName.includes('CUT OFF DIE') && cleanKey.length > 0 && !(cleanKey in latestPhotos);
      });
      const missingIroningDie = partMasters.filter(pm => {
        const upperName = (pm.partName || '').toUpperCase();
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        return upperName.includes('IRONING DIE') && cleanKey.length > 0 && !(cleanKey in latestPhotos);
      });
      const missingReflarePunch = partMasters.filter(pm => {
        const upperName = (pm.partName || '').toUpperCase();
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        return upperName.includes('REFLARE PUNCH') && cleanKey.length > 0 && !(cleanKey in latestPhotos);
      });
      const missingSideCut = partMasters.filter(pm => {
        const upperName = (pm.partName || '').toUpperCase();
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        const isSideCut = (upperName.includes('SIDE CUT') || upperName.includes('CUT SIDE')) && (upperName.includes('PUNCH') || upperName.includes('DIE'));
        return isSideCut && cleanKey.length > 0 && !(cleanKey in latestPhotos);
      });
      const missingHitchFeedPin = partMasters.filter(pm => {
        const upperName = (pm.partName || '').toUpperCase();
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        return upperName.includes('HITCH FEED PIN') && cleanKey.length > 0 && !(cleanKey in latestPhotos);
      });
      const missingSlitDie = partMasters.filter(pm => {
        const upperName = (pm.partName || '').toUpperCase();
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        return !upperName.includes('ROW SLIT') && !upperName.includes('ROW SLID') && upperName.includes('SLIT DIE') && cleanKey.length > 0 && !(cleanKey in latestPhotos);
      });
      const missingSlitPunch = partMasters.filter(pm => {
        const upperName = (pm.partName || '').toUpperCase();
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        return !upperName.includes('ROW SLIT') && !upperName.includes('ROW SLID') && (upperName.includes('SLIT PUNCH') || upperName.includes('SLIT PUNCE')) && cleanKey.length > 0 && !(cleanKey in latestPhotos);
      });
      const missingReflareDie = partMasters.filter(pm => {
        const upperName = (pm.partName || '').toUpperCase();
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        return upperName.includes('REFLARE DIE') && cleanKey.length > 0 && !(cleanKey in latestPhotos);
      });
      const missingLouverPunchU = partMasters.filter(pm => {
        const upperName = (pm.partName || '').toUpperCase().trim();
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        const isLouverU = upperName.includes('LOUVER PUNCH') && (upperName.includes('(U)') || upperName.endsWith(' U') || upperName.endsWith(' UP'));
        if (!isLouverU || cleanKey.length === 0) return false;
        const existing = latestPhotos[cleanKey];
        if (!(cleanKey in latestPhotos)) return true;
        return !louverFinsV2AlreadySeeded && (!Array.isArray(existing) || existing.length === 0);
      });
      const missingLouverPunchL = partMasters.filter(pm => {
        const upperName = (pm.partName || '').toUpperCase().trim();
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        const isLouverL = upperName.includes('LOUVER PUNCH') && (upperName.includes('(L)') || upperName.endsWith(' L') || upperName.endsWith(' DOWN'));
        if (!isLouverL || cleanKey.length === 0) return false;
        const existing = latestPhotos[cleanKey];
        if (!(cleanKey in latestPhotos)) return true;
        return !louverFinsV2AlreadySeeded && (!Array.isArray(existing) || existing.length === 0);
      });

      const s1AssetMap: Record<string, { src: string; fileName: string }> = {
        'DWG-S1-001': { src: s1PunchA3dImg, fileName: 's1_punch_a_3d.jpg' },
        'DWG-S1-002': { src: s1PunchB3dImg, fileName: 's1_punch_b_3d.jpg' },
        'DWG-S1-003': { src: s1PunchC3dImg, fileName: 's1_punch_c_3d.jpg' },
        'DWG-S1-004': { src: s1PunchD3dImg, fileName: 's1_punch_d_3d.jpg' },
        'DWG-S1-005': { src: s1PunchE3dImg, fileName: 's1_punch_e_3d.jpg' },
        'DWG-S1-006': { src: s1PunchF3dImg, fileName: 's1_punch_f_3d.jpg' },
        'DWG-S1-007': { src: s1PunchG3dImg, fileName: 's1_punch_g_3d.jpg' },
        'DWG-S1-008': { src: s1PunchH3dImg, fileName: 's1_punch_h_3d.jpg' },
        'DWG-S1-009': { src: s1DieA3dImg, fileName: 's1_die_a_3d.jpg' },
        'DWG-S1-010': { src: s1DieB3dImg, fileName: 's1_die_b_3d.jpg' },
        'DWG-S1-011': { src: s1DieC3dImg, fileName: 's1_die_c_3d.jpg' },
        'DWG-S1-012': { src: s1DieD3dImg, fileName: 's1_die_d_3d.jpg' },
        'DWG-S1-013': { src: s1DieE3dImg, fileName: 's1_die_e_3d.jpg' },
        'DWG-S1-014': { src: s1DieF3dImg, fileName: 's1_die_f_3d.jpg' },
        'DWG-CC-001': { src: ccPunchA3dImg, fileName: 'cc_punch_a_3d.jpg' },
        'DWG-CC-002': { src: ccPunchB3dImg, fileName: 'cc_punch_b_3d.jpg' },
        'DWG-CC-003': { src: ccPunchC3dImg, fileName: 'cc_punch_c_3d.jpg' },
        'DWG-CC-004': { src: ccPunchD3dImg, fileName: 'cc_punch_d_3d.jpg' },
        'DWG-CC-005': { src: ccPunchE3dImg, fileName: 'cc_punch_e_3d.jpg' },
        'DWG-CC-006': { src: ccPunchF3dImg, fileName: 'cc_punch_f_3d.jpg' },
        'DWG-CC-007': { src: ccDieA3dImg, fileName: 'cc_die_a_3d.jpg' },
        'DWG-CC-008': { src: ccDieB3dImg, fileName: 'cc_die_b_3d.jpg' },
        'DWG-CC-009': { src: ccDieC3dImg, fileName: 'cc_die_c_3d.jpg' },
        'DWG-CC-010': { src: ccDieD3dImg, fileName: 'cc_die_d_3d.jpg' },
        'DWG-CC-011': { src: ccDieE3dImg, fileName: 'cc_die_e_3d.jpg' },
        'DWG-CC-012': { src: ccDieF3dImg, fileName: 'cc_die_f_3d.jpg' },
        'DWG-S5-001': { src: s5PunchA3dImg, fileName: 's5_punch_a_3d.jpg' },
        'DWG-S5-002': { src: s5PunchB3dImg, fileName: 's5_punch_b_3d.jpg' },
        'DWG-S5-003': { src: s5PunchC3dImg, fileName: 's5_punch_c_3d.jpg' },
        'DWG-S5-004': { src: s5PunchD3dImg, fileName: 's5_punch_d_3d.jpg' },
        'DWG-S5-005': { src: s5DieA3dImg, fileName: 's5_die_a_3d.jpg' },
        'DWG-S5-006': { src: s5DieB3dImg, fileName: 's5_die_b_3d.jpg' },
        'DWG-S5-007': { src: s5DieC3dImg, fileName: 's5_die_c_3d.jpg' }
      };
      const missingS1Parts = partMasters.filter(pm => {
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        return cleanKey in s1AssetMap && !(cleanKey in latestPhotos);
      });

      if (
        missingPierce.length === 0 &&
        missingIroning.length === 0 &&
        missingRowSlitBlade.length === 0 &&
        missingBurring.length === 0 &&
        missingCutOffPunch.length === 0 &&
        missingCutOffDie.length === 0 &&
        missingIroningDie.length === 0 &&
        missingReflarePunch.length === 0 &&
        missingSideCut.length === 0 &&
        missingHitchFeedPin.length === 0 &&
        missingSlitDie.length === 0 &&
        missingSlitPunch.length === 0 &&
        missingReflareDie.length === 0 &&
        missingLouverPunchU.length === 0 &&
        missingLouverPunchL.length === 0 &&
        missingS1Parts.length === 0
      ) {
        try {
          if (!burringV2AlreadySeeded) localStorage.setItem('fin_press_burring_3d_v2_seeded', '1');
          if (!louverFinsV2AlreadySeeded) localStorage.setItem('fin_press_louver_fins_v2_seeded', '1');
        } catch {
          // safe fallback
        }
        return;
      }

      const [
        pierceDataUrl,
        ironingDataUrl,
        rowSlitBladeDataUrl,
        burringDataUrl,
        cutOffPunchDataUrl,
        cutOffDieDataUrl,
        ironingDieDataUrl,
        reflarePunchDataUrl,
        sideCutDataUrl,
        hitchFeedPinDataUrl,
        slitDieDataUrl,
        slitPunchDataUrl,
        reflareDieDataUrl,
        louverPunchUDataUrl,
        louverPunchLDataUrl
      ] = await Promise.all([
        missingPierce.length > 0 ? loadResizedDataUrl(piercePunch3dImg) : Promise.resolve(''),
        missingIroning.length > 0 ? loadResizedDataUrl(ironingPunch3dImg) : Promise.resolve(''),
        missingRowSlitBlade.length > 0 ? loadResizedDataUrl(rowSlitBlade3dImg) : Promise.resolve(''),
        missingBurring.length > 0 ? loadResizedDataUrl(burringPunch3dImg) : Promise.resolve(''),
        missingCutOffPunch.length > 0 ? loadResizedDataUrl(cutOffPunch3dImg) : Promise.resolve(''),
        missingCutOffDie.length > 0 ? loadResizedDataUrl(cutOffDie3dImg) : Promise.resolve(''),
        missingIroningDie.length > 0 ? loadResizedDataUrl(ironingDie3dImg) : Promise.resolve(''),
        missingReflarePunch.length > 0 ? loadResizedDataUrl(reflarePunch3dImg) : Promise.resolve(''),
        missingSideCut.length > 0 ? loadResizedDataUrl(sideCutPunchDie3dImg) : Promise.resolve(''),
        missingHitchFeedPin.length > 0 ? loadResizedDataUrl(hitchFeedPin3dImg) : Promise.resolve(''),
        missingSlitDie.length > 0 ? loadResizedDataUrl(slitDie3dImg) : Promise.resolve(''),
        missingSlitPunch.length > 0 ? loadResizedDataUrl(slitPunch3dImg) : Promise.resolve(''),
        missingReflareDie.length > 0 ? loadResizedDataUrl(reflareDie3dImg) : Promise.resolve(''),
        missingLouverPunchU.length > 0 ? loadResizedDataUrl(louverPunchU3dImg) : Promise.resolve(''),
        missingLouverPunchL.length > 0 ? loadResizedDataUrl(louverPunchL3dImg) : Promise.resolve('')
      ]);

      if (cancelled) return;

      const currentPhotos = storageService.getAllPartWorkpiecePhotos();
      missingPierce.forEach(pm => {
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        if (cleanKey in currentPhotos) return;
        storageService.savePartWorkpiecePhoto(cleanKey, {
          dataUrl: pierceDataUrl,
          fileName: 'pierce_punch_3d.jpg',
          caption: isEn ? `3D Model — ${pm.partName}` : `โมเดล 3D — ${pm.partName}`,
          uploadedBy: '3D CAD Studio',
          isPrimary: true
        });
      });
      missingIroning.forEach(pm => {
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        if (cleanKey in currentPhotos) return;
        storageService.savePartWorkpiecePhoto(cleanKey, {
          dataUrl: ironingDataUrl,
          fileName: 'ironing_punch_3d.jpg',
          caption: isEn ? `3D Model — ${pm.partName}` : `โมเดล 3D — ${pm.partName}`,
          uploadedBy: '3D CAD Studio',
          isPrimary: true
        });
      });
      missingRowSlitBlade.forEach(pm => {
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        if (cleanKey in currentPhotos) return;
        storageService.savePartWorkpiecePhoto(cleanKey, {
          dataUrl: rowSlitBladeDataUrl,
          fileName: 'row_slit_blade_3d.jpg',
          caption: isEn ? `3D Model — ${pm.partName}` : `โมเดล 3D — ${pm.partName}`,
          uploadedBy: '3D CAD Studio',
          isPrimary: true
        });
      });
      missingBurring.forEach(pm => {
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        const existing = currentPhotos[cleanKey];
        if ((cleanKey in currentPhotos) && (burringV2AlreadySeeded || (Array.isArray(existing) && existing.length > 0))) return;
        storageService.savePartWorkpiecePhoto(cleanKey, {
          dataUrl: burringDataUrl,
          fileName: 'burring_punch_cad_3d.jpg',
          caption: isEn ? `3D Model — ${pm.partName}` : `โมเดล 3D — ${pm.partName}`,
          uploadedBy: '3D CAD Studio',
          isPrimary: true
        });
      });
      missingCutOffPunch.forEach(pm => {
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        if (cleanKey in currentPhotos) return;
        storageService.savePartWorkpiecePhoto(cleanKey, {
          dataUrl: cutOffPunchDataUrl,
          fileName: 'cut_off_punch_cad_3d.jpg',
          caption: isEn ? `3D Model — ${pm.partName}` : `โมเดล 3D — ${pm.partName}`,
          uploadedBy: '3D CAD Studio',
          isPrimary: true
        });
      });
      missingCutOffDie.forEach(pm => {
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        if (cleanKey in currentPhotos) return;
        storageService.savePartWorkpiecePhoto(cleanKey, {
          dataUrl: cutOffDieDataUrl,
          fileName: 'cut_off_die_cad_3d.jpg',
          caption: isEn ? `3D Model — ${pm.partName}` : `โมเดล 3D — ${pm.partName}`,
          uploadedBy: '3D CAD Studio',
          isPrimary: true
        });
      });
      missingIroningDie.forEach(pm => {
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        if (cleanKey in currentPhotos) return;
        storageService.savePartWorkpiecePhoto(cleanKey, {
          dataUrl: ironingDieDataUrl,
          fileName: 'ironing_die_cad_3d.jpg',
          caption: isEn ? `3D Model — ${pm.partName}` : `โมเดล 3D — ${pm.partName}`,
          uploadedBy: '3D CAD Studio',
          isPrimary: true
        });
      });
      missingReflarePunch.forEach(pm => {
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        if (cleanKey in currentPhotos) return;
        storageService.savePartWorkpiecePhoto(cleanKey, {
          dataUrl: reflarePunchDataUrl,
          fileName: 'reflare_punch_cad_3d.jpg',
          caption: isEn ? `3D Model — ${pm.partName}` : `โมเดล 3D — ${pm.partName}`,
          uploadedBy: '3D CAD Studio',
          isPrimary: true
        });
      });
      missingSideCut.forEach(pm => {
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        if (cleanKey in currentPhotos) return;
        storageService.savePartWorkpiecePhoto(cleanKey, {
          dataUrl: sideCutDataUrl,
          fileName: 'side_cut_punch_die_cad_3d.jpg',
          caption: isEn ? `3D Model — ${pm.partName}` : `โมเดล 3D — ${pm.partName}`,
          uploadedBy: '3D CAD Studio',
          isPrimary: true
        });
      });
      missingHitchFeedPin.forEach(pm => {
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        if (cleanKey in currentPhotos) return;
        storageService.savePartWorkpiecePhoto(cleanKey, {
          dataUrl: hitchFeedPinDataUrl,
          fileName: 'hitch_feed_pin_cad_3d.jpg',
          caption: isEn ? `3D Model — ${pm.partName}` : `โมเดล 3D — ${pm.partName}`,
          uploadedBy: '3D CAD Studio',
          isPrimary: true
        });
      });
      missingSlitDie.forEach(pm => {
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        if (cleanKey in currentPhotos) return;
        storageService.savePartWorkpiecePhoto(cleanKey, {
          dataUrl: slitDieDataUrl,
          fileName: 'slit_die_cad_3d.jpg',
          caption: isEn ? `3D Model — ${pm.partName}` : `โมเดล 3D — ${pm.partName}`,
          uploadedBy: '3D CAD Studio',
          isPrimary: true
        });
      });
      missingSlitPunch.forEach(pm => {
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        if (cleanKey in currentPhotos) return;
        storageService.savePartWorkpiecePhoto(cleanKey, {
          dataUrl: slitPunchDataUrl,
          fileName: 'slit_punch_cad_3d.jpg',
          caption: isEn ? `3D Model — ${pm.partName}` : `โมเดล 3D — ${pm.partName}`,
          uploadedBy: '3D CAD Studio',
          isPrimary: true
        });
      });
      missingReflareDie.forEach(pm => {
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        if (cleanKey in currentPhotos) return;
        storageService.savePartWorkpiecePhoto(cleanKey, {
          dataUrl: reflareDieDataUrl,
          fileName: 'reflare_die_cad_3d.jpg',
          caption: isEn ? `3D Model — ${pm.partName}` : `โมเดล 3D — ${pm.partName}`,
          uploadedBy: '3D CAD Studio',
          isPrimary: true
        });
      });
      missingLouverPunchU.forEach(pm => {
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        const existing = currentPhotos[cleanKey];
        if ((cleanKey in currentPhotos) && (louverFinsV2AlreadySeeded || (Array.isArray(existing) && existing.length > 0))) return;
        storageService.savePartWorkpiecePhoto(cleanKey, {
          dataUrl: louverPunchUDataUrl,
          fileName: 'louver_punch_u_fins_3d.jpg',
          caption: isEn ? `3D Model — ${pm.partName}` : `โมเดล 3D — ${pm.partName}`,
          uploadedBy: '3D CAD Studio',
          isPrimary: true
        });
      });
      missingLouverPunchL.forEach(pm => {
        const cleanKey = (pm.partCode || '').trim().toUpperCase();
        const existing = currentPhotos[cleanKey];
        if ((cleanKey in currentPhotos) && (louverFinsV2AlreadySeeded || (Array.isArray(existing) && existing.length > 0))) return;
        storageService.savePartWorkpiecePhoto(cleanKey, {
          dataUrl: louverPunchLDataUrl,
          fileName: 'louver_punch_l_fins_3d.jpg',
          caption: isEn ? `3D Model — ${pm.partName}` : `โมเดล 3D — ${pm.partName}`,
          uploadedBy: '3D CAD Studio',
          isPrimary: true
        });
      });
      if (missingS1Parts.length > 0) {
        const s1Entries = await Promise.all(
          missingS1Parts.map(async pm => {
            const cleanKey = (pm.partCode || '').trim().toUpperCase();
            const asset = s1AssetMap[cleanKey];
            const dataUrl = await loadResizedDataUrl(asset.src);
            return { pm, cleanKey, fileName: asset.fileName, dataUrl };
          })
        );
        if (!cancelled) {
          const latestAfterS1 = storageService.getAllPartWorkpiecePhotos();
          s1Entries.forEach(({ pm, cleanKey, fileName, dataUrl }) => {
            if (cleanKey in latestAfterS1) return;
            storageService.savePartWorkpiecePhoto(cleanKey, {
              dataUrl,
              fileName,
              caption: isEn ? `3D Model — ${pm.partName}` : `โมเดล 3D — ${pm.partName}`,
              uploadedBy: '3D CAD Studio',
              isPrimary: true
            });
          });
        }
      }

      try {
        localStorage.setItem('fin_press_burring_3d_v2_seeded', '1');
        localStorage.setItem('fin_press_louver_fins_v2_seeded', '1');
      } catch {
        // safe fallback
      }

      setPhotoVersion(v => v + 1);
    };

    void syncSeeded3dPhotos();

    return () => {
      cancelled = true;
    };
  }, [partMasters, isEn]);

  const convertThbToUsd = (thb: number, rate: number): number =>
    thb > 0 && rate > 0 ? Number((thb / rate).toFixed(2)) : 0;

  const convertUsdToThb = (usd: number, rate: number): number =>
    usd > 0 && rate > 0 ? Number((usd * rate).toFixed(2)) : 0;

  const handleExchangeRateInputChange = (raw: string) => {
    setExchangeRateInput(raw);
    const parsed = parseFloat(raw);
    if (Number.isFinite(parsed) && parsed > 0) {
      const normalized = Number(parsed.toFixed(4));
      setExchangeRate(normalized);
      storageService.saveSettings({ usdExchangeRate: normalized });
    }
  };

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setToastMessage({ type, text });
    setTimeout(() => setToastMessage(null), 4000);
  };

  // Build unified items from database
  const unifiedItems = useMemo<UnifiedPartMasterRow[]>(() => {
    const e1Config = lineConfigs.find(l => l.lineId === 'E1');
    const e2Config = lineConfigs.find(l => l.lineId === 'E2');
    const e3_1Config = lineConfigs.find(l => l.lineId === 'E3-1');
    const e3_2Config = lineConfigs.find(l => l.lineId === 'E3-2');
    const e3_3Config = lineConfigs.find(l => l.lineId === 'E3-3');
    const e4Config = lineConfigs.find(l => l.lineId === 'E4');
    const e5Config = lineConfigs.find(l => l.lineId === 'E5');

    return partMasters.map((pm, idx) => {
      const ls = lifeStandards.find(s => (s as any).partCode === pm.partCode || s.configKey?.partCode === pm.partCode || s.id === pm.partCode);
      
      const pmInstall = (pm as any).installQty || {};
      const qE1 = e1Config?.installedPartQuantities?.[pm.partCode] ?? pmInstall.e1 ?? 0;
      const qE2 = e2Config?.installedPartQuantities?.[pm.partCode] ?? pmInstall.e2 ?? 0;
      const qE3_1 = e3_1Config?.installedPartQuantities?.[pm.partCode] ?? pmInstall.e3_1 ?? 0;
      const qE3_2 = e3_2Config?.installedPartQuantities?.[pm.partCode] ?? pmInstall.e3_2 ?? 0;
      const qE3_3 = e3_3Config?.installedPartQuantities?.[pm.partCode] ?? pmInstall.e3_3 ?? 0;
      const qE4 = e4Config?.installedPartQuantities?.[pm.partCode] ?? pmInstall.e4 ?? 0;
      const qE5 = e5Config?.installedPartQuantities?.[pm.partCode] ?? pmInstall.e5 ?? 0;
      const sumLines = qE1 + qE2 + qE3_1 + qE3_2 + qE3_3 + qE4 + qE5;
      const totalQty = sumLines > 0 ? sumLines : (pmInstall.totalQty ?? 0);

      const defaultSpecs = getPartDefaultSpecs(pm.partName);

      const newSpecNum = typeof (pm as any).newSpecMm === 'number'
        ? (pm as any).newSpecMm
        : typeof (ls as any)?.newSpecMm === 'number'
          ? (ls as any).newSpecMm
          : defaultSpecs.newSpecMm;

      const scrapLimitNum = typeof (pm as any).scrapLimitMm === 'number'
        ? (pm as any).scrapLimitMm
        : typeof (ls as any)?.scrapLimitMm === 'number'
          ? (ls as any).scrapLimitMm
          : typeof (ls as any)?.lowerSpecScrapLimit === 'number'
            ? Number((ls as any).lowerSpecScrapLimit) || defaultSpecs.scrapLimitMm
            : defaultSpecs.scrapLimitMm;

      const pmRegrind = (pm as any).regrindStandard;
      const perGrind = pmRegrind?.perGrindMm || (ls as any)?.regrindStandard?.oneTimeRegrindMm || (ls as any)?.oneTimeRegrindMm || defaultSpecs.perGrindMm;
      const isDisposable = perGrind.toString().toLowerCase().includes('dispose') || pm.maintenanceType === 'DISPOSE';

      const matrixCalc = calculateRegrindMatrix(newSpecNum, scrapLimitNum, perGrind);
      const totalGrind = pmRegrind?.totalGrindMm || (ls as any)?.regrindStandard?.totalRegrindMm || (ls as any)?.totalRegrindMm || matrixCalc.totalGrindMm;
      const maxCycles = pmRegrind?.regrindCycles ?? (ls as any)?.regrindStandard?.maxRegrindCount ?? (ls as any)?.maxRegrindCount ?? matrixCalc.regrindCycles;
      const note = pmRegrind?.note || (ls as any)?.specialNotes || (ls as any)?.notes || defaultSpecs.note;

      const pmShot = (pm as any).shotLifeCycle;
      const e1_shot = pmShot?.e1_pcm !== undefined ? normalizeToMillion(pmShot.e1_pcm) : (qE1 > 0 ? normalizeToMillion((ls as any)?.shotLifeStandards?.['E1'] ?? 5.0) : undefined);
      const e2_shot = pmShot?.e2_gold !== undefined ? normalizeToMillion(pmShot.e2_gold) : (qE2 > 0 ? normalizeToMillion((ls as any)?.shotLifeStandards?.['E2'] ?? 5.0) : undefined);
      const e3_1_shot = pmShot?.e3_1_pcm !== undefined ? normalizeToMillion(pmShot.e3_1_pcm) : (qE3_1 > 0 ? normalizeToMillion((ls as any)?.shotLifeStandards?.['E3-1'] ?? 5.0) : undefined);
      const e3_2_shot = pmShot?.e3_2_gold !== undefined ? normalizeToMillion(pmShot.e3_2_gold) : (qE3_2 > 0 ? normalizeToMillion((ls as any)?.shotLifeStandards?.['E3-2'] ?? 5.0) : undefined);
      const e3_3_shot = pmShot?.e3_3_gold !== undefined ? normalizeToMillion(pmShot.e3_3_gold) : (qE3_3 > 0 ? normalizeToMillion((ls as any)?.shotLifeStandards?.['E3-3'] ?? 5.0) : undefined);
      const e4_shot = pmShot?.e4_bare !== undefined ? normalizeToMillion(pmShot.e4_bare) : (qE4 > 0 ? normalizeToMillion((ls as any)?.shotLifeStandards?.['E4'] ?? 4.0) : undefined);
      const e5_shot = pmShot?.e5_bare !== undefined ? normalizeToMillion(pmShot.e5_bare) : (qE5 > 0 ? normalizeToMillion((ls as any)?.shotLifeStandards?.['E5'] ?? 4.0) : undefined);

      const applicableLines: string[] = (pm as any).applicableLines || [];
      if (applicableLines.length === 0) {
        if (qE1 > 0) applicableLines.push('E1');
        if (qE2 > 0) applicableLines.push('E2');
        if (qE3_1 > 0) applicableLines.push('E3-1');
        if (qE3_2 > 0) applicableLines.push('E3-2');
        if (qE3_3 > 0) applicableLines.push('E3-3');
        if (qE4 > 0) applicableLines.push('E4');
        if (qE5 > 0) applicableLines.push('E5');
      }

      const rawThb = pm.purchasePriceThb || (pm as any).unitPriceThb || (pm.unitCostThb > 0 ? pm.unitCostThb : 0);
      const rawUsd = pm.purchasePriceUsd || (pm as any).unitPriceUsd || 0;
      const resolvedThb = rawThb > 0 ? rawThb : (rawUsd > 0 ? convertUsdToThb(rawUsd, exchangeRate) : undefined);
      const resolvedUsd = rawUsd > 0 ? rawUsd : (rawThb > 0 ? convertThbToUsd(rawThb, exchangeRate) : 0);

      return {
        no: idx + 1,
        partCode: pm.partCode,
        partName: pm.partName,
        stage: pm.stageName || deriveLogicalStage(pm.partName, pm.stageName),
        drawingNo: (pm as any).drawingNumber || pm.partCode,
        material: (pm as any).material || 'SKD11 / Carbide',
        maintenanceType: isDisposable ? 'DISPOSE' : 'REGRIND',
        newSpecMm: newSpecNum,
        scrapLimitMm: scrapLimitNum,
        applicableLines,
        installQty: {
          e1: qE1 || undefined,
          e2: qE2 || undefined,
          e3_1: qE3_1 || undefined,
          e3_2: qE3_2 || undefined,
          e3_3: qE3_3 || undefined,
          e4: qE4 || undefined,
          e5: qE5 || undefined,
          totalQty
        },
        shotLifeCycle: {
          e1_pcm: e1_shot,
          e2_gold: e2_shot,
          e3_1_pcm: e3_1_shot,
          e3_2_gold: e3_2_shot,
          e3_3_gold: e3_3_shot,
          e4_bare: e4_shot,
          e5_bare: e5_shot,
          partsSpec: `${newSpecNum.toFixed(2)} mm`,
          lowerSpecScrapLimit: `${scrapLimitNum.toFixed(2)} mm`
        },
        regrindStandard: {
          perGrindMm: perGrind,
          totalGrindMm: totalGrind,
          regrindCycles: maxCycles,
          note
        },
        purchasePriceThb: resolvedThb,
        purchasePriceUsd: resolvedUsd,
        expectedShotLife: pm.expectedShotLife,
        supplier: pm.supplier || 'KISUNG'
      };
    });
  }, [partMasters, lifeStandards, lineConfigs, exchangeRate]);

  // Extract all unique stages (combining custom stage groups and active item stages)
  const allStages = useMemo(() => {
    const rawGroups = storageService.getStageGroups();
    const seen = new Set<string>();
    const uniqueList: string[] = [];

    // First add managed groups
    rawGroups.forEach(g => {
      const normalized = g.trim().toUpperCase();
      if (normalized && !seen.has(normalized)) {
        seen.add(normalized);
        uniqueList.push(g.trim());
      }
    });

    // Then add any stages from items that aren't in groups yet
    unifiedItems.forEach(item => {
      if (item.stage && item.stage !== '-') {
        const normalized = item.stage.trim().toUpperCase();
        if (!seen.has(normalized)) {
          seen.add(normalized);
          uniqueList.push(item.stage.trim());
        }
      }
    });

    return sortStagesInOrder(uniqueList);
  }, [unifiedItems, partMasters]); // Added partMasters to dependency to ensure update on notify

  // Filtered master items
  const filteredItems = useMemo(() => {
    return unifiedItems.filter(item => {
      // Stage filter
      if (selectedStage !== 'ALL') {
        const matchExact = item.stage.toUpperCase() === selectedStage.toUpperCase();
        if (!matchExact) {
          return false;
        }
      }

      // Line filter
      if (selectedLineFilter !== 'ALL') {
        const qtyMap: Record<string, number | undefined> = {
          'E1': item.installQty.e1,
          'E2': item.installQty.e2,
          'E3-1': item.installQty.e3_1,
          'E3-2': item.installQty.e3_2,
          'E3-3': item.installQty.e3_3,
          'E4': item.installQty.e4,
          'E5': item.installQty.e5,
        };
        const lineQty = qtyMap[selectedLineFilter];
        if (!lineQty || lineQty <= 0) return false;
      }

      // Regrind only filter
      if (showRegrindOnly && (item.regrindStandard?.perGrindMm === '-' || item.regrindStandard?.perGrindMm?.includes('Dispose'))) {
        return false;
      }

      // Text search
      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase();
        const matchName = item.partName.toLowerCase().includes(term);
        const matchCode = item.partCode.toLowerCase().includes(term);
        const matchStage = item.stage.toLowerCase().includes(term);
        const matchNo = item.no.toString() === term;
        return matchName || matchCode || matchStage || matchNo;
      }

      return true;
    });
  }, [unifiedItems, selectedStage, selectedLineFilter, showRegrindOnly, searchTerm]);

  // Save new part entered via inline top row
  const handleSaveNewRowInline = () => {
    if (!newRowData.partName.trim()) {
      showToast(isEn ? 'Please enter a valid Part Name.' : 'กรุณาระบุ Part Name ให้ครบถ้วน', 'error');
      return;
    }

    const code = newRowData.partCode.trim() 
      ? newRowData.partCode.trim().toUpperCase() 
      : `P-${Date.now().toString().slice(-5)}`;
    
    if (partMasters.some(p => p.partCode.toUpperCase() === code)) {
      showToast(isEn ? `Part "${newRowData.partName}" already exists in the master catalog.` : `รายการ ${newRowData.partName} มีอยู่ในระบบแล้ว`, 'error');
      return;
    }

    const isDispose = newRowData.perGrindMm.toString().toLowerCase().includes('dispose');
    const newMaster: PartMaster = {
      partCode: code,
      partName: newRowData.partName.trim(),
      partNameTh: newRowData.partName.trim(),
      stageName: newRowData.stage,
      category: 'PUNCH',
      drawingNumber: code,
      unit: 'PCS',
      unitCostThb: newRowData.purchasePriceThb || 0,
      tubeSizeCompat: 'BOTH',
      purchasePriceThb: newRowData.purchasePriceThb,
      purchasePriceUsd: newRowData.purchasePriceUsd,
      expectedShotLife: newRowData.expectedShotLife,
      supplier: newRowData.supplier || 'KISUNG',
      maintenanceType: isDispose ? 'DISPOSE' : 'REGRIND'
    };
    (newMaster as any).newSpecMm = newRowData.newSpecMm;
    (newMaster as any).scrapLimitMm = newRowData.scrapLimitMm;
    (newMaster as any).regrindStandard = {
      perGrindMm: newRowData.perGrindMm,
      totalGrindMm: newRowData.totalGrindMm,
      regrindCycles: newRowData.regrindCycles,
      note: newRowData.note.trim()
    };
    (newMaster as any).shotLifeCycle = {
      e1_pcm: newRowData.e1_pcm,
      e2_gold: newRowData.e2_gold,
      e3_1_pcm: newRowData.e3_1_pcm,
      e3_2_gold: newRowData.e3_2_gold,
      e3_3_gold: newRowData.e3_3_gold,
      e4_bare: newRowData.e4_bare,
      e5_bare: newRowData.e5_bare,
      partsSpec: `${Number(newRowData.newSpecMm || 0).toFixed(2)} mm`,
      lowerSpecScrapLimit: `${Number(newRowData.scrapLimitMm || 0).toFixed(2)} mm`
    };
    const newLifeStd: PartLifeStandard = {
      id: `STD-ALL-${code}`,
      configKey: {
        lineId: 'ALL',
        configurationId: `CFG-ALL-${code}`,
        dieCode: 'FD-ALL',
        finType: 'Slit (half)',
        material: 'PCM' as any,
        thicknessMm: 0.10,
        tubeSize: 'Ø7' as any,
        partCode: code,
        position: 'ALL',
        effectiveDate: new Date().toISOString().substring(0, 10)
      },
      compositeKeyString: `ALL|PCM|0.10mm|Ø7|${code}`,
      partName: newRowData.partName.trim(),
      stagePunchDie: newRowData.stage,
      lifeLimitShots: millionToShots(newRowData.e1_pcm),
      regrindDepthPerTime: parseFloat(newRowData.perGrindMm) || 0.05,
      maxTotalGrindingLimit: parseFloat(newRowData.totalGrindMm) || 0.50,
      standardShimThickness: 0.20,
      notes: newRowData.note.trim(),
      regrindStandard: {
        oneTimeRegrindMm: newRowData.perGrindMm,
        totalRegrindMm: newRowData.totalGrindMm,
        maxRegrindCount: typeof newRowData.regrindCycles === 'number' ? newRowData.regrindCycles : 10,
        disposeAfterUse: isDispose,
        regrindIntervalNote: newRowData.note.trim()
      },
      createdBy: 'Die Engineer Admin',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    (newLifeStd as any).shotLifeStandards = {
      'E1': millionToShots(newRowData.e1_pcm),
      'E2': millionToShots(newRowData.e2_gold),
      'E3-1': millionToShots(newRowData.e3_1_pcm),
      'E3-2': millionToShots(newRowData.e3_2_gold),
      'E3-3': millionToShots(newRowData.e3_3_gold),
      'E4': millionToShots(newRowData.e4_bare),
      'E5': millionToShots(newRowData.e5_bare),
    };
    (newLifeStd as any).scrapLimit = `${newRowData.scrapLimitMm.toFixed(2)}`;
    (newLifeStd as any).newSpecMm = newRowData.newSpecMm;
    (newLifeStd as any).scrapLimitMm = newRowData.scrapLimitMm;

    storageService.savePartMaster(newMaster);
    storageService.saveLifeStandard(newLifeStd);

    showToast(isEn ? `Added new part ${newMaster.partName} (${newMaster.partCode}) to Part Master.` : `เพิ่มชิ้นส่วนใหม่ ${newMaster.partName} (${newMaster.partCode}) บันทึกลงตารางสำเร็จแล้ว`);
    setIsAddingInline(false);
    setNewRowData({
      stage: 'Stage 1: Piercing & Burring',
      partName: '',
      partCode: '',
      e1_pcm: 5.0,
      e2_gold: 5.0,
      e3_1_pcm: 5.0,
      e3_2_gold: 5.0,
      e3_3_gold: 5.0,
      e4_bare: 4.0,
      e5_bare: 4.0,
      newSpecMm: 46.20,
      scrapLimitMm: 44.80,
      perGrindMm: '0.10 mm',
      totalGrindMm: '1.40',
      regrindCycles: 14 as number | string,
      note: 'Standard regular sharpen',
      purchasePriceThb: 0,
      purchasePriceUsd: 0,
      expectedShotLife: 15.0,
      supplier: ''
    });
    loadDatabaseData();
  };

  // Start inline editing of an existing row
  const handleStartInlineEdit = (item: UnifiedPartMasterRow) => {
    setInlineEditingPartCode(item.partCode);
    setInlineEditRowData({
      partCode: item.partCode,
      partName: item.partName,
      stage: item.stage,
      e1_pcm: item.shotLifeCycle.e1_pcm ?? 5.0,
      e2_gold: item.shotLifeCycle.e2_gold ?? 5.0,
      e3_1_pcm: item.shotLifeCycle.e3_1_pcm ?? 5.0,
      e3_2_gold: item.shotLifeCycle.e3_2_gold ?? 5.0,
      e3_3_gold: item.shotLifeCycle.e3_3_gold ?? 5.0,
      e4_bare: item.shotLifeCycle.e4_bare ?? 4.0,
      e5_bare: item.shotLifeCycle.e5_bare ?? 4.0,
      newSpecMm: item.newSpecMm ?? 46.20,
      scrapLimitMm: item.scrapLimitMm ?? 44.80,
      perGrindMm: item.regrindStandard?.perGrindMm ?? '0.10 mm',
      totalGrindMm: item.regrindStandard?.totalGrindMm ?? '1.40',
      regrindCycles: item.regrindStandard?.regrindCycles ?? 14,
      note: item.regrindStandard?.note ?? '',
      purchasePriceThb: item.purchasePriceThb ?? 0,
      purchasePriceUsd: item.purchasePriceUsd ?? 0,
      expectedShotLife: item.expectedShotLife ?? 15,
      supplier: item.supplier ?? ''
    });
  };

  // Save inline edit for a row
  const handleSaveInlineEdit = () => {
    if (!inlineEditRowData) return;
    const perGrindStr = String(inlineEditRowData.perGrindMm ?? '').trim();
    const totalGrindStr = String(inlineEditRowData.totalGrindMm ?? '').trim();
    const isDispose = perGrindStr.toLowerCase().includes('dispose');
    const isNonRegrind = isDispose || perGrindStr === '-' || totalGrindStr === '-';
    const specNum = Number(inlineEditRowData.newSpecMm);
    const scrapNum = Number(inlineEditRowData.scrapLimitMm);
    const cleanNewSpec = Number.isFinite(specNum) ? specNum : 0;
    const cleanScrap = Number.isFinite(scrapNum) ? scrapNum : 0;
    const stepTokens = extractNumericTokens(perGrindStr);
    const minStepNum = isNonRegrind ? 0 : (stepTokens.length > 0 ? Math.min(...stepTokens) : 0.10);
    const maxTotalNum = isNonRegrind
      ? 0
      : (cleanNewSpec > cleanScrap ? Number((cleanNewSpec - cleanScrap).toFixed(2)) : (parseFloat(totalGrindStr) || 0));
    const parsedMaxCycles = parseMaxRegrindCycles(inlineEditRowData.regrindCycles, isNonRegrind);

    const ls = lifeStandards.find(s => (s as any).partCode === inlineEditRowData.partCode || s.configKey?.partCode === inlineEditRowData.partCode || s.id === inlineEditRowData.partCode);
    if (ls) {
      const updatedLs: any = {
        ...ls,
        isUserModified: true,
        partName: inlineEditRowData.partName,
        stagePunchDie: inlineEditRowData.stage,
        lifeLimitShots: millionToShots(inlineEditRowData.e1_pcm),
        regrindDepthPerTime: minStepNum,
        maxTotalGrindingLimit: maxTotalNum,
        notes: inlineEditRowData.note,
        regrindStandard: {
          ...ls.regrindStandard,
          oneTimeRegrindMm: isDispose ? 'Dispose of after 1 use' : perGrindStr,
          totalRegrindMm: isNonRegrind ? '-' : maxTotalNum.toFixed(2),
          maxTotalGrindingLimit: maxTotalNum,
          regrindDepthPerTime: minStepNum,
          maxRegrindCount: parsedMaxCycles,
          disposeAfterUse: isDispose,
          regrindIntervalNote: inlineEditRowData.note
        },
        shotLifeStandards: {
          'E1': millionToShots(inlineEditRowData.e1_pcm),
          'E2': millionToShots(inlineEditRowData.e2_gold),
          'E3-1': millionToShots(inlineEditRowData.e3_1_pcm),
          'E3-2': millionToShots(inlineEditRowData.e3_2_gold),
          'E3-3': millionToShots(inlineEditRowData.e3_3_gold),
          'E4': millionToShots(inlineEditRowData.e4_bare),
          'E5': millionToShots(inlineEditRowData.e5_bare),
        },
        newSpecMm: cleanNewSpec,
        scrapLimitMm: cleanScrap,
        scrapLimit: `${cleanScrap}`
      };
      storageService.saveLifeStandard(updatedLs);
    } else {
      const code = inlineEditRowData.partCode;
      const newLs: any = {
        id: `STD-ALL-${code}`,
        isUserModified: true,
        configKey: {
          lineId: 'ALL',
          configurationId: `CFG-ALL-${code}`,
          dieCode: 'FD-ALL',
          finType: 'Slit (half)',
          material: 'PCM' as any,
          thicknessMm: 0.10,
          tubeSize: 'Ø7' as any,
          partCode: code,
          position: 'ALL',
          effectiveDate: new Date().toISOString().substring(0, 10)
        },
        compositeKeyString: `ALL|PCM|0.10mm|Ø7|${code}`,
        partName: inlineEditRowData.partName,
        stagePunchDie: inlineEditRowData.stage,
        lifeLimitShots: millionToShots(inlineEditRowData.e1_pcm),
        regrindDepthPerTime: minStepNum,
        maxTotalGrindingLimit: maxTotalNum,
        standardShimThickness: 0.20,
        notes: inlineEditRowData.note,
        regrindStandard: {
          oneTimeRegrindMm: isDispose ? 'Dispose of after 1 use' : perGrindStr,
          totalRegrindMm: isNonRegrind ? '-' : maxTotalNum.toFixed(2),
          maxTotalGrindingLimit: maxTotalNum,
          regrindDepthPerTime: minStepNum,
          maxRegrindCount: parsedMaxCycles,
          disposeAfterUse: isDispose,
          regrindIntervalNote: inlineEditRowData.note
        },
        shotLifeStandards: {
          'E1': millionToShots(inlineEditRowData.e1_pcm),
          'E2': millionToShots(inlineEditRowData.e2_gold),
          'E3-1': millionToShots(inlineEditRowData.e3_1_pcm),
          'E3-2': millionToShots(inlineEditRowData.e3_2_gold),
          'E3-3': millionToShots(inlineEditRowData.e3_3_gold),
          'E4': millionToShots(inlineEditRowData.e4_bare),
          'E5': millionToShots(inlineEditRowData.e5_bare),
        },
        newSpecMm: cleanNewSpec,
        scrapLimitMm: cleanScrap,
        scrapLimit: `${cleanScrap}`,
        createdBy: 'System Admin',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      storageService.saveLifeStandard(newLs);
    }

    const pm = partMasters.find(p => p.partCode === inlineEditRowData.partCode);
    if (pm) {
      const updatedPm: any = {
        ...pm,
        isUserModified: true,
        partName: inlineEditRowData.partName,
        partNameTh: inlineEditRowData.partName,
        stageName: inlineEditRowData.stage,
        unitCostThb: Number(inlineEditRowData.purchasePriceThb) || 0,
        purchasePriceThb: Number(inlineEditRowData.purchasePriceThb) || 0,
        purchasePriceUsd: Number(inlineEditRowData.purchasePriceUsd) || 0,
        expectedShotLife: inlineEditRowData.expectedShotLife,
        supplier: inlineEditRowData.supplier,
        maintenanceType: isNonRegrind ? 'DISPOSE' : 'REGRIND',
        newSpecMm: cleanNewSpec,
        scrapLimitMm: cleanScrap,
        regrindStandard: {
          perGrindMm: isDispose ? 'Dispose of after 1 use' : perGrindStr,
          totalGrindMm: isNonRegrind ? '-' : (totalGrindStr || maxTotalNum.toFixed(2)),
          regrindCycles: isNonRegrind ? (isDispose ? 'Dispose' : '-') : inlineEditRowData.regrindCycles,
          note: inlineEditRowData.note
        },
        shotLifeCycle: {
          e1_pcm: inlineEditRowData.e1_pcm,
          e2_gold: inlineEditRowData.e2_gold,
          e3_1_pcm: inlineEditRowData.e3_1_pcm,
          e3_2_gold: inlineEditRowData.e3_2_gold,
          e3_3_gold: inlineEditRowData.e3_3_gold,
          e4_bare: inlineEditRowData.e4_bare,
          e5_bare: inlineEditRowData.e5_bare,
          partsSpec: `${cleanNewSpec.toFixed(2)} mm`,
          lowerSpecScrapLimit: `${cleanScrap.toFixed(2)} mm`
        }
      };
      storageService.savePartMaster(updatedPm);
    }

    showToast(isEn ? `Saved changes for ${inlineEditRowData.partName} (${inlineEditRowData.partCode}).` : `บันทึกการแก้ไข ${inlineEditRowData.partName} (${inlineEditRowData.partCode}) และอัปเดตข้อมูลทั้งระบบแล้ว`);
    setInlineEditingPartCode(null);
    setInlineEditRowData(null);
    loadDatabaseData();
  };

  // Table Edit Mode Handlers
  const handleStartEdit = () => {
    const values: Record<string, any> = {};
    unifiedItems.forEach(item => {
      values[item.partCode] = {
        partName: item.partName,
        stage: item.stage,
        e1_pcm: item.shotLifeCycle.e1_pcm ?? 5.0,
        e2_gold: item.shotLifeCycle.e2_gold ?? 5.0,
        e3_1_pcm: item.shotLifeCycle.e3_1_pcm ?? 5.0,
        e3_2_gold: item.shotLifeCycle.e3_2_gold ?? 5.0,
        e3_3_gold: item.shotLifeCycle.e3_3_gold ?? 5.0,
        e4_bare: item.shotLifeCycle.e4_bare ?? 4.0,
        e5_bare: item.shotLifeCycle.e5_bare ?? 4.0,
        newSpecMm: item.newSpecMm ?? 46.20,
        scrapLimitMm: item.scrapLimitMm ?? 44.80,
        perGrindMm: item.regrindStandard?.perGrindMm ?? '0.10 mm',
        totalGrindMm: item.regrindStandard?.totalGrindMm ?? '1.40',
        regrindCycles: item.regrindStandard?.regrindCycles ?? 14,
        note: item.regrindStandard?.note ?? '',
        purchasePriceThb: item.purchasePriceThb ?? 0,
        purchasePriceUsd: item.purchasePriceUsd ?? 0,
        expectedShotLife: item.expectedShotLife ?? 15,
        supplier: item.supplier ?? ''
      };
    });
    setEditValues(values);
    setIsEditing(true);
    setHasUnsavedChanges(false);
  };

  const confirmDiscardEdit = () => {
    setIsDiscardConfirmOpen(false);
    setIsEditing(false);
    setEditValues({});
    setHasUnsavedChanges(false);
  };

  const handleCancelEdit = () => {
    if (hasUnsavedChanges) {
      setIsDiscardConfirmOpen(true);
      return;
    }
    confirmDiscardEdit();
  };

  const handleCellEditChange = (partCode: string, field: string, val: any) => {
    setEditValues(prev => {
      const row = prev[partCode] || {};
      const updatedRow = { ...row, [field]: val };
      
      // Bidirectional auto-conversion: THB <-> USD using configured Exchange Rate
      if (field === 'purchasePriceThb') {
        const thb = Number(val) || 0;
        updatedRow.purchasePriceUsd = convertThbToUsd(thb, exchangeRate);
      } else if (field === 'purchasePriceUsd') {
        const usd = Number(val) || 0;
        updatedRow.purchasePriceThb = convertUsdToThb(usd, exchangeRate);
      }
      
      return {
        ...prev,
        [partCode]: updatedRow
      };
    });
    setHasUnsavedChanges(true);
  };

  const handleSaveBatchEdit = () => {
    try {
      const updatedParts = [...partMasters];
      const updatedStds = [...lifeStandards];

      updatedParts.forEach((pm, idx) => {
        const rowEdit = editValues[pm.partCode];
        if (rowEdit) {
          const perGrindStr = String(rowEdit.perGrindMm ?? '').trim();
          const totalGrindStr = String(rowEdit.totalGrindMm ?? '').trim();
          const isDispose = perGrindStr.toLowerCase().includes('dispose');
          const isNonRegrind = isDispose || perGrindStr === '-' || totalGrindStr === '-';
          const specNum = Number(rowEdit.newSpecMm);
          const scrapNum = Number(rowEdit.scrapLimitMm);
          const cleanNewSpec = Number.isFinite(specNum) ? specNum : 0;
          const cleanScrap = Number.isFinite(scrapNum) ? scrapNum : 0;
          const stepTokens = extractNumericTokens(perGrindStr);
          const minStepNum = isNonRegrind ? 0 : (stepTokens.length > 0 ? Math.min(...stepTokens) : 0.10);
          const maxTotalNum = isNonRegrind
            ? 0
            : (cleanNewSpec > cleanScrap ? Number((cleanNewSpec - cleanScrap).toFixed(2)) : (parseFloat(totalGrindStr) || 0));
          const parsedMaxCycles = parseMaxRegrindCycles(rowEdit.regrindCycles, isNonRegrind);

          const updatedPm: any = {
            ...pm,
            partName: rowEdit.partName,
            partNameTh: rowEdit.partName,
            stageName: rowEdit.stage,
            unitCostThb: Number(rowEdit.purchasePriceThb) || 0,
            purchasePriceThb: Number(rowEdit.purchasePriceThb) || 0,
            purchasePriceUsd: Number(rowEdit.purchasePriceUsd) || 0,
            expectedShotLife: rowEdit.expectedShotLife,
            supplier: rowEdit.supplier,
            maintenanceType: isNonRegrind ? 'DISPOSE' : 'REGRIND',
            newSpecMm: cleanNewSpec,
            scrapLimitMm: cleanScrap,
            regrindStandard: {
              perGrindMm: isDispose ? 'Dispose of after 1 use' : perGrindStr,
              totalGrindMm: isNonRegrind ? '-' : (totalGrindStr || maxTotalNum.toFixed(2)),
              regrindCycles: isNonRegrind ? (isDispose ? 'Dispose' : '-') : rowEdit.regrindCycles,
              note: rowEdit.note
            },
            shotLifeCycle: {
              e1_pcm: rowEdit.e1_pcm,
              e2_gold: rowEdit.e2_gold,
              e3_1_pcm: rowEdit.e3_1_pcm,
              e3_2_gold: rowEdit.e3_2_gold,
              e3_3_gold: rowEdit.e3_3_gold,
              e4_bare: rowEdit.e4_bare,
              e5_bare: rowEdit.e5_bare,
              partsSpec: `${cleanNewSpec.toFixed(2)} mm`,
              lowerSpecScrapLimit: `${cleanScrap.toFixed(2)} mm`
            }
          };

          updatedParts[idx] = updatedPm;

          const lsIdx = updatedStds.findIndex(s => (s as any).partCode === pm.partCode || s.configKey?.partCode === pm.partCode || s.id === pm.partCode);
          if (lsIdx >= 0) {
            const ls = updatedStds[lsIdx];
            const updatedLs: any = {
              ...ls,
              partName: rowEdit.partName,
              stagePunchDie: rowEdit.stage,
              lifeLimitShots: millionToShots(rowEdit.e1_pcm),
              regrindDepthPerTime: minStepNum,
              maxTotalGrindingLimit: maxTotalNum,
              notes: rowEdit.note,
              regrindStandard: {
                ...ls.regrindStandard,
                oneTimeRegrindMm: isDispose ? 'Dispose of after 1 use' : perGrindStr,
                totalRegrindMm: isNonRegrind ? '-' : maxTotalNum.toFixed(2),
                maxTotalGrindingLimit: maxTotalNum,
                regrindDepthPerTime: minStepNum,
                maxRegrindCount: parsedMaxCycles,
                disposeAfterUse: isDispose,
                regrindIntervalNote: rowEdit.note
              },
              shotLifeStandards: {
                'E1': millionToShots(rowEdit.e1_pcm),
                'E2': millionToShots(rowEdit.e2_gold),
                'E3-1': millionToShots(rowEdit.e3_1_pcm),
                'E3-2': millionToShots(rowEdit.e3_2_gold),
                'E3-3': millionToShots(rowEdit.e3_3_gold),
                'E4': millionToShots(rowEdit.e4_bare),
                'E5': millionToShots(rowEdit.e5_bare),
              },
              newSpecMm: cleanNewSpec,
              scrapLimitMm: cleanScrap,
              scrapLimit: `${cleanScrap}`
            };
            updatedStds[lsIdx] = updatedLs;
          } else {
            const code = pm.partCode;
            const newLs: any = {
              id: `STD-ALL-${code}`,
              configKey: {
                lineId: 'ALL',
                configurationId: `CFG-ALL-${code}`,
                dieCode: 'FD-ALL',
                finType: 'Slit (half)',
                material: 'PCM' as any,
                thicknessMm: 0.10,
                tubeSize: 'Ø7' as any,
                partCode: code,
                position: 'ALL',
                effectiveDate: new Date().toISOString().substring(0, 10)
              },
              compositeKeyString: `ALL|PCM|0.10mm|Ø7|${code}`,
              partName: rowEdit.partName,
              stagePunchDie: rowEdit.stage,
              lifeLimitShots: millionToShots(rowEdit.e1_pcm),
              regrindDepthPerTime: minStepNum,
              maxTotalGrindingLimit: maxTotalNum,
              standardShimThickness: 0.20,
              notes: rowEdit.note,
              regrindStandard: {
                oneTimeRegrindMm: isDispose ? 'Dispose of after 1 use' : perGrindStr,
                totalRegrindMm: isNonRegrind ? '-' : maxTotalNum.toFixed(2),
                maxTotalGrindingLimit: maxTotalNum,
                regrindDepthPerTime: minStepNum,
                maxRegrindCount: parsedMaxCycles,
                disposeAfterUse: isDispose,
                regrindIntervalNote: rowEdit.note
              },
              shotLifeStandards: {
                'E1': millionToShots(rowEdit.e1_pcm),
                'E2': millionToShots(rowEdit.e2_gold),
                'E3-1': millionToShots(rowEdit.e3_1_pcm),
                'E3-2': millionToShots(rowEdit.e3_2_gold),
                'E3-3': millionToShots(rowEdit.e3_3_gold),
                'E4': millionToShots(rowEdit.e4_bare),
                'E5': millionToShots(rowEdit.e5_bare),
              },
              newSpecMm: cleanNewSpec,
              scrapLimitMm: cleanScrap,
              scrapLimit: `${cleanScrap}`,
              createdBy: 'System Admin',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString()
            };
            updatedStds.push(newLs);
          }
        }
      });

      storageService.savePartMastersBulk(updatedParts, updatedStds);
      setPartMasters(updatedParts);
      setLifeStandards(updatedStds);

      showToast(
        isEn
          ? `Saved ${updatedParts.length} Part Master records to the database.`
          : `บันทึกการแก้ไขข้อมูลตาราง ${updatedParts.length} รายการลงในฐานข้อมูลเรียบร้อยแล้ว (อัปเดต 100%)`,
        'success'
      );
      setIsEditing(false);
      setEditValues({});
      setHasUnsavedChanges(false);
      loadDatabaseData();
    } catch (err: any) {
      showToast(isEn ? `Failed to save changes: ${err.message}` : `เกิดข้อผิดพลาดในการบันทึก: ${err.message}`, 'error');
    }
  };

  // Delete part handler
  const handleConfirmDeletePart = () => {
    if (!deleteTargetPart) return;
    try {
      storageService.deletePartMaster(deleteTargetPart.partCode);
      showToast(
        isEn
          ? `Deleted part ${deleteTargetPart.partName} (${deleteTargetPart.partCode}).`
          : `ลบข้อมูลชิ้นส่วน ${deleteTargetPart.partName} (${deleteTargetPart.partCode}) เรียบร้อยแล้ว`
      );
      setDeleteTargetPart(null);
      if (selectedPartForDetail?.partCode === deleteTargetPart.partCode) {
        setSelectedPartForDetail(null);
      }
    } catch (err: any) {
      showToast(isEn ? `Failed to delete part: ${err.message}` : `เกิดข้อผิดพลาดในการลบ: ${err.message}`, 'error');
    }
  };

  // Reorder functionality
  const handleMovePart = (partCode: string, direction: 'up' | 'down' | 'top' | 'bottom' | 'swap', targetIndexParam?: number) => {
    const newItems = [...partMasters];
    const index = newItems.findIndex(p => p.partCode === partCode);
    if (index === -1) return;

    let targetIndex = -1;
    if (direction === 'up') targetIndex = index - 1;
    else if (direction === 'down') targetIndex = index + 1;
    else if (direction === 'top') targetIndex = 0;
    else if (direction === 'bottom') targetIndex = newItems.length - 1;
    else if (direction === 'swap' && targetIndexParam !== undefined) {
      targetIndex = targetIndexParam;
    }

    if (targetIndex < 0 || targetIndex >= newItems.length || targetIndex === index) return;

    // Move to specific position (shifting others)
    const itemToMove = newItems.splice(index, 1)[0];
    newItems.splice(targetIndex, 0, itemToMove);

    // Persist new order
    storageService.savePartMasters(newItems);
    showToast(isEn ? 'Updated part row order.' : `ปรับปรุงตำแหน่งชิ้นส่วนเรียบร้อยแล้ว`, 'success');
    loadDatabaseData();
  };

  // Stage color badge style - Unified with PART INSTALL aesthetic
  const getStageColor = (stage: string) => {
    const stg = (stage || '').toUpperCase();
    
    // Define colors for standard stages
    if (stg.includes('PIERCE') || stg.includes('BURRING')) return 'border-[#FFCC00] text-[#FFCC00]'; // Yellow/Amber
    if (stg.includes('IRONING')) return 'border-blue-400 text-blue-400';
    if (stg.includes('LOUVER') || stg.includes('SLIT')) return 'border-emerald-400 text-emerald-400';
    if (stg.includes('REFLAIRE') || stg.includes('REFLARE')) return 'border-purple-400 text-purple-400';
    if (stg.includes('NOTCH') || stg.includes('PUNCH')) return 'border-sky-400 text-sky-400';
    if (stg.includes('CUT OFF') || stg.includes('SIDE CUT')) return 'border-rose-400 text-rose-400';
    if (stg.includes('FORMING')) return 'border-teal-400 text-teal-400';
    if (stg.includes('PILOT') || stg.includes('FEED')) return 'border-orange-400 text-orange-400';
    
    // Fallback for custom stages
    return 'border-slate-500 text-slate-300';
  };

  // Export to Excel Function (.xlsx)
  // Export to Excel Function (.xlsx) - Guarantees 100% up-to-date data
  const handleExportCSV = () => {
    // If currently editing, apply the editValues draft onto items so export is 100% synchronized with current screen edits
    const itemsToExport = filteredItems.map(item => {
      const edit = editValues[item.partCode];
      if (isEditing && edit) {
        return {
          ...item,
          partName: edit.partName ?? item.partName,
          stage: edit.stage ?? item.stage,
          newSpecMm: typeof edit.newSpecMm === 'number' ? edit.newSpecMm : parseFloat(edit.newSpecMm) || item.newSpecMm,
          scrapLimitMm: typeof edit.scrapLimitMm === 'number' ? edit.scrapLimitMm : parseFloat(edit.scrapLimitMm) || item.scrapLimitMm,
          shotLifeCycle: {
            ...item.shotLifeCycle,
            e1_pcm: edit.e1_pcm,
            e2_gold: edit.e2_gold,
            e3_1_pcm: edit.e3_1_pcm,
            e3_2_gold: edit.e3_2_gold,
            e3_3_gold: edit.e3_3_gold,
            e4_bare: edit.e4_bare,
            e5_bare: edit.e5_bare,
            partsSpec: `${Number(edit.newSpecMm || 0).toFixed(2)} mm`,
            lowerSpecScrapLimit: `${Number(edit.scrapLimitMm || 0).toFixed(2)} mm`
          },
          regrindStandard: {
            ...item.regrindStandard,
            perGrindMm: edit.perGrindMm,
            totalGrindMm: edit.totalGrindMm,
            regrindCycles: edit.regrindCycles,
            note: edit.note
          },
          purchasePriceThb: edit.purchasePriceThb ?? item.purchasePriceThb,
          purchasePriceUsd: edit.purchasePriceUsd ?? item.purchasePriceUsd,
          supplier: edit.supplier ?? item.supplier
        };
      }
      return item;
    });
    exportPartMasterExcel(itemsToExport, language);
  };

  return (
    <div className="space-y-3.5 font-sans text-white animate-fadeIn pb-8">
      
      {/* Toast Alert */}
      {toastMessage && (
        <div className={`p-2.5 border flex items-center justify-between text-xs font-mono font-bold shadow-lg animate-fadeIn ${
          toastMessage.type === 'success'
            ? 'bg-[#111111] border-[#00FF00] text-[#00FF00]'
            : 'bg-rose-950 border-[#C40045] text-rose-300'
        }`}>
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4" />
            <span>{toastMessage.text}</span>
          </div>
          <button onClick={() => setToastMessage(null)} className="cursor-pointer text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ======================================================== */}
      {/* 1. SEARCH, STAGE DROPDOWN & LINE FILTERS + ACTIONS */}
      {/* ======================================================== */}
      <div className="bg-[#111111] border border-[#666666] p-3 space-y-2.5 shadow-md mb-2">
        
        <div className="flex flex-col xl:flex-row items-stretch xl:items-center justify-between gap-3 pt-1">
          {/* Left Side: Filters & Search */}
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            {/* Stage Dropdown Filter & Manager Button */}
            <div className="flex items-center gap-1.5">
              <div className="flex items-center gap-1.5 bg-[#1a1a1a] border border-[#666666] px-2.5 py-1 text-xs min-w-[200px]">
                <Layers className="w-3.5 h-3.5 text-[#00FF00]" />
                <select
                  value={selectedStage}
                  onChange={e => setSelectedStage(e.target.value)}
                  className="bg-transparent text-[#00FF00] font-mono text-xs font-bold focus:outline-none cursor-pointer w-full"
                >
                  <option value="ALL" className="bg-[#111111] text-white">
                    {isEn ? 'All Stages' : 'ทุกสเตจ'}
                  </option>
                  {allStages.map(stage => (
                    <option key={stage} value={stage} className="bg-[#111111] text-white">
                      {stage}
                    </option>
                  ))}
                </select>
              </div>

              <button
                type="button"
                onClick={() => setIsStageManagerOpen(true)}
                className="px-2.5 py-1.5 bg-[#1a1a1a] hover:bg-[#252525] text-[#00FF00] border border-[#666666] text-xs font-bold rounded flex items-center gap-1 cursor-pointer transition-all whitespace-nowrap shrink-0"
                title={isEn ? 'Open Stage Grouping & Management' : 'เปิดหน้าต่างจัดกลุ่มและจัดการสเตจ'}
              >
                <Sliders className="w-3.5 h-3.5 text-[#00FF00]" />
                <span>{isEn ? 'Group Stages' : 'จัดกลุ่มสเตจ'}</span>
              </button>
            </div>

            {/* Search Box */}
            <div className="relative w-full max-w-md">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder={isEn ? 'Search part, code, stage...' : 'ค้นหาชื่อชิ้นส่วน, รหัส, สเตจ...'}
                value={searchTerm}
                onChange={e => setSearchTerm(e.target.value)}
                className="w-full bg-[#1a1a1a] border border-[#666666] pl-8 pr-7 py-1.5 text-xs text-white placeholder:text-slate-500 font-mono focus:outline-none focus:border-[#00FF00]"
              />
              {searchTerm && (
                <button
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white text-xs"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Additional Line Filter */}
            <div className="flex items-center gap-1.5 bg-[#1a1a1a] border border-[#666666] px-2.5 py-1 text-xs">
              <Factory className="w-3.5 h-3.5 text-[#FFCC00]" />
              <span className="font-mono text-[11px] text-slate-300">{isEn ? 'Line:' : 'ไลน์:'}</span>
              <select
                value={selectedLineFilter}
                onChange={e => setSelectedLineFilter(e.target.value)}
                className="bg-transparent text-[#FFCC00] font-mono text-xs font-bold focus:outline-none cursor-pointer"
              >
                <option value="ALL" className="bg-[#111111] text-white">
                  {isEn ? 'All Lines (E1–E5)' : 'ทุกไลน์ (E1–E5)'}
                </option>
                <option value="E1" className="bg-[#111111] text-white">Line E1 (Ø7 Slit)</option>
                <option value="E2" className="bg-[#111111] text-white">Line E2 (Ø5 Slit)</option>
                <option value="E3-1" className="bg-[#111111] text-white">Line E3-1 (Slit 3P)</option>
                <option value="E3-2" className="bg-[#111111] text-white">Line E3-2 (WL+ 4P)</option>
                <option value="E3-3" className="bg-[#111111] text-white">Line E3-3 (New Cor 4P)</option>
                <option value="E4" className="bg-[#111111] text-white">Line E4 (Ø5 Slit)</option>
                <option value="E5" className="bg-[#111111] text-white">Line E5 (Ø5 Slit)</option>
              </select>
            </div>

            {/* Configurable Exchange Rate (USD <-> THB) */}
            <div
              className="flex items-center gap-1.5 bg-[#1a1a1a] border border-[#666666] px-2.5 py-1 text-xs font-mono whitespace-nowrap shrink-0"
              title={
                isEn
                  ? 'Exchange Rate used for automatic THB ↔ USD conversion on edited or new entries'
                  : 'อัตราแลกเปลี่ยนสำหรับแปลงค่าเงิน THB ↔ USD อัตโนมัติ'
              }
            >
              <span className="text-slate-300 text-[11px]">{isEn ? 'Rate: 1 USD =' : 'อัตราแลกเปลี่ยน: 1 USD ='}</span>
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={exchangeRateInput}
                onFocus={e => e.target.select()}
                onChange={e => handleExchangeRateInputChange(e.target.value)}
                onBlur={() => setExchangeRateInput(String(exchangeRate))}
                aria-label={isEn ? 'USD to THB Exchange Rate' : 'อัตราแลกเปลี่ยน USD เป็น THB'}
                className="w-16 bg-[#111111] border border-[#666666] focus:border-cyan-400 px-1.5 py-0.5 text-center text-cyan-300 font-bold tabular-nums focus:outline-none"
              />
              <span className="text-slate-400 text-[11px]">{isEn ? 'THB' : 'บาท'}</span>
            </div>

            {/* Collapsible Group Quick Toggles */}
            <div className="flex flex-wrap items-center gap-1 bg-[#151a23] border border-[#444] px-2 py-1 text-[11px] font-mono">
              <span className="text-slate-400 mr-1 whitespace-nowrap">{isEn ? 'Groups:' : 'พับ/ขยาย:'}</span>
              <button
                type="button"
                onClick={() => toggleGroupCollapse('shotCycle')}
                className={`px-2 py-0.5 rounded border transition-colors cursor-pointer inline-flex items-center gap-1 whitespace-nowrap shrink-0 ${
                  collapsedGroups.shotCycle
                    ? 'bg-amber-950 text-amber-300 border-amber-600 font-bold'
                    : 'bg-[#222734] text-slate-300 border-slate-600 hover:text-white'
                }`}
                title={isEn ? 'Toggle Shot Cycle columns' : 'พับ/ขยายกลุ่มรอบช็อต'}
              >
                {collapsedGroups.shotCycle ? <ChevronRight className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                <span>{isEn ? '2. Shot' : '2. รอบช็อต'}</span>
              </button>
              <button
                type="button"
                onClick={() => toggleGroupCollapse('regrindMatrix')}
                className={`px-2 py-0.5 rounded border transition-colors cursor-pointer inline-flex items-center gap-1 whitespace-nowrap shrink-0 ${
                  collapsedGroups.regrindMatrix
                    ? 'bg-amber-950 text-amber-300 border-amber-600 font-bold'
                    : 'bg-[#222734] text-slate-300 border-slate-600 hover:text-white'
                }`}
                title={isEn ? 'Toggle Regrind columns' : 'พับ/ขยายกลุ่มสเปคเจียร'}
              >
                {collapsedGroups.regrindMatrix ? <ChevronRight className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                <span>{isEn ? '3. Regrind' : '3. สเปคเจียร'}</span>
              </button>
              <button
                type="button"
                onClick={() => toggleGroupCollapse('pricing')}
                className={`px-2 py-0.5 rounded border transition-colors cursor-pointer inline-flex items-center gap-1 whitespace-nowrap shrink-0 ${
                  collapsedGroups.pricing
                    ? 'bg-amber-950 text-amber-300 border-amber-600 font-bold'
                    : 'bg-[#222734] text-slate-300 border-slate-600 hover:text-white'
                }`}
                title={isEn ? 'Toggle Pricing columns' : 'พับ/ขยายกลุ่มราคา'}
              >
                {collapsedGroups.pricing ? <ChevronRight className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                <span>{isEn ? '4. Pricing' : '4. ราคา'}</span>
              </button>
              {isAnyGroupCollapsed && (
                <button
                  type="button"
                  onClick={expandAllGroups}
                  className="px-2 py-0.5 rounded border border-emerald-600/70 bg-emerald-950/60 hover:bg-emerald-900/80 text-emerald-300 font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  title={isEn ? 'Expand all column groups' : 'ขยายคอลัมน์ทั้งหมด'}
                >
                  {isEn ? 'Expand All' : 'ขยายทั้งหมด'}
                </button>
              )}
            </div>

            {(selectedStage !== 'ALL' || selectedLineFilter !== 'ALL' || searchTerm) && (
              <button
                type="button"
                onClick={() => {
                  setSelectedStage('ALL');
                  setSelectedLineFilter('ALL');
                  setShowRegrindOnly(false);
                  setSearchTerm('');
                }}
                className="px-2 py-1 text-xs bg-[#222222] hover:bg-[#333333] text-slate-300 border border-[#666666] flex items-center gap-1 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                title={isEn ? 'Reset all filters' : 'รีเซ็ตตัวกรองทั้งหมด'}
              >
                <X className="w-3 h-3 text-[#FFCC00]" />
                <span>{isEn ? 'Reset' : 'รีเซ็ต'}</span>
              </button>
            )}
          </div>

          {/* Right Side: Action Buttons */}
          <div className="flex flex-wrap items-center gap-2 font-mono">
            <button
              type="button"
              onClick={() => setIsAddingInline(prev => !prev)}
              className={`px-3 py-1.5 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isAddingInline 
                  ? 'bg-amber-400 text-black font-extrabold shadow-md'
                  : 'bg-[#00FF00] hover:bg-[#00dd00] text-black'
              }`}
            >
              <Plus className="w-4 h-4" />
              <span>{isEn ? 'Add Part' : 'เพิ่มชิ้นส่วน'}</span>
            </button>

            {isEditing ? (
              <>
                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold font-sans flex items-center gap-1.5 shadow-sm active:scale-95 transition-all cursor-pointer whitespace-nowrap shrink-0"
                  title={isEn ? 'Export current table data as Excel (.xlsx)' : 'Export ข้อมูลล่าสุดขณะนี้เป็นไฟล์ Excel (.xlsx)'}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Excel</span>
                </button>
                <button
                  type="button"
                  onClick={handleCancelEdit}
                  className="px-3 py-1.5 bg-[#222222] hover:bg-[#333333] text-slate-300 text-xs font-bold border border-[#666666] flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Cancel' : 'ยกเลิก'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleSaveBatchEdit}
                  className="px-4 py-1.5 bg-[#00FF00] hover:bg-[#00dd00] text-black font-black text-xs flex items-center gap-1.5 transition-colors cursor-pointer shadow-lg shadow-[#00FF00]/20 whitespace-nowrap shrink-0"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>
                    {isEn
                      ? `Save Changes (${hasUnsavedChanges ? 'Modified' : 'Ready'})`
                      : `บันทึกการแก้ไข (${hasUnsavedChanges ? 'มีการเปลี่ยนแปลง' : 'พร้อมบันทึก'})`}
                  </span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleExportCSV}
                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg text-xs font-bold font-sans flex items-center gap-1.5 shadow-sm active:scale-95 transition-all cursor-pointer whitespace-nowrap shrink-0"
                  title={isEn ? 'Export current table data as Excel (.xlsx)' : 'Export ข้อมูลล่าสุดขณะนี้เป็นไฟล์ Excel (.xlsx)'}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  <span>Excel</span>
                </button>
                <button
                  type="button"
                  onClick={handleStartEdit}
                  className="px-3.5 py-1.5 bg-[#1a1a1a] hover:bg-[#262626] text-[#00FF00] border border-[#00FF00] font-black text-xs flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>{isEn ? 'Edit Cells' : 'แก้ไขตาราง'}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </div>

      {/* ======================================================== */}
      {/* 3. MASTER DATA TABLE - TIGHT INDUSTRIAL TABLE WITH LOCKED STICKY HEADER */}
      {/* ======================================================== */}
      <div className="bg-[#111111] border border-[#666666] shadow-xl overflow-hidden">
        <div className="p-2.5 bg-[#1a1a1a] border-b border-[#666666] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#00FF00]" />
            <span className="text-xs font-bold text-white font-mono uppercase tracking-wider">
              {isEn
                ? `PART MASTER (${filteredItems.length} / ${unifiedItems.length} parts)`
                : `ฐานข้อมูลชิ้นส่วน (${filteredItems.length} / ${unifiedItems.length} รายการ)`}
            </span>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-slate-400 font-mono">
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-[#00FF00]"></span>
              <span>{isEn ? 'Locked Header' : 'ล็อกหัวตาราง'}</span>
            </span>
            <span>{isEn ? '• Click part name for Grind Ladder' : '• คลิกชื่อชิ้นส่วนเพื่อดูแผนเจียร'}</span>
          </div>
        </div>

        {/* Scrollable Container with Sticky Table Headers */}
        <div
          ref={tableScrollRef}
          className="overflow-x-auto overflow-y-auto max-h-[calc(100vh-270px)] scrollbar-thin relative custom-scrollbar"
        >
          <table 
            ref={tableElRef}
            className="text-left text-xs font-mono min-w-full" 
            style={{ borderCollapse: 'separate', borderSpacing: 0 }}
          >
            {/* Multi-tier Locked Sticky Table Header */}
            <thead>
              {/* Header Tier 1 (Sticky Top 0) */}
              <tr className="text-white text-[11px] select-none">
                <th 
                  colSpan={5} 
                  className="sticky top-0 z-20 py-1.5 px-2 border-b border-r border-[#666666] text-white font-bold text-left bg-[#444455] shadow-xs"
                >
                  {isEn ? '1. PART INFO & SPEC' : '1. ข้อมูลชิ้นส่วนและสเปค'}
                </th>
                <th 
                  colSpan={collapsedGroups.shotCycle ? 1 : 7} 
                  className="sticky top-0 z-20 py-1.5 px-2 border-b border-r border-[#666666] text-[#00FF00] font-bold text-center bg-[#3a3a4a] shadow-xs"
                >
                  <div className="flex items-center justify-center gap-1.5">
                    <span className="truncate">
                      {collapsedGroups.shotCycle
                        ? isEn ? '2. SHOT' : '2. รอบช็อต'
                        : isEn ? '2. SHOT CYCLE (MILLION SHOTS)' : '2. รอบการใช้งาน (ล้านช็อต)'}
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleGroupCollapse('shotCycle')}
                      className="px-1.5 py-0.5 rounded bg-[#242834] hover:bg-[#323848] border border-[#666666] text-[10px] text-slate-200 cursor-pointer shrink-0 inline-flex items-center gap-0.5"
                      title={collapsedGroups.shotCycle ? (isEn ? 'Expand Shot columns' : 'ขยายคอลัมน์รอบช็อต') : (isEn ? 'Collapse Shot columns' : 'พับคอลัมน์รอบช็อต')}
                    >
                      {collapsedGroups.shotCycle ? <ChevronRight className="w-3 h-3 text-amber-300" /> : <ChevronDown className="w-3 h-3 text-[#00FF00]" />}
                    </button>
                  </div>
                </th>
                <th 
                  colSpan={collapsedGroups.regrindMatrix ? 1 : 6} 
                  className="sticky top-0 z-20 py-1.5 px-2 border-b border-r border-[#666666] text-purple-300 font-bold text-center bg-[#444455] shadow-xs"
                >
                  <div className="flex items-center justify-center gap-1.5">
                    <span className="truncate">
                      {collapsedGroups.regrindMatrix
                        ? isEn ? '3. REGRIND' : '3. สเปคเจียร'
                        : isEn ? '3. REGRIND STANDARDS' : '3. มาตรฐานการเจียรซ่อม'}
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleGroupCollapse('regrindMatrix')}
                      className="px-1.5 py-0.5 rounded bg-[#242834] hover:bg-[#323848] border border-[#666666] text-[10px] text-slate-200 cursor-pointer shrink-0 inline-flex items-center gap-0.5"
                      title={collapsedGroups.regrindMatrix ? (isEn ? 'Expand Regrind columns' : 'ขยายคอลัมน์สเปคเจียร') : (isEn ? 'Collapse Regrind columns' : 'พับคอลัมน์สเปคเจียร')}
                    >
                      {collapsedGroups.regrindMatrix ? <ChevronRight className="w-3 h-3 text-amber-300" /> : <ChevronDown className="w-3 h-3 text-purple-300" />}
                    </button>
                  </div>
                </th>
                <th 
                  colSpan={collapsedGroups.pricing ? 1 : 3} 
                  className="sticky top-0 z-20 py-1.5 px-2 border-b border-r border-[#666666] text-cyan-300 font-bold text-center bg-[#444455] shadow-xs"
                >
                  <div className="flex items-center justify-center gap-1.5">
                    <span className="truncate">
                      {collapsedGroups.pricing ? (
                        isEn ? '4. PRICE' : '4. ราคา'
                      ) : (
                        <>
                          {isEn ? '4. PRICING & SUPPLIER' : '4. ราคาและผู้จำหน่าย'} <span className="text-slate-300 font-normal ml-1 tabular-nums">(1 USD = ฿{exchangeRate.toFixed(2)})</span>
                        </>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => toggleGroupCollapse('pricing')}
                      className="px-1.5 py-0.5 rounded bg-[#242834] hover:bg-[#323848] border border-[#666666] text-[10px] text-slate-200 cursor-pointer shrink-0 inline-flex items-center gap-0.5"
                      title={collapsedGroups.pricing ? (isEn ? 'Expand Pricing columns' : 'ขยายคอลัมน์ราคา') : (isEn ? 'Collapse Pricing columns' : 'พับคอลัมน์ราคา')}
                    >
                      {collapsedGroups.pricing ? <ChevronRight className="w-3 h-3 text-amber-300" /> : <ChevronDown className="w-3 h-3 text-cyan-300" />}
                    </button>
                  </div>
                </th>
                <th 
                  colSpan={1} 
                  className="sticky top-0 z-20 py-1.5 px-2 border-b border-[#666666] text-[#FFCC00] font-bold text-center bg-[#3a3a4a] shadow-xs w-20"
                >
                  {isEn ? '5. ACTIONS' : '5. จัดการ'}
                </th>
              </tr>

              {/* Header Tier 2 (Sticky Top 28px) */}
              <tr className="text-white text-[10px] tracking-wider select-none font-bold">
                {/* 1. Identification */}
                <th className="sticky top-[27px] z-20 py-1 px-1.5 text-center w-8 border-b border-r border-[#666666] bg-[#555566]">
                  {isEn ? 'No.' : 'ลำดับ'}
                </th>
                <th className="sticky top-[27px] z-20 py-1 px-1.5 border-b border-r border-[#666666] bg-[#555566] min-w-[145px] w-36">
                  {isEn ? 'Stage' : 'สเตจ'}
                </th>
                <th className="sticky top-[27px] z-20 py-1 px-1.5 text-center border-b border-r border-[#666666] bg-[#4a4a5a] min-w-[85px] w-24">
                  <div className="font-bold text-white text-[11px]">{isEn ? 'Photo' : 'รูปภาพ'}</div>
                </th>
                <th className="sticky top-[27px] z-20 py-1 px-1.5 border-b border-r border-[#666666] bg-[#555566] min-w-[150px]">
                  {isEn ? 'Part Name & DWG' : 'ชื่อชิ้นส่วน / เลขแบบ'}
                </th>
                <th className="sticky top-[27px] z-20 py-1 px-1.5 text-center border-b border-r border-[#666666] bg-[#4a4a5a] min-w-[125px]">
                  <div className="font-bold text-cyan-300 text-[11px]">{isEn ? 'Lines' : 'ไลน์ที่ติดตั้ง'}</div>
                  <div className="text-[9px] text-slate-300 font-normal">E1–E5</div>
                </th>

                {/* 2. Shot Usage Standards */}
                {collapsedGroups.shotCycle ? (
                  <th className="sticky top-[27px] z-20 py-1 px-1.5 text-center border-b border-r border-[#666666] bg-[#3a3a4a] text-amber-300 w-24 min-w-[84px]">
                    <button
                      type="button"
                      onClick={() => toggleGroupCollapse('shotCycle')}
                      className="text-[10px] font-bold hover:text-white cursor-pointer whitespace-nowrap"
                    >
                      {isEn ? '+ 7 Cols' : '+ 7 ช่อง'}
                    </button>
                  </th>
                ) : (
                  <>
                    <th className="sticky top-[27px] z-20 py-0.5 px-1 text-center border-b border-r border-[#666666] bg-[#4a4a5a] text-[#00FF00] min-w-[56px]">
                      <div className="font-bold text-white text-[11px]">E1</div>
                      <div className="text-[9px] text-slate-300 font-normal">Ø7 Slit</div>
                    </th>
                    <th className="sticky top-[27px] z-20 py-0.5 px-1 text-center border-b border-r border-[#666666] bg-[#4a4a5a] text-[#00FF00] min-w-[56px]">
                      <div className="font-bold text-white text-[11px]">E2</div>
                      <div className="text-[9px] text-slate-300 font-normal">Ø5 Slit</div>
                    </th>
                    <th className="sticky top-[27px] z-20 py-0.5 px-1 text-center border-b border-r border-[#666666] bg-[#4a4a5a] text-[#00FF00] min-w-[56px]">
                      <div className="font-bold text-white text-[11px]">E3-1</div>
                      <div className="text-[9px] text-slate-300 font-normal">Slit 3P</div>
                    </th>
                    <th className="sticky top-[27px] z-20 py-0.5 px-1 text-center border-b border-r border-[#666666] bg-[#4a4a5a] text-[#00FF00] min-w-[56px]">
                      <div className="font-bold text-white text-[11px]">E3-2</div>
                      <div className="text-[9px] text-slate-300 font-normal">WL+ 4P</div>
                    </th>
                    <th className="sticky top-[27px] z-20 py-0.5 px-1 text-center border-b border-r border-[#666666] bg-[#4a4a5a] text-[#00FF00] min-w-[62px]">
                      <div className="font-bold text-white text-[11px]">E3-3</div>
                      <div className="text-[9px] text-slate-300 font-normal">New Cor 4P</div>
                    </th>
                    <th className="sticky top-[27px] z-20 py-0.5 px-1 text-center border-b border-r border-[#666666] bg-[#4a4a5a] text-[#00FF00] min-w-[56px]">
                      <div className="font-bold text-white text-[11px]">E4</div>
                      <div className="text-[9px] text-slate-300 font-normal">Ø5 Slit</div>
                    </th>
                    <th className="sticky top-[27px] z-20 py-0.5 px-1 text-center border-b border-r border-[#666666] bg-[#4a4a5a] text-[#00FF00] min-w-[56px]">
                      <div className="font-bold text-white text-[11px]">E5</div>
                      <div className="text-[9px] text-slate-300 font-normal">Ø5 Slit</div>
                    </th>
                  </>
                )}

                {/* 3. Regrinding Standards & Specs */}
                {collapsedGroups.regrindMatrix ? (
                  <th className="sticky top-[27px] z-20 py-1 px-1.5 text-center border-b border-r border-[#666666] bg-[#444455] text-amber-300 w-24 min-w-[88px]">
                    <button
                      type="button"
                      onClick={() => toggleGroupCollapse('regrindMatrix')}
                      className="text-[10px] font-bold hover:text-white cursor-pointer whitespace-nowrap"
                    >
                      {isEn ? '+ 6 Cols' : '+ 6 ช่อง'}
                    </button>
                  </th>
                ) : (
                  <>
                    <th className="sticky top-[27px] z-20 py-1 px-1 text-center text-emerald-300 border-b border-r border-[#666666] bg-[#555566] min-w-[70px]">
                      {isEn ? 'New (mm)' : 'ขนาดใหม่ (mm)'}
                    </th>
                    <th className="sticky top-[27px] z-20 py-1 px-1 text-center text-amber-300 border-b border-r border-[#666666] bg-[#555566] min-w-[70px]">
                      {isEn ? 'Min Limit' : 'ขนาดต่ำสุด'}
                    </th>
                    <th className="sticky top-[27px] z-20 py-1 px-1 text-center text-purple-300 border-b border-r border-[#666666] bg-[#555566] min-w-[60px]">
                      {isEn ? 'Per Grind' : 'เจียร/ครั้ง (mm)'}
                    </th>
                    <th className="sticky top-[27px] z-20 py-1 px-1 text-center text-purple-300 border-b border-r border-[#666666] bg-[#555566] min-w-[60px]">
                      {isEn ? 'Total (mm)' : 'เจียรรวม (mm)'}
                    </th>
                    <th className="sticky top-[27px] z-20 py-1 px-1 text-center text-purple-300 border-b border-r border-[#666666] bg-[#555566] min-w-[60px]">
                      {isEn ? 'Max Cycles' : 'รอบสูงสุด'}
                    </th>
                    <th className="sticky top-[27px] z-20 py-1 px-1.5 text-purple-200 border-b border-r border-[#666666] bg-[#555566] min-w-[120px]">
                      {isEn ? 'Notes / Std' : 'หมายเหตุ / มาตรฐาน'}
                    </th>
                  </>
                )}

                {/* 4. Pricing & Supplier */}
                {collapsedGroups.pricing ? (
                  <th className="sticky top-[27px] z-20 py-1 px-1.5 text-center border-b border-r border-[#666666] bg-[#444455] text-amber-300 w-24 min-w-[84px]">
                    <button
                      type="button"
                      onClick={() => toggleGroupCollapse('pricing')}
                      className="text-[10px] font-bold hover:text-white cursor-pointer whitespace-nowrap"
                    >
                      {isEn ? '+ 3 Cols' : '+ 3 ช่อง'}
                    </button>
                  </th>
                ) : (
                  <>
                    <th className="sticky top-[27px] z-20 py-1 px-1 text-center text-cyan-300 border-b border-r border-[#666666] bg-[#555566] min-w-[80px]">
                      {isEn ? 'Price (THB)' : 'ราคา (บาท)'}
                    </th>
                    <th className="sticky top-[27px] z-20 py-1 px-1 text-center text-cyan-300 border-b border-r border-[#666666] bg-[#555566] min-w-[80px]">
                      {isEn ? 'Price (USD)' : 'ราคา (USD)'}
                    </th>
                    <th className="sticky top-[27px] z-20 py-1 px-1.5 text-slate-200 border-b border-r border-[#666666] bg-[#555566] min-w-[100px]">
                      {isEn ? 'Supplier' : 'ผู้จำหน่าย'}
                    </th>
                  </>
                )}

                {/* 5. Actions */}
                <th className="sticky top-[27px] z-20 py-1 px-1.5 text-center text-[#FFCC00] border-b border-[#666666] bg-[#4a4a5a] w-24">
                  {isEn ? 'Actions' : 'จัดการ'}
                </th>
              </tr>
            </thead>

            {/* Table Body */}
            <tbody>
              {/* ======================================================== */}
              {/* TOP INLINE ADD ROW (Direct Entry at Top of Table) */}
              {/* ======================================================== */}
              {isAddingInline && (
                <tr className="bg-[#1e2e1e] border-b-2 border-[#00FF00] animate-fadeIn">
                  <td className="py-1 px-2 text-center text-[#00FF00] font-bold border-r border-[#444444]">
                    NEW
                  </td>
                  <td className="py-1 px-1 border-r border-[#444444] min-w-[145px]">
                    <select
                      value={newRowData.stage}
                      onChange={e => setNewRowData({ ...newRowData, stage: e.target.value })}
                      className="w-full bg-[#111111] text-[#00FF00] border border-[#00FF00] p-1 text-[11px] font-bold font-mono focus:outline-none min-w-[140px]"
                    >
                      {allStages.length > 0 ? (
                        allStages.map(stg => (
                          <option key={stg} value={stg} className="bg-[#111111] text-white">
                            {stg}
                          </option>
                        ))
                      ) : (
                        <option value="Stage 1: Piercing & Burring">Stage 1: Piercing & Burring</option>
                      )}
                    </select>
                  </td>
                  {/* Photo / Spec Cell */}
                  <td className="py-1 px-1 border-r border-[#444444] text-center min-w-[85px] w-24">
                    <span className="text-[10px] font-mono text-slate-500">
                      {isEn ? '+ After save' : '+ แนบหลังเซฟ'}
                    </span>
                  </td>
                  <td className="py-1 px-1 border-r border-[#444444]">
                    <div className="space-y-1">
                      <input
                        type="text"
                        placeholder="Part Name (e.g. 1st Piercing Punch)"
                        value={newRowData.partName}
                        onChange={e => {
                          const pName = e.target.value;
                          const defs = getPartDefaultSpecs(pName);
                          const calc = calculateRegrindMatrix(defs.newSpecMm, defs.scrapLimitMm, defs.perGrindMm);
                          setNewRowData({ 
                            ...newRowData, 
                            partName: pName,
                            newSpecMm: defs.newSpecMm,
                            scrapLimitMm: defs.scrapLimitMm,
                            perGrindMm: defs.perGrindMm,
                            totalGrindMm: calc.totalGrindMm,
                            regrindCycles: calc.regrindCycles,
                            note: defs.note
                          });
                        }}
                        className="w-full bg-[#111111] text-white border border-[#00FF00] px-1.5 py-0.5 text-xs font-bold font-mono focus:outline-none"
                      />
                    </div>
                  </td>
                  <td className="py-1 px-1 border-r border-[#444444] text-center">
                    <span className="text-[10px] text-slate-400">All Lines</span>
                  </td>
                  {collapsedGroups.shotCycle ? (
                    <td
                      onClick={() => toggleGroupCollapse('shotCycle')}
                      className="py-1 px-2 text-center border-r border-[#444444] text-amber-300/90 text-[10px] cursor-pointer hover:bg-[#222834]"
                      title={isEn ? 'Click to expand Shot columns' : 'คลิกเพื่อขยายคอลัมน์ Shot'}
                    >
                      +7
                    </td>
                  ) : (
                    <>
                      <td className="py-1 px-1 border-r border-[#444444]">
                        <input
                          type="number"
                          step="0.5"
                          value={newRowData.e1_pcm}
                          onChange={e => setNewRowData({ ...newRowData, e1_pcm: parseFloat(e.target.value) || 0 })}
                          className="w-full bg-[#111111] text-center text-[#00FF00] border border-[#666666] py-0.5 text-xs font-mono"
                        />
                      </td>
                      <td className="py-1 px-1 border-r border-[#444444]">
                        <input
                          type="number"
                          step="0.5"
                          value={newRowData.e2_gold}
                          onChange={e => setNewRowData({ ...newRowData, e2_gold: parseFloat(e.target.value) || 0 })}
                          className="w-full bg-[#111111] text-center text-[#00FF00] border border-[#666666] py-0.5 text-xs font-mono"
                        />
                      </td>
                      <td className="py-1 px-1 border-r border-[#444444]">
                        <input
                          type="number"
                          step="0.5"
                          value={newRowData.e3_1_pcm}
                          onChange={e => setNewRowData({ ...newRowData, e3_1_pcm: parseFloat(e.target.value) || 0 })}
                          className="w-full bg-[#111111] text-center text-[#00FF00] border border-[#666666] py-0.5 text-xs font-mono"
                        />
                      </td>
                      <td className="py-1 px-1 border-r border-[#444444]">
                        <input
                          type="number"
                          step="0.5"
                          value={newRowData.e3_2_gold}
                          onChange={e => setNewRowData({ ...newRowData, e3_2_gold: parseFloat(e.target.value) || 0 })}
                          className="w-full bg-[#111111] text-center text-[#00FF00] border border-[#666666] py-0.5 text-xs font-mono"
                        />
                      </td>
                      <td className="py-1 px-1 border-r border-[#444444]">
                        <input
                          type="number"
                          step="0.5"
                          value={newRowData.e3_3_gold}
                          onChange={e => setNewRowData({ ...newRowData, e3_3_gold: parseFloat(e.target.value) || 0 })}
                          className="w-full bg-[#111111] text-center text-[#00FF00] border border-[#666666] py-0.5 text-xs font-mono"
                        />
                      </td>
                      <td className="py-1 px-1 border-r border-[#444444]">
                        <input
                          type="number"
                          step="0.5"
                          value={newRowData.e4_bare}
                          onChange={e => setNewRowData({ ...newRowData, e4_bare: parseFloat(e.target.value) || 0 })}
                          className="w-full bg-[#111111] text-center text-[#00FF00] border border-[#666666] py-0.5 text-xs font-mono"
                        />
                      </td>
                      <td className="py-1 px-1 border-r border-[#444444]">
                        <input
                          type="number"
                          step="0.5"
                          value={newRowData.e5_bare}
                          onChange={e => setNewRowData({ ...newRowData, e5_bare: parseFloat(e.target.value) || 0 })}
                          className="w-full bg-[#111111] text-center text-[#00FF00] border border-[#666666] py-0.5 text-xs font-mono"
                        />
                      </td>
                    </>
                  )}

                  {/* Section 3 Inputs with Auto-Calculation */}
                  {collapsedGroups.regrindMatrix ? (
                    <td
                      onClick={() => toggleGroupCollapse('regrindMatrix')}
                      className="py-1 px-2 text-center border-r border-[#444444] text-amber-300/90 text-[10px] tabular-nums cursor-pointer hover:bg-[#222834]"
                      title={isEn ? 'Click to expand Regrind columns' : 'คลิกเพื่อขยายคอลัมน์ Regrind'}
                    >
                      {newRowData.newSpecMm.toFixed(1)}→{newRowData.scrapLimitMm.toFixed(1)}
                    </td>
                  ) : (
                    <>
                      <td className="py-1 px-1 border-r border-[#444444]">
                        <input
                          type="number"
                          step="0.1"
                          value={newRowData.newSpecMm}
                          onChange={e => {
                            const val = parseFloat(e.target.value) || 0;
                            const calc = calculateRegrindMatrix(val, newRowData.scrapLimitMm, newRowData.perGrindMm);
                            setNewRowData({ 
                              ...newRowData, 
                              newSpecMm: val, 
                              totalGrindMm: calc.totalGrindMm, 
                              regrindCycles: calc.regrindCycles 
                            });
                          }}
                          className="w-full bg-[#111111] text-center text-emerald-300 font-bold border border-[#666666] py-0.5 text-xs font-mono"
                        />
                      </td>
                      <td className="py-1 px-1 border-r border-[#444444]">
                        <input
                          type="number"
                          step="0.1"
                          value={newRowData.scrapLimitMm}
                          onChange={e => {
                            const val = parseFloat(e.target.value) || 0;
                            const calc = calculateRegrindMatrix(newRowData.newSpecMm, val, newRowData.perGrindMm);
                            setNewRowData({ 
                              ...newRowData, 
                              scrapLimitMm: val, 
                              totalGrindMm: calc.totalGrindMm, 
                              regrindCycles: calc.regrindCycles 
                            });
                          }}
                          className="w-full bg-[#111111] text-center text-amber-300 font-bold border border-[#666666] py-0.5 text-xs font-mono"
                        />
                      </td>
                      <td className="py-1 px-1 border-r border-[#444444]">
                        <select
                          value={newRowData.perGrindMm}
                          onChange={e => {
                            const pg = e.target.value;
                            const calc = calculateRegrindMatrix(newRowData.newSpecMm, newRowData.scrapLimitMm, pg);
                            setNewRowData({ 
                              ...newRowData, 
                              perGrindMm: pg, 
                              totalGrindMm: calc.totalGrindMm, 
                              regrindCycles: calc.regrindCycles 
                            });
                          }}
                          className="w-full bg-[#111111] text-center text-purple-300 border border-[#666666] py-0.5 text-[10px] font-mono focus:outline-none"
                        >
                          <option value="0.05 mm">0.05 mm</option>
                          <option value="0.10 mm">0.10 mm</option>
                          <option value="0.15 mm">0.15 mm</option>
                          <option value="0.20 mm">0.20 mm</option>
                          <option value="0.25 mm">0.25 mm</option>
                          <option value="0.30 mm">0.30 mm</option>
                          <option value="Dispose">Dispose</option>
                        </select>
                      </td>
                      <td className="py-1 px-1 border-r border-[#444444]">
                        <input
                          type="text"
                          value={newRowData.totalGrindMm}
                          onChange={e => setNewRowData({ ...newRowData, totalGrindMm: e.target.value })}
                          className="w-full bg-[#111111] text-center text-purple-300 border border-[#666666] py-0.5 text-xs font-mono"
                        />
                      </td>
                      <td className="py-1 px-1 border-r border-[#444444]">
                        <input
                          type="text"
                          value={newRowData.regrindCycles}
                          onChange={e => setNewRowData({ ...newRowData, regrindCycles: e.target.value })}
                          className="w-full bg-[#111111] text-center text-purple-300 font-bold border border-[#666666] py-0.5 text-xs font-mono"
                        />
                      </td>
                      <td className="py-1 px-1 border-r border-[#444444]">
                        <input
                          type="text"
                          placeholder="Note / Standard"
                          value={newRowData.note}
                          onChange={e => setNewRowData({ ...newRowData, note: e.target.value })}
                          className="w-full bg-[#111111] text-slate-300 border border-[#666666] px-1 py-0.5 text-[11px] font-mono"
                        />
                      </td>
                    </>
                  )}

                  {collapsedGroups.pricing ? (
                    <td
                      onClick={() => toggleGroupCollapse('pricing')}
                      className="py-1 px-2 text-center border-r border-[#444444] text-cyan-300/90 text-[10px] tabular-nums cursor-pointer hover:bg-[#222834]"
                      title={isEn ? 'Click to expand Pricing columns' : 'คลิกเพื่อขยายคอลัมน์ราคา'}
                    >
                      {newRowData.purchasePriceThb ? `฿${newRowData.purchasePriceThb.toLocaleString()}` : '+3'}
                    </td>
                  ) : (
                    <>
                      <td className="py-1 px-1 border-r border-[#444444]">
                        <input
                          type="number"
                          step="any"
                          placeholder="THB"
                          value={newRowData.purchasePriceThb || ''}
                          onChange={e => {
                            const thb = parseFloat(e.target.value) || 0;
                            setNewRowData({ 
                              ...newRowData, 
                              purchasePriceThb: thb,
                              purchasePriceUsd: convertThbToUsd(thb, exchangeRate)
                            });
                          }}
                          className="w-full bg-[#111111] text-center text-cyan-300 border border-[#666666] py-0.5 text-xs font-mono tabular-nums"
                        />
                      </td>
                      <td className="py-1 px-1 border-r border-[#444444]">
                        <input
                          type="number"
                          step="any"
                          placeholder="USD"
                          value={newRowData.purchasePriceUsd || ''}
                          onChange={e => {
                            const usd = parseFloat(e.target.value) || 0;
                            setNewRowData({
                              ...newRowData,
                              purchasePriceUsd: usd,
                              purchasePriceThb: convertUsdToThb(usd, exchangeRate)
                            });
                          }}
                          className="w-full bg-[#111111] text-center text-cyan-300 border border-[#666666] py-0.5 text-xs font-mono tabular-nums"
                        />
                      </td>

                      <td className="py-1 px-1 border-r border-[#444444]">
                        <input
                          type="text"
                          placeholder="Supplier"
                          value={newRowData.supplier || ''}
                          onChange={e => setNewRowData({ ...newRowData, supplier: e.target.value })}
                          className="w-full bg-[#111111] text-slate-300 border border-[#666666] px-1 py-0.5 text-[11px] font-mono"
                        />
                      </td>
                    </>
                  )}
                  <td className="py-1 px-1 text-center bg-[#182818]">
                    <div className="flex items-center justify-center gap-1">
                      <button
                        type="button"
                        onClick={handleSaveNewRowInline}
                        className="px-2 py-1 bg-[#00FF00] hover:bg-[#00dd00] text-black font-bold text-[11px] flex items-center gap-0.5 cursor-pointer shadow-sm"
                        title={isEn ? 'Save new part' : 'บันทึกรายการใหม่ (Save)'}
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>{isEn ? 'Save' : 'บันทึก'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setIsAddingInline(false)}
                        className="p-1 bg-[#222222] hover:bg-[#333333] text-slate-400 hover:text-white border border-[#666666] cursor-pointer"
                        title={isEn ? 'Cancel' : 'ยกเลิก (Cancel)'}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              )}

              {filteredItems.length === 0 && !isAddingInline ? (
                <tr>
                  <td colSpan={totalVisibleCols} className="py-8 text-center text-slate-500 bg-[#161616] border-b border-[#666666]">
                    {isEn ? 'No parts found matching the search or filter criteria.' : 'ไม่พบข้อมูลชิ้นส่วนที่ตรงกับคำค้นหาหรือตัวกรอง'}
                  </td>
                </tr>
              ) : (
                filteredItems.map(item => {
                  const isSelected = selectedPartForDetail?.no === item.no;
                  const isEditingThisRow = inlineEditingPartCode === item.partCode;
                  const isDisposable = item.regrindStandard?.perGrindMm?.includes('Dispose') || item.maintenanceType === 'DISPOSE';
                  const rowEdit = editValues[item.partCode];

                  if (isEditing && rowEdit) {
                    return (
                      <tr key={item.partCode} className="bg-[#1e2a1e] border-b border-[#00FF00] animate-fadeIn">
                        <td className="py-1 px-2 text-center font-bold text-[#00FF00] border-r border-[#444444]">
                          {item.no}
                        </td>
                        <td className="py-1 px-1 border-r border-[#444444] min-w-[145px]">
                          <select
                            value={rowEdit.stage}
                            onChange={e => handleCellEditChange(item.partCode, 'stage', e.target.value)}
                            className="w-full bg-[#111111] text-[#00FF00] border border-[#00FF00] p-1 text-[11px] font-mono focus:outline-none min-w-[140px]"
                          >
                            {allStages.map(stg => (
                              <option key={stg} value={stg} className="bg-[#111111] text-white">
                                {stg}
                              </option>
                            ))}
                          </select>
                        </td>
                        {/* Photo / Spec Cell */}
                        <td className="py-1 px-1 border-r border-[#444444] text-center min-w-[85px] w-24">
                          {(() => {
                            const primaryPhoto = getPartPrimaryPhoto(item.partCode);
                            if (primaryPhoto) {
                              return (
                                <div
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openPhotoModal(item);
                                  }}
                                  className="flex flex-col items-center justify-center gap-0.5 cursor-pointer group"
                                  title={isEn ? 'Manage / edit / delete photo' : 'คลิกเพื่อดู แก้ไข หรือลบรูปถ่าย'}
                                >
                                  <div className="w-9 h-9 rounded bg-[#111111] border border-emerald-500/60 overflow-hidden flex items-center justify-center">
                                    <img src={primaryPhoto.dataUrl} alt={item.partName} referrerPolicy="no-referrer" className="w-full h-full object-cover group-hover:scale-110 transition-transform" />
                                  </div>
                                  <span className="text-[8.5px] px-1 rounded bg-emerald-950 text-emerald-300 border border-emerald-600 font-bold font-mono">
                                    {isEn ? 'Edit' : 'จัดการรูป'}
                                  </span>
                                </div>
                              );
                            }
                            return (
                              <label
                                className="flex flex-col items-center justify-center p-1 rounded bg-[#111111] hover:bg-cyan-950 border border-dashed border-[#444444] text-cyan-300 font-mono cursor-pointer w-14 h-10 mx-auto"
                                title={isEn ? 'Attach workpiece photo' : 'แนบรูปถ่ายงานจริง'}
                              >
                                <Camera className="w-3 h-3 text-cyan-400 mb-0.5" />
                                <span className="text-[8.5px] font-bold">{isEn ? '+ Photo' : '+ ลงรูป'}</span>
                                <input
                                  type="file"
                                  accept="image/*"
                                  className="hidden"
                                  onChange={(e) => handleUploadPhotoForPart(item.partCode, e)}
                                />
                              </label>
                            );
                          })()}
                        </td>
                        <td className="py-1 px-1 border-r border-[#444444]">
                          <input
                            type="text"
                            value={rowEdit.partName}
                            onChange={e => handleCellEditChange(item.partCode, 'partName', e.target.value)}
                            className="w-full bg-[#111111] text-white border border-[#00FF00] px-1 py-0.5 text-xs font-bold font-mono focus:outline-none"
                          />
                        </td>
                        {/* Installed Lines Cell */}
                        <td className="py-1 px-1 border-r border-[#444444] text-center min-w-[125px]">
                          <div className="flex flex-wrap items-center justify-center gap-1">
                            {item.applicableLines && item.applicableLines.length > 0 ? (
                              item.applicableLines.map((line: string) => {
                                let badgeColor = 'bg-sky-950 text-sky-300 border-sky-600';
                                if (line === 'E2') badgeColor = 'bg-amber-950 text-amber-300 border-amber-600';
                                else if (line.startsWith('E3')) badgeColor = 'bg-purple-950 text-purple-300 border-purple-600';
                                else if (line === 'E4') badgeColor = 'bg-emerald-950 text-emerald-300 border-emerald-600';
                                else if (line === 'E5') badgeColor = 'bg-teal-950 text-teal-300 border-teal-600';

                                return (
                                  <span key={line} className={`px-1 py-0.2 text-[9px] font-bold border rounded ${badgeColor}`}>
                                    {line}
                                  </span>
                                );
                              })
                            ) : (
                              <span className="text-[10px] text-slate-400">E1-E5</span>
                            )}
                          </div>
                        </td>
                        {collapsedGroups.shotCycle ? (
                          <td
                            onClick={() => toggleGroupCollapse('shotCycle')}
                            className="py-1 px-2 text-center border-r border-[#444444] text-amber-300 text-[10px] cursor-pointer hover:bg-[#222834]"
                            title={isEn ? 'Click to expand Shot columns' : 'คลิกเพื่อขยายคอลัมน์ Shot'}
                          >
                            +7
                          </td>
                        ) : (
                          <>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="number"
                                step="0.5"
                                value={rowEdit.e1_pcm}
                                onChange={e => handleCellEditChange(item.partCode, 'e1_pcm', parseFloat(e.target.value) || 0)}
                                className="w-full bg-[#111111] text-center text-[#00FF00] border border-[#666666] py-0.5 text-xs font-mono"
                              />
                            </td>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="number"
                                step="0.5"
                                value={rowEdit.e2_gold}
                                onChange={e => handleCellEditChange(item.partCode, 'e2_gold', parseFloat(e.target.value) || 0)}
                                className="w-full bg-[#111111] text-center text-[#00FF00] border border-[#666666] py-0.5 text-xs font-mono"
                              />
                            </td>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="number"
                                step="0.5"
                                value={rowEdit.e3_1_pcm}
                                onChange={e => handleCellEditChange(item.partCode, 'e3_1_pcm', parseFloat(e.target.value) || 0)}
                                className="w-full bg-[#111111] text-center text-[#00FF00] border border-[#666666] py-0.5 text-xs font-mono"
                              />
                            </td>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="number"
                                step="0.5"
                                value={rowEdit.e3_2_gold}
                                onChange={e => handleCellEditChange(item.partCode, 'e3_2_gold', parseFloat(e.target.value) || 0)}
                                className="w-full bg-[#111111] text-center text-[#00FF00] border border-[#666666] py-0.5 text-xs font-mono"
                              />
                            </td>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="number"
                                step="0.5"
                                value={rowEdit.e3_3_gold}
                                onChange={e => handleCellEditChange(item.partCode, 'e3_3_gold', parseFloat(e.target.value) || 0)}
                                className="w-full bg-[#111111] text-center text-[#00FF00] border border-[#666666] py-0.5 text-xs font-mono"
                              />
                            </td>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="number"
                                step="0.5"
                                value={rowEdit.e4_bare}
                                onChange={e => handleCellEditChange(item.partCode, 'e4_bare', parseFloat(e.target.value) || 0)}
                                className="w-full bg-[#111111] text-center text-[#00FF00] border border-[#666666] py-0.5 text-xs font-mono"
                              />
                            </td>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="number"
                                step="0.5"
                                value={rowEdit.e5_bare}
                                onChange={e => handleCellEditChange(item.partCode, 'e5_bare', parseFloat(e.target.value) || 0)}
                                className="w-full bg-[#111111] text-center text-[#00FF00] border border-[#666666] py-0.5 text-xs font-mono"
                              />
                            </td>
                          </>
                        )}

                        {/* Batch Edit Matrix Section */}
                        {collapsedGroups.regrindMatrix ? (
                          <td
                            onClick={() => toggleGroupCollapse('regrindMatrix')}
                            className="py-1 px-2 text-center border-r border-[#444444] text-purple-300 text-[10px] tabular-nums cursor-pointer hover:bg-[#222834]"
                            title={isEn ? 'Click to expand Regrind columns' : 'คลิกเพื่อขยายคอลัมน์ Regrind'}
                          >
                            {Number(rowEdit.newSpecMm || 0).toFixed(1)}→{Number(rowEdit.scrapLimitMm || 0).toFixed(1)}
                          </td>
                        ) : (
                          <>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="number"
                                step="0.1"
                                value={rowEdit.newSpecMm}
                                onChange={e => {
                                  const val = parseFloat(e.target.value) || 0;
                                  const calc = calculateRegrindMatrix(val, rowEdit.scrapLimitMm || 0, rowEdit.perGrindMm || '');
                                  handleCellEditChange(item.partCode, 'newSpecMm', val);
                                  handleCellEditChange(item.partCode, 'totalGrindMm', calc.totalGrindMm);
                                  handleCellEditChange(item.partCode, 'regrindCycles', calc.regrindCycles);
                                }}
                                className="w-full bg-[#111111] text-center text-emerald-300 font-bold border border-[#666666] py-0.5 text-xs font-mono"
                              />
                            </td>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="number"
                                step="0.1"
                                value={rowEdit.scrapLimitMm}
                                onChange={e => {
                                  const val = parseFloat(e.target.value) || 0;
                                  const calc = calculateRegrindMatrix(rowEdit.newSpecMm || 0, val, rowEdit.perGrindMm || '');
                                  handleCellEditChange(item.partCode, 'scrapLimitMm', val);
                                  handleCellEditChange(item.partCode, 'totalGrindMm', calc.totalGrindMm);
                                  handleCellEditChange(item.partCode, 'regrindCycles', calc.regrindCycles);
                                }}
                                className="w-full bg-[#111111] text-center text-amber-300 font-bold border border-[#666666] py-0.5 text-xs font-mono"
                              />
                            </td>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="text"
                                value={rowEdit.perGrindMm}
                                onChange={e => {
                                  const pg = e.target.value;
                                  const calc = calculateRegrindMatrix(rowEdit.newSpecMm || 0, rowEdit.scrapLimitMm || 0, pg);
                                  handleCellEditChange(item.partCode, 'perGrindMm', pg);
                                  handleCellEditChange(item.partCode, 'totalGrindMm', calc.totalGrindMm);
                                  handleCellEditChange(item.partCode, 'regrindCycles', calc.regrindCycles);
                                }}
                                className="w-full bg-[#111111] text-center text-purple-300 border border-[#666666] py-0.5 text-xs font-mono"
                              />
                            </td>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="text"
                                value={rowEdit.totalGrindMm}
                                onChange={e => handleCellEditChange(item.partCode, 'totalGrindMm', e.target.value)}
                                className="w-full bg-[#111111] text-center text-purple-300 border border-[#666666] py-0.5 text-xs font-mono"
                              />
                            </td>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="text"
                                value={rowEdit.regrindCycles}
                                onChange={e => handleCellEditChange(item.partCode, 'regrindCycles', e.target.value)}
                                className="w-full bg-[#111111] text-center text-purple-300 font-bold border border-[#666666] py-0.5 text-xs font-mono"
                              />
                            </td>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="text"
                                value={rowEdit.note}
                                onChange={e => handleCellEditChange(item.partCode, 'note', e.target.value)}
                                className="w-full bg-[#111111] text-slate-300 border border-[#666666] px-1 py-0.5 text-[11px] font-mono"
                              />
                            </td>
                          </>
                        )}
                        {collapsedGroups.pricing ? (
                          <td
                            onClick={() => toggleGroupCollapse('pricing')}
                            className="py-1 px-2 text-center border-r border-[#444444] text-cyan-300 text-[10px] tabular-nums cursor-pointer hover:bg-[#222834]"
                            title={isEn ? 'Click to expand Pricing columns' : 'คลิกเพื่อขยายคอลัมน์ราคา'}
                          >
                            {rowEdit.purchasePriceThb ? `฿${Number(rowEdit.purchasePriceThb).toLocaleString()}` : '+3'}
                          </td>
                        ) : (
                          <>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="number"
                                step="any"
                                placeholder="THB"
                                value={rowEdit.purchasePriceThb || ''}
                                onChange={e => handleCellEditChange(item.partCode, 'purchasePriceThb', parseFloat(e.target.value) || 0)}
                                className="w-full bg-[#111111] text-center text-cyan-300 border border-[#666666] py-0.5 text-xs font-mono tabular-nums"
                              />
                            </td>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="number"
                                step="any"
                                placeholder="USD"
                                value={rowEdit.purchasePriceUsd || ''}
                                onChange={e => handleCellEditChange(item.partCode, 'purchasePriceUsd', parseFloat(e.target.value) || 0)}
                                className="w-full bg-[#111111] text-center text-cyan-300 border border-[#666666] py-0.5 text-xs font-mono tabular-nums"
                              />
                            </td>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="text"
                                value={rowEdit.supplier || ''}
                                onChange={e => handleCellEditChange(item.partCode, 'supplier', e.target.value)}
                                className="w-full bg-[#111111] text-slate-300 border border-[#666666] px-1 py-0.5 text-[11px] font-mono"
                              />
                            </td>
                          </>
                        )}
                        <td className="py-1 px-1 text-center bg-[#182818]">
                          <div className="flex items-center justify-center gap-1 text-[11px] text-[#00FF00] font-mono font-bold">
                            EDITING
                          </div>
                        </td>
                      </tr>
                    );
                  }

                  if (isEditingThisRow && inlineEditRowData) {
                    return (
                      <tr key={item.partCode} className="bg-[#242416] border-b border-[#FFCC00] animate-fadeIn">
                        <td className="py-1 px-2 text-center font-bold text-[#FFCC00] border-r border-[#444444]">
                          {item.no}
                        </td>
                        <td className="py-1 px-1 border-r border-[#444444] min-w-[145px]">
                          <select
                            value={inlineEditRowData.stage}
                            onChange={e => setInlineEditRowData({ ...inlineEditRowData, stage: e.target.value })}
                            className="w-full bg-[#111111] text-[#FFCC00] border border-[#FFCC00] p-1 text-[11px] font-mono focus:outline-none min-w-[140px]"
                          >
                            {allStages.map(stg => (
                              <option key={stg} value={stg} className="bg-[#111111] text-white">
                                {stg}
                              </option>
                            ))}
                          </select>
                        </td>
                        {/* Photo / Spec Cell */}
                        <td className="py-1 px-1 border-r border-[#444444] text-center min-w-[85px] w-24">
                          {(() => {
                            const primaryPhoto = getPartPrimaryPhoto(item.partCode);
                            if (primaryPhoto) {
                              return (
                                <div
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openPhotoModal(item);
                                  }}
                                  className="flex flex-col items-center justify-center gap-0.5 cursor-pointer group"
                                  title={isEn ? 'Manage / edit / delete photo' : 'คลิกเพื่อดู แก้ไข หรือลบรูปถ่าย'}
                                >
                                  <div className="w-9 h-9 rounded bg-[#111111] border border-emerald-500/60 overflow-hidden flex items-center justify-center">
                                    <img src={primaryPhoto.dataUrl} alt={item.partName} referrerPolicy="no-referrer" className="w-full h-full object-cover group-hover:scale-110 transition-transform" />
                                  </div>
                                  <span className="text-[8.5px] px-1 rounded bg-emerald-950 text-emerald-300 border border-emerald-600 font-bold font-mono">
                                    {isEn ? 'Edit' : 'จัดการรูป'}
                                  </span>
                                </div>
                              );
                            }
                            return (
                              <label
                                className="flex flex-col items-center justify-center p-1 rounded bg-[#111111] hover:bg-cyan-950 border border-dashed border-[#444444] text-cyan-300 font-mono cursor-pointer w-14 h-10 mx-auto"
                                title={isEn ? 'Attach workpiece photo' : 'แนบรูปถ่ายงานจริง'}
                              >
                                <Camera className="w-3 h-3 text-cyan-400 mb-0.5" />
                                <span className="text-[8.5px] font-bold">{isEn ? '+ Photo' : '+ ลงรูป'}</span>
                                <input
                                  type="file"
                                  accept="image/*"
                                  className="hidden"
                                  onChange={(e) => handleUploadPhotoForPart(item.partCode, e)}
                                />
                              </label>
                            );
                          })()}
                        </td>
                        <td className="py-1 px-1 border-r border-[#444444]">
                          <div className="space-y-1">
                            <input
                              type="text"
                              value={inlineEditRowData.partName}
                              onChange={e => setInlineEditRowData({ ...inlineEditRowData, partName: e.target.value })}
                              className="w-full bg-[#111111] text-white border border-[#FFCC00] px-1 py-0.5 text-xs font-bold font-mono focus:outline-none"
                            />
                          </div>
                        </td>
                        <td className="py-1 px-1 border-r border-[#444444] text-center min-w-[125px]">
                          <div className="flex flex-wrap items-center justify-center gap-1">
                            {item.applicableLines && item.applicableLines.length > 0 ? (
                              item.applicableLines.map((line: string) => {
                                let badgeColor = 'bg-sky-950 text-sky-300 border-sky-600';
                                if (line === 'E2') badgeColor = 'bg-amber-950 text-amber-300 border-amber-600';
                                else if (line.startsWith('E3')) badgeColor = 'bg-purple-950 text-purple-300 border-purple-600';
                                else if (line === 'E4') badgeColor = 'bg-emerald-950 text-emerald-300 border-emerald-600';
                                else if (line === 'E5') badgeColor = 'bg-teal-950 text-teal-300 border-teal-600';

                                return (
                                  <span key={line} className={`px-1 py-0.2 text-[9px] font-bold border rounded ${badgeColor}`}>
                                    {line}
                                  </span>
                                );
                              })
                            ) : (
                              <span className="text-[10px] text-slate-400">Auto</span>
                            )}
                          </div>
                        </td>
                        {collapsedGroups.shotCycle ? (
                          <td
                            onClick={() => toggleGroupCollapse('shotCycle')}
                            className="py-1 px-2 text-center border-r border-[#444444] text-amber-300 text-[10px] cursor-pointer hover:bg-[#222834]"
                            title={isEn ? 'Click to expand Shot columns' : 'คลิกเพื่อขยายคอลัมน์ Shot'}
                          >
                            +7
                          </td>
                        ) : (
                          <>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="number"
                                step="0.5"
                                value={inlineEditRowData.e1_pcm}
                                onChange={e => setInlineEditRowData({ ...inlineEditRowData, e1_pcm: parseFloat(e.target.value) || 0 })}
                                className="w-full bg-[#111111] text-center text-[#00FF00] border border-[#666666] py-0.5 text-xs font-mono"
                              />
                            </td>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="number"
                                step="0.5"
                                value={inlineEditRowData.e2_gold}
                                onChange={e => setInlineEditRowData({ ...inlineEditRowData, e2_gold: parseFloat(e.target.value) || 0 })}
                                className="w-full bg-[#111111] text-center text-[#00FF00] border border-[#666666] py-0.5 text-xs font-mono"
                              />
                            </td>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="number"
                                step="0.5"
                                value={inlineEditRowData.e3_1_pcm}
                                onChange={e => setInlineEditRowData({ ...inlineEditRowData, e3_1_pcm: parseFloat(e.target.value) || 0 })}
                                className="w-full bg-[#111111] text-center text-[#00FF00] border border-[#666666] py-0.5 text-xs font-mono"
                              />
                            </td>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="number"
                                step="0.5"
                                value={inlineEditRowData.e3_2_gold}
                                onChange={e => setInlineEditRowData({ ...inlineEditRowData, e3_2_gold: parseFloat(e.target.value) || 0 })}
                                className="w-full bg-[#111111] text-center text-[#00FF00] border border-[#666666] py-0.5 text-xs font-mono"
                              />
                            </td>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="number"
                                step="0.5"
                                value={inlineEditRowData.e3_3_gold}
                                onChange={e => setInlineEditRowData({ ...inlineEditRowData, e3_3_gold: parseFloat(e.target.value) || 0 })}
                                className="w-full bg-[#111111] text-center text-[#00FF00] border border-[#666666] py-0.5 text-xs font-mono"
                              />
                            </td>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="number"
                                step="0.5"
                                value={inlineEditRowData.e4_bare}
                                onChange={e => setInlineEditRowData({ ...inlineEditRowData, e4_bare: parseFloat(e.target.value) || 0 })}
                                className="w-full bg-[#111111] text-center text-[#00FF00] border border-[#666666] py-0.5 text-xs font-mono"
                              />
                            </td>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="number"
                                step="0.5"
                                value={inlineEditRowData.e5_bare}
                                onChange={e => setInlineEditRowData({ ...inlineEditRowData, e5_bare: parseFloat(e.target.value) || 0 })}
                                className="w-full bg-[#111111] text-center text-[#00FF00] border border-[#666666] py-0.5 text-xs font-mono"
                              />
                            </td>
                          </>
                        )}

                        {/* Inline Row Direct Edit Matrix Inputs */}
                        {collapsedGroups.regrindMatrix ? (
                          <td
                            onClick={() => toggleGroupCollapse('regrindMatrix')}
                            className="py-1 px-2 text-center border-r border-[#444444] text-purple-300 text-[10px] tabular-nums cursor-pointer hover:bg-[#222834]"
                            title={isEn ? 'Click to expand Regrind columns' : 'คลิกเพื่อขยายคอลัมน์ Regrind'}
                          >
                            {Number(inlineEditRowData.newSpecMm || 0).toFixed(1)}→{Number(inlineEditRowData.scrapLimitMm || 0).toFixed(1)}
                          </td>
                        ) : (
                          <>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="number"
                                step="0.1"
                                value={inlineEditRowData.newSpecMm}
                                onChange={e => {
                                  const val = parseFloat(e.target.value) || 0;
                                  const calc = calculateRegrindMatrix(val, inlineEditRowData.scrapLimitMm || 0, inlineEditRowData.perGrindMm || '');
                                  setInlineEditRowData({
                                    ...inlineEditRowData,
                                    newSpecMm: val,
                                    totalGrindMm: calc.totalGrindMm,
                                    regrindCycles: calc.regrindCycles
                                  });
                                }}
                                className="w-full bg-[#111111] text-center text-emerald-300 font-bold border border-[#666666] py-0.5 text-xs font-mono"
                              />
                            </td>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="number"
                                step="0.1"
                                value={inlineEditRowData.scrapLimitMm}
                                onChange={e => {
                                  const val = parseFloat(e.target.value) || 0;
                                  const calc = calculateRegrindMatrix(inlineEditRowData.newSpecMm || 0, val, inlineEditRowData.perGrindMm || '');
                                  setInlineEditRowData({
                                    ...inlineEditRowData,
                                    scrapLimitMm: val,
                                    totalGrindMm: calc.totalGrindMm,
                                    regrindCycles: calc.regrindCycles
                                  });
                                }}
                                className="w-full bg-[#111111] text-center text-amber-300 font-bold border border-[#666666] py-0.5 text-xs font-mono"
                              />
                            </td>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="text"
                                value={inlineEditRowData.perGrindMm}
                                onChange={e => {
                                  const pg = e.target.value;
                                  const calc = calculateRegrindMatrix(inlineEditRowData.newSpecMm || 0, inlineEditRowData.scrapLimitMm || 0, pg);
                                  setInlineEditRowData({
                                    ...inlineEditRowData,
                                    perGrindMm: pg,
                                    totalGrindMm: calc.totalGrindMm,
                                    regrindCycles: calc.regrindCycles
                                  });
                                }}
                                className="w-full bg-[#111111] text-center text-purple-300 border border-[#666666] py-0.5 text-xs font-mono"
                              />
                            </td>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="text"
                                value={inlineEditRowData.totalGrindMm}
                                onChange={e => setInlineEditRowData({ ...inlineEditRowData, totalGrindMm: e.target.value })}
                                className="w-full bg-[#111111] text-center text-purple-300 border border-[#666666] py-0.5 text-xs font-mono"
                              />
                            </td>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="text"
                                value={inlineEditRowData.regrindCycles}
                                onChange={e => setInlineEditRowData({ ...inlineEditRowData, regrindCycles: e.target.value })}
                                className="w-full bg-[#111111] text-center text-purple-300 font-bold border border-[#666666] py-0.5 text-xs font-mono"
                              />
                            </td>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="text"
                                value={inlineEditRowData.note}
                                onChange={e => setInlineEditRowData({ ...inlineEditRowData, note: e.target.value })}
                                className="w-full bg-[#111111] text-slate-300 border border-[#666666] px-1 py-0.5 text-[11px] font-mono"
                              />
                            </td>
                          </>
                        )}
                        {collapsedGroups.pricing ? (
                          <td
                            onClick={() => toggleGroupCollapse('pricing')}
                            className="py-1 px-2 text-center border-r border-[#444444] text-cyan-300 text-[10px] tabular-nums cursor-pointer hover:bg-[#222834]"
                            title={isEn ? 'Click to expand Pricing columns' : 'คลิกเพื่อขยายคอลัมน์ราคา'}
                          >
                            {inlineEditRowData.purchasePriceThb ? `฿${Number(inlineEditRowData.purchasePriceThb).toLocaleString()}` : '+3'}
                          </td>
                        ) : (
                          <>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="number"
                                step="any"
                                placeholder="THB"
                                value={inlineEditRowData.purchasePriceThb || ''}
                                onChange={e => {
                                  const thb = parseFloat(e.target.value) || 0;
                                  setInlineEditRowData({ 
                                    ...inlineEditRowData, 
                                    purchasePriceThb: thb,
                                    purchasePriceUsd: convertThbToUsd(thb, exchangeRate)
                                  });
                                }}
                                className="w-full bg-[#111111] text-center text-cyan-300 border border-[#666666] py-0.5 text-xs font-mono tabular-nums"
                              />
                            </td>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="number"
                                step="any"
                                placeholder="USD"
                                value={inlineEditRowData.purchasePriceUsd || ''}
                                onChange={e => {
                                  const usd = parseFloat(e.target.value) || 0;
                                  setInlineEditRowData({
                                    ...inlineEditRowData,
                                    purchasePriceUsd: usd,
                                    purchasePriceThb: convertUsdToThb(usd, exchangeRate)
                                  });
                                }}
                                className="w-full bg-[#111111] text-center text-cyan-300 border border-[#666666] py-0.5 text-xs font-mono tabular-nums"
                              />
                            </td>
                            <td className="py-1 px-1 border-r border-[#444444]">
                              <input
                                type="text"
                                value={inlineEditRowData.supplier || ''}
                                onChange={e => setInlineEditRowData({ ...inlineEditRowData, supplier: e.target.value })}
                                className="w-full bg-[#111111] text-slate-300 border border-[#666666] px-1 py-0.5 text-[11px] font-mono"
                              />
                            </td>
                          </>
                        )}
                        <td className="py-1 px-1 text-center bg-[#282414]">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={handleSaveInlineEdit}
                              className="px-2 py-1 bg-[#FFCC00] hover:bg-[#e6b800] text-black font-bold text-[11px] flex items-center gap-0.5 cursor-pointer shadow-sm"
                              title={isEn ? 'Save changes' : 'บันทึกการแก้ไข (Save)'}
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>{isEn ? 'Save' : 'บันทึก'}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setInlineEditingPartCode(null);
                                setInlineEditRowData(null);
                              }}
                              className="p-1 bg-[#222222] hover:bg-[#333333] text-slate-400 hover:text-white border border-[#666666] cursor-pointer"
                              title={isEn ? 'Cancel' : 'ยกเลิก (Cancel)'}
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  }

                  return (
                    <tr
                      key={item.partCode}
                      className={`transition-colors border-b border-[#444444] ${
                        isSelected
                          ? 'bg-[#2a2a2a]'
                          : 'bg-[#1e1e1e] hover:bg-[#282828]'
                      }`}
                    >
                      {/* 1. Identification */}
                      <td className="py-1 px-2 text-center font-bold text-slate-400 border-r border-[#444444]">
                        {item.no}
                      </td>
                      <td className="py-1 px-2 border-r border-[#444444] min-w-[145px]">
                        <span className={`inline-block px-1.5 py-0.5 text-[10px] font-bold border bg-[#111111] uppercase whitespace-nowrap ${getStageColor(item.stage)}`}>
                          {item.stage}
                        </span>
                      </td>

                      {/* Photo / Spec Cell */}
                      <td className="py-1 px-1 border-r border-[#444444] text-center min-w-[85px] w-24">
                        {(() => {
                          void photoVersion;
                          const primaryPhoto = getPartPrimaryPhoto(item.partCode);
                          const photoCount = storageService.getPartWorkpiecePhotos(item.partCode).length;

                          if (primaryPhoto) {
                            return (
                              <div
                                onClick={(e) => {
                                  e.stopPropagation();
                                  openPhotoModal(item);
                                }}
                                className="flex flex-col items-center justify-center gap-0.5 cursor-pointer group"
                                title={isEn ? 'Click to view, edit, replace, or delete photo' : 'คลิกเพื่อขยายดู แก้ไข เปลี่ยน หรือลบรูปถ่าย'}
                              >
                                <div className="w-9 h-9 rounded bg-[#111111] border border-emerald-500/60 overflow-hidden flex items-center justify-center shadow-xs relative">
                                  <img src={primaryPhoto.dataUrl} alt={item.partName} referrerPolicy="no-referrer" className="w-full h-full object-cover group-hover:scale-110 transition-transform" />
                                  {photoCount > 1 && (
                                    <span className="absolute top-0 right-0 px-0.5 text-[7.5px] leading-tight font-mono font-bold bg-black/80 text-cyan-300 rounded-bl">
                                      {photoCount}
                                    </span>
                                  )}
                                </div>
                                <span className="text-[8.5px] px-1 py-0.2 rounded bg-emerald-950 text-emerald-300 border border-emerald-600 font-bold font-mono">
                                  {isEn ? '🟢 Photo' : '🟢 มีรูปจริง'}
                                </span>
                              </div>
                            );
                          }

                          return (
                            <label
                              onClick={(e) => e.stopPropagation()}
                              className="flex flex-col items-center justify-center p-1 rounded bg-[#111111] hover:bg-cyan-950 border border-dashed border-[#444444] hover:border-cyan-400 text-cyan-300 font-mono cursor-pointer transition-colors w-14 h-10 mx-auto"
                              title={isEn ? 'Upload real workpiece photo' : 'คลิกเพื่อแนบรูปถ่ายงานจริง (Upload Real Workpiece Photo)'}
                            >
                              <div className="flex items-center gap-1 text-[9px] font-bold">
                                <Camera className="w-3 h-3 text-cyan-400" />
                                <span>{isEn ? '+ Photo' : '+ ลงรูป'}</span>
                              </div>
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={(e) => handleUploadPhotoForPart(item.partCode, e)}
                              />
                            </label>
                          );
                        })()}
                      </td>
                      <td className="py-1 px-2 font-bold text-white border-r border-[#444444]">
                        <div className="flex items-center justify-between gap-1 group">
                          <div>
                            <span 
                              onClick={() => setSelectedPartForLadder(item)} 
                              className="block cursor-pointer hover:text-[#00FF00] transition-colors leading-tight"
                              title={isEn ? 'Click to open Regrind Cycle Ladder & Spec Check' : 'คลิกเพื่อเปิดตารางคำนวณรอบเจียรลับคม (Grind Ladder)'}
                            >
                              {item.partName}
                            </span>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <span className="text-[10px] font-mono text-slate-400 font-normal">
                                DWG: {item.drawingNo}
                              </span>
                              {item.partName.includes('Ø7') && (
                                <span className="text-[9px] px-1 py-0.2 rounded bg-sky-950 text-sky-300 border border-sky-700 font-bold">
                                  Ø7
                                </span>
                              )}
                              {item.partName.includes('Ø5') && (
                                <span className="text-[9px] px-1 py-0.2 rounded bg-amber-950 text-amber-300 border border-amber-700 font-bold">
                                  Ø5
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedPartForLadder(item);
                              }}
                              className="p-1 rounded bg-[#111111] hover:bg-[#00FF00]/20 text-slate-400 hover:text-[#00FF00] border border-[#444444] transition-all cursor-pointer opacity-80 group-hover:opacity-100"
                              title={isEn ? 'Open Regrind Cycle Ladder & Spec Audit' : 'เปิดตารางคำนวณรอบเจียรลับคม (Grind Ladder & Spec Audit)'}
                            >
                              <Calculator className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedPartForQrModal(item);
                              }}
                              className="p-1 rounded bg-[#111111] hover:bg-cyan-950 text-slate-400 hover:text-cyan-300 border border-[#444444] transition-all cursor-pointer opacity-80 group-hover:opacity-100"
                              title={isEn ? 'Print Tooling QR Code & Barcode Label' : 'พิมพ์ฉลาก Tooling QR Code & Barcode (Idea 5 & 7)'}
                            >
                              <QrCode className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </td>

                      {/* Installed Lines Badges (Idea 4) */}
                      <td className="py-1 px-1.5 border-r border-[#444444] text-center">
                        <div className="flex flex-wrap items-center justify-center gap-1">
                          {item.applicableLines && item.applicableLines.length > 0 ? (
                            item.applicableLines.map((line: string) => {
                              let badgeColor = 'bg-sky-950 text-sky-300 border-sky-600';
                              if (line === 'E2') badgeColor = 'bg-amber-950 text-amber-300 border-amber-600';
                              else if (line.startsWith('E3')) badgeColor = 'bg-purple-950 text-purple-300 border-purple-600';
                              else if (line === 'E4') badgeColor = 'bg-emerald-950 text-emerald-300 border-emerald-600';
                              else if (line === 'E5') badgeColor = 'bg-teal-950 text-teal-300 border-teal-600';

                              const lineQtyMap: Record<string, number | undefined> = {
                                'E1': item.installQty.e1,
                                'E2': item.installQty.e2,
                                'E3-1': item.installQty.e3_1,
                                'E3-2': item.installQty.e3_2,
                                'E3-3': item.installQty.e3_3,
                                'E4': item.installQty.e4,
                                'E5': item.installQty.e5,
                              };
                              const qty = lineQtyMap[line];

                              return (
                                <span
                                  key={line}
                                  className={`px-1 py-0.2 rounded text-[10px] font-bold border ${badgeColor}`}
                                  title={`${line}: ${qty !== undefined ? `${qty} pcs installed` : 'Active'}`}
                                >
                                  {line}{qty ? ` (${qty})` : ''}
                                </span>
                              );
                            })
                          ) : (
                            <span className="text-slate-600 text-[10px]">-</span>
                          )}
                        </div>
                      </td>

                      {/* 2. Shot Usage Cycle Standards */}
                      {collapsedGroups.shotCycle ? (
                        <td
                          onClick={() => toggleGroupCollapse('shotCycle')}
                          className="py-1 px-2 text-center text-amber-300/90 border-r border-[#444444] text-[10px] tabular-nums cursor-pointer hover:bg-[#252b36]"
                          title={isEn ? 'Click to expand Shot Cycle columns' : 'คลิกเพื่อขยายคอลัมน์รอบ Shot'}
                        >
                          {item.applicableLines?.length || 0}L +
                        </td>
                      ) : (
                        <>
                          <td className="py-1 px-2 text-center text-[#00FF00] border-r border-[#444444] tabular-nums">
                            {item.shotLifeCycle.e1_pcm !== undefined ? `${item.shotLifeCycle.e1_pcm}M` : '-'}
                          </td>
                          <td className="py-1 px-2 text-center text-[#00FF00] border-r border-[#444444] tabular-nums">
                            {item.shotLifeCycle.e2_gold !== undefined ? `${item.shotLifeCycle.e2_gold}M` : '-'}
                          </td>
                          <td className="py-1 px-2 text-center text-[#00FF00] border-r border-[#444444] tabular-nums">
                            {item.shotLifeCycle.e3_1_pcm !== undefined ? `${item.shotLifeCycle.e3_1_pcm}M` : '-'}
                          </td>
                          <td className="py-1 px-2 text-center text-[#00FF00] border-r border-[#444444] tabular-nums">
                            {item.shotLifeCycle.e3_2_gold !== undefined ? `${item.shotLifeCycle.e3_2_gold}M` : '-'}
                          </td>
                          <td className="py-1 px-2 text-center text-[#00FF00] border-r border-[#444444] tabular-nums">
                            {item.shotLifeCycle.e3_3_gold !== undefined ? `${item.shotLifeCycle.e3_3_gold}M` : '-'}
                          </td>
                          <td className="py-1 px-2 text-center text-[#00FF00] border-r border-[#444444] tabular-nums">
                            {item.shotLifeCycle.e4_bare !== undefined ? `${item.shotLifeCycle.e4_bare}M` : '-'}
                          </td>
                          <td className="py-1 px-2 text-center text-[#00FF00] border-r border-[#444444] tabular-nums">
                            {item.shotLifeCycle.e5_bare !== undefined ? `${item.shotLifeCycle.e5_bare}M` : '-'}
                          </td>
                        </>
                      )}

                      {/* 3. Regrind Standards Matrix (Specs & Calculated Cycles) */}
                      {collapsedGroups.regrindMatrix ? (
                        <td
                          onClick={() => toggleGroupCollapse('regrindMatrix')}
                          className="py-1 px-2 text-center text-purple-300/90 border-r border-[#444444] text-[10px] tabular-nums cursor-pointer hover:bg-[#252b36]"
                          title={isEn ? 'Click to expand Re-Grinding Matrix columns' : 'คลิกเพื่อขยายคอลัมน์มาตรฐานเจียร'}
                        >
                          {item.newSpecMm ? item.newSpecMm.toFixed(1) : '-'}→{item.scrapLimitMm ? item.scrapLimitMm.toFixed(1) : '-'}
                        </td>
                      ) : (
                        <>
                          <td className="py-1 px-2 text-center text-emerald-300 font-bold border-r border-[#444444] tabular-nums">
                            {item.newSpecMm ? `${item.newSpecMm.toFixed(2)} mm` : '-'}
                          </td>
                          <td className="py-1 px-2 text-center text-amber-300 font-bold border-r border-[#444444] tabular-nums">
                            {item.scrapLimitMm ? `${item.scrapLimitMm.toFixed(2)} mm` : '-'}
                          </td>
                          <td className="py-1 px-2 text-center border-r border-[#444444]">
                            {isDisposable ? (
                              <span className="text-[10px] text-[#C40045] bg-[#22000c] px-1 py-0.2 border border-[#C40045]">
                                Disposable
                              </span>
                            ) : (
                              <span className="text-purple-300 tabular-nums">{item.regrindStandard?.perGrindMm || '-'}</span>
                            )}
                          </td>
                          <td className="py-1 px-2 text-center text-purple-300 border-r border-[#444444] tabular-nums">
                            {(() => {
                              const totalStr = item.regrindStandard?.totalGrindMm;
                              if (totalStr === '-' || !totalStr) return '-';
                              const totalNum = parseFloat(String(totalStr));
                              const diff = (item.newSpecMm && item.scrapLimitMm) ? Number((item.newSpecMm - item.scrapLimitMm).toFixed(2)) : null;
                              const mismatch = !isDisposable && diff !== null && Number.isFinite(totalNum) && Math.abs(diff - totalNum) > 0.02;
                              return (
                                <span
                                  className={mismatch ? 'inline-flex items-center gap-1 text-amber-300 font-bold' : ''}
                                  title={
                                    mismatch
                                      ? (isEn
                                          ? `Warning: L₀ - L_min = ${diff?.toFixed(2)} mm ≠ Total ${totalNum.toFixed(2)} mm`
                                          : `คำเตือน: L₀ - L_min = ${diff?.toFixed(2)} mm ≠ Total ${totalNum.toFixed(2)} mm`)
                                      : undefined
                                  }
                                >
                                  {totalStr} mm
                                  {mismatch && <AlertTriangle className="w-3 h-3 text-amber-400" />}
                                </span>
                              );
                            })()}
                          </td>
                          <td className="py-1 px-2 text-center text-purple-300 font-bold border-r border-[#444444] tabular-nums">
                            {item.regrindStandard?.regrindCycles ?? '-'}
                          </td>
                          <td 
                            className="py-1 px-2 text-slate-300 text-[11px] truncate max-w-[180px] border-r border-[#444444]" 
                            title={isEn && item.regrindStandard?.note ? item.regrindStandard.note.replace(/\s*\([^)]*[\u0E00-\u0E7F][^)]*\)/g, '').trim() : item.regrindStandard?.note}
                          >
                            {item.regrindStandard?.note && item.regrindStandard?.note !== '-'
                              ? (isEn
                                  ? item.regrindStandard.note.replace(/\s*\([^)]*[\u0E00-\u0E7F][^)]*\)/g, '').trim() || item.regrindStandard.note
                                  : item.regrindStandard.note)
                              : '-'}
                          </td>
                        </>
                      )}

                      {collapsedGroups.pricing ? (
                        <td
                          onClick={() => toggleGroupCollapse('pricing')}
                          className="py-1 px-2 text-center text-cyan-300 font-bold border-r border-[#444444] text-[10px] tabular-nums cursor-pointer hover:bg-[#252b36]"
                          title={isEn ? 'Click to expand Pricing & Supplier columns' : 'คลิกเพื่อขยายคอลัมน์ราคาและผู้ผลิต'}
                        >
                          {item.purchasePriceThb ? `฿${item.purchasePriceThb.toLocaleString()}` : '-'}
                        </td>
                      ) : (
                        <>
                          <td className="py-1 px-2 text-center text-cyan-300 font-bold border-r border-[#444444] tabular-nums">
                            {item.purchasePriceThb ? `฿${item.purchasePriceThb.toLocaleString()}` : '-'}
                          </td>
                          <td className="py-1 px-2 text-center text-cyan-300 border-r border-[#444444] tabular-nums">
                            {item.purchasePriceUsd ? `$${item.purchasePriceUsd.toLocaleString()}` : '-'}
                          </td>
                          <td className="py-1 px-2 text-slate-300 text-[11px] truncate max-w-[120px] border-r border-[#444444]" title={item.supplier}>
                            {item.supplier || '-'}
                          </td>
                        </>
                      )}

                      {/* 5. Row Action Buttons: Move, Edit and Delete */}
                      <td className="py-1 px-2 text-center">
                        <div className="flex items-center justify-center gap-1">
                          {/* Reorder Buttons (Compact Grid) */}
                          <div className="grid grid-cols-2 gap-0.5 mr-1 border-r border-[#444444] pr-1.5">
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleMovePart(item.partCode, 'top');
                              }}
                              disabled={partMasters.findIndex(p => p.partCode === item.partCode) === 0}
                              className={`p-0.5 rounded ${partMasters.findIndex(p => p.partCode === item.partCode) === 0 ? 'text-slate-800 cursor-not-allowed' : 'text-emerald-500 hover:text-emerald-400 hover:bg-emerald-500/10 cursor-pointer'}`}
                              title={isEn ? 'Move to Top' : 'ย้ายไปบนสุด (Move to Top)'}
                            >
                              <ChevronsUp className="w-3 h-3" />
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                setSwapTargetPart(item);
                                setSwapTargetPosInput(String(item.no));
                              }}
                              className="p-0.5 rounded text-sky-400 hover:text-sky-300 hover:bg-sky-400/10 cursor-pointer"
                              title={isEn ? 'Move to Position...' : 'ย้ายไปยังลำดับที่... (Move to Position)'}
                            >
                              <Repeat className="w-3 h-3" />
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleMovePart(item.partCode, 'up');
                              }}
                              disabled={partMasters.findIndex(p => p.partCode === item.partCode) === 0}
                              className={`p-0.5 rounded ${partMasters.findIndex(p => p.partCode === item.partCode) === 0 ? 'text-slate-800 cursor-not-allowed' : 'text-slate-400 hover:text-white hover:bg-slate-700 cursor-pointer'}`}
                              title={isEn ? 'Move Up' : 'เลื่อนขึ้น (Move Up)'}
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleMovePart(item.partCode, 'down');
                              }}
                              disabled={partMasters.findIndex(p => p.partCode === item.partCode) === partMasters.length - 1}
                              className={`p-0.5 rounded ${partMasters.findIndex(p => p.partCode === item.partCode) === partMasters.length - 1 ? 'text-slate-800 cursor-not-allowed' : 'text-slate-400 hover:text-white hover:bg-slate-700 cursor-pointer'}`}
                              title={isEn ? 'Move Down' : 'เลื่อนลง (Move Down)'}
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                            <button
                              onClick={(e) => {
                                e.stopPropagation();
                                handleMovePart(item.partCode, 'bottom');
                              }}
                              disabled={partMasters.findIndex(p => p.partCode === item.partCode) === partMasters.length - 1}
                              className={`p-0.5 rounded ${partMasters.findIndex(p => p.partCode === item.partCode) === partMasters.length - 1 ? 'text-slate-800 cursor-not-allowed' : 'text-rose-500 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer'}`}
                              title={isEn ? 'Move to Bottom' : 'ย้ายไปล่างสุด (Move to Bottom)'}
                            >
                              <ChevronsDown className="w-3 h-3" />
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDeleteTargetPart(item);
                            }}
                            className="p-1 bg-[#111111] hover:bg-[#2b000a] text-slate-400 hover:text-[#C40045] border border-[#555555] hover:border-[#C40045] transition-colors cursor-pointer"
                            title={isEn ? 'Delete Part' : 'ลบชิ้นส่วนนี้ (Delete Part)'}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>

                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ======================================================== */}
      {/* 6. DELETE CONFIRMATION MODAL */}
      {/* ======================================================== */}
      <DeleteConfirmationModal
        isOpen={!!deleteTargetPart}
        onClose={() => setDeleteTargetPart(null)}
        onConfirm={handleConfirmDeletePart}
        title={isEn ? 'Confirm Delete Part Master' : 'ยืนยันการลบชิ้นส่วนแม่พิมพ์ (Delete Part Master)'}
        itemName={deleteTargetPart ? `${deleteTargetPart.partName} (${deleteTargetPart.partCode})` : ''}
        itemDetails={deleteTargetPart ? `Stage: ${deleteTargetPart.stage} | Total Installed: ${deleteTargetPart.installQty.totalQty} EA` : ''}
        warningText={
          isEn
            ? 'Deleting this part will permanently remove its Life Standards and production line installation quantities.'
            : 'การลบชิ้นส่วนนี้จะลบสเปกอายุการใช้งาน (Life Standards) และจำนวนติดตั้งในสายการผลิต (Matrix) ทั้งหมดออกอย่างถาวร'
        }
      />

      {/* ======================================================== */}
      {/* 7. STAGE GROUPING MANAGEMENT MODAL */}
      {/* ======================================================== */}
      <StageManagementModal
        isOpen={isStageManagerOpen}
        onClose={() => setIsStageManagerOpen(false)}
        onSave={loadDatabaseData}
      />

      {/* ======================================================== */}
      {/* 8. REGRIND LADDER & SPEC VERIFICATION MODAL */}
      {/* ======================================================== */}
      <PartRegrindLadderModal
        isOpen={!!selectedPartForLadder}
        onClose={() => setSelectedPartForLadder(null)}
        partRow={selectedPartForLadder}
      />

      {/* ======================================================== */}
      {/* 9. QR CODE & BARCODE TOOLING LABEL MODAL (Idea 5 & 7) */}
      {/* ======================================================== */}
      <PartQrLabelModal
        isOpen={!!selectedPartForQrModal}
        onClose={() => setSelectedPartForQrModal(null)}
        partRow={selectedPartForQrModal}
      />

      {/* ======================================================== */}
      {/* 10. REAL WORKPIECE PHOTO VIEWER & UPLOADER MODAL */}
      {/* ======================================================== */}
      {selectedPartForPhoto && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-4 animate-fadeIn"
          onClick={closePhotoModal}
        >
          <div
            className="bg-[#0b101b] border-2 border-cyan-500/50 rounded-2xl p-4 max-w-lg w-full text-slate-100 shadow-2xl relative space-y-3"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <div className="flex items-center gap-2 min-w-0">
                <Camera className="w-4 h-4 text-cyan-400 shrink-0" />
                <h3 className="text-xs font-bold text-white truncate">
                  {isEn ? `Workpiece Photo: ${selectedPartForPhoto.partName}` : `รูปถ่ายงานจริง: ${selectedPartForPhoto.partName}`}
                </h3>
              </div>
              <button
                type="button"
                onClick={closePhotoModal}
                className="p-1 text-slate-400 hover:text-white rounded cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {(() => {
              void photoVersion;
              const photos = storageService.getPartWorkpiecePhotos(selectedPartForPhoto.partCode);
              const activePhoto =
                photos.find(p => p.id === activePhotoId) ||
                photos.find(p => p.isPrimary) ||
                photos[0] ||
                null;
              const activeIdx = activePhoto ? photos.findIndex(p => p.id === activePhoto.id) : -1;

              if (!activePhoto) {
                return (
                  <div className="space-y-3">
                    <div className="rounded-xl border border-dashed border-white/20 bg-slate-950/70 h-56 flex flex-col items-center justify-center gap-2 text-slate-400">
                      <ImageIcon className="w-10 h-10 text-slate-600" />
                      <p className="text-xs font-medium">
                        {isEn ? 'No photo uploaded for this part yet' : 'ยังไม่มีรูปถ่ายสำหรับชิ้นงานนี้'}
                      </p>
                      <label className="mt-1 px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-400 text-slate-950 font-bold text-xs flex items-center gap-1.5 cursor-pointer hover:brightness-110 shadow">
                        <Upload className="w-3.5 h-3.5" />
                        <span>
                          {isPhotoProcessing
                            ? (isEn ? 'Uploading...' : 'กำลังอัปโหลด...')
                            : (isEn ? 'Upload Photo' : 'อัปโหลดรูปถ่าย')}
                        </span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          disabled={isPhotoProcessing}
                          onChange={(e) => handleUploadPhotoForPart(selectedPartForPhoto.partCode, e)}
                        />
                      </label>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/10">
                      <span className="text-[11px] font-mono text-slate-400">
                        DWG: {selectedPartForPhoto.drawingNo || '-'}
                      </span>
                      <button
                        type="button"
                        onClick={closePhotoModal}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
                      >
                        {isEn ? 'Close' : 'ปิดหน้าต่าง'}
                      </button>
                    </div>
                  </div>
                );
              }

              const isEditingCaption = editingPhotoCaptionId === activePhoto.id;
              const isConfirmingDelete = confirmDeletePhotoId === activePhoto.id;

              return (
                <div className="space-y-3">
                  {/* Preview */}
                  <div className="relative rounded-xl overflow-hidden border border-white/15 bg-slate-950 h-60 flex items-center justify-center">
                    <img
                      src={activePhoto.dataUrl}
                      alt={activePhoto.caption || selectedPartForPhoto.partName}
                      referrerPolicy="no-referrer"
                      className="max-h-full max-w-full object-contain"
                    />
                    <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-black/75 text-emerald-300 font-mono text-[10px] font-bold border border-emerald-500/40">
                      {activePhoto.isPrimary
                        ? (isEn ? '🟢 Primary Photo' : '🟢 รูปหลัก (Workpiece Photo)')
                        : (isEn ? `Photo ${activeIdx + 1}/${photos.length}` : `รูปที่ ${activeIdx + 1}/${photos.length}`)}
                    </span>
                    {!activePhoto.isPrimary && (
                      <button
                        type="button"
                        onClick={() => handleSetPrimaryPhoto(selectedPartForPhoto.partCode, activePhoto.id)}
                        className="absolute bottom-2 right-2 px-2 py-0.5 rounded bg-cyan-950/90 hover:bg-cyan-900 text-cyan-200 border border-cyan-500/50 text-[10px] font-bold cursor-pointer flex items-center gap-1"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        <span>{isEn ? 'Set Primary' : 'ตั้งเป็นรูปหลัก'}</span>
                      </button>
                    )}
                  </div>

                  {/* Caption editor */}
                  <div className="bg-slate-900/70 border border-white/10 rounded-lg px-2.5 py-2">
                    {isEditingCaption ? (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={photoCaptionDraft}
                          onChange={(e) => setPhotoCaptionDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSavePhotoCaption(activePhoto.id);
                            if (e.key === 'Escape') setEditingPhotoCaptionId(null);
                          }}
                          placeholder={isEn ? 'Enter photo caption...' : 'ระบุคำอธิบายรูป...'}
                          className="flex-1 bg-slate-950 border border-cyan-500/60 rounded px-2 py-1 text-xs text-white focus:outline-none"
                          autoFocus
                        />
                        <button
                          type="button"
                          onClick={() => handleSavePhotoCaption(activePhoto.id)}
                          className="px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3 h-3" />
                          <span>{isEn ? 'Save' : 'บันทึก'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingPhotoCaptionId(null)}
                          className="p-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                          aria-label="Cancel"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs text-slate-200 truncate">
                            {activePhoto.caption || (isEn ? 'No caption' : 'ไม่มีคำอธิบาย')}
                          </div>
                          <div className="text-[10px] font-mono text-slate-400 truncate">
                            {activePhoto.fileName || '-'}
                            {activePhoto.uploadedAt
                              ? ` · ${new Date(activePhoto.uploadedAt).toLocaleString(isEn ? 'en-GB' : 'th-TH')}`
                              : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingPhotoCaptionId(activePhoto.id);
                            setPhotoCaptionDraft(activePhoto.caption || '');
                          }}
                          className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-cyan-300 border border-white/10 text-[11px] font-medium flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>{isEn ? 'Edit Note' : 'แก้ไขข้อความ'}</span>
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Multi-photo thumbnail strip */}
                  {photos.length > 1 && (
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                      {photos.map((p, idx) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setActivePhotoId(p.id);
                            setEditingPhotoCaptionId(null);
                            setConfirmDeletePhotoId(null);
                          }}
                          className={`relative w-12 h-12 rounded-lg overflow-hidden shrink-0 border-2 cursor-pointer transition-all ${
                            p.id === activePhoto.id
                              ? 'border-cyan-400 scale-105'
                              : p.isPrimary
                              ? 'border-emerald-500/70'
                              : 'border-white/15 opacity-75 hover:opacity-100'
                          }`}
                          title={p.caption || `Photo ${idx + 1}`}
                        >
                          <img src={p.dataUrl} alt={p.caption || ''} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                          {p.isPrimary && (
                            <span className="absolute bottom-0 inset-x-0 bg-emerald-600/90 text-[7px] font-bold text-center text-white">
                              {isEn ? 'MAIN' : 'หลัก'}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Action Footer */}
                  {isConfirmingDelete ? (
                    <div className="flex items-center justify-between gap-2 pt-2 border-t border-rose-500/30 bg-rose-950/25 rounded-lg px-2.5 py-2">
                      <span className="text-xs font-bold text-rose-300 flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        {isEn ? 'Delete this photo permanently?' : 'ยืนยันลบรูปนี้ใช่หรือไม่?'}
                      </span>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setConfirmDeletePhotoId(null)}
                          className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 cursor-pointer"
                        >
                          {isEn ? 'Cancel' : 'ยกเลิก'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeletePhotoForPart(selectedPartForPhoto.partCode, activePhoto.id)}
                          className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-bold text-white flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{isEn ? 'Delete' : 'ยืนยันลบ'}</span>
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
                      <span className="text-[11px] font-mono text-slate-400">
                        DWG: {selectedPartForPhoto.drawingNo || '-'}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setConfirmDeletePhotoId(activePhoto.id)}
                          className="px-2.5 py-1.5 rounded-xl bg-rose-950/80 hover:bg-rose-900 border border-rose-500/50 text-rose-300 font-bold text-xs flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>{isEn ? 'Delete' : 'ลบรูป'}</span>
                        </button>
                        <label className="px-2.5 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/60 text-amber-200 font-bold text-xs flex items-center gap-1 cursor-pointer">
                          <Upload className="w-3.5 h-3.5" />
                          <span>
                            {isPhotoProcessing
                              ? (isEn ? 'Saving...' : 'กำลังบันทึก...')
                              : (isEn ? 'Replace' : 'เปลี่ยนรูป')}
                          </span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            disabled={isPhotoProcessing}
                            onChange={(e) => handleUploadPhotoForPart(selectedPartForPhoto.partCode, e, activePhoto.id)}
                          />
                        </label>
                        <label className="px-2.5 py-1.5 rounded-xl bg-gradient-to-r from-cyan-500 to-emerald-400 text-slate-950 font-bold text-xs flex items-center gap-1 cursor-pointer hover:brightness-110 shadow">
                          <Plus className="w-3.5 h-3.5" />
                          <span>{isEn ? 'Add Photo' : 'เพิ่มรูป'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            disabled={isPhotoProcessing}
                            onChange={(e) => handleUploadPhotoForPart(selectedPartForPhoto.partCode, e)}
                          />
                        </label>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 11. DISCARD UNSAVED CHANGES CONFIRMATION MODAL */}
      {/* ======================================================== */}
      {isDiscardConfirmOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn"
          onClick={() => setIsDiscardConfirmOpen(false)}
        >
          <div
            className="bg-[#111520] border border-amber-500/50 rounded-xl p-5 max-w-sm w-full text-slate-100 shadow-2xl space-y-4 font-sans"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start gap-3">
              <div className="p-2 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-300 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">
                  {isEn ? 'Discard unsaved edits?' : 'ยกเลิกการแก้ไขที่ยังไม่ได้บันทึก?'}
                </h3>
                <p className="text-xs text-slate-300 mt-1">
                  {isEn
                    ? 'You have unsaved changes in table edit mode. Discard them and exit?'
                    : 'คุณมีการแก้ไขตัวเลขในตารางที่ยังไม่ได้บันทึก ต้องการละทิ้งการเปลี่ยนแปลงและออกใช่หรือไม่?'}
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-700/60">
              <button
                type="button"
                onClick={() => setIsDiscardConfirmOpen(false)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
              >
                {isEn ? 'Keep Editing' : 'แก้ไขต่อ'}
              </button>
              <button
                type="button"
                onClick={confirmDiscardEdit}
                className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
              >
                {isEn ? 'Discard Changes' : 'ยืนยันยกเลิก'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* 12. MOVE TO POSITION / SWAP ROW MODAL */}
      {/* ======================================================== */}
      {swapTargetPart && (
        <div
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-fadeIn"
          onClick={() => setSwapTargetPart(null)}
        >
          <form
            className="bg-[#111520] border border-sky-500/50 rounded-xl p-5 max-w-sm w-full text-slate-100 shadow-2xl space-y-4 font-sans"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              const targetNo = parseInt(swapTargetPosInput, 10);
              if (!isNaN(targetNo) && targetNo >= 1 && targetNo <= partMasters.length) {
                handleMovePart(swapTargetPart.partCode, 'swap', targetNo - 1);
                setSwapTargetPart(null);
              } else {
                showToast(isEn ? `Please enter a valid row number (1–${partMasters.length}).` : `กรุณาระบุลำดับที่ถูกต้อง (1–${partMasters.length})`, 'error');
              }
            }}
          >
            <div className="flex items-center justify-between border-b border-slate-700/60 pb-2">
              <div className="flex items-center gap-2">
                <Repeat className="w-4 h-4 text-sky-400" />
                <h3 className="text-sm font-bold text-white">
                  {isEn ? 'Move Row Position' : 'ย้ายลำดับแถวชิ้นส่วน'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSwapTargetPart(null)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2">
              <p className="text-xs text-slate-300">
                {isEn
                  ? `Move No. ${swapTargetPart.no} (${swapTargetPart.partName}) to row position (1–${partMasters.length}):`
                  : `ย้ายรายการ No. ${swapTargetPart.no} (${swapTargetPart.partName}) ไปยังลำดับที่ (1–${partMasters.length}):`}
              </p>
              <input
                type="number"
                min={1}
                max={partMasters.length}
                autoFocus
                value={swapTargetPosInput}
                onChange={(e) => setSwapTargetPosInput(e.target.value)}
                className="w-full bg-slate-900 border border-sky-500/60 rounded-lg px-3 py-2 text-sm font-mono font-bold text-white tabular-nums focus:outline-none focus:border-sky-400"
              />
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-700/60">
              <button
                type="button"
                onClick={() => setSwapTargetPart(null)}
                className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold cursor-pointer"
              >
                {isEn ? 'Cancel' : 'ยกเลิก'}
              </button>
              <button
                type="submit"
                className="px-3.5 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-xs font-bold cursor-pointer"
              >
                {isEn ? 'Move Row' : 'ย้ายลำดับ'}
              </button>
            </div>
          </form>
        </div>
      )}

    </div>
  );
};
