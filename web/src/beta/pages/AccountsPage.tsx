import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Ban,
  Copy,
  Eye,
  FolderOpen,
  Gauge,
  KeyRound,
  MoreHorizontal,
  Play,
  Plus,
  Search,
  SquareTerminal,
  Trash2,
  Users,
  Wand2,
  Zap,
} from "lucide-react";

import { api } from "@/lib/api";
import { goClassic } from "@/beta/lib/classic";
import { StatusBadge, type RedisState } from "@/beta/components/status-badge";
import { Alert, AlertDescription } from "@/beta/components/ui/alert";
import { Badge } from "@/beta/components/ui/badge";
import { Button } from "@/beta/components/ui/button";
import { Card, CardContent } from "@/beta/components/ui/card";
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
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/beta/components/ui/dropdown-menu";
import { Input } from "@/beta/components/ui/input";
import { Label } from "@/beta/components/ui/label";
import { NativeSelect } from "@/beta/components/ui/native-select";
import { PasswordInput } from "@/beta/components/ui/password-input";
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

type Account = {
  id: number;
  username: string;
  suspended?: boolean;
  phpCli?: string;
  pythonCli?: string;
  nodeCli?: string;
  diskQuotaMB?: number;
};

type Pkg = { name: string; installedVersions?: string[] };

type UserRedis = {
  username: string;
  enabled: boolean;
  active?: boolean;
  installed?: boolean;
  host?: string;
  port?: number;
  password?: string;
  maxMemoryMB?: number;
  usedMemoryMB?: number;
  file?: string;
  message?: string;
};

type FtpRow = { id: number; login: string; home: string; username: string };

type Versions = { php: string[]; python: string[]; nodejs: string[] };

function redisState(r?: UserRedis): RedisState {
  if (!r || !r.enabled) return "off";
  return r.active ? "running" : "down";
}

function errMsg(e: unknown) {
  return e instanceof Error ? e.message : "Request failed";
}

async function suggestPassword(): Promise<string> {
  const d = await api.get<{ password: string }>("/api/password/suggest");
  return d.password;
}

function copy(text: string) {
  void navigator.clipboard?.writeText(text);
}

