export type RequestedDiet = "veg" | "nonveg" | "egg" | "jain" | "eggetarian";
export function preferenceFilter(diet: RequestedDiet | null) {
  return diet === "nonveg" ? undefined : (diet ?? undefined);
}
export function dietMatches(
  d: { veg_type: string; jain_friendly: boolean },
  diet?: RequestedDiet,
) {
  if (diet === "eggetarian")
    return d.veg_type === "veg" || d.veg_type === "egg";
  return diet === "jain"
    ? d.veg_type === "veg" && d.jain_friendly
    : !diet || d.veg_type === diet;
}
