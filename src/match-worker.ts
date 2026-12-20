import { match } from "./symbol-match.ts";
import type { Ink, MatchSettings } from "./symbol-types.ts";
self.onmessage = ({ data }: { data: { tile: Ink; needle: Ink; settings: MatchSettings } }) => {
  try {
    postMessage({ hits: match(data.needle, data.tile, data.settings) });
  } catch (e) {
    postMessage({ error: (e as Error).message });
  }
};
