import { useState } from 'react';
import { PARAM_LIST, PARAM_SPECS } from '../model/params';
import type { ScenarioSnapshot } from '../model/scenario';
import { curveKey } from '../model/scenario';
import type { ScenarioSolution } from '../model/solver';
import { formatInput, formatNumber, targetLabel } from '../ui/format';
import { MathInline } from './Math';

interface ScenarioStripProps {
  scenarios: ScenarioSnapshot[];
  selectedId: string | null;
  solutions: Map<string, ScenarioSolution>;
  hiddenScenarios: Set<string>;
  hiddenCurves: Set<string>;
  removedCurves: Set<string>;
  colorForTarget: (target: number) => string;
  onSelect: (id: string) => void;
  onToggleScenario: (id: string) => void;
  onRemoveScenario: (id: string) => void;
  onToggleCurveHidden: (key: string) => void;
  onRemoveCurve: (key: string) => void;
  onRestoreCurve: (key: string) => void;
}

export function ScenarioStrip({
  scenarios,
  selectedId,
  solutions,
  hiddenScenarios,
  hiddenCurves,
  removedCurves,
  colorForTarget,
  onSelect,
  onToggleScenario,
  onRemoveScenario,
  onToggleCurveHidden,
  onRemoveCurve,
  onRestoreCurve,
}: ScenarioStripProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const expanded = scenarios.find((scenario) => scenario.id === expandedId) ?? null;
  const expandedSolution = expanded ? solutions.get(expanded.id) : null;

  return (
    <section className="scenario-strip" aria-label="Scenarios">
      <h2>Scenarios</h2>
      <div className="scenario-cards">
        {scenarios.length === 0 ? (
          <div className="scenario-empty">Add a scenario to plot the current inputs.</div>
        ) : null}
        {scenarios.map((scenario) => {
          const xSpec = PARAM_SPECS[scenario.xParam];
          const ySpec = PARAM_SPECS[scenario.yParam];
          const hidden = hiddenScenarios.has(scenario.id);
          const selected = scenario.id === selectedId;
          const solution = solutions.get(scenario.id);
          return (
            <div
              key={scenario.id}
              className={`scenario-card ${selected ? 'selected' : ''} ${hidden ? 'is-hidden' : ''}`}
              data-scenario-card={scenario.id}
            >
              <button
                type="button"
                className="scenario-main"
                onClick={() => onSelect(scenario.id)}
                data-testid={`scenario-select-${scenario.id}`}
                aria-pressed={selected}
              >
                <span className="scenario-id">{scenario.id}</span>
                <span className="scenario-pair">
                  <MathInline latex={xSpec.latex} fallback={xSpec.symbol} /> – <MathInline latex={ySpec.latex} fallback={ySpec.symbol} />
                </span>
                <span className="scenario-meta">
                  {scenario.models.length === 2 ? 'RN + RA' : scenario.models[0] === 'neutral' ? 'RN' : 'RA'}
                  {' · '}
                  {scenario.targets.map(formatInput).join(', ')}
                </span>
                {!solution ? <span className="scenario-meta">Calculating…</span> : null}
              </button>
              <div className="scenario-actions">
                <button
                  type="button"
                  className="scenario-action"
                  aria-label={hidden ? `Show scenario ${scenario.id}` : `Hide scenario ${scenario.id}`}
                  title={hidden ? 'Show scenario' : 'Hide scenario'}
                  data-testid={`scenario-visibility-${scenario.id}`}
                  onClick={() => onToggleScenario(scenario.id)}
                >
                  {hidden ? 'Show' : 'Hide'}
                </button>
                <button
                  type="button"
                  className={`scenario-action ${expandedId === scenario.id ? 'active' : ''}`}
                  aria-label={`Inspect scenario ${scenario.id}`}
                  aria-expanded={expandedId === scenario.id}
                  title="Inspect lines and constants"
                  onClick={() => setExpandedId(expandedId === scenario.id ? null : scenario.id)}
                >
                  Details
                </button>
                <button
                  type="button"
                  className="scenario-action danger"
                  aria-label={`Remove scenario ${scenario.id}`}
                  title="Remove scenario"
                  data-testid={`scenario-remove-${scenario.id}`}
                  onClick={() => onRemoveScenario(scenario.id)}
                >
                  Remove
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {expanded ? (
        <div className="scenario-details" data-testid="scenario-details">
          <div className="details-head">
            <div>
              <h3>{expanded.id} · lines and stored constants</h3>
              <p>
                X: <strong>{PARAM_SPECS[expanded.xParam].name}</strong> [{formatNumber(expanded.xWindow.min)}, {formatNumber(expanded.xWindow.max)}] {PARAM_SPECS[expanded.xParam].unitShort}
                {' · '}Y: <strong>{PARAM_SPECS[expanded.yParam].name}</strong> [{formatNumber(expanded.yWindow.min)}, {formatNumber(expanded.yWindow.max)}] {PARAM_SPECS[expanded.yParam].unitShort}
              </p>
            </div>
            <button type="button" className="btn ghost" onClick={() => setExpandedId(null)}>Close</button>
          </div>
          <div className="details-grid">
            <div className="curve-list">
              <h4>Lines</h4>
              {expandedSolution ? expandedSolution.curves.map((curve) => {
                const key = curveKey(expanded.id, curve.model, curve.target);
                const state = removedCurves.has(key) ? 'removed' : hiddenCurves.has(key) ? 'hidden' : 'visible';
                return (
                  <div className={`curve-entry ${state}`} key={key} data-curve-entry={key}>
                    <span className="line-swatch" style={{ borderColor: colorForTarget(curve.target) }}>
                      <span className={`line-sample ${curve.model === 'neutral' ? 'solid' : 'dashed'}`} />
                    </span>
                    <span className="curve-entry-label">
                      <strong>{curve.model === 'neutral' ? 'Risk-neutral' : 'Risk-averse'}</strong>
                      <span>{targetLabel(curve.target)} · {curve.status}{curve.emptyReason ? ` / ${curve.emptyReason}` : ''}</span>
                    </span>
                    <button
                      type="button"
                      className="icon-btn small"
                      title={state === 'hidden' ? 'Show line' : 'Hide line'}
                      aria-label={state === 'hidden' ? 'Show line' : 'Hide line'}
                      onClick={() => onToggleCurveHidden(key)}
                      disabled={state === 'removed'}
                    >
                      {state === 'hidden' ? '◌' : '◉'}
                    </button>
                    {state === 'removed' ? (
                      <button type="button" className="icon-btn small" title="Restore line" onClick={() => onRestoreCurve(key)}>↺</button>
                    ) : (
                      <button
                        type="button"
                        className="icon-btn small danger"
                        title="Remove this line from the workspace"
                        aria-label="Remove line"
                        onClick={() => onRemoveCurve(key)}
                      >
                        ×
                      </button>
                    )}
                  </div>
                );
              }) : <p className="hint">Computing line metadata…</p>}
            </div>
            <div className="constants-table-wrap">
              <h4>Fixed constants in this snapshot</h4>
              <table className="constants-table">
                <thead>
                  <tr><th>Symbol</th><th>Parameter</th><th>Value</th><th>Unit</th></tr>
                </thead>
                <tbody>
                  {PARAM_LIST.map((spec) => {
                    const onAxis = spec.id === expanded.xParam ? 'X' : spec.id === expanded.yParam ? 'Y' : null;
                    return (
                      <tr key={spec.id} className={onAxis ? 'axis-row' : ''}>
                        <td><MathInline latex={spec.latex} fallback={spec.symbol} /></td>
                        <td>{spec.short}</td>
                        <td className="mono">{onAxis ? `on ${onAxis} axis` : formatNumber(expanded.constants[spec.id], 10)}</td>
                        <td>{spec.unitShort}</td>
                      </tr>
                    );
                  })}
                  <tr>
                    <td>τ₀</td>
                    <td>Target normalized ages</td>
                    <td className="mono">{expanded.targets.map(formatInput).join(', ')}</td>
                    <td>dimensionless</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
