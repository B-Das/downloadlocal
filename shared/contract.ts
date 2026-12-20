export type Reference = {
  platform: "instagram" | "facebook";
  kind: "post" | "photo" | "album" | "video" | "reel";
  id: string;
  owner?: string;
};
export type Candidate = {
  url: string;
  mime: string;
  width: number | null;
  height: number | null;
  audio: "present" | "absent" | "unknown" | "not_applicable";
  fps: number | null;
  bitrate: number | null;
  expiresAt: string | null;
};
export type Result = {
  platform: Reference["platform"];
  kind: Reference["kind"] | "carousel";
  expectedCount: number | null;
  completeness: "complete" | "partial" | "unknown";
  items: {
    id: string;
    type: "image" | "video";
    previewUrl: string | null;
    candidates: Candidate[];
  }[];
  warnings: (
    | "ITEM_LIMIT"
    | "MISSING_AUDIO"
    | "UNKNOWN_AUDIO"
    | "INCOMPLETE"
    | "LOWER_QUALITY"
  )[];
};
