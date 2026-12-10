import type { ModelKind } from '../model/params';
import { curveKey, sameOrderedPair, type ScenarioSnapshot } from '../model/scenario';
import type { ScenarioSolution } from '../model/solver';
import type { PanelCurve, PanelModel } from '../components/Panel';

export type ViewMode = 'overlay' | 'side' | 'models';

export interface PanelBuildResult {
  panels: PanelModel[];
  overlayGroupCount: number;
  overlayConflict: boolean;
  visibleScenarios: ScenarioSnapshot[];
}

function unionWindow(scenarios: ScenarioSnapshot[], axis: 'x' | 'y'): { min: number; max: number; union: boolean } {
  const windows = scenarios.map((scenario) => axis === 'x' ? scenario.xWindow : scenario.yWindow);
  const min = Math.min(...windows.map((window) => window.min));
  const max = Math.max(...windows.map((window) => window.max));
  const union = windows.some((window) => window.min !== min || window.max !== max);
  return { min, max, union };
}

function curvesForScenario(
  scenario: ScenarioSnapshot,
  solution: ScenarioSolution | undefined,
  hiddenCurves: Set<string>,
  removedCurves: Set<string>,
): PanelCurve[] {
  if (!solution) return [];
  const out: PanelCurve[] = [];
  for (const curve of solution.curves) {
    const key = curveKey(scenario.id, curve.model, curve.target);
    if (hiddenCurves.has(key) || removedCurves.has(key)) continue;
    out.push({ scenario, curve });
  }
  return out;
}

export function buildPanels(
  scenarios: ScenarioSnapshot[],
  solutions: Map<string, ScenarioSolution>,
  hiddenScenarios: Set<string>,
  hiddenCurves: Set<string>,
  removedCurves: Set<string>,
  viewMode: ViewMode,
): PanelBuildResult {
  const visibleScenarios = scenarios.filter((scenario) => !hiddenScenarios.has(scenario.id));
  if (viewMode === 'models') {
    const panels: PanelModel[] = visibleScenarios.flatMap((scenario) =>
      scenario.models.map((model) => ({
        id: `model-${scenario.id}-${model}`,
        mode: 'model',
        xParam: scenario.xParam,
        yParam: scenario.yParam,
        xWindow: scenario.xWindow,
        yWindow: scenario.yWindow,
        scenarios: [scenario],
        curves: curvesForScenario(scenario, solutions.get(scenario.id), hiddenCurves, removedCurves)
          .filter((entry) => entry.curve.model === model),
        unionX: false,
        unionY: false,
        note: `${scenario.id} · ${model === 'neutral' ? 'risk-neutral' : 'risk-averse'} panel.`,
      })),
    );
    return { panels, overlayGroupCount: panels.length, overlayConflict: false, visibleScenarios };
  }
  if (viewMode === 'side') {
    const panels: PanelModel[] = visibleScenarios.map((scenario) => ({
      id: `single-${scenario.id}`,
      mode: 'single',
      xParam: scenario.xParam,
      yParam: scenario.yParam,
      xWindow: scenario.xWindow,
      yWindow: scenario.yWindow,
      scenarios: [scenario],
      curves: curvesForScenario(scenario, solutions.get(scenario.id), hiddenCurves, removedCurves),
      unionX: false,
      unionY: false,
      note: `Independent panel for ${scenario.id}.`,
    }));
    return { panels, overlayGroupCount: panels.length, overlayConflict: false, visibleScenarios };
  }

  const groups: ScenarioSnapshot[][] = [];
  for (const scenario of visibleScenarios) {
    const existing = groups.find((group) => sameOrderedPair(group[0], scenario));
    if (existing) existing.push(scenario);
    else groups.push([scenario]);
  }
  const panels: PanelModel[] = groups.map((group) => {
    const first = group[0];
    const x = unionWindow(group, 'x');
    const y = unionWindow(group, 'y');
    const curves = group.flatMap((scenario) =>
      curvesForScenario(scenario, solutions.get(scenario.id), hiddenCurves, removedCurves),
    );
    const unionParts: string[] = [];
    if (group.length > 1) unionParts.push('overlay');
    if (x.union || y.union) unionParts.push('union window');
    return {
      id: `overlay-${first.xParam}-${first.yParam}`,
      mode: 'overlay-group',
      xParam: first.xParam,
      yParam: first.yParam,
      xWindow: { min: x.min, max: x.max },
      yWindow: { min: y.min, max: y.max },
      scenarios: group,
      curves,
      unionX: x.union,
      unionY: y.union,
      note: unionParts.join(' · '),
    };
  });

  return {
    panels,
    overlayGroupCount: groups.length,
    overlayConflict: groups.length > 1,
    visibleScenarios,
  };
}

export const TARGET_PALETTE = [
  '#1f6feb',
  '#d1495b',
  '#2a9d8f',
  '#c77c02',
  '#7b4ab5',
  '#0081a7',
  '#b56576',
  '#5c8001',
  '#e4572e',
  '#386641',
  '#9d4edd',
  '#8a5a44',
];

export function makeTargetColors(scenarios: ScenarioSnapshot[]): (target: number) => string {
  const targets = [...new Set(scenarios.flatMap((scenario) => scenario.targets))].sort((a, b) => a - b);
  const map = new Map<number, string>();
  targets.forEach((target, index) => {
    if (index < TARGET_PALETTE.length) map.set(target, TARGET_PALETTE[index]);
    else {
      const hue = (index * 137.508) % 360;
      map.set(target, `hsl(${hue.toFixed(1)} 58% 42%)`);
    }
  });
  return (target: number) => map.get(target) ?? '#1f6feb';
}

export const SCENARIO_MARKERS = ['circle', 'square', 'diamond', 'triangle', 'cross', 'star'];

export function makeMarkerMap(scenarios: ScenarioSnapshot[]): (scenarioId: string) => string {
  const map = new Map<string, string>();
  scenarios.forEach((scenario, index) => {
    map.set(scenario.id, SCENARIO_MARKERS[index % SCENARIO_MARKERS.length]);
  });
  return (scenarioId: string) => map.get(scenarioId) ?? 'circle';
}

export function modelLabel(model: ModelKind): string {
  return model === 'neutral' ? 'Risk-neutral' : 'Risk-averse';
}
