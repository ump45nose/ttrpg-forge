import { useSettings } from "../../app/settings";

const NAMES = {
  en: ["Lyra Emberfall", "Thorin Ashbeard", "Seraphine Vale", "Kael Duskwhisper", "Mira Thornwood", "Bram Ironsong", "Isolde Starfall", "Fen Quickfoot"],
  zh: ["莉拉·烬落", "索林·灰须", "瑟拉芬·谷影", "凯尔·暮语", "米拉·棘木", "布拉姆·铁歌", "伊索德·星陨", "芬·疾步"],
};

export function randomName(locale: "en" | "zh" = useSettings.getState().locale) {
  const list = NAMES[locale];
  return list[Math.floor(Math.random() * list.length)]!;
}
