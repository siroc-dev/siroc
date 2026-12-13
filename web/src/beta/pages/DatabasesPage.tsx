import { useCallback, useEffect, useRef, useState } from "react";
import {
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  MoreHorizontal,
  Plus,
  RefreshCw,
  TriangleAlert,
  Upload as UploadIcon,
  Wand2,
  Zap,
} from "lucide-react";

import { api, redirectIfSessionExpired, uploadWasCancelled } from "@/lib/api";
import { goClassic } from "@/beta/lib/classic";
import { formatBytes, formatRate } from "@/lib/usage";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/beta/components/ui/dropdown-menu";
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
type DB = {
  id: number;
  username: string;
  dbName: string;
  dbUser: string;
  engine: string;
  hasPassword?: boolean;
  canCreate?: boolean;
  size?: number;
};
type CfgItem = { name: string; label: string; value: string; live?: string; recommend?: string };
type DBConfig = {
  engine: string;
  installed: boolean;
  active: boolean;
  version?: string;
  confPath?: string;
  totalRAM: number;
  totalRAMGB: number;
  suggestedGB: number;
  ramGB: number;
  settings?: CfgItem[];
  message?: string;
};

type RedisStatusData = {
  installed: boolean;
  active: boolean;
  ready: boolean;
  version?: string;
  usedMemory: number;
  usedMemoryHuman?: string;
  maxMemory: number;
  opsPerSec: number;
  connectedClients: number;
  blockedClients: number;
  hitRate: number;
  keys: number;
  message?: string;
};

type RedisSettings = {
  installed: boolean;
  version?: string;
  bind: string;
  port: number;
  hasPassword: boolean;
  protectedMode: boolean;
  maxMemory: string;
  maxMemoryPolicy: string;
  appendOnly: boolean;
  saveToDisk?: boolean;
  timeout: number;
  databases: number;
  ioThreads: number;
  ioThreadsDoReads: boolean;
  confPath?: string;
  conf?: string;
  message?: string;
};

type SlowQuery = {
  schema?: string;
  query: string;
  count: number;
  avgMs: number;
  maxMs: number;
  rowsExamined: number;
  lastSeen?: string;
};
type Proc = {
  id: number;
  user?: string;
  host?: string;
  db?: string;
  command?: string;
  time: number;
  state?: string;
  info?: string;
};
type SQLMonitor = {
  engine: string;
  installed: boolean;
  active: boolean;
  ready: boolean;
  version?: string;
  slowQueryLog: boolean;
  longQueryTime?: string;
  slowLogFile?: string;
  logOutput?: string;
  logQueriesNotUsingIndexes: boolean;
  slowQueries: number;
  questions: number;
  qps: number;
  threadsConnected: number;
  threadsRunning: number;
  recent?: SlowQuery[];
  running?: Proc[];
  fetchedAt?: string;
  message?: string;
};
type MonitorData = { sql?: SQLMonitor; redis?: RedisStatusData };

const EVICTION_POLICIES = [
  "noeviction",
  "allkeys-lru",
  "allkeys-lfu",
  "volatile-lru",
  "volatile-lfu",
  "allkeys-random",
  "volatile-ttl",
];

const RAM_OPTIONS = Array.from({ length: 128 }, (_, i) => i + 1);

function errMsg(e: unknown) {
  return e instanceof Error ? e.message : "Request failed";
}

function copy(text: string) {
  void navigator.clipboard?.writeText(text);
}

async function suggestPassword(): Promise<string> {
  const d = await api.get<{ password: string }>("/api/password/suggest");
  return d.password;
}

function engineLabel(engine: string) {
  return engine === "mariadb" ? "MariaDB" : engine === "mysql" ? "MySQL" : "";
}

