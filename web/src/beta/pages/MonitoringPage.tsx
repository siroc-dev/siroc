import { useEffect, useMemo, useState } from "react";
import { Activity, Cpu, Gauge, HardDrive, MemoryStick } from "lucide-react";

import { api } from "@/lib/api";
import { formatBytes, type UserUsage } from "@/lib/usage";
import { StatCard } from "@/beta/components/stat-card";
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
import { Progress } from "@/beta/components/ui/progress";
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

type CPU = { cores: number; model?: string; percent: number };
type Mem = { total: number; used: number; free: number; available?: number; percent: number };
type Disk = {
  mount: string;
  device: string;
  fs: string;
  total: number;
  used: number;
  free: number;
  percent: number;
};
type Net = { name: string; rxBytes: number; txBytes: number; rxRate: number; txRate: number };
type Proc = { pid: number; user: string; name: string; cpu: number; memory: number; memPct: number };
type Svc = { name: string; title: string; active: boolean };
type Listen = { proto: string; address: string; port: number; pid: number; user: string; name: string };

type Logs = {
  retentionDays: number;
  cloudflarePrefixes: number;
  cloudflareUpdated?: string;
  cloudflareSource?: string;
  cloudflareOK: boolean;
  realIPModule: boolean;
  goaccess: boolean;
  logrotate: boolean;
  nginxLogs?: string;
};

type Stats = {
  hostname: string;
  os: string;
  kernel: string;
  arch: string;
  uptimeSec: number;
  time: string;
  cpu: CPU;
  memory: Mem;
  swap: Mem;
  load: { one: number; five: number; fifteen: number };
  disks: Disk[];
  network: Net[];
  processes: number;
  top: Proc[];
  services: Svc[];
  users?: UserUsage[];
  listen?: Listen[];
};

function errMsg(e: unknown) {
  return e instanceof Error ? e.message : "Request failed";
}

function rate(n: number) {
  return `${formatBytes(n)}/s`;
}

function uptime(sec: number) {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d) return `${d}d ${h}h ${m}m`;
  if (h) return `${h}h ${m}m`;
  return `${m}m`;
}

function Spark({ values }: { values: number[] }) {
  if (values.length < 2) return null;
  return (
    <div className="mt-2 flex h-7 items-end gap-0.5">
      {values.map((v, i) => (
        <div
          key={i}
          title={`${v.toFixed(0)}%`}
          className={`min-w-[3px] flex-1 rounded-sm ${
            v >= 90 ? "bg-destructive" : v >= 75 ? "bg-amber-500" : "bg-primary"
          }`}
          style={{ height: `${Math.max(6, Math.min(100, v))}%`, opacity: 0.85 }}
        />
      ))}
    </div>
  );
}

