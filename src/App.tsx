import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AxisControls } from './components/AxisControls';
import { FormulaFooter } from './components/FormulaFooter';
import { ParameterRow } from './components/ParameterRow';
import { Panel } from './components/Panel';
import { ScenarioStrip } from './components/ScenarioStrip';
import { TargetControls } from './components/TargetControls';
import { validateWindow } from './model/model';
import {
  DEFAULT_VALUES,
  PARAM_LIST,
  PARAM_ORDER,
  PARAM_SPECS,
  type ModelKind,
  type ParamId,
  type ParamValues,
} from './model/params';
import {
  makeDefaultDraft,
  makeDefaultScenario,
  type ScenarioDraft,
  type ScenarioSnapshot,
} from './model/scenario';
import { mergeWorkerSolutions, scenarioStorageKey, selectScenariosToRequest } from './model/solutionState';
import type { ScenarioSolution } from './model/solver';
import {
  editorTextFromDraft,
  type EditorText,
  firstIssue,
  hasAverse,
  isOnAxis,
  rangeToSlider,
  validateDraft,
} from './ui/editor';
import { parseDecimal } from './ui/format';
import {
  buildPanels,
  makeMarkerMap,
  makeTargetColors,
  type ViewMode,
} from './ui/panels';
import type { WorkerRequest, WorkerResponse } from './workerTypes';

interface PerfState {
  samples: number[];
  lastMs: number | null;
  p95Ms: number | null;
  workerMs: number | null;
  machine: string;
}

interface SourceStatus {
  status: 'checking' | 'verified' | 'different-version' | 'unavailable';
  path?: string;
  actualSha256?: string | null;
  expectedSha256?: string | null;
  checkedAt?: string;
  message?: string;
}

interface DebugPanelCurve {
  scenarioId: string;
  model: ModelKind;
  target: number;
  curve: ScenarioSolution['curves'][number];
}

const initialDraft = makeDefaultDraft();
const initialScenario = makeDefaultScenario();

function cacheKey(scenario: ScenarioSnapshot): string {
  return scenarioStorageKey(scenario);
}

function cloneDraft(draft: ScenarioDraft): ScenarioDraft {
  return {
    ...draft,
    xWindow: { ...draft.xWindow },
    yWindow: { ...draft.yWindow },
    constants: { ...draft.constants },
    targets: [...draft.targets],
    models: [...draft.models],
    ranges: Object.fromEntries(
      Object.entries(draft.ranges).map(([id, range]) => [id, { ...range }]),
    ) as ScenarioDraft['ranges'],
  };
}

function axisWindowFromDraft(id: ParamId, draft: ScenarioDraft): { min: number; max: number } {
  const range = draft.ranges[id];
  return { ...(range && validateWindow(id, range).ok ? range : PARAM_SPECS[id].defaultWindow) };
}

function p95(samples: number[]): number | null {
  if (samples.length === 0) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1)];
}

