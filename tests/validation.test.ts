import { describe, expect, it } from 'vitest';
import { validateValue, validateWindow } from '../src/model/model';
import { DEFAULT_VALUES, PARAM_SPECS } from '../src/model/params';
import { makeDefaultDraft } from '../src/model/scenario';
import { editorTextFromDraft, validateDraft } from '../src/ui/editor';
import { parseDecimal, formatNumber } from '../src/ui/format';

function setup() {
  const draft = makeDefaultDraft();
  const text = editorTextFromDraft(draft);
  return { draft, text };
}

describe('draft validation and numeric input', () => {
  it('accepts the verified default draft', () => {
    const { draft, text } = setup();
    expect(validateDraft(draft, text).ok).toBe(true);
  });

  it('rejects out-of-domain axis windows and equal min/max', () => {
    const { draft, text } = setup();
    const bad = { ...text, axisY: { min: '0', max: '2' } };
    expect(validateDraft(draft, bad).ok).toBe(false);
    const equal = { ...text, axisX: { min: '0.4', max: '0.4' } };
    expect(validateDraft(draft, equal).ok).toBe(false);
  });

  it('rejects an empty/non-numeric value without silently clipping', () => {
    const { draft, text } = setup();
    const bad = { ...text, constants: { ...text.constants, R: '' } };
    const result = validateDraft(draft, bad);
    expect(result.ok).toBe(false);
    expect(result.byKey['value.R']?.length).toBeGreaterThan(0);
  });

  it('accepts a model-valid fixed value outside the slider window', () => {
    const { draft, text } = setup();
    const outside = {
      ...text,
      constants: { ...text.constants, R: '3', Tb: '0.0007' },
    };
    expect(validateDraft(draft, outside).ok).toBe(true);
    expect(validateDraft(draft, {
      ...outside,
      ranges: { ...text.ranges, R: { min: '0', max: '2' } },
    }).byKey['range.R.min']).toBeDefined();
    expect(validateDraft(draft, {
      ...outside,
      constants: { ...outside.constants, R: '0' },
    }).byKey['value.R']).toBeDefined();
  });

  it('ignores lambda when only the neutral model is selected', () => {
    const { draft, text } = setup();
    const bad = {
      ...text,
      constants: { ...text.constants, lambda: 'not-a-number' },
      ranges: { ...text.ranges, lambda: { min: 'bad', max: 'worse' } },
    };
    expect(draft.models).toEqual(['neutral']);
    expect(validateDraft(draft, bad).ok).toBe(true);
    // Selecting RA makes the same lambda field relevant and invalid.
    expect(validateDraft({ ...draft, models: ['neutral', 'averse'] }, bad).ok).toBe(false);
  });

  it('rejects duplicate/equal axes and an empty model set', () => {
    const { draft, text } = setup();
    expect(validateDraft({ ...draft, yParam: 'q' }, text).ok).toBe(false);
    expect(validateDraft({ ...draft, models: [] }, text).ok).toBe(false);
  });

  it('parses dot decimals precisely and rejects decimal commas', () => {
    expect(parseDecimal('0.9999').value).toBe(0.9999);
    expect(parseDecimal('0.123456789012345').value).toBe(0.123456789012345);
    expect(parseDecimal('0,12').error).toContain('dot');
    expect(parseDecimal('').error).not.toBeNull();
    expect(parseDecimal('1e-9').value).toBe(1e-9);
    expect(formatNumber(0.9111111111111112, 10)).toBe('0.9111111111');
  });

  it.each([
    ['pd', 0.8, [0, 1], [-1e-12, 1.0001]],
    ['q', 0.8, [0, 1], [-1e-12, 1.0001]],
    ['alpha', 0.1, [0, 1], [-1e-12, 1.0001]],
    ['R', 0.35, [1e-12, 10], [-1e-12, 0]],
    ['ell', 0.05, [0, 10], [-1e-12]],
    ['Cop', 0.1, [0, 10], [-1e-12]],
    ['B', 1, [0, 10], [-1e-12]],
    ['S', 1, [1e-12, 10], [-1e-12, 0]],
    ['Tb', 1, [1e-12, 10], [-1e-12, 0]],
    ['mu', 0, [0, 10], [-1e-12]],
    ['lambda', 1, [1e-12, 10], [-1e-12, 0]],
  ] as const)('uses the verified starting value and model domain for %s', (param, initial, allowed, excluded) => {
    const window = PARAM_SPECS[param].defaultWindow;
    expect(DEFAULT_VALUES[param]).toBe(initial);
    expect(validateWindow(param, window).ok).toBe(true);
    expect(initial).toBeGreaterThanOrEqual(window.min);
    expect(initial).toBeLessThanOrEqual(window.max);
    for (const value of allowed) expect(validateValue(param, value)).toBeNull();
    for (const value of excluded) expect(validateValue(param, value)).not.toBeNull();
  });

  it('does not use DEFAULT_VALUES mutation as a hidden state path', () => {
    const before = JSON.stringify(DEFAULT_VALUES);
    const { draft } = setup();
    draft.constants.R = 99;
    expect(JSON.stringify(DEFAULT_VALUES)).toBe(before);
  });
});
