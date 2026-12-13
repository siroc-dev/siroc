// Shared types + small helpers for the native beta Websites page.
// Field shapes mirror the classic web/src/pages/Sites.tsx so the exact same
// API endpoints and payloads can be reused without guessing.

export type Account = { username: string; wafEnabled?: boolean };

export type Site = {
  id: number;
  username: string;
  domain: string;
  displayName?: string;
  displayAliases?: string[];
  docRoot: string;
  phpVersion: string;
  enabled: boolean;
  aliases: string[];
  skipped?: string[];
  ssl: boolean;
  sslKind?: string;
  sslExpiry?: string;
  rewrite?: string;
  kind?: string;
  proxyPass?: string;
  appPort?: number;
  appCmd?: string;
  wafEnabled?: boolean;
  createdAt?: string;
};

export type LEConfig = {
  email: string;
  server: string;
  directory?: string;
  keyType: string;
  rsaKeySize?: number;
  eabKid?: string;
  hasEabHmac?: boolean;
  noVerify?: boolean;
  registered?: boolean;
  accountUri?: string;
  certbotInstalled?: boolean;
};

export type BackupCron = {
  id: number;
  account: string;
  enabled: boolean;
  cycle?: string;
  minute?: number;
  hour?: number;
  weekday?: number;
  monthday?: number;
};

const backupWeekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

export function accountBackupState(username: string, crons: BackupCron[]) {
  const own = crons.find((c) => c.account === username && c.enabled);
  const allOn = crons.some((c) => c.account === "*" && c.enabled);
  if (own) {
    const hour = own.hour ?? 0;
    const minute = own.minute ?? 0;
    const hm = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
    let summary = `Daily at ${hm}`;
    if (own.cycle === "hourly") summary = `Hourly at :${String(minute).padStart(2, "0")}`;
    if (own.cycle === "weekly") summary = `Weekly on ${backupWeekdays[own.weekday ?? 0] || "Sunday"} at ${hm}`;
    if (own.cycle === "monthly") summary = `Monthly on day ${own.monthday || 1} at ${hm}`;
    return { on: true, locked: false, summary };
  }
  if (allOn) return { on: true, locked: true, summary: "Included in the all-accounts schedule" };
  return { on: false, locked: false, summary: "Off for this account" };
}

export const SITE_KINDS = [
  { value: "php", label: "PHP / Apache" },
  { value: "nginx", label: "Direct nginx" },
  { value: "proxy", label: "Reverse proxy" },
  { value: "nodejs", label: "Node.js" },
  { value: "python", label: "Python" },
  { value: "go", label: "Go" },
  { value: "rust", label: "Rust" },
  { value: "docker", label: "Docker" },
];

export const APP_KINDS = new Set(["nodejs", "python", "go", "rust", "docker"]);

export function kindLabel(kind?: string) {
  return SITE_KINDS.find((k) => k.value === kind)?.label || kind || "PHP / Apache";
}

export function defaultAppCmd(kind: string) {
  switch (kind) {
    case "nodejs":
      return "node server.js";
    case "python":
      return "python3 app.py";
    case "go":
      return "go run .";
    case "rust":
      return "cargo run --release";
    case "docker":
      return "docker compose up --build --abort-on-container-exit";
    default:
      return "";
  }
}

export function siteLabel(s: { domain: string; displayName?: string }) {
  return s.displayName || s.domain;
}

export function defaultDoc(domain: string) {
  const d = (domain || "").trim().toLowerCase();
  return d ? `domains/${d}/public_html` : "";
}

export function errMsg(e: unknown) {
  return e instanceof Error ? e.message : "Request failed";
}

// Maps a stored LE config to the single <select> value used in the form.
export function leKeyValue(cfg?: LEConfig | null) {
  if (!cfg) return "ecdsa";
  if (cfg.keyType === "rsa" && cfg.rsaKeySize === 4096) return "rsa4096";
  if (cfg.keyType === "rsa") return "rsa2048";
  if (cfg.keyType === "ecdsa-p384") return "ecdsa-p384";
  return "ecdsa";
}

// Builds the body expected by PUT/POST /api/ssl/letsencrypt(/account) from the
// form fields (mirrors leBody in the classic page).
export function leBody(v: {
  email?: string;
  server: string;
  directory?: string;
  key: string;
  eabKid?: string;
  eabHmac?: string;
  noVerify?: boolean;
}): Record<string, unknown> {
  const key = v.key;
  const body: Record<string, unknown> = {
    email: v.email || "",
    server: v.server,
    directory: v.directory || "",
    keyType: key === "rsa2048" || key === "rsa4096" ? "rsa" : key,
    rsaKeySize: key === "rsa4096" ? 4096 : key === "rsa2048" ? 2048 : 0,
    eabKid: v.eabKid || "",
    noVerify: !!v.noVerify,
  };
  if (v.eabHmac && v.eabHmac !== "********") body.eabHmac = v.eabHmac;
  return body;
}
