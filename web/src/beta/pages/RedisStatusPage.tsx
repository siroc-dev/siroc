import { useEffect, useState } from "react";
import { Gauge, HardDrive, TriangleAlert, Users, Zap } from "lucide-react";

import { api } from "@/lib/api";
import { formatBytes } from "@/lib/usage";
import { StatCard } from "@/beta/components/stat-card";
import { StatusBadge, type RedisState } from "@/beta/components/status-badge";
import { Alert, AlertDescription, AlertTitle } from "@/beta/components/ui/alert";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/beta/components/ui/card";
import { Progress } from "@/beta/components/ui/progress";
import { Separator } from "@/beta/components/ui/separator";
import { Skeleton } from "@/beta/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/beta/components/ui/table";

type RedisStatusData = {
  installed: boolean;
  active: boolean;
  ready: boolean;
  usedMemory: number;
  usedMemoryHuman?: string;
  maxMemory: number;
  opsPerSec: number;
  connectedClients: number;
  blockedClients: number;
  hitRate: number;
  keys: number;
};

type UserRedis = {
  username: string;
  enabled: boolean;
  active?: boolean;
  port?: number;
  maxMemoryMB?: number;
  usedMemoryMB?: number;
};

function instState(r: UserRedis): RedisState {
  if (!r.enabled) return "off";
  return r.active ? "running" : "down";
}

export function RedisStatusPage() {
  const [status, setStatus] = useState<RedisStatusData | null>(null);
  const [instances, setInstances] = useState<UserRedis[]>([]);

  useEffect(() => {
    let stop = false;
    async function load() {
      try {
        const [st, rows] = await Promise.all([
          api.get<RedisStatusData>("/api/redis/status"),
          api.get<UserRedis[]>("/api/accounts/redis").catch(() => [] as UserRedis[]),
        ]);
        if (stop) return;
        setStatus(st);
        setInstances((rows || []).filter((r) => r.enabled));
      } catch {
        /* keep last good data */
      }
    }
    void load();
    const t = window.setInterval(load, 2500);
    return () => {
      stop = true;
      window.clearInterval(t);
    };
  }, []);

  if (!status) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-28 w-full rounded-xl" />
        ))}
      </div>
    );
  }

  const memPct = status.maxMemory ? (status.usedMemory / status.maxMemory) * 100 : 0;
  const running = instances.filter((i) => i.active).length;
  const hasDown = instances.some((i) => i.enabled && !i.active);

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          icon={HardDrive}
          label="Memory"
          value={status.usedMemoryHuman || formatBytes(status.usedMemory)}
          sub={status.maxMemory ? `of ${formatBytes(status.maxMemory)}` : "no limit"}
          percent={status.maxMemory ? memPct : undefined}
        />
        <StatCard
          icon={Gauge}
          label="Ops / sec"
          value={status.opsPerSec.toLocaleString()}
          sub="shared instance"
        />
        <StatCard
          icon={Users}
          label="Clients"
          value={String(status.connectedClients)}
          sub={`${status.blockedClients} blocked · ${status.keys.toLocaleString()} keys`}
        />
        <StatCard
          icon={Zap}
          label="Hit rate"
          value={`${status.hitRate.toFixed(1)}%`}
          percent={Math.min(100, status.hitRate)}
        />
      </div>

      {hasDown ? (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertTitle>One or more instances are enabled but not running</AlertTitle>
          <AlertDescription>
            Re-save the account to restart it, or check the server with
            <span className="font-mono"> systemctl status redis-siroc@USER</span>.
          </AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Per-account instances</CardTitle>
          <CardDescription>
            {running} / {instances.length} running
          </CardDescription>
        </CardHeader>
        <Separator />
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Account</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Port</TableHead>
                <TableHead className="w-64">Memory</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {instances.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-center text-muted-foreground">
                    No per-account instances
                  </TableCell>
                </TableRow>
              ) : (
                instances.map((i) => {
                  const used = i.usedMemoryMB ?? 0;
                  const limit = i.maxMemoryMB ?? 0;
                  return (
                    <TableRow key={i.username}>
                      <TableCell className="font-medium">{i.username}</TableCell>
                      <TableCell>
                        <StatusBadge state={instState(i)} />
                      </TableCell>
                      <TableCell className="font-mono text-muted-foreground">
                        {i.port || "—"}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-1.5">
                          <span className="text-xs text-muted-foreground tabular-nums">
                            {i.active ? used : "—"} / {limit} MB
                          </span>
                          <Progress value={i.active && limit ? (used / limit) * 100 : 0} />
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
