import { difficultyFor } from "./sim/difficulty";

export interface Mission {
  id: string;
  name: string;
  current: number;
  target: number;
  complete: boolean;
  failed: boolean;
  reward: number;
}
export interface MissionStats {
  delivered: number;
  maxCombo: number;
  infractions: number;
  early: number;
  lightsOff: number;
  allLightsOn: boolean;
}
export function contractTarget(level: number, players: number) {
  const base2p = level === 2 ? 16 : Math.max(3, Math.round((6 + (level - 1) * 3) * 0.6)) * 2;
  return Math.max(1, Math.round(base2p * difficultyFor(players).starScale));
}
export function getMissions(s: MissionStats, level: number, players: number): Mission[] {
  const target = contractTarget(level, players);
  const safetyLimit = 1;
  return [
    {
      id: "contrato",
      name: "Contrato principal",
      current: s.delivered,
      target,
      complete: s.delivered >= target,
      failed: false,
      reward: 80 * level,
    },
    {
      id: "eficiencia",
      name: "Eficiência",
      current: Math.min(2, s.maxCombo),
      target: 2,
      complete: s.maxCombo >= 2 || s.early > 0,
      failed: false,
      reward: 40 * level,
    },
    {
      id: "seguranca",
      name: "Auditoria de segurança",
      current: Math.max(0, safetyLimit - s.infractions),
      target: safetyLimit,
      complete: s.infractions <= safetyLimit,
      failed: s.infractions > safetyLimit,
      reward: 60 * level,
    },
  ];
}
export function finalGrade(s: MissionStats, target: number): "S" | "A" | "B" | "C" {
  const points =
    Math.min(50, (s.delivered / target) * 50) +
    Math.min(20, (s.maxCombo / 2) * 20) +
    Math.max(0, 20 - s.infractions * 4) +
    (s.allLightsOn ? 10 : 0);
  return points >= 90 ? "S" : points >= 75 ? "A" : points >= 50 ? "B" : "C";
}
