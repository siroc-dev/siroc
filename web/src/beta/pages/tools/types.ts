// Shared types + helpers for the Beta Tools page.
// Endpoints and payload shapes are copied verbatim from the Classic Tools.tsx
// and its embedded components so behaviour matches exactly.

export function errMsg(e: unknown) {
  return e instanceof Error ? e.message : "Request failed";
}

// ---- /api/sysops (GET + POST action) ----
export type SysMount = {
  device: string;
  mountPoint: string;
  fsType: string;
  size?: string;
  used?: string;
  avail?: string;
  usePct?: string;
};

export type DiskFilesystem = { value: string; label: string; detail: string };

export type Fail2banBan = {
  ip: string;
  jail: string;
  asn?: string;
  asOrg?: string;
  country?: string;
  city?: string;
  location?: string;
};

export type Fail2banJail = { name: string; banned?: string[]; failed?: number; total?: number };

export type Fail2ban = {
  installed: boolean;
  active: boolean;
  jails?: Fail2banJail[];
  bans?: Fail2banBan[];
  whitelist?: string[];
  message?: string;
};

export type SysStatus = {
  hostname: string;
  time: string;
  timezone: string;
  ntp: boolean;
  timezones?: string[];
  dns?: string[];
  search?: string;
  swap?: { totalMB: number; usedMB: number; file?: string };
  mounts?: SysMount[];
  fail2ban?: Fail2ban;
  diskFilesystems?: DiskFilesystem[];
  message?: string;
};

// ---- /api/sysops/disk ----
export type DiskAnalysis = {
  trees?: { path: string; size: number }[];
  largest?: { path: string; size: number }[];
  message?: string;
};

// ---- /api/panel/update ----
export type UpdateStatus = {
  ok: boolean;
  version: string;
  latest?: string;
  available?: boolean;
  channel?: string;
  packageUrl?: string;
  checkedAt?: string;
  restarting?: boolean;
  autoUpdate?: boolean;
  message?: string;
};

// ---- /api/sysops/hosts ----
export type HostRow = { id: number; ip: string; names: string[]; created?: string };

// ---- /api/sysops/nfs ----
export type NFSChoice = { value: string; label: string; detail: string };
export type NFSOption = { key: string; group: string; exclusive?: boolean; label: string; detail: string };
export type NFSExport = {
  id: number;
  path: string;
  client: string;
  options: string[];
  anonUid?: string;
  anonGid?: string;
  fsid?: string;
  extra?: string[];
};
export type NFSMount = {
  id: number;
  source: string;
  mountPoint: string;
  options: string[];
  nfsvers?: string;
  proto?: string;
  timeo?: number;
  retrans?: number;
  rsize?: number;
  wsize?: number;
  persisted: boolean;
  mounted: boolean;
};
export type NFSStatus = {
  installed: boolean;
  clientInstalled: boolean;
  active: boolean;
  message?: string;
  exports?: NFSExport[];
  mounts?: NFSMount[];
  exportOptions?: NFSOption[];
  mountOptions?: NFSOption[];
  versions?: NFSChoice[];
  protos?: NFSChoice[];
};

// ---- /api/sysops/raid ----
export type RAIDArray = { device: string; level?: string; state?: string; size?: number; devices?: string[] };
export type RAIDDisk = { path: string; name: string; type: string; size?: number; model?: string; transport?: string };
export type RAIDStatus = { installed: boolean; arrays?: RAIDArray[]; disks?: RAIDDisk[]; message?: string };

// ---- /api/settings/services ----
export type Svc = {
  name: string;
  title: string;
  version: string;
  active: boolean;
  monitor: boolean;
  manage?: string;
  memory?: number;
  processes?: number;
};
