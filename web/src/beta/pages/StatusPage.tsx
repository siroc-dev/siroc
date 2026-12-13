import { useEffect, useState, type ReactNode } from "react";
import {
  Activity,
  Code2,
  Database,
  Gauge,
  Globe,
  HardDrive,
  Layers,
  Network,
  Server,
  Users,
} from "lucide-react";

import { api } from "@/lib/api";
import { formatBytes } from "@/lib/usage";
import { formatPanelTime } from "@/lib/panelTime";
import { StatCard } from "@/beta/components/stat-card";
import { Alert, AlertDescription, AlertTitle } from "@/beta/components/ui/alert";
import { Badge } from "@/beta/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/beta/components/ui/card";
import { Label } from "@/beta/components/ui/label";
import { Separator } from "@/beta/components/ui/separator";
import { Skeleton } from "@/beta/components/ui/skeleton";
import { Switch } from "@/beta/components/ui/switch";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/beta/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/beta/components/ui/table";

// ---------------------------------------------------------------------------
// Shared helpers (mirrors the Classic status pages)
// ---------------------------------------------------------------------------

function uptime(sec: number) {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (d) return `${d}d ${h}h ${m}m`;
  if (h) return `${h}h ${m}m ${s}s`;
  if (m) return `${m}m ${s}s`;
  return `${s}s`;
}

function fmt(n: number, digits = 2) {
  if (!Number.isFinite(n)) return "0";
  if (Math.abs(n) >= 100) return n.toFixed(0);
  if (Math.abs(n) >= 10) return n.toFixed(1);
  return n.toFixed(digits);
}

function fetchedNote(fetchedAt?: string, extra?: string) {
  const when = fetchedAt ? formatPanelTime(fetchedAt) || fetchedAt : "";
  const parts = [extra, when].filter(Boolean);
  if (!parts.length) return null;
  return <p className="text-xs text-muted-foreground">{parts.join(" · ")}</p>;
}

// Generic polling hook — only the mounted (active) tab panel runs this, so the
// poll follows the visible section just like switching Classic pages.
function useStatus<T>(url: string, live: boolean) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let stop = false;
    async function load() {
      try {
        const st = await api.get<T>(url);
        if (stop) return;
        setData(st);
        setError("");
      } catch (e) {
        if (!stop) setError(e instanceof Error ? e.message : "Failed");
      }
    }
    void load();
    if (!live) {
      return () => {
        stop = true;
      };
    }
    const t = window.setInterval(load, 2500);
    return () => {
      stop = true;
      window.clearInterval(t);
    };
  }, [url, live]);

  return { data, error };
}

function StatSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {Array.from({ length: 4 }).map((_, i) => (
        <Skeleton key={i} className="h-28 w-full rounded-xl" />
      ))}
    </div>
  );
}

