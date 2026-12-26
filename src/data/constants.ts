/** Fixed demo clock keeps seeded history coherent for screenshots and walkthroughs. */
export const DEMO_NOW_ISO = "2026-12-26T09:40:00+05:00";
export const DEMO_DATE = "2026-12-26";
export const DEMO_MONTH_START_ISO = "2026-12-01T00:00:00+05:00";
export const DEMO_SCHEMA_VERSION = 4;
export const DEMO_STORAGE_KEY = "swiftsort-demo-state-v4";

/** Container reference capacities from the CDA officer interview (not truck payloads). */
export const CONTAINER_REFERENCE_CAPACITY = {
  skip: { value: 8, unit: "m3" as const, label: "8 m³" },
  trolley: { value: 1.1, unit: "m3" as const, label: "1.1 m³" },
  wheel_bin: { value: 240, unit: "litre" as const, label: "240 L" },
};

export const DEMO_DISCLOSURE =
  "Demo environment — sample data only. No real CDA account, GPS feed, CCTV, sensor, WhatsApp or Pakistan Citizen Portal connection.";
