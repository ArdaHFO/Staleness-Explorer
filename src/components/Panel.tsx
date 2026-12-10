import { useEffect, useMemo, useRef, useState } from 'react';
import type { ModelKind, ParamId } from '../model/params';
import { PARAM_SPECS } from '../model/params';
import type { AxisWindow, ScenarioSnapshot } from '../model/scenario';
import type { CurveBranch, CurveResult } from '../model/solver';
import { DEFAULT_VALUES } from '../model/params';
import { formatInput, formatNumber, niceTicks, targetLabel } from '../ui/format';
import { MathInline } from './Math';

export interface PanelCurve {
  scenario: ScenarioSnapshot;
  curve: CurveResult;
}

export interface PanelModel {
  id: string;
  mode: 'overlay-group' | 'single' | 'model';
  xParam: ParamId;
  yParam: ParamId;
  xWindow: { min: number; max: number };
  yWindow: { min: number; max: number };
  scenarios: ScenarioSnapshot[];
  curves: PanelCurve[];
  unionX: boolean;
  unionY: boolean;
  note: string;
}

interface PanelProps {
  panel: PanelModel;
  colorForTarget: (target: number) => string;
  markerForScenario: (scenarioId: string) => string;
}

const WIDE_PLOT = { width: 880, height: 520 };
const COMPACT_PLOT = { width: 410, height: 360 };
const MARGIN = { left: 76, right: 22, top: 24, bottom: 62 };

function symbolParts(id: ParamId): Array<{ text: string; sub?: boolean }> {
  switch (id) {
    case 'pd': return [{ text: 'p' }, { text: 'd', sub: true }];
    case 'ell': return [{ text: 'ℓ' }, { text: 'pay', sub: true }];
    case 'Cop': return [{ text: 'C' }, { text: 'op', sub: true }];
    case 'Tb': return [{ text: 'T' }, { text: 'b', sub: true }];
    case 'alpha': return [{ text: 'α' }];
    case 'mu': return [{ text: 'μ' }];
    case 'lambda': return [{ text: 'λ' }];
    default: return [{ text: id }];
  }
}

function SvgSymbol({ id }: { id: ParamId }) {
  return (
    <>
      {symbolParts(id).map((part, index) => (
        <tspan
          key={`${part.text}-${index}`}
          baselineShift={part.sub ? 'sub' : undefined}
          fontSize={part.sub ? '0.72em' : undefined}
        >
          {part.text}
        </tspan>
      ))}
    </>
  );
}

function markerPath(shape: string, x: number, y: number, color: string) {
  const size = 4.6;
  switch (shape) {
    case 'square':
      return <rect x={x - size} y={y - size} width={size * 2} height={size * 2} fill="#fff" stroke={color} strokeWidth={1.7} />;
    case 'diamond':
      return <path d={`M ${x} ${y - size - 0.7} L ${x + size + 0.7} ${y} L ${x} ${y + size + 0.7} L ${x - size - 0.7} ${y} Z`} fill="#fff" stroke={color} strokeWidth={1.7} />;
    case 'triangle':
      return <path d={`M ${x} ${y - size - 1} L ${x + size + 1} ${y + size} L ${x - size - 1} ${y + size} Z`} fill="#fff" stroke={color} strokeWidth={1.7} />;
    case 'cross':
      return <path d={`M ${x - size} ${y} L ${x + size} ${y} M ${x} ${y - size} L ${x} ${y + size}`} stroke={color} strokeWidth={2} />;
    case 'star':
      return <path d={`M ${x} ${y - size - 1} L ${x + 1.4} ${y - 1.3} L ${x + size + 1} ${y - 1.3} L ${x + 2.1} ${y + 1.1} L ${x + 2.8} ${y + size + 1} L ${x} ${y + 2.2} L ${x - 2.8} ${y + size + 1} L ${x - 2.1} ${y + 1.1} L ${x - size - 1} ${y - 1.3} L ${x - 1.4} ${y - 1.3} Z`} fill="#fff" stroke={color} strokeWidth={1.4} />;
    default:
      return <circle cx={x} cy={y} r={size} fill="#fff" stroke={color} strokeWidth={1.7} />;
  }
}

