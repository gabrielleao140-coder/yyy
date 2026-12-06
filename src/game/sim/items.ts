import type { ComponentKind, ItemKind, ProductKind } from "./types";

export const ITEM_LABEL: Record<ItemKind, string> = {
  chapa: "Chapa metálica",
  placa: "Placa de circuito",
  bateria: "Bateria",
  carcaca: "Carcaça",
  placa_soldada: "Placa soldada",
  radio: "Rádio",
  lanterna: "Lanterna",
  controle: "Controle remoto",
  caixa: "Caixa",
  sucata: "Sucata",
};

/** Each product is assembled from exactly two components. */
export const RECIPES: Record<ProductKind, [ComponentKind, ComponentKind]> = {
  radio: ["carcaca", "placa_soldada"],
  lanterna: ["carcaca", "bateria"],
  controle: ["placa_soldada", "bateria"],
};

export const PRODUCTS: readonly ProductKind[] = ["lanterna", "radio", "controle"];

export const PRODUCT_LABEL: Record<ProductKind, string> = {
  radio: "Rádio",
  lanterna: "Lanterna",
  controle: "Controle",
};

export const PRODUCT_COLORS: Record<ProductKind, string> = {
  lanterna: "#f2c230",
  radio: "#3d8bfd",
  controle: "#3ecf8e",
};

export const PRODUCT_COLOR_NAME: Record<ProductKind, string> = {
  lanterna: "amarelo",
  radio: "azul",
  controle: "verde",
};

export const PRODUCT_BLOCK_LETTER: Record<ProductKind, "A" | "B" | "C"> = {
  lanterna: "A",
  radio: "B",
  controle: "C",
};

export const PRODUCT_SYMBOL: Record<ProductKind, string> = {
  lanterna: "▲",
  radio: "◆",
  controle: "●",
};

export const PRODUCT_SHAPE_NAME: Record<ProductKind, string> = {
  lanterna: "feixe",
  radio: "antena",
  controle: "botões",
};

const HEAVY: ItemKind[] = ["chapa", "caixa"];
export const isHeavy = (k: ItemKind) => HEAVY.includes(k);
export const isComponent = (k: ItemKind): k is ComponentKind =>
  k === "carcaca" || k === "placa_soldada" || k === "bateria";
export const isProduct = (k: ItemKind): k is ProductKind =>
  k === "radio" || k === "lanterna" || k === "controle";

/** Product made by two components (order-independent), or null. */
export function recipeFor(a: ItemKind, b: ItemKind): ProductKind | null {
  for (const [p, [x, y]] of Object.entries(RECIPES) as [
    ProductKind,
    [ComponentKind, ComponentKind],
  ][]) {
    if ((a === x && b === y) || (a === y && b === x)) return p;
  }
  return null;
}
