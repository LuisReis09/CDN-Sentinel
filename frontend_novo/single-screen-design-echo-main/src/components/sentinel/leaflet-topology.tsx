import "leaflet/dist/leaflet.css";
import { CircleMarker, MapContainer, Polyline, Popup, TileLayer, Tooltip } from "react-leaflet";
import { num, text, type Data } from "@/lib/sentinel/data";

type Props = {
  servers: Data[];
  clients: Data[];
  traffic: Data[];
  onSelect: (data: Data) => void;
};

const tileUrl = "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png";

function coordinates(row: Data): [number, number] | undefined {
  const latitude = num(row["latitude"]);
  const longitude = num(row["longitude"]);
  return latitude === undefined || longitude === undefined ? undefined : [latitude, longitude];
}

function serverColor(server: Data) {
  const status = text(server["health_status"] ?? server["status"], "offline");
  if (status === "healthy" || status === "online") return "#65d89b";
  if (status === "degraded") return "#ffb86b";
  if (status === "overloaded" || status === "offline") return "#ff6177";
  return "#a68cff";
}

export default function LeafletTopology({ servers, clients, traffic, onSelect }: Props) {
  // The API supplies an authoritative bounded sample. Rendering a smaller real
  // subset keeps the browser responsive while forensic-priority clients stay first.
  const visibleClients = clients.slice(0, 250);
  const serverById = new Map(servers.map((server) => [text(server["server_id"]), server]));
  const clientById = new Map(visibleClients.map((client) => [text(client["client_id"]), client]));
  const routes = traffic
    .slice(-40)
    .reverse()
    .flatMap((entry) => {
      const client = clientById.get(text(entry["client_id"]));
      const server = serverById.get(text(entry["server_id"]));
      const from = client && coordinates(client);
      const to = server && coordinates(server);
      return from && to
        ? [{ id: `${text(entry["at"])}:${text(entry["client_id"])}`, positions: [from, to] }]
        : [];
    });

  return (
    <MapContainer
      center={[18, 0]}
      zoom={2}
      minZoom={2}
      maxZoom={7}
      scrollWheelZoom
      className="leaflet-topology"
    >
      <TileLayer
        url={tileUrl}
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
      />
      {routes.map((route) => (
        <Polyline
          key={route.id}
          positions={route.positions}
          pathOptions={{ color: "#57c7ff", weight: 2, opacity: 0.55, dashArray: "5 10" }}
        />
      ))}
      {servers.map((server, index) => {
        const point = coordinates(server);
        if (!point) return null;
        const color = serverColor(server);
        return (
          <CircleMarker
            key={text(server["server_id"], String(index))}
            center={point}
            radius={9}
            pathOptions={{ color, fillColor: color, fillOpacity: 0.8, weight: 2 }}
            eventHandlers={{ click: () => onSelect(server) }}
          >
            <Tooltip direction="top" offset={[0, -8]} opacity={0.95}>
              {text(server["server_id"])} · {text(server["city"])}
            </Tooltip>
            <Popup>
              <strong>{text(server["server_id"])}</strong>
              <br />
              {text(server["city"])} · {text(server["health_status"] ?? server["status"])}
            </Popup>
          </CircleMarker>
        );
      })}
      {visibleClients.map((client, index) => {
        const point = coordinates(client);
        if (!point) return null;
        const blocked =
          client["blacklist_permanent"] === true || client["forensic_quarantined"] === true;
        const color = blocked ? "#ff6177" : "#a68cff";
        return (
          <CircleMarker
            key={text(client["client_id"], String(index))}
            center={point}
            radius={3}
            pathOptions={{ color, fillColor: color, fillOpacity: 0.62, weight: 1 }}
            eventHandlers={{ click: () => onSelect(client) }}
          >
            <Popup>
              <strong>{text(client["client_id"])}</strong>
              <br />
              {text(client["city"])} · {blocked ? "bloqueado/em análise" : "ativo"}
            </Popup>
          </CircleMarker>
        );
      })}
    </MapContainer>
  );
}
