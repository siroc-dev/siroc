import { useEffect, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";

import { api } from "@/lib/api";
import { formatPanelTime } from "@/lib/panelTime";
import { Button } from "@/beta/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/beta/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/beta/components/ui/dialog";
import { Input } from "@/beta/components/ui/input";
import { Label } from "@/beta/components/ui/label";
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

import { errMsg, type HostRow } from "./types";

type Draft = { id: number; ip: string; names: string };

function splitNames(raw: string) {
  return raw
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function hostWhen(raw?: string) {
  return formatPanelTime(raw) || "—";
}

export function HostsTab() {
  const [rows, setRows] = useState<HostRow[] | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);

  async function load() {
    try {
      const data = await api.get<{ entries?: HostRow[] }>("/api/sysops/hosts");
      setRows(data.entries || []);
    } catch (e) {
      setRows((prev) => prev ?? []);
      setErr(errMsg(e));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function save() {
    if (!draft) return;
    const names = splitNames(draft.names);
    if (!draft.ip.trim() || !names.length) {
      setErr("Enter an IP address and at least one hostname");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      const body = { ip: draft.ip.trim(), names };
      const data =
        draft.id > 0
          ? await api.put<{ entries?: HostRow[] }>(`/api/sysops/hosts/${draft.id}`, body)
          : await api.post<{ entries?: HostRow[] }>("/api/sysops/hosts", body);
      setRows(data.entries || []);
      setDraft(null);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove(row: HostRow) {
    if (!window.confirm(`Delete ${row.names.join(" ")}? ${row.ip} will be removed from /etc/hosts.`)) {
      return;
    }
    setBusy(true);
    setErr("");
    try {
      const data = await api.delete<{ entries?: HostRow[] }>(`/api/sysops/hosts/${row.id}`);
      setRows(data.entries || []);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Hosts</CardTitle>
        <CardAction>
          <Button
            size="sm"
            disabled={rows === null || busy}
            onClick={() => setDraft({ id: 0, ip: "", names: "" })}
          >
            <Plus data-icon="inline-start" />
            Add
          </Button>
        </CardAction>
      </CardHeader>
      <Separator />
      <CardContent className="flex flex-col gap-3">
        <p className="text-xs text-muted-foreground">
          Address lines in /etc/hosts. A row added here records when it was created and is put back if
          the system rewrites this file on boot.
        </p>
        {err ? <p className="text-sm text-destructive">{err}</p> : null}
        {rows === null ? (
          <div className="flex flex-col gap-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-48">IP address</TableHead>
                <TableHead>Hostnames</TableHead>
                <TableHead className="w-48">Created</TableHead>
                <TableHead className="w-24" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-center text-muted-foreground">
                    No host entries
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="font-mono">{row.ip}</TableCell>
                    <TableCell>{row.names.join(" ")}</TableCell>
                    <TableCell className="text-muted-foreground">{hostWhen(row.created)}</TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Edit"
                          disabled={busy}
                          onClick={() =>
                            setDraft({ id: row.id, ip: row.ip, names: row.names.join(" ") })
                          }
                        >
                          <Pencil />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Delete"
                          className="text-destructive"
                          disabled={busy}
                          onClick={() => void remove(row)}
                        >
                          <Trash2 />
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

      <Dialog open={!!draft} onOpenChange={(v) => !v && !busy && setDraft(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{draft && draft.id > 0 ? "Edit host" : "Add host"}</DialogTitle>
            <DialogDescription>An address line written to /etc/hosts.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="host-ip">IP address</Label>
              <Input
                id="host-ip"
                placeholder="10.0.0.5"
                value={draft?.ip || ""}
                onChange={(e) => setDraft((d) => (d ? { ...d, ip: e.target.value } : d))}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="host-names">Hostnames</Label>
              <Input
                id="host-names"
                placeholder="db.internal cache.internal"
                value={draft?.names || ""}
                onChange={(e) => setDraft((d) => (d ? { ...d, names: e.target.value } : d))}
              />
              <p className="text-xs text-muted-foreground">Separate names with a space or comma.</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraft(null)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={() => void save()} disabled={busy}>
              {busy ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
