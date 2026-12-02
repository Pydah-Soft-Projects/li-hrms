import type { QualificationFieldConfig } from '@/lib/qualificationProfile';

export const DEFAULT_QUALIFICATION_LEVEL_OPTIONS: Array<{ label: string; value: string }> = [
  { label: '10th', value: '10th' },
  { label: 'Inter/Diploma', value: 'Inter/Diploma' },
  { label: 'ITI', value: 'ITI' },
  { label: 'UG', value: 'UG' },
  { label: 'PG', value: 'PG' },
  { label: 'PhD', value: 'PhD' },
  { label: 'Other', value: 'Other' },
];

const DEFAULT_QUALIFICATIONS_BY_LEVEL: Record<string, string[]> = {
  '10th': ['SSC', 'CBSE', 'ICSE'],
  'inter/diploma': ['MPC', 'BiPC', 'CEC', 'HEC', 'Diploma', 'Polytechnic'],
  iti: ['ITI - Electrician', 'ITI - Fitter', 'ITI - Welder', 'ITI - Mechanic'],
  ug: ['B.Tech', 'B.E', 'B.Sc', 'B.Com', 'B.A', 'BBA', 'BCA', 'B.Pharm'],
  pg: ['M.Tech', 'MBA', 'MCA', 'M.Sc', 'M.Com', 'M.A', 'M.Pharm'],
  phd: ['Ph.D'],
};

const CUSTOM_QUALS_STORAGE_KEY = 'hrms_custom_qualifications_by_level_v1';

const KNOWN_LEVEL_TOKENS = new Set([
  '10th',
  '10',
  '10th / ssc',
  '10th/ssc',
  'ssc',
  '12th',
  '12th / inter',
  'inter',
  'inter/diploma',
  'inter / diploma',
  'diploma',
  'iti',
  'ug',
  'pg',
  'phd',
  'ph.d',
  'below 10th',
  'graduate',
  'post graduate',
  'postgraduate',
  'doctorate',
  'other',
]);

export function isQualificationLevelValue(value: unknown): boolean {
  if (value == null) return false;
  const normalized = String(value).trim().toLowerCase().replace(/\s+/g, ' ');
  return normalized.length > 0 && KNOWN_LEVEL_TOKENS.has(normalized);
}

export function findQualificationNameField(
  fields: Array<{ id: string; label?: string }>
): { id: string; label?: string } | undefined {
  return (
    fields.find((f) => f.id === 'qualification') ||
    fields.find((f) => f.id === 'degree') ||
    fields.find((f) => String(f.label || '').trim().toLowerCase() === 'qualification') ||
    fields.find((f) => String(f.label || '').trim().toLowerCase() === 'degree')
  );
}

export function isQualificationNameField(field: { id: string; label?: string }): boolean {
  const id = String(field.id || '').trim().toLowerCase();
  const label = String(field.label || '').trim().toLowerCase();
  return id === 'qualification' || id === 'degree' || label === 'qualification' || label === 'degree';
}

function normalizeLevelKey(level: unknown): string {
  const s = String(level || '').trim().toLowerCase().replace(/\s+/g, '');
  if (!s) return '';
  if (s === '10' || s.includes('10th') || s === 'ssc') return '10th';
  if (s.includes('inter') || s.includes('diploma') || s === '12th') return 'inter/diploma';
  if (s === 'iti') return 'iti';
  if (s === 'ug' || s === 'graduate') return 'ug';
  if (s === 'pg' || s === 'postgraduate') return 'pg';
  if (s.includes('phd') || s.includes('ph.d') || s === 'doctorate') return 'phd';
  return s;
}

function readStoredCustomQualifications(): Record<string, string[]> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(CUSTOM_QUALS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function rememberCustomQualificationForLevel(level: unknown, qualification: unknown): void {
  if (typeof window === 'undefined') return;
  const val = String(qualification || '').trim();
  const key = normalizeLevelKey(level);
  if (!val || !key || isQualificationLevelValue(val)) return;

  try {
    const map = readStoredCustomQualifications();
    const existing = Array.isArray(map[key]) ? map[key] : [];
    if (existing.some((x) => x.toLowerCase() === val.toLowerCase())) return;
    map[key] = [...existing, val];
    window.localStorage.setItem(CUSTOM_QUALS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

export function getQualificationSuggestionsForLevel(
  level: unknown,
  rows: Array<Record<string, any>> = [],
  qualFieldId = 'qualification'
): string[] {
  const key = normalizeLevelKey(level);
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (item: unknown) => {
    const s = String(item || '').trim();
    if (!s || isQualificationLevelValue(s)) return;
    const lower = s.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      out.push(s);
    }
  };

  if (key && DEFAULT_QUALIFICATIONS_BY_LEVEL[key]) {
    DEFAULT_QUALIFICATIONS_BY_LEVEL[key].forEach(add);
  }
  const stored = readStoredCustomQualifications();
  if (key && Array.isArray(stored[key])) {
    stored[key].forEach(add);
  }
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const rKey = normalizeLevelKey(r.level ?? r.Level);
    if (!key || rKey === key) {
      add(r[qualFieldId] ?? r.qualification ?? r.degree);
    }
  }
  return out;
}

/**
 * Ensures a `Level` column is present before `Qualification`/`Degree` when the org config
 * doesn't already define a `level` column.
 */
export function withQualificationLevelField<T extends Partial<QualificationFieldConfig> & { id: string; label: string }>(
  fields: T[]
): T[] {
  const list = Array.isArray(fields) ? fields : [];
  const hasLevel = list.some(
    (f) => f.id === 'level' || String(f.label || '').trim().toLowerCase() === 'level'
  );
  if (hasLevel) return list;

  const qualField = findQualificationNameField(list);
  if (!qualField) return list;

  const qualIdx = list.indexOf(qualField as T);
  const levelField = {
    id: 'level',
    label: 'Level',
    type: 'select',
    isRequired: false,
    isEnabled: true,
    order: (qualField as T).order ?? qualIdx,
    options: DEFAULT_QUALIFICATION_LEVEL_OPTIONS,
  } as unknown as T;

  const next = [...list];
  next.splice(qualIdx, 0, levelField);
  return next;
}

/**
 * For legacy rows where a level value (e.g. `10th`, `Inter/Diploma`, `UG`, `PG`) was stored inside
 * the `qualification`/`degree` field and `level` is empty, promotes that value to `level` for display/editing.
 */
export function normalizeQualificationRowForDisplay<T extends Record<string, any>>(
  qual: T,
  fields: Array<{ id: string; label?: string }>
): T {
  if (!qual || typeof qual !== 'object') return qual;
  const existingLevel = qual.level ?? qual['Level'];
  if (existingLevel != null && String(existingLevel).trim() !== '') {
    return qual;
  }

  const qualField = findQualificationNameField(fields);
  if (!qualField) return qual;

  const rawQualVal = qual[qualField.id] ?? (qualField.label ? qual[qualField.label] : undefined);
  if (!isQualificationLevelValue(rawQualVal)) {
    return qual;
  }

  const next: Record<string, any> = {
    ...qual,
    level: rawQualVal,
  };
  if (qualField.id in next) next[qualField.id] = '';
  if (qualField.label && qualField.label in next) next[qualField.label] = '';
  return next as T;
}