function changedConstants(scenario: ScenarioSnapshot): string[] {
  const out: string[] = [];
  const axis = new Set<ParamId>([scenario.xParam, scenario.yParam]);
  for (const id of Object.keys(PARAM_SPECS) as ParamId[]) {
    if (axis.has(id)) continue;
    if (id === 'lambda' && !scenario.models.includes('averse')) continue;
    if (scenario.constants[id] !== DEFAULT_VALUES[id]) {
      const spec = PARAM_SPECS[id];
      const value = scenario.constants[id];
      const shown = formatNumber(value, 6);
      out.push(`${spec.symbol}=${shown === '1' && value !== 1 ? String(value) : shown} ${spec.unitShort}`);
    }
  }
  return out;
}

function hasEndpointZoom(window: AxisWindow): boolean {
  return window.max === 1 && window.max - window.min < 1e-8;
}

function formatAxisValue(value: number, window: AxisWindow): string {
  const span = window.max - window.min;
  if (hasEndpointZoom(window)) {
    const gap = 1 - value;
    return gap <= Math.min(span / 4, 4 * Number.EPSILON) ? '1' : '1 − ' + formatNumber(gap, 2);
  }
  const magnitude = Math.max(Math.abs(window.min), Math.abs(window.max));
  const digits = Math.ceil(Math.log10(magnitude / span)) + 2;
  return formatNumber(value, Math.max(5, Math.min(17, digits)));
}

function formatHoverValue(value: number): string {
  const shown = formatNumber(value, 10);
  return shown === '1' && value !== 1 ? String(value) : shown;
}

function branchToPath(points: Array<{ x: number; y: number }>, project: (x: number, y: number) => { px: number; py: number }): string {
  return points.map((point, index) => {
    const projected = project(point.x, point.y);
    return `${index === 0 ? 'M' : 'L'} ${projected.px.toFixed(2)} ${projected.py.toFixed(2)}`;
  }).join(' ');
}

function nearestOnBranch(
  branch: CurveBranch,
  dataX: number,
  dataY: number,
  project: (x: number, y: number) => { px: number; py: number },
): { distance: number; x: number; y: number; px: number; py: number } | null {
  let best: { distance: number; x: number; y: number; px: number; py: number } | null = null;
  const points = branch.points;
  if (points.length === 0) return null;
  if (points.length === 1) {
    const p = project(points[0].x, points[0].y);
    const distance = Math.hypot(p.px - dataX, p.py - dataY);
    return { distance, x: points[0].x, y: points[0].y, px: p.px, py: p.py };
  }
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = project(points[i].x, points[i].y);
    const b = project(points[i + 1].x, points[i + 1].y);
    const dx = b.px - a.px;
    const dy = b.py - a.py;
    const len2 = dx * dx + dy * dy;
    let t = len2 === 0 ? 0 : ((dataX - a.px) * dx + (dataY - a.py) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    const px = a.px + t * dx;
    const py = a.py + t * dy;
    const distance = Math.hypot(px - dataX, py - dataY);
    if (!best || distance < best.distance) {
      best = {
        distance,
        x: points[i].x + t * (points[i + 1].x - points[i].x),
        y: points[i].y + t * (points[i + 1].y - points[i].y),
        px,
        py,
      };
    }
  }
  return best;
}

interface HoverState {
  key: string;
  scenarioId: string;
  model: ModelKind;
  target: number;
  x: number;
  y: number;
  px: number;
  py: number;
  status: string;
}

