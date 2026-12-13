import React, {useMemo, useState} from 'react'
import './Charts.css'

const PALETTE = ['#2458dd', '#14a37f', '#e59a2d', '#7c56d8', '#d94e67', '#0ea5e9']

/**
 * Interactive SVG Area / Line Chart with smooth curve, gradient fill,
 * hover crosshair, active point highlight, and floating tooltip.
 */
export function InteractiveAreaChart({
  data = [],
  formatValue = v => String(v),
  color = '#2458dd',
  height = 205,
  emptyText = 'No activity data in this range.',
}) {
  const [active, setActive] = useState(null)
  const padX = 16
  const padY = 18
  const w = 560
  const h = height
  const innerW = w - padX * 2
  const innerH = h - padY * 2

  const max = useMemo(() => {
    const m = Math.max(0, ...data.map(d => Number(d.value || 0)))
    return m <= 0 ? 4 : Math.ceil(m * 1.15)
  }, [data])

  const points = useMemo(() => {
    if (!data.length) return []
    return data.map((d, i) => {
      const x = data.length === 1 ? padX + innerW / 2 : padX + (i / (data.length - 1)) * innerW
      const y = padY + innerH - (Number(d.value || 0) / max) * innerH
      return {...d, x, y, i}
    })
  }, [data, max, innerW, innerH])

  const linePath = useMemo(() => {
    if (!points.length) return ''
    if (points.length === 1) return `M ${points[0].x} ${points[0].y}`
    return points.reduce((acc, pt, i, arr) => {
      if (i === 0) return `M ${pt.x} ${pt.y}`
      const prev = arr[i - 1]
      const cx = (prev.x + pt.x) / 2
      return `${acc} C ${cx} ${prev.y}, ${cx} ${pt.y}, ${pt.x} ${pt.y}`
    }, '')
  }, [points])

  const areaPath = useMemo(() => {
    if (!points.length) return ''
    const base = padY + innerH
    return `${linePath} L ${points[points.length - 1].x} ${base} L ${points[0].x} ${base} Z`
  }, [linePath, points, innerH])

  if (!data.length) return <p className="empty">{emptyText}</p>

  const gradId = 'area-grad-' + color.replace(/[^a-z0-9]/gi, '')
  const activePt = active != null ? points[active] : null

  return (
    <div className="ichart-wrap" onMouseLeave={() => setActive(null)}>
      <div className="ichart-axis">
        {[1, 0.75, 0.5, 0.25, 0].map(step => (
          <span key={step}>{formatValue(Math.round(max * step))}</span>
        ))}
      </div>
      <div className="ichart-stage">
        <svg viewBox={`0 0 ${w} ${h}`} className="ichart-svg" preserveAspectRatio="none" role="img" aria-label="Trend chart">
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity="0.28"/>
              <stop offset="100%" stopColor={color} stopOpacity="0.01"/>
            </linearGradient>
          </defs>
          {[0, 0.25, 0.5, 0.75, 1].map(step => {
            const y = padY + innerH * step
            return <line key={step} x1={padX} x2={w - padX} y1={y} y2={y} className="ichart-grid"/>
          })}
          <path d={areaPath} fill={`url(#${gradId})`}/>
          <path d={linePath} fill="none" stroke={color} strokeWidth="3" strokeLinecap="round"/>
          {activePt && (
            <line x1={activePt.x} x2={activePt.x} y1={padY} y2={padY + innerH} className="ichart-crosshair"/>
          )}
          {points.map(pt => (
            <g key={pt.i}>
              <circle
                cx={pt.x}
                cy={pt.y}
                r={active === pt.i ? 6 : 3.5}
                fill={active === pt.i ? color : '#fff'}
                stroke={color}
                strokeWidth="2.5"
                className="ichart-dot"
              />
              <rect
                x={pt.x - (innerW / Math.max(2, points.length)) / 2}
                y={0}
                width={innerW / Math.max(2, points.length)}
                height={h}
                fill="transparent"
                className="ichart-hit"
                onMouseEnter={() => setActive(pt.i)}
                onClick={() => setActive(pt.i)}
              />
            </g>
          ))}
        </svg>

        {activePt && (
          <div
            className="ichart-tooltip"
            style={{left: `${(activePt.x / w) * 100}%`, top: `${Math.max(8, (activePt.y / h) * 100 - 12)}%`}}
          >
            <small>{activePt.sublabel || activePt.label}</small>
            <strong>{formatValue(activePt.value)}</strong>
          </div>
        )}

        <div className="ichart-xlabels">
          {points.map(pt => (
            <span key={pt.i} className={active === pt.i ? 'active' : ''}>{pt.label}</span>
          ))}
        </div>
      </div>
    </div>
  )
}

