// Shared world geometry: the drawing and collision system use the same bounds.
import { PRODUCT_BLOCK_LETTER, PRODUCT_COLOR_NAME, PRODUCT_COLORS, PRODUCTS } from "./items";
import type { ProductKind, TransportModal } from "./types";

export const WORLD_WIDTH = 62;
export const WORLD_HEIGHT = 34;

export const HALL = { x0: 1, x1: 42, z0: 1, z1: 28 } as const;
export const HALL_WALL = {
  west: HALL.x0 - 1,
  east: HALL.x1 + 1,
  north: HALL.z0 - 1,
  south: HALL.z1 + 1,
} as const;

export type ZoneId = "recebimento" | "bloco" | "portaPaletes" | "expedicao";
export interface ZoneRect {
  id: ZoneId;
  name: string;
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}

/** Fluxo oeste → leste dentro do HALL, separado por corredores livres (≥ 3 tiles) para empilhadeira. */
export const ZONES: Record<ZoneId, ZoneRect> = {
  recebimento: { id: "recebimento", name: "Recebimento", x0: 2, x1: 7, z0: 2, z1: 27 },
  bloco: { id: "bloco", name: "Bloco", x0: 11, x1: 22, z0: 3, z1: 14 },
  portaPaletes: { id: "portaPaletes", name: "Porta-paletes", x0: 26, x1: 41, z0: 3, z1: 14 },
  expedicao: { id: "expedicao", name: "Expedição", x0: 26, x1: 41, z0: 18, z1: 27 },
};
export const ZONE_LIST: readonly ZoneRect[] = [
  ZONES.recebimento,
  ZONES.bloco,
  ZONES.portaPaletes,
  ZONES.expedicao,
];

export const zoneCenter = (zone: ZoneRect) => ({
  x: (zone.x0 + zone.x1) / 2,
  z: (zone.z0 + zone.z1) / 2,
});

export const WAREHOUSE_COLUMNS = [
  { x: ZONES.bloco.x0 + 6, z: ZONES.expedicao.z0 + 3 },
  { x: ZONES.bloco.x0 + 6, z: ZONES.expedicao.z1 - 1 },
] as const;

const RACK_XS = [
  ZONES.portaPaletes.x0 + 2, // 28
  ZONES.portaPaletes.x0 + 5, // 31
  ZONES.portaPaletes.x0 + 8, // 34
  ZONES.portaPaletes.x0 + 11, // 37
  ZONES.portaPaletes.x0 + 14, // 40
] as const;

export const RACK_CORRIDORS: readonly {
  product: ProductKind;
  rackZ: number;
  corridorZ0: number;
  corridorZ1: number;
  color: string;
  colorName: string;
}[] = PRODUCTS.map((product, i) => {
  const rackZ = ZONES.portaPaletes.z0 + i * 4; // 3, 7, 11 -> corridors 4..6, 8..10, 12..14 (3 tiles each)
  return {
    product,
    rackZ,
    corridorZ0: rackZ + 1,
    corridorZ1: rackZ + 3,
    color: PRODUCT_COLORS[product],
    colorName: PRODUCT_COLOR_NAME[product],
  };
});

export const RACK_TILES: readonly {
  x: number;
  z: number;
  product: ProductKind;
  color: string;
  bay: number;
}[] = RACK_CORRIDORS.flatMap((c) =>
  RACK_XS.map((x, bayIdx) => ({
    x,
    z: c.rackZ,
    product: c.product,
    color: c.color,
    bay: bayIdx + 1,
  })),
);

export const BLOCK_GROUPS: readonly {
  product: ProductKind;
  letter: "A" | "B" | "C";
  color: string;
  cols: readonly [number, number];
  depths: readonly [number, number, number]; // [depth 1 front, depth 2, depth 3 back]
}[] = PRODUCTS.map((product, i) => {
  const baseX = ZONES.bloco.x0 + 0.6 + i * 4.5; // A: 11.6/12.8, B: 16.1/17.3, C: 20.6/21.8
  return {
    product,
    letter: PRODUCT_BLOCK_LETTER[product],
    color: PRODUCT_COLORS[product],
    cols: [baseX, baseX + 1.2] as const,
    depths: [ZONES.bloco.z0 + 4.4, ZONES.bloco.z0 + 3.0, ZONES.bloco.z0 + 1.6] as const, // front 7.4, mid 6.0, back 4.6
  };
});

