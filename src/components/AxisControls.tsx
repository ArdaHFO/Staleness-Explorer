import { PARAM_LIST, PARAM_SPECS, type ParamId } from '../model/params';
import type { ScenarioDraft } from '../model/scenario';
import type { EditorText } from '../ui/editor';

interface AxisControlsProps {
  draft: ScenarioDraft;
  text: EditorText;
  byKey: Record<string, string[]>;
  onParamChange: (axis: 'x' | 'y', id: ParamId) => void;
  onWindowText: (axis: 'x' | 'y', side: 'min' | 'max', text: string) => void;
}

function errorsFor(byKey: Record<string, string[]>, keys: string[]): string[] {
  const out: string[] = [];
  for (const key of keys) if (byKey[key]) out.push(...byKey[key]);
  return [...new Set(out)];
}

export function AxisControls({ draft, text, byKey, onParamChange, onWindowText }: AxisControlsProps) {
  const xSpec = PARAM_SPECS[draft.xParam];
  const ySpec = PARAM_SPECS[draft.yParam];
  const xErrors = errorsFor(byKey, ['axis.x', 'axis.x.min', 'axis.x.max', 'axes']);
  const yErrors = errorsFor(byKey, ['axis.y', 'axis.y.min', 'axis.y.max', 'axes']);

  const renderAxis = (axis: 'x' | 'y') => {
    const selected = axis === 'x' ? draft.xParam : draft.yParam;
    const other = axis === 'x' ? draft.yParam : draft.xParam;
    const spec = axis === 'x' ? xSpec : ySpec;
    const windowText = axis === 'x' ? text.axisX : text.axisY;
    const errors = axis === 'x' ? xErrors : yErrors;
    return (
      <div className={`axis-card axis-${axis}`} data-testid={`axis-card-${axis}`}>
        <label className="axis-select-label">
          <span className="axis-label">
            {axis.toUpperCase()} axis
            <small>{spec.unitShort}</small>
          </span>
          <span className="axis-choice">
            <select
              value={selected}
              aria-label={axis.toUpperCase() + ' axis parameter'}
              data-testid={`axis-param-${axis}`}
              onChange={(event) => onParamChange(axis, event.target.value as ParamId)}
            >
              {PARAM_LIST.map((candidate) => (
                <option key={candidate.id} value={candidate.id} disabled={candidate.id === other}>
                  {candidate.symbol} · {candidate.short}
                </option>
              ))}
            </select>
            <span className="axis-choice-caption" aria-hidden="true">{spec.symbol} · {spec.short}</span>
          </span>
        </label>
        <div className="axis-window-row">
          <label>
            <span>Min</span>
            <input
              type="text"
              inputMode="decimal"
              className="mono"
              value={windowText.min}
              aria-label={axis.toUpperCase() + ' axis minimum'}
              aria-invalid={Boolean(byKey['axis.' + axis + '.min'] || byKey['axis.' + axis])}
              data-testid={`axis-${axis}-min`}
              onChange={(event) => onWindowText(axis, 'min', event.target.value)}
            />
          </label>
          <label>
            <span>Max</span>
            <input
              type="text"
              inputMode="decimal"
              className="mono"
              value={windowText.max}
              aria-label={axis.toUpperCase() + ' axis maximum'}
              aria-invalid={Boolean(byKey['axis.' + axis + '.max'] || byKey['axis.' + axis])}
              data-testid={`axis-${axis}-max`}
              onChange={(event) => onWindowText(axis, 'max', event.target.value)}
            />
          </label>
        </div>
        {errors.map((error) => (
          <p className="field-error" role="alert" key={error}>{error}</p>
        ))}
      </div>
    );
  };

  return (
    <div className="axis-controls">
      {renderAxis('x')}
      {renderAxis('y')}
    </div>
  );
}
