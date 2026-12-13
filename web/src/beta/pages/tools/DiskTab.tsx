import { useEffect, useState } from "react";
import { Search } from "lucide-react";

import { api } from "@/lib/api";
import { formatBytes } from "@/lib/usage";
import { Alert, AlertDescription } from "@/beta/components/ui/alert";
import { Button } from "@/beta/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/beta/components/ui/card";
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

import { errMsg, type DiskAnalysis, type RAIDStatus, type SysStatus } from "./types";

const levels = [
  { value: "1", label: "RAID 1 (mirror)", extra: "Two or more disks. Data is copied on each disk. One disk can fail." },
  { value: "0", label: "RAID 0 (stripe)", extra: "Two or more disks. Faster, and one failed disk loses everything." },
  { value: "5", label: "RAID 5 (parity)", extra: "Three or more disks. One disk can fail." },
  { value: "10", label: "RAID 10 (mirror + stripe)", extra: "Four or more disks, even count. One disk in each pair can fail." },
];

function RaidSection() {
  const [st, setSt] = useState<RAIDStatus | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [level, setLevel] = useState("1");
  const [picked, setPicked] = useState<string[]>([]);

  async function load() {
    try {
      setSt(await api.get<RAIDStatus>("/api/sysops/raid"));
    } catch (e) {
      setErr(errMsg(e));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function run(fn: () => Promise<RAIDStatus>) {
    setBusy(true);
    setErr("");
    try {
      const next = await fn();
      setSt(next);
      setPicked([]);
      if (next.message) setErr(next.message);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  const spec = levels.find((l) => l.value === level) || levels[0];
  const disks = st?.disks || [];
  const arrays = st?.arrays || [];

  return (
    <Card>
      <CardHeader>
        <CardTitle>RAID</CardTitle>
      </CardHeader>
      <Separator />
      <CardContent className="flex flex-col gap-4">
        {err ? <p className="text-sm text-destructive">{err}</p> : null}
        {!st ? (
          <Skeleton className="h-10 w-full" />
        ) : !st.installed ? (
          <div className="flex flex-col gap-3">
            <Alert>
              <AlertDescription>
                {st.message || "Install mdadm to create a software RAID array."}
              </AlertDescription>
            </Alert>
            <div>
              <Button
                disabled={busy}
                onClick={() => void run(() => api.post<RAIDStatus>("/api/sysops/raid/install"))}
              >
                Install mdadm
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Device</TableHead>
                  <TableHead className="w-28">Level</TableHead>
                  <TableHead className="w-28">State</TableHead>
                  <TableHead className="w-28">Size</TableHead>
                  <TableHead>Disks</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {arrays.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-muted-foreground">
                      No RAID arrays yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  arrays.map((row) => (
                    <TableRow key={row.device}>
                      <TableCell className="font-mono">{row.device}</TableCell>
                      <TableCell>{row.level}</TableCell>
                      <TableCell>{row.state}</TableCell>
                      <TableCell>{row.size ? formatBytes(row.size) : ""}</TableCell>
                      <TableCell className="text-muted-foreground">
                        {(row.devices || []).join(", ")}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>

            <p className="text-xs text-muted-foreground">
              Only unused disks are listed. The system disk is hidden. Creating an array erases those
              disks.
            </p>

            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-12" />
                  <TableHead>Disk</TableHead>
                  <TableHead className="w-20">Type</TableHead>
                  <TableHead className="w-28">Size</TableHead>
                  <TableHead>Model</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {disks.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-muted-foreground">
                      No unused disks.
                    </TableCell>
                  </TableRow>
                ) : (
                  disks.map((row) => (
                    <TableRow key={row.path}>
                      <TableCell>
                        <Switch
                          checked={picked.includes(row.path)}
                          onCheckedChange={(on) =>
                            setPicked((cur) =>
                              on ? [...cur, row.path] : cur.filter((p) => p !== row.path),
                            )
                          }
                        />
                      </TableCell>
                      <TableCell className="font-mono">{row.path}</TableCell>
                      <TableCell>{row.type}</TableCell>
                      <TableCell>{row.size ? formatBytes(row.size) : ""}</TableCell>
                      <TableCell className="text-muted-foreground">
                        {[row.model, row.transport].filter(Boolean).join(" · ")}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>

            <div className="flex flex-wrap items-end gap-3">
              <div className="flex w-full max-w-xs flex-col gap-2">
                <Label htmlFor="raid-level">Level</Label>
                <NativeSelect
                  id="raid-level"
                  value={level}
                  onChange={(e) => setLevel(e.target.value)}
                >
                  {levels.map((l) => (
                    <option key={l.value} value={l.value}>
                      {l.label}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <Button
                disabled={busy || !picked.length}
                onClick={() => {
                  if (
                    window.confirm(
                      `Create ${spec.label}? This erases ${picked.join(", ") || "the selected disks"}.`,
                    )
                  ) {
                    void run(() =>
                      api.post<RAIDStatus>("/api/sysops/raid", { level, devices: picked }),
                    );
                  }
                }}
              >
                Create array
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">{spec.extra}</p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function DiskTab() {
  const [st, setSt] = useState<SysStatus | null>(null);
  const [disk, setDisk] = useState<DiskAnalysis | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");

  const [device, setDevice] = useState("");
  const [mountPoint, setMountPoint] = useState("");
  const [fsType, setFsType] = useState("");
  const [keep, setKeep] = useState(true);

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

  async function apply(tag: string, body: Record<string, unknown>) {
    setBusy(tag);
    setErr("");
    try {
      setSt(await api.post<SysStatus>("/api/sysops", body));
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy("");
    }
  }

  async function scan() {
    setBusy("scan");
    setErr("");
    try {
      setDisk(await api.get<DiskAnalysis>("/api/sysops/disk"));
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy("");
    }
  }

  const filesystems = st?.diskFilesystems || [{ value: "", label: "Detect", detail: "" }];

  return (
    <div className="flex flex-col gap-4">
      {err ? <p className="text-sm text-destructive">{err}</p> : null}

      <RaidSection />

      <Card>
        <CardHeader>
          <CardTitle>Mounts</CardTitle>
        </CardHeader>
        <Separator />
        <CardContent className="flex flex-col gap-4">
          {!st ? (
            <Skeleton className="h-10 w-full" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Device</TableHead>
                  <TableHead>Mount</TableHead>
                  <TableHead className="w-24">Type</TableHead>
                  <TableHead className="w-24">Size</TableHead>
                  <TableHead className="w-20">Used</TableHead>
                  <TableHead className="w-24" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {(st.mounts || []).length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center text-muted-foreground">
                      No mounts
                    </TableCell>
                  </TableRow>
                ) : (
                  (st.mounts || []).map((m) => (
                    <TableRow key={m.mountPoint}>
                      <TableCell className="font-mono">{m.device}</TableCell>
                      <TableCell className="font-mono">{m.mountPoint}</TableCell>
                      <TableCell>{m.fsType}</TableCell>
                      <TableCell>{m.size}</TableCell>
                      <TableCell>{m.usePct}</TableCell>
                      <TableCell>
                        {m.mountPoint !== "/" ? (
                          <div className="flex justify-end">
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={busy !== ""}
                              onClick={() =>
                                void apply("umount", { action: "umount", mountPoint: m.mountPoint })
                              }
                            >
                              Unmount
                            </Button>
                          </div>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          )}

          <Separator />

          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="mount-device">Device</Label>
              <Input
                id="mount-device"
                placeholder="/dev/sdb1"
                value={device}
                onChange={(e) => setDevice(e.target.value)}
              />
              <span className="text-xs text-muted-foreground">
                A disk such as /dev/sdb1, or UUID=… from blkid.
              </span>
            </div>
            {fsType !== "swap" ? (
              <div className="flex flex-col gap-2">
                <Label htmlFor="mount-point">Mount point</Label>
                <Input
                  id="mount-point"
                  placeholder="/mnt/data"
                  value={mountPoint}
                  onChange={(e) => setMountPoint(e.target.value)}
                />
                <span className="text-xs text-muted-foreground">
                  Directory on this server. It is created if it does not exist.
                </span>
              </div>
            ) : null}
            <div className="flex flex-col gap-2">
              <Label htmlFor="mount-fs">Filesystem</Label>
              <NativeSelect
                id="mount-fs"
                value={fsType}
                onChange={(e) => setFsType(e.target.value)}
              >
                {filesystems.map((item) => (
                  <option key={item.value} value={item.value}>
                    {item.label}
                  </option>
                ))}
              </NativeSelect>
              <span className="text-xs text-muted-foreground">
                {filesystems.find((item) => item.value === fsType)?.detail}
              </span>
            </div>
            <div className="flex items-center justify-between gap-3">
              <div className="flex flex-col gap-0.5">
                <Label htmlFor="mount-keep">Keep after reboot</Label>
                <span className="text-xs text-muted-foreground">
                  Write a line in /etc/fstab so this disk mounts at boot.
                </span>
              </div>
              <Switch id="mount-keep" checked={keep} onCheckedChange={setKeep} />
            </div>
            <div>
              <Button
                disabled={busy !== ""}
                onClick={() =>
                  void apply("mount", {
                    action: "mount",
                    persist: keep,
                    device,
                    mountPoint: fsType === "swap" ? "none" : mountPoint,
                    fsType,
                    options: "",
                  })
                }
              >
                Mount
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Analysis</CardTitle>
          <CardAction>
            <Button variant="outline" size="sm" disabled={busy === "scan"} onClick={() => void scan()}>
              <Search data-icon="inline-start" />
              Scan
            </Button>
          </CardAction>
        </CardHeader>
        <Separator />
        <CardContent className="flex flex-col gap-4">
          {disk?.message ? (
            <Alert>
              <AlertDescription>{disk.message}</AlertDescription>
            </Alert>
          ) : null}
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">Largest directories</p>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Path</TableHead>
                  <TableHead className="w-32">Size</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(disk?.trees || []).length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={2} className="text-center text-muted-foreground">
                      No data yet
                    </TableCell>
                  </TableRow>
                ) : (
                  (disk?.trees || []).map((r) => (
                    <TableRow key={r.path}>
                      <TableCell className="font-mono">{r.path}</TableCell>
                      <TableCell className="tabular-nums">{formatBytes(r.size)}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium">Largest files</p>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Path</TableHead>
                  <TableHead className="w-32">Size</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(disk?.largest || []).length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={2} className="text-center text-muted-foreground">
                      No data yet
                    </TableCell>
                  </TableRow>
                ) : (
                  (disk?.largest || []).map((r) => (
                    <TableRow key={r.path}>
                      <TableCell className="font-mono">{r.path}</TableCell>
                      <TableCell className="tabular-nums">{formatBytes(r.size)}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
