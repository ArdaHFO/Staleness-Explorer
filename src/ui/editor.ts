import {
  validateValue,
  validateWindow,
} from '../model/model';
import {
  PARAM_ORDER,
  type ModelKind,
  type ParamId,
} from '../model/params';
import type { ScenarioDraft } from '../model/scenario';
import { parseDecimal } from './format';

export interface EditorText {
  constants: Record<ParamId, string>;
  ranges: Record<ParamId, { min: string; max: string }>;
  axisX: { min: string; max: string };
  axisY: { min: string; max: string };
}

export interface ValidationIssue {
  key: string;
  message: string;
}

export interface ValidationResult {
  ok: boolean;
  issues: ValidationIssue[];
  byKey: Record<string, string[]>;
}

export function editorTextFromDraft(draft: ScenarioDraft): EditorText {
  return {
    constants: Object.fromEntries(
      PARAM_ORDER.map((id) => [id, String(draft.constants[id])]),
    ) as Record<ParamId, string>,
    ranges: Object.fromEntries(
      PARAM_ORDER.map((id) => [id, { min: String(draft.ranges[id].min), max: String(draft.ranges[id].max) }]),
    ) as Record<ParamId, { min: string; max: string }>,
    axisX: { min: String(draft.xWindow.min), max: String(draft.xWindow.max) },
    axisY: { min: String(draft.yWindow.min), max: String(draft.yWindow.max) },
  };
}

export function isOnAxis(draft: ScenarioDraft, id: ParamId): 'X' | 'Y' | null {
  if (draft.xParam === id) return 'X';
  if (draft.yParam === id) return 'Y';
  return null;
}

export function hasAverse(models: ModelKind[]): boolean {
  return models.includes('averse');
}

function pushIssue(result: ValidationResult, key: string, message: string): void {
  result.issues.push({ key, message });
  (result.byKey[key] ??= []).push(message);
}

function parseAndValidate(
  id: ParamId,
  text: string,
): { value: number | null; error: string | null } {
  const parsed = parseDecimal(text);
  if (parsed.error) return parsed;
  const domainError = validateValue(id, parsed.value!);
  return { value: parsed.value, error: domainError };
}

export function validateDraft(draft: ScenarioDraft, text: EditorText): ValidationResult {
  const result: ValidationResult = { ok: true, issues: [], byKey: {} };
  const averse = hasAverse(draft.models);

  if (draft.models.length === 0) pushIssue(result, 'models', 'Select at least one risk model.');
  if (draft.targets.length === 0) pushIssue(result, 'targets', 'Add at least one target age.');
  for (const target of draft.targets) {
    if (!(target >= 0 && target < 1)) pushIssue(result, 'targets', 'Each target age must satisfy 0 ≤ τ₀ < 1.');
  }
  if (new Set(draft.targets).size !== draft.targets.length) {
    pushIssue(result, 'targets', 'Duplicate target ages are not allowed.');
  }
  if (draft.xParam === draft.yParam) pushIssue(result, 'axes', 'X and Y must use different parameters.');

  for (const id of PARAM_ORDER) {
    const onAxis = isOnAxis(draft, id);
    const neutralOnlyLambda = id === 'lambda' && !averse && !onAxis;
    if (neutralOnlyLambda) continue;

    if (onAxis) {
      // Axis-window validation happens below; the fixed value/range is intentionally unlocked
      // from editing and is not part of this snapshot's chart.
      continue;
    }

    const value = parseAndValidate(id, text.constants[id]);
    if (value.error) pushIssue(result, `value.${id}`, value.error);

    const minParsed = parseAndValidate(id, text.ranges[id].min);
    const maxParsed = parseAndValidate(id, text.ranges[id].max);
    if (minParsed.error) pushIssue(result, `range.${id}.min`, minParsed.error);
    if (maxParsed.error) pushIssue(result, `range.${id}.max`, maxParsed.error);
    if (!minParsed.error && !maxParsed.error && !(minParsed.value! < maxParsed.value!)) {
      pushIssue(result, `range.${id}`, 'Slider minimum must be strictly less than maximum.');
    }
  }

  // Axis windows. Axis parameters still need domain-valid, finite windows.
  const axisFields: Array<[ParamId, 'x' | 'y', string, string]> = [
    [draft.xParam, 'x', text.axisX.min, text.axisX.max],
    [draft.yParam, 'y', text.axisY.min, text.axisY.max],
  ];
  for (const [id, axis, minText, maxText] of axisFields) {
    const minParsed = parseAndValidate(id, minText);
    const maxParsed = parseAndValidate(id, maxText);
    if (minParsed.error) pushIssue(result, `axis.${axis}.min`, minParsed.error);
    if (maxParsed.error) pushIssue(result, `axis.${axis}.max`, maxParsed.error);
    if (!minParsed.error && !maxParsed.error) {
      const window = validateWindow(id, { min: minParsed.value!, max: maxParsed.value! });
      if (window.error) pushIssue(result, `axis.${axis}`, window.error);
    }
  }

  result.ok = result.issues.length === 0;
  return result;
}

export function firstIssue(result: ValidationResult): string | null {
  return result.issues.length > 0 ? result.issues[0].message : null;
}

export function valueTextToNumber(
  draft: ScenarioDraft,
  id: ParamId,
  text: string,
): number {
  const parsed = parseDecimal(text);
  return parsed.value !== null ? parsed.value : draft.constants[id];
}

export function rangeToSlider(
  id: ParamId,
  text: { min: string; max: string },
  fallback: { min: number; max: number },
): { min: number; max: number } {
  const min = parseDecimal(text.min).value;
  const max = parseDecimal(text.max).value;
  if (min === null || max === null || !(min < max)) return fallback;
  if (validateValue(id, min) || validateValue(id, max)) return fallback;
  return { min, max };
}
