// Canvas textures for dominant surfaces, signs and labels. Client-only.
import * as THREE from "three";
import { PRODUCT_BLOCK_LETTER, PRODUCT_COLORS, PRODUCT_LABEL, PRODUCT_SYMBOL } from "../sim/items";
import type { ItemKind, LabelColor, ProductKind } from "../sim/types";
import { DOCK_COLORS } from "./runtime";

const cache = new Map<string, THREE.Texture>();

function canvas(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!] as const;
}

function finish(key: string, c: HTMLCanvasElement, repeat?: [number, number]) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  cache.set(key, t);
  return t;
}

function noise(ctx: CanvasRenderingContext2D, w: number, h: number, amount: number, seed = 1) {
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const img = ctx.getImageData(0, 0, w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rnd() - 0.5) * amount;
    img.data[i] = img.data[i]! + n;
    img.data[i + 1] = img.data[i + 1]! + n;
    img.data[i + 2] = img.data[i + 2]! + n;
  }
  ctx.putImageData(img, 0, 0);
}

const DISPLAY = '900 {S}px "Big Shoulders Display", Impact, "Arial Black", sans-serif';
const font = (s: number) => DISPLAY.replace("{S}", String(s));

export function floorTexture(grid: string[]): THREE.Texture {
  const key = "floor:" + grid.join("");
  if (cache.has(key)) return cache.get(key)!;
  const P = 48;
  const k = P / 64;
  const w = grid[0]!.length;
  const h = grid.length;
  const [c, ctx] = canvas(w * P, h * P);
  ctx.fillStyle = "#767c80";
  ctx.fillRect(0, 0, w * P, h * P);
  // Zone tints: receiving (left) warmer, assembly (right) cooler.
  const div = grid[1]!.indexOf("#", 1);
  ctx.fillStyle = "rgba(190,160,110,0.18)";
  ctx.fillRect(0, 0, div * P, h * P);
  ctx.fillStyle = "rgba(90,140,170,0.14)";
  ctx.fillRect(div * P, 0, (w - div) * P, h * P);
  noise(ctx, w * P, h * P, 26, 7);
  // Stains
  let s = 3;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = `rgba(40,35,30,${0.03 + rnd() * 0.05})`;
    ctx.beginPath();
    ctx.ellipse(
      rnd() * w * P,
      rnd() * h * P,
      (10 + rnd() * 40) * k,
      (6 + rnd() * 25) * k,
      rnd() * 3,
      0,
      Math.PI * 2,
    );
    ctx.fill();
  }
  // Tile seams
  ctx.strokeStyle = "rgba(30,34,38,0.35)";
  ctx.lineWidth = 2 * k;
  for (let x = 0; x <= w; x++) {
    ctx.beginPath();
    ctx.moveTo(x * P, 0);
    ctx.lineTo(x * P, h * P);
    ctx.stroke();
  }
  for (let z = 0; z <= h; z++) {
    ctx.beginPath();
    ctx.moveTo(0, z * P);
    ctx.lineTo(w * P, z * P);
    ctx.stroke();
  }
  // Hazard stripes in front of docks and the door
  const step = 12 * k;
  const stripe = (x: number, z: number, vertical: boolean) => {
    ctx.save();
    ctx.beginPath();
    if (vertical) ctx.rect(x * P + P * 0.78, z * P, P * 0.22, P);
    else ctx.rect(x * P, z * P + P * 0.78, P, P * 0.22);
    ctx.clip();
    for (let i = -4; i < 8; i++) {
      ctx.fillStyle = i % 2 ? "#1d1f22" : "#f2c230";
      ctx.beginPath();
      const ox = x * P + i * step;
      ctx.moveTo(ox, z * P + P);
      ctx.lineTo(ox + step, z * P + P);
      ctx.lineTo(ox + step + P, z * P);
      ctx.lineTo(ox + P, z * P);
      ctx.fill();
    }
    ctx.restore();
  };
  for (let z = 0; z < h; z++) {
    for (let x = 0; x < w; x++) {
      const ch = grid[z]![x];
      if ((ch === "B" || ch === "O") && x > 0) stripe(x - 1, z, true);
    }
  }
  // Forklift lane markings (row 5, right hall)
  ctx.strokeStyle = "rgba(242,194,48,0.85)";
  ctx.lineWidth = 4 * k;
  ctx.setLineDash([18 * k, 12 * k]);
  for (const zz of [4.55, 5.45]) {
    ctx.beginPath();
    ctx.moveTo((div + 0.5) * P, (zz + 0.5) * P);
    ctx.lineTo((w - 1.5) * P, (zz + 0.5) * P);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  // Zone stencils
  ctx.fillStyle = "rgba(255,255,255,0.13)";
  ctx.font = font(Math.round(30 * k));
  ctx.textAlign = "center";
  ctx.fillText("RECEBIMENTO", (div / 2 + 0.5) * P, 6.85 * P);
  ctx.fillText("MONTAGEM · EXPEDIÇÃO", ((div + w) / 2) * P, 7.85 * P);
  return finish(key, c);
}

