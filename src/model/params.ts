export type ParamId =
  | 'pd'
  | 'q'
  | 'alpha'
  | 'R'
  | 'ell'
  | 'Cop'
  | 'B'
  | 'S'
  | 'Tb'
  | 'mu'
  | 'lambda';

export type ModelKind = 'neutral' | 'averse';

export interface Domain {
  min: number;
  max: number;
  minInclusive: boolean;
  maxInclusive: boolean;
}

export interface ParamSpec {
  id: ParamId;
  symbol: string;
  latex: string;
  name: string;
  short: string;
  unit: string;
  unitShort: string;
  domain: Domain;
  defaultValue: number;
  defaultWindow: { min: number; max: number };
  sliderStep: number;
  /** Number of decimal places to suggest in numeric inputs (never a hard cap). */
  displayDigits: number;
}

const SLIDER_STEP = 0.01;
const prob = (): Domain => ({ min: 0, max: 1, minInclusive: true, maxInclusive: true });
const positive = (): Domain => ({ min: 0, max: Number.POSITIVE_INFINITY, minInclusive: false, maxInclusive: false });
const nonNegative = (): Domain => ({ min: 0, max: Number.POSITIVE_INFINITY, minInclusive: true, maxInclusive: false });

// Figure 1 supplies the fixed inputs and compares μ = 0, 1, and 2.
// Start with μ = 0. Use λ = 1 as an illustrative risk-averse input.
export const PARAM_SPECS: Record<ParamId, ParamSpec> = {
  pd: {
    id: 'pd',
    symbol: 'p_d',
    latex: 'p_d',
    name: 'Decryption reliability',
    short: 'Decryption reliability',
    unit: 'probability',
    unitShort: 'probability',
    domain: prob(),
    defaultValue: 0.8,
    defaultWindow: { min: 0, max: 1 },
    sliderStep: SLIDER_STEP,
    displayDigits: 4,
  },
  q: {
    id: 'q',
    symbol: 'q',
    latex: 'q',
    name: 'Restoration completion probability',
    short: 'Restoration completion',
    unit: 'probability',
    unitShort: 'probability',
    domain: prob(),
    defaultValue: 0.8,
    defaultWindow: { min: 0, max: 1 },
    sliderStep: SLIDER_STEP,
    displayDigits: 4,
  },
  alpha: {
    id: 'alpha',
    symbol: 'α',
    latex: '\\alpha',
    name: 'Unrecovered fraction',
    short: 'Unrecovered fraction',
    unit: 'fraction',
    unitShort: 'fraction',
    domain: prob(),
    defaultValue: 0.1,
    defaultWindow: { min: 0, max: 1 },
    sliderStep: SLIDER_STEP,
    displayDigits: 4,
  },
  R: {
    id: 'R',
    symbol: 'R',
    latex: 'R',
    name: 'Ransom demand',
    short: 'Ransom demand',
    unit: 'monetary units (m.u.)',
    unitShort: 'm.u.',
    domain: positive(),
    defaultValue: 0.35,
    defaultWindow: { min: 0.001, max: 2 },
    sliderStep: SLIDER_STEP,
    displayDigits: 4,
  },
  ell: {
    id: 'ell',
    symbol: 'ℓ_pay',
    latex: '\\ell_{\\mathrm{pay}}',
    name: 'Payment-side residual loss',
    short: 'Payment residual loss',
    unit: 'monetary units (m.u.)',
    unitShort: 'm.u.',
    domain: nonNegative(),
    defaultValue: 0.05,
    defaultWindow: { min: 0, max: 2 },
    sliderStep: SLIDER_STEP,
    displayDigits: 4,
  },
  Cop: {
    id: 'Cop',
    symbol: 'C_op',
    latex: 'C_{\\mathrm{op}}',
    name: 'Restoration overhead',
    short: 'Restoration overhead',
    unit: 'monetary units (m.u.)',
    unitShort: 'm.u.',
    domain: nonNegative(),
    defaultValue: 0.1,
    defaultWindow: { min: 0, max: 2 },
    sliderStep: SLIDER_STEP,
    displayDigits: 4,
  },
  B: {
    id: 'B',
    symbol: 'B',
    latex: 'B',
    name: 'Snapshot value V(b(t_a))',
    short: 'Snapshot value',
    unit: 'monetary units (m.u.)',
    unitShort: 'm.u.',
    domain: nonNegative(),
    defaultValue: 1,
    defaultWindow: { min: 0, max: 5 },
    sliderStep: SLIDER_STEP,
    displayDigits: 4,
  },
  S: {
    id: 'S',
    symbol: 'S',
    latex: 'S',
    name: 'Value rate scale',
    short: 'Value rate scale',
    unit: 'monetary units per time unit (m.u./t.u.)',
    unitShort: 'm.u./t.u.',
    domain: positive(),
    defaultValue: 1,
    defaultWindow: { min: 0.001, max: 5 },
    sliderStep: SLIDER_STEP,
    displayDigits: 4,
  },
  Tb: {
    id: 'Tb',
    symbol: 'T_b',
    latex: 'T_b',
    name: 'Backup interval',
    short: 'Backup interval',
    unit: 'time units (t.u.)',
    unitShort: 't.u.',
    domain: positive(),
    defaultValue: 1,
    defaultWindow: { min: 0.001, max: 5 },
    sliderStep: SLIDER_STEP,
    displayDigits: 4,
  },
  mu: {
    id: 'mu',
    symbol: 'μ',
    latex: '\\mu',
    name: 'Rate exponent',
    short: 'Rate exponent',
    unit: 'dimensionless',
    unitShort: 'dimensionless',
    domain: { min: 0, max: Number.POSITIVE_INFINITY, minInclusive: true, maxInclusive: false },
    defaultValue: 0,
    defaultWindow: { min: 0, max: 5 },
    sliderStep: SLIDER_STEP,
    displayDigits: 4,
  },
  lambda: {
    id: 'lambda',
    symbol: 'λ',
    latex: '\\lambda',
    name: 'Risk parameter',
    short: 'Risk parameter',
    unit: 'dimensionless',
    unitShort: 'dimensionless',
    domain: positive(),
    defaultValue: 1,
    defaultWindow: { min: 0.001, max: 5 },
    sliderStep: SLIDER_STEP,
    displayDigits: 4,
  },
};

