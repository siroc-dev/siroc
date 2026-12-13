import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";

import { api } from "@/lib/api";
import { Alert, AlertDescription } from "@/beta/components/ui/alert";
import { Button } from "@/beta/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/beta/components/ui/card";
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

import { errMsg, type Fail2banBan, type SysStatus } from "./types";

export function ThreatsTab() {
  const [st, setSt] = useState<SysStatus | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState<Fail2banBan | null>(null);

  async function load() {
    try {
      setSt(await api.get<SysStatus>("/api/sysops"));
    } catch (e) {
      setErr(errMsg(e));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function unban(jail: string, ip: string) {
    setBusy(true);
    setErr("");
    try {
      setSt(await api.post<SysStatus>("/api/sysops", { action: "unban", jail, ip }));
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  if (!st) {
    return (
      <div className="flex flex-col gap-2">
        {Array.from({ length: 5 }).map((_, i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </div>
    );
  }

  const f2b = st.fail2ban;
  const bans = f2b?.bans || [];

  return (
    <div className="flex flex-col gap-4">
      {err ? <p className="text-sm text-destructive">{err}</p> : null}

      <Card>
        <CardHeader>
          <CardTitle>Fail2ban</CardTitle>
        </CardHeader>
        <Separator />
        <CardContent className="flex flex-col gap-4">
          {!f2b?.installed ? (
            <Alert>
              <AlertDescription>
                Install Fail2ban from Software first. Panel login bans are on Security → Fail2ban.
              </AlertDescription>
            </Alert>
          ) : (
            <>
              {(f2b.whitelist || []).length ? (
                <p className="text-xs text-muted-foreground">
                  Whitelist: {(f2b.whitelist || []).join(", ")}. Edit on Security → Fail2ban.
                </p>
              ) : null}
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>IP</TableHead>
                    <TableHead className="w-40">Jail</TableHead>
                    <TableHead>Location</TableHead>
                    <TableHead className="w-32">ASN</TableHead>
                    <TableHead className="w-16" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {bans.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center text-muted-foreground">
                        No banned addresses.
                      </TableCell>
                    </TableRow>
                  ) : (
                    bans.map((row) => (
                      <TableRow
                        key={`${row.jail}:${row.ip}`}
                        className="cursor-pointer"
                        onClick={() => setDetail(row)}
                      >
                        <TableCell className="font-mono">{row.ip}</TableCell>
                        <TableCell>{row.jail}</TableCell>
                        <TableCell className="text-muted-foreground">
                          {row.location || "—"}
                        </TableCell>
                        <TableCell className="text-muted-foreground">{row.asn || "—"}</TableCell>
                        <TableCell>
                          <div className="flex justify-end">
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Unban ${row.ip}`}
                              className="text-destructive"
                              disabled={busy}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (window.confirm(`Unban ${row.ip}?`)) {
                                  void unban(row.jail, row.ip);
                                }
                              }}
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
            </>
          )}
        </CardContent>
      </Card>

      <Dialog open={!!detail} onOpenChange={(v) => !v && setDetail(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{detail ? detail.ip : "Banned address"}</DialogTitle>
            <DialogDescription>Details for this banned address.</DialogDescription>
          </DialogHeader>
          {detail ? (
            <dl className="grid grid-cols-[6rem_1fr] gap-x-3 gap-y-2 text-sm">
              <dt className="text-muted-foreground">IP</dt>
              <dd className="font-mono">{detail.ip}</dd>
              <dt className="text-muted-foreground">Jail</dt>
              <dd>{detail.jail}</dd>
              <dt className="text-muted-foreground">ASN</dt>
              <dd>{detail.asn || "—"}</dd>
              <dt className="text-muted-foreground">Organization</dt>
              <dd>{detail.asOrg || "—"}</dd>
              <dt className="text-muted-foreground">Location</dt>
              <dd>{detail.location || "—"}</dd>
              <dt className="text-muted-foreground">City</dt>
              <dd>{detail.city || "—"}</dd>
              <dt className="text-muted-foreground">Country</dt>
              <dd>{detail.country || "—"}</dd>
            </dl>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDetail(null)} disabled={busy}>
              Close
            </Button>
            {detail ? (
              <Button
                variant="destructive"
                disabled={busy}
                onClick={() => {
                  const d = detail;
                  if (window.confirm(`Unban ${d.ip}?`)) {
                    void unban(d.jail, d.ip);
                    setDetail(null);
                  }
                }}
              >
                <Trash2 data-icon="inline-start" />
                Delete
              </Button>
            ) : null}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
