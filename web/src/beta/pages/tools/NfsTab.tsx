import { useEffect, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";

import { api } from "@/lib/api";
import { Badge } from "@/beta/components/ui/badge";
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

import {
  errMsg,
  type NFSChoice,
  type NFSExport,
  type NFSMount,
  type NFSOption,
  type NFSStatus,
} from "./types";

type ExportDraft = {
  id: number;
  path: string;
  client: string;
  flags: string[];
  anonUid: string;
  anonGid: string;
  fsid: string;
};
type MountDraft = {
  id: number;
  source: string;
  mountPoint: string;
  flags: string[];
  nfsvers: string;
  proto: string;
  timeo: string;
  retrans: string;
  rsize: string;
  wsize: string;
  persist: boolean;
  mountNow: boolean;
};

function toggleFlag(options: NFSOption[], selected: string[], opt: NFSOption, on: boolean) {
  let next = selected.filter((key) => key !== opt.key);
  if (on) {
    if (opt.exclusive && opt.group) {
      const same = new Set(options.filter((i) => i.group === opt.group).map((i) => i.key));
      next = next.filter((key) => !same.has(key));
    }
    next.push(opt.key);
  }
  return next;
}

// Inlined option toggle list (Classic uses the Ant OptionList primitive).
function OptionToggles({
  options,
  value,
  onChange,
}: {
  options: NFSOption[];
  value: string[];
  onChange: (next: string[]) => void;
}) {
  if (!options.length) return null;
  return (
    <div className="flex flex-col gap-2">
      {options.map((opt) => (
        <div key={opt.key} className="flex items-start justify-between gap-3">
          <div className="flex flex-col gap-0.5">
            <Label className="font-normal">{opt.label}</Label>
            <span className="text-xs text-muted-foreground">{opt.detail}</span>
          </div>
          <Switch
            checked={value.includes(opt.key)}
            onCheckedChange={(on) => onChange(toggleFlag(options, value, opt, on))}
          />
        </div>
      ))}
    </div>
  );
}

function exportText(row: NFSExport) {
  const parts = [...(row.options || [])];
  if (row.anonUid) parts.push(`anonuid=${row.anonUid}`);
  if (row.anonGid) parts.push(`anongid=${row.anonGid}`);
  if (row.fsid) parts.push(`fsid=${row.fsid}`);
  if (row.extra?.length) parts.push(...row.extra);
  return parts.join(", ") || "—";
}

function mountText(row: NFSMount) {
  const parts = [...(row.options || [])];
  if (row.nfsvers) parts.push(`nfsvers=${row.nfsvers}`);
  if (row.proto) parts.push(`proto=${row.proto}`);
  if (row.timeo) parts.push(`timeo=${row.timeo}`);
  if (row.retrans) parts.push(`retrans=${row.retrans}`);
  if (row.rsize) parts.push(`rsize=${row.rsize}`);
  if (row.wsize) parts.push(`wsize=${row.wsize}`);
  return parts.join(", ") || "defaults";
}

function choiceDetail(choices: NFSChoice[], value: string) {
  return choices.find((item) => item.value === value)?.detail || "";
}

function num(v: string) {
  const n = Number(v);
  return v.trim() && Number.isFinite(n) ? n : 0;
}

export function NfsTab() {
  const [st, setSt] = useState<NFSStatus | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [share, setShare] = useState<ExportDraft | null>(null);
  const [mnt, setMnt] = useState<MountDraft | null>(null);

  async function load() {
    try {
      setSt(await api.get<NFSStatus>("/api/sysops/nfs"));
    } catch (e) {
      setErr(errMsg(e));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function run(work: () => Promise<NFSStatus>) {
    setBusy(true);
    setErr("");
    try {
      const data = await work();
      setSt(data);
      if (data.message) setErr(data.message);
      return true;
    } catch (e) {
      setErr(errMsg(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function saveShare() {
    if (!share) return;
    const body = {
      path: share.path.trim(),
      client: share.client.trim(),
      options: share.flags,
      anonUid: share.anonUid.trim(),
      anonGid: share.anonGid.trim(),
      fsid: share.fsid.trim(),
    };
    const ok = await run(() =>
      share.id > 0
        ? api.put<NFSStatus>(`/api/sysops/nfs/exports/${share.id}`, body)
        : api.post<NFSStatus>("/api/sysops/nfs/exports", body),
    );
    if (ok) setShare(null);
  }

  async function saveMount() {
    if (!mnt) return;
    const body = {
      source: mnt.source.trim(),
      mountPoint: mnt.mountPoint.trim(),
      options: mnt.flags,
      nfsvers: mnt.nfsvers,
      proto: mnt.proto,
      timeo: num(mnt.timeo),
      retrans: num(mnt.retrans),
      rsize: num(mnt.rsize),
      wsize: num(mnt.wsize),
      persist: mnt.persist,
      mountNow: mnt.mountNow,
    };
    const ok = await run(() =>
      mnt.id > 0
        ? api.put<NFSStatus>(`/api/sysops/nfs/mounts/${mnt.id}`, body)
        : api.post<NFSStatus>("/api/sysops/nfs/mounts", body),
    );
    if (ok) setMnt(null);
  }

  const versions = st?.versions || [];
  const protos = st?.protos || [];

  if (!st) {
    return (
      <div className="flex flex-col gap-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-12 w-full" />
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {err ? <p className="text-sm text-destructive">{err}</p> : null}

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <CardTitle>NFS server</CardTitle>
            {st.installed ? (
              st.active ? (
                <Badge>Running</Badge>
              ) : (
                <Badge variant="outline">Stopped</Badge>
              )
            ) : (
              <Badge variant="outline">Not installed</Badge>
            )}
          </div>
          <CardAction className="flex flex-wrap gap-2">
            {st.installed ? (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy || st.active}
                  onClick={() =>
                    void run(() => api.post<NFSStatus>("/api/sysops/nfs/service", { action: "start" }))
                  }
                >
                  Start
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy || !st.active}
                  onClick={() =>
                    void run(() =>
                      api.post<NFSStatus>("/api/sysops/nfs/service", { action: "restart" }),
                    )
                  }
                >
                  Restart
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  disabled={busy || !st.active}
                  onClick={() => {
                    if (
                      window.confirm(
                        "Stop NFS? Clients lose this server until it starts again. Saved shares stay in /etc/exports.",
                      )
                    ) {
                      void run(() =>
                        api.post<NFSStatus>("/api/sysops/nfs/service", { action: "stop" }),
                      );
                    }
                  }}
                >
                  Stop
                </Button>
              </>
            ) : (
              <Button
                size="sm"
                disabled={busy}
                onClick={() => void run(() => api.post<NFSStatus>("/api/sysops/nfs/install"))}
              >
                Install NFS
              </Button>
            )}
          </CardAction>
        </CardHeader>
        <Separator />
        <CardContent className="flex flex-col gap-3">
          <p className="text-xs text-muted-foreground">
            Each row is one client of a directory in /etc/exports. Saving publishes it with exportfs.
          </p>
          <div>
            <Button
              size="sm"
              disabled={busy}
              onClick={() =>
                setShare({
                  id: 0,
                  path: "",
                  client: "",
                  flags: ["rw", "sync", "root_squash", "no_subtree_check", "secure"],
                  anonUid: "",
                  anonGid: "",
                  fsid: "",
                })
              }
            >
              <Plus data-icon="inline-start" />
              Add share
            </Button>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Directory</TableHead>
                <TableHead className="w-48">Client</TableHead>
                <TableHead>Options</TableHead>
                <TableHead className="w-24" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {(st.exports || []).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-center text-muted-foreground">
                    No NFS shares
                  </TableCell>
                </TableRow>
              ) : (
                (st.exports || []).map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="font-mono">{row.path}</TableCell>
                    <TableCell>{row.client}</TableCell>
                    <TableCell className="text-muted-foreground">{exportText(row)}</TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Edit"
                          disabled={busy}
                          onClick={() =>
                            setShare({
                              id: row.id,
                              path: row.path,
                              client: row.client,
                              flags: row.options || [],
                              anonUid: row.anonUid || "",
                              anonGid: row.anonGid || "",
                              fsid: row.fsid || "",
                            })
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
                          onClick={() => {
                            if (
                              window.confirm(
                                `Delete ${row.client}? ${row.path} will no longer be exported to this client.`,
                              )
                            ) {
                              void run(() =>
                                api.delete<NFSStatus>(`/api/sysops/nfs/exports/${row.id}`),
                              );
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
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>NFS mounts</CardTitle>
        </CardHeader>
        <Separator />
        <CardContent className="flex flex-col gap-3">
          <p className="text-xs text-muted-foreground">
            Mount a remote export on this server. Options are written to the mount command and, if you
            keep it, to /etc/fstab.
          </p>
          <div>
            <Button
              size="sm"
              disabled={busy}
              onClick={() =>
                setMnt({
                  id: 0,
                  source: "",
                  mountPoint: "",
                  flags: ["hard", "_netdev"],
                  nfsvers: "4.2",
                  proto: "tcp",
                  timeo: "",
                  retrans: "",
                  rsize: "",
                  wsize: "",
                  persist: true,
                  mountNow: true,
                })
              }
            >
              <Plus data-icon="inline-start" />
              Add mount
            </Button>
          </div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Source</TableHead>
                <TableHead>Mount point</TableHead>
                <TableHead>Options</TableHead>
                <TableHead className="w-32">State</TableHead>
                <TableHead className="w-40" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {(st.mounts || []).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center text-muted-foreground">
                    No NFS mounts
                  </TableCell>
                </TableRow>
              ) : (
                (st.mounts || []).map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="font-mono">{row.source}</TableCell>
                    <TableCell className="font-mono">{row.mountPoint}</TableCell>
                    <TableCell className="text-muted-foreground">{mountText(row)}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap items-center gap-1">
                        {row.mounted ? (
                          <Badge>Mounted</Badge>
                        ) : (
                          <Badge variant="outline">Not mounted</Badge>
                        )}
                        {row.persisted ? <Badge variant="secondary">fstab</Badge> : null}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Edit"
                          disabled={busy}
                          onClick={() =>
                            setMnt({
                              id: row.id,
                              source: row.source,
                              mountPoint: row.mountPoint,
                              flags: row.options || [],
                              nfsvers: row.nfsvers || "",
                              proto: row.proto || "",
                              timeo: row.timeo ? String(row.timeo) : "",
                              retrans: row.retrans ? String(row.retrans) : "",
                              rsize: row.rsize ? String(row.rsize) : "",
                              wsize: row.wsize ? String(row.wsize) : "",
                              persist: row.persisted,
                              mountNow: row.mounted,
                            })
                          }
                        >
                          <Pencil />
                        </Button>
                        {row.mounted ? (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            onClick={() =>
                              void run(() =>
                                api.post<NFSStatus>(`/api/sysops/nfs/mounts/${row.id}/unmount`),
                              )
                            }
                          >
                            Unmount
                          </Button>
                        ) : (
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={busy}
                            onClick={() =>
                              void run(() =>
                                api.post<NFSStatus>(`/api/sysops/nfs/mounts/${row.id}/mount`),
                              )
                            }
                          >
                            Mount
                          </Button>
                        )}
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          aria-label="Delete"
                          className="text-destructive"
                          disabled={busy}
                          onClick={() => {
                            if (
                              window.confirm(
                                `Delete ${row.mountPoint}? This unmounts the share and removes its fstab line.`,
                              )
                            ) {
                              void run(() =>
                                api.delete<NFSStatus>(`/api/sysops/nfs/mounts/${row.id}`),
                              );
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
        </CardContent>
      </Card>

      {/* Share dialog */}
      <Dialog open={!!share} onOpenChange={(v) => !v && !busy && setShare(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{share && share.id > 0 ? "Edit share" : "Add share"}</DialogTitle>
            <DialogDescription>Publish a directory with exportfs.</DialogDescription>
          </DialogHeader>
          <div className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto">
            <div className="flex flex-col gap-2">
              <Label htmlFor="sh-path">Directory</Label>
              <Input
                id="sh-path"
                placeholder="/srv/share"
                value={share?.path || ""}
                onChange={(e) => setShare((d) => (d ? { ...d, path: e.target.value } : d))}
              />
              <span className="text-xs text-muted-foreground">
                Absolute directory on this server. System paths such as /etc are refused.
              </span>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="sh-client">Client</Label>
              <Input
                id="sh-client"
                placeholder="10.0.0.0/24"
                value={share?.client || ""}
                onChange={(e) => setShare((d) => (d ? { ...d, client: e.target.value } : d))}
              />
              <span className="text-xs text-muted-foreground">
                Who may mount it: an address, a network, a hostname, or * for everyone.
              </span>
            </div>
            <OptionToggles
              options={st.exportOptions || []}
              value={share?.flags || []}
              onChange={(flags) => setShare((d) => (d ? { ...d, flags } : d))}
            />
            <div className="flex flex-col gap-2">
              <Label htmlFor="sh-uid">Squash user id</Label>
              <Input
                id="sh-uid"
                placeholder="65534"
                value={share?.anonUid || ""}
                onChange={(e) => setShare((d) => (d ? { ...d, anonUid: e.target.value } : d))}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="sh-gid">Squash group id</Label>
              <Input
                id="sh-gid"
                placeholder="65534"
                value={share?.anonGid || ""}
                onChange={(e) => setShare((d) => (d ? { ...d, anonGid: e.target.value } : d))}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="sh-fsid">FSID</Label>
              <Input
                id="sh-fsid"
                placeholder="0"
                value={share?.fsid || ""}
                onChange={(e) => setShare((d) => (d ? { ...d, fsid: e.target.value } : d))}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShare(null)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={() => void saveShare()} disabled={busy}>
              {busy ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Mount dialog */}
      <Dialog open={!!mnt} onOpenChange={(v) => !v && !busy && setMnt(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{mnt && mnt.id > 0 ? "Edit mount" : "Add mount"}</DialogTitle>
            <DialogDescription>Mount a remote export on this server.</DialogDescription>
          </DialogHeader>
          <div className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto">
            <div className="flex flex-col gap-2">
              <Label htmlFor="mn-source">Source</Label>
              <Input
                id="mn-source"
                placeholder="10.0.0.5:/srv/share"
                value={mnt?.source || ""}
                onChange={(e) => setMnt((d) => (d ? { ...d, source: e.target.value } : d))}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="mn-point">Mount point</Label>
              <Input
                id="mn-point"
                placeholder="/mnt/share"
                value={mnt?.mountPoint || ""}
                onChange={(e) => setMnt((d) => (d ? { ...d, mountPoint: e.target.value } : d))}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="mn-vers">NFS version</Label>
              <NativeSelect
                id="mn-vers"
                value={mnt?.nfsvers ?? ""}
                onChange={(e) => setMnt((d) => (d ? { ...d, nfsvers: e.target.value } : d))}
              >
                {versions.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </NativeSelect>
              <span className="text-xs text-muted-foreground">
                {choiceDetail(versions, mnt?.nfsvers || "")}
              </span>
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="mn-proto">Protocol</Label>
              <NativeSelect
                id="mn-proto"
                value={mnt?.proto ?? ""}
                onChange={(e) => setMnt((d) => (d ? { ...d, proto: e.target.value } : d))}
              >
                {protos.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </NativeSelect>
              <span className="text-xs text-muted-foreground">
                {choiceDetail(protos, mnt?.proto || "")}
              </span>
            </div>
            <OptionToggles
              options={st.mountOptions || []}
              value={mnt?.flags || []}
              onChange={(flags) => setMnt((d) => (d ? { ...d, flags } : d))}
            />
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-2">
                <Label htmlFor="mn-timeo">Timeout</Label>
                <Input
                  id="mn-timeo"
                  type="number"
                  placeholder="Default"
                  value={mnt?.timeo ?? ""}
                  onChange={(e) => setMnt((d) => (d ? { ...d, timeo: e.target.value } : d))}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="mn-retrans">Retries</Label>
                <Input
                  id="mn-retrans"
                  type="number"
                  placeholder="Default"
                  value={mnt?.retrans ?? ""}
                  onChange={(e) => setMnt((d) => (d ? { ...d, retrans: e.target.value } : d))}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="mn-rsize">Read size</Label>
                <Input
                  id="mn-rsize"
                  type="number"
                  placeholder="Default"
                  value={mnt?.rsize ?? ""}
                  onChange={(e) => setMnt((d) => (d ? { ...d, rsize: e.target.value } : d))}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="mn-wsize">Write size</Label>
                <Input
                  id="mn-wsize"
                  type="number"
                  placeholder="Default"
                  value={mnt?.wsize ?? ""}
                  onChange={(e) => setMnt((d) => (d ? { ...d, wsize: e.target.value } : d))}
                />
              </div>
            </div>
            <div className="flex items-center justify-between gap-3">
              <div className="flex flex-col gap-0.5">
                <Label htmlFor="mn-now">Mount now</Label>
                <span className="text-xs text-muted-foreground">Attach the share immediately.</span>
              </div>
              <Switch
                id="mn-now"
                checked={!!mnt?.mountNow}
                onCheckedChange={(mountNow) => setMnt((d) => (d ? { ...d, mountNow } : d))}
              />
            </div>
            <div className="flex items-center justify-between gap-3">
              <div className="flex flex-col gap-0.5">
                <Label htmlFor="mn-persist">Keep after reboot</Label>
                <span className="text-xs text-muted-foreground">
                  Write a line in /etc/fstab so the share mounts at boot.
                </span>
              </div>
              <Switch
                id="mn-persist"
                checked={!!mnt?.persist}
                onCheckedChange={(persist) => setMnt((d) => (d ? { ...d, persist } : d))}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMnt(null)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={() => void saveMount()} disabled={busy}>
              {busy ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