/**
 * Interactive Bar Chart (supports single or dual-series comparison)
 * with hover tooltips and smooth transitions.
 */
export function InteractiveBarChart({
  data = [],
  formatValue = v => String(v),
  primaryLabel = 'Primary',
  secondaryLabel = 'Secondary',
  primaryColor = '#2458dd',
  secondaryColor = '#e59a2d',
}) {
  const [active, setActive] = useState(null)
  const hasSecondary = data.some(d => d.secondaryValue != null)
  const max = useMemo(() => {
    const vals = data.flatMap(d => [Number(d.value || 0), Number(d.secondaryValue || 0)])
    const m = Math.max(0, ...vals)
    return m <= 0 ? 4 : Math.ceil(m * 1.15)
  }, [data])

  if (!data.length) return <p className="empty">No data to display.</p>

  return (
    <div className="ibar-root" onMouseLeave={() => setActive(null)}>
      {hasSecondary && (
        <div className="ibar-legend">
          <span><i style={{background: primaryColor}}/> {primaryLabel}</span>
          <span><i style={{background: secondaryColor}}/> {secondaryLabel}</span>
        </div>
      )}
      <div className="ibar-chart">
        <div className="ichart-axis">
          {[1, 0.75, 0.5, 0.25, 0].map(step => (
            <span key={step}>{formatValue(Math.round(max * step))}</span>
          ))}
        </div>
        <div className="ibar-plot" style={{gridTemplateColumns: `repeat(${data.length}, minmax(0, 1fr))`}}>
          <div className="gridlines" aria-hidden="true">{[0, 1, 2, 3, 4].map(i => <i key={i}/>)}</div>
          {data.map((d, idx) => {
            const h1 = Math.max(3, (Number(d.value || 0) / max) * 100)
            const h2 = d.secondaryValue != null ? Math.max(3, (Number(d.secondaryValue || 0) / max) * 100) : 0
            const isHovered = active === idx
            return (
              <div
                key={d.label + idx}
                className={'ibar-col' + (isHovered ? ' active' : '')}
                onMouseEnter={() => setActive(idx)}
                onClick={() => setActive(isHovered ? null : idx)}
              >
                <div className="ibar-bars">
                  <span
                    className="ibar-bar"
                    style={{height: h1 + '%', background: `linear-gradient(180deg, ${primaryColor}cc, ${primaryColor})`}}
                  />
                  {d.secondaryValue != null && (
                    <span
                      className="ibar-bar"
                      style={{height: h2 + '%', background: `linear-gradient(180deg, ${secondaryColor}cc, ${secondaryColor})`}}
                    />
                  )}
                </div>
                {isHovered && (
                  <div className="ichart-tooltip ibar-tip">
                    <small>{d.sublabel || d.label}</small>
                    <strong>{primaryLabel}: {formatValue(d.value || 0)}</strong>
                    {d.secondaryValue != null && <em>{secondaryLabel}: {formatValue(d.secondaryValue || 0)}</em>}
                  </div>
                )}
                <span className="ibar-xlabel">{d.label}</span>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}

/**
 * Interactive SVG Donut Chart with hoverable slices & legend,
 * dynamic center KPI readout, and optional click filter.
 */
export function InteractiveDonutChart({
  segments = [],
  centerLabel = 'total',
  formatValue = v => String(v),
  onSelectSegment,
}) {
  const [hovered, setHovered] = useState(null)
  const total = segments.reduce((sum, s) => sum + Number(s.value || 0), 0)
  const size = 160
  const r = 56
  const c = 2 * Math.PI * r

  let offset = 0
  const arcs = segments.map((seg, index) => {
    const val = Number(seg.value || 0)
    const frac = total > 0 ? val / total : 0
    const len = frac * c
    const arc = {
      ...seg,
      index,
      color: seg.color || PALETTE[index % PALETTE.length],
      dashArray: `${len} ${Math.max(0, c - len)}`,
      dashOffset: -offset,
      pct: total > 0 ? Math.round(frac * 100) : 0,
    }
    offset += len
    return arc
  })

  const activeArc = hovered != null ? arcs[hovered] : null

  return (
    <div className="idonut-wrap" onMouseLeave={() => setHovered(null)}>
      <div className="idonut-ring">
        <svg viewBox={`0 0 ${size} ${size}`} className="idonut-svg" role="img" aria-label="Distribution chart">
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#edf1f8" strokeWidth="18"/>
          {arcs.map(arc => (
            arc.value > 0 && (
              <circle
                key={arc.label}
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={arc.color}
                strokeWidth={hovered === arc.index ? 23 : 18}
                strokeDasharray={arc.dashArray}
                strokeDashoffset={arc.dashOffset}
                className="idonut-arc"
                style={{opacity: hovered != null && hovered !== arc.index ? 0.45 : 1}}
                onMouseEnter={() => setHovered(arc.index)}
                onClick={() => onSelectSegment?.(arc)}
              />
            )
          ))}
        </svg>
        <div className="idonut-center">
          <strong>{activeArc ? formatValue(activeArc.value) : formatValue(total)}</strong>
          <small>{activeArc ? `${activeArc.label} (${activeArc.pct}%)` : centerLabel}</small>
        </div>
      </div>

      <div className="idonut-legend">
        {arcs.map(arc => (
          <button
            type="button"
            key={arc.label}
            className={'idonut-legend-item' + (hovered === arc.index ? ' active' : '')}
            onMouseEnter={() => setHovered(arc.index)}
            onClick={() => onSelectSegment?.(arc)}
          >
            <i style={{background: arc.color}}/>
            <span>{arc.label}</span>
            <b>{arc.pct}%</b>
            <strong>{formatValue(arc.value)}</strong>
          </button>
        ))}
      </div>
    </div>
  )
}

/**
 * Interactive Conversion Funnel with stage-to-stage conversion percentages.
 */
export function InteractiveFunnelChart({stages = []}) {
  const [hovered, setHovered] = useState(null)
  const max = Math.max(1, ...stages.map(s => Number(s.count || 0)))

  return (
    <div className="ifunnel">
      {stages.map((stage, idx) => {
        const count = Number(stage.count || 0)
        const prev = idx > 0 ? Number(stages[idx - 1].count || 0) : count
        const conv = idx > 0 && prev > 0 ? Math.round((count / prev) * 100) : 100
        const color = stage.color || PALETTE[idx % PALETTE.length]
        return (
          <div
            key={stage.label}
            className={'ifunnel-row' + (hovered === idx ? ' active' : '')}
            onMouseEnter={() => setHovered(idx)}
            onMouseLeave={() => setHovered(null)}
          >
            <div className="ifunnel-head">
              <span>{stage.label}</span>
              <div className="ifunnel-nums">
                {idx > 0 && <em title="Conversion from previous stage">{conv}% conv.</em>}
                <strong>{count}</strong>
              </div>
            </div>
            <div className="ifunnel-track">
              <i style={{width: Math.max(6, (count / max) * 100) + '%', background: color}}/>
            </div>
          </div>
        )
      })}
    </div>
  )
}
