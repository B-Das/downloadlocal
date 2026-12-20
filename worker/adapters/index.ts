import type { Reference } from "../../shared/contract";
// No route has a verified source mapping. Never fetch a submitted URL.
export function routeStatus(_reference: Reference) {
  return "DISABLED" as const;
}