export function MonitoringPage() {
  const [data, setData] = useState<Stats | null>(null);
  const [error, setError] = useState("");
  const [live, setLive] = useState(true);
  const [cpuHist, setCpuHist] = useState<number[]>([]);
  const [memHist, setMemHist] = useState<number[]>([]);

  const [logs, setLogs] = useState<Logs | null>(null);
  const [days, setDays] = useState(90);
  const [logBusy, setLogBusy] = useState("");
  const [logMsg, setLogMsg] = useState("");

  useEffect(() => {
    let stop = false;
    async function load() {
      try {
        const st = await api.get<Stats>("/api/monitoring");
        if (stop) return;
        setData(st);
        setError("");
        setCpuHist((h) => [...h, st.cpu.percent].slice(-30));
        setMemHist((h) => [...h, st.memory.percent].slice(-30));
      } catch (e) {
        if (!stop) setError(errMsg(e));
      }
    }
    void load();
    if (!live) {
      return () => {
        stop = true;
      };
    }
    const t = window.setInterval(load, 3000);
    return () => {
      stop = true;
      window.clearInterval(t);
    };
  }, [live]);

  useEffect(() => {
    void api
      .get<Logs>("/api/logs")
      .then((st) => {
        setLogs(st);
        setDays(st.retentionDays || 90);
      })
      .catch(() => undefined);
  }, []);

  async function saveRetention() {
    setLogBusy("save");
    setLogMsg("");
    try {
      const st = await api.put<Logs>("/api/logs", { days });
      setLogs(st);
      setDays(st.retentionDays);
      setLogMsg(`Keeping access logs for ${st.retentionDays} days`);
    } catch (e) {
      setLogMsg(errMsg(e));
    } finally {
      setLogBusy("");
    }
  }

  async function refreshCF() {
    setLogBusy("cf");
    setLogMsg("");
    try {
      const st = await api.post<Logs>("/api/logs/cloudflare");
      setLogs(st);
      setLogMsg(`Cloudflare real IP updated (${st.cloudflarePrefixes} prefixes)`);
    } catch (e) {
      setLogMsg(errMsg(e));
    } finally {
      setLogBusy("");
    }
  }

  const loadPct = useMemo(() => {
    if (!data) return 0;
    return data.cpu.cores ? Math.min(100, (data.load.one / data.cpu.cores) * 100) : 0;
  }, [data]);

  if (error && !data) {
    return (
      <Alert variant="destructive">
        <Activity />
        <AlertTitle>Monitoring unavailable</AlertTitle>
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  }

  if (!data) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-28 w-full rounded-xl" />
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm text-muted-foreground">
            {data.hostname} · {data.os} · {data.kernel} ({data.arch}) · up {uptime(data.uptimeSec)}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {error ? (
            <Badge variant="destructive">{error}</Badge>
          ) : (
            <Badge variant="outline">{data.processes} processes</Badge>
          )}
          <div className="flex items-center gap-2">
            <Switch id="live" checked={live} onCheckedChange={setLive} />
            <Label htmlFor="live">{live ? "Live" : "Paused"}</Label>
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader>
            <CardDescription className="flex items-center gap-2">
              <Cpu className="size-4" />
              CPU
            </CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {Math.round(data.cpu.percent)}%
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <Progress value={data.cpu.percent} />
            <p className="text-xs text-muted-foreground">
              {data.cpu.cores} cores{data.cpu.model ? ` · ${data.cpu.model}` : ""}
            </p>
            <Spark values={cpuHist} />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardDescription className="flex items-center gap-2">
              <MemoryStick className="size-4" />
              Memory
            </CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {Math.round(data.memory.percent)}%
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2">
            <Progress value={data.memory.percent} />
            <p className="text-xs text-muted-foreground">
              {formatBytes(data.memory.used)} / {formatBytes(data.memory.total)}
            </p>
            <Spark values={memHist} />
          </CardContent>
        </Card>
        <StatCard
          icon={HardDrive}
          label="Swap"
          value={data.swap.total ? `${Math.round(data.swap.percent)}%` : "—"}
          sub={
            data.swap.total
              ? `${formatBytes(data.swap.used)} / ${formatBytes(data.swap.total)}`
              : "No swap"
          }
          percent={data.swap.total ? data.swap.percent : undefined}
        />
        <StatCard
          icon={Gauge}
          label="Load average"
          value={data.load.one.toFixed(2)}
          sub={`${data.load.one.toFixed(2)} / ${data.load.five.toFixed(2)} / ${data.load.fifteen.toFixed(2)}`}
          percent={loadPct}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Disks</CardTitle>
        </CardHeader>
        <Separator />
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Mount</TableHead>
                <TableHead>Device</TableHead>
                <TableHead>FS</TableHead>
                <TableHead>Used</TableHead>
                <TableHead className="w-56" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.disks.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center text-muted-foreground">
                    No disks
                  </TableCell>
                </TableRow>
              ) : (
                data.disks.map((d) => (
                  <TableRow key={d.mount}>
                    <TableCell className="font-medium">{d.mount}</TableCell>
                    <TableCell className="text-muted-foreground">{d.device}</TableCell>
                    <TableCell className="text-muted-foreground">{d.fs}</TableCell>
                    <TableCell className="tabular-nums">
                      {formatBytes(d.used)} / {formatBytes(d.total)}
                    </TableCell>
                    <TableCell>
                      <Progress value={Math.round(d.percent)} />
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Network</CardTitle>
          </CardHeader>
          <Separator />
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Iface</TableHead>
                  <TableHead>RX</TableHead>
                  <TableHead>TX</TableHead>
                  <TableHead>Total</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.network.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={4} className="text-center text-muted-foreground">
                      No interfaces
                    </TableCell>
                  </TableRow>
                ) : (
                  data.network.map((n) => (
                    <TableRow key={n.name}>
                      <TableCell className="font-medium">{n.name}</TableCell>
                      <TableCell className="tabular-nums">{rate(n.rxRate)}</TableCell>
                      <TableCell className="tabular-nums">{rate(n.txRate)}</TableCell>
                      <TableCell className="tabular-nums text-muted-foreground">
                        {formatBytes(n.rxBytes)} / {formatBytes(n.txBytes)}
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
            <CardTitle>Services</CardTitle>
          </CardHeader>
          <Separator />
          <CardContent className="flex flex-wrap gap-2">
            {data.services.length === 0 ? (
              <p className="text-sm text-muted-foreground">No watched services found.</p>
            ) : (
              data.services.map((s) => (
                <Badge key={s.name} variant={s.active ? "default" : "outline"}>
                  {s.title} · {s.active ? "active" : "stopped"}
                </Badge>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Listening ports</CardTitle>
        </CardHeader>
        <Separator />
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Proto</TableHead>
                <TableHead>Port</TableHead>
                <TableHead>Address</TableHead>
                <TableHead>Process</TableHead>
                <TableHead>PID</TableHead>
                <TableHead>User</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(data.listen || []).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-muted-foreground">
                    No listening sockets found.
                  </TableCell>
                </TableRow>
              ) : (
                (data.listen || []).map((p) => (
                  <TableRow key={`${p.proto}-${p.address}-${p.port}-${p.pid}`}>
                    <TableCell>
                      <Badge variant="outline">{p.proto}</Badge>
                    </TableCell>
                    <TableCell className="tabular-nums">{p.port}</TableCell>
                    <TableCell className="text-muted-foreground">{p.address}</TableCell>
                    <TableCell>{p.name}</TableCell>
                    <TableCell className="tabular-nums text-muted-foreground">
                      {p.pid ? p.pid : "—"}
                    </TableCell>
                    <TableCell className="text-muted-foreground">{p.user}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            Web logs
            <Badge variant={logs?.cloudflareOK ? "default" : "outline"}>
              {logs?.cloudflareOK ? "Cloudflare real IP" : "Real IP pending"}
            </Badge>
            <Badge variant={logs?.goaccess ? "default" : "outline"}>
              {logs?.goaccess ? "GoAccess" : "GoAccess not installed"}
            </Badge>
          </CardTitle>
        </CardHeader>
        <Separator />
        <CardContent className="flex flex-col gap-6 pt-4">
          <div className="grid gap-6 md:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="log-days">Log retention (days)</Label>
              <p className="text-xs text-muted-foreground">
                Rotate nginx and Apache per-site logs daily. Files older than this are deleted.
                Default is 90.
              </p>
              <div className="flex items-center gap-2">
                <Input
                  id="log-days"
                  type="number"
                  min={1}
                  max={3650}
                  className="w-32"
                  value={days}
                  onChange={(e) => setDays(Number(e.target.value) || 90)}
                />
                <Button disabled={logBusy === "save"} onClick={() => void saveRetention()}>
                  {logBusy === "save" ? "Saving…" : "Save"}
                </Button>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              <Label>Cloudflare visitor IP</Label>
              <p className="text-xs text-muted-foreground">
                nginx real_ip uses CF-Connecting-IP. Prefixes refresh every day
                {logs?.cloudflareUpdated
                  ? ` · last ${logs.cloudflareUpdated.replace("T", " ").replace("Z", " UTC")}`
                  : ""}
                {logs?.cloudflarePrefixes ? ` · ${logs.cloudflarePrefixes} networks loaded` : ""}.
              </p>
              <div>
                <Button
                  variant="outline"
                  disabled={logBusy === "cf"}
                  onClick={() => void refreshCF()}
                >
                  {logBusy === "cf" ? "Updating…" : "Update Cloudflare IPs now"}
                </Button>
              </div>
            </div>
          </div>
          {logMsg ? <p className="text-sm text-muted-foreground">{logMsg}</p> : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Top processes</CardTitle>
        </CardHeader>
        <Separator />
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>PID</TableHead>
                <TableHead>User</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>CPU</TableHead>
                <TableHead>RSS</TableHead>
                <TableHead>Mem</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.top.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-muted-foreground">
                    No processes
                  </TableCell>
                </TableRow>
              ) : (
                data.top.map((p) => (
                  <TableRow key={p.pid}>
                    <TableCell className="tabular-nums text-muted-foreground">{p.pid}</TableCell>
                    <TableCell>{p.user}</TableCell>
                    <TableCell className="font-medium">{p.name}</TableCell>
                    <TableCell className="tabular-nums">{p.cpu.toFixed(1)}%</TableCell>
                    <TableCell className="tabular-nums">{formatBytes(p.memory)}</TableCell>
                    <TableCell className="tabular-nums">{p.memPct.toFixed(1)}%</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>User usage</CardTitle>
        </CardHeader>
        <Separator />
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>User</TableHead>
                <TableHead>PHP</TableHead>
                <TableHead>Processes</TableHead>
                <TableHead>RAM</TableHead>
                <TableHead>CPU</TableHead>
                <TableHead>Disk</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(data.users || []).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="text-center text-muted-foreground">
                    No hosting users found.
                  </TableCell>
                </TableRow>
              ) : (
                (data.users || []).map((u) => (
                  <TableRow key={u.user}>
                    <TableCell className="font-medium">{u.user}</TableCell>
                    <TableCell className="tabular-nums">{u.phpProcesses}</TableCell>
                    <TableCell className="tabular-nums">{u.processes}</TableCell>
                    <TableCell className="tabular-nums">
                      {formatBytes(u.memory)} ({u.memPct.toFixed(1)}%)
                    </TableCell>
                    <TableCell className="tabular-nums">{u.cpu.toFixed(1)}%</TableCell>
                    <TableCell className="tabular-nums">{formatBytes(u.diskUsed)}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
