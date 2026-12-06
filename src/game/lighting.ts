export type LightState = "acesa" | "piscando" | "fraca" | "apagada";
export interface LightZone {
  id: number;
  name: string;
  x: number;
  z: number;
  strikes: number;
  state: LightState;
  repair: number;
}
export const LIGHT_STATES: LightState[] = ["acesa", "piscando", "fraca", "apagada"];
export function nearestZone(zones: LightZone[], x: number, z: number): LightZone | undefined {
  let best: LightZone | undefined;
  let distance = Infinity;
  for (const zone of zones) {
    const d = (zone.x - x) ** 2 + (zone.z - z) ** 2;
    if (d < distance) {
      best = zone;
      distance = d;
    }
  }
  return best;
}
export function damageLight(zone: LightZone) {
  zone.strikes = Math.min(3, zone.strikes + 1);
  zone.state = LIGHT_STATES[zone.strikes] ?? "apagada";
  zone.repair = 0;
}
export function restoreLight(zone: LightZone, full = false) {
  zone.strikes = full ? 0 : Math.max(0, zone.strikes - 1);
  zone.state = LIGHT_STATES[zone.strikes] ?? "acesa";
  zone.repair = 0;
}
