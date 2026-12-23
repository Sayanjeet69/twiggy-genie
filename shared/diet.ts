export type RequestedDiet = "veg" | "nonveg" | "egg" | "jain";
export function dietMatches(
  d: { veg_type: string; jain_friendly: boolean },
  diet?: RequestedDiet,
) {
  return diet === "jain"
    ? d.veg_type === "veg" && d.jain_friendly
    : !diet || d.veg_type === diet;
}