export function concreteTexture(): THREE.Texture {
  const key = "asphalt";
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = canvas(256, 256);
  ctx.fillStyle = "#3b3f42";
  ctx.fillRect(0, 0, 256, 256);
  noise(ctx, 256, 256, 30, 11);
  return finish(key, c, [12, 12]);
}

export function wallTexture(): THREE.Texture {
  const key = "wall";
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = canvas(128, 128);
  ctx.fillStyle = "#5d6f78";
  ctx.fillRect(0, 0, 128, 128);
  noise(ctx, 128, 128, 14, 5);
  ctx.fillStyle = "rgba(0,0,0,0.22)";
  for (let x = 0; x < 128; x += 32) ctx.fillRect(x, 0, 3, 128);
  ctx.fillStyle = "rgba(255,255,255,0.08)";
  for (let x = 4; x < 128; x += 32) ctx.fillRect(x, 0, 2, 128);
  // hazard base band
  for (let i = -2; i < 12; i++) {
    ctx.fillStyle = i % 2 ? "#202326" : "#e9b92c";
    ctx.beginPath();
    ctx.moveTo(i * 14, 128);
    ctx.lineTo(i * 14 + 14, 128);
    ctx.lineTo(i * 14 + 30, 108);
    ctx.lineTo(i * 14 + 16, 108);
    ctx.fill();
  }
  return finish(key, c, [1, 1]);
}

export function counterTopTexture(): THREE.Texture {
  const key = "countertop";
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = canvas(128, 128);
  const g = ctx.createLinearGradient(0, 0, 128, 128);
  g.addColorStop(0, "#8e979d");
  g.addColorStop(1, "#727c83");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  // brushed lines
  for (let y = 0; y < 128; y += 2) {
    ctx.fillStyle = `rgba(255,255,255,${Math.random() * 0.06})`;
    ctx.fillRect(0, y, 128, 1);
  }
  ctx.strokeStyle = "rgba(40,45,50,0.55)";
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 122, 122);
  ctx.fillStyle = "rgba(40,45,50,0.6)";
  for (const [x, y] of [
    [12, 12],
    [116, 12],
    [12, 116],
    [116, 116],
  ] as const) {
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  return finish(key, c);
}

export function hazardTexture(): THREE.Texture {
  const key = "hazard";
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = canvas(128, 128);
  for (let i = -8; i < 16; i++) {
    ctx.fillStyle = i % 2 ? "#1f2124" : "#f2c230";
    ctx.beginPath();
    ctx.moveTo(i * 16, 128);
    ctx.lineTo(i * 16 + 16, 128);
    ctx.lineTo(i * 16 + 144, 0);
    ctx.lineTo(i * 16 + 128, 0);
    ctx.fill();
  }
  return finish(key, c);
}

export function signTexture(text: string, bg: string, fg = "#ffffff"): THREE.Texture {
  const key = `sign:${text}:${bg}:${fg}`;
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = canvas(512, 160);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 160);
  ctx.strokeStyle = "rgba(0,0,0,0.35)";
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, 502, 150);
  ctx.fillStyle = fg;
  ctx.font = font(text.length > 18 ? 52 : text.length > 12 ? 66 : 92);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 256, 86, 480);
  return finish(key, c);
}

export function eventArrowTexture(label: string, color: string): THREE.Texture | null {
  if (typeof document === "undefined") return null;
  const key = `eventArrow:${label}:${color}`;
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = canvas(320, 72);
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.fillStyle = "rgba(17, 21, 26, 0.92)";
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;

  const r = 10;
  const x = 6;
  const y = 6;
  const w = c.width - 12;
  const h = c.height - 12;
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = color;
  ctx.font = "800 22px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label.toUpperCase(), c.width / 2, c.height / 2 + 1, w - 18);

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  cache.set(key, t);
  return t;
}

