import { useEffect, useState } from "react";
import { Activity, Cpu, Database, Globe, HardDrive, MemoryStick, Timer, Users } from "lucide-react";

import { api } from "@/lib/api";
import { formatBytes, type UserUsage } from "@/lib/usage";
import { StatCard } from "@/beta/components/stat-card";
import { Card, CardContent, CardHeader, CardTitle } from "@/beta/components/ui/card";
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

type Dash = {
  accounts: number;
  sites: number;
  databases: number;
  agentOk: boolean;
  cpuPercent?: number;
  cpuCores?: number;
  memUsed?: number;
  memTotal?: number;
  memPercent?: number;
  diskPercent?: number;
  diskUsed?: number;
  diskTotal?: number;
  load1?: number;
  uptimeSec?: number;
};

function uptime(sec: number) {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${m}m`;
  return `${m}m`;
}

export function DashboardPage() {
  const [data, setData] = useState<Dash | null>(null);
  const [users, setUsers] = useState<UserUsage[]>([]);

  useEffect(() => {
    let stop = false;
    async function load() {
      try {
        const [d, u] = await Promise.all([
          api.get<Dash>("/api/dashboard"),
          api.get<UserUsage[]>("/api/usage").catch(() => [] as UserUsage[]),
        ]);
        if (!stop) {
          setData(d);
          setUsers(u || []);
        }
      } catch {
        /* keep last good data */
      }
    }
    void load();
    const t = window.setInterval(load, 5000);
    return () => {
      stop = true;
      window.clearInterval(t);
    };
  }, []);

  if (!data) {
    return (
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-28 w-full rounded-xl" />
        ))}
      </div>
    );
  }

  const topUsers = [...users].sort((a, b) => b.diskUsed - a.diskUsed).slice(0, 6);

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          icon={Cpu}
          label="CPU"
          value={`${Math.round(data.cpuPercent || 0)}%`}
          sub={`${data.cpuCores || 0} cores · load ${(data.load1 || 0).toFixed(2)}`}
          percent={data.cpuPercent || 0}
        />
        <StatCard
          icon={MemoryStick}
          label="Memory"
          value={formatBytes(data.memUsed || 0)}
          sub={`of ${formatBytes(data.memTotal || 0)}`}
          percent={data.memPercent || 0}
        />
        <StatCard
          icon={HardDrive}
          label="Disk"
          value={`${Math.round(data.diskPercent || 0)}%`}
          sub={`${formatBytes(data.diskUsed || 0)} of ${formatBytes(data.diskTotal || 0)}`}
          percent={data.diskPercent || 0}
        />
        <StatCard
          icon={Timer}
          label="Uptime"
          value={uptime(data.uptimeSec || 0)}
          sub={data.agentOk ? "agent connected" : "agent offline"}
          percent={100}
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard icon={Users} label="Accounts" value={String(data.accounts)} />
        <StatCard icon={Globe} label="Websites" value={String(data.sites)} />
        <StatCard icon={Database} label="Databases" value={String(data.databases)} />
        <StatCard
          icon={Activity}
          label="Load (1m)"
          value={(data.load1 || 0).toFixed(2)}
        />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Accounts by disk</CardTitle>
        </CardHeader>
        <Separator />
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>User</TableHead>
                <TableHead>Disk</TableHead>
                <TableHead>CPU</TableHead>
                <TableHead>Memory</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {topUsers.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-center text-muted-foreground">
                    No usage data yet
                  </TableCell>
                </TableRow>
              ) : (
                topUsers.map((u) => (
                  <TableRow key={u.user}>
                    <TableCell className="font-medium">{u.user}</TableCell>
                    <TableCell className="tabular-nums">{formatBytes(u.diskUsed)}</TableCell>
                    <TableCell className="tabular-nums">{u.cpu.toFixed(1)}%</TableCell>
                    <TableCell className="tabular-nums">{formatBytes(u.memory)}</TableCell>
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