function PanelHeader({
  title,
  subtitle,
  active,
  extra,
}: {
  title: string;
  subtitle?: string;
  active: boolean;
  extra?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">{title}</h2>
        {subtitle ? <p className="text-sm text-muted-foreground">{subtitle}</p> : null}
      </div>
      <div className="flex items-center gap-2">
        {extra}
        <Badge variant={active ? "default" : "destructive"}>
          {active ? "Running" : "Stopped"}
        </Badge>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Nginx
// ---------------------------------------------------------------------------

type NginxSite = { name: string; listen?: string; ssl?: boolean; file?: string };
type NginxData = {
  installed: boolean;
  active: boolean;
  ready: boolean;
  version?: string;
  uptimeSec: number;
  activeConn: number;
  accepts: number;
  handled: number;
  requests: number;
  reading: number;
  writing: number;
  waiting: number;
  reqPerSec: number;
  workerProcesses?: string;
  workerConnections?: number;
  sites?: NginxSite[];
  fetchedAt?: string;
  message?: string;
};

function NginxPanel({ live }: { live: boolean }) {
  const { data, error } = useStatus<NginxData>("/api/nginx/status", live);

  if (error && !data) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Could not load Nginx status</AlertTitle>
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  }
  if (!data) return <StatSkeleton />;
  if (!data.installed) {
    return (
      <Alert>
        <AlertDescription>
          {data.message || "Install Nginx from Software to see live status."}
        </AlertDescription>
      </Alert>
    );
  }

  const connPct = data.workerConnections
    ? Math.min(100, Math.round((data.activeConn / data.workerConnections) * 100))
    : 0;

  return (
    <div className="flex flex-col gap-6">
      <PanelHeader
        title="Nginx Server Status"
        subtitle={`${data.version || "Nginx"}${
          data.ready && data.uptimeSec ? ` · up ${uptime(data.uptimeSec)}` : ""
        }`}
        active={data.active}
        extra={
          data.workerProcesses ? (
            <Badge variant="outline">{data.workerProcesses} workers</Badge>
          ) : null
        }
      />
      {data.message && !data.ready ? (
        <Alert>
          <AlertDescription>{data.message}</AlertDescription>
        </Alert>
      ) : null}
      {data.ready ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              icon={Network}
              label="Active connections"
              value={String(data.activeConn)}
              sub={`${data.reading} reading · ${data.writing} writing · ${data.waiting} waiting`}
              percent={data.workerConnections ? connPct : undefined}
            />
            <StatCard
              icon={Gauge}
              label="Requests / sec"
              value={fmt(data.reqPerSec)}
            />
            <StatCard
              icon={Activity}
              label="Total requests"
              value={data.requests.toLocaleString()}
              sub={`${data.accepts.toLocaleString()} accepted · ${data.handled.toLocaleString()} handled`}
            />
            <StatCard
              icon={Layers}
              label="Capacity"
              value={data.workerConnections ? String(data.workerConnections) : "—"}
              sub={`worker_connections · processes ${data.workerProcesses || "—"}`}
            />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Server blocks ({data.sites?.length || 0})</CardTitle>
            </CardHeader>
            <Separator />
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Server name</TableHead>
                    <TableHead>Listen</TableHead>
                    <TableHead>TLS</TableHead>
                    <TableHead>Config</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(data.sites || []).length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="text-center text-muted-foreground">
                        No enabled nginx sites
                      </TableCell>
                    </TableRow>
                  ) : (
                    (data.sites || []).map((site) => (
                      <TableRow key={site.name + (site.listen || "") + (site.file || "")}>
                        <TableCell className="font-medium">{site.name}</TableCell>
                        <TableCell className="font-mono text-muted-foreground">
                          {site.listen || "—"}
                        </TableCell>
                        <TableCell>
                          {site.ssl ? <Badge>SSL</Badge> : <span className="text-muted-foreground">—</span>}
                        </TableCell>
                        <TableCell className="font-mono text-muted-foreground">
                          {site.file || "—"}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          {fetchedNote(data.fetchedAt, "stub_status is bound to 127.0.0.1 only")}
        </>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Apache
// ---------------------------------------------------------------------------

type ApacheWorker = {
  srv: string;
  pid: number;
  state: string;
  label: string;
  cpu: number;
  ss: number;
  reqMs: number;
  client?: string;
  protocol?: string;
  vhost?: string;
  request?: string;
};
type ApacheVHost = { name: string; port: number; file?: string };
type ApacheData = {
  installed: boolean;
  active: boolean;
  ready: boolean;
  version?: string;
  serverVersion?: string;
  mpm?: string;
  uptimeSec: number;
  totalAccesses: number;
  totalBytes: number;
  cpuLoad: number;
  reqPerSec: number;
  bytesPerSec: number;
  bytesPerReq: number;
  busyWorkers: number;
  idleWorkers: number;
  totalWorkers: number;
  busyPercent: number;
  connsTotal: number;
  connsWriting: number;
  connsKeepAlive: number;
  connsClosing: number;
  load1: number;
  load5: number;
  load15: number;
  workers?: ApacheWorker[];
  vhosts?: ApacheVHost[];
  fetchedAt?: string;
  message?: string;
};

function ApachePanel({ live }: { live: boolean }) {
  const { data, error } = useStatus<ApacheData>("/api/apache/status", live);

  if (error && !data) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Could not load Apache status</AlertTitle>
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  }
  if (!data) return <StatSkeleton />;
  if (!data.installed) {
    return (
      <Alert>
        <AlertDescription>
          {data.message || "Install Apache from Software to see live status."}
        </AlertDescription>
      </Alert>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PanelHeader
        title="Apache Server Status"
        subtitle={`${data.serverVersion || data.version || "Apache"}${
          data.mpm ? ` · MPM ${data.mpm}` : ""
        }${data.ready && data.uptimeSec ? ` · up ${uptime(data.uptimeSec)}` : ""}`}
        active={data.active}
        extra={
          data.ready ? <Badge variant="outline">{data.totalWorkers} workers</Badge> : null
        }
      />
      {data.message && !data.ready ? (
        <Alert>
          <AlertDescription>{data.message}</AlertDescription>
        </Alert>
      ) : null}
      {data.ready ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              icon={Users}
              label="Busy workers"
              value={`${data.busyWorkers} / ${data.totalWorkers}`}
              sub={`${data.idleWorkers} idle`}
              percent={Math.round(data.busyPercent)}
              tone={data.busyPercent >= 85 ? "destructive" : undefined}
            />
            <StatCard
              icon={Gauge}
              label="Requests / sec"
              value={fmt(data.reqPerSec)}
            />
            <StatCard
              icon={HardDrive}
              label="Traffic"
              value={`${formatBytes(data.bytesPerSec)}/s`}
              sub={`${formatBytes(data.totalBytes)} total · ${fmt(data.bytesPerReq, 0)} B/req`}
            />
            <StatCard
              icon={Network}
              label="Connections"
              value={String(data.connsTotal)}
              sub={`${data.connsKeepAlive} keepalive · ${data.connsWriting} writing · ${data.connsClosing} closing`}
            />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Load</CardTitle>
            </CardHeader>
            <Separator />
            <CardContent className="flex flex-wrap gap-8">
              <div>
                <div className="text-xs text-muted-foreground">1 min</div>
                <div className="text-xl font-semibold tabular-nums">{fmt(data.load1)}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">5 min</div>
                <div className="text-xl font-semibold tabular-nums">{fmt(data.load5)}</div>
              </div>
              <div>
                <div className="text-xs text-muted-foreground">15 min</div>
                <div className="text-xl font-semibold tabular-nums">{fmt(data.load15)}</div>
              </div>
              <div className="flex items-end text-xs text-muted-foreground">
                CPU load {fmt(data.cpuLoad)} · {data.totalAccesses.toLocaleString()} requests
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Current requests ({data.workers?.length || 0})</CardTitle>
            </CardHeader>
            <Separator />
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>State</TableHead>
                    <TableHead>PID</TableHead>
                    <TableHead>Client</TableHead>
                    <TableHead>VHost</TableHead>
                    <TableHead>Request</TableHead>
                    <TableHead>CPU</TableHead>
                    <TableHead>Age</TableHead>
                    <TableHead>ms</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(data.workers || []).length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={8} className="text-center text-muted-foreground">
                        No in-flight requests
                      </TableCell>
                    </TableRow>
                  ) : (
                    (data.workers || []).map((wk, i) => (
                      <TableRow key={`${wk.srv}-${wk.pid}-${wk.request}-${i}`}>
                        <TableCell>
                          <Badge variant="outline">{wk.label}</Badge>
                        </TableCell>
                        <TableCell className="font-mono text-muted-foreground">
                          {wk.pid || "—"}
                        </TableCell>
                        <TableCell className="text-muted-foreground">{wk.client || "—"}</TableCell>
                        <TableCell className="text-muted-foreground">{wk.vhost || "—"}</TableCell>
                        <TableCell className="max-w-xs truncate" title={[wk.protocol, wk.request].filter(Boolean).join(" · ")}>
                          {wk.request || "—"}
                        </TableCell>
                        <TableCell className="tabular-nums">{fmt(wk.cpu)}</TableCell>
                        <TableCell className="tabular-nums">{wk.ss}s</TableCell>
                        <TableCell className="tabular-nums">{wk.reqMs || "—"}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Virtual hosts ({data.vhosts?.length || 0})</CardTitle>
            </CardHeader>
            <Separator />
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>ServerName</TableHead>
                    <TableHead>Port</TableHead>
                    <TableHead>Config</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(data.vhosts || []).length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={3} className="text-center text-muted-foreground">
                        No name-based virtual hosts
                      </TableCell>
                    </TableRow>
                  ) : (
                    (data.vhosts || []).map((vh) => (
                      <TableRow key={vh.name + vh.port + (vh.file || "")}>
                        <TableCell className="font-medium">{vh.name}</TableCell>
                        <TableCell className="tabular-nums">{vh.port}</TableCell>
                        <TableCell className="font-mono text-muted-foreground">
                          {vh.file || "—"}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          {fetchedNote(data.fetchedAt, "Status is read from 127.0.0.1 only")}
        </>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// PHP-FPM
// ---------------------------------------------------------------------------

type PhpProc = {
  pid: number;
  state?: string;
  method?: string;
  uri?: string;
  user?: string;
  script?: string;
  duration?: number;
  pool?: string;
};
type PhpPool = {
  name: string;
  version?: string;
  listen?: string;
  pm?: string;
  startSince: number;
  accepted: number;
  listenQueue: number;
  idle: number;
  active: number;
  total: number;
  maxActive: number;
  maxChildrenReached: number;
  slowRequests: number;
  ready: boolean;
  message?: string;
  processes?: PhpProc[];
};
type PhpData = {
  installed: boolean;
  active: boolean;
  ready: boolean;
  versions?: string[];
  pools?: PhpPool[];
  idle: number;
  activeProcs: number;
  total: number;
  accepted: number;
  fetchedAt?: string;
  message?: string;
};

function PhpFpmPanel({ live }: { live: boolean }) {
  const { data, error } = useStatus<PhpData>("/api/php-fpm/status", live);

  if (error && !data) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Could not load PHP-FPM status</AlertTitle>
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  }
  if (!data) return <StatSkeleton />;
  if (!data.installed) {
    return (
      <Alert>
        <AlertDescription>
          {data.message || "Install PHP from Software to see live status."}
        </AlertDescription>
      </Alert>
    );
  }

  const requests: PhpProc[] = (data.pools || []).flatMap((p) =>
    (p.processes || []).map((r) => ({ ...r, pool: p.name })),
  );

  return (
    <div className="flex flex-col gap-6">
      <PanelHeader
        title="PHP-FPM Status"
        subtitle={(data.versions || []).map((v) => `PHP ${v}`).join(" · ") || "PHP-FPM"}
        active={data.active}
        extra={<Badge variant="outline">{data.total} workers</Badge>}
      />
      {data.message && !data.ready ? (
        <Alert>
          <AlertDescription>{data.message}</AlertDescription>
        </Alert>
      ) : null}
      {data.ready ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              icon={Code2}
              label="Active workers"
              value={`${data.activeProcs} / ${data.total}`}
              sub={`${data.idle} idle`}
              percent={data.total ? Math.round((data.activeProcs / data.total) * 100) : 0}
            />
            <StatCard
              icon={Gauge}
              label="Busy (live)"
              value={fmt(data.activeProcs, 0)}
            />
            <StatCard
              icon={Activity}
              label="Accepted"
              value={data.accepted.toLocaleString()}
              sub={`${data.pools?.length || 0} pools`}
            />
            <StatCard
              icon={Layers}
              label="Versions"
              value={String(data.versions?.length || 0)}
              sub={(data.versions || []).join(", ")}
            />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Pools ({data.pools?.length || 0})</CardTitle>
            </CardHeader>
            <Separator />
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Pool</TableHead>
                    <TableHead>PHP</TableHead>
                    <TableHead>PM</TableHead>
                    <TableHead>Active</TableHead>
                    <TableHead>Idle</TableHead>
                    <TableHead>Total</TableHead>
                    <TableHead>Accepted</TableHead>
                    <TableHead>Up</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(data.pools || []).length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={9} className="text-center text-muted-foreground">
                        No pools
                      </TableCell>
                    </TableRow>
                  ) : (
                    (data.pools || []).map((p) => (
                      <TableRow key={p.name + (p.version || "") + (p.listen || "")}>
                        <TableCell className="font-medium">{p.name}</TableCell>
                        <TableCell>{p.version || "—"}</TableCell>
                        <TableCell className="text-muted-foreground">{p.pm || "—"}</TableCell>
                        <TableCell className="tabular-nums">{p.active}</TableCell>
                        <TableCell className="tabular-nums">{p.idle}</TableCell>
                        <TableCell className="tabular-nums">{p.total}</TableCell>
                        <TableCell className="tabular-nums">{p.accepted.toLocaleString()}</TableCell>
                        <TableCell className="text-muted-foreground">
                          {p.startSince ? uptime(p.startSince) : "—"}
                        </TableCell>
                        <TableCell>
                          {p.ready ? (
                            <Badge>Ready</Badge>
                          ) : (
                            <Badge variant="outline">{p.message || "Unavailable"}</Badge>
                          )}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Current requests ({requests.length})</CardTitle>
            </CardHeader>
            <Separator />
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>State</TableHead>
                    <TableHead>PID</TableHead>
                    <TableHead>Pool</TableHead>
                    <TableHead>Method</TableHead>
                    <TableHead>URI</TableHead>
                    <TableHead>Script</TableHead>
                    <TableHead>µs</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {requests.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center text-muted-foreground">
                        No in-flight PHP requests
                      </TableCell>
                    </TableRow>
                  ) : (
                    requests.map((r, i) => (
                      <TableRow key={`${r.pool}-${r.pid}-${r.uri}-${i}`}>
                        <TableCell>
                          <Badge variant={r.state === "Running" ? "default" : "outline"}>
                            {r.state || "—"}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-mono text-muted-foreground">{r.pid}</TableCell>
                        <TableCell className="text-muted-foreground">{r.pool || "—"}</TableCell>
                        <TableCell>{r.method || "—"}</TableCell>
                        <TableCell className="max-w-xs truncate" title={r.uri}>
                          {r.uri || "—"}
                        </TableCell>
                        <TableCell className="max-w-xs truncate text-muted-foreground" title={r.script}>
                          {r.script || "—"}
                        </TableCell>
                        <TableCell className="tabular-nums">
                          {r.duration ? r.duration.toLocaleString() : "—"}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          {fetchedNote(data.fetchedAt, "Status is read from each FPM socket")}
        </>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// MySQL / MariaDB (same shape, different endpoint)
// ---------------------------------------------------------------------------

type DbProc = {
  id: number;
  user?: string;
  host?: string;
  db?: string;
  command?: string;
  time: number;
  state?: string;
  info?: string;
};
type DbData = {
  engine: string;
  installed: boolean;
  active: boolean;
  ready: boolean;
  version?: string;
  comment?: string;
  uptimeSec: number;
  threadsConnected: number;
  threadsRunning: number;
  maxUsedConnections: number;
  maxConnections: number;
  questions: number;
  slowQueries: number;
  connections: number;
  abortedConnects: number;
  bytesReceived: number;
  bytesSent: number;
  qps: number;
  bytesPerSec: number;
  openTables: number;
  dataDir?: string;
  processes?: DbProc[];
  fetchedAt?: string;
  message?: string;
};

function DatabasePanel({ engine, live }: { engine: "mysql" | "mariadb"; live: boolean }) {
  const title = engine === "mysql" ? "MySQL" : "MariaDB";
  const { data, error } = useStatus<DbData>(`/api/${engine}/status`, live);

  if (error && !data) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Could not load {title} status</AlertTitle>
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  }
  if (!data) return <StatSkeleton />;
  if (!data.installed) {
    return (
      <Alert>
        <AlertDescription>
          {data.message || `Install ${title} from Software to see live status.`}
        </AlertDescription>
      </Alert>
    );
  }

  const usedPct = data.maxConnections
    ? Math.round((data.threadsConnected / data.maxConnections) * 100)
    : 0;

  return (
    <div className="flex flex-col gap-6">
      <PanelHeader
        title={`${title} Status`}
        subtitle={`${data.version || title}${data.comment ? ` · ${data.comment}` : ""}${
          data.ready && data.uptimeSec ? ` · up ${uptime(data.uptimeSec)}` : ""
        }`}
        active={data.active}
        extra={<Badge variant="outline">{data.threadsConnected} threads</Badge>}
      />
      {data.message && !data.ready ? (
        <Alert>
          <AlertDescription>{data.message}</AlertDescription>
        </Alert>
      ) : null}
      {data.ready ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <StatCard
              icon={Network}
              label="Connections"
              value={`${data.threadsConnected} / ${data.maxConnections || "—"}`}
              sub={`${data.threadsRunning} running · peak ${data.maxUsedConnections}`}
              percent={Math.min(100, usedPct)}
              tone={usedPct >= 85 ? "destructive" : undefined}
            />
            <StatCard
              icon={Gauge}
              label="Queries / sec"
              value={fmt(data.qps)}
            />
            <StatCard
              icon={HardDrive}
              label="Traffic"
              value={`${formatBytes(data.bytesPerSec)}/s`}
              sub={`${formatBytes(data.bytesReceived)} in · ${formatBytes(data.bytesSent)} out`}
            />
            <StatCard
              icon={Activity}
              label="Questions"
              value={data.questions.toLocaleString()}
              sub={`${data.slowQueries} slow · ${data.abortedConnects} aborted`}
            />
          </div>

          <Card>
            <CardHeader>
              <CardTitle>Process list ({data.processes?.length || 0})</CardTitle>
            </CardHeader>
            <Separator />
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Id</TableHead>
                    <TableHead>User</TableHead>
                    <TableHead>Host</TableHead>
                    <TableHead>DB</TableHead>
                    <TableHead>Command</TableHead>
                    <TableHead>Time</TableHead>
                    <TableHead>State</TableHead>
                    <TableHead>Info</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(data.processes || []).length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={8} className="text-center text-muted-foreground">
                        No client threads
                      </TableCell>
                    </TableRow>
                  ) : (
                    (data.processes || []).map((p, i) => (
                      <TableRow key={`${p.id}-${p.user}-${i}`}>
                        <TableCell className="tabular-nums">{p.id}</TableCell>
                        <TableCell>{p.user || "—"}</TableCell>
                        <TableCell className="text-muted-foreground">{p.host || "—"}</TableCell>
                        <TableCell>{p.db || "—"}</TableCell>
                        <TableCell>
                          <Badge variant="outline">{p.command || "—"}</Badge>
                        </TableCell>
                        <TableCell className="tabular-nums">{p.time}s</TableCell>
                        <TableCell className="text-muted-foreground">{p.state || "—"}</TableCell>
                        <TableCell className="max-w-xs truncate text-muted-foreground" title={p.info}>
                          {p.info || "—"}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
          {fetchedNote(
            data.fetchedAt,
            `${data.dataDir ? `datadir ${data.dataDir} · ` : ""}${data.openTables} open tables`,
          )}
        </>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

const TABS: { value: string; label: string; icon: typeof Globe }[] = [
  { value: "nginx", label: "Nginx", icon: Globe },
  { value: "apache", label: "Apache", icon: Server },
  { value: "php", label: "PHP-FPM", icon: Code2 },
  { value: "mysql", label: "MySQL", icon: Database },
  { value: "mariadb", label: "MariaDB", icon: Database },
];

export function StatusPage() {
  const [tab, setTab] = useState("nginx");
  const [live, setLive] = useState(true);

  return (
    <div className="flex flex-col gap-4">
      <Tabs value={tab} onValueChange={(v) => setTab(v as string)}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            {TABS.map((t) => {
              const Icon = t.icon;
              return (
                <TabsTrigger key={t.value} value={t.value}>
                  <Icon data-icon="inline-start" />
                  {t.label}
                </TabsTrigger>
              );
            })}
          </TabsList>
          <div className="flex items-center gap-2">
            <Label htmlFor="status-live" className="text-muted-foreground">
              {live ? "Live" : "Paused"}
            </Label>
            <Switch id="status-live" checked={live} onCheckedChange={setLive} />
          </div>
        </div>

        <TabsContent value="nginx" className="pt-2">
          <NginxPanel live={live} />
        </TabsContent>
        <TabsContent value="apache" className="pt-2">
          <ApachePanel live={live} />
        </TabsContent>
        <TabsContent value="php" className="pt-2">
          <PhpFpmPanel live={live} />
        </TabsContent>
        <TabsContent value="mysql" className="pt-2">
          <DatabasePanel engine="mysql" live={live} />
        </TabsContent>
        <TabsContent value="mariadb" className="pt-2">
          <DatabasePanel engine="mariadb" live={live} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
