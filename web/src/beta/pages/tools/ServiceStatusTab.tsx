import { useEffect, useMemo, useState } from "react";
import { RefreshCw, Search } from "lucide-react";

import { api } from "@/lib/api";
import { formatBytes } from "@/lib/usage";
import { Button } from "@/beta/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/beta/components/ui/card";
import { Input } from "@/beta/components/ui/input";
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
import { StatusBadge } from "@/beta/components/status-badge";

import { errMsg, type Svc } from "./types";

export function ServiceStatusTab() {
  const [svc, setSvc] = useState<Svc[] | null>(null);
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");

  async function loadSvc() {
    try {
      setSvc(await api.get<Svc[]>("/api/settings/services"));
    } catch (e) {
      setSvc((prev) => prev ?? []);
      setErr(errMsg(e));
    }
  }

  useEffect(() => {
    void loadSvc();
  }, []);

  async function toggleMonitor(row: Svc, monitor: boolean) {
    setSvc((cur) => (cur || []).map((s) => (s.name === row.name ? { ...s, monitor } : s)));
    try {
      await api.put("/api/settings/services/monitor", { name: row.name, monitor });
    } catch (e) {
      setSvc((cur) =>
        (cur || []).map((s) => (s.name === row.name ? { ...s, monitor: row.monitor } : s)),
      );
      setErr(errMsg(e));
    }
  }

  async function control(row: Svc, action: "start" | "stop" | "restart") {
    setBusy("svc:" + row.name);
    setErr("");
    try {
      await api.post("/api/software/service", { name: row.name, action });
      await loadSvc();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy("");
    }
  }

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = svc || [];
    if (!needle) return list;
    return list.filter((s) => `${s.title} ${s.name} ${s.version}`.toLowerCase().includes(needle));
  }, [svc, q]);

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2">
          <CardTitle>Service Status</CardTitle>
          <Button
            variant="outline"
            size="sm"
            disabled={svc === null}
            onClick={() => void loadSvc()}
          >
            <RefreshCw data-icon="inline-start" />
            Refresh
          </Button>
        </div>
        <CardAction className="relative w-full max-w-xs">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Please enter the service name"
            className="pl-8"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </CardAction>
      </CardHeader>
      <Separator />
      <CardContent className="flex flex-col gap-3">
        {err ? <p className="text-sm text-destructive">{err}</p> : null}
        {svc === null ? (
          <div className="flex flex-col gap-2">
            {Array.from({ length: 5 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Service Name</TableHead>
                <TableHead className="w-28">RAM</TableHead>
                <TableHead className="w-28">Processes</TableHead>
                <TableHead className="w-24">Monitor</TableHead>
                <TableHead className="w-44">Version</TableHead>
                <TableHead className="w-28">Status</TableHead>
                <TableHead className="w-48">Operate</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="text-center text-muted-foreground">
                    No services
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row) => (
                  <TableRow key={row.name}>
                    <TableCell className="font-medium">{row.title}</TableCell>
                    <TableCell className="tabular-nums">
                      {row.active && row.memory ? formatBytes(row.memory) : "—"}
                    </TableCell>
                    <TableCell className="tabular-nums">
                      {row.active && row.processes ? row.processes : "—"}
                    </TableCell>
                    <TableCell>
                      <Switch
                        checked={row.monitor}
                        onCheckedChange={(v) => void toggleMonitor(row, v)}
                      />
                    </TableCell>
                    <TableCell className="text-muted-foreground">{row.version || "—"}</TableCell>
                    <TableCell>
                      <StatusBadge state={row.active ? "running" : "down"} />
                    </TableCell>
                    <TableCell>
                      <div className="flex gap-1">
                        {row.active ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busy === "svc:" + row.name}
                            onClick={() => void control(row, "stop")}
                          >
                            Stop
                          </Button>
                        ) : (
                          <Button
                            variant="ghost"
                            size="sm"
                            disabled={busy === "svc:" + row.name}
                            onClick={() => void control(row, "start")}
                          >
                            Start
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busy === "svc:" + row.name}
                          onClick={() => void control(row, "restart")}
                        >
                          Restart
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}
