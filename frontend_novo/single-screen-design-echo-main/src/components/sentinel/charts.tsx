import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { obj, text, timeLabel, type Data } from "@/lib/sentinel/data";
import { Empty } from "./shared";
export function MetricChart({
  rows,
  series,
  unit,
  provenance,
}: {
  rows: Data[];
  series: { key: string; name: string; color: "primary" | "signal" | "success" }[];
  unit: string;
  provenance: unknown;
}) {
  const data = rows.map((row) => ({ ...row, time: timeLabel(row) }));
  const hasData = data.some((row) => series.some((s) => typeof obj(row)[s.key] === "number"));
  return (
    <>
      <div className="px-5 pt-4 flex flex-wrap gap-4">
        {series.map((s) => (
          <span key={s.key} className={`text-${s.color} text-[10px] flex items-center gap-2`}>
            <span className="dot" />
            {s.name}
          </span>
        ))}
        <span className="text-muted-foreground text-[9px] ml-auto">
          {text(provenance, "Origem não informada")}
        </span>
      </div>
      {hasData ? (
        <div className="chart-shell">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 8, right: 18, bottom: 18, left: 0 }}>
              <CartesianGrid stroke="var(--border)" vertical={false} strokeDasharray="3 4" />
              <XAxis
                dataKey="time"
                tick={{ fill: "var(--muted-foreground)", fontSize: 9 }}
                minTickGap={35}
              />
              <YAxis
                unit={` ${unit}`}
                tick={{ fill: "var(--muted-foreground)", fontSize: 9 }}
                width={65}
              />
              <Tooltip
                content={({ active, payload, label }) =>
                  active && payload?.length ? (
                    <div className="chart-tooltip">
                      <p>{text(label)}</p>
                      <p className="text-muted-foreground text-[10px]">
                        {text(provenance, "Origem não informada")}
                      </p>
                      {payload.map((p) => (
                        <p key={text(p.dataKey)}>
                          {text(p.name)}: {text(p.value)} {unit}
                        </p>
                      ))}
                    </div>
                  ) : null
                }
              />
              {series.map((s) => (
                <Line
                  key={s.key}
                  name={s.name}
                  dataKey={s.key}
                  stroke={`var(--${s.color})`}
                  strokeWidth={2}
                  dot={false}
                  connectNulls={false}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      ) : (
        <div className="chart-placeholder">
          <span className="absolute left-2 top-2 text-[9px] text-muted-foreground">{unit}</span>
          <Empty
            title="Sem amostras temporais"
            message="A série será exibida com os instantes registrados na execução."
          />
          <span className="absolute bottom-1 right-1 text-[9px] text-muted-foreground">
            Tempo (mm:ss / horário)
          </span>
        </div>
      )}
      <div className="h-4" />
    </>
  );
}
