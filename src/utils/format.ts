import type { ISODate } from "../types/domain";

const DATE_LOCALE = "en-GB";
const TIME_ZONE = "Asia/Karachi";

export function formatDate(value: ISODate | null | undefined, fallback = "—"): string {
  if (!value) return fallback;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return fallback;
  return new Intl.DateTimeFormat(DATE_LOCALE, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    timeZone: TIME_ZONE,
  }).format(d);
}

export function formatShortDate(value: ISODate | null | undefined, fallback = "—"): string {
  if (!value) return fallback;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return fallback;
  return new Intl.DateTimeFormat(DATE_LOCALE, {
    day: "2-digit",
    month: "short",
    timeZone: TIME_ZONE,
  }).format(d);
}

export function formatTime(value: ISODate | null | undefined, fallback = "—"): string {
  if (!value) return fallback;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return fallback;
  return new Intl.DateTimeFormat(DATE_LOCALE, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: TIME_ZONE,
  }).format(d);
}

export function formatDateTime(value: ISODate | null | undefined, fallback = "—"): string {
  if (!value) return fallback;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return fallback;
  return `${formatDate(value)}, ${formatTime(value)}`;
}

/** Formats an ISO date for a datetime-local input in Asia/Karachi. */
export function toKarachiInputValue(value: ISODate | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: TIME_ZONE,
  }).formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour") === "24" ? "00" : get("hour")}:${get("minute")}`;
}

export function fromKarachiLocalInput(value: string): ISODate {
  if (!value) return new Date().toISOString();
  // Islamabad is UTC+05:00 year-round (no daylight saving).
  return new Date(`${value}:00+05:00`).toISOString();
}

export function relativeFrom(baseIso: ISODate, value: ISODate | null | undefined): string {
  if (!value) return "No record";
  const diffMs = new Date(baseIso).getTime() - new Date(value).getTime();
  if (Number.isNaN(diffMs)) return "—";
  const mins = Math.max(0, Math.round(diffMs / 60000));
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr${hrs === 1 ? "" : "s"} ago`;
  const days = Math.round(hrs / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

export function daysSince(baseIso: ISODate, value: ISODate | null | undefined): number | null {
  if (!value) return null;
  const diff = new Date(baseIso).getTime() - new Date(value).getTime();
  if (Number.isNaN(diff)) return null;
  return Math.max(0, diff / 86_400_000);
}

export function formatDays(value: number | null | undefined): string {
  if (value === null || value === undefined) return "No pickup on record";
  if (value < 1) {
    const hours = Math.max(1, Math.round(value * 24));
    return `${hours} hr${hours === 1 ? "" : "s"} ago`;
  }
  return `${value.toFixed(1)} days ago`;
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
}

export function maskLicense(value: string | null | undefined): string {
  if (!value) return "Not recorded";
  const tail = value.replace(/\s+/g, "").slice(-4);
  return `ICT-DL-••••${tail}`;
}

export function formatNumber(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return new Intl.NumberFormat("en-GB", {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  }).format(value);
}

export function maskEmail(email: string): string {
  const [name, domain] = email.split("@");
  if (!domain) return email;
  const visible = name.slice(0, 2);
  return `${visible}${"•".repeat(Math.max(3, name.length - 2))}@${domain}`;
}

export function maskPhone(phone: string | null | undefined): string {
  if (!phone) return "No phone on file";
  const digits = phone.replace(/\D/g, "");
  return `${digits.slice(0, 3)} ••• •••${digits.slice(-2)}`;
}
