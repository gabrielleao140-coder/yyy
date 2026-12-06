import { createFileRoute } from "@tanstack/react-router";
import { Suspense, lazy } from "react";

const LazyGameApp = lazy(() => import("@/game/GameApp").then((m) => ({ default: m.GameApp })));

function IndexPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-background" />}>
      <LazyGameApp />
    </Suspense>
  );
}

export const Route = createFileRoute("/")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Turno Caótico — produção, armazenagem e entrega multimodal" },
      {
        name: "description",
        content:
          "Party game cooperativo de logística: produza, armazene e entregue cargas pelos quatro modais com Lumi e Beni.",
      },
      { property: "og:title", content: "Turno Caótico — party game cooperativo de logística" },
      {
        property: "og:description",
        content:
          "Produza, armazene e entregue cargas pelos quatro modais em duas fases cooperativas. 1 a 4 jogadores.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: IndexPage,
});
