// Pixel masks are row-major ink strength, 0 white and 255 black.
// Origin at top left, clockwise angles. width/height are axis-aligned.
export type Ink = { width: number; height: number; pixels: Uint8Array };
export type MatchSettings = { threshold: number; angles: number[]; scales: number[] };
export type Region = { x: number; y: number; width: number; height: number };
export type Match = Region & { score: number; angle: number; scale: number }; // score and threshold 0..1
// The viewport uses upright paper points and stable string keys.
export type Marker = Region & { id: string; state: "pending" | "accepted" | "rejected" | "counted" };
export type SearchViewEvents = {
  select: (region: Region) => void;
  navigate: (delta: number) => void;
  pick: (id: string) => void;
  status: (message: string, error?: boolean) => void;
  zoom: (percent: number) => void;
};
