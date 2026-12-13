import { useCallback, useEffect, useRef, useState } from "react";
import { Play, Plus, TriangleAlert } from "lucide-react";

import { api, uploadWasCancelled } from "@/lib/api";
import { formatBytes, formatRate } from "@/lib/usage";
import { Alert, AlertDescription, AlertTitle } from "@/beta/components/ui/alert";
import { Badge } from "@/beta/components/ui/badge";
import { Button } from "@/beta/components/ui/button";
import {
  Card,
  CardContent,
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
import { Input } from "@/beta/components/ui/input";
import { Label } from "@/beta/components/ui/label";
import { NativeSelect } from "@/beta/components/ui/native-select";
import { PasswordInput } from "@/beta/components/ui/password-input";
import { Progress } from "@/beta/components/ui/progress";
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

type Account = { username: string };
type Dest = {
  id: number;
  name: string;
  kind: string;
  host?: string;
  port?: number;
  user?: string;
  path?: string;
  bucket?: string;
  region?: string;
  endpoint?: string;
  prefix?: string;
  useSSL?: boolean;
  hasSecret?: boolean;
};
type Job = {
  id: number;
  account: string;
  destName?: string;
  status: string;
  message?: string;
  size: number;
  localPath?: string;
  remote?: string;
  createdAt: string;
};
type Cron = {
  id: number;
  name: string;
  account: string;
  destId: number;
  destName?: string;
  includeDB: boolean;
  cycle: string;
  minute: number;
  hour: number;
  weekday: number;
  monthday: number;
  retain: number;
  enabled: boolean;
  lastRun?: string;
  lastStatus?: string;
};

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function errMsg(e: unknown) {
  return e instanceof Error ? e.message : "Request failed";
}

function cronWhen(c: Cron) {
  const hm = `${String(c.hour).padStart(2, "0")}:${String(c.minute).padStart(2, "0")}`;
  if (c.cycle === "hourly") return `Hourly at :${String(c.minute).padStart(2, "0")}`;
  if (c.cycle === "weekly") return `Weekly on ${WEEKDAYS[c.weekday] || "Sunday"} at ${hm}`;
  if (c.cycle === "monthly") return `Monthly on day ${c.monthday} at ${hm}`;
  return `Daily at ${hm}`;
}

function statusBadge(status: string) {
  if (status === "ok") return <Badge>ok</Badge>;
  if (status === "error") return <Badge variant="destructive">error</Badge>;
  return <Badge variant="secondary">{status}</Badge>;
}

export function BackupPage() {
  const [admin, setAdmin] = useState(false);
  const [tab, setTab] = useState("archives");
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [dests, setDests] = useState<Dest[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [crons, setCrons] = useState<Cron[]>([]);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);

  const [destOpen, setDestOpen] = useState(false);
  const [editingDest, setEditingDest] = useState<Dest | null>(null);
  const [cronOpen, setCronOpen] = useState(false);
  const [editingCron, setEditingCron] = useState<Cron | null>(null);
  const [runOpen, setRunOpen] = useState(false);
  const [restoreOpen, setRestoreOpen] = useState(false);

  const load = useCallback(async () => {
    const [a, d, j, c] = await Promise.all([
      api.get<Account[]>("/api/accounts"),
      api.get<Dest[]>("/api/backup/dests").catch(() => [] as Dest[]),
      api.get<Job[]>("/api/backup/jobs"),
      api.get<Cron[]>("/api/backup/crons").catch(() => [] as Cron[]),
    ]);
    setAccounts(a);
    setDests(d);
    setJobs(j);
    setCrons(c);
  }, []);

  useEffect(() => {
    void api
      .get<{ admin?: boolean }>("/api/me")
      .then((me) => setAdmin(!!me.admin))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    void load()
      .catch(() => undefined)
      .finally(() => setReady(true));
  }, [load]);

  async function deleteDest(id: number) {
    if (!window.confirm("Delete destination?")) return;
    try {
      await api.delete(`/api/backup/dests/${id}`);
      await load();
    } catch (e) {
      window.alert(errMsg(e));
    }
  }

  async function deleteCron(id: number) {
    if (!window.confirm("Delete this schedule?")) return;
    try {
      await api.delete(`/api/backup/crons/${id}`);
      await load();
    } catch (e) {
      window.alert(errMsg(e));
    }
  }

  async function setCronEnabled(c: Cron, enabled: boolean) {
    try {
      await api.put(`/api/backup/crons/${c.id}`, { enabled });
      await load();
    } catch (e) {
      window.alert(errMsg(e));
    }
  }

  async function restoreJob(j: Job) {
    if (!j.localPath) return;
    if (
      !window.confirm(
        `Restore ${j.account}? Creates the Linux user if it is missing, then restores home, databases, and sites.`,
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      const out = await api.post<{ createdUser?: boolean; message?: string; manifest?: { username?: string } }>(
        "/api/backup/restore",
        { username: j.account, path: j.localPath },
      );
      const name = out.manifest?.username || j.account;
      window.alert(out.message || (out.createdUser ? `Created user ${name} and restored` : `Restored ${name}`));
      await load();
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  if (!ready) {
    return (
      <div className="flex flex-col gap-4">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-32 w-full rounded-xl" />
        ))}
      </div>
    );
  }

  const archivesTab = (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Siroc archives and DirectAdmin user backups. Restore creates a missing account, its websites, and
          its databases.
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => {
              setEditingDest(null);
              setDestOpen(true);
            }}
          >
            <Plus data-icon="inline-start" />
            Add destination
          </Button>
          {admin ? (
            <Button variant="outline" onClick={() => setRestoreOpen(true)}>
              Restore archive
            </Button>
          ) : null}
          {admin ? (
            <Button
              variant="outline"
              disabled={!dests.length}
              onClick={() => {
                setEditingCron(null);
                setCronOpen(true);
              }}
            >
              Add schedule
            </Button>
          ) : null}
          <Button disabled={!dests.length} onClick={() => setRunOpen(true)}>
            <Play data-icon="inline-start" />
            Run backup
          </Button>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Destinations</CardTitle>
        </CardHeader>
        <Separator />
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Kind</TableHead>
                <TableHead>Target</TableHead>
                <TableHead className="w-40" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {dests.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-center text-muted-foreground">
                    No destinations yet.
                  </TableCell>
                </TableRow>
              ) : (
                dests.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell className="font-medium">{d.name}</TableCell>
                    <TableCell>
                      <Badge variant="outline">{d.kind}</Badge>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {d.bucket || d.host || d.path || "—"}
                    </TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => {
                            setEditingDest(d);
                            setDestOpen(true);
                          }}
                        >
                          Edit
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          className="text-destructive"
                          onClick={() => void deleteDest(d.id)}
                        >
                          Delete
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

      {admin ? (
        <Card>
          <CardHeader>
            <CardTitle>Schedules</CardTitle>
          </CardHeader>
          <Separator />
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Account</TableHead>
                  <TableHead>When</TableHead>
                  <TableHead>Destination</TableHead>
                  <TableHead>Keep</TableHead>
                  <TableHead>Auto</TableHead>
                  <TableHead>Last run</TableHead>
                  <TableHead className="w-40" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {crons.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={8} className="text-center text-muted-foreground">
                      No backup schedule yet. Add one to install a cron job.
                    </TableCell>
                  </TableRow>
                ) : (
                  crons.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="font-medium">{c.name}</TableCell>
                      <TableCell>{c.account === "*" ? "All" : c.account}</TableCell>
                      <TableCell className="text-muted-foreground">{cronWhen(c)}</TableCell>
                      <TableCell>{c.destName}</TableCell>
                      <TableCell className="tabular-nums">{c.retain}</TableCell>
                      <TableCell>
                        <Switch
                          checked={c.enabled}
                          onCheckedChange={(on) => void setCronEnabled(c, on)}
                        />
                      </TableCell>
                      <TableCell className="text-muted-foreground">{c.lastStatus || "—"}</TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          <Button
                            variant="ghost"
                            size="xs"
                            onClick={() => {
                              setEditingCron(c);
                              setCronOpen(true);
                            }}
                          >
                            Edit
                          </Button>
                          <Button
                            variant="ghost"
                            size="xs"
                            className="text-destructive"
                            onClick={() => void deleteCron(c.id)}
                          >
                            Delete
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
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Jobs</CardTitle>
        </CardHeader>
        <Separator />
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Account</TableHead>
                <TableHead>Created</TableHead>
                <TableHead>Destination</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Size</TableHead>
                <TableHead>Remote</TableHead>
                <TableHead>Message</TableHead>
                <TableHead className="w-24" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {jobs.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={8} className="text-center text-muted-foreground">
                    No backup jobs yet.
                  </TableCell>
                </TableRow>
              ) : (
                jobs.map((j) => (
                  <TableRow key={j.id}>
                    <TableCell className="font-medium">{j.account}</TableCell>
                    <TableCell className="text-muted-foreground">{j.createdAt || "—"}</TableCell>
                    <TableCell>{j.destName}</TableCell>
                    <TableCell>{statusBadge(j.status)}</TableCell>
                    <TableCell className="tabular-nums">{j.size ? formatBytes(j.size) : "—"}</TableCell>
                    <TableCell className="max-w-xs truncate text-muted-foreground">{j.remote}</TableCell>
                    <TableCell className="max-w-sm text-muted-foreground">
                      <div className="whitespace-normal break-words" title={j.message}>
                        {j.message}
                      </div>
                    </TableCell>
                    <TableCell>
                      {admin && j.localPath && j.status === "ok" ? (
                        <Button
                          variant="outline"
                          size="xs"
                          disabled={busy}
                          onClick={() => void restoreJob(j)}
                        >
                          Restore
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <h2 className="font-heading text-lg font-medium">Backup</h2>
      {admin ? (
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="archives">Archives</TabsTrigger>
            <TabsTrigger value="rclone">rclone</TabsTrigger>
          </TabsList>
          <TabsContent value="archives">{archivesTab}</TabsContent>
          <TabsContent value="rclone">{tab === "rclone" ? <RcloneTab /> : null}</TabsContent>
        </Tabs>
      ) : (
        archivesTab
      )}

      <DestDialog
        open={destOpen}
        dest={editingDest}
        onOpenChange={(v) => {
          setDestOpen(v);
          if (!v) setEditingDest(null);
        }}
        onDone={() => {
          setDestOpen(false);
          setEditingDest(null);
          void load();
        }}
      />
      <CronDialog
        open={cronOpen}
        cron={editingCron}
        admin={admin}
        accounts={accounts}
        dests={dests}
        onOpenChange={(v) => {
          setCronOpen(v);
          if (!v) setEditingCron(null);
        }}
        onDone={() => {
          setCronOpen(false);
          setEditingCron(null);
          void load();
        }}
      />
      <RunDialog
        open={runOpen}
        admin={admin}
        accounts={accounts}
        dests={dests}
        onOpenChange={setRunOpen}
        onDone={() => {
          setRunOpen(false);
          void load();
        }}
      />
      <RestoreDialog
        open={restoreOpen}
        onOpenChange={setRestoreOpen}
        onDone={() => {
          setRestoreOpen(false);
          void load();
        }}
      />
    </div>
  );
}

function DestDialog({
  open,
  dest,
  onOpenChange,
  onDone,
}: {
  open: boolean;
  dest: Dest | null;
  onOpenChange: (v: boolean) => void;
  onDone: () => void;
}) {
  const [name, setName] = useState("");
  const [kind, setKind] = useState("local");
  const [path, setPath] = useState("");
  const [host, setHost] = useState("");
  const [port, setPort] = useState(21);
  const [user, setUser] = useState("");
  const [password, setPassword] = useState("");
  const [endpoint, setEndpoint] = useState("");
  const [region, setRegion] = useState("");
  const [bucket, setBucket] = useState("");
  const [prefix, setPrefix] = useState("");
  const [accessKey, setAccessKey] = useState("");
  const [secretKey, setSecretKey] = useState("");
  const [useSSL, setUseSSL] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!open) return;
    setErr("");
    setName(dest?.name ?? "");
    setKind(dest?.kind ?? "local");
    setPath(dest?.path ?? "");
    setHost(dest?.host ?? "");
    setPort(dest?.port || 21);
    setUser(dest?.kind === "s3" ? "" : dest?.user ?? "");
    setPassword("");
    setEndpoint(dest?.endpoint ?? "");
    setRegion(dest?.region ?? "");
    setBucket(dest?.bucket ?? "");
    setPrefix(dest?.prefix ?? "");
    setAccessKey(dest?.kind === "s3" ? dest?.user ?? "" : "");
    setSecretKey("");
    setUseSSL(dest ? !!dest.useSSL : true);
  }, [open, dest]);

  async function submit() {
    setErr("");
    if (!name.trim()) return setErr("Name is required.");
    setBusy(true);
    try {
      const body = {
        name: name.trim(),
        kind,
        path,
        host,
        port,
        user,
        password,
        endpoint,
        region,
        bucket,
        prefix,
        accessKey,
        secretKey,
        useSSL,
      };
      if (dest) await api.put(`/api/backup/dests/${dest.id}`, body);
      else await api.post("/api/backup/dests", body);
      onDone();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{dest ? "Edit destination" : "Backup destination"}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="d-name">Name</Label>
            <Input
              id="d-name"
              placeholder="Offsite S3"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label>Type</Label>
            <NativeSelect value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="local">Local directory</option>
              <option value="ftp">FTP</option>
              <option value="s3">S3-compatible</option>
            </NativeSelect>
          </div>
          {kind === "local" ? (
            <div className="flex flex-col gap-2">
              <Label htmlFor="d-path">Directory</Label>
              <Input
                id="d-path"
                placeholder="/var/backups/offsite"
                value={path}
                onChange={(e) => setPath(e.target.value)}
              />
            </div>
          ) : null}
          {kind === "ftp" ? (
            <>
              <div className="flex flex-col gap-2">
                <Label htmlFor="d-host">Host</Label>
                <Input id="d-host" value={host} onChange={(e) => setHost(e.target.value)} />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="d-port">Port</Label>
                <Input
                  id="d-port"
                  type="number"
                  min={1}
                  max={65535}
                  value={port}
                  onChange={(e) => setPort(Number(e.target.value))}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="d-user">Username</Label>
                <Input id="d-user" value={user} onChange={(e) => setUser(e.target.value)} />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="d-pass">Password</Label>
                <PasswordInput
                  id="d-pass"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={dest ? "Leave blank to keep the current password." : ""}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="d-rpath">Remote path</Label>
                <Input
                  id="d-rpath"
                  placeholder="/backups"
                  value={path}
                  onChange={(e) => setPath(e.target.value)}
                />
              </div>
            </>
          ) : null}
          {kind === "s3" ? (
            <>
              <div className="flex flex-col gap-2">
                <Label htmlFor="d-endpoint">Endpoint</Label>
                <Input
                  id="d-endpoint"
                  placeholder="s3.amazonaws.com"
                  value={endpoint}
                  onChange={(e) => setEndpoint(e.target.value)}
                />
                <span className="text-xs text-muted-foreground">
                  Leave empty for AWS. MinIO/R2/B2: host only or https://host
                </span>
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="d-region">Region</Label>
                <Input
                  id="d-region"
                  placeholder="us-east-1"
                  value={region}
                  onChange={(e) => setRegion(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="d-bucket">Bucket</Label>
                <Input id="d-bucket" value={bucket} onChange={(e) => setBucket(e.target.value)} />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="d-prefix">Prefix</Label>
                <Input
                  id="d-prefix"
                  placeholder="siroc/"
                  value={prefix}
                  onChange={(e) => setPrefix(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="d-access">Access key</Label>
                <Input
                  id="d-access"
                  value={accessKey}
                  onChange={(e) => setAccessKey(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="d-secret">Secret key</Label>
                <PasswordInput
                  id="d-secret"
                  value={secretKey}
                  onChange={(e) => setSecretKey(e.target.value)}
                  placeholder={dest ? "Leave blank to keep the current secret." : ""}
                />
              </div>
              <div className="flex items-center justify-between gap-4">
                <Label htmlFor="d-ssl">HTTPS</Label>
                <Switch id="d-ssl" checked={useSSL} onCheckedChange={setUseSSL} />
              </div>
            </>
          ) : null}
          {err ? <p className="text-sm text-destructive">{err}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy ? "Saving…" : "Save destination"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CronDialog({
  open,
  cron,
  admin,
  accounts,
  dests,
  onOpenChange,
  onDone,
}: {
  open: boolean;
  cron: Cron | null;
  admin: boolean;
  accounts: Account[];
  dests: Dest[];
  onOpenChange: (v: boolean) => void;
  onDone: () => void;
}) {
  const [name, setName] = useState("");
  const [username, setUsername] = useState("*");
  const [destId, setDestId] = useState(0);
  const [cycle, setCycle] = useState("daily");
  const [hour, setHour] = useState(1);
  const [minute, setMinute] = useState(30);
  const [weekday, setWeekday] = useState(0);
  const [monthday, setMonthday] = useState(1);
  const [retain, setRetain] = useState(3);
  const [includeDB, setIncludeDB] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!open) return;
    setErr("");
    setName(cron?.name ?? "");
    setUsername(cron?.account ?? (admin ? "*" : accounts[0]?.username ?? ""));
    setDestId(cron?.destId ?? dests[0]?.id ?? 0);
    setCycle(cron?.cycle ?? "daily");
    setHour(cron?.hour ?? 1);
    setMinute(cron?.minute ?? 30);
    setWeekday(cron?.weekday ?? 0);
    setMonthday(cron?.monthday || 1);
    setRetain(cron?.retain ?? 3);
    setIncludeDB(cron ? cron.includeDB : true);
  }, [open, cron, admin, accounts, dests]);

  async function submit() {
    setErr("");
    setBusy(true);
    try {
      const body = { name, username, destId, cycle, hour, minute, weekday, monthday, retain, includeDB };
      if (cron) await api.put(`/api/backup/crons/${cron.id}`, body);
      else await api.post("/api/backup/crons", body);
      onDone();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{cron ? "Edit schedule" : "Backup schedule"}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="c-name">Task name</Label>
            <Input
              id="c-name"
              placeholder="Backup all accounts"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label>Account</Label>
            <NativeSelect value={username} onChange={(e) => setUsername(e.target.value)}>
              {admin ? <option value="*">All accounts</option> : null}
              {accounts.map((a) => (
                <option key={a.username} value={a.username}>
                  {a.username}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-2">
            <Label>Destination</Label>
            <NativeSelect value={String(destId)} onChange={(e) => setDestId(Number(e.target.value))}>
              {dests.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.kind})
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-2">
            <Label>Execute cycle</Label>
            <NativeSelect value={cycle} onChange={(e) => setCycle(e.target.value)}>
              <option value="hourly">Hourly</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="monthly">Monthly</option>
            </NativeSelect>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            {cycle !== "hourly" ? (
              <div className="flex flex-col gap-2">
                <Label htmlFor="c-hour">Hour</Label>
                <Input
                  id="c-hour"
                  type="number"
                  min={0}
                  max={23}
                  className="w-24"
                  value={hour}
                  onChange={(e) => setHour(Number(e.target.value))}
                />
              </div>
            ) : null}
            <div className="flex flex-col gap-2">
              <Label htmlFor="c-minute">Minute</Label>
              <Input
                id="c-minute"
                type="number"
                min={0}
                max={59}
                className="w-24"
                value={minute}
                onChange={(e) => setMinute(Number(e.target.value))}
              />
            </div>
            {cycle === "weekly" ? (
              <div className="flex flex-col gap-2">
                <Label>Weekday</Label>
                <NativeSelect
                  className="w-40"
                  value={String(weekday)}
                  onChange={(e) => setWeekday(Number(e.target.value))}
                >
                  {WEEKDAYS.map((label, value) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            ) : null}
            {cycle === "monthly" ? (
              <div className="flex flex-col gap-2">
                <Label htmlFor="c-day">Day</Label>
                <Input
                  id="c-day"
                  type="number"
                  min={1}
                  max={28}
                  className="w-24"
                  value={monthday}
                  onChange={(e) => setMonthday(Number(e.target.value))}
                />
              </div>
            ) : null}
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="c-retain">Retain the latest</Label>
            <Input
              id="c-retain"
              type="number"
              min={1}
              max={30}
              className="w-24"
              value={retain}
              onChange={(e) => setRetain(Number(e.target.value))}
            />
            <span className="text-xs text-muted-foreground">
              Older archives in a local destination are deleted. FTP and S3 keep each upload, except the
              7-day layout, which replaces that weekday's file.
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="c-db">Include MySQL dumps</Label>
            <Switch id="c-db" checked={includeDB} onCheckedChange={setIncludeDB} />
          </div>
          <Alert>
            <AlertDescription>
              Installs /etc/cron.d/siroc-backup. The job runs siroc-panel backup-cron and writes
              /var/log/siroc/backup-cron.log.
            </AlertDescription>
          </Alert>
          {err ? <p className="text-sm text-destructive">{err}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy ? "Saving…" : cron ? "Save schedule" : "Add schedule"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RunDialog({
  open,
  admin,
  accounts,
  dests,
  onOpenChange,
  onDone,
}: {
  open: boolean;
  admin: boolean;
  accounts: Account[];
  dests: Dest[];
  onOpenChange: (v: boolean) => void;
  onDone: () => void;
}) {
  const [username, setUsername] = useState("");
  const [destId, setDestId] = useState(0);
  const [includeDB, setIncludeDB] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!open) return;
    setErr("");
    setUsername(admin ? "*" : accounts[0]?.username ?? "");
    setDestId(dests[0]?.id ?? 0);
    setIncludeDB(true);
  }, [open, admin, accounts, dests]);

  async function submit() {
    setErr("");
    setBusy(true);
    try {
      await api.post("/api/backup/run", { username, destId, includeDB });
      window.alert(username === "*" ? "Created one archive per account" : "Backup finished");
      onDone();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Run backup</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label>Account</Label>
            <NativeSelect value={username} onChange={(e) => setUsername(e.target.value)}>
              {admin ? <option value="*">All accounts (one file each)</option> : null}
              {accounts.map((a) => (
                <option key={a.username} value={a.username}>
                  {a.username}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-2">
            <Label>Destination</Label>
            <NativeSelect value={String(destId)} onChange={(e) => setDestId(Number(e.target.value))}>
              {dests.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name} ({d.kind})
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="run-db">Include MySQL dumps</Label>
            <Switch id="run-db" checked={includeDB} onCheckedChange={setIncludeDB} />
          </div>
          <Alert>
            <AlertDescription>
              Stores one tar.gz per account at the destination: home, databases, sites, FTP, crontab, and
              account settings. Restore can create the user if it is gone.
            </AlertDescription>
          </Alert>
          {err ? <p className="text-sm text-destructive">{err}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy ? "Running…" : "Run backup"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RestoreDialog({
  open,
  onOpenChange,
  onDone,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onDone: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [path, setPath] = useState("");
  const [pct, setPct] = useState<number | null>(null);
  const [speed, setSpeed] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) return;
    setFile(null);
    setPath("");
    setPct(null);
    setSpeed(0);
    setErr("");
  }, [open]);

  async function restorePath() {
    if (!path.trim()) return;
    setErr("");
    setBusy(true);
    try {
      const out = await api.post<{ createdUser?: boolean; message?: string; manifest?: { username?: string } }>(
        "/api/backup/restore",
        { username: "", path },
      );
      const name = out.manifest?.username || "account";
      window.alert(out.message || (out.createdUser ? `Created user ${name} and restored` : `Restored ${name}`));
      onDone();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  async function restoreUpload() {
    if (!file) return;
    setErr("");
    setBusy(true);
    setPct(0);
    setSpeed(0);
    const ctrl = new AbortController();
    abort.current = ctrl;
    try {
      const out = await api.uploadProgress<{ createdUser?: boolean; message?: string; manifest?: { username?: string } }>(
        "/api/backup/restore/upload",
        file,
        (p, s) => {
          setPct(p);
          setSpeed(s);
        },
        "file",
        ctrl.signal,
      );
      const name = out.manifest?.username || "account";
      window.alert(out.message || (out.createdUser ? `Created user ${name} and restored` : `Restored ${name}`));
      onDone();
    } catch (e) {
      if (uploadWasCancelled(e)) window.alert("Upload cancelled");
      else setErr(errMsg(e));
    } finally {
      abort.current = null;
      setBusy(false);
      setPct(null);
      setSpeed(0);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(v) => !busy && onOpenChange(v)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Restore archive</DialogTitle>
          <DialogDescription>
            Upload a Siroc or DirectAdmin archive, or give a path already under /var/backups. Websites and
            databases are imported. Mail, DNS, and certificates are not. Maximum upload size is 10 GB.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label>Archive file</Label>
            <input
              type="file"
              accept=".tar,.gz,.tgz,.zst,.tzst"
              disabled={busy}
              onChange={(e) => setFile(e.target.files?.[0] || null)}
              className="text-sm text-muted-foreground file:mr-3 file:rounded-md file:border file:border-input file:bg-transparent file:px-2.5 file:py-1 file:text-sm file:font-medium file:text-foreground"
            />
          </div>
          {pct !== null ? (
            <div className="flex flex-col gap-1.5">
              <Progress value={pct} />
              {speed > 0 ? (
                <span className="text-xs text-muted-foreground">{formatRate(speed)}/s</span>
              ) : null}
              {pct < 100 ? (
                <Button
                  variant="destructive"
                  size="sm"
                  className="self-start"
                  onClick={() => abort.current?.abort()}
                >
                  Cancel upload
                </Button>
              ) : null}
            </div>
          ) : null}
          <div className="flex flex-col gap-2">
            <Label htmlFor="restore-path">Or a path on the server</Label>
            <Input
              id="restore-path"
              placeholder="/var/backups/siroc/user.alice.tar.zst"
              value={path}
              disabled={busy}
              onChange={(e) => setPath(e.target.value)}
            />
          </div>
          {err ? <p className="text-sm text-destructive">{err}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button
            onClick={() => (file ? void restoreUpload() : void restorePath())}
            disabled={busy || (!file && !path.trim())}
          >
            {busy ? "Restoring…" : "Restore"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------- rclone ----------------

type Remote = { name: string; type: string; params?: Record<string, string>; hasSecret?: boolean; hasKey?: boolean };
type RcloneStatus = { installed: boolean; version?: string; remotes?: Remote[]; message?: string };
type FileProgress = { name: string; bytes: number; size: number; percent: number; speed?: number };
type RcloneJob = {
  ok?: boolean;
  running?: boolean;
  action?: string;
  source?: string;
  dest?: string;
  output?: string;
  message?: string;
  bytes?: number;
  totalBytes?: number;
  percent?: number;
  speed?: number;
  transfers?: number;
  totalTransfers?: number;
  listed?: number;
  files?: FileProgress[];
};

const RCLONE_TYPES = [
  { value: "s3", label: "S3" },
  { value: "b2", label: "Backblaze B2" },
  { value: "sftp", label: "SFTP" },
  { value: "ftp", label: "FTP" },
  { value: "webdav", label: "WebDAV" },
  { value: "local", label: "Local disk" },
];

const RCLONE_ACTIONS = [
  { value: "copy", label: "Copy", dest: true, danger: false, hint: "Copy files and leave the source in place." },
  { value: "sync", label: "Sync", dest: true, danger: true, hint: "Make the destination match the source. Extra files on the destination are deleted." },
  { value: "move", label: "Move", dest: true, danger: true, hint: "Copy files, then delete them from the source." },
  { value: "copyto", label: "Copy one file", dest: true, danger: false, hint: "Copy a single file to a single destination path." },
  { value: "check", label: "Check", dest: true, danger: false, hint: "Compare the source and destination without changing either." },
  { value: "ls", label: "List files", dest: false, danger: false, hint: "List files under the path." },
  { value: "lsd", label: "List directories", dest: false, danger: false, hint: "List directories under the path." },
  { value: "size", label: "Size", dest: false, danger: false, hint: "Show the total size of the path." },
  { value: "mkdir", label: "Make directory", dest: false, danger: false, hint: "Create a directory on a local disk or a remote." },
  { value: "delete", label: "Delete files", dest: false, danger: true, hint: "Delete the files in the path. Directories stay." },
  { value: "purge", label: "Purge", dest: false, danger: true, hint: "Delete the path and everything inside it." },
];

function RcloneTab() {
  const [st, setSt] = useState<RcloneStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [job, setJob] = useState<RcloneJob | null>(null);
  const wasRunning = useRef(false);
  const pollGen = useRef(0);
  const running = !!job?.running;

  // remote form
  const [editing, setEditing] = useState<Remote | null>(null);
  const [rName, setRName] = useState("");
  const [rType, setRType] = useState("s3");
  const [params, setParams] = useState<Record<string, string>>({});
  const [keyText, setKeyText] = useState("");
  const [keyName, setKeyName] = useState("");
  const [clearKey, setClearKey] = useState(false);

  // run form
  const [action, setAction] = useState("copy");
  const [source, setSource] = useState("");
  const [dest, setDest] = useState("");

  const spec = RCLONE_ACTIONS.find((a) => a.value === action) || RCLONE_ACTIONS[0];

  const load = useCallback(async () => {
    try {
      const data = await api.get<RcloneStatus>("/api/rclone");
      setSt(data);
    } catch {
      setSt((cur) => cur || { installed: false });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let stop = false;
    async function poll() {
      const gen = pollGen.current;
      try {
        const data = await api.get<RcloneJob>("/api/rclone/run");
        if (stop || gen !== pollGen.current) return;
        wasRunning.current = !!data.running;
        setJob(data);
      } catch {
        /* the next poll retries */
      }
    }
    void poll();
    const t = window.setInterval(poll, 1000);
    return () => {
      stop = true;
      window.clearInterval(t);
    };
  }, []);

  function setParam(key: string, value: string) {
    setParams((cur) => ({ ...cur, [key]: value }));
  }

  function resetRemoteForm() {
    setEditing(null);
    setClearKey(false);
    setKeyText("");
    setKeyName("");
    setRName("");
    setRType("s3");
    setParams({});
  }

  function startEdit(row: Remote) {
    const p = { ...(row.params || {}) };
    setEditing(row);
    setClearKey(false);
    setKeyText("");
    setKeyName("");
    setRName(row.name);
    setRType(row.type);
    setParams(p);
  }

  async function saveRemote() {
    setBusy(true);
    try {
      const out: Record<string, string> = {};
      const secrets = new Set(["pass", "secret_access_key", "key", "keyPass"]);
      for (const [key, value] of Object.entries(params)) {
        if (key === "keyPass") continue;
        if (value == null || value === "") {
          if (editing && !secrets.has(key)) out[key] = "";
          continue;
        }
        out[key] = String(value);
      }
      const body = {
        name: rName,
        type: rType,
        params: out,
        key: rType === "sftp" ? keyText : "",
        keyPass: rType === "sftp" ? String(params.keyPass || "") : "",
        clearKey: !!editing && clearKey && !keyText,
      };
      const next = editing
        ? await api.put<RcloneStatus>(`/api/rclone/remotes/${encodeURIComponent(editing.name)}`, body)
        : await api.post<RcloneStatus>("/api/rclone/remotes", body);
      setSt(next);
      resetRemoteForm();
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  async function removeRemote(name: string) {
    if (!window.confirm(`Remove remote ${name}?`)) return;
    setBusy(true);
    try {
      const next = await api.delete<RcloneStatus>(`/api/rclone/remotes/${encodeURIComponent(name)}`);
      setSt(next);
      if (editing?.name === name) resetRemoteForm();
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  async function run() {
    if (spec.danger && !window.confirm(`Run ${spec.label}? ${spec.hint}`)) return;
    const gen = ++pollGen.current;
    setBusy(true);
    try {
      const out = await api.post<RcloneJob>("/api/rclone/run", {
        action,
        source,
        dest: spec.dest ? dest : "",
      });
      if (gen !== pollGen.current) return;
      wasRunning.current = !!out.running;
      setJob(out);
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  async function stopJob() {
    setBusy(true);
    try {
      const out = await api.post<RcloneJob>("/api/rclone/run/cancel", {});
      setJob(out);
      if (!out.running) wasRunning.current = false;
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  async function onKeyFile(file: File | null) {
    if (!file) {
      setKeyText("");
      setKeyName("");
      return;
    }
    if (file.size > 256 * 1024) {
      window.alert("Key file is too large");
      return;
    }
    const text = await file.text();
    setKeyText(text);
    setKeyName(file.name);
  }

  if (!st) return <Skeleton className="h-64 w-full rounded-xl" />;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        {st.version || "Manage remotes and run copy, sync, move, list, and delete."}
      </p>
      {!st.installed ? (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertTitle>{st.message || "rclone is not installed."}</AlertTitle>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Remotes</CardTitle>
        </CardHeader>
        <Separator />
        <CardContent className="flex flex-col gap-4">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Type</TableHead>
                <TableHead className="w-40" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {(st.remotes || []).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={3} className="text-center text-muted-foreground">
                    No remotes yet.
                  </TableCell>
                </TableRow>
              ) : (
                (st.remotes || []).map((row) => (
                  <TableRow key={row.name}>
                    <TableCell className="font-medium">{row.name}</TableCell>
                    <TableCell className="text-muted-foreground">{row.type}</TableCell>
                    <TableCell>
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="xs"
                          disabled={!st.installed}
                          onClick={() => startEdit(row)}
                        >
                          Edit
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          className="text-destructive"
                          disabled={busy}
                          onClick={() => void removeRemote(row.name)}
                        >
                          Remove
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>

          <Separator />
          <div className="flex flex-col gap-4">
            <p className="text-sm font-medium">{editing ? `Edit ${editing.name}` : "Add remote"}</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-2">
                <Label htmlFor="rc-name">Name</Label>
                <Input
                  id="rc-name"
                  placeholder="offsite"
                  disabled={!!editing || !st.installed}
                  value={rName}
                  onChange={(e) => setRName(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label>Type</Label>
                <NativeSelect
                  value={rType}
                  disabled={!!editing || !st.installed}
                  onChange={(e) => setRType(e.target.value)}
                >
                  {RCLONE_TYPES.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </div>

            {rType === "s3" ? (
              <>
                <div className="flex flex-col gap-2">
                  <Label>Provider</Label>
                  <NativeSelect
                    value={params.provider || ""}
                    onChange={(e) => setParam("provider", e.target.value)}
                  >
                    <option value="">Select provider</option>
                    <option value="AWS">AWS</option>
                    <option value="Minio">MinIO</option>
                    <option value="Cloudflare">Cloudflare R2</option>
                    <option value="Other">Other</option>
                  </NativeSelect>
                </div>
                <RemoteField label="Access key" value={params.access_key_id || ""} onChange={(v) => setParam("access_key_id", v)} />
                <div className="flex flex-col gap-2">
                  <Label>Secret key</Label>
                  <PasswordInput
                    value={params.secret_access_key || ""}
                    placeholder={editing?.hasSecret ? "Leave blank to keep the current secret" : ""}
                    onChange={(e) => setParam("secret_access_key", e.target.value)}
                  />
                </div>
                <RemoteField label="Region" value={params.region || ""} placeholder="us-east-1" onChange={(v) => setParam("region", v)} />
                <RemoteField label="Endpoint" value={params.endpoint || ""} placeholder="s3.amazonaws.com" onChange={(v) => setParam("endpoint", v)} />
              </>
            ) : null}

            {rType === "b2" ? (
              <>
                <RemoteField label="Account ID" value={params.account || ""} onChange={(v) => setParam("account", v)} />
                <div className="flex flex-col gap-2">
                  <Label>Application key</Label>
                  <PasswordInput
                    value={params.key || ""}
                    placeholder={editing?.hasSecret ? "Leave blank to keep the current key" : ""}
                    onChange={(e) => setParam("key", e.target.value)}
                  />
                </div>
              </>
            ) : null}

            {rType === "sftp" || rType === "ftp" ? (
              <>
                <RemoteField label="Host" value={params.host || ""} onChange={(v) => setParam("host", v)} />
                <RemoteField label="Port" value={params.port || ""} onChange={(v) => setParam("port", v)} />
                <RemoteField label="Username" value={params.user || ""} onChange={(v) => setParam("user", v)} />
                <div className="flex flex-col gap-2">
                  <Label>Password</Label>
                  <PasswordInput
                    value={params.pass || ""}
                    placeholder={editing?.hasSecret ? "Leave blank to keep the current password" : ""}
                    onChange={(e) => setParam("pass", e.target.value)}
                  />
                </div>
                {rType === "sftp" ? (
                  <>
                    <div className="flex flex-col gap-2">
                      <Label>Private key</Label>
                      <input
                        type="file"
                        accept=".ppk,.pem,.key"
                        onChange={(e) => void onKeyFile(e.target.files?.[0] || null)}
                        className="text-sm text-muted-foreground file:mr-3 file:rounded-md file:border file:border-input file:bg-transparent file:px-2.5 file:py-1 file:text-sm file:font-medium file:text-foreground"
                      />
                      <span className="text-xs text-muted-foreground">
                        {keyName
                          ? `Selected ${keyName}`
                          : editing?.hasKey && !clearKey
                            ? "A private key is already saved. Upload a file to replace it."
                            : clearKey
                              ? "The saved private key will be removed when you save."
                              : "OpenSSH, PEM, PKCS#8, or PuTTY PPK."}
                      </span>
                      {editing?.hasKey && !keyText ? (
                        <Button
                          variant="link"
                          size="xs"
                          className="self-start px-0"
                          onClick={() => setClearKey((on) => !on)}
                        >
                          {clearKey ? "Keep saved key" : "Remove saved key"}
                        </Button>
                      ) : null}
                    </div>
                    <div className="flex flex-col gap-2">
                      <Label>Key passphrase</Label>
                      <PasswordInput
                        value={params.keyPass || ""}
                        placeholder="Only if the key file is encrypted"
                        onChange={(e) => setParam("keyPass", e.target.value)}
                      />
                    </div>
                  </>
                ) : null}
              </>
            ) : null}

            {rType === "webdav" ? (
              <>
                <RemoteField label="URL" value={params.url || ""} placeholder="https://cloud.example/remote.php/dav/files/user/" onChange={(v) => setParam("url", v)} />
                <div className="flex flex-col gap-2">
                  <Label>Vendor</Label>
                  <NativeSelect value={params.vendor || ""} onChange={(e) => setParam("vendor", e.target.value)}>
                    <option value="">Select vendor</option>
                    <option value="nextcloud">Nextcloud</option>
                    <option value="owncloud">ownCloud</option>
                    <option value="sharepoint">SharePoint</option>
                    <option value="other">Other</option>
                  </NativeSelect>
                </div>
                <RemoteField label="Username" value={params.user || ""} onChange={(v) => setParam("user", v)} />
                <div className="flex flex-col gap-2">
                  <Label>Password</Label>
                  <PasswordInput
                    value={params.pass || ""}
                    placeholder={editing?.hasSecret ? "Leave blank to keep the current password" : ""}
                    onChange={(e) => setParam("pass", e.target.value)}
                  />
                </div>
              </>
            ) : null}

            <div className="flex gap-2">
              <Button disabled={busy || !st.installed || !rName.trim()} onClick={() => void saveRemote()}>
                {editing ? "Save changes" : "Save remote"}
              </Button>
              {editing ? (
                <Button variant="outline" disabled={!st.installed} onClick={resetRemoteForm}>
                  Cancel
                </Button>
              ) : null}
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Run a command</CardTitle>
        </CardHeader>
        <Separator />
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label>Action</Label>
            <NativeSelect value={action} disabled={!st.installed} onChange={(e) => setAction(e.target.value)}>
              {RCLONE_ACTIONS.map((a) => (
                <option key={a.value} value={a.value}>
                  {a.label}
                </option>
              ))}
            </NativeSelect>
            <span className="text-xs text-muted-foreground">{spec.hint}</span>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="rc-source">{spec.dest ? "Source" : "Path"}</Label>
            <Input
              id="rc-source"
              placeholder="/var/backups/siroc"
              disabled={!st.installed}
              value={source}
              onChange={(e) => setSource(e.target.value)}
            />
            <span className="text-xs text-muted-foreground">
              Absolute path, or remote:path such as offsite:bucket/files.
            </span>
          </div>
          {spec.dest ? (
            <div className="flex flex-col gap-2">
              <Label htmlFor="rc-dest">Destination</Label>
              <Input
                id="rc-dest"
                placeholder="offsite:bucket/siroc"
                disabled={!st.installed}
                value={dest}
                onChange={(e) => setDest(e.target.value)}
              />
            </div>
          ) : null}
          <div className="flex gap-2">
            <Button
              variant={spec.danger ? "destructive" : "default"}
              disabled={busy || !st.installed || running || !source.trim() || (spec.dest && !dest.trim())}
              onClick={() => void run()}
            >
              {running ? "Running" : `Run ${spec.label}`}
            </Button>
            {running ? (
              <Button variant="outline" disabled={busy} onClick={() => void stopJob()}>
                Cancel
              </Button>
            ) : null}
          </div>

          {job && (running || job.percent || (job.files && job.files.length > 0)) ? (
            <div className="flex flex-col gap-2">
              <span className="text-sm">
                {job.action ? `${job.action} ` : ""}
                {job.source}
                {job.dest ? ` → ${job.dest}` : ""}
              </span>
              <Progress value={job.percent || 0} />
              <span className="text-xs text-muted-foreground">
                {[
                  (job.totalTransfers || 0) > 0
                    ? `${job.transfers || 0} / ${job.totalTransfers} files`
                    : `${job.transfers || 0} files`,
                  job.listed ? `${job.listed} listed` : "",
                  job.totalBytes
                    ? `${formatBytes(job.bytes || 0)} / ${formatBytes(job.totalBytes)}`
                    : job.bytes
                      ? formatBytes(job.bytes)
                      : "",
                  job.speed ? `${formatBytes(job.speed)}/s` : "",
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              {(job.files || []).map((f) => (
                <div key={f.name} className="flex flex-col gap-1">
                  <span className="font-mono text-xs">{f.name}</span>
                  <Progress value={f.percent || 0} />
                </div>
              ))}
            </div>
          ) : null}
          {!running && job?.message && !job.ok ? (
            <Alert variant="destructive">
              <TriangleAlert />
              <AlertDescription>{job.message}</AlertDescription>
            </Alert>
          ) : null}
          {job?.output ? (
            <pre className="max-h-80 w-full overflow-auto rounded-lg bg-[#0f172a] p-3 font-mono text-xs whitespace-pre-wrap text-slate-200">
              {job.output}
            </pre>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

function RemoteField({
  label,
  value,
  placeholder,
  onChange,
}: {
  label: string;
  value: string;
  placeholder?: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="flex flex-col gap-2">
      <Label>{label}</Label>
      <Input placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
