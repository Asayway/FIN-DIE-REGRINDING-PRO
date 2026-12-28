import { PartMaster } from '../types';

export type ToolingFilterCategory = 'ALL' | 'PUNCH' | 'DIE' | 'BLADE' | 'PIN' | 'OTHER';

export const TOOLING_CATEGORY_OPTIONS: Array<{
  id: Exclude<ToolingFilterCategory, 'ALL'>;
  labelEn: string;
  labelTh: string;
}> = [
  { id: 'PUNCH', labelEn: 'Punch', labelTh: 'Punch (พั้นช์)' },
  { id: 'DIE', labelEn: 'Die', labelTh: 'Die (ดาย)' },
  { id: 'BLADE', labelEn: 'Blade', labelTh: 'Blade (ใบมีด)' },
  { id: 'PIN', labelEn: 'Pin', labelTh: 'Pin (พิน)' },
  { id: 'OTHER', labelEn: 'Other', labelTh: 'Other (อื่นๆ)' }
];

const DIRECT_CATEGORY_MAP: Record<string, Exclude<ToolingFilterCategory, 'ALL'>> = {
  PUNCH: 'PUNCH',
  DIE: 'DIE',
  BLADE: 'BLADE',
  PIN: 'PIN',
  OTHER: 'OTHER',
  EXPANDER: 'OTHER',
  BUSHING: 'OTHER',
  SHIM_PLATE: 'OTHER',
  MISC: 'OTHER'
};

export function normalizeToolingFilterCategory(value?: string | null): ToolingFilterCategory {
  const upper = String(value || 'ALL').trim().toUpperCase();
  if (upper === 'ALL') return 'ALL';
  if (DIRECT_CATEGORY_MAP[upper]) return DIRECT_CATEGORY_MAP[upper];
  if (upper === 'CORNER_CUT' || upper === 'CENTER_PUNCH') return 'PUNCH';
  return 'ALL';
}

export function resolveToolingCategory(params: {
  partMaster?: PartMaster;
  partName?: string | null;
  partCode?: string | null;
}): Exclude<ToolingFilterCategory, 'ALL'> {
  const { partMaster, partName, partCode } = params;
  const masterCategoryUpper = String(partMaster?.category || '').trim().toUpperCase();

  // Respect non-ambiguous explicit categories from Part Master immediately
  if (
    masterCategoryUpper === 'OTHER' ||
    masterCategoryUpper === 'EXPANDER' ||
    masterCategoryUpper === 'BUSHING' ||
    masterCategoryUpper === 'SHIM_PLATE' ||
    masterCategoryUpper === 'MISC'
  ) {
    return 'OTHER';
  }
  if (masterCategoryUpper === 'DIE' || masterCategoryUpper === 'BLADE' || masterCategoryUpper === 'PIN') {
    return masterCategoryUpper;
  }

  const nameUpper = String(partMaster?.partName || partName || '').trim().toUpperCase();
  const codeUpper = String(partMaster?.partCode || partCode || '').trim().toUpperCase();

  if (nameUpper.includes('DIE')) return 'DIE';
  if (nameUpper.includes('BLADE') || nameUpper.includes('CUTTER')) return 'BLADE';
  if (/\bPIN\b/.test(nameUpper) || nameUpper.includes('FEED PIN') || nameUpper.includes('GUIDE PIN')) return 'PIN';
  if (
    nameUpper.includes('PUNCH') ||
    nameUpper.includes('PUNCE') ||
    nameUpper.includes('BURRING')
  ) {
    return 'PUNCH';
  }

  if (codeUpper.includes('BLADE')) return 'BLADE';
  if (codeUpper.includes('PIN')) return 'PIN';
  if (codeUpper.includes('DIE') || /-D$/.test(codeUpper)) return 'DIE';
  if (codeUpper.includes('PUNCH') || /-P$/.test(codeUpper)) return 'PUNCH';

  if (masterCategoryUpper === 'PUNCH') return 'PUNCH';
  if (masterCategoryUpper === 'CORNER_CUT' || masterCategoryUpper === 'CENTER_PUNCH') return 'PUNCH';

  return 'OTHER';
}

export function getToolingCategoryLabel(category: string | undefined, isEn: boolean): string {
  const norm = normalizeToolingFilterCategory(category);
  if (norm === 'ALL') {
    return isEn ? 'All Categories' : 'ทุกหมวดหมู่เครื่องมือ';
  }
  const found = TOOLING_CATEGORY_OPTIONS.find(opt => opt.id === norm);
  if (!found) return norm;
  return isEn ? found.labelEn : found.labelTh;
}
