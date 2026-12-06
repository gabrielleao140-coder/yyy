// Pure game types — no React, no three.js.

export type RawKind = "chapa" | "placa" | "bateria";
export type ComponentKind = "carcaca" | "placa_soldada" | "bateria";
export type ProductKind = "radio" | "lanterna" | "controle";
export type ItemKind =
  | "chapa"
  | "placa"
  | "bateria"
  | "carcaca"
  | "placa_soldada"
  | "radio"
  | "lanterna"
  | "controle"
  | "caixa"
  | "sucata";
export type LabelColor = "azul" | "laranja";
export type TransportModal = "rodoviario" | "ferroviario" | "aeroviario" | "maritimo";
export type LevelMode = "production" | "warehouse";

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Item {
  id: number;
  owner?: number;
  kind: ItemKind;
  /** For "caixa": what product is inside. */
  product?: ProductKind;
  /** For "caixa": destination label, null until labelled. */
  label?: LabelColor | null;
  /** Render position, recomputed by the sim every step. */
  pos: Vec3;
  /** Item lies on the floor (not on a tile, player or in flight). */
  onFloor: boolean;
}

export type TileKind =
  | "floor"
  | "wall"
  | "counter"
  | "conveyor"
  | "spawner"
  | "press"
  | "weld"
  | "assembly"
  | "packer"
  | "labeler"
  | "dock"
  | "trash"
  | "door"
  | "cabinet"
  | "panel";
// Cabinet and electrical panels reuse the existing interaction input.

export type MachineState = "idle" | "working" | "done" | "jammed";

export interface Tile {
  x: number;
  z: number;
  kind: TileKind;
  /** Conveyor / spawner direction. */
  dir?: { dx: number; dz: number };
  /** Labeler and dock colour. */
  color?: LabelColor;
  item: Item | null;
  /** Assembly bench second slot. */
  item2: Item | null;
  /** Machine progress in seconds. */
  progress: number;
  /** Press: seconds since done (burns at PRESS_OVERTIME). */
  overtime: number;
  state: MachineState;
  /** Conveyor item slide 0..1 across the tile. */
  slide: number;
  /** A player is operating this manual station this frame. */
  operated: boolean;
  /** Visual pulse timer (deliveries, jams). */
  pulse: number;
}

export interface Player {
  id: number;
  pos: { x: number; z: number };
  vel: { x: number; z: number };
  facing: { x: number; z: number };
  held: Item | null;
  dashT: number;
  dashCd: number;
  stunT: number;
  onOil: boolean;
  working: boolean;
  /** Tile index currently targeted for interaction, -1 if none. */
  target: number;
  moving: boolean;
  cleaning?: { x: number; z: number; startX: number; startZ: number; progress: number } | null;
}

export interface Projectile {
  item: Item;
  x: number;
  z: number;
  vx: number;
  vz: number;
  dist: number;
  owner: number;
}

export interface Order {
  id: number;
  product: ProductKind;
  color: LabelColor;
  timeLeft: number;
  total: number;
  vip: boolean;
}

export interface Forklift {
  x: number;
  z: number;
  heading: number;
  wp: number;
  dirStep: 1 | -1;
  pauseT: number;
}

export interface OilSpill {
  x: number;
  z: number;
  t: number;
  cleaner?: number;
  cleanProgress?: number;
}

export interface TerminalDispatchRequest {
  product: ProductKind;
  quantity: number;
  modal: TransportModal;
}

export interface PlayerInput {
  moveX: number;
  moveZ: number;
  pick: boolean;
  interact: boolean;
  interactPressed: boolean;
  dash: boolean;
  sprint?: boolean;
  lookX?: number;
  lookY?: number;
  lookReset?: boolean;
  yaw?: number;
  pitch?: number;
  forkUp?: boolean;
  forkDown?: boolean;
  contextPressed?: boolean;
  cameraToggle?: boolean;
  modalSelect?: TransportModal;
  terminalClose?: boolean;
  terminalDispatch?: TerminalDispatchRequest;
}

export const EMPTY_INPUT: PlayerInput = {
  moveX: 0,
  moveZ: 0,
  pick: false,
  interact: false,
  interactPressed: false,
  dash: false,
  sprint: false,
  lookX: 0,
  lookY: 0,
  lookReset: false,
  forkUp: false,
  forkDown: false,
};

export type GameEvent =
  | { type: "pickup" }
  | { type: "drop" }
  | { type: "place" }
  | { type: "throw" }
  | { type: "dash" }
  | { type: "ready"; x: number; z: number }
  | { type: "warn"; x: number; z: number }
  | { type: "jam"; x: number; z: number }
  | { type: "weld" }
  | { type: "press" }
  | { type: "deliver"; points: number; combo: number; product: ProductKind; vip: boolean }
  | { type: "wrong"; reason: string }
  | { type: "reject"; reason: string }
  | { type: "expire"; product: ProductKind }
  | { type: "order"; vip: boolean }
  | { type: "trash"; kind: ItemKind }
  | { type: "hit"; player: number }
  | { type: "door"; open: boolean }
  | { type: "oil" }
  | { type: "clean" }
  | { type: "agv" }
  | { type: "tick" }
  | { type: "start" }
  | { type: "end" }
  | { type: "transport"; modal: TransportModal }
  | { type: "logistics"; good: boolean };

export interface LevelDef {
  id: string;
  world: number;
  name: string;
  subtitle: string;
  grid: string[];
  duration: number;
  mode?: LevelMode;
  /** Score needed for 1, 2 and 3 stars. */
  stars: [number, number, number];
  products: ProductKind[];
  spawnSequence: RawKind[];
  playerSpawns: { x: number; z: number }[];
  forkliftRoute: { x: number; z: number }[];
  outages: { at: number; duration: number; x0: number; x1: number }[];
  logistics?: {
    modal: TransportModal;
    coinMultiplier: number;
    window: number;
    transfer: number;
    orderInterval: number;
    oilInterval: number;
  };
  seed: number;
}