export interface WarehouseSlotDef {
  x: number;
  z: number;
  kind: "bloco" | "portaPaletes";
  product: ProductKind;
  level: 0 | 1;
  col: number;
  depth: number;
  bay: number;
  label: string;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const WAREHOUSE_SLOT_DEFS: readonly WarehouseSlotDef[] = [
  ...BLOCK_GROUPS.flatMap((b) =>
    b.cols.flatMap((x, colIdx) =>
      b.depths.flatMap((z, depthIdx) =>
        ([0, 1] as const).map((level) => ({
          x,
          z,
          kind: "bloco" as const,
          product: b.product,
          level,
          col: colIdx + 1,
          depth: depthIdx + 1,
          bay: 0,
          label: `Bloco ${b.letter} · fundo ${depthIdx + 1} · nível ${level + 1}`,
        })),
      ),
    ),
  ),
  ...RACK_CORRIDORS.flatMap((c) =>
    RACK_XS.flatMap((x, bayIdx) =>
      ([0, 1] as const).map((level) => ({
        x,
        z: c.rackZ,
        kind: "portaPaletes" as const,
        product: c.product,
        level,
        col: 0,
        depth: 0,
        bay: bayIdx + 1,
        label: `Corredor ${cap(c.colorName)} · baia ${bayIdx + 1} · nível ${level + 1}`,
      })),
    ),
  ),
];

export const WAREHOUSE_SLOTS: readonly { x: number; z: number }[] = WAREHOUSE_SLOT_DEFS;

export const AGV_CONTROL = { x: HALL.x0, z: HALL.z1 } as const;

export const TERMINAL_POINT = { x: 32, z: 22.5 } as const;
export const TERMINAL_STAGING = {
  x: 36.5,
  z: 22.5,
  capacity: 4,
  slots: [
    { x: 36.0, z: 21.3 },
    { x: 37.4, z: 21.3 },
    { x: 36.0, z: 23.7 },
    { x: 37.4, z: 23.7 },
  ],
} as const;

export interface ModalStationDef {
  modal: TransportModal;
  x: number;
  z: number;
  label: string;
  color: string;
}

export const MODAL_STATIONS: Record<TransportModal, ModalStationDef> = {
  aeroviario: {
    modal: "aeroviario",
    x: 52,
    z: 5.5,
    label: "Pista Aérea",
    color: "#3ecf8e",
  },
  ferroviario: {
    modal: "ferroviario",
    x: 52,
    z: 12.5,
    label: "Ramal Ferroviário",
    color: "#3d8bfd",
  },
  rodoviario: {
    modal: "rodoviario",
    x: 51,
    z: 20.5,
    label: "Pista Rodoviária",
    color: "#f2c230",
  },
  maritimo: {
    modal: "maritimo",
    x: 52,
    z: 28.5,
    label: "Cais Marítimo",
    color: "#39dacf",
  },
};

/** Área externa de Modais a leste da fachada panorâmica do HALL. */
export const YARD = {
  x0: HALL_WALL.east + 1,
  x1: WORLD_WIDTH - 2,
  z0: HALL.z0,
  z1: WORLD_HEIGHT - 2,
} as const;

export const SUPPLIER_DOCK = {
  x: ZONES.recebimento.x0 + 0.8,
  z: 13,
  dockX: HALL_WALL.west - 1.5,
  zMin: 9,
  zMax: 17,
} as const;

export type AgvRouteId = 0 | 1 | 2;
export interface AgvPoint {
  x: number;
  z: number;
}
export interface AgvRouteOption {
  id: AgvRouteId;
  name: string;
  shortName: string;
  risk: "baixo" | "moderado" | "alto";
  riskLabel: string;
  speedMult: number;
  preferredSector: "bloco" | "portaPaletes";
  pickup: AgvPoint;
  trunkZ: number;
  rackSpineX: number;
  rackEntryZ: number;
  expeditionDropX: number;
  floorPath: readonly AgvPoint[];
  branches: readonly (readonly AgvPoint[])[];
}

export const AGV_ROUTE_OPTIONS: readonly [AgvRouteOption, AgvRouteOption, AgvRouteOption] = [
  {
    id: 0,
    name: "Via Bloco",
    shortName: "Bloco",
    risk: "baixo",
    riskLabel: "Curta · Risco baixo",
    speedMult: 1.0,
    preferredSector: "bloco",
    pickup: { x: 6.2, z: 11.5 },
    trunkZ: 11.5,
    rackSpineX: 26.5,
    rackEntryZ: 13.0,
    expeditionDropX: 27.0,
    floorPath: [
      { x: 3.5, z: 11.5 },
      { x: 21.2, z: 11.5 },
    ],
    branches: [
      [
        { x: 12.2, z: 11.5 },
        { x: 12.2, z: 8.6 },
      ],
      [
        { x: 16.7, z: 11.5 },
        { x: 16.7, z: 8.6 },
      ],
      [
        { x: 21.2, z: 11.5 },
        { x: 21.2, z: 8.6 },
      ],
      [
        { x: 21.2, z: 11.5 },
        { x: 22.0, z: 11.5 },
        { x: 22.0, z: 13.0 },
        { x: 27.0, z: 13.0 },
        { x: 27.0, z: 22.5 },
        { x: 36.5, z: 22.5 },
      ],
    ],
  },
  {
    id: 1,
    name: "Via Corredor 1",
    shortName: "Corredor 1",
    risk: "moderado",
    riskLabel: "Média · Risco moderado",
    speedMult: 1.08,
    preferredSector: "portaPaletes",
    pickup: { x: 6.2, z: 9.0 },
    trunkZ: 9.0,
    rackSpineX: 26.5,
    rackEntryZ: 9.0,
    expeditionDropX: 27.0,
    floorPath: [
      { x: 3.5, z: 9.0 },
      { x: 40.5, z: 9.0 },
    ],
    branches: [
      [
        { x: 26.5, z: 5.0 },
        { x: 26.5, z: 13.0 },
      ],
      [
        { x: 26.5, z: 5.0 },
        { x: 40.5, z: 5.0 },
      ],
      [
        { x: 26.5, z: 13.0 },
        { x: 40.5, z: 13.0 },
      ],
      [
        { x: 27.0, z: 13.0 },
        { x: 27.0, z: 22.5 },
        { x: 36.5, z: 22.5 },
      ],
    ],
  },
  {
    id: 2,
    name: "Via Corredor 2 (Expressa)",
    shortName: "Corredor 2",
    risk: "alto",
    riskLabel: "Rápida · Risco alto",
    speedMult: 1.25,
    preferredSector: "portaPaletes",
    pickup: { x: 6.2, z: 13.5 },
    trunkZ: 13.5,
    rackSpineX: 41.0,
    rackEntryZ: 13.0,
    expeditionDropX: 41.0,
    floorPath: [
      { x: 3.5, z: 13.5 },
      { x: 22.0, z: 13.5 },
      { x: 22.0, z: 13.0 },
      { x: 41.0, z: 13.0 },
      { x: 41.0, z: 22.5 },
      { x: 36.5, z: 22.5 },
    ],
    branches: [
      [
        { x: 41.0, z: 13.0 },
        { x: 41.0, z: 5.0 },
      ],
      [
        { x: 41.0, z: 9.0 },
        { x: 28.0, z: 9.0 },
      ],
      [
        { x: 41.0, z: 5.0 },
        { x: 28.0, z: 5.0 },
      ],
      [
        { x: 12.2, z: 13.5 },
        { x: 12.2, z: 8.6 },
      ],
      [
        { x: 16.7, z: 13.5 },
        { x: 16.7, z: 8.6 },
      ],
      [
        { x: 21.2, z: 13.5 },
        { x: 21.2, z: 8.6 },
      ],
    ],
  },
] as const;

export function clampAgvRoute(route: number): AgvRouteId {
  if (route === 1) return 1;
  if (route === 2) return 2;
  return 0;
}

export const AGV_ROUTES = [
  AGV_ROUTE_OPTIONS[0].floorPath,
  AGV_ROUTE_OPTIONS[1].floorPath,
  AGV_ROUTE_OPTIONS[2].floorPath,
] as const;

export const AISLE_AGV_ROUTES = [
  [
    { x: 9, z: 15.8 },
    { x: 41, z: 15.8 },
    { x: 41, z: 16.5 },
    { x: 9, z: 16.5 },
  ],
  [
    { x: 8.8, z: 3 },
    { x: 8.8, z: 25 },
    { x: 9.5, z: 25 },
    { x: 9.5, z: 3 },
  ],
  [
    { x: 23.8, z: 3 },
    { x: 23.8, z: 25 },
    { x: 24.5, z: 25 },
    { x: 24.5, z: 3 },
  ],
] as const;

export function warehouseGrid(): string[] {
  const rows = Array.from({ length: WORLD_HEIGHT }, () => Array<string>(WORLD_WIDTH).fill("."));
  const set = (x: number, z: number, ch: string) => {
    const r = rows[z];
    if (r) r[x] = ch;
  };
  for (let x = 0; x < WORLD_WIDTH; x++) {
    set(x, 0, "#");
    set(x, WORLD_HEIGHT - 1, "#");
  }
  for (let z = 0; z < WORLD_HEIGHT; z++) {
    set(0, z, "#");
    set(WORLD_WIDTH - 1, z, "#");
  }
  for (let x = HALL_WALL.west; x <= HALL_WALL.east; x++) set(x, HALL_WALL.south, "#");
  // Parede leste inteira fechada na colisão (visualmente guarda-corpo + vidro panorâmico).
  for (let z = HALL.z0; z <= HALL.z1; z++) set(HALL_WALL.east, z, "#");
  for (const col of WAREHOUSE_COLUMNS) set(col.x, col.z, "#");
  for (const rack of RACK_TILES) set(rack.x, rack.z, "C");
  set(HALL.x0, HALL.z0, "Q");
  set(HALL.x1, HALL.z0, "R");
  set(AGV_CONTROL.x, AGV_CONTROL.z, "C");
  return rows.map((r) => r.join(""));
}

export const interactionKey = (player: number) =>
  player === 0 ? "E" : player === 1 ? "ENTER" : "X";
export const pickKey = (player: number) => (player === 0 ? "Espaço" : player === 1 ? "K" : "A");