export function DatabasesPage() {
  const [admin, setAdmin] = useState(false);
  const [pmaRootBusy, setPmaRootBusy] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [list, setList] = useState<DB[] | null>(null);
  const [engine, setEngine] = useState("");
  const [tab, setTab] = useState("list");
  const [syncBusy, setSyncBusy] = useState(false);
  const [created, setCreated] = useState("");
  const [visiblePass, setVisiblePass] = useState<Record<number, string>>({});

  // dialog targets
  const [createOpen, setCreateOpen] = useState(false);
  const [resetTarget, setResetTarget] = useState<DB | null>(null);
  const [importTarget, setImportTarget] = useState<DB | null>(null);
  const [logTarget, setLogTarget] = useState<DB | null>(null);
  const [ioBusy, setIoBusy] = useState("");

  const load = useCallback(async () => {
    const [a, d, e] = await Promise.all([
      api.get<Account[]>("/api/accounts"),
      api.get<DB[]>("/api/databases"),
      api.get<{ engine: string }>("/api/databases/engine").catch(() => ({ engine: "" })),
    ]);
    setAccounts(a);
    setList(d);
    setEngine(e.engine);
  }, []);

  useEffect(() => {
    void api
      .get<{ admin?: boolean }>("/api/me")
      .then((me) => setAdmin(!!me.admin))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    void load().catch(() => setList((prev) => prev ?? []));
  }, [load]);

  async function setCanCreate(d: DB, enabled: boolean) {
    setList((cur) =>
      (cur || []).map((row) => (row.dbUser === d.dbUser ? { ...row, canCreate: enabled } : row)),
    );
    try {
      await api.put(`/api/databases/${d.id}/create`, { enabled });
    } catch (e) {
      window.alert(errMsg(e));
      await load();
    }
  }

  async function syncDatabases() {
    setSyncBusy(true);
    try {
      const res = await api.post<{ added: number }>("/api/databases/sync", {});
      window.alert(res.added > 0 ? `Added ${res.added} database(s)` : "No new databases");
      await load();
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setSyncBusy(false);
    }
  }

  async function showDbPassword(d: DB) {
    try {
      const out = await api.get<{ password: string }>(`/api/databases/${d.id}/password`);
      setVisiblePass((prev) => ({ ...prev, [d.id]: out.password }));
    } catch (e) {
      window.alert(errMsg(e));
    }
  }

  function hideDbPassword(id: number) {
    setVisiblePass((prev) => {
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }

  async function remove(d: DB) {
    if (!window.confirm(`Delete ${d.dbName}?`)) return;
    try {
      await api.delete(`/api/databases/${d.id}`);
      await load();
    } catch (e) {
      window.alert(errMsg(e));
    }
  }

  async function exportDb(d: DB, format: string) {
    setIoBusy(`export:${d.id}`);
    try {
      const res = await fetch(
        `/api/databases/${d.id}/export?format=${encodeURIComponent(format)}`,
        { credentials: "include" },
      );
      if (!res.ok) {
        if (redirectIfSessionExpired(res.status, `/api/databases/${d.id}/export`)) return;
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || res.statusText);
      }
      const blob = await res.blob();
      const match = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") || "");
      const fallback =
        format === "gz" ? `${d.dbName}.sql.gz` : format === "zip" ? `${d.dbName}.zip` : `${d.dbName}.sql`;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = match?.[1] || fallback;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setIoBusy("");
    }
  }

  async function phpMyAdmin(d: DB) {
    try {
      const out = await api.post<{ url: string }>(`/api/databases/${d.id}/phpmyadmin`);
      window.open(out.url, "_blank", "noopener");
    } catch (e) {
      window.alert(errMsg(e));
    }
  }

  async function openRootPhpMyAdmin() {
    setPmaRootBusy(true);
    try {
      const out = await api.post<{ url: string }>("/api/databases/phpmyadmin/root");
      window.open(out.url, "_blank", "noopener");
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setPmaRootBusy(false);
    }
  }

  const databasesTab = (
    <div className="flex flex-col gap-4">
      {created ? (
        <Alert>
          <AlertDescription>{created}</AlertDescription>
        </Alert>
      ) : null}
      <Card>
        <CardContent>
          {!list ? (
            <div className="flex flex-col gap-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Database</TableHead>
                  <TableHead>Size</TableHead>
                  <TableHead>User</TableHead>
                  <TableHead>Can create</TableHead>
                  <TableHead>Account</TableHead>
                  <TableHead>Password</TableHead>
                  <TableHead className="w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {list.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center text-muted-foreground">
                      No databases yet.
                    </TableCell>
                  </TableRow>
                ) : (
                  list.map((d) => {
                    const pw = visiblePass[d.id];
                    return (
                      <TableRow key={d.id}>
                        <TableCell className="font-medium">{d.dbName}</TableCell>
                        <TableCell className="tabular-nums">{formatBytes(d.size || 0)}</TableCell>
                        <TableCell className="text-muted-foreground">{d.dbUser}</TableCell>
                        <TableCell>
                          <Switch
                            checked={!!d.canCreate}
                            onCheckedChange={(on) => void setCanCreate(d, on)}
                          />
                        </TableCell>
                        <TableCell className="text-muted-foreground">{d.username}</TableCell>
                        <TableCell>
                          {pw ? (
                            <div className="flex items-center gap-1">
                              <span className="font-mono text-xs">{pw}</span>
                              <Button
                                variant="ghost"
                                size="icon-xs"
                                aria-label="Copy password"
                                onClick={() => copy(pw)}
                              >
                                <Copy />
                              </Button>
                              <Button
                                variant="ghost"
                                size="xs"
                                onClick={() => hideDbPassword(d.id)}
                              >
                                <EyeOff data-icon="inline-start" />
                                Hide
                              </Button>
                            </div>
                          ) : !d.hasPassword ? (
                            <span className="text-muted-foreground">Not stored</span>
                          ) : (
                            <Button variant="outline" size="xs" onClick={() => void showDbPassword(d)}>
                              <Eye data-icon="inline-start" />
                              Show
                            </Button>
                          )}
                        </TableCell>
                        <TableCell>
                          <DropdownMenu>
                            <DropdownMenuTrigger
                              render={
                                <Button variant="ghost" size="icon-sm" aria-label="Actions">
                                  <MoreHorizontal />
                                </Button>
                              }
                            />
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem
                                disabled={ioBusy === `export:${d.id}`}
                                onClick={() => void exportDb(d, "sql")}
                              >
                                <Download />
                                Export SQL
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => void exportDb(d, "gz")}>
                                <Download />
                                Export GZ
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => void exportDb(d, "zip")}>
                                <Download />
                                Export ZIP
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => setImportTarget(d)}>
                                <UploadIcon />
                                Import
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => setLogTarget(d)}>
                                <FileText />
                                Log
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => void phpMyAdmin(d)}>
                                <ExternalLink />
                                phpMyAdmin
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => setResetTarget(d)}>
                                <Wand2 />
                                Reset password
                              </DropdownMenuItem>
                              <DropdownMenuItem variant="destructive" onClick={() => void remove(d)}>
                                <TriangleAlert />
                                Delete
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-heading text-lg font-medium">Databases</h2>
          <p className="text-sm text-muted-foreground">
            {engine ? `Engine: ${engine}` : "Install MySQL or MariaDB first"}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {admin ? (
            <Button
              variant="outline"
              disabled={!engine || pmaRootBusy}
              onClick={() => void openRootPhpMyAdmin()}
            >
              <ExternalLink data-icon="inline-start" />
              {pmaRootBusy ? "Opening…" : "phpMyAdmin (root)"}
            </Button>
          ) : null}
          <Button
            variant="outline"
            disabled={!engine || syncBusy}
            onClick={() => void syncDatabases()}
          >
            <RefreshCw data-icon="inline-start" />
            {syncBusy ? "Syncing…" : "Sync"}
          </Button>
          <Button disabled={!engine} onClick={() => setCreateOpen(true)}>
            <Plus data-icon="inline-start" />
            Create database
          </Button>
        </div>
      </div>

      {admin ? (
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="list">Databases</TabsTrigger>
            <TabsTrigger value="redis">Redis</TabsTrigger>
            <TabsTrigger value="monitor">Monitor</TabsTrigger>
            <TabsTrigger value="config">Config</TabsTrigger>
          </TabsList>
          <TabsContent value="list">{databasesTab}</TabsContent>
          <TabsContent value="redis">{tab === "redis" ? <RedisTab /> : null}</TabsContent>
          <TabsContent value="monitor">{tab === "monitor" ? <MonitorTab /> : null}</TabsContent>
          <TabsContent value="config">{tab === "config" ? <ConfigTab /> : null}</TabsContent>
        </Tabs>
      ) : (
        databasesTab
      )}

      <CreateDatabaseDialog
        open={createOpen}
        engine={engine}
        accounts={accounts}
        onOpenChange={setCreateOpen}
        onDone={(msg, id, password) => {
          setCreated(msg);
          if (id) setVisiblePass((prev) => ({ ...prev, [id]: password }));
          setCreateOpen(false);
          void load();
        }}
      />
      <ResetDbPasswordDialog
        db={resetTarget}
        onClose={() => setResetTarget(null)}
        onDone={(id, pw) => {
          setVisiblePass((prev) => ({ ...prev, [id]: pw }));
          void load();
        }}
      />
      <ImportDialog
        db={importTarget}
        onClose={() => setImportTarget(null)}
        onDone={() => void load()}
      />
      <LogDialog db={logTarget} onClose={() => setLogTarget(null)} />
    </div>
  );
}

