import { createFileRoute } from "@tanstack/react-router";
import { HistoryPage } from "@/components/sentinel/history";
export const Route = createFileRoute("/dashboard")({
  head: () => ({
    meta: [
      { title: "Histórico de execuções — CDN Sentinel" },
      {
        name: "description",
        content:
          "Replay de simulações encerradas, métricas temporais e eventos forenses reais do CDN Sentinel.",
      },
      { property: "og:title", content: "Histórico de execuções — CDN Sentinel" },
      {
        property: "og:description",
        content: "Revise a execução da CDN a partir de seus timestamps e evidências reais.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: HistoryPage,
});
