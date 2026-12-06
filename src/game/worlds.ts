export interface WorldInfo {
  n: number;
  name: string;
  tagline: string;
  mechanics: string[];
  playable: boolean;
}

export const WORLDS: WorldInfo[] = [
  {
    n: 1,
    name: "Fábrica de Eletrônicos",
    tagline: "Produção, armazenagem e expedição multimodal em duas fases",
    mechanics: [
      "Esteira, prensa, solda e montagem",
      "Armazenagem FEFO/LIFO e AGV autônomo",
      "Escolha de modal (rodoviário, ferroviário, aéreo e marítimo)",
      "Entrega externa e gestão de prazo",
    ],
    playable: true,
  },
  {
    n: 2,
    name: "CD na Black Friday",
    tagline: "Separação por cores e caminhões com hora marcada",
    mechanics: [
      "Separação por código de cores",
      "Janelas rígidas de saída",
      "Paleteiras para lotes",
      "Esteiras que invertem",
    ],
    playable: false,
  },
  {
    n: 3,
    name: "Porto Marítimo",
    tagline: "Guindastes mudam o mapa no meio da fase",
    mechanics: [
      "Guindastes movem contêineres",
      "Ondas inclinam o cenário",
      "Navios com prazo",
      "Elevadores de carga",
    ],
    playable: false,
  },
  {
    n: 4,
    name: "Fábrica Orbital",
    tagline: "Gravidade reduzida e comportas de descompressão",
    mechanics: [
      "Itens flutuam em linha reta",
      "Comportas temporárias",
      "Áreas divididas por vácuo",
      "Arremesso entre módulos",
    ],
    playable: false,
  },
];