export const PARAM_ORDER: ParamId[] = [
  'pd',
  'q',
  'alpha',
  'R',
  'ell',
  'Cop',
  'B',
  'S',
  'Tb',
  'mu',
  'lambda',
];

export const PARAM_LIST: ParamSpec[] = PARAM_ORDER.map((id) => PARAM_SPECS[id]);

export type ParamValues = Record<ParamId, number>;

export const DEFAULT_VALUES: ParamValues = Object.fromEntries(
  PARAM_ORDER.map((id) => [id, PARAM_SPECS[id].defaultValue]),
) as ParamValues;

export const DEFAULT_RANGES: Record<ParamId, { min: number; max: number }> = Object.fromEntries(
  PARAM_ORDER.map((id) => [id, { ...PARAM_SPECS[id].defaultWindow }]),
) as Record<ParamId, { min: number; max: number }>;

// Risk-neutral break-even age in Figure 1 when μ = 0.
export const DEFAULT_TARGET = 0.12;

export function isProbability(id: ParamId): boolean {
  return id === 'pd' || id === 'q' || id === 'alpha';
}

export function domainText(spec: ParamSpec): string {
  if (spec.id === 'R' || spec.id === 'S' || spec.id === 'Tb' || spec.id === 'lambda') return '> 0';
  if (spec.id === 'mu' || spec.id === 'ell' || spec.id === 'Cop' || spec.id === 'B') return '≥ 0';
  return '[0, 1]';
}

export function unitLabel(spec: ParamSpec): string {
  return spec.unitShort;
}

export function axisTotalLabel(spec: ParamSpec): string {
  return spec.unitShort;
}
