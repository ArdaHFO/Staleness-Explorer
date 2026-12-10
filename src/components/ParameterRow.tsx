import { useId, useState } from 'react';
import type { ParamSpec } from '../model/params';
import { MathInline } from './Math';

interface ParameterRowProps {
  spec: ParamSpec;
  value: number;
  valueText: string;
  rangeText: { min: string; max: string };
  rangeValues: { min: number; max: number };
  axis: 'X' | 'Y' | null;
  neutralUnused: boolean;
  errors: string[];
  onValueText: (text: string) => void;
  onSlider: (value: number) => void;
  onRangeText: (side: 'min' | 'max', text: string) => void;
}

function roundToHundredth(value: number): number {
  return Number(value.toFixed(2));
}

export function ParameterRow({
  spec,
  value,
  valueText,
  rangeText,
  rangeValues,
  axis,
  neutralUnused,
  errors,
  onValueText,
  onSlider,
  onRangeText,
}: ParameterRowProps) {
  const rangeId = useId();
  const [rangeOpen, setRangeOpen] = useState(false);
  const disabled = Boolean(axis) || neutralUnused;
  // A range input counts its steps from min. Use whole hundredths within the typed range.
  const roundedMin = roundToHundredth(rangeValues.min);
  const roundedMax = roundToHundredth(rangeValues.max);
  const min = roundedMin < rangeValues.min ? roundToHundredth(roundedMin + spec.sliderStep) : roundedMin;
  const max = roundedMax > rangeValues.max ? roundToHundredth(roundedMax - spec.sliderStep) : roundedMax;
  const sliderCanMove = min < max;
  const sliderBounds = sliderCanMove ? { min, max } : rangeValues;
  const roundedValue = Number.isFinite(value) ? roundToHundredth(value) : sliderBounds.min;
  const sliderValue = Math.min(sliderBounds.max, Math.max(sliderBounds.min, roundedValue));
  const errorText = errors.length > 0 ? errors[0] : null;

  return (
    <div className={`param-row ${axis ? 'param-row-axis' : ''} ${errors.length ? 'has-error' : ''}`} data-param={spec.id}>
      <div className="param-top">
        <label className="param-label" htmlFor={`param-value-${spec.id}`}>
          <span className="param-symbol"><MathInline latex={spec.latex} fallback={spec.symbol} /></span>
          <span className="param-name">{spec.short}</span>
        </label>
        <div className="param-value-wrap">
          <input
            id={`param-value-${spec.id}`}
            className="param-value mono"
            type="text"
            inputMode="decimal"
            autoComplete="off"
            spellCheck={false}
            value={valueText}
            disabled={disabled}
            aria-invalid={Boolean(errorText)}
            aria-describedby={errorText ? `err-${spec.id}` : undefined}
            data-testid={`value-${spec.id}`}
            onChange={(event) => onValueText(event.target.value)}
          />
          <span className="param-unit">{spec.unitShort}</span>
        </div>
      </div>
      {axis ? (
        <p className="axis-lock">Varies on the {axis} axis</p>
      ) : neutralUnused ? (
        <p className="axis-lock">Used by the risk-averse model</p>
      ) : (
        <div className="param-slider-row">
          <input
            className="param-slider"
            type="range"
            min={sliderBounds.min}
            max={sliderBounds.max}
            step={spec.sliderStep}
            value={sliderValue}
            disabled={!sliderCanMove}
            aria-label={`${spec.name} slider`}
            data-testid={`slider-${spec.id}`}
            onChange={(event) => onSlider(roundToHundredth(event.target.valueAsNumber))}
          />
          <button
            type="button"
            className="range-toggle"
            aria-expanded={rangeOpen}
            aria-controls={rangeId}
            title="Edit slider minimum and maximum"
            onClick={() => setRangeOpen((open) => !open)}
          >
            Range
          </button>
        </div>
      )}
      {!disabled && !sliderCanMove ? <p className="hint">Type a value for this range.</p> : null}
      {!disabled && rangeOpen ? (
        <div className="range-editor" id={rangeId}>
          <label>
            <span>slider min</span>
            <input
              type="text"
              inputMode="decimal"
              className="mono"
              value={rangeText.min}
              data-testid={`range-${spec.id}-min`}
              onChange={(event) => onRangeText('min', event.target.value)}
            />
          </label>
          <label>
            <span>slider max</span>
            <input
              type="text"
              inputMode="decimal"
              className="mono"
              value={rangeText.max}
              data-testid={`range-${spec.id}-max`}
              onChange={(event) => onRangeText('max', event.target.value)}
            />
          </label>
          <span className="range-hint">
            Domain {spec.domain.minInclusive ? '[' : '('}{spec.domain.min}, {Number.isFinite(spec.domain.max) ? spec.domain.max : '∞'}{spec.domain.maxInclusive ? ']' : ')'}
          </span>
        </div>
      ) : null}
      {errorText ? (
        <p className="field-error" id={`err-${spec.id}`} role="alert" data-testid={`error-${spec.id}`}>
          {errorText}
        </p>
      ) : null}
    </div>
  );
}
