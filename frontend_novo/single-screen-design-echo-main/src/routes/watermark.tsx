import { createFileRoute } from "@tanstack/react-router";
import { WatermarkPage } from "@/components/sentinel/watermark";
export const Route = createFileRoute("/watermark")({
  head: () => ({
    meta: [
      { title: "Watermark Studio — CDN Sentinel" },
      {
        name: "description",
        content:
          "Explore o pipeline CDNWM4/QIM3, a qualidade visual e os limites reais da watermark forense.",
      },
      { property: "og:title", content: "Watermark Studio — CDN Sentinel" },
      {
        property: "og:description",
        content:
          "Da fonte à evidência: vídeos reais, comparação sincronizada e robustez explicitamente limitada.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: WatermarkPage,
});
