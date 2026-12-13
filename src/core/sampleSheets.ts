/**
 * Built-in playable Sky sheet shipped with Sky-Tune Studio (Canon in D).
 */

import canonRaw from "@/assets/canon_in_d_fingerstyle_sky_studio.json";
import { parseSkyStudioText, SheetDocument } from "./sheetParser";

export interface BuiltInSampleMeta {
  id: string;
  title: string;
  subtitle: string;
  sourceTag: string;
  keyName: string;
  bpm: number;
  noteCount: number;
  load: () => SheetDocument;
}

export function getCanonFingerstyleSheet(): SheetDocument {
  const doc = parseSkyStudioText(JSON.stringify(canonRaw), "Canon in D");
  return { ...doc, name: "卡农 Canon in D", author: "Pachelbel" };
}

export const BUILTIN_SAMPLES: BuiltInSampleMeta[] = [
  {
    id: "builtin_canon",
    title: "卡农 Canon in D",
    subtitle: "Pachelbel",
    sourceTag: "经典",
    keyName: "D",
    bpm: 72,
    noteCount: 699,
    load: getCanonFingerstyleSheet,
  },
];
