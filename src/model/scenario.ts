import {
  DEFAULT_RANGES,
  DEFAULT_TARGET,
  DEFAULT_VALUES,
  type ModelKind,
  type ParamId,
  type ParamValues,
} from './params';

export interface AxisWindow {
  min: number;
  max: number;
}

export interface CurveKeyParts {
  model: ModelKind;
  target: number;
}

export interface ScenarioSnapshot {
  id: string;
  label: string;
  xParam: ParamId;
  yParam: ParamId;
  xWindow: AxisWindow;
  yWindow: AxisWindow;
  constants: ParamValues;
  targets: number[];
  models: ModelKind[];
  createdAt: string;
}

export interface ScenarioDraft {
  xParam: ParamId;
  yParam: ParamId;
  xWindow: AxisWindow;
  yWindow: AxisWindow;
  constants: ParamValues;
  targets: number[];
  models: ModelKind[];
  ranges: Record<ParamId, AxisWindow>;
}

export const DEFAULT_X: ParamId = 'q';
export const DEFAULT_Y: ParamId = 'pd';

export function makeDefaultDraft(): ScenarioDraft {
  return {
    xParam: DEFAULT_X,
    yParam: DEFAULT_Y,
    xWindow: { min: 0, max: 1 },
    yWindow: { min: 0, max: 1 },
    constants: { ...DEFAULT_VALUES },
    targets: [DEFAULT_TARGET],
    models: ['neutral'],
    ranges: Object.fromEntries(
      Object.entries(DEFAULT_RANGES).map(([id, range]) => [id, { ...range }]),
    ) as Record<ParamId, AxisWindow>,
  };
}

let scenarioCounter = 0;

export function nextScenarioId(existing: ScenarioSnapshot[]): string {
  scenarioCounter = Math.max(scenarioCounter, existing.length);
  do {
    scenarioCounter += 1;
  } while (existing.some((scenario) => scenario.id === `S${scenarioCounter}`));
  return `S${scenarioCounter}`;
}

export function snapshotFromDraft(draft: ScenarioDraft, existing: ScenarioSnapshot[]): ScenarioSnapshot {
  const id = nextScenarioId(existing);
  return {
    id,
    label: `Scenario ${id}`,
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

export function makeDefaultScenario(): ScenarioSnapshot {
  const draft = makeDefaultDraft();
  return {
    id: 'S1',
    label: 'Scenario S1',
    xParam: draft.xParam,
    yParam: draft.yParam,
    xWindow: { ...draft.xWindow },
    yWindow: { ...draft.yWindow },
    constants: { ...draft.constants },
    targets: [DEFAULT_TARGET],
    models: ['neutral'],
    createdAt: new Date().toISOString(),
  };
}

export function curveKey(scenarioId: string, model: ModelKind, target: number): string {
  return `${scenarioId}|${model}|${target}`;
}

export function scenarioPairKey(scenario: ScenarioSnapshot): string {
  return `${scenario.xParam}->${scenario.yParam}`;
}

export function sameOrderedPair(a: ScenarioSnapshot, b: ScenarioSnapshot): boolean {
  return a.xParam === b.xParam && a.yParam === b.yParam;
}

export function cloneScenario(scenario: ScenarioSnapshot): ScenarioSnapshot {
  return {
    ...scenario,
    xWindow: { ...scenario.xWindow },
    yWindow: { ...scenario.yWindow },
    constants: { ...scenario.constants },
    targets: [...scenario.targets],
    models: [...scenario.models],
  };
}
