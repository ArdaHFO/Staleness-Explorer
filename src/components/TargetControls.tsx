import { type ModelKind } from '../model/params';
import type { ScenarioDraft } from '../model/scenario';
import { formatInput, targetLabel } from '../ui/format';

interface TargetControlsProps {
  draft: ScenarioDraft;
  targetInput: string;
  targetError: string | null;
  modelError: string | null;
  onTargetInput: (value: string) => void;
  onAddTarget: () => void;
  onRemoveTarget: (target: number) => void;
  onModelChange: (model: ModelKind, checked: boolean) => void;
}

export function TargetControls({
  draft,
  targetInput,
  targetError,
  modelError,
  onTargetInput,
  onAddTarget,
  onRemoveTarget,
  onModelChange,
}: TargetControlsProps) {
  const averse = draft.models.includes('averse');
  return (
    <div className="target-controls">
      <fieldset className="model-block">
        <legend className="block-label">Risk model</legend>
        <label className={`check-card ${draft.models.includes('neutral') ? 'checked' : ''}`}>
          <input
            type="checkbox"
            checked={draft.models.includes('neutral')}
            data-testid="model-neutral"
            onChange={(event) => onModelChange('neutral', event.target.checked)}
          />
          <span>Risk-neutral</span>
        </label>
        <label className={`check-card ${averse ? 'checked' : ''}`}>
          <input
            type="checkbox"
            checked={averse}
            data-testid="model-averse"
            onChange={(event) => onModelChange('averse', event.target.checked)}
          />
          <span>Risk-averse</span>
        </label>
        {modelError ? <p className="field-error" role="alert">{modelError}</p> : null}
      </fieldset>

      <div className="target-block">
        <label className="block-label" htmlFor="target-input">Backup age τ₀</label>
        <div className="target-chips" data-testid="target-chips">
          {draft.targets.map((target) => (
            <span className="target-chip" key={target} data-target={target}>
              <span>{targetLabel(target)}</span>
              <button
                type="button"
                aria-label={`Remove target ${formatInput(target)}`}
                title={draft.targets.length === 1 ? 'At least one target is required' : 'Remove target'}
                disabled={draft.targets.length === 1}
                onClick={() => onRemoveTarget(target)}
              >
                ×
              </button>
            </span>
          ))}
        </div>
        <div className="target-add-row">
          <input
            type="text"
            inputMode="decimal"
            id="target-input"
            className="mono"
            placeholder="e.g. 0.35"
            value={targetInput}
            data-testid="target-input"
            onChange={(event) => onTargetInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                onAddTarget();
              }
            }}
            aria-describedby="age-hint"
            aria-invalid={Boolean(targetError)}
          />
          <button type="button" className="btn secondary" onClick={onAddTarget} data-testid="target-add">
            Add age
          </button>
        </div>
        <p className="hint" id="age-hint">Fraction of a backup cycle, from 0 to less than 1.</p>
        {targetError ? <p className="field-error" role="alert" data-testid="target-error">{targetError}</p> : null}
      </div>
    </div>
  );
}
