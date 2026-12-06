// Feel and timing constants (2-player reference baseline scaled via difficultyFor). Times in seconds, distances in tiles.
export const T = {
  PLAYER_SPEED: 4.4,
  HEAVY_FACTOR: 0.62,
  ACCEL: 18,
  OIL_ACCEL: 1.4,
  PLAYER_RADIUS: 0.32,
  DASH_SPEED: 11,
  DASH_TIME: 0.16,
  DASH_COOLDOWN: 0.55,
  SPRINT_MULT: 1.5,
  SPRINT_DURATION: 3,
  SPRINT_RECHARGE: 4,
  SPRINT_RECOVER: 0.25,
  AISLE_AGV_HIT_RADIUS: 0.72,
  SPRINT_AGV_HIT_RADIUS: 1.15,
  THROW_SPEED: 9,
  THROW_RANGE: 5.5,
  CATCH_RADIUS: 0.6,

  PRESS_TIME: 4,
  PRESS_OVERTIME: 6,
  PRESS_WARN: 3,
  WELD_TIME: 3,
  ASSEMBLY_TIME: 2.5,
  PACK_TIME: 2,
  LABEL_TIME: 1.5,

  CONVEYOR_SPEED: 1.1,
  SPAWN_INTERVAL: 2.6,
  KANBAN_WIP_LIMIT: 6,
  KANBAN_STARVE_INTERVAL: 1.8,

  DOOR_OPEN: 5,
  DOOR_CLOSED: 2.5,

  FORKLIFT_SPEED: 2.2,
  FORKLIFT_PAUSE: 1.2,
  FORKLIFT_HIT_RADIUS: 0.85,
  STUN_TIME: 0.9,
  KNOCKBACK: 7,

  ORDER_TIME: 80,
  VIP_TIME: 42,
  ORDER_INTERVAL: 22,
  MAX_ORDERS: 4,
  VIP_EVERY: 4,
  INITIAL_ORDERS: 2,

  OIL_FIRST: 35,
  OIL_INTERVAL: 28,
  OIL_MAX: 3,

  PANEL_REPAIR_TIME: 2,

  COUNTDOWN: 3,
} as const;

/** Height at which items rest on each tile kind. */
export const ITEM_Y: Record<string, number> = {
  counter: 0.92,
  conveyor: 0.52,
  press: 0.92,
  weld: 0.92,
  assembly: 0.92,
  packer: 0.92,
  labeler: 0.6,
  dock: 0.1,
  trash: 0.9,
  spawner: 0.52,
};