export function AccountsPage() {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [redis, setRedis] = useState<Record<string, UserRedis>>({});
  const [versions, setVersions] = useState<Versions>({ php: [], python: [], nodejs: [] });
  const [admin, setAdmin] = useState(false);
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState("");

  // dialog state
  const [addOpen, setAddOpen] = useState(false);
  const [pwUser, setPwUser] = useState<string | null>(null);
  const [showPwUser, setShowPwUser] = useState<string | null>(null);
  const [quotaAcct, setQuotaAcct] = useState<Account | null>(null);
  const [redisAcct, setRedisAcct] = useState<Account | null>(null);
  const [cliAcct, setCliAcct] = useState<Account | null>(null);
  const [ftpAcct, setFtpAcct] = useState<Account | null>(null);

  const load = useCallback(async () => {
    try {
      const [list, rows] = await Promise.all([
        api.get<Account[]>("/api/accounts"),
        api.get<UserRedis[]>("/api/accounts/redis").catch(() => [] as UserRedis[]),
      ]);
      setAccounts(list);
      const map: Record<string, UserRedis> = {};
      for (const r of rows || []) map[r.username] = r;
      setRedis(map);
    } catch {
      setAccounts((prev) => prev ?? []);
    }
  }, []);

  useEffect(() => {
    void api
      .get<{ admin?: boolean }>("/api/me")
      .then((me) => setAdmin(!!me.admin))
      .catch(() => undefined);
    void api
      .get<Pkg[]>("/api/software")
      .then((pkgs) => {
        const find = (n: string) => pkgs.find((p) => p.name === n)?.installedVersions || [];
        setVersions({ php: find("php"), python: find("python"), nodejs: find("nodejs") });
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    let stop = false;
    const tick = () => {
      if (!stop) void load();
    };
    tick();
    const t = window.setInterval(tick, 5000);
    return () => {
      stop = true;
      window.clearInterval(t);
    };
  }, [load]);

  async function remove(username: string) {
    if (!window.confirm(`Delete account "${username}"? This removes the Linux user and its home.`)) {
      return;
    }
    setBusy(username);
    try {
      await api.delete(`/api/accounts/${encodeURIComponent(username)}`);
      await load();
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setBusy("");
    }
  }

  async function toggleSuspend(a: Account) {
    setBusy(a.username);
    try {
      await api.post(`/api/accounts/${encodeURIComponent(a.username)}/${a.suspended ? "unsuspend" : "suspend"}`);
      await load();
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setBusy("");
    }
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = accounts || [];
    return q ? rows.filter((a) => a.username.toLowerCase().includes(q)) : rows;
  }, [accounts, query]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => setAddOpen(true)}>
          <Plus data-icon="inline-start" />
          Add account
        </Button>
        <div className="relative w-full max-w-xs">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search users"
            className="pl-8"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>

      <Card>
        <CardContent>
          {!accounts ? (
            <div className="flex flex-col gap-2">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>User</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Quota</TableHead>
                  <TableHead>Default CLI</TableHead>
                  <TableHead>Redis</TableHead>
                  <TableHead className="w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center text-muted-foreground">
                      No accounts
                    </TableCell>
                  </TableRow>
                ) : (
                  filtered.map((a) => (
                    <TableRow key={a.id}>
                      <TableCell className="font-medium">{a.username}</TableCell>
                      <TableCell>
                        {a.suspended ? (
                          <Badge variant="destructive">Suspended</Badge>
                        ) : (
                          <Badge variant="outline">Active</Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        {a.diskQuotaMB ? (
                          <span className="tabular-nums">{a.diskQuotaMB} MB</span>
                        ) : (
                          <Badge variant="outline">∞</Badge>
                        )}
                      </TableCell>
                      <TableCell className="text-muted-foreground text-xs">
                        PHP {a.phpCli || "sys"} · Py {a.pythonCli || "sys"} · Node {a.nodeCli || "sys"}
                      </TableCell>
                      <TableCell>
                        <StatusBadge state={redisState(redis[a.username])} />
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
                            <DropdownMenuGroup>
                              <DropdownMenuItem onClick={() => setPwUser(a.username)}>
                                <KeyRound />
                                Reset password
                              </DropdownMenuItem>
                              {admin ? (
                                <DropdownMenuItem onClick={() => setShowPwUser(a.username)}>
                                  <Eye />
                                  Show password
                                </DropdownMenuItem>
                              ) : null}
                              <DropdownMenuItem onClick={() => setCliAcct(a)}>
                                <SquareTerminal />
                                Edit CLI
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => goClassic(`/php?user=${encodeURIComponent(a.username)}`)}>
                                <Zap />
                                PHP-FPM
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => setQuotaAcct(a)}>
                                <Gauge />
                                Quota
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => setRedisAcct(a)}>
                                <Zap />
                                Redis
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => setFtpAcct(a)}>
                                <Users />
                                FTP users
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => goClassic("/files")}>
                                <FolderOpen />
                                Open files
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                disabled={busy === a.username}
                                onClick={() => void toggleSuspend(a)}
                              >
                                {a.suspended ? <Play /> : <Ban />}
                                {a.suspended ? "Unsuspend" : "Suspend"}
                              </DropdownMenuItem>
                            </DropdownMenuGroup>
                            <DropdownMenuSeparator />
                            <DropdownMenuGroup>
                              <DropdownMenuItem
                                variant="destructive"
                                disabled={busy === a.username}
                                onClick={() => void remove(a.username)}
                              >
                                <Trash2 />
                                Delete account
                              </DropdownMenuItem>
                            </DropdownMenuGroup>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <AddAccountDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        onDone={() => {
          setAddOpen(false);
          void load();
        }}
      />
      <ResetPasswordDialog username={pwUser} onClose={() => setPwUser(null)} />
      <ShowPasswordDialog username={showPwUser} onClose={() => setShowPwUser(null)} />
      <CliDialog
        account={cliAcct}
        versions={versions}
        onClose={() => setCliAcct(null)}
        onDone={() => {
          setCliAcct(null);
          void load();
        }}
      />
      <QuotaDialog
        account={quotaAcct}
        onClose={() => setQuotaAcct(null)}
        onDone={() => {
          setQuotaAcct(null);
          void load();
        }}
      />
      <RedisDialog
        account={redisAcct}
        onClose={() => setRedisAcct(null)}
        onDone={() => {
          setRedisAcct(null);
          void load();
        }}
      />
      <FtpDialog account={ftpAcct} onClose={() => setFtpAcct(null)} />
    </div>
  );
}

function AddAccountDialog({
  open,
  onOpenChange,
  onDone,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onDone: () => void;
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (open) {
      setUsername("");
      setPassword("");
      setErr("");
    }
  }, [open]);

  async function submit() {
    setErr("");
    if (username.trim().length < 3) return setErr("Username needs at least 3 characters.");
    if (password.length < 8) return setErr("Password needs at least 8 characters.");
    setBusy(true);
    try {
      await api.post("/api/accounts", { username: username.trim(), password });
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
          <DialogTitle>Add account</DialogTitle>
          <DialogDescription>Create a Linux user and its home directory.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="add-user">Username</Label>
            <Input
              id="add-user"
              autoFocus
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="e.g. acme"
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="add-pass">Password</Label>
            <div className="flex gap-2">
              <PasswordInput
                id="add-pass"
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
          </div>
          {err ? <p className="text-sm text-destructive">{err}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy ? "Creating…" : "Create account"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ResetPasswordDialog({
  username,
  onClose,
}: {
  username: string | null;
  onClose: () => void;
}) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(false);

  useEffect(() => {
    setPassword("");
    setErr("");
    setDone(false);
  }, [username]);

  async function submit() {
    if (!username) return;
    setErr("");
    if (password.length < 8) return setErr("Password needs at least 8 characters.");
    setBusy(true);
    try {
      await api.put(`/api/accounts/${encodeURIComponent(username)}/password`, { password });
      setDone(true);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={!!username} onOpenChange={(v) => !v && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Reset password</DialogTitle>
          <DialogDescription>Set a new password for {username}.</DialogDescription>
        </DialogHeader>
        {done ? (
          <p className="text-sm text-muted-foreground">Password updated.</p>
        ) : (
          <div className="flex flex-col gap-2">
            <Label htmlFor="rp-pass">New password</Label>
            <div className="flex gap-2">
              <PasswordInput
                id="rp-pass"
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
            {done ? "Close" : "Cancel"}
          </Button>
          {!done ? (
            <Button onClick={() => void submit()} disabled={busy}>
              {busy ? "Saving…" : "Save password"}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ShowPasswordDialog({
  username,
  onClose,
}: {
  username: string | null;
  onClose: () => void;
}) {
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    setPassword("");
    setErr("");
    if (!username) return;
    let stop = false;
    void api
      .get<{ password: string }>(`/api/accounts/${encodeURIComponent(username)}/password`)
      .then((d) => !stop && setPassword(d.password))
      .catch((e) => !stop && setErr(errMsg(e)));
    return () => {
      stop = true;
    };
  }, [username]);

  return (
    <Dialog open={!!username} onOpenChange={(v) => !v && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Password · {username}</DialogTitle>
          <DialogDescription>Stored password for this Linux user.</DialogDescription>
        </DialogHeader>
        {err ? (
          <p className="text-sm text-destructive">{err}</p>
        ) : (
          <div className="flex items-center gap-2">
            <Input readOnly value={password} className="font-mono" />
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label="Copy"
              onClick={() => copy(password)}
            >
              <Copy />
            </Button>
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CliDialog({
  account,
  versions,
  onClose,
  onDone,
}: {
  account: Account | null;
  versions: Versions;
  onClose: () => void;
  onDone: () => void;
}) {
  const [php, setPhp] = useState("");
  const [python, setPython] = useState("");
  const [nodejs, setNodejs] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    setErr("");
    setPhp(account?.phpCli || "");
    setPython(account?.pythonCli || "");
    setNodejs(account?.nodeCli || "");
  }, [account]);

  async function submit() {
    if (!account) return;
    setErr("");
    setBusy(true);
    try {
      await api.put(`/api/accounts/${encodeURIComponent(account.username)}/cli`, { php, python, nodejs });
      onDone();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={!!account} onOpenChange={(v) => !v && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Default CLI · {account?.username}</DialogTitle>
          <DialogDescription>Pick the default interpreter version for this account.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label>PHP</Label>
            <NativeSelect value={php} onChange={(e) => setPhp(e.target.value)}>
              <option value="">system</option>
              {versions.php.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-2">
            <Label>Python</Label>
            <NativeSelect value={python} onChange={(e) => setPython(e.target.value)}>
              <option value="">system</option>
              {versions.python.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-2">
            <Label>Node</Label>
            <NativeSelect value={nodejs} onChange={(e) => setNodejs(e.target.value)}>
              <option value="">system</option>
              {versions.nodejs.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </NativeSelect>
          </div>
          {err ? <p className="text-sm text-destructive">{err}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy ? "Saving…" : "Save CLI"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function QuotaDialog({
  account,
  onClose,
  onDone,
}: {
  account: Account | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [limit, setLimit] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    setLimit(account?.diskQuotaMB || 0);
    setErr("");
  }, [account]);

  async function submit() {
    if (!account) return;
    setErr("");
    setBusy(true);
    try {
      await api.put(`/api/accounts/${encodeURIComponent(account.username)}/quota`, {
        limitMB: Number(limit) || 0,
      });
      onDone();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={!!account} onOpenChange={(v) => !v && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Disk quota</DialogTitle>
          <DialogDescription>Limit for {account?.username}. 0 means unlimited.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Label htmlFor="q-limit">Limit (MB)</Label>
          <Input
            id="q-limit"
            type="number"
            min={0}
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value))}
          />
          {err ? <p className="text-sm text-destructive">{err}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy ? "Saving…" : "Save quota"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RedisDialog({
  account,
  onClose,
  onDone,
}: {
  account: Account | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [info, setInfo] = useState<UserRedis | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [limit, setLimit] = useState(2048);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    setInfo(null);
    setErr("");
    if (!account) return;
    let stop = false;
    void api
      .get<UserRedis>(`/api/accounts/${encodeURIComponent(account.username)}/redis`)
      .then((d) => {
        if (stop) return;
        setInfo(d);
        setEnabled(!!d.enabled);
        setLimit(d.maxMemoryMB || 2048);
      })
      .catch((e) => !stop && setErr(errMsg(e)));
    return () => {
      stop = true;
    };
  }, [account]);

  async function submit() {
    if (!account) return;
    setErr("");
    setBusy(true);
    try {
      const d = await api.put<UserRedis>(`/api/accounts/${encodeURIComponent(account.username)}/redis`, {
        enabled,
        maxMemoryMB: Number(limit) || 0,
      });
      setInfo(d);
      onDone();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={!!account} onOpenChange={(v) => !v && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Redis · {account?.username}</DialogTitle>
          <DialogDescription>A dedicated Redis instance on a private port.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="r-enabled">Enable instance</Label>
            <Switch id="r-enabled" checked={enabled} onCheckedChange={setEnabled} />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="r-limit">Max memory (MB)</Label>
            <Input
              id="r-limit"
              type="number"
              min={64}
              value={limit}
              onChange={(e) => setLimit(Number(e.target.value))}
              disabled={!enabled}
            />
          </div>
          {info && info.enabled ? (
            <div className="flex flex-col gap-1 text-sm text-muted-foreground">
              <span>
                {info.active ? "Running" : "Stopped"}
                {info.port ? ` · port ${info.port}` : ""}
                {typeof info.usedMemoryMB === "number" ? ` · using ${info.usedMemoryMB} MB` : ""}
              </span>
              {info.password ? (
                <div className="flex items-center gap-2">
                  <Input readOnly value={info.password} className="h-7 font-mono" />
                  <Button
                    type="button"
                    variant="outline"
                    size="icon-sm"
                    aria-label="Copy password"
                    onClick={() => copy(info.password || "")}
                  >
                    <Copy />
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
          {err ? <p className="text-sm text-destructive">{err}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy ? "Saving…" : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function FtpDialog({ account, onClose }: { account: Account | null; onClose: () => void }) {
  const [rows, setRows] = useState<FtpRow[]>([]);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [home, setHome] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [created, setCreated] = useState("");

  const reload = useCallback(async (user: string) => {
    const list = await api.get<FtpRow[]>(`/api/ftp?user=${encodeURIComponent(user)}`);
    setRows(list);
  }, []);

  useEffect(() => {
    setRows([]);
    setName("");
    setPassword("");
    setHome("");
    setErr("");
    setCreated("");
    if (!account) return;
    void reload(account.username).catch((e) => setErr(errMsg(e)));
  }, [account, reload]);

  async function add() {
    if (!account) return;
    setErr("");
    if (!/^[a-z][a-z0-9]{1,15}$/.test(name.trim())) {
      return setErr("Name: 2–16 letters or digits, starting with a letter.");
    }
    if (password.length < 8) return setErr("Password needs at least 8 characters.");
    setBusy(true);
    try {
      const out = await api.post<{ user: FtpRow; password: string }>("/api/ftp", {
        username: account.username,
        name: name.trim(),
        password,
        home: home.trim(),
      });
      setCreated(`${out.user.login}  ${out.password}`);
      setName("");
      setPassword("");
      setHome("");
      await reload(account.username);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  async function del(row: FtpRow) {
    if (!window.confirm(`Delete ${row.login}?`)) return;
    setBusy(true);
    try {
      await api.delete(`/api/ftp/${row.id}`);
      if (account) await reload(account.username);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  async function reset(row: FtpRow) {
    const pw = window.prompt(`New FTP password for ${row.login} (min 8 chars)`);
    if (!pw) return;
    if (pw.length < 8) {
      window.alert("Password needs at least 8 characters.");
      return;
    }
    setBusy(true);
    try {
      await api.put(`/api/ftp/${row.id}/password`, { password: pw });
      window.alert("FTP password updated.");
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  async function show(row: FtpRow) {
    try {
      const out = await api.get<{ password: string }>(`/api/ftp/${row.id}/password`);
      copy(out.password);
      window.alert(`${row.login}: ${out.password}\n(copied to clipboard)`);
    } catch (e) {
      window.alert(errMsg(e));
    }
  }

  const base = `/home/${account?.username || "user"}`;

  return (
    <Dialog open={!!account} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>FTP users · {account?.username}</DialogTitle>
          <DialogDescription>
            Each login is jailed to its path. Leave the path empty to use {base}.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end gap-2">
            <div className="flex flex-col gap-1">
              <Label htmlFor="ftp-name">Name</Label>
              <Input
                id="ftp-name"
                className="w-32"
                placeholder="shop"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-1">
              <Label htmlFor="ftp-pass">Password</Label>
              <div className="flex gap-1">
                <PasswordInput
                  id="ftp-pass"
                  className="w-40"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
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
            </div>
            <div className="flex flex-1 flex-col gap-1">
              <Label htmlFor="ftp-home">Path (optional)</Label>
              <Input
                id="ftp-home"
                placeholder="domains/site.test/public_html"
                value={home}
                onChange={(e) => setHome(e.target.value)}
              />
            </div>
            <Button onClick={() => void add()} disabled={busy}>
              Add FTP user
            </Button>
          </div>

          {created ? (
            <Alert>
              <AlertDescription className="font-mono">{created}</AlertDescription>
            </Alert>
          ) : null}
          {err ? <p className="text-sm text-destructive">{err}</p> : null}

          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Login</TableHead>
                <TableHead>Path</TableHead>
                <TableHead className="w-40" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={3} className="text-center text-muted-foreground">
                    No extra FTP users yet.
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="font-medium">{row.login}</TableCell>
                    <TableCell className="text-muted-foreground">{row.home}</TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="xs" onClick={() => void show(row)}>
                          Show
                        </Button>
                        <Button variant="ghost" size="xs" onClick={() => void reset(row)}>
                          Reset
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          className="text-destructive"
                          disabled={busy}
                          onClick={() => void del(row)}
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
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