export default function App() {
  const [draft, setDraft] = useState<ScenarioDraft>(() => cloneDraft(initialDraft));
  const [text, setText] = useState<EditorText>(() => editorTextFromDraft(initialDraft));
  const [scenarios, setScenarios] = useState<ScenarioSnapshot[]>(() => [initialScenario]);
  const [selectedId, setSelectedId] = useState<string | null>('S1');
  const [viewMode, setViewMode] = useState<ViewMode>('overlay');
  const [hiddenScenarios, setHiddenScenarios] = useState<Set<string>>(new Set());
  const [hiddenCurves, setHiddenCurves] = useState<Set<string>>(new Set());
  const [removedCurves, setRemovedCurves] = useState<Set<string>>(new Set());
  const [solutions, setSolutions] = useState<Map<string, ScenarioSolution>>(new Map());
  const [targetInput, setTargetInput] = useState('');
  const [targetError, setTargetError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string>('Loading the default scenario…');
  const [workerError, setWorkerError] = useState<string | null>(null);
  const [sourceStatus, setSourceStatus] = useState<SourceStatus>({
    status: 'checking',
    message: 'Checking the source PDF hash…',
  });
  const [perf, setPerf] = useState<PerfState>({
    samples: [],
    lastMs: null,
    p95Ms: null,
    workerMs: null,
    machine: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
  });
  const parametersRef = useRef<HTMLDetailsElement>(null);
  const workerRef = useRef<Worker | null>(null);
  const cacheRef = useRef<Map<string, ScenarioSolution>>(new Map());
  const inFlightRef = useRef<Set<string>>(new Set());
  const latestTokenRef = useRef(0);
  const requestedSnapshotsRef = useRef<Map<number, ScenarioSnapshot[]>>(new Map());
  const pendingTimingsRef = useRef<Map<string, number>>(new Map());
  const responseSolutionsRef = useRef<ScenarioSolution[] | null>(null);
  const scenarioIdRef = useRef(1);
  const currentScenariosRef = useRef<ScenarioSnapshot[]>(scenarios);
  currentScenariosRef.current = scenarios;

  const allocateScenarioId = useCallback((existing: ScenarioSnapshot[]): string => {
    let max = scenarioIdRef.current;
    for (const scenario of existing) {
      const match = /^S(\d+)$/.exec(scenario.id);
      if (match) max = Math.max(max, Number(match[1]));
    }
    scenarioIdRef.current = max + 1;
    return `S${scenarioIdRef.current}`;
  }, []);

  const averse = hasAverse(draft.models);
  const validation = useMemo(() => validateDraft(draft, text), [draft, text]);
  const parametersHaveErrors = validation.issues.some(({ key }) => key.startsWith('value.') || key.startsWith('range.'));

  const targetColors = useMemo(() => makeTargetColors(scenarios), [scenarios]);
  const markerForScenario = useMemo(() => makeMarkerMap(scenarios), [scenarios]);

  const panelBuild = useMemo(
    () => buildPanels(scenarios, solutions, hiddenScenarios, hiddenCurves, removedCurves, viewMode),
    [scenarios, solutions, hiddenScenarios, hiddenCurves, removedCurves, viewMode],
  );

  const visibleScenarios = useMemo(
    () => scenarios.filter((scenario) => !hiddenScenarios.has(scenario.id)),
    [scenarios, hiddenScenarios],
  );

  useEffect(() => {
    let cancelled = false;
    const apply = (status: SourceStatus) => {
      if (!cancelled) setSourceStatus(status);
    };
    const readStatus = async (url: string): Promise<SourceStatus> => {
      const response = await fetch(url, { cache: 'no-store' });
      if (!response.ok) throw new Error('Source status HTTP ' + response.status);
      const status = await response.json() as SourceStatus;
      if (!['verified', 'different-version', 'unavailable'].includes(status?.status)) {
        throw new Error('Invalid source status.');
      }
      return status;
    };
    readStatus('/api/source-status')
      .then(apply)
      .catch(async () => {
        const historical = await readStatus('./source-status.json').catch(() => null);
        apply({
          status: 'unavailable',
          expectedSha256: historical?.expectedSha256 ?? null,
          message: 'A live check of the source PDF is unavailable. The bundled report records build-time status only.',
        });
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const worker = new Worker(new URL('./solver.worker.ts', import.meta.url), { type: 'module' });
    workerRef.current = worker;
    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const { solutions: incoming, workerElapsedMs } = event.data;
      for (const solution of incoming) inFlightRef.current.delete(solution.scenarioKey);
      setSolutions((previous) => {
        const merged = mergeWorkerSolutions(currentScenariosRef.current, previous, incoming);
        for (const solution of merged.accepted) cacheRef.current.set(solution.scenarioKey, solution);
        if (merged.rejected.length > 0) {
          console.debug('Ignored stale/deleted worker solutions', merged.rejected);
        }
        return merged.solutions;
      });
      setWorkerError(null);
      responseSolutionsRef.current = incoming;
      setPerf((previous) => ({ ...previous, workerMs: workerElapsedMs }));
      setStatusMessage(incoming.length === 1 ? 'Scenario ready.' : 'Scenarios ready.');
    };
    worker.onerror = (event) => {
      setWorkerError(`Solver worker error: ${event.message || 'unknown error'}`);
      setStatusMessage('The chart could not be calculated.');
    };
    return () => {
      worker.terminate();
      workerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (visibleScenarios.length === 0) return;
    const cached: Array<[string, ScenarioSolution]> = [];
    for (const scenario of visibleScenarios) {
      const key = cacheKey(scenario);
      const hit = cacheRef.current.get(key);
      if (hit) cached.push([scenario.id, hit]);
    }
    if (cached.length > 0) {
      setSolutions((previous) => {
        let changed = false;
        const next = new Map(previous);
        for (const [id, solution] of cached) {
          if (next.get(id) !== solution) {
            next.set(id, solution);
            changed = true;
          }
        }
        return changed ? next : previous;
      });
    }
    // Include already in-flight scenarios in a new request. Otherwise adding S3
    // while S2 is in flight could discard the old S2 response and never request S2 again.
    const missing = selectScenariosToRequest(visibleScenarios, cacheRef.current, inFlightRef.current);
    if (missing.length === 0) return;
    const token = latestTokenRef.current + 1;
    latestTokenRef.current = token;
    requestedSnapshotsRef.current.set(token, missing);
    for (const scenario of missing) inFlightRef.current.add(cacheKey(scenario));
    const request: WorkerRequest = { token, scenarios: missing };
    workerRef.current?.postMessage(request);
    setStatusMessage(missing.length === 1 ? 'Calculating scenario…' : 'Calculating scenarios…');
  }, [visibleScenarios]);

  useEffect(() => {
    if (pendingTimingsRef.current.size === 0) return;
    let cancelled = false;
    const frame = requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (cancelled) return;
        const finished: number[] = [];
        const now = performance.now();
        for (const [id, start] of pendingTimingsRef.current) {
          if (solutions.has(id)) {
            finished.push(now - start);
            pendingTimingsRef.current.delete(id);
          }
        }
        if (finished.length > 0) {
          setPerf((previous) => {
            const samples = [...previous.samples, ...finished];
            return {
              ...previous,
              samples,
              lastMs: finished[finished.length - 1],
              p95Ms: p95(samples),
            };
          });
        }
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      cancelled = true;
    };
  }, [solutions]);

  useEffect(() => {
    const debug = {
      generatedAt: new Date().toISOString(),
      appVersion: '1.0.0',
      parameterSpecs: PARAM_LIST.map((spec) => ({
        id: spec.id,
        symbol: spec.symbol,
        name: spec.name,
        unit: spec.unit,
        unitShort: spec.unitShort,
        domain: spec.domain,
        defaultValue: spec.defaultValue,
        defaultWindow: spec.defaultWindow,
      })),
      defaultValues: DEFAULT_VALUES,
      draft,
      draftText: text,
      validation,
      scenarios,
      selectedId,
      viewMode,
      sourceStatus,
      panels: panelBuild.panels.map((panel) => ({
        id: panel.id,
        mode: panel.mode,
        xParam: panel.xParam,
        yParam: panel.yParam,
        xWindow: panel.xWindow,
        yWindow: panel.yWindow,
        unionX: panel.unionX,
        unionY: panel.unionY,
        scenarioIds: panel.scenarios.map((scenario) => scenario.id),
        curves: panel.curves.map(({ scenario, curve }) => ({
          scenarioId: scenario.id,
          model: curve.model,
          target: curve.target,
          status: curve.status,
          emptyReason: curve.emptyReason,
          message: curve.message,
          branches: curve.branches,
          tangentPoints: curve.tangentPoints,
          solvedParam: curve.solvedParam,
          freeParam: curve.freeParam,
          eventCount: curve.eventCount,
        })),
      })),
      solutions: [...solutions.entries()],
      perf,
      formulas: {
        eq16: document.querySelector('[data-formula-body="eq16"] .katex') !== null,
        eq19: document.querySelector('[data-formula-body="eq19"] .katex') !== null,
        eq10: document.querySelector('[data-formula-body="eq10"] .katex') !== null,
      },
    };
    (window as unknown as Record<string, unknown>).__STALENESS_DEBUG__ = debug;
  }, [draft, text, validation, scenarios, selectedId, viewMode, panelBuild, solutions, perf, sourceStatus]);

  const updateConstantText = (id: ParamId, valueText: string) => {
    setText((previous) => ({ ...previous, constants: { ...previous.constants, [id]: valueText } }));
    const parsed = parseDecimal(valueText);
    if (parsed.value !== null) {
      setDraft((previous) => ({ ...previous, constants: { ...previous.constants, [id]: parsed.value! } }));
    }
  };

  const updateConstantSlider = (id: ParamId, value: number) => {
    setText((previous) => ({ ...previous, constants: { ...previous.constants, [id]: String(value) } }));
    setDraft((previous) => ({ ...previous, constants: { ...previous.constants, [id]: value } }));
  };

  const updateRangeText = (id: ParamId, side: 'min' | 'max', valueText: string) => {
    setText((previous) => ({
      ...previous,
      ranges: { ...previous.ranges, [id]: { ...previous.ranges[id], [side]: valueText } },
    }));
    const parsed = parseDecimal(valueText);
    if (parsed.value !== null) {
      setDraft((previous) => ({
        ...previous,
        ranges: {
          ...previous.ranges,
          [id]: { ...previous.ranges[id], [side]: parsed.value! },
        },
      }));
    }
  };

  const updateAxisText = (axis: 'x' | 'y', side: 'min' | 'max', valueText: string) => {
    setText((previous) => ({
      ...previous,
      [axis === 'x' ? 'axisX' : 'axisY']: {
        ...(axis === 'x' ? previous.axisX : previous.axisY),
        [side]: valueText,
      },
    }));
    const parsed = parseDecimal(valueText);
    if (parsed.value !== null) {
      setDraft((previous) => ({
        ...previous,
        [axis === 'x' ? 'xWindow' : 'yWindow']: {
          ...(axis === 'x' ? previous.xWindow : previous.yWindow),
          [side]: parsed.value!,
        },
      }));
    }
  };

  const changeAxisParam = (axis: 'x' | 'y', id: ParamId) => {
    setDraft((previous) => {
      const other = axis === 'x' ? previous.yParam : previous.xParam;
      if (id === other) return previous;
      const window = axisWindowFromDraft(id, previous);
      return {
        ...previous,
        [axis === 'x' ? 'xParam' : 'yParam']: id,
        [axis === 'x' ? 'xWindow' : 'yWindow']: window,
      };
    });
    const current = draft;
    const other = axis === 'x' ? current.yParam : current.xParam;
    if (id === other) return;
    const window = axisWindowFromDraft(id, current);
    setText((previous) => ({
      ...previous,
      [axis === 'x' ? 'axisX' : 'axisY']: { min: String(window.min), max: String(window.max) },
    }));
  };

  const changeModel = (model: ModelKind, checked: boolean) => {
    setDraft((previous) => {
      const set = new Set(previous.models);
      if (checked) set.add(model);
      else set.delete(model);
      const ordered: ModelKind[] = (['neutral', 'averse'] as ModelKind[]).filter((kind) => set.has(kind));
      return { ...previous, models: ordered };
    });
  };

  const addTarget = () => {
    setTargetError(null);
    const parsed = parseDecimal(targetInput);
    if (parsed.error) {
      setTargetError(parsed.error);
      return;
    }
    const value = parsed.value!;
    if (!(value >= 0 && value < 1)) {
      setTargetError('Target age must satisfy 0 ≤ τ₀ < 1. τ₀ = 1 is rejected.');
      return;
    }
    if (draft.targets.includes(value)) {
      setTargetError('This target age is already in the list.');
      return;
    }
    const targets = [...draft.targets, value].sort((a, b) => a - b);
    setDraft((previous) => ({ ...previous, targets }));
    setTargetInput('');
  };

  const removeTarget = (target: number) => {
    setTargetError(null);
    setDraft((previous) => {
      if (previous.targets.length <= 1) return previous;
      return { ...previous, targets: previous.targets.filter((item) => item !== target) };
    });
  };

  const applyDraft = (mode: 'add' | 'update') => {
    if (!validation.ok) {
      if (parametersHaveErrors && parametersRef.current) parametersRef.current.open = true;
      setStatusMessage('Draft not applied. ' + firstIssue(validation));
      return;
    }
    if (mode === 'update' && !selectedId) {
      setStatusMessage('Select a scenario before updating.');
      return;
    }
    if (mode === 'add') {
      const id = allocateScenarioId(scenarios);
      const snapshot = {
        ...makeSnapshotFromDraft(draft),
        id,
        label: `Scenario ${id}`,
      } as ScenarioSnapshot;
      const added = snapshot;
      setScenarios((previous) => [...previous, added]);
      setSelectedId(added.id);
      pendingTimingsRef.current.set(added.id, performance.now());
      setStatusMessage(`Added ${added.id}.`);
    } else {
      const existing = scenarios.find((scenario) => scenario.id === selectedId);
      if (!existing) {
        setStatusMessage('Selected scenario no longer exists.');
        return;
      }
      const updated: ScenarioSnapshot = {
        ...makeSnapshotFromDraft(draft),
        id: existing.id,
        label: existing.label,
      };
      setScenarios((previous) => previous.map((scenario) => scenario.id === existing.id ? updated : scenario));
      setSolutions((previous) => {
        const next = new Map(previous);
        next.delete(existing.id);
        return next;
      });
      pendingTimingsRef.current.set(existing.id, performance.now());
      setStatusMessage(`Updated ${existing.id}.`);
    }
  };

  const resetDraft = () => {
    const fresh = makeDefaultDraft();
    setDraft(cloneDraft(fresh));
    setText(editorTextFromDraft(fresh));
    setTargetInput('');
    setTargetError(null);
    setStatusMessage('Inputs reset to defaults.');
  };

  const loadSelected = () => {
    const scenario = scenarios.find((item) => item.id === selectedId);
    if (!scenario) {
      setStatusMessage('Select a scenario to load into the editor.');
      return;
    }
    const loaded = cloneDraft(draft);
    loaded.xParam = scenario.xParam;
    loaded.yParam = scenario.yParam;
    loaded.xWindow = { ...scenario.xWindow };
    loaded.yWindow = { ...scenario.yWindow };
    loaded.constants = { ...scenario.constants };
    loaded.targets = [...scenario.targets];
    loaded.models = [...scenario.models];
    for (const id of PARAM_ORDER) {
      if (id === loaded.xParam || id === loaded.yParam) continue;
      const value = loaded.constants[id];
      const range = loaded.ranges[id];
      if (value < range.min) range.min = value;
      if (value > range.max) range.max = value;
      if (!(range.min < range.max)) range.max = range.min + Math.max(0.001, Math.abs(range.min) * 0.1);
    }
    setDraft(loaded);
    setText(editorTextFromDraft(loaded));
    setTargetInput('');
    setTargetError(null);
    setStatusMessage(`Loaded ${scenario.id} into the editor.`);
  };

  const toggleScenarioHidden = (id: string) => {
    setHiddenScenarios((previous) => {
      const next = new Set(previous);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const removeScenario = (id: string) => {
    setScenarios((previous) => {
      const next = previous.filter((scenario) => scenario.id !== id);
      if (selectedId === id) setSelectedId(next[0]?.id ?? null);
      return next;
    });
    setSolutions((previous) => {
      const next = new Map(previous);
      next.delete(id);
      return next;
    });
    setStatusMessage(`Removed ${id}.`);
  };

  const toggleCurveHidden = (key: string) => {
    setHiddenCurves((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const removeCurve = (key: string) => {
    setRemovedCurves((previous) => new Set(previous).add(key));
    setHiddenCurves((previous) => {
      const next = new Set(previous);
      next.delete(key);
      return next;
    });
    setStatusMessage('Curve removed. Restore it from scenario details.');
  };

  const restoreCurve = (key: string) => {
    setRemovedCurves((previous) => {
      const next = new Set(previous);
      next.delete(key);
      return next;
    });
    setStatusMessage('Line restored.');
  };

  const switchToSide = () => setViewMode('side');

  const closeParameters = () => {
    const panel = parametersRef.current;
    if (!panel) return;
    panel.open = false;
    panel.querySelector('summary')?.focus();
  };

  return (
    <div className="app-shell">
      <main className="app-main" aria-label="Staleness Explorer">
        <section className="control-deck" aria-label="Chart controls">
          <h2>Scenario setup</h2>
          <AxisControls
            draft={draft}
            text={text}
            byKey={validation.byKey}
            onParamChange={changeAxisParam}
            onWindowText={updateAxisText}
          />
          <TargetControls
            draft={draft}
            targetInput={targetInput}
            targetError={targetError}
            modelError={validation.byKey.models?.[0] ?? null}
            onTargetInput={setTargetInput}
            onAddTarget={addTarget}
            onRemoveTarget={removeTarget}
            onModelChange={changeModel}
          />

          <details
            className="parameter-panel"
            ref={parametersRef}
            data-testid="fixed-parameters"
            onKeyDown={(event) => {
              if (event.key === 'Escape') closeParameters();
            }}
          >
            <summary>
              Fixed parameters
              {parametersHaveErrors ? <span className="parameter-error-label">Check values</span> : null}
            </summary>
            <div className="parameter-list">
              <div className="parameter-list-head">
                <strong>Fixed parameters</strong>
                <button type="button" className="btn ghost small" onClick={closeParameters}>Close</button>
              </div>
              <p className="hint">Starting values follow Figure 1 at μ = 0. The risk-averse rule starts with λ = 1.</p>
              <p className="hint">Sliders use 0.01 steps. Type any value allowed by the model.</p>
              {PARAM_LIST.map((spec) => {
                const axis = isOnAxis(draft, spec.id);
                const neutralUnused = spec.id === 'lambda' && !averse && !axis;
                const ranges = rangeToSlider(spec.id, text.ranges[spec.id], draft.ranges[spec.id]);
                const errors = validation.byKey[`value.${spec.id}`] ?? [];
                const rangeErrors = [
                  ...(validation.byKey[`range.${spec.id}`] ?? []),
                  ...(validation.byKey[`range.${spec.id}.min`] ?? []),
                  ...(validation.byKey[`range.${spec.id}.max`] ?? []),
                ];
                return (
                  <ParameterRow
                    key={spec.id}
                    spec={spec}
                    value={draft.constants[spec.id]}
                    valueText={text.constants[spec.id]}
                    rangeText={text.ranges[spec.id]}
                    rangeValues={ranges}
                    axis={axis}
                    neutralUnused={neutralUnused}
                    errors={[...errors, ...rangeErrors]}
                    onValueText={(valueText) => updateConstantText(spec.id, valueText)}
                    onSlider={(value) => updateConstantSlider(spec.id, value)}
                    onRangeText={(side, valueText) => updateRangeText(spec.id, side, valueText)}
                  />
                );
              })}
            </div>
          </details>

          <div className="action-deck">
            <button type="button" className="btn primary go" onClick={() => applyDraft('add')} data-testid="go-button">
              Add scenario
            </button>
            <div className="action-row">
              <button
                type="button"
                className="btn secondary"
                onClick={() => applyDraft('update')}
                disabled={!selectedId}
                data-testid="update-selected"
              >
                Update {selectedId ?? 'selected'}
              </button>
              <button type="button" className="btn ghost" onClick={loadSelected} disabled={!selectedId} data-testid="load-selected">
                Load {selectedId ?? 'selected'}
              </button>
              <button type="button" className="btn ghost" onClick={resetDraft} data-testid="reset-draft" title="Restore the starting inputs">
                Reset inputs
              </button>
            </div>
            <div className="validation-summary" hidden={validation.ok} aria-live="polite" data-testid="validation-summary">
              {!validation.ok ? 'Fix ' + validation.issues.length + (validation.issues.length === 1 ? ' input.' : ' inputs.') : null}
            </div>
            <p className="status-line" role="status" data-testid="status-line">{statusMessage}</p>
            {workerError ? <p className="field-error" role="alert">{workerError}</p> : null}
          </div>
          <a className="mobile-equations-link" href="#model-equations">Model equations <span aria-hidden="true">↓</span></a>
        </section>

        <div className="analysis-pane">
          <section className="workspace" aria-label="Chart workspace" data-testid="workspace">
            <div className="workspace-head">
              <div className="workspace-title">
                <h2>Decision thresholds</h2>
                <span>Pay-first and direct restoration tie on each curve.</span>
              </div>
              <div className="view-toggle" role="group" aria-label="Chart layout">
                <button
                  type="button"
                  aria-pressed={viewMode === 'overlay'}
                  onClick={() => setViewMode('overlay')}
                  data-testid="view-overlay"
                >
                  Overlay
                </button>
                <button
                  type="button"
                  aria-pressed={viewMode === 'side'}
                  onClick={() => setViewMode('side')}
                  data-testid="view-side"
                >
                  Side by side
                </button>
                <button
                  type="button"
                  aria-pressed={viewMode === 'models'}
                  onClick={() => setViewMode('models')}
                  data-testid="view-models"
                >
                  By risk
                </button>
              </div>
            </div>

            {panelBuild.overlayConflict && viewMode === 'overlay' ? (
              <div className="conflict-banner" role="status">
                <span>Scenarios with different axes appear in separate charts.</span>
                <button type="button" className="btn secondary small" onClick={switchToSide} data-testid="conflict-side">
                  Show side by side
                </button>
              </div>
            ) : null}

            {scenarios.length === 0 ? (
              <div className="workspace-empty">
                <h3>No scenarios yet</h3>
                <p>Choose your inputs and select <strong>Add scenario</strong>.</p>
              </div>
            ) : visibleScenarios.length === 0 ? (
              <div className="workspace-empty">
                <h3>All scenarios are hidden</h3>
                <p>Select <strong>Show</strong> on a scenario card.</p>
              </div>
            ) : (
              <div className={`panel-grid ${panelBuild.panels.length > 1 ? 'multi' : ''}`} data-testid="panel-grid">
                {panelBuild.panels.map((panel) => (
                  <Panel
                    key={panel.id}
                    panel={panel}
                    colorForTarget={targetColors}
                    markerForScenario={markerForScenario}
                  />
                ))}
              </div>
            )}
          </section>

          <ScenarioStrip
            scenarios={scenarios}
            selectedId={selectedId}
            solutions={solutions}
            hiddenScenarios={hiddenScenarios}
            hiddenCurves={hiddenCurves}
            removedCurves={removedCurves}
            colorForTarget={targetColors}
            onSelect={setSelectedId}
            onToggleScenario={toggleScenarioHidden}
            onRemoveScenario={removeScenario}
            onToggleCurveHidden={toggleCurveHidden}
            onRemoveCurve={removeCurve}
            onRestoreCurve={restoreCurve}
          />
        </div>
      </main>

      <FormulaFooter sourceStatus={(
        <span
          className={`source-badge ${sourceStatus.status}`}
          data-testid="source-status"
          title={sourceStatus.message}
        >
          {sourceStatus.status === 'verified'
            ? `Source PDF verified · ${sourceStatus.actualSha256?.slice(0, 12)}…`
            : sourceStatus.status === 'different-version'
              ? `Source PDF differs from reference · ${sourceStatus.actualSha256?.slice(0, 12) ?? 'unknown'}`
              : sourceStatus.status === 'unavailable'
                ? 'Source PDF unavailable'
                : 'Checking source PDF…'}
        </span>
      )} />
    </div>
  );
}

function makeSnapshotFromDraft(draft: ScenarioDraft): Omit<ScenarioSnapshot, 'id' | 'label'> {
  return {
    xParam: draft.xParam,
    yParam: draft.yParam,
    xWindow: { ...draft.xWindow },
    yWindow: { ...draft.yWindow },
    constants: { ...draft.constants },
    targets: [...draft.targets].sort((a, b) => a - b),
    models: [...draft.models],
    createdAt: new Date().toISOString(),
  };
}
