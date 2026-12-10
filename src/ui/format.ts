export function formatNumber(value: number, digits = 6): string {
  if (!Number.isFinite(value)) return String(value);
  if (Object.is(value, -0)) value = 0;
  if (value === 0) return '0';
  const abs = Math.abs(value);
  if (abs >= 1e-4 && abs < 1e7) {
    const rounded = Number(value.toPrecision(digits));
    return rounded.toString();
  }
  return value.toExponential(Math.max(0, digits - 1)).replace(/\.?0+e/, 'e');
}

export function formatCompact(value: number): string {
  return formatNumber(value, 5);
}

export function formatInput(value: number): string {
  if (!Number.isFinite(value)) return '';
  return String(value);
}

export function parseDecimal(input: string): { value: number | null; error: string | null } {
  const text = input.trim();
  if (text === '') return { value: null, error: 'Enter a number.' };
  if (text.includes(',')) {
    return { value: null, error: 'Use a dot as the decimal separator; commas are not accepted.' };
  }
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) {
    return { value: null, error: 'Enter a valid decimal number.' };
  }
  const value = Number(text);
  if (!Number.isFinite(value)) return { value: null, error: 'Enter a finite number.' };
  return { value, error: null };
}

export function niceTicks(min: number, max: number, target = 6): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return [];
  const span = max - min;
  const rawStep = span / Math.max(2, target);
  const power = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const error = rawStep / power;
  let factor = 1;
  if (error >= 7.5) factor = 10;
  else if (error >= 3.5) factor = 5;
  else if (error >= 1.5) factor = 2;
  const step = factor * power;
  const first = Math.ceil((min - step * 1e-10) / step) * step;
  const ticks: number[] = [];
  for (let value = first; value <= max + step * 1e-9; value += step) {
    ticks.push(Math.abs(value) < step * 1e-10 ? 0 : value);
    if (ticks.length > 30) break;
  }
  return ticks;
}

export function targetLabel(target: number): string {
  return `τ₀=${formatInput(target)}`;
}

export function percent(value: number, digits = 1): string {
  return `${(value * 100).toFixed(digits)}%`;
}

export function sanitizeFileName(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]+/g, '_');
}