export function fefoBadgeTexture(storedOnce: boolean): THREE.Texture {
  const key = storedOnce ? "fefo:expedir" : "fefo:armazenar";
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = canvas(360, 96);
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.fillStyle = "rgba(12, 24, 34, 0.94)";
  ctx.beginPath();
  ctx.roundRect(6, 6, c.width - 12, c.height - 12, 16);
  ctx.fill();
  ctx.strokeStyle = "#38bdf8";
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.fillStyle = "#38bdf8";
  ctx.font = '900 32px "Inter", system-ui, sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(
    storedOnce ? "1º FEFO · EXPEDIR" : "1º FEFO · ARMAZENAR",
    c.width / 2,
    c.height / 2 + 2,
    c.width - 28,
  );
  return finish(key, c);
}

export function vehiclePromptTexture(tone: string, text: string): THREE.Texture {
  const key = `vehiclePrompt:${tone}:${text}`;
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = canvas(640, 112);
  const bg =
    tone === "warn"
      ? "rgba(38, 16, 20, 0.92)"
      : tone === "ready"
        ? "rgba(14, 34, 28, 0.92)"
        : "rgba(22, 28, 34, 0.9)";
  const border = tone === "warn" ? "#ef4444" : tone === "ready" ? "#3ecf8e" : "#f2c230";
  const fg = tone === "warn" ? "#fecaca" : tone === "ready" ? "#a7f3d0" : "#f8fafc";

  ctx.clearRect(0, 0, c.width, c.height);
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(10, 10, c.width - 20, c.height - 20, 20);
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.lineWidth = 6;
  ctx.stroke();

  ctx.fillStyle = fg;
  ctx.font =
    text.length > 34
      ? '800 30px "Inter", system-ui, sans-serif'
      : '800 34px "Inter", system-ui, sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, c.width / 2, c.height / 2 + 2, c.width - 52);
  return finish(key, c);
}

export function terminalBadgeTexture(accent: string, label: string): THREE.Texture {
  const key = `terminalBadge:${accent}:${label}`;
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = canvas(560, 128);
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.fillStyle = "rgba(18, 26, 32, 0.94)";
  ctx.beginPath();
  ctx.roundRect(8, 8, c.width - 16, c.height - 16, 16);
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.font = '800 28px "Inter", system-ui, sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, c.width / 2, c.height / 2 + 2, c.width - 32);
  return finish(key, c);
}

export function agvControlTexture(accent: string, label: string): THREE.Texture {
  const key = `agvControl:${accent}:${label}`;
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = canvas(512, 128);
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.fillStyle = "rgba(22, 30, 34, 0.92)";
  ctx.beginPath();
  ctx.roundRect(8, 8, c.width - 16, c.height - 16, 16);
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 6;
  ctx.stroke();
  ctx.fillStyle = accent;
  ctx.font = '700 28px "Inter", system-ui, sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label, c.width / 2, c.height / 2 + 2, c.width - 32);
  return finish(key, c);
}

const PRODUCT_TEXT: Record<ProductKind, string> = {
  radio: "RÁDIO",
  lanterna: "LANTERNA",
  controle: "CONTROLE",
};

export function boxLabelTexture(
  product: ProductKind | undefined,
  label: LabelColor | null | undefined,
): THREE.Texture {
  const key = `box:${product}:${label}`;
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = canvas(128, 128);
  ctx.fillStyle = "#f4f1ea";
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = label ? DOCK_COLORS[label] : "#b9b4aa";
  ctx.fillRect(0, 0, 128, 44);
  ctx.fillStyle = label ? "#ffffff" : "#5c574e";
  ctx.font = font(34);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(label ? label.toUpperCase() : "SEM ETIQUETA", 64, 24, 120);
  ctx.fillStyle = "#24282c";
  ctx.font = font(30);
  ctx.fillText(product ? PRODUCT_TEXT[product] : "", 64, 84, 120);
  // barcode
  for (let x = 14; x < 114; x += 4) {
    ctx.fillRect(x, 104, (x * 7) % 3 === 0 ? 3 : 1, 16);
  }
  return finish(key, c);
}