function CreateDatabaseDialog({
  open,
  engine,
  accounts,
  onOpenChange,
  onDone,
}: {
  open: boolean;
  engine: string;
  accounts: Account[];
  onOpenChange: (v: boolean) => void;
  onDone: (msg: string, id: number, password: string) => void;
}) {
  const [username, setUsername] = useState("");
  const [dbName, setDbName] = useState("");
  const [dbUser, setDbUser] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const fillRandom = useCallback(
    async (user: string, kind: "all" | "suffix" | "password" = "all") => {
      if (!user) return;
      try {
        const data = await api.get<{ suffix: string; password: string }>(
          `/api/databases/suggest?username=${encodeURIComponent(user)}`,
        );
        if (kind === "all" || kind === "suffix") {
          setDbName(data.suffix);
          setDbUser(data.suffix);
        }
        if (kind === "all" || kind === "password") setPassword(data.password);
      } catch (e) {
        setErr(errMsg(e));
      }
    },
    [],
  );

  useEffect(() => {
    if (!open) return;
    setErr("");
    const user = accounts[0]?.username || "";
    setUsername(user);
    void fillRandom(user);
  }, [open, accounts, fillRandom]);

  async function submit() {
    setErr("");
    setBusy(true);
    try {
      const res = await api.post<{ database: DB; password: string }>("/api/databases", {
        username,
        dbName,
        dbUser,
        password,
      });
      onDone(
        `Created ${res.database.dbName} / ${res.database.dbUser}. The password is saved and shown in the list.`,
        res.database.id,
        res.password,
      );
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  const prefix = `${username || "user"}_`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create database</DialogTitle>
          <DialogDescription>
            Empty suffix or password is filled with a random value. Final names look like alice_k7m2nq.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label>Account</Label>
            <NativeSelect
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                void fillRandom(e.target.value);
              }}
            >
              {accounts.map((a) => (
                <option key={a.username} value={a.username}>
                  {a.username}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="db-name">DB name suffix</Label>
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">{prefix}</span>
              <Input
                id="db-name"
                placeholder="auto"
                value={dbName}
                onChange={(e) => setDbName(e.target.value)}
              />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="db-user">DB user suffix</Label>
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">{prefix}</span>
              <Input
                id="db-user"
                placeholder="same as DB name"
                value={dbUser}
                onChange={(e) => setDbUser(e.target.value)}
              />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="db-pass">Password</Label>
            <PasswordInput
              id="db-pass"
              placeholder="auto"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void fillRandom(username, "suffix")}
            >
              <RefreshCw data-icon="inline-start" />
              Random suffix
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void fillRandom(username, "password")}
            >
              <RefreshCw data-icon="inline-start" />
              Random password
            </Button>
          </div>
          {err ? <p className="text-sm text-destructive">{err}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy || !engine}>
            {busy ? "Creating…" : "Create"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ResetDbPasswordDialog({
  db,
  onClose,
  onDone,
}: {
  db: DB | null;
  onClose: () => void;
  onDone: (id: number, password: string) => void;
}) {
  const [password, setPassword] = useState("");
  const [newPass, setNewPass] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    setPassword("");
    setNewPass("");
    setErr("");
  }, [db]);

  async function submit() {
    if (!db) return;
    setErr("");
    if (password.length < 8) return setErr("Password needs at least 8 characters.");
    setBusy(true);
    try {
      const out = await api.put<{ password: string }>(`/api/databases/${db.id}/password`, {
        password,
      });
      const pw = out.password || password;
      setNewPass(pw);
      onDone(db.id, pw);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={!!db} onOpenChange={(v) => !v && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reset password · {db?.dbName}</DialogTitle>
          <DialogDescription>
            This changes the MySQL user password and saves it so it can be shown again.
          </DialogDescription>
        </DialogHeader>
        {newPass ? (
          <div className="flex items-center gap-2">
            <Input readOnly value={newPass} className="font-mono" />
            <Button variant="outline" size="icon" aria-label="Copy" onClick={() => copy(newPass)}>
              <Copy />
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            <Label htmlFor="rdb-pass">New password</Label>
            <div className="flex gap-2">
              <PasswordInput
                id="rdb-pass"
                autoFocus
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label="Random password"
                onClick={() => void suggestPassword().then(setPassword)}
              >
                <Wand2 />
              </Button>
            </div>
            {err ? <p className="text-sm text-destructive">{err}</p> : null}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {newPass ? "Done" : "Cancel"}
          </Button>
          {!newPass ? (
            <Button onClick={() => void submit()} disabled={busy}>
              {busy ? "Saving…" : "Reset password"}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ImportDialog({
  db,
  onClose,
  onDone,
}: {
  db: DB | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [pct, setPct] = useState<number | null>(null);
  const [speed, setSpeed] = useState(0);
  const [live, setLive] = useState(false);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");
  const [token, setToken] = useState(0);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => {
    setFile(null);
    setPct(null);
    setSpeed(0);
    setLive(false);
    setErr("");
    setOk("");
  }, [db]);

  async function start() {
    if (!db || !file) return;
    setErr("");
    setOk("");
    setPct(0);
    setSpeed(0);
    setLive(true);
    setToken((n) => n + 1);
    const ctrl = new AbortController();
    abort.current = ctrl;
    try {
      await api.uploadProgress(
        `/api/databases/${db.id}/import`,
        file,
        (p, s) => {
          setPct(p);
          setSpeed(s);
        },
        "file",
        ctrl.signal,
      );
      setOk(`Imported into ${db.dbName}`);
      onDone();
    } catch (e) {
      if (uploadWasCancelled(e)) {
        setLive(false);
        return;
      }
      setErr(errMsg(e));
    } finally {
      abort.current = null;
      setLive(false);
    }
  }

  return (
    <Dialog open={!!db} onOpenChange={(v) => !v && !live && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import into {db?.dbName}</DialogTitle>
          <DialogDescription>
            Tables in this database are replaced by the file. Use a .sql, .gz, or .zip dump up to 10GB.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          <input
            type="file"
            accept=".sql,.gz,.zip,application/gzip,application/zip,application/sql"
            disabled={live}
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            className="text-sm text-muted-foreground file:mr-3 file:rounded-md file:border file:border-input file:bg-transparent file:px-2.5 file:py-1 file:text-sm file:font-medium file:text-foreground"
          />
          {pct !== null ? (
            <div className="flex flex-col gap-1.5">
              <Progress value={pct} />
              <span className="text-xs text-muted-foreground">
                {pct >= 100
                  ? "File sent. MySQL import is still running."
                  : `Sending the file${speed > 0 ? ` at ${formatRate(speed)}/s` : ""}.`}
              </span>
            </div>
          ) : null}
          {ok ? (
            <Alert>
              <AlertDescription>{ok}</AlertDescription>
            </Alert>
          ) : null}
          {err ? <p className="text-sm text-destructive">{err}</p> : null}
          {db && token > 0 ? <LogView id={db.id} token={token} /> : null}
        </div>
        <DialogFooter>
          {live && (pct ?? 0) < 100 ? (
            <Button variant="destructive" onClick={() => abort.current?.abort()}>
              Cancel upload
            </Button>
          ) : (
            <>
              <Button variant="outline" onClick={onClose} disabled={live}>
                Close
              </Button>
              <Button onClick={() => void start()} disabled={!file || live}>
                {live ? "Importing…" : "Start import"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function LogDialog({ db, onClose }: { db: DB | null; onClose: () => void }) {
  return (
    <Dialog open={!!db} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Import log · {db?.dbName}</DialogTitle>
          <DialogDescription>The server appends to this log as it imports.</DialogDescription>
        </DialogHeader>
        {db ? <LogView id={db.id} token={db.id} /> : null}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function LogView({ id, token }: { id: number; token: number }) {
  const [text, setText] = useState("");

  useEffect(() => {
    setText("");
    let stop = false;
    let offset = 0;
    const path = `/api/databases/${id}/import-log`;
    async function pull() {
      if (stop) return;
      try {
        const data = await api.get<{ text: string; offset: number }>(`${path}?offset=${offset}`);
        if (stop || !data) return;
        if (data.text) setText((t) => t + data.text);
        if (typeof data.offset === "number") offset = data.offset;
      } catch {
        /* the next poll retries */
      }
    }
    void pull();
    const t = window.setInterval(() => void pull(), 1000);
    return () => {
      stop = true;
      window.clearInterval(t);
    };
  }, [id, token]);

  return (
    <pre className="max-h-80 w-full overflow-auto rounded-lg bg-[#0f172a] p-3 font-mono text-xs whitespace-pre-wrap text-slate-200">
      {text || "Waiting for log…"}
    </pre>
  );
}

function RedisTab() {
  const [status, setStatus] = useState<RedisStatusData | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const loadRedis = useCallback(async () => {
    try {
      const st = await api.get<RedisStatusData>("/api/redis/status");
      setStatus(st);
      setErr("");
    } catch (e) {
      setErr(errMsg(e));
    }
  }, []);

  useEffect(() => {
    void loadRedis();
    const t = window.setInterval(() => void loadRedis(), 4000);
    return () => window.clearInterval(t);
  }, [loadRedis]);

  async function start() {
    setBusy(true);
    try {
      const st = await api.post<RedisStatusData>("/api/redis/start", {});
      setStatus(st);
      setErr("");
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {err && !status ? (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertDescription>{err}</AlertDescription>
        </Alert>
      ) : null}
      {!status ? (
        <Skeleton className="h-28 w-full rounded-xl" />
      ) : !status.installed ? (
        <Alert>
          <AlertTitle>{status.message || "Install Redis from Software first"}</AlertTitle>
        </Alert>
      ) : !status.active || !status.ready ? (
        <Alert variant="destructive">
          <TriangleAlert />
          <AlertTitle>{status.message || "Redis is installed but not running"}</AlertTitle>
          <AlertDescription>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void start()}>
              {busy ? "Starting…" : "Start"}
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Badge>
            <Zap data-icon="inline-start" />
            Running
          </Badge>
          {status.version ? <Badge variant="outline">{status.version}</Badge> : null}
          <Button size="sm" variant="outline" onClick={() => void loadRedis()}>
            <RefreshCw data-icon="inline-start" />
            Refresh
          </Button>
          <Button size="sm" variant="ghost" onClick={() => goClassic("/redis")}>
            <ExternalLink data-icon="inline-start" />
            Open live status
          </Button>
        </div>
      )}
      <RedisConfigControls />
    </div>
  );
}

function RedisConfigControls() {
  const [st, setSt] = useState<RedisSettings | null>(null);
  const [err, setErr] = useState("");
  const [conf, setConf] = useState("");
  const [formBusy, setFormBusy] = useState(false);
  const [fileBusy, setFileBusy] = useState(false);

  // form fields
  const [bind, setBind] = useState("127.0.0.1");
  const [port, setPort] = useState(6379);
  const [password, setPassword] = useState("");
  const [clearPassword, setClearPassword] = useState(false);
  const [protectedMode, setProtectedMode] = useState(true);
  const [maxMemory, setMaxMemory] = useState("");
  const [maxMemoryPolicy, setMaxMemoryPolicy] = useState("noeviction");
  const [appendOnly, setAppendOnly] = useState(false);
  const [saveToDisk, setSaveToDisk] = useState(true);
  const [timeout, setTimeoutVal] = useState(0);
  const [databases, setDatabases] = useState(16);
  const [ioThreads, setIoThreads] = useState(1);
  const [ioThreadsDoReads, setIoThreadsDoReads] = useState(false);

  const apply = useCallback((data: RedisSettings) => {
    setSt(data);
    setConf(data.conf || "");
    setBind(data.bind || "127.0.0.1");
    setPort(data.port || 6379);
    setPassword("");
    setClearPassword(false);
    setProtectedMode(data.protectedMode);
    setMaxMemory(data.maxMemory === "0" ? "" : data.maxMemory);
    setMaxMemoryPolicy(data.maxMemoryPolicy || "noeviction");
    setAppendOnly(data.saveToDisk === false ? false : data.appendOnly);
    setSaveToDisk(data.saveToDisk !== false);
    setTimeoutVal(data.timeout || 0);
    setDatabases(data.databases || 16);
    setIoThreads(data.ioThreads || 1);
    setIoThreadsDoReads(!!data.ioThreadsDoReads && (data.ioThreads || 1) > 1);
  }, []);

  const load = useCallback(async () => {
    setErr("");
    try {
      const data = await api.get<RedisSettings>("/api/software/redis");
      apply(data);
    } catch (e) {
      setErr(errMsg(e));
    }
  }, [apply]);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveForm() {
    if (!window.confirm("Save settings and restart Redis?")) return;
    setFormBusy(true);
    try {
      const toDisk = saveToDisk !== false;
      const next = await api.put<RedisSettings>("/api/software/redis", {
        bind,
        port,
        password,
        clearPassword,
        protectedMode,
        maxMemoryPolicy,
        saveToDisk: toDisk,
        appendOnly: toDisk && appendOnly,
        maxMemory: maxMemory.trim() || "0",
        timeout,
        databases,
        ioThreads,
        ioThreadsDoReads,
      });
      apply(next);
      window.alert("Redis settings saved and restarted");
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setFormBusy(false);
    }
  }

  async function saveFile() {
    if (!window.confirm("Write redis.conf and restart Redis?")) return;
    setFileBusy(true);
    try {
      const next = await api.put<RedisSettings>("/api/software/redis/conf", { conf });
      apply(next);
      window.alert("redis.conf saved and Redis restarted");
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setFileBusy(false);
    }
  }

  if (err && !st) {
    return (
      <Alert variant="destructive">
        <TriangleAlert />
        <AlertDescription>{err}</AlertDescription>
      </Alert>
    );
  }
  if (!st) return <Skeleton className="h-64 w-full rounded-xl" />;
  if (!st.installed) {
    return (
      <Alert>
        <AlertTitle>Install Redis from Software first.</AlertTitle>
      </Alert>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Redis settings</CardTitle>
          {st.version ? <CardDescription>{st.version}</CardDescription> : null}
        </CardHeader>
        <Separator />
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-2">
              <Label htmlFor="r-bind">Bind</Label>
              <Input
                id="r-bind"
                placeholder="127.0.0.1"
                value={bind}
                onChange={(e) => setBind(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="r-port">Port</Label>
              <Input
                id="r-port"
                type="number"
                min={1}
                max={65535}
                value={port}
                onChange={(e) => setPort(Number(e.target.value))}
              />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="r-pass">Password</Label>
            <PasswordInput
              id="r-pass"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={st.hasPassword ? "A password is set. Leave blank to keep it." : "Leave blank for no password."}
            />
          </div>
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="r-clear">Remove password</Label>
            <Switch id="r-clear" checked={clearPassword} onCheckedChange={setClearPassword} />
          </div>
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="r-protected">Protected mode</Label>
            <Switch id="r-protected" checked={protectedMode} onCheckedChange={setProtectedMode} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="r-maxmem">Max memory</Label>
            <Input
              id="r-maxmem"
              placeholder="256mb"
              value={maxMemory}
              onChange={(e) => setMaxMemory(e.target.value)}
            />
            <span className="text-xs text-muted-foreground">
              Examples: 256mb, 1gb. Empty means unlimited.
            </span>
          </div>
          <div className="flex flex-col gap-2">
            <Label>Eviction policy</Label>
            <NativeSelect value={maxMemoryPolicy} onChange={(e) => setMaxMemoryPolicy(e.target.value)}>
              {EVICTION_POLICIES.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="r-disk">Save to disk</Label>
            <Switch
              id="r-disk"
              checked={saveToDisk}
              onCheckedChange={(on) => {
                setSaveToDisk(on);
                if (!on) setAppendOnly(false);
              }}
            />
          </div>
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="r-aof">AOF persistence</Label>
            <Switch
              id="r-aof"
              checked={appendOnly}
              disabled={!saveToDisk}
              onCheckedChange={setAppendOnly}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="flex flex-col gap-2">
              <Label htmlFor="r-timeout">Idle timeout (s)</Label>
              <Input
                id="r-timeout"
                type="number"
                min={0}
                value={timeout}
                onChange={(e) => setTimeoutVal(Number(e.target.value))}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="r-dbs">Logical databases</Label>
              <Input
                id="r-dbs"
                type="number"
                min={1}
                max={1024}
                value={databases}
                onChange={(e) => setDatabases(Number(e.target.value))}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="r-io">I/O threads</Label>
              <Input
                id="r-io"
                type="number"
                min={1}
                max={128}
                value={ioThreads}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  setIoThreads(n);
                  if ((n || 1) <= 1) setIoThreadsDoReads(false);
                }}
              />
            </div>
          </div>
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="r-ioreads">I/O threads read</Label>
            <Switch
              id="r-ioreads"
              checked={ioThreadsDoReads}
              disabled={(ioThreads || 1) <= 1}
              onCheckedChange={setIoThreadsDoReads}
            />
          </div>
          <div>
            <Button disabled={formBusy} onClick={() => void saveForm()}>
              {formBusy ? "Saving…" : "Save settings and restart"}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>redis.conf</CardTitle>
          {st.confPath ? <CardDescription>{st.confPath}</CardDescription> : null}
        </CardHeader>
        <Separator />
        <CardContent className="flex flex-col gap-3">
          <textarea
            value={conf}
            onChange={(e) => setConf(e.target.value)}
            spellCheck={false}
            rows={16}
            className="w-full rounded-lg border border-input bg-transparent p-2.5 font-mono text-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
          />
          <div className="flex flex-wrap gap-2">
            <Button disabled={fileBusy || !conf.trim()} onClick={() => void saveFile()}>
              {fileBusy ? "Saving…" : "Save file and restart"}
            </Button>
            <Button variant="outline" onClick={() => void load()}>
              Reload file
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function ConfigTab() {
  const [cfg, setCfg] = useState<DBConfig | null>(null);
  const [ramGB, setRamGB] = useState(1);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const loadConfig = useCallback(async (gb?: number) => {
    setErr("");
    try {
      const q = gb && gb > 0 ? `?ramGB=${gb}` : "";
      const st = await api.get<DBConfig>(`/api/databases/config${q}`);
      setCfg(st);
      const nextGB = gb && gb > 0 ? gb : st.ramGB || st.suggestedGB || 1;
      setRamGB(nextGB);
      setValues((prev) => {
        const next: Record<string, string> = {};
        for (const s of st.settings || []) {
          if (s.name === "bind_address") {
            next[s.name] = gb && prev.bind_address ? prev.bind_address : s.value;
          } else if (gb && s.recommend) {
            next[s.name] = s.recommend;
          } else {
            next[s.name] = s.value;
          }
        }
        return next;
      });
    } catch (e) {
      setErr(errMsg(e));
    }
  }, []);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  async function applyConfig() {
    if (!window.confirm(`Restart ${engineLabel(cfg?.engine || "") || "database"} with this config?`)) {
      return;
    }
    setBusy(true);
    try {
      const st = await api.put<DBConfig>("/api/databases/config", { ramGB, settings: values });
      setCfg(st);
      const map: Record<string, string> = {};
      for (const s of st.settings || []) map[s.name] = s.value;
      setValues(map);
      window.alert("Saved and restarted " + (engineLabel(st.engine) || "database"));
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  if (err && !cfg) {
    return (
      <Alert variant="destructive">
        <TriangleAlert />
        <AlertDescription>{err}</AlertDescription>
      </Alert>
    );
  }
  if (!cfg) return <Skeleton className="h-64 w-full rounded-xl" />;
  if (!cfg.installed) {
    return (
      <Alert>
        <AlertTitle>{cfg.message || "Install MySQL or MariaDB first"}</AlertTitle>
      </Alert>
    );
  }

  const bindSetting = cfg.settings?.find((s) => s.name === "bind_address");

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Optimize for RAM</CardTitle>
          <CardDescription>
            Value shows the current setting. Changing Optimize for RAM fills the preset for that amount.
          </CardDescription>
        </CardHeader>
        <Separator />
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex flex-col gap-2">
                <Label>RAM target</Label>
                <NativeSelect
                  className="w-48"
                  value={String(ramGB)}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    setRamGB(n);
                    void loadConfig(n);
                  }}
                >
                  {RAM_OPTIONS.map((n) => (
                    <option key={n} value={n}>
                      {cfg.suggestedGB === n ? `${n} GB (server RAM)` : `${n} GB`}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              {cfg.totalRAM ? (
                <span className="pb-2 text-sm text-muted-foreground">
                  Server {formatBytes(cfg.totalRAM)}
                  {cfg.active ? "" : " · service stopped"}
                  {cfg.version ? ` · ${cfg.engine}` : ""}
                </span>
              ) : null}
            </div>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => void loadConfig(cfg.suggestedGB)}>
                Use server RAM
              </Button>
              <Button disabled={busy || !cfg.installed} onClick={() => void applyConfig()}>
                {busy ? "Applying…" : "Apply and restart"}
              </Button>
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="bind-addr">Bind address</Label>
            <Input
              id="bind-addr"
              placeholder="127.0.0.1"
              value={values.bind_address || ""}
              onChange={(e) => setValues((cur) => ({ ...cur, bind_address: e.target.value }))}
            />
            <span className="text-xs text-muted-foreground">Live {bindSetting?.live || "—"}</span>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>my.cnf settings</CardTitle>
          {cfg.confPath ? <CardDescription>{cfg.confPath}</CardDescription> : null}
        </CardHeader>
        <Separator />
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Setting</TableHead>
                <TableHead>Value</TableHead>
                <TableHead>Live</TableHead>
                <TableHead>Preset</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(cfg.settings || [])
                .filter((s) => s.name !== "bind_address")
                .map((s) => (
                  <TableRow key={s.name}>
                    <TableCell>
                      <div className="font-medium">{s.label}</div>
                      <div className="text-xs text-muted-foreground">{s.name}</div>
                    </TableCell>
                    <TableCell className="w-64">
                      <Input
                        value={values[s.name] ?? s.value}
                        onChange={(e) =>
                          setValues((cur) => ({ ...cur, [s.name]: e.target.value }))
                        }
                      />
                    </TableCell>
                    <TableCell className="text-muted-foreground">{s.live || "—"}</TableCell>
                    <TableCell className="text-muted-foreground">{s.recommend || "—"}</TableCell>
                  </TableRow>
                ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}

function MonitorTab() {
  const [data, setData] = useState<MonitorData | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let stop = false;
    async function load() {
      try {
        const st = await api.get<MonitorData>("/api/databases/monitor");
        if (stop) return;
        setData(st);
        setError("");
      } catch (e) {
        if (!stop) setError(errMsg(e));
      }
    }
    void load();
    const t = window.setInterval(load, 4000);
    return () => {
      stop = true;
      window.clearInterval(t);
    };
  }, []);

  if (error && !data) {
    return (
      <Alert variant="destructive">
        <TriangleAlert />
        <AlertDescription>{error}</AlertDescription>
      </Alert>
    );
  }
  if (!data) return <Skeleton className="h-64 w-full rounded-xl" />;

  const sql = data.sql;
  const redis = data.redis;
  const label = engineLabel(sql?.engine || "") || "SQL";

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle>{label} slow queries</CardTitle>
        </CardHeader>
        <Separator />
        <CardContent className="flex flex-col gap-4">
          {!sql?.installed ? (
            <Alert>
              <AlertTitle>{sql?.message || "Install MySQL or MariaDB first"}</AlertTitle>
            </Alert>
          ) : !sql.active || !sql.ready ? (
            <Alert variant="destructive">
              <TriangleAlert />
              <AlertTitle>{sql.message || `${label} is not running`}</AlertTitle>
            </Alert>
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <StatBox
                  label="Slow query log"
                  value={sql.slowQueryLog ? "On" : "Off"}
                  sub={`threshold ${sql.longQueryTime || "—"}s`}
                />
                <StatBox
                  label="Slow queries"
                  value={sql.slowQueries.toLocaleString()}
                  sub={`${sql.questions.toLocaleString()} questions`}
                />
                <StatBox
                  label="Queries / sec"
                  value={sql.qps.toFixed(1)}
                  sub={`${sql.threadsRunning} running · ${sql.threadsConnected} connected`}
                />
                <StatBox
                  label="Unused indexes"
                  value={sql.logQueriesNotUsingIndexes ? "Logged" : "Off"}
                  sub={`${sql.logOutput || "FILE"}${sql.slowLogFile ? ` · ${sql.slowLogFile}` : ""}`}
                />
              </div>
              {sql.running && sql.running.length > 0 ? (
                <div className="flex flex-col gap-2">
                  <p className="text-sm font-medium">Running long queries</p>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Id</TableHead>
                        <TableHead>User</TableHead>
                        <TableHead>DB</TableHead>
                        <TableHead>Time</TableHead>
                        <TableHead>State</TableHead>
                        <TableHead>Query</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {sql.running.map((p) => (
                        <TableRow key={String(p.id) + (p.info || "")}>
                          <TableCell>{p.id}</TableCell>
                          <TableCell>{p.user || "—"}</TableCell>
                          <TableCell>{p.db || "—"}</TableCell>
                          <TableCell className="tabular-nums">{p.time}s</TableCell>
                          <TableCell className="text-muted-foreground">{p.state || "—"}</TableCell>
                          <TableCell className="max-w-xs truncate font-mono text-xs">
                            {p.info || ""}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : null}
              <div className="flex flex-col gap-2">
                <p className="text-sm font-medium">Heaviest statements</p>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Schema</TableHead>
                      <TableHead>Count</TableHead>
                      <TableHead>Avg (ms)</TableHead>
                      <TableHead>Max (ms)</TableHead>
                      <TableHead>Rows</TableHead>
                      <TableHead>Query</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(sql.recent || []).length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={6} className="text-center text-muted-foreground">
                          No statement digest yet.
                        </TableCell>
                      </TableRow>
                    ) : (
                      (sql.recent || []).map((r) => (
                        <TableRow key={(r.schema || "") + r.query + (r.lastSeen || "")}>
                          <TableCell>{r.schema || "—"}</TableCell>
                          <TableCell className="tabular-nums">{r.count.toLocaleString()}</TableCell>
                          <TableCell className="tabular-nums">{r.avgMs.toFixed(1)}</TableCell>
                          <TableCell className="tabular-nums">{r.maxMs.toFixed(1)}</TableCell>
                          <TableCell className="tabular-nums">
                            {r.rowsExamined.toLocaleString()}
                          </TableCell>
                          <TableCell className="max-w-xs truncate font-mono text-xs">
                            {r.query}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Redis</CardTitle>
        </CardHeader>
        <Separator />
        <CardContent className="flex flex-col gap-4">
          {!redis?.installed ? (
            <Alert>
              <AlertTitle>{redis?.message || "Install Redis from Software first"}</AlertTitle>
            </Alert>
          ) : !redis.active || !redis.ready ? (
            <Alert variant="destructive">
              <TriangleAlert />
              <AlertTitle>{redis.message || "Redis is not running"}</AlertTitle>
            </Alert>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <StatBox
                label="Memory"
                value={redis.usedMemoryHuman || formatBytes(redis.usedMemory)}
                sub={redis.maxMemory ? `of ${formatBytes(redis.maxMemory)}` : "no limit"}
              />
              <StatBox label="Ops / sec" value={redis.opsPerSec.toLocaleString()} />
              <StatBox
                label="Clients"
                value={String(redis.connectedClients)}
                sub={`${redis.keys.toLocaleString()} keys`}
              />
              <StatBox label="Hit rate" value={`${redis.hitRate.toFixed(1)}%`} />
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function StatBox({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="flex flex-col gap-1 rounded-lg bg-muted/40 p-3">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="text-lg font-medium tabular-nums">{value}</span>
      {sub ? <span className="text-xs text-muted-foreground">{sub}</span> : null}
    </div>
  );
}
