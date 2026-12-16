import { type ReactNode } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatMoney } from "../lib/formatting";

/*
 * Workspace charts. They only ever render values passed in from the API —
 * empty input renders an empty state, never placeholder data. Colours come
 * from the --ws-chart-* tokens so every workspace look gets its own ramp;
 * fills are solid (no glow filters, no gradients).
 */

export function formatMetric(value: number, format?: string): string {
  if (format === "money") return formatMoney(value);
  if (format === "percent")
    return `${value.toLocaleString("en-KE", { maximumFractionDigits: 1 })}%`;
  return value.toLocaleString("en-KE");
}

export function compactMetric(value: number, format?: string): string {
  const compact = new Intl.NumberFormat("en-KE", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
  if (format === "money") return `KES ${compact}`;
  if (format === "percent") return `${compact}%`;
  return compact;
}

const SERIES_COUNT = 6;

export function chartColor(index: number) {
  return `var(--ws-chart-${(index % SERIES_COUNT) + 1})`;
}

/** Whole-number share of a total; 0 when there is nothing to divide by. */
export function sharePercent(value: number, total: number): number {
  return total > 0 ? Math.round((value / total) * 100) : 0;
}

const AXIS_TICK = { fill: "var(--ws-faint)", fontSize: 11, fontWeight: 600 };

function shortDate(date: string) {
  return new Intl.DateTimeFormat("en-KE", { month: "short", day: "numeric" }).format(
    new Date(date),
  );
}

export function ChartEmpty({ children = "No data yet" }: { children?: ReactNode }) {
  return (
    <div className="flex h-full min-h-40 items-center justify-center rounded-xl border border-dashed border-ws-line-strong bg-ws-sunken px-4 text-center text-sm font-semibold text-ws-faint">
      {children}
    </div>
  );
}

function TooltipBox({
  active,
  payload,
  label,
  format,
}: {
  active?: boolean;
  payload?: Array<{ value?: number; name?: string; color?: string }>;
  label?: string;
  format?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-ws-line-strong bg-ws-raised px-3 py-2 text-xs">
      {label && <p className="mb-1 font-semibold text-ws-muted">{label}</p>}
      {payload.map((item, index) => (
        <p key={index} className="font-bold text-ws-text tabular-nums">
          {formatMetric(Number(item.value ?? 0), format)}
        </p>
      ))}
    </div>
  );
}

export type DonutSlice = { label: string; value: number };

/** Solid donut with a centred headline value. */
export function GlowDonut({
  data,
  centerValue,
  centerLabel,
  format,
  size = 200,
}: {
  data: DonutSlice[];
  centerValue?: ReactNode;
  centerLabel?: string;
  format?: string;
  size?: number;
}) {
  const total = data.reduce((sum, item) => sum + item.value, 0);
  if (!data.length || total <= 0) return <ChartEmpty />;

  return (
    <div className="relative mx-auto shrink-0" style={{ width: size, height: size }}>
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie
            data={data}
            dataKey="value"
            nameKey="label"
            innerRadius="62%"
            outerRadius="98%"
            paddingAngle={0}
            stroke="var(--ws-surface)"
            strokeWidth={data.length > 1 ? 3 : 0}
            startAngle={90}
            endAngle={-270}
            isAnimationActive
          >
            {data.map((item, index) => (
              <Cell key={item.label} fill={chartColor(index)} />
            ))}
          </Pie>
          <Tooltip
            content={({ active, payload }) =>
              active && payload?.length ? (
                <div className="rounded-xl border border-ws-line-strong bg-ws-raised px-3 py-2 text-xs">
                  <p className="font-semibold text-ws-muted">{String(payload[0]?.name ?? "")}</p>
                  <p className="font-bold text-ws-text tabular-nums">
                    {formatMetric(Number(payload[0]?.value ?? 0), format)}
                  </p>
                </div>
              ) : null
            }
          />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-[22%] text-center">
        <span className="max-w-full truncate font-display text-xl font-bold tracking-tight text-ws-text tabular-nums">
          {centerValue ?? compactMetric(total, format)}
        </span>
        {centerLabel && (
          <span className="mt-0.5 text-[11px] font-semibold text-ws-muted">{centerLabel}</span>
        )}
      </div>
    </div>
  );
}

/** Legend rows: colour dot, label, share of total and the value itself. */
export function DonutLegend({ data, format }: { data: DonutSlice[]; format?: string }) {
  const total = data.reduce((sum, item) => sum + item.value, 0);
  return (
    <ul className="w-full divide-y divide-ws-line">
      {data.map((item, index) => (
        <li
          key={item.label}
          className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-x-3 py-2 text-sm"
        >
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ background: chartColor(index) }}
            aria-hidden
          />
          <span className="truncate font-semibold text-ws-muted">{item.label}</span>
          <span className="w-10 text-right text-xs font-bold text-ws-faint tabular-nums">
            {sharePercent(item.value, total)}%
          </span>
          <span className="text-right font-bold text-ws-text tabular-nums">
            {formatMetric(item.value, format)}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Solid area chart for a dated series. */
export function TrendArea({
  points,
  format,
  height = 260,
}: {
  points: Array<{ date: string; value: number }>;
  format?: string;
  height?: number;
}) {
  if (!points.length) return <ChartEmpty>No history for this period yet</ChartEmpty>;
  const data = points.map((point) => ({ ...point, label: shortDate(point.date) }));

  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="var(--ws-line)" vertical={false} />
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={false}
            tick={AXIS_TICK}
            minTickGap={24}
          />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={60}
            tick={AXIS_TICK}
            tickFormatter={(value: number) => compactMetric(value, format)}
          />
          <Tooltip
            cursor={{ stroke: "var(--ws-line-strong)" }}
            content={(props) => (
              <TooltipBox
                active={props.active}
                payload={props.payload as Array<{ value?: number }>}
                label={String(props.label ?? "")}
                format={format}
              />
            )}
          />
          <Area
            type="monotone"
            dataKey="value"
            stroke="var(--ws-chart-1)"
            strokeWidth={3}
            fill="var(--ws-chart-1)"
            fillOpacity={0.16}
            dot={{ r: 3, fill: "var(--ws-surface)", stroke: "var(--ws-chart-1)", strokeWidth: 2 }}
            activeDot={{
              r: 5,
              fill: "var(--ws-chart-1)",
              stroke: "var(--ws-surface)",
              strokeWidth: 2,
            }}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/**
 * Bar chart for a dated series. The most recent `highlight` bars use the
 * accent colour and carry their value on top; older bars stay neutral.
 */
export function TrendBars({
  points,
  format,
  height = 240,
  highlight = 3,
}: {
  points: Array<{ date: string; value: number }>;
  format?: string;
  height?: number;
  highlight?: number;
}) {
  if (!points.length) return <ChartEmpty>No history for this period yet</ChartEmpty>;
  const firstHighlighted = Math.max(0, points.length - highlight);
  const data = points.map((point, index) => ({
    ...point,
    label: shortDate(point.date),
    highlighted: index >= firstHighlighted,
  }));

  return (
    <div style={{ height }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 22, right: 4, left: 0, bottom: 0 }} barCategoryGap="28%">
          <CartesianGrid stroke="var(--ws-line)" vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={AXIS_TICK} minTickGap={8} />
          <YAxis
            tickLine={false}
            axisLine={false}
            width={60}
            tick={AXIS_TICK}
            tickFormatter={(value: number) => compactMetric(value, format)}
          />
          <Tooltip
            cursor={{ fill: "var(--ws-raised)" }}
            content={(props) => (
              <TooltipBox
                active={props.active}
                payload={props.payload as Array<{ value?: number }>}
                label={String(props.label ?? "")}
                format={format}
              />
            )}
          />
          <Bar dataKey="value" radius={[6, 6, 6, 6]} maxBarSize={34}>
            {data.map((item, index) => (
              <Cell
                key={item.date}
                fill={
                  item.highlighted
                    ? chartColor(index === data.length - 1 ? 0 : 2)
                    : "var(--ws-chart-base)"
                }
              />
            ))}
            <LabelList
              dataKey="value"
              position="top"
              content={(props) => {
                const index = Number(props.index ?? -1);
                if (index < firstHighlighted) return null;
                const x = Number(props.x ?? 0) + Number(props.width ?? 0) / 2;
                return (
                  <text
                    x={x}
                    y={Number(props.y ?? 0) - 7}
                    textAnchor="middle"
                    fill="var(--ws-text)"
                    fontSize={11}
                    fontWeight={800}
                  >
                    {new Intl.NumberFormat("en-KE", {
                      notation: "compact",
                      maximumFractionDigits: 1,
                    }).format(Number(props.value ?? 0))}
                  </text>
                );
              }}
            />
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Axis-free line for hero cards. Renders nothing without at least two points. */
export function Sparkline({
  points,
  height = 64,
}: {
  points: Array<{ date: string; value: number }>;
  height?: number;
}) {
  if (points.length < 2) return null;
  return (
    <div style={{ height }} aria-hidden>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 6, right: 6, left: 6, bottom: 2 }}>
          <Area
            type="monotone"
            dataKey="value"
            stroke="var(--ws-gold)"
            strokeWidth={2.5}
            fill="var(--ws-gold)"
            fillOpacity={0.14}
            dot={{ r: 2.5, fill: "var(--ws-hero-bg)", stroke: "var(--ws-gold)", strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Horizontal ranked bars for a label/value breakdown. */
export function RankedBars({ items, format }: { items: DonutSlice[]; format?: string }) {
  if (!items.length) return <ChartEmpty />;
  const max = Math.max(...items.map((item) => item.value), 1);
  return (
    <ul className="space-y-3.5">
      {items.map((item, index) => (
        <li key={item.label}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate font-semibold text-ws-muted">{item.label}</span>
            <span className="shrink-0 font-bold text-ws-text tabular-nums">
              {formatMetric(item.value, format)}
            </span>
          </div>
          <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-ws-raised">
            <div
              className="h-full rounded-full"
              style={{
                width: `${Math.max(4, (item.value / max) * 100)}%`,
                background: chartColor(index),
              }}
            />
          </div>
        </li>
      ))}
    </ul>
  );
}

/** Rows with a share-of-total bar, the value and its percentage. */
export function ShareRows({
  items,
  format,
}: {
  items: Array<DonutSlice & { hint?: string; icon?: ReactNode }>;
  format?: string;
}) {
  const total = items.reduce((sum, item) => sum + Math.max(0, item.value), 0);
  return (
    <ul className="space-y-3">
      {items.map((item, index) => {
        const share = sharePercent(Math.max(0, item.value), total);
        return (
          <li key={item.label} className="flex items-center gap-3">
            {item.icon && (
              <span
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-ws-raised text-ws-text [&_svg]:h-4 [&_svg]:w-4"
                aria-hidden
              >
                {item.icon}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-baseline justify-between gap-2 text-[13px]">
                <span className="truncate font-semibold text-ws-muted">
                  {item.label}
                  {item.hint && (
                    <span className="ml-1.5 text-[11px] font-semibold text-ws-faint">
                      {item.hint}
                    </span>
                  )}
                </span>
                <span className="shrink-0 font-bold text-ws-text tabular-nums">
                  {formatMetric(item.value, format)}
                </span>
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-ws-raised">
                  <div
                    className="h-full rounded-full"
                    style={{ width: `${share}%`, background: chartColor(index) }}
                  />
                </div>
                <span className="w-9 shrink-0 text-right text-[11px] font-bold text-ws-faint tabular-nums">
                  {share}%
                </span>
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