export function palletSideTexture(product: ProductKind): THREE.Texture {
  const key = `palletSide:${product}`;
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = canvas(256, 160);
  const prodBg = PRODUCT_COLORS[product];
  const prodFg = product === "radio" ? "#ffffff" : "#11161b";
  const letter = PRODUCT_BLOCK_LETTER[product];

  // Top product band (color + letter + symbol + name)
  ctx.fillStyle = prodBg;
  ctx.fillRect(0, 0, 256, 104);
  ctx.fillStyle = "#11161b";
  ctx.fillRect(0, 100, 256, 6);

  // Left letter badge box
  ctx.fillStyle = "rgba(17, 22, 27, 0.88)";
  ctx.fillRect(8, 10, 76, 82);
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 3;
  ctx.strokeRect(8, 10, 76, 82);
  ctx.fillStyle = prodBg;
  ctx.font = font(64);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(letter, 46, 54);

  // Symbol + Product name
  ctx.fillStyle = prodFg;
  ctx.font = font(34);
  ctx.textAlign = "left";
  ctx.fillText(PRODUCT_SYMBOL[product], 96, 36);
  ctx.font = font(36);
  ctx.fillText(PRODUCT_LABEL[product].toUpperCase(), 96, 76, 150);

  // Bottom sector band
  ctx.fillStyle = "#1b2429";
  ctx.fillRect(0, 106, 256, 54);
  ctx.fillStyle = prodBg;
  ctx.font = font(32);
  ctx.textAlign = "center";
  ctx.fillText(`SETOR ${letter} · ESTOQUE`, 128, 134, 240);

  ctx.strokeStyle = "#11161b";
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 250, 154);
  return finish(key, c);
}

export function floorBadgeTexture(letter: string, subtitle: string, bg: string): THREE.Texture {
  const key = `floorBadge:${letter}:${subtitle}:${bg}`;
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = canvas(256, 256);
  ctx.clearRect(0, 0, 256, 256);
  ctx.fillStyle = "rgba(16, 22, 26, 0.84)";
  ctx.beginPath();
  ctx.roundRect(12, 12, 232, 232, 28);
  ctx.fill();
  ctx.strokeStyle = bg;
  ctx.lineWidth = 14;
  ctx.stroke();

  ctx.fillStyle = bg;
  ctx.font = font(142);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(letter, 128, 108, 200);

  ctx.fillStyle = "#f8fafc";
  ctx.font = font(34);
  ctx.fillText(subtitle, 128, 206, 210);
  return finish(key, c);
}

export function iconTexture(kind: "warn" | "jam"): THREE.Texture {
  const key = "icon:" + kind;
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = canvas(128, 128);
  ctx.fillStyle = kind === "warn" ? "#f2c230" : "#e5483b";
  ctx.beginPath();
  ctx.moveTo(64, 8);
  ctx.lineTo(122, 116);
  ctx.lineTo(6, 116);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = "#1d1f22";
  ctx.stroke();
  ctx.fillStyle = "#1d1f22";
  ctx.font = font(82);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("!", 64, 76);
  return finish(key, c);
}

const KANBAN_MISSING_META: Record<ItemKind, { short: string; badge: string; accent: string }> = {
  chapa: { short: "CHAPA", badge: "CH", accent: "#60a5fa" },
  placa: { short: "PLACA", badge: "PL", accent: "#34d399" },
  bateria: { short: "BATERIA", badge: "BT", accent: "#fbbf24" },
  carcaca: { short: "CARCAÇA", badge: "CA", accent: "#f97316" },
  placa_soldada: { short: "SOLDA", badge: "PS", accent: "#38bdf8" },
  radio: { short: "RÁDIO", badge: "RD", accent: "#3d8bfd" },
  lanterna: { short: "LANTERNA", badge: "LN", accent: "#f2c230" },
  controle: { short: "CONTROLE", badge: "CT", accent: "#3ecf8e" },
  caixa: { short: "CAIXA", badge: "CX", accent: "#cbd5e1" },
  sucata: { short: "SUCATA", badge: "SC", accent: "#f87171" },
};

