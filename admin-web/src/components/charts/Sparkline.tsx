import { useId } from 'react'

interface SparklineProps {
  data: number[]
  color?: string
  height?: number
  className?: string
}

export function Sparkline({
  data,
  color = '#2563EB',
  height = 42,
  className = '',
}: SparklineProps) {
  const gradId = useId()
  const points = data.length >= 2 ? data : [0, ...data, 0]
  const min = Math.min(...points)
  const max = Math.max(...points)
  const span = max - min || 1
  const w = 140
  const h = height
  const pad = 4

  const coords = points.map((v, i) => {
    const x = (i / (points.length - 1)) * w
    const y = h - pad - ((v - min) / span) * (h - pad * 2)
    return { x, y }
  })

  const linePath = coords
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ')
  const areaPath = `${linePath} L ${w} ${h} L 0 ${h} Z`

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className={`w-full overflow-visible ${className}`}
      style={{ height }}
      preserveAspectRatio="none"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={color}
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
