import type { TileKind } from "./sim/types";

export type EpiSlot = "luvas" | "mascara" | "botas";
export type Equipment = Record<EpiSlot, number>;
export const EPI_SLOTS: EpiSlot[] = ["luvas", "mascara", "botas"];
export const EPI_LABELS: Record<EpiSlot, string> = {
  luvas: "Luvas",
  mascara: "Máscara de solda",
  botas: "Botas",
};
export const EPI_LEVELS = ["Sem EPI", "Equipado"];
export const EPI_SPEED = [1, 1.3];

export const MODULE_PRICES = {
  turbo: [0, 120, 240, 360],
  bateria: [0, 100, 200, 300],
  drone: [0, 160, 320, 480],
  kanban: [0, 110, 220, 330],
} as const;

export const TURBO_BELT_MULT = [1, 1.25, 1.5, 1.75] as const;
export const BATERIA_WORK_MULT = [1, 1.15, 1.3, 1.45] as const;
export const BATERIA_PANEL_TIME = [2, 1.6, 1.2, 0.8] as const;
export const DRONE_HEAVY_FACTOR = [0.62, 0.75, 0.88, 1] as const;
export const DRONE_TRANSFER_REDUCTION = [0, 1, 2, 3] as const;

export const MODULES = {
  turbo: {
    name: "Esteira Turbo",
    price: 120,
    prices: MODULE_PRICES.turbo,
    detail: "Esteira e entrada de peças: +25% / +50% / +75%",
    levels: [
      "Base (100% da velocidade)",
      "Esteira e entrada +25%",
      "Esteira e entrada +50%",
      "Esteira e entrada +75%",
    ],
  },
  bateria: {
    name: "Bateria Reserva",
    price: 100,
    prices: MODULE_PRICES.bateria,
    detail: "Estações +15% / +30% / +45%, quadro −0,4 s e apagão −1 s por nível",
    levels: [
      "Base (estações 100%, quadro 2,0 s)",
      "Estações +15% · quadro 1,6 s · apagão −1 s",
      "Estações +30% · quadro 1,2 s · apagão −2 s",
      "Estações +45% · quadro 0,8 s · apagão −3 s",
    ],
  },
  drone: {
    name: "Drone de Transferência",
    price: 160,
    prices: MODULE_PRICES.drone,
    detail: "Carga pesada 75% / 88% / 100% e embarque −1 s / −2 s / −3 s",
    levels: [
      "Base (carga pesada 62%, embarque 4,0 s)",
      "Carga pesada 75% · embarque 3,0 s (−1 s)",
      "Carga pesada 88% · embarque 2,0 s (−2 s)",
      "Carga pesada 100% · embarque 1,0 s (−3 s)",
    ],
  },
  kanban: {
    name: "Kanban (produção puxada)",
    price: 110,
    prices: MODULE_PRICES.kanban,
    detail: "Demanda real + VIP · limite de WIP 6 · falta 1,8 s",
    levels: [
      "Base (sequência fixa a cada 2,6 s, sem limite)",
      "Demanda real + VIP · desconta itens na linha",
      "Limite de WIP 6 · pausa gerador com linha cheia",
      "Sinal de falta · intervalo 1,8 s (−0,8 s) com estação vazia",
    ],
  },
};
export type ModuleKey = keyof typeof MODULES;
export type Modules = Record<ModuleKey, number>;
export function requiredEpi(kind: TileKind): EpiSlot | undefined {
  return kind === "press"
    ? "luvas"
    : kind === "weld"
      ? "mascara"
      : kind === "assembly"
        ? "botas"
        : undefined;
}
export function emptyEquipment(): Equipment {
  return { luvas: 0, mascara: 0, botas: 0 };
}
export function fullEquipment(): Equipment {
  return { luvas: 1, mascara: 1, botas: 1 };
}