export function kanbanMissingTexture(kind: ItemKind): THREE.Texture {
  const key = `kanbanMissing:${kind}`;
  if (cache.has(key)) return cache.get(key)!;
  const meta = KANBAN_MISSING_META[kind];
  const [c, ctx] = canvas(256, 112);

  // Dark slate sign with high-contrast red/amber border
  ctx.fillStyle = "rgba(18, 22, 26, 0.96)";
  ctx.beginPath();
  ctx.roundRect(4, 4, 248, 104, 16);
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = "#ef4444";
  ctx.stroke();

  // Left icon emblem representing the missing item
  ctx.fillStyle = meta.accent;
  ctx.beginPath();
  ctx.roundRect(14, 14, 72, 84, 12);
  ctx.fill();

  ctx.fillStyle = "#11161b";
  ctx.strokeStyle = "#11161b";
  ctx.lineWidth = 4;
  if (kind === "chapa" || kind === "carcaca") {
    // Metal sheet / casing silhouette
    ctx.fillRect(26, 30, 48, 34);
    if (kind === "carcaca") {
      ctx.fillStyle = meta.accent;
      ctx.fillRect(36, 38, 28, 18);
    }
  } else if (kind === "placa" || kind === "placa_soldada") {
    // Circuit board traces
    ctx.fillRect(28, 26, 44, 46);
    ctx.fillStyle = meta.accent;
    ctx.fillRect(34, 34, 12, 12);
    ctx.fillRect(52, 46, 12, 12);
  } else if (kind === "bateria") {
    // Battery cell + terminal
    ctx.fillRect(42, 22, 16, 8);
    ctx.fillRect(30, 30, 40, 48);
    ctx.fillStyle = meta.accent;
    ctx.fillRect(38, 42, 24, 6);
    ctx.fillRect(47, 33, 6, 24);
  } else {
    ctx.font = font(42);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(meta.badge, 50, 56);
  }

  // Missing header + item name
  ctx.fillStyle = "#fca5a5";
  ctx.font = font(26);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("! FALTA", 98, 34, 146);

  ctx.fillStyle = "#ffffff";
  ctx.font = font(meta.short.length > 7 ? 34 : 40);
  ctx.fillText(meta.short, 98, 74, 146);

  return finish(key, c);
}

export function oilTexture(): THREE.Texture {
  const key = "oil";
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = canvas(128, 128);
  const g = ctx.createRadialGradient(60, 62, 4, 64, 64, 60);
  g.addColorStop(0, "rgba(20,18,30,0.95)");
  g.addColorStop(0.6, "rgba(28,24,40,0.85)");
  g.addColorStop(1, "rgba(28,24,40,0)");
  ctx.fillStyle = g;
  ctx.beginPath();
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const r = 46 + Math.sin(i * 2.3) * 9 + Math.cos(i * 1.7) * 6;
    const x = 64 + Math.cos(a) * r;
    const y = 64 + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.fill();
  // rainbow sheen
  const sh = ctx.createLinearGradient(30, 30, 100, 100);
  sh.addColorStop(0, "rgba(90,200,255,0.25)");
  sh.addColorStop(0.5, "rgba(255,120,220,0.18)");
  sh.addColorStop(1, "rgba(255,230,90,0.2)");
  ctx.fillStyle = sh;
  ctx.beginPath();
  ctx.ellipse(56, 54, 22, 12, 0.6, 0, Math.PI * 2);
  ctx.fill();
  return finish(key, c);
}

export function targetTexture(): THREE.Texture {
  const key = "target";
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = canvas(128, 128);
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 10;
  const L = 34;
  for (const [x, y, dx, dy] of [
    [6, 6, 1, 1],
    [122, 6, -1, 1],
    [6, 122, 1, -1],
    [122, 122, -1, -1],
  ] as const) {
    ctx.beginPath();
    ctx.moveTo(x, y + dy * L);
    ctx.lineTo(x, y);
    ctx.lineTo(x + dx * L, y);
    ctx.stroke();
  }
  return finish(key, c);
}

/**
 * Linear (non-colour) grain: scuffs + speckle. Used as roughnessMap/bumpMap so
 * floors, walls and cabinets catch light unevenly instead of reading as flat paint.
 */
export function grainTexture(repeat: [number, number] = [1, 1]): THREE.Texture {
  const key = `grain:${repeat[0]}x${repeat[1]}`;
  if (cache.has(key)) return cache.get(key)!;
  const [c, ctx] = canvas(256, 256);
  ctx.fillStyle = "rgb(200,200,200)";
  ctx.fillRect(0, 0, 256, 256);
  let s = 7;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  // soft scuffs / worn patches (darker = glossier where boots and wheels polish it)
  for (let i = 0; i < 26; i++) {
    const x = rnd() * 256;
    const y = rnd() * 256;
    const r = 10 + rnd() * 38;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const v = rnd() < 0.6 ? 150 : 235;
    g.addColorStop(0, `rgba(${v},${v},${v},0.28)`);
    g.addColorStop(1, `rgba(${v},${v},${v},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  // thin scratches
  ctx.lineWidth = 1;
  for (let i = 0; i < 40; i++) {
    const x = rnd() * 256;
    const y = rnd() * 256;
    const a = rnd() * Math.PI;
    const l = 8 + rnd() * 30;
    ctx.strokeStyle = `rgba(120,120,120,${0.25 + rnd() * 0.3})`;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    ctx.stroke();
  }
  noise(ctx, 256, 256, 40, 23);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat[0], repeat[1]);
  cache.set(key, t);
  return t;
}
