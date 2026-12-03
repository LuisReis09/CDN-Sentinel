import { lazy, Suspense } from "react";
import { ClientOnly } from "@tanstack/react-router";
import { MapPin, Plus, Server } from "lucide-react";
import { Button } from "@/components/ui/button";
import { type Data } from "@/lib/sentinel/data";
import { Empty, Panel, Pill } from "./shared";

const LeafletTopology = lazy(() => import("./leaflet-topology"));

export function Topology({
  servers,
  clients,
  traffic,
  onSelect,
  onCreate,
}: {
  servers: Data[];
  clients: Data[];
  traffic: Data[];
  onSelect: (data: Data) => void;
  onCreate: () => void;
}) {
  return (
    <Panel
      title="Topologia distribuída"
      icon={<MapPin size={16} className="text-primary" />}
      aside={
        <div className="flex items-center gap-3">
          <span className="hidden sm:block text-[10px] text-muted-foreground">
            {servers.length} nós · {Math.min(clients.length, 250)} clientes reais no mapa
          </span>
          <Button variant="ghost" size="sm" onClick={onCreate}>
            <Plus />
            Adicionar
          </Button>
        </div>
      }
    >
      <div className="map-wrap leaflet-map-wrap">
        {servers.length || clients.length ? (
          <ClientOnly
            fallback={
              <Empty
                loading
                title="Preparando mapa real"
                message="Carregando a camada cartográfica."
              />
            }
          >
            <Suspense fallback={<Empty loading title="Preparando mapa real" />}>
              <LeafletTopology
                servers={servers}
                clients={clients}
                traffic={traffic}
                onSelect={onSelect}
              />
            </Suspense>
          </ClientOnly>
        ) : (
          <div className="map-empty">
            <Server className="text-primary mx-auto mb-3" size={24} />
            <strong className="font-display text-sm">Aguardando topologia</strong>
            <p className="text-muted-foreground text-[11px] mt-2">
              Inicialize uma execução para posicionar processos e clientes reais no mapa.
            </p>
          </div>
        )}
        <div className="absolute bottom-4 left-5 flex gap-3 z-[500] pointer-events-none">
          <Pill tone="primary">Nó CDN</Pill>
          <Pill tone="signal">Cliente</Pill>
          <span className="text-[9px] text-muted-foreground self-center bg-card/90 px-2 py-1 rounded">
            OpenStreetMap · rotas HTTP recentes
          </span>
        </div>
      </div>
    </Panel>
  );
}
