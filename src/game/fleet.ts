export type FleetKey = "agv";

export const AGV_PRICES = [0, 150, 220, 320] as const;

export const AGV_SPEEDS = [0, 4.0, 5.4, 6.0] as const;
export const AGV_CAPACITIES = [0, 1, 2, 2] as const;
export const AGV_COUNT = [0, 1, 1, 2] as const;

export const AGV_LEVELS = [
  "Não adquirido",
  "Nível 1 · 1 AGV · 1 carga (4,0 m/s)",
  "Nível 2 · 1 AGV · 2 cargas (5,4 m/s)",
  "Nível 3 · 2 AGVs · 2 cargas (6,0 m/s)",
] as const;

export const AGV_DETAILS = [
  "Coleta sozinho no Recebimento e armazena no setor certo (1 carga, 4,0 m/s)",
  "Acelera para 5,4 m/s e transporta até 2 cargas por viagem",
  "Adiciona o 2º AGV autônomo (6,0 m/s) com expedição automática",
  "Frota completa autônoma equipada · escolha a rota no painel AGV",
] as const;
