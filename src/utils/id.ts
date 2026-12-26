/** Deterministic UUID-shaped ids keep seed relationships readable and stable. */
function fnv(str: string, seed: number): string {
  let hash = seed >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export function demoId(key: string): string {
  const hex = (
    fnv(key, 2166136261) +
    fnv(key + "|a", 2246822519) +
    fnv(key + "|b", 3266489917) +
    fnv(key + "|c", 668265263)
  )
    .padEnd(32, "0")
    .slice(0, 32)
    .split("");
  hex[12] = "4";
  hex[16] = "8";
  const value = hex.join("");
  return `${value.slice(0, 8)}-${value.slice(8, 12)}-${value.slice(12, 16)}-${value.slice(16, 20)}-${value.slice(20, 32)}`;
}

export function newId(prefix = "id"): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return demoId(`${prefix}-${Date.now()}-${Math.random()}`);
}
