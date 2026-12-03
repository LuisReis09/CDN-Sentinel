import { createFileRoute } from "@tanstack/react-router";
import { CommandCenter } from "@/components/sentinel/command-center";
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "CDN Sentinel — Command Center" },
      {
        name: "description",
        content:
          "Controle da CDN distribuída, telemetria HTTP e investigação forense com revisão humana.",
      },
      { property: "og:title", content: "CDN Sentinel — Command Center" },
      {
        property: "og:description",
        content:
          "Rede distribuída, entrega de vídeo e evidências forenses em um só centro de operações.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: CommandCenter,
});
