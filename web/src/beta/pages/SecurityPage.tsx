import { useEffect, useRef, useState } from "react";
import { Plus, RefreshCw, Search, ShieldCheck, Trash2, X } from "lucide-react";

import { api } from "@/lib/api";
import { goClassic } from "@/beta/lib/classic";
import { Alert, AlertDescription, AlertTitle } from "@/beta/components/ui/alert";
import { Badge } from "@/beta/components/ui/badge";
import { Button } from "@/beta/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/beta/components/ui/card";
import { Input } from "@/beta/components/ui/input";
import { Label } from "@/beta/components/ui/label";
import { NativeSelect } from "@/beta/components/ui/native-select";
import { Separator } from "@/beta/components/ui/separator";
import { Skeleton } from "@/beta/components/ui/skeleton";
import { Switch } from "@/beta/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/beta/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/beta/components/ui/tabs";

type Rule = { id: number; action: string; port: string; proto: string; source: string };
type FW = {
  installed: boolean;
  active: boolean;
  defaultIncoming: string;
  defaultPorts?: string[];
  rules: Rule[];
  whitelist?: string[];
  blacklist?: string[];
  message?: string;
};
type WAFPack = { id: string; title: string; description: string; enabled: boolean; available: boolean };
type WAF = {
  installed: boolean;
  enabled: boolean;
  mode: string;
  version?: string;
  crs?: boolean;
  paranoia: number;
  inboundThreshold: number;
  outboundThreshold: number;
  audit: string;
  packs?: WAFPack[];
  disabledIds?: number[];
  uploadScan?: boolean;
  message?: string;
};
type Fail2banJail = { name: string; banned?: string[]; failed?: number; total?: number };
type Fail2banBan = {
  ip: string;
  jail: string;
  asn?: string;
  asOrg?: string;
  country?: string;
  city?: string;
  location?: string;
};
type Fail2ban = {
  installed: boolean;
  active: boolean;
  jails?: Fail2banJail[];
  bans?: Fail2banBan[];
  whitelist?: string[];
  message?: string;
};
type CRSRule = { id: number; msg: string; file: string; pack: string; disabled: boolean };
type AV = {
  installed: boolean;
  version?: string;
  daemonActive: boolean;
  freshclamActive: boolean;
  signatures?: string;
  lastScan?: string;
  amwscan?: boolean;
  amwscanVersion?: string;
};
type Scan = { ok: boolean; path: string; infected: number; summary: string };
type ScanTool = { id: string; title: string; installed: boolean };
type Scanners = { tools: ScanTool[] };
type SiteOpt = { id: number; domain: string; aliases?: string[] };
type ScanFinding = { severity: string; title: string; count?: number; detail?: string };
type ScanResult = {
  ok: boolean;
  id: string;
  tool: string;
  target: string;
  report?: string;
  output?: string;
  running?: boolean;
  title?: string;
  summary?: string;
  findings?: ScanFinding[];
  high?: number;
  medium?: number;
  low?: number;
  info?: number;
  createdAt?: string;
};

function errMsg(e: unknown) {
  return e instanceof Error ? e.message : "Request failed";
}

function toolLabel(id: string) {
  if (id === "nikto") return "Nikto";
  if (id === "zap") return "OWASP ZAP";
  if (id === "wpscan") return "WPScan";
  if (id === "amwscan") return "PHP Antimalware Scanner";
  if (id === "openvas") return "OpenVAS / Greenbone";
  return id;
}

// Tiny local checkbox primitive (no shared Checkbox in the beta kit).
function CheckboxField({
  checked,
  disabled,
  onChange,
  title,
  description,
}: {
  checked: boolean;
  disabled?: boolean;
  onChange: () => void;
  title: string;
  description?: string;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-border p-2.5 has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        className="mt-0.5 size-4 shrink-0 accent-primary"
      />
      <div className="flex flex-col gap-0.5">
        <span className="text-sm font-medium">{title}</span>
        {description ? <span className="text-xs text-muted-foreground">{description}</span> : null}
      </div>
    </label>
  );
}

