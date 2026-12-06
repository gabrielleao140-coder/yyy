import { scaleThresholds } from "./scoring";
import type { LevelDef } from "./types";

/**
 * Mundo 1 — Fábrica de Eletrônicos, Fase 1-1 "Primeiro Turno".
 * Legend: # parede · . chão · C bancada · > v < ^ esteira · I doca de entrada
 * P prensa · S solda · M montagem · E embaladora · A/L etiquetadora azul/laranja
 * B/O doca de saída azul/laranja · X lixeira · D porta automática
 */
export const LEVEL_1: LevelDef = {
  id: "1-1",
  world: 1,
  name: "Primeiro Turno",
  subtitle: "Fábrica de Eletrônicos",
  grid: [
    "################",
    "I>>>>>C#MCMCECC#",
    "#C....RC......E#",
    "#P.....C..CC...B",
    "#C.....D.......#",
    "#P.CC..C.......#",
    "#C.....C.......O",
    "#X....QC.......#",
    "#CSCSCC#CACLCCC#",
    "################",
  ],
  duration: 300,
  stars: [102, 270, 480],
  mode: "production",
  products: ["lanterna", "radio", "controle"],
  spawnSequence: ["chapa", "placa", "bateria", "chapa", "placa", "chapa", "bateria", "placa"],
  playerSpawns: [
    { x: 3, z: 3 },
    { x: 10, z: 6 },
    { x: 5, z: 6 },
    { x: 12, z: 4 },
  ],
  forkliftRoute: [
    { x: 8.2, z: 5 },
    { x: 13.4, z: 5 },
  ],
  outages: [],
  logistics: {
    modal: "rodoviario",
    coinMultiplier: 1,
    window: 8,
    transfer: 4,
    orderInterval: 22,
    oilInterval: 28,
  },
  seed: 1337,
};

export function level1StarsFor(playerCount: number): [number, number, number] {
  return scaleThresholds(LEVEL_1.stars, playerCount);
}
