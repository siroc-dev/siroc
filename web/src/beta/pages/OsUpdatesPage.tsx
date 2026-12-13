import { useEffect, useState } from "react";
import { Download, RefreshCw, TriangleAlert } from "lucide-react";

import { api } from "@/lib/api";
import { formatPanelTime } from "@/lib/panelTime";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/beta/components/ui/dialog";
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

type OSPackage = {
  name: string;
  current: string;
  available: string;
  source?: string;
};

type OSUpdateStatus = {
  ok: boolean;
  os?: string;
  checkedAt?: string;
  count: number;
  packages?: OSPackage[];
  message?: string;
  log?: string;
};

function errMsg(e: unknown) {
  return e instanceof Error ? e.message : "Request failed";
}

export function OsUpdatesPage() {
  const [st, setSt] = useState<OSUpdateStatus | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");
  const [confirmUpgrade, setConfirmUpgrade] = useState(false);

  useEffect(() => {
    let stop = false;
    void api
      .get<OSUpdateStatus>("/api/os/updates")
      .then((d) => !stop && setSt(d))
      .catch((e) => !stop && setErr(errMsg(e)));
    return () => {
      stop = true;
    };
  }, []);

  async function run(action: "update" | "upgrade") {
    setBusy(action);
    setErr("");
    try {
      const data = await api.post<OSUpdateStatus>("/api/os/updates", { action });
      setSt(data);
    } catch (e) {
      setErr(errMsg(e));
      void api
        .get<OSUpdateStatus>("/api/os/updates")
        .then((d) => setSt(d))
        .catch(() => undefined);
    } finally {
      setBusy("");
    }
  }

  if (!st) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-40 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  const packages = st.packages || [];

  return (
    <div className="flex flex-col gap-4">
      {err ? <p className="text-sm text-destructive">{err}</p> : null}

      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center gap-2">
            OS updates
            {st.os ? <Badge variant="outline">{st.os}</Badge> : null}
            <Badge variant={st.count ? "default" : "secondary"}>{st.count || 0} waiting</Badge>
          </CardTitle>
          <CardDescription>
            {st.checkedAt
              ? `Checked ${formatPanelTime(st.checkedAt) || st.checkedAt}. `
              : ""}
            Update runs apt-get update and refreshes this list. Upgrade runs apt-get upgrade and
            keeps existing config files. Packages installed from Software are held.
          </CardDescription>
        </CardHeader>
        <Separator />
        <CardContent className="flex flex-col gap-4 pt-4">
          {st.message ? (
            <Alert variant={st.ok === false ? "destructive" : "default"}>
              <TriangleAlert />
              <AlertTitle>{st.count ? "Updates available" : "Status"}</AlertTitle>
              <AlertDescription>{st.message}</AlertDescription>
            </Alert>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              disabled={busy === "update"}
              onClick={() => void run("update")}
            >
              <RefreshCw data-icon="inline-start" />
              {busy === "update" ? "Updating…" : "Update"}
            </Button>
            <Button
              disabled={(!st.count && busy !== "upgrade") || busy === "upgrade"}
              onClick={() => setConfirmUpgrade(true)}
            >
              <Download data-icon="inline-start" />
              {busy === "upgrade" ? "Upgrading…" : "Upgrade"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Packages</CardTitle>
        </CardHeader>
        <Separator />
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Package</TableHead>
                <TableHead>Installed</TableHead>
                <TableHead>Available</TableHead>
                <TableHead>Source</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {packages.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-center text-muted-foreground">
                    No packages waiting
                  </TableCell>
                </TableRow>
              ) : (
                packages.map((p) => (
                  <TableRow key={p.name}>
                    <TableCell className="font-medium">{p.name}</TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {p.current}
                    </TableCell>
                    <TableCell className="font-mono text-xs">{p.available}</TableCell>
                    <TableCell className="text-muted-foreground">{p.source || "—"}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {st.log ? (
        <Card>
          <CardHeader>
            <CardTitle>Upgrade log</CardTitle>
          </CardHeader>
          <Separator />
          <CardContent>
            <pre className="max-h-96 overflow-auto rounded-lg bg-muted p-3 font-mono text-xs whitespace-pre-wrap">
              {st.log}
            </pre>
          </CardContent>
        </Card>
      ) : null}

      <Dialog open={confirmUpgrade} onOpenChange={setConfirmUpgrade}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Upgrade the operating system packages?</DialogTitle>
            <DialogDescription>
              This installs every package in the list. Software installed from the panel is not in
              the list. Running services may restart.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmUpgrade(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                setConfirmUpgrade(false);
                void run("upgrade");
              }}
            >
              Upgrade
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