function ScanResultView({ scan }: { scan: ScanResult }) {
  return (
    <Alert variant={scan.ok ? "default" : "destructive"}>
      <ShieldCheck />
      <AlertTitle>{scan.title || `${toolLabel(scan.tool)} · ${scan.target}`}</AlertTitle>
      <AlertDescription className="flex flex-col gap-2">
        <p className="whitespace-pre-wrap">{scan.summary || "Scan finished."}</p>
        <div className="flex flex-wrap gap-1.5">
          <Badge variant="destructive">{scan.high || 0} high</Badge>
          <Badge variant="secondary">{scan.medium || 0} medium</Badge>
          <Badge variant="outline">{scan.low || 0} low</Badge>
          <Badge variant="outline">{scan.info || 0} info</Badge>
        </div>
        {scan.findings && scan.findings.length ? (
          <div className="mt-1 max-h-72 overflow-auto rounded-lg border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Severity</TableHead>
                  <TableHead>Finding</TableHead>
                  <TableHead className="text-right">Count</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {scan.findings.map((f, i) => (
                  <TableRow key={i}>
                    <TableCell className="capitalize">{f.severity}</TableCell>
                    <TableCell>{f.title}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {f.count && f.count > 1 ? f.count : "—"}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : null}
        {scan.report ? (
          <a
            href={scan.report}
            target="_blank"
            rel="noreferrer"
            className="text-sm text-primary underline underline-offset-4"
          >
            Open original report
          </a>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}

function AddressList({
  title,
  hint,
  value,
  onChange,
  rows,
  busy,
  onAdd,
  onRemove,
}: {
  title: string;
  hint: string;
  value: string;
  onChange: (value: string) => void;
  rows: string[];
  busy: boolean;
  onAdd: () => void;
  onRemove: (address: string) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <div>
        <p className="text-sm font-medium">{title}</p>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        <Input
          className="w-64"
          placeholder="203.0.113.10 or 203.0.113.0/24"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && onAdd()}
        />
        <Button variant="outline" disabled={busy} onClick={onAdd}>
          Add
        </Button>
      </div>
      {rows.length ? (
        <div className="flex flex-wrap gap-1.5">
          {rows.map((address) => (
            <Badge key={address} variant="outline" className="gap-1 pr-1 font-mono">
              {address}
              <button
                type="button"
                aria-label={`Remove ${address}`}
                className="inline-flex size-4 items-center justify-center rounded text-muted-foreground hover:text-destructive"
                onClick={() => onRemove(address)}
              >
                <X className="size-3" />
              </button>
            </Badge>
          ))}
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">None</p>
      )}
    </div>
  );
}

export function SecurityPage() {
  const [admin, setAdmin] = useState<boolean | null>(null);
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState("firewall");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");

  const [fw, setFw] = useState<FW | null>(null);
  const [waf, setWaf] = useState<WAF | null>(null);
  const [av, setAv] = useState<AV | null>(null);
  const [fail2ban, setFail2ban] = useState<Fail2ban | null>(null);
  const [scanners, setScanners] = useState<Scanners | null>(null);
  const [sites, setSites] = useState<SiteOpt[]>([]);

  // firewall form
  const [port, setPort] = useState("8080");
  const [proto, setProto] = useState("tcp");
  const [action, setAction] = useState("allow");
  const [source, setSource] = useState("");
  const [fwAllow, setFwAllow] = useState("");
  const [fwDeny, setFwDeny] = useState("");

  // antivirus
  const [scanPath, setScanPath] = useState("/home");
  const [scan, setScan] = useState<Scan | null>(null);
  const [amwPath, setAmwPath] = useState("/home");
  const [amwOut, setAmwOut] = useState<ScanResult | null>(null);
  const [amwWatch, setAmwWatch] = useState(false);
  const amwSawRun = useRef(false);

  // fail2ban
  const [whitelist, setWhitelist] = useState("");

  // scanners
  const [scanTarget, setScanTarget] = useState("http://127.0.0.1:80");
  const [scanOut, setScanOut] = useState<ScanResult | null>(null);

  async function load() {
    const [f, w, a, sc, siteList, ops] = await Promise.all([
      api.get<FW>("/api/security/firewall"),
      api.get<WAF>("/api/security/waf"),
      api.get<AV>("/api/security/av"),
      api.get<Scanners>("/api/security/scanners").catch(() => ({ tools: [] }) as Scanners),
      api.get<SiteOpt[]>("/api/sites").catch(() => [] as SiteOpt[]),
      api.get<{ fail2ban?: Fail2ban }>("/api/sysops").catch(() => ({ fail2ban: undefined })),
    ]);
    setFw(f);
    setWaf(w);
    setAv(a);
    setScanners(sc);
    setSites(siteList);
    setFail2ban(ops.fail2ban || { installed: false, active: false, jails: [] });
    if (siteList[0] && scanTarget === "http://127.0.0.1:80") {
      setScanTarget(`http://${siteList[0].domain}:8080`);
    }
  }

  useEffect(() => {
    let stop = false;
    void api
      .get<{ admin?: boolean }>("/api/me")
      .then((me) => {
        if (stop) return;
        const isAdmin = !!me.admin;
        setAdmin(isAdmin);
        if (!isAdmin) {
          setReady(true);
          return;
        }
        void load()
          .catch((e) => setErr(errMsg(e)))
          .finally(() => setReady(true));
      })
      .catch((e) => {
        if (stop) return;
        setAdmin(false);
        setErr(errMsg(e));
        setReady(true);
      });
    return () => {
      stop = true;
    };
  }, []);

  // amwscan live poll (Classic polls while a PHP scan is running)
  useEffect(() => {
    if (!amwWatch) return;
    let stop = false;
    let timer = 0;
    async function poll() {
      try {
        const data = await api.get<ScanResult>("/api/security/av/amwscan");
        if (stop) return;
        if (data.running) amwSawRun.current = true;
        if (data.id) setAmwOut(data);
        if (data.running) {
          timer = window.setTimeout(poll, 1000);
          return;
        }
        if (amwSawRun.current) {
          amwSawRun.current = false;
          void load().catch(() => undefined);
        }
      } catch {
        if (!stop) timer = window.setTimeout(poll, 2000);
        return;
      }
      if (!stop) setAmwWatch(false);
    }
    void poll();
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
  }, [amwWatch]);

  async function run(name: string, fn: () => Promise<void>) {
    setBusy(name);
    setErr("");
    try {
      await fn();
      await load();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy("");
    }
  }

  if (!ready) {
    return (
      <div className="flex flex-col gap-4">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-48 w-full rounded-xl" />
        ))}
      </div>
    );
  }

  if (admin === false) {
    return <AccountWafPanel />;
  }

  return (
    <div className="flex flex-col gap-4">
      {err ? (
        <Alert variant="destructive">
          <AlertTitle>{err}</AlertTitle>
        </Alert>
      ) : null}

      <Tabs value={tab} onValueChange={(v) => setTab(v as string)}>
        <TabsList>
          <TabsTrigger value="firewall">Firewall</TabsTrigger>
          <TabsTrigger value="waf">WAF</TabsTrigger>
          <TabsTrigger value="av">Antivirus</TabsTrigger>
          <TabsTrigger value="fail2ban">Fail2ban</TabsTrigger>
          <TabsTrigger value="scanners">Scanners</TabsTrigger>
        </TabsList>

        {/* ----------------------------- Firewall ----------------------------- */}
        <TabsContent value="firewall">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                UFW firewall
                <Badge variant={!fw?.installed ? "outline" : fw.active ? "default" : "secondary"}>
                  {!fw?.installed ? "Not installed" : fw.active ? "Active" : "Inactive"}
                </Badge>
              </CardTitle>
              <CardDescription>
                Once UFW is installed it keeps SSH 22, FTP 21, HTTP 80, HTTPS 443, the panel port,
                and the FTP passive range open. Whitelisted addresses are always allowed; blacklisted
                addresses are denied first.
              </CardDescription>
            </CardHeader>
            <Separator />
            <CardContent className="flex flex-col gap-4 pt-4">
              {fw?.installed ? (
                <>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      disabled={busy === "fw"}
                      onClick={() => void run("fw", () => api.post("/api/security/firewall/enable", { enable: true }))}
                    >
                      Enable
                    </Button>
                    <Button
                      variant="outline"
                      disabled={busy === "fw"}
                      onClick={() => void run("fw", () => api.post("/api/security/firewall/enable", { enable: false }))}
                    >
                      Disable
                    </Button>
                  </div>

                  <AddressList
                    title="Whitelist"
                    hint="These addresses can reach every port."
                    value={fwAllow}
                    onChange={setFwAllow}
                    rows={fw.whitelist || []}
                    busy={!!busy}
                    onAdd={() => {
                      const address = fwAllow.trim();
                      if (!address) return;
                      void run("fw-allow", async () => {
                        await api.post("/api/security/firewall/addresses", { list: "whitelist", op: "add", address });
                        setFwAllow("");
                      });
                    }}
                    onRemove={(address) =>
                      void run("fw-allow-del", () =>
                        api.post("/api/security/firewall/addresses", { list: "whitelist", op: "del", address }),
                      )
                    }
                  />

                  <AddressList
                    title="Blacklist"
                    hint="These addresses are denied before the port rules."
                    value={fwDeny}
                    onChange={setFwDeny}
                    rows={fw.blacklist || []}
                    busy={!!busy}
                    onAdd={() => {
                      const address = fwDeny.trim();
                      if (!address) return;
                      void run("fw-deny", async () => {
                        await api.post("/api/security/firewall/addresses", { list: "blacklist", op: "add", address });
                        setFwDeny("");
                      });
                    }}
                    onRemove={(address) =>
                      void run("fw-deny-del", () =>
                        api.post("/api/security/firewall/addresses", { list: "blacklist", op: "del", address }),
                      )
                    }
                  />

                  <div className="flex flex-col gap-2">
                    <p className="text-sm font-medium">Quick allow</p>
                    <div className="flex flex-wrap gap-2">
                      {(fw.defaultPorts || ["22", "21", "80", "443", "8443"]).map((p) => (
                        <Button
                          key={p}
                          variant="outline"
                          size="sm"
                          disabled={!!busy}
                          onClick={() => {
                            setPort(p);
                            setProto("tcp");
                            setAction("allow");
                            void run("rule", () =>
                              api.post("/api/security/firewall/rules", { action: "allow", port: p, proto: "tcp" }),
                            );
                          }}
                        >
                          {p === "22"
                            ? "22 SSH"
                            : p === "21"
                              ? "21 FTP"
                              : p === "80"
                                ? "80 HTTP"
                                : p === "443"
                                  ? "443 HTTPS"
                                  : `Siroc ${p}`}
                        </Button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-end gap-2">
                    <div className="flex flex-col gap-1">
                      <Label>Action</Label>
                      <NativeSelect className="w-28" value={action} onChange={(e) => setAction(e.target.value)}>
                        <option value="allow">allow</option>
                        <option value="deny">deny</option>
                      </NativeSelect>
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label>Port</Label>
                      <Input className="w-24" value={port} onChange={(e) => setPort(e.target.value)} placeholder="Port" />
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label>Protocol</Label>
                      <NativeSelect className="w-24" value={proto} onChange={(e) => setProto(e.target.value)}>
                        <option value="tcp">tcp</option>
                        <option value="udp">udp</option>
                        <option value="any">any</option>
                      </NativeSelect>
                    </div>
                    <div className="flex flex-1 flex-col gap-1">
                      <Label>Source CIDR</Label>
                      <Input value={source} onChange={(e) => setSource(e.target.value)} placeholder="Source CIDR" />
                    </div>
                    <Button
                      disabled={busy === "rule"}
                      onClick={() => void run("rule", () => api.post("/api/security/firewall/rules", { action, port, proto, source }))}
                    >
                      <Plus data-icon="inline-start" />
                      Add rule
                    </Button>
                  </div>

                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-14">#</TableHead>
                        <TableHead>Action</TableHead>
                        <TableHead>Port</TableHead>
                        <TableHead>From</TableHead>
                        <TableHead className="w-10" />
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {(fw.rules || []).length === 0 ? (
                        <TableRow>
                          <TableCell colSpan={5} className="text-center text-muted-foreground">
                            No numbered rules yet.
                          </TableCell>
                        </TableRow>
                      ) : (
                        (fw.rules || []).map((r) => (
                          <TableRow key={r.id}>
                            <TableCell className="tabular-nums">{r.id}</TableCell>
                            <TableCell>{r.action}</TableCell>
                            <TableCell className="font-mono">
                              {r.port}/{r.proto}
                            </TableCell>
                            <TableCell className="text-muted-foreground">{r.source || "any"}</TableCell>
                            <TableCell>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label="Delete rule"
                                className="text-destructive"
                                disabled={busy === "del"}
                                onClick={() => {
                                  if (!window.confirm("Delete this rule?")) return;
                                  void run("del", () => api.post("/api/security/firewall/delete", { id: r.id }));
                                }}
                              >
                                <Trash2 />
                              </Button>
                            </TableCell>
                          </TableRow>
                        ))
                      )}
                    </TableBody>
                  </Table>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Install UFW from Software. It turns on the first time it is available.
                </p>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ------------------------------- WAF -------------------------------- */}
        <TabsContent value="waf">
          <WAFCard waf={waf} busy={busy} run={run} />
        </TabsContent>

        {/* ---------------------------- Antivirus ----------------------------- */}
        <TabsContent value="av">
          <div className="flex flex-col gap-4">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  ClamAV antivirus
                  <Badge variant={!av?.installed ? "outline" : av.daemonActive ? "default" : "secondary"}>
                    {!av?.installed ? "Not installed" : av.daemonActive ? "Daemon running" : "Installed"}
                  </Badge>
                </CardTitle>
                {av?.installed ? (
                  <CardDescription>{av.signatures || av.version}</CardDescription>
                ) : null}
              </CardHeader>
              <Separator />
              <CardContent className="flex flex-col gap-3 pt-4">
                {av?.installed ? (
                  <>
                    <div className="flex flex-wrap items-end gap-2">
                      <Button
                        variant="outline"
                        disabled={busy === "fresh"}
                        onClick={() => void run("fresh", () => api.post("/api/security/av/update"))}
                      >
                        <RefreshCw data-icon="inline-start" />
                        Update signatures
                      </Button>
                      <div className="flex flex-1 flex-col gap-1">
                        <Label>Scan path</Label>
                        <Input value={scanPath} onChange={(e) => setScanPath(e.target.value)} placeholder="/home" />
                      </div>
                      <Button
                        disabled={busy === "scan"}
                        onClick={async () => {
                          setBusy("scan");
                          setErr("");
                          try {
                            const res = await api.post<Scan>("/api/security/av/scan", { path: scanPath });
                            setScan(res);
                            await load();
                          } catch (e) {
                            setErr(errMsg(e));
                          } finally {
                            setBusy("");
                          }
                        }}
                      >
                        Scan
                      </Button>
                    </div>
                    {scan ? (
                      <Alert variant={scan.infected ? "destructive" : "default"}>
                        <AlertDescription className="whitespace-pre-wrap font-mono">{scan.summary}</AlertDescription>
                      </Alert>
                    ) : null}
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">Install ClamAV from Software.</p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  PHP Antimalware Scanner
                  <Badge variant={av?.amwscan ? "default" : "outline"}>
                    {av?.amwscan ? av.amwscanVersion || "Installed" : "Not installed"}
                  </Badge>
                </CardTitle>
                <CardDescription>
                  AMWScan checks PHP under /home, /var/www, or /tmp. Report-only — it does not delete files.
                </CardDescription>
              </CardHeader>
              <Separator />
              <CardContent className="flex flex-col gap-3 pt-4">
                {av?.amwscan ? (
                  <>
                    <div className="flex flex-wrap items-end gap-2">
                      <div className="flex flex-1 flex-col gap-1">
                        <Label>Scan path</Label>
                        <Input value={amwPath} onChange={(e) => setAmwPath(e.target.value)} placeholder="/home" />
                      </div>
                      <Button
                        disabled={busy === "amwscan" || !!amwOut?.running}
                        onClick={async () => {
                          setBusy("amwscan");
                          setErr("");
                          try {
                            const res = await api.post<ScanResult>("/api/security/av/amwscan", { path: amwPath });
                            setAmwOut(res);
                            amwSawRun.current = true;
                            setAmwWatch(true);
                          } catch (e) {
                            setErr(errMsg(e));
                          } finally {
                            setBusy("");
                          }
                        }}
                      >
                        Scan PHP
                      </Button>
                    </div>
                    {amwOut?.running ? (
                      <div className="flex flex-col gap-2">
                        <div className="flex items-center gap-2">
                          <Badge>Live</Badge>
                          <span className="text-sm text-muted-foreground">{amwOut.target || amwPath}</span>
                        </div>
                        <pre className="max-h-72 overflow-auto rounded-lg border border-border bg-muted/30 p-3 font-mono text-xs">
                          {amwOut.output || "Waiting for scanner output…"}
                        </pre>
                      </div>
                    ) : null}
                    {amwOut && !amwOut.running ? <ScanResultView scan={amwOut} /> : null}
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">Install PHP Antimalware Scanner from Software.</p>
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* ----------------------------- Fail2ban ----------------------------- */}
        <TabsContent value="fail2ban">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                Fail2ban
                <Badge variant={!fail2ban?.installed ? "outline" : fail2ban.active ? "default" : "secondary"}>
                  {!fail2ban?.installed ? "Not installed" : fail2ban.active ? "Active" : "Inactive"}
                </Badge>
              </CardTitle>
              <CardDescription>
                Jails watch this panel, SSH, FTP, MySQL/MariaDB, Redis, Nginx, and Apache. Whitelisted
                addresses are never banned, and localhost is always included.
              </CardDescription>
            </CardHeader>
            <Separator />
            <CardContent className="flex flex-col gap-4 pt-4">
              {!fail2ban?.installed ? (
                <p className="text-sm text-muted-foreground">
                  Install Fail2ban from Software. After install it watches panel login, SSH, FTP,
                  MySQL/MariaDB, Redis, Nginx, and Apache.
                </p>
              ) : (
                <>
                  <div className="flex flex-col gap-2">
                    <p className="text-sm font-medium">Whitelist</p>
                    <div className="flex flex-wrap gap-2">
                      <Input
                        className="w-72"
                        placeholder="203.0.113.10 or 203.0.113.0/24"
                        value={whitelist}
                        onChange={(e) => setWhitelist(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key !== "Enter") return;
                          const ip = whitelist.trim();
                          if (!ip) return;
                          void run("whitelist-add", async () => {
                            await api.post("/api/sysops", { action: "whitelist-add", ip });
                            setWhitelist("");
                          });
                        }}
                      />
                      <Button
                        disabled={busy === "whitelist-add"}
                        onClick={() => {
                          const ip = whitelist.trim();
                          if (!ip) return;
                          void run("whitelist-add", async () => {
                            await api.post("/api/sysops", { action: "whitelist-add", ip });
                            setWhitelist("");
                          });
                        }}
                      >
                        Add
                      </Button>
                    </div>
                    {(fail2ban.whitelist || []).length ? (
                      <div className="flex flex-wrap gap-1.5">
                        {(fail2ban.whitelist || []).map((ip) => (
                          <Badge key={ip} variant="outline" className="gap-1 pr-1 font-mono">
                            {ip}
                            <button
                              type="button"
                              aria-label={`Remove ${ip}`}
                              className="inline-flex size-4 items-center justify-center rounded text-muted-foreground hover:text-destructive"
                              onClick={() =>
                                void run("whitelist-del", () => api.post("/api/sysops", { action: "whitelist-del", ip }))
                              }
                            >
                              <X className="size-3" />
                            </button>
                          </Badge>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-muted-foreground">No extra addresses. Localhost is still ignored.</p>
                    )}
                  </div>

                  <div className="flex flex-col gap-2">
                    <p className="text-sm font-medium">Jails</p>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Jail</TableHead>
                          <TableHead className="w-24">Failed</TableHead>
                          <TableHead className="w-24">Banned</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(fail2ban.jails || []).length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={3} className="text-center text-muted-foreground">
                              No jails reported yet.
                            </TableCell>
                          </TableRow>
                        ) : (
                          (fail2ban.jails || []).map((j) => (
                            <TableRow key={j.name}>
                              <TableCell className="font-medium">{j.name}</TableCell>
                              <TableCell className="tabular-nums">{j.failed || 0}</TableCell>
                              <TableCell className="tabular-nums">{j.total || 0}</TableCell>
                            </TableRow>
                          ))
                        )}
                      </TableBody>
                    </Table>
                  </div>

                  <div className="flex flex-col gap-2">
                    <p className="text-sm font-medium">Banned</p>
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>IP</TableHead>
                          <TableHead>Jail</TableHead>
                          <TableHead>Location</TableHead>
                          <TableHead>ASN</TableHead>
                          <TableHead className="w-10" />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {(fail2ban.bans || []).length === 0 ? (
                          <TableRow>
                            <TableCell colSpan={5} className="text-center text-muted-foreground">
                              No banned addresses.
                            </TableCell>
                          </TableRow>
                        ) : (
                          (fail2ban.bans || []).map((b) => (
                            <TableRow key={`${b.jail}:${b.ip}`}>
                              <TableCell className="font-mono">{b.ip}</TableCell>
                              <TableCell>{b.jail}</TableCell>
                              <TableCell className="text-muted-foreground">{b.location || "—"}</TableCell>
                              <TableCell className="text-muted-foreground">{b.asn || "—"}</TableCell>
                              <TableCell>
                                <Button
                                  variant="ghost"
                                  size="xs"
                                  className="text-destructive"
                                  disabled={busy === "unban"}
                                  onClick={() =>
                                    void run("unban", () =>
                                      api.post("/api/sysops", { action: "unban", jail: b.jail, ip: b.ip }),
                                    )
                                  }
                                >
                                  Unban
                                </Button>
                              </TableCell>
                            </TableRow>
                          ))
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* ----------------------------- Scanners ----------------------------- */}
        <TabsContent value="scanners">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between gap-2">
                Vulnerability scanners
                <Button variant="outline" size="sm" onClick={() => goClassic("/logs?tab=scan")}>
                  Scan logs
                </Button>
              </CardTitle>
              <CardDescription>
                Type any http(s) URL or pick a hosted site. Scanners run on this server. Results are
                stored under Scan logs.
              </CardDescription>
            </CardHeader>
            <Separator />
            <CardContent className="flex flex-col gap-3 pt-4">
              <div className="flex flex-wrap items-end gap-2">
                <div className="flex flex-1 flex-col gap-1">
                  <Label>Target URL</Label>
                  <Input
                    value={scanTarget}
                    onChange={(e) => setScanTarget(e.target.value)}
                    placeholder="https://example.com"
                  />
                </div>
                {sites.length ? (
                  <div className="flex flex-col gap-1">
                    <Label>Hosted site</Label>
                    <NativeSelect
                      className="w-56"
                      value=""
                      onChange={(e) => e.target.value && setScanTarget(e.target.value)}
                    >
                      <option value="">Pick a site…</option>
                      {sites.map((s) => (
                        <option key={s.id} value={`http://${s.domain}:8080`}>
                          {s.domain}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                ) : null}
              </div>

              <div className="flex flex-wrap gap-2">
                {(scanners?.tools ||
                  ([
                    { id: "nikto", title: "Nikto", installed: false },
                    { id: "zap", title: "OWASP ZAP", installed: false },
                    { id: "wpscan", title: "WPScan", installed: false },
                    { id: "openvas", title: "OpenVAS", installed: false },
                  ] as ScanTool[])
                ).map((t) => (
                  <Button
                    key={t.id}
                    variant={t.id === "zap" ? "default" : "outline"}
                    disabled={!t.installed || busy === "scan-" + t.id}
                    onClick={async () => {
                      const target = scanTarget.trim();
                      if (!target) {
                        setErr("Enter a URL to scan");
                        return;
                      }
                      setBusy("scan-" + t.id);
                      setErr("");
                      try {
                        const res = await api.post<ScanResult>("/api/security/scan", { tool: t.id, target });
                        setScanOut(res);
                      } catch (e) {
                        setErr(errMsg(e));
                      } finally {
                        setBusy("");
                      }
                    }}
                  >
                    {t.installed ? `Run ${t.title}` : `Install ${t.title} first`}
                  </Button>
                ))}
              </div>

              {scanOut ? <ScanResultView scan={scanOut} /> : null}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function WAFCard({
  waf,
  busy,
  run,
}: {
  waf: WAF | null;
  busy: string;
  run: (name: string, fn: () => Promise<void>) => Promise<void>;
}) {
  const [paranoia, setParanoia] = useState(1);
  const [inbound, setInbound] = useState(5);
  const [outbound, setOutbound] = useState(4);
  const [audit, setAudit] = useState("RelevantOnly");
  const [packs, setPacks] = useState<string[]>([]);
  const [disabledIds, setDisabledIds] = useState<number[]>([]);
  const [uploadScan, setUploadScan] = useState(false);
  const [crsRules, setCrsRules] = useState<CRSRule[]>([]);
  const [crsTotal, setCrsTotal] = useState(0);
  const [ruleQ, setRuleQ] = useState("");
  const [rulePack, setRulePack] = useState("");
  const [newId, setNewId] = useState("");
  const [ruleErr, setRuleErr] = useState("");

  useEffect(() => {
    if (!waf) return;
    setParanoia(waf.paranoia || 1);
    setInbound(waf.inboundThreshold || 5);
    setOutbound(waf.outboundThreshold || 4);
    setAudit(waf.audit || "RelevantOnly");
    setPacks((waf.packs || []).filter((p) => p.enabled).map((p) => p.id));
    setDisabledIds(waf.disabledIds || []);
    setUploadScan(!!waf.uploadScan);
  }, [waf]);

  async function loadRules(q = ruleQ, pack = rulePack) {
    const data = await api.get<{ rules: CRSRule[]; total: number }>(
      `/api/security/waf/rules?q=${encodeURIComponent(q)}&pack=${encodeURIComponent(pack)}`,
    );
    setCrsRules(data.rules || []);
    setCrsTotal(data.total || 0);
  }

  useEffect(() => {
    if (!waf?.installed) return;
    loadRules().catch((e) => setRuleErr(errMsg(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waf?.installed]);

  function save(
    extra: Partial<{
      mode: string;
      paranoia: number;
      inboundThreshold: number;
      outboundThreshold: number;
      audit: string;
      packs: string[];
      disabledIds: number[];
      uploadScan: boolean;
    }> = {},
  ) {
    const ids = extra.disabledIds ?? disabledIds;
    return run("waf", async () => {
      await api.post("/api/security/waf", {
        mode: extra.mode || waf?.mode,
        paranoia: extra.paranoia ?? paranoia,
        inboundThreshold: extra.inboundThreshold ?? inbound,
        outboundThreshold: extra.outboundThreshold ?? outbound,
        audit: extra.audit ?? audit,
        packs: extra.packs ?? packs,
        disabledIds: ids,
        uploadScan: extra.uploadScan ?? uploadScan,
      });
      await loadRules();
    });
  }

  function profile(name: "monitor" | "balanced" | "strict" | "maximum") {
    const all = (waf?.packs || []).filter((p) => p.available !== false).map((p) => p.id);
    const skip = new Set(["scanner", "session", "reputation", "dos", "leakage"]);
    const hosting = all.filter((id) => !skip.has(id));
    const next = {
      monitor: { mode: "DetectionOnly", paranoia: 1, inboundThreshold: 5, outboundThreshold: 4, packs: hosting },
      balanced: { mode: "On", paranoia: 1, inboundThreshold: 5, outboundThreshold: 4, packs: hosting },
      strict: { mode: "On", paranoia: 2, inboundThreshold: 5, outboundThreshold: 4, packs: hosting },
      maximum: { mode: "On", paranoia: 3, inboundThreshold: 3, outboundThreshold: 3, packs: all },
    }[name];
    setParanoia(next.paranoia);
    setInbound(next.inboundThreshold);
    setOutbound(next.outboundThreshold);
    setPacks(next.packs);
    return save(next);
  }

  function toggle(id: string) {
    setPacks((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));
  }

  function setRuleDisabled(id: number, disabled: boolean) {
    const next = disabled
      ? Array.from(new Set([...disabledIds, id])).sort((a, b) => a - b)
      : disabledIds.filter((x) => x !== id);
    setDisabledIds(next);
    return save({ disabledIds: next });
  }

  function addRuleId() {
    const id = Number(newId.trim());
    if (!Number.isInteger(id) || id < 100) {
      setRuleErr("Enter a numeric rule ID");
      return;
    }
    setRuleErr("");
    setNewId("");
    void setRuleDisabled(id, true);
  }

  if (!waf?.installed) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>ModSecurity WAF</CardTitle>
          <CardDescription>
            Install ModSecurity WAF from Software (Apache should be installed first). This also installs
            OWASP CRS.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          ModSecurity WAF
          <Badge variant={waf.mode === "On" ? "default" : waf.mode === "DetectionOnly" ? "secondary" : "outline"}>
            {waf.mode}
          </Badge>
        </CardTitle>
      </CardHeader>
      <Separator />
      <CardContent className="flex flex-col gap-6 pt-4">
        <div className="flex flex-col gap-2">
          <Label>Engine</Label>
          <div className="flex flex-wrap gap-2">
            {(["Off", "DetectionOnly", "On"] as const).map((mode) => (
              <Button
                key={mode}
                variant={waf.mode === mode ? "default" : "outline"}
                disabled={!!busy}
                onClick={() => void save({ mode })}
              >
                {mode === "DetectionOnly" ? "Detection only" : mode}
              </Button>
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <Label>Presets</Label>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={!!busy} onClick={() => void profile("monitor")}>
              Monitor
            </Button>
            <Button variant="outline" disabled={!!busy} onClick={() => void profile("balanced")}>
              Balanced
            </Button>
            <Button variant="outline" disabled={!!busy} onClick={() => void profile("strict")}>
              Strict
            </Button>
            <Button variant="outline" disabled={!!busy} onClick={() => void profile("maximum")}>
              Maximum
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Monitor = detect only. Balanced = block at paranoia 1. Strict = paranoia 2. Maximum = paranoia
            3 and lower anomaly scores.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <Label>Paranoia level</Label>
            <NativeSelect value={String(paranoia)} onChange={(e) => setParanoia(Number(e.target.value))}>
              <option value="1">1 — default, few false positives</option>
              <option value="2">2 — extra checks</option>
              <option value="3">3 — strict</option>
              <option value="4">4 — very strict</option>
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-1">
            <Label>Audit log</Label>
            <NativeSelect value={audit} onChange={(e) => setAudit(e.target.value)}>
              <option value="Off">Off</option>
              <option value="RelevantOnly">Relevant only</option>
              <option value="On">Full</option>
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-1">
            <Label>Inbound anomaly score</Label>
            <NativeSelect value={String(inbound)} onChange={(e) => setInbound(Number(e.target.value))}>
              <option value="10">10 — low (fewer blocks)</option>
              <option value="5">5 — CRS default</option>
              <option value="3">3 — high</option>
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-1">
            <Label>Outbound anomaly score</Label>
            <NativeSelect value={String(outbound)} onChange={(e) => setOutbound(Number(e.target.value))}>
              <option value="8">8 — low</option>
              <option value="4">4 — CRS default</option>
              <option value="3">3 — high</option>
            </NativeSelect>
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 rounded-lg border border-border p-3">
          <div className="flex flex-col gap-0.5">
            <span className="text-sm font-medium">Upload virus scan</span>
            <span className="text-xs text-muted-foreground">
              Scan HTTP and File Manager uploads with ClamAV. Install ClamAV from Software first.
            </span>
          </div>
          <Switch
            checked={uploadScan}
            disabled={!!busy}
            onCheckedChange={(v) => {
              setUploadScan(v);
              void save({ uploadScan: v });
            }}
          />
        </div>

        <div className="flex flex-col gap-2">
          <Label>OWASP CRS rule packs</Label>
          {waf.message ? (
            <Alert>
              <AlertDescription>{waf.message}</AlertDescription>
            </Alert>
          ) : null}
          <div className="grid gap-2 sm:grid-cols-2">
            {(waf.packs || []).map((p) => (
              <CheckboxField
                key={p.id}
                checked={packs.includes(p.id)}
                disabled={!p.available}
                onChange={() => toggle(p.id)}
                title={p.title}
                description={p.description}
              />
            ))}
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <Label>Disable rule IDs</Label>
          <p className="text-xs text-muted-foreground">
            Turn off individual CRS rules without disabling the whole pack.
          </p>
          <div className="flex flex-wrap gap-2">
            <Input
              className="w-40"
              value={newId}
              onChange={(e) => setNewId(e.target.value)}
              placeholder="941100"
              onKeyDown={(e) => e.key === "Enter" && addRuleId()}
            />
            <Button variant="outline" disabled={!!busy} onClick={() => addRuleId()}>
              Disable ID
            </Button>
          </div>
          {disabledIds.length ? (
            <div className="flex flex-wrap gap-1.5">
              {disabledIds.map((id) => (
                <Badge key={id} variant="secondary" className="gap-1 pr-1 font-mono">
                  {id}
                  <button
                    type="button"
                    aria-label={`Enable ${id}`}
                    className="inline-flex size-4 items-center justify-center rounded text-muted-foreground hover:text-destructive"
                    onClick={() => void setRuleDisabled(id, false)}
                  >
                    <X className="size-3" />
                  </button>
                </Badge>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">No rule IDs disabled.</p>
          )}

          <div className="flex flex-wrap gap-2 pt-1">
            <Input
              className="w-56"
              value={ruleQ}
              onChange={(e) => setRuleQ(e.target.value)}
              placeholder="id, message, xss, sql…"
              onKeyDown={(e) => e.key === "Enter" && loadRules(ruleQ, rulePack).catch((err) => setRuleErr(errMsg(err)))}
            />
            <NativeSelect
              className="w-48"
              value={rulePack}
              onChange={(e) => {
                setRulePack(e.target.value);
                loadRules(ruleQ, e.target.value).catch((err) => setRuleErr(errMsg(err)));
              }}
            >
              <option value="">all packs</option>
              {(waf.packs || []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </NativeSelect>
            <Button variant="outline" onClick={() => loadRules().catch((err) => setRuleErr(errMsg(err)))}>
              <Search data-icon="inline-start" />
              Search
            </Button>
          </div>
          {ruleErr ? <p className="text-sm text-destructive">{ruleErr}</p> : null}

          <div className="max-h-80 overflow-auto rounded-lg border border-border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-24">ID</TableHead>
                  <TableHead>Message</TableHead>
                  <TableHead className="w-28 text-right" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {crsRules.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={3} className="text-center text-muted-foreground">
                      No matching rules. Install OWASP CRS or try another search.
                    </TableCell>
                  </TableRow>
                ) : (
                  crsRules.map((r) => {
                    const off = disabledIds.includes(r.id);
                    return (
                      <TableRow key={r.id}>
                        <TableCell className="font-mono">{r.id}</TableCell>
                        <TableCell>
                          <div className="flex flex-col">
                            <span>{r.msg}</span>
                            <span className="text-xs text-muted-foreground">{r.file}</span>
                          </div>
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            variant={off ? "default" : "outline"}
                            size="xs"
                            disabled={!!busy}
                            onClick={() => void setRuleDisabled(r.id, !off)}
                          >
                            {off ? "Disabled" : "Enabled"}
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </div>
          <p className="text-xs text-muted-foreground">
            Showing {crsRules.length} of {crsTotal} rules.
          </p>
        </div>

        <div>
          <Button disabled={busy === "waf"} onClick={() => void save()}>
            Save WAF settings
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

// Non-admin view: mirrors the classic UserSecurity / AccountWAF account toggles.
function AccountWafPanel() {
  type Account = { username: string; wafEnabled?: boolean };
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");

  async function load() {
    try {
      const list = await api.get<Account[]>("/api/accounts");
      setAccounts(Array.isArray(list) ? list : []);
    } catch (e) {
      setErr(errMsg(e));
      setAccounts([]);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function setAccountWAF(username: string, enabled: boolean) {
    setBusy(username);
    setErr("");
    try {
      await api.put(`/api/accounts/${encodeURIComponent(username)}/waf`, { enabled });
      await load();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {err ? <p className="text-sm text-destructive">{err}</p> : null}
      <Card>
        <CardHeader>
          <CardTitle>ModSecurity WAF</CardTitle>
          <CardDescription>
            Blocks common attacks on Apache (SQL injection, XSS). Turn WAF off for your whole account, or
            disable one rule on a single website.
          </CardDescription>
        </CardHeader>
        <Separator />
        <CardContent className="flex flex-col gap-3 pt-4">
          {!accounts ? (
            <div className="flex flex-col gap-2">
              {Array.from({ length: 2 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : accounts.length === 0 ? (
            <p className="text-sm text-muted-foreground">Create a hosting account first.</p>
          ) : (
            accounts.map((a) => (
              <div key={a.username} className="flex items-center justify-between gap-4">
                <div className="flex flex-col gap-0.5">
                  <span className="text-sm font-medium">Protect my websites</span>
                  <span className="text-xs text-muted-foreground">
                    {a.wafEnabled !== false
                      ? "On for this account"
                      : "Off for this account — site switches are disabled"}
                  </span>
                </div>
                <Switch
                  checked={a.wafEnabled !== false}
                  disabled={busy === a.username}
                  onCheckedChange={(v) => void setAccountWAF(a.username, v)}
                />
              </div>
            ))
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Rule exceptions</CardTitle>
          <CardDescription>
            Disable a rule on one website when it blocks a real request. The same rule stays on for every
            other site.
          </CardDescription>
        </CardHeader>
        <Separator />
        <CardContent className="pt-4">
          <Button variant="outline" onClick={() => goClassic("/security")}>
            Manage rule exceptions in classic
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
