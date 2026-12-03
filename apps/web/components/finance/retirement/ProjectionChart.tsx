"use client";

import {
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ReferenceLine,
  ResponsiveContainer,
} from "recharts";
import { fmtWan, fmtY } from "../../../lib/retirement";

export interface ProjectionRow {
  age: number;
  base: number;
  opt: number;
  cons: number;
}

/**
 * 資產成長趨勢圖 — its own module so RetirementPage can load it (and recharts
 * with it) on demand instead of in the page's first-load bundle.
 */
export function ProjectionChart({
  data,
  xTicks,
  yMax,
  yTicks,
  target,
  retirementAge,
  currentAge,
  currentYear,
}: {
  data: ProjectionRow[];
  xTicks: number[];
  yMax: number;
  yTicks: number[];
  /** 退休目標總額 — drawn as the 目標 line when positive. */
  target: number;
  retirementAge: number;
  currentAge: number;
  currentYear: number;
}) {
  return (
    <ResponsiveContainer width="100%" height={220}>
      <AreaChart data={data} margin={{ top: 20, right: 16, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id="rGradBase" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#374254" stopOpacity={0.18} />
            <stop offset="100%" stopColor="#374254" stopOpacity={0} />
          </linearGradient>
          <linearGradient id="rGradOpt" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0e1424" stopOpacity={0.1} />
            <stop offset="100%" stopColor="#0e1424" stopOpacity={0} />
          </linearGradient>
          <linearGradient id="rGradCons" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ff9500" stopOpacity={0.1} />
            <stop offset="100%" stopColor="#ff9500" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid vertical={false} stroke="#f2f2f7" />
        <XAxis
          dataKey="age"
          ticks={xTicks}
          tick={{ fontSize: 11, fill: "#8e8e93" }}
          axisLine={false}
          tickLine={false}
        />
        <YAxis
          domain={[0, yMax]}
          ticks={yTicks}
          tickFormatter={fmtY}
          tick={{ fontSize: 11, fill: "#8e8e93" }}
          axisLine={false}
          tickLine={false}
          width={44}
        />
        <Tooltip
          content={({ active, payload, label }) => {
            if (!active || !payload?.length) return null;
            const age = label as number;
            const year = currentYear + (age - currentAge);
            return (
              <div className="rounded-xl border border-[#e5e5ea] bg-white px-3 py-2 text-[12px] shadow-md">
                <p className="mb-1 font-semibold text-[#1c1c1e]">
                  {age}歲 ({year})
                </p>
                {payload.map((p) => (
                  <p key={p.name} style={{ color: p.color as string }}>
                    {p.name}：NT$ {fmtWan(p.value as number)}
                  </p>
                ))}
              </div>
            );
          }}
        />
        {target > 0 && (
          <ReferenceLine
            y={target}
            stroke="#0e1424"
            strokeDasharray="4 3"
            label={{
              value: "目標",
              position: "insideTopRight",
              fill: "#0e1424",
              fontSize: 10,
            }}
          />
        )}
        <ReferenceLine
          x={retirementAge}
          stroke="#ff9500"
          strokeDasharray="4 3"
          label={{
            value: "退休",
            position: "top",
            fill: "#ff9500",
            fontSize: 10,
          }}
        />
        <Area
          type="linear"
          dataKey="cons"
          isAnimationActive={false}
          stroke="#ff9500"
          strokeWidth={1}
          fill="url(#rGradCons)"
          dot={false}
          name="保守"
        />
        <Area
          type="linear"
          dataKey="opt"
          isAnimationActive={false}
          stroke="#0e1424"
          strokeWidth={1}
          fill="url(#rGradOpt)"
          dot={false}
          name="樂觀"
        />
        <Area
          type="linear"
          dataKey="base"
          isAnimationActive={false}
          stroke="#374254"
          strokeWidth={2}
          fill="url(#rGradBase)"
          dot={false}
          name="基準"
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}
