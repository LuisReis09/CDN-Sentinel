import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ManagementState } from "../types";

export function EconomyCharts({ history }: { history: ManagementState["history"] }) {
  if (!history.length) return null;
  return <section className="panel"><h2>Evolução da partida</h2>{[
    { key: "cash_balance_usd", label: "Caixa (USD)" },
    { key: "paying_clients", label: "Clientes pagantes" },
  ].map(series => <div key={series.key} style={{ height: 200 }}><ResponsiveContainer width="100%" height="100%"><LineChart data={history}><CartesianGrid stroke="#43364e" strokeDasharray="3 3" /><XAxis dataKey="day" label={{ value: "Dia simulado", position: "insideBottom", offset: -2 }} height={38} /><YAxis width={80} tickFormatter={value => Number(value).toLocaleString("pt-BR")} /><Tooltip formatter={value => Number(value).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} /><Legend /><Line dataKey={series.key} name={series.label} stroke="#9eff6c" dot={false} /></LineChart></ResponsiveContainer></div>)}</section>;
}
