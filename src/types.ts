export type Lang = "en" | "hi";
export interface Analysis {
  is_road_surface: boolean; photo_quality: string; what_is_seen: string; category: string; is_real_pothole: boolean;
  confidence: number; surface_condition: string; water_present: boolean; mud_present: boolean;
  polythene_or_plastic_present: boolean; garbage_present: boolean; road_type: string; whole_road_damaged: boolean;
  estimated_length_cm: number | null; estimated_width_cm: number | null; estimated_depth_cm: number | null;
  shape: string | null; severity: string; reason_en: string; reason_hi: string; model_used: string;
}
export interface PendingItem {
  id: string; ts: number; lat: number | null; lng: number | null; l: number; w: number; d: number; litres: number;
  severity: string; whole: boolean; thumb: string; status: "pending" | "verified"; merges: number; reason_en: string; reason_hi: string; lastMergeTs?: number;
}
export interface AlertItem {
  id: string; ts: number; pendingId: string; lat: number | null; lng: number | null; l: number; w: number; d: number;
  severity: string; reason_en: string; reason_hi: string; thumb: string; status: "open" | "escalated"; escalatedTs?: number;
}
export type Verdict = "real" | "ignored" | "notroad" | "smooth" | "unclear";
export function verdictOf(a: Analysis): Verdict {
  if (!a.is_road_surface || a.category === "not_a_road") return "notroad";
  if (a.photo_quality === "unclear") return "unclear";
  if (a.is_real_pothole && (a.category === "pothole" || a.category === "waterlogged_pothole")) return "real";
  if (a.category === "smooth_road") return "smooth";
  return "ignored";
}
export function litresOf(l: number | null, w: number | null, d: number | null): number | null {
  if (l == null || w == null || d == null || !isFinite(l) || !isFinite(w) || !isFinite(d)) return null;
  return Math.round(((l * w * d) / 1000) * 1.2 * 10) / 10;
}