export function Panel({ panel, colorForTarget, markerForScenario }: PanelProps) {
  const [hover, setHover] = useState<HoverState | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [{ width, height }, setPlotSize] = useState(WIDE_PLOT);
  useEffect(() => {
    const container = svgRef.current?.parentElement;
    if (!container) return;
    const updateSize = () => {
      const width = container.clientWidth;
      const height = container.clientHeight;
      if (width === 0 || height === 0) return;
      const fit = getComputedStyle(container).getPropertyValue('--fit-chart').trim() === '1';
      const size = fit ? { width, height } : width < 560 ? COMPACT_PLOT : WIDE_PLOT;
      setPlotSize((previous) => previous.width === size.width && previous.height === size.height ? previous : size);
    };
    const observer = new ResizeObserver(updateSize);
    observer.observe(container);
    updateSize();
    return () => observer.disconnect();
  }, []);
  const compact = width < 560;
  const plotLeft = hasEndpointZoom(panel.yWindow) ? 110 : MARGIN.left;
  const plotW = width - plotLeft - MARGIN.right;
  const plotH = height - MARGIN.top - MARGIN.bottom;

  const xScale = useMemo(() => (value: number) =>
    plotLeft + ((value - panel.xWindow.min) / (panel.xWindow.max - panel.xWindow.min)) * plotW,
  [panel.xWindow.min, panel.xWindow.max, plotLeft, plotW]);
  const yScale = useMemo(() => (value: number) =>
    MARGIN.top + plotH - ((value - panel.yWindow.min) / (panel.yWindow.max - panel.yWindow.min)) * plotH,
  [panel.yWindow.min, panel.yWindow.max, plotH]);

  const tickCount = compact ? 4 : 6;
  const xTicks = useMemo(() => niceTicks(panel.xWindow.min, panel.xWindow.max, tickCount),
    [panel.xWindow.min, panel.xWindow.max, tickCount]);
  const yTicks = useMemo(() => niceTicks(panel.yWindow.min, panel.yWindow.max, tickCount),
    [panel.yWindow.min, panel.yWindow.max, tickCount]);
  const clipId = `clip-${panel.id.replace(/[^A-Za-z0-9_-]/g, '_')}`;
  const patternId = `hatch-${panel.id.replace(/[^A-Za-z0-9_-]/g, '_')}`;

  const fullAreas = panel.curves.filter(({ curve }) => curve.status === 'full-area');
  const fullAreaRects = useMemo(() => {
    const seen = new Set<string>();
    const out: Array<{ scenarioId: string; x: number; y: number; w: number; h: number }> = [];
    for (const { scenario, curve } of panel.curves) {
      if (curve.status !== 'full-area') continue;
      const key = `${scenario.id}|${scenario.xWindow.min}|${scenario.xWindow.max}|${scenario.yWindow.min}|${scenario.yWindow.max}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const left = xScale(Math.max(panel.xWindow.min, scenario.xWindow.min));
      const right = xScale(Math.min(panel.xWindow.max, scenario.xWindow.max));
      const top = yScale(Math.min(panel.yWindow.max, scenario.yWindow.max));
      const bottom = yScale(Math.max(panel.yWindow.min, scenario.yWindow.min));
      if (right > left && bottom > top) out.push({ scenarioId: scenario.id, x: left, y: top, w: right - left, h: bottom - top });
    }
    return out;
  }, [panel.curves, panel.xWindow, panel.yWindow, xScale, yScale]);
  const allEmpty = panel.curves.length > 0 && panel.curves.every(({ curve }) => curve.status === 'empty');
  const firstMessage = panel.curves[0]?.curve.message;
  const oneWindow = panel.curves.every(({ scenario, curve }) =>
    curve.message === firstMessage &&
    scenario.xWindow.min === panel.xWindow.min && scenario.xWindow.max === panel.xWindow.max &&
    scenario.yWindow.min === panel.yWindow.min && scenario.yWindow.max === panel.yWindow.max);
  const emptyMessage = oneWindow ? firstMessage : 'No equality inside the selected window.';
  const emptyBoxWidth = Math.min(440, plotW - 16);
  const noCurves = panel.curves.length === 0;
  const visibleCurves = panel.curves.filter(({ curve }) => curve.branches.length > 0);

  const handlePointerMove = (event: React.PointerEvent<SVGSVGElement>) => {
    if (!svgRef.current || visibleCurves.length === 0) return;
    const rect = svgRef.current.getBoundingClientRect();
    const vx = ((event.clientX - rect.left) / rect.width) * width;
    const vy = ((event.clientY - rect.top) / rect.height) * height;
    let nearest: HoverState | null = null;
    for (const { scenario, curve } of visibleCurves) {
      for (const branch of curve.branches) {
        if (branch.kind === 'line' && branch.points.length === 2) {
          const hit = nearestOnBranch(branch, vx, vy, (x, y) => ({ px: xScale(x), py: yScale(y) }));
          if (hit && hit.distance < 16 && (!nearest || hit.distance < Math.hypot(nearest.px - vx, nearest.py - vy))) {
            nearest = {
              key: `${scenario.id}|${curve.model}|${curve.target}`,
              scenarioId: scenario.id,
              model: curve.model,
              target: curve.target,
              x: hit.x,
              y: hit.y,
              px: hit.px,
              py: hit.py,
              status: curve.status,
            };
          }
          continue;
        }
        const hit = nearestOnBranch(branch, vx, vy, (x, y) => ({ px: xScale(x), py: yScale(y) }));
        if (hit && hit.distance < 14 && (!nearest || hit.distance < Math.hypot(nearest.px - vx, nearest.py - vy))) {
          nearest = {
            key: `${scenario.id}|${curve.model}|${curve.target}`,
            scenarioId: scenario.id,
            model: curve.model,
            target: curve.target,
            x: hit.x,
            y: hit.y,
            px: hit.px,
            py: hit.py,
            status: curve.status,
          };
        }
      }
    }
    setHover(nearest);
  };

  const xSpec = PARAM_SPECS[panel.xParam];
  const ySpec = PARAM_SPECS[panel.yParam];
  const xUnit = xSpec.unitShort;
  const yUnit = ySpec.unitShort;
  const modelsShown = new Set(panel.curves.map(({ curve }) => curve.model));

  return (
    <article className={`panel ${panel.mode}`} data-panel={panel.id} data-x-param={panel.xParam} data-y-param={panel.yParam}>
      <header className="panel-head">
        <div className="panel-title">
          <h3>
            <MathInline latex={ySpec.latex} fallback={ySpec.symbol} />
            <span className="arrow">vs.</span>
            <MathInline latex={xSpec.latex} fallback={xSpec.symbol} />
          </h3>
          {panel.mode === 'model' ? <span className="panel-model">{panel.note.replace(' panel.', '')}</span> : (
            <span className="panel-scenarios">{panel.scenarios.map((scenario) => scenario.id).join(' · ')}</span>
          )}
        </div>
        <div className="panel-fixed">
          {panel.scenarios.map((scenario) => {
            const changed = changedConstants(scenario);
            return changed.length > 0 ? (
              <div key={scenario.id} className="fixed-line">
                <span className="fixed-id">{scenario.id}</span>
                <span>{changed.join(' · ')}</span>
              </div>
            ) : null;
          })}
          {panel.unionX || panel.unionY ? (
            <p className="union-note">
              Union axis view. Each curve keeps its own axis limits.
            </p>
          ) : null}
        </div>
      </header>

      <div className="chart-wrap">
        <svg
          ref={svgRef}
          className="chart-svg"
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={`Staleness threshold chart, X ${xSpec.name}, Y ${ySpec.name}`}
          data-panel-svg={panel.id}
          onPointerMove={handlePointerMove}
          onPointerLeave={() => setHover(null)}
        >
          <style>{`
            .chart-text { font-family: "Segoe UI", Arial, sans-serif; fill: #283a56; }
            .chart-tick { font-size: 13px; font-variant-numeric: tabular-nums; }
            .chart-axis-label { font-size: 14px; font-weight: 650; }
            .chart-unit { font-size: 11px; fill: #526179; }
            .chart-note { font-size: 12px; fill: #526179; }
          `}</style>
          <defs>
            <clipPath id={clipId}>
              <rect x={plotLeft} y={MARGIN.top} width={plotW} height={plotH} />
            </clipPath>
            <pattern id={patternId} width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="10" stroke="#d79b2b" strokeWidth="3" opacity="0.28" />
            </pattern>
            <marker id={`${clipId}-arrow`} viewBox="0 0 10 10" refX="5" refY="5" markerWidth="4" markerHeight="4" orient="auto-start-reverse">
              <path d="M 0 0 L 10 5 L 0 10 z" fill="#263238" />
            </marker>
          </defs>

          <rect x={plotLeft} y={MARGIN.top} width={plotW} height={plotH} fill="#ffffff" stroke="#d7e1e5" />
          {fullAreaRects.length > 0 ? (
            <g clipPath={`url(#${clipId})`}>
              {fullAreaRects.map((rect) => (
                <rect
                  key={`full-area-${rect.scenarioId}-${rect.x}-${rect.y}`}
                  x={rect.x}
                  y={rect.y}
                  width={rect.w}
                  height={rect.h}
                  fill={`url(#${patternId})`}
                  opacity="0.9"
                  data-full-area-rect={rect.scenarioId}
                />
              ))}
            </g>
          ) : null}

          {xTicks.map((tick) => {
            const px = xScale(tick);
            return (
              <g key={`x-${tick}`}>
                <line x1={px} y1={MARGIN.top} x2={px} y2={MARGIN.top + plotH} stroke="#e8eef0" strokeWidth="1" />
                <line x1={px} y1={MARGIN.top + plotH} x2={px} y2={MARGIN.top + plotH + 5} stroke="#95a7ae" />
                <text x={px} y={MARGIN.top + plotH + 21} textAnchor="middle" className="chart-text chart-tick">
                  {formatAxisValue(tick, panel.xWindow)}
                </text>
              </g>
            );
          })}
          {yTicks.map((tick) => {
            const py = yScale(tick);
            return (
              <g key={`y-${tick}`}>
                <line x1={plotLeft} y1={py} x2={plotLeft + plotW} y2={py} stroke="#e8eef0" strokeWidth="1" />
                <line x1={plotLeft - 5} y1={py} x2={plotLeft} y2={py} stroke="#95a7ae" />
                <text x={plotLeft - 10} y={py + 4.5} textAnchor="end" className="chart-text chart-tick">
                  {formatAxisValue(tick, panel.yWindow)}
                </text>
              </g>
            );
          })}

          <line x1={plotLeft} y1={MARGIN.top + plotH} x2={plotLeft + plotW} y2={MARGIN.top + plotH} stroke="#263238" strokeWidth="1.3" />
          <line x1={plotLeft} y1={MARGIN.top} x2={plotLeft} y2={MARGIN.top + plotH} stroke="#263238" strokeWidth="1.3" />

          <text x={plotLeft + plotW / 2} y={height - 18} textAnchor="middle" className="chart-text chart-axis-label">
            <SvgSymbol id={panel.xParam} /> · {xSpec.short}
            <tspan className="chart-unit"> ({xUnit})</tspan>
          </text>
          <text
            x={18}
            y={MARGIN.top + plotH / 2}
            textAnchor="middle"
            transform={`rotate(-90 18 ${MARGIN.top + plotH / 2})`}
            className="chart-text chart-axis-label"
          >
            <SvgSymbol id={panel.yParam} /> · {ySpec.short}
            <tspan className="chart-unit"> ({yUnit})</tspan>
          </text>

          <g clipPath={`url(#${clipId})`}>
            {panel.curves.map(({ scenario, curve }) => {
              const key = `${scenario.id}|${curve.model}|${curve.target}`;
              const color = colorForTarget(curve.target);
              const dimmed = hover && hover.key !== key;
              const dash = curve.model === 'averse' ? '8 5' : undefined;
              return (
                <g
                  key={key}
                  data-curve-key={key}
                  data-scenario={scenario.id}
                  data-model={curve.model}
                  data-target={curve.target}
                  data-status={curve.status}
                  opacity={dimmed ? 0.28 : 1}
                >
                  {curve.branches.map((branch) => {
                    if (branch.points.length === 1) {
                      const p = branch.points[0];
                      return <circle key={`${key}-${branch.id}`} cx={xScale(p.x)} cy={yScale(p.y)} r={4.2} fill={color} stroke="#fff" strokeWidth={1.2} data-branch-kind="point" />;
                    }
                    return (
                      <path
                        key={`${key}-${branch.id}`}
                        d={branchToPath(branch.points, (x, y) => ({ px: xScale(x), py: yScale(y) }))}
                        fill="none"
                        stroke={color}
                        strokeWidth={hover?.key === key ? 3.4 : 2.25}
                        strokeDasharray={dash}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        data-branch-id={branch.id}
                        data-branch-kind={branch.kind}
                        data-branch-points={branch.points.length}
                      />
                    );
                  })}
                  {curve.tangentPoints.filter((point) => !curve.branches.some(({ kind, points }) =>
                    kind === 'point' && points[0].x === point.x && points[0].y === point.y)).map((point, index) => (
                    <path
                      key={`${key}-tangent-${index}`}
                      d={`M ${xScale(point.x)} ${yScale(point.y) - 5} L ${xScale(point.x) + 5} ${yScale(point.y)} L ${xScale(point.x)} ${yScale(point.y) + 5} L ${xScale(point.x) - 5} ${yScale(point.y)} Z`}
                      fill={color}
                      stroke="#fff"
                      strokeWidth="1"
                      data-tangent-point
                    />
                  ))}
                  {curve.branches.length > 0 ? (() => {
                    const lastBranch = curve.branches[curve.branches.length - 1];
                    const last = lastBranch.points[lastBranch.points.length - 1];
                    return lastBranch.kind === 'point' ? null : markerPath(markerForScenario(scenario.id), xScale(last.x), yScale(last.y), color);
                  })() : null}
                </g>
              );
            })}
            {hover ? (
              <g pointerEvents="none">
                <line x1={hover.px} y1={MARGIN.top} x2={hover.px} y2={MARGIN.top + plotH} stroke="#7f8c8d" strokeDasharray="3 3" />
                <line x1={plotLeft} y1={hover.py} x2={plotLeft + plotW} y2={hover.py} stroke="#7f8c8d" strokeDasharray="3 3" />
                <circle cx={hover.px} cy={hover.py} r={5} fill="#fff" stroke="#263238" strokeWidth="1.5" />
              </g>
            ) : null}
          </g>

          {fullAreas.length > 0 ? (
            <g pointerEvents="none">
              <rect x={plotLeft + 14} y={MARGIN.top + 14} width={Math.min(410, plotW - 28)} height={42} rx="6" fill="#fff8e8" stroke="#d79b2b" />
              <text x={plotLeft + 26} y={MARGIN.top + 40} className="chart-text chart-note">
                Equality holds throughout the highlighted area.
              </text>
            </g>
          ) : null}
          {allEmpty ? (
            <g pointerEvents="none">
              <rect x={plotLeft + (plotW - emptyBoxWidth) / 2} y={MARGIN.top + plotH / 2 - 42} width={emptyBoxWidth} height="84" rx="8" fill="#ffffff" stroke="#c9d5da" />
              <text x={plotLeft + plotW / 2} y={MARGIN.top + plotH / 2 - 12} textAnchor="middle" className="chart-text chart-axis-label">
                No equality in this window
              </text>
              <text x={plotLeft + plotW / 2} y={MARGIN.top + plotH / 2 + 12} textAnchor="middle" className="chart-text chart-note">
                {emptyMessage}
              </text>
            </g>
          ) : null}
          {noCurves ? (
            <text x={plotLeft + plotW / 2} y={MARGIN.top + plotH / 2} textAnchor="middle" className="chart-text chart-axis-label">
              No visible scenario lines
            </text>
          ) : null}
        </svg>

        {hover ? (
          <div
            className={`chart-tooltip ${hover.px > width / 2 ? 'is-left' : ''} ${hover.py < height / 2 ? 'is-below' : ''}`}
            style={{ left: `${(hover.px / width) * 100}%`, top: `${(hover.py / height) * 100}%` }}
            data-testid="chart-tooltip"
          >
            <div className="tooltip-head">{hover.scenarioId} · {hover.model === 'neutral' ? 'Risk-neutral' : 'Risk-averse'}</div>
            <div className="tooltip-grid mono">
              <span><MathInline latex={xSpec.latex} fallback={xSpec.symbol} /> = {formatHoverValue(hover.x)} {xUnit}</span>
              <span><MathInline latex={ySpec.latex} fallback={ySpec.symbol} /> = {formatHoverValue(hover.y)} {yUnit}</span>
              <span>τ₀ = {formatInput(hover.target)}</span>
              <span>status: {hover.status}</span>
            </div>
          </div>
        ) : null}
      </div>

      <div className="panel-legend" aria-label="Legend">
        {modelsShown.size > 0 ? (
          <div className="legend-style-note">
            {modelsShown.has('neutral') ? <span><i className="legend-swatch" aria-hidden="true" />Risk-neutral</span> : null}
            {modelsShown.has('averse') ? <span><i className="legend-swatch dashed" aria-hidden="true" />Risk-averse</span> : null}
          </div>
        ) : null}
        <div className="legend-entries">
          {panel.curves.map(({ scenario, curve }) => {
            const key = `${scenario.id}|${curve.model}|${curve.target}`;
            const color = colorForTarget(curve.target);
            const statusLabel = curve.status === 'ok' ? `${curve.branches.length} branch${curve.branches.length === 1 ? '' : 'es'}` : curve.status;
            const lambdaIndependent = curve.model === 'neutral' && (scenario.xParam === 'lambda' || scenario.yParam === 'lambda');
            return (
              <span
                className={`legend-entry ${hover?.key === key ? 'active' : ''}`}
                key={key}
                data-testid={`legend-${key}`}
              >
                <span className="legend-line" style={{ borderTopColor: color, borderTopStyle: curve.model === 'neutral' ? 'solid' : 'dashed' }} />
                <span className="legend-marker" data-shape={markerForScenario(scenario.id)} />
                <span>
                  <strong>{scenario.id}</strong> · {curve.model === 'neutral' ? 'RN' : 'RA'} · {targetLabel(curve.target)}
                  {lambdaIndependent ? <em className="lambda-independent"> λ-independent</em> : null}
                  <small> {statusLabel}</small>
                </span>
              </span>
            );
          })}
        </div>
      </div>
    </article>
  );
}
