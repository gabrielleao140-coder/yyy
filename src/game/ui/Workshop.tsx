import { ArrowLeft, Bot, Coins, Wrench } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MODULES, type ModuleKey } from "../epi";
import { AGV_DETAILS, AGV_LEVELS, AGV_PRICES } from "../fleet";
import { canPurchaseAgv } from "../progress";
import { useUI } from "../store";

export function Workshop() {
  const progress = useUI((s) => s.progress);
  const buy = useUI((s) => s.buy);
  return (
    <main className="min-h-screen bg-background px-6 py-10">
      <div className="mx-auto max-w-4xl">
        <Button variant="outline" onClick={() => useUI.setState({ screen: "menu" })}>
          <ArrowLeft /> Voltar ao menu
        </Button>
        <header className="my-8 flex items-center justify-between gap-4">
          <div>
            <p className="font-bold uppercase text-primary">Turno Caótico · Melhoria contínua</p>
            <h1 className="font-display text-6xl font-black uppercase">Oficina Kaizen</h1>
          </div>
          <span className="flex items-center gap-2 font-display text-3xl font-bold text-primary">
            <Coins /> {progress.coins}
          </span>
        </header>
        <h2 className="mb-4 flex items-center gap-2 font-display text-3xl font-bold">
          <Wrench /> Melhorias Kaizen (Fase 1)
        </h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {(Object.keys(MODULES) as ModuleKey[]).map((key) => {
            const module = MODULES[key];
            const level = progress.modules[key];
            const price = module.prices[level + 1] ?? 0;
            return (
              <article key={key} className="plate flex flex-col justify-between rounded-md p-5">
                <div>
                  <h3 className="font-display text-2xl font-bold">{module.name}</h3>
                  <p className="my-2 text-primary">
                    Nível {level}/3 · {level > 0 ? "Ativo" : "Base"}
                  </p>
                  <p className="mb-2 text-sm text-foreground">Atual: {module.levels[level]}</p>
                  <p className="mb-4 text-xs text-muted-foreground">
                    {level < 3
                      ? `Próximo (Nv ${level + 1}): ${module.levels[level + 1]}`
                      : "Nível máximo atingido"}
                  </p>
                </div>
                <Button
                  className="w-full"
                  disabled={level >= 3 || progress.coins < price}
                  onClick={() => buy(key)}
                >
                  {level >= 3
                    ? "Equipado · nível máximo"
                    : `${price} coins · ${progress.coins < price ? "Bloqueado" : level === 0 ? "Comprar" : "Melhorar"}`}
                </Button>
              </article>
            );
          })}
        </div>
        <h2 className="mb-4 mt-10 flex items-center gap-2 font-display text-3xl font-bold">
          <Bot /> Frota
        </h2>
        <div className="grid gap-4 sm:grid-cols-3">
          {(() => {
            const level = progress.agv;
            const price = AGV_PRICES[level + 1] ?? 0;
            const unlocked = canPurchaseAgv(progress);
            return (
              <article className="plate flex flex-col justify-between rounded-md p-5">
                <div>
                  <h3 className="font-display text-2xl font-bold">AGV</h3>
                  <p className="my-3 text-primary">{AGV_LEVELS[level]}</p>
                  <p className="mb-2 text-sm text-muted-foreground">{AGV_DETAILS[level]}</p>
                  {level < 3 && (
                    <p className="mb-4 text-xs text-muted-foreground">
                      {unlocked
                        ? `Preço: ${price} coins`
                        : `Faça 3 estrelas na Fase 1 para liberar · ${price} coins`}
                    </p>
                  )}
                </div>
                <Button
                  className="w-full"
                  disabled={level >= 3 || !unlocked || progress.coins < price}
                  onClick={() => buy("agv")}
                >
                  {level >= 3
                    ? "Frota completa · nível máximo"
                    : !unlocked
                      ? "Faça 3 estrelas na Fase 1 para liberar"
                      : `${price} coins · ${progress.coins < price ? "Bloqueado" : level === 0 ? "Comprar" : "Melhorar"}`}
                </Button>
              </article>
            );
          })()}
        </div>
      </div>
    </main>
  );
}
