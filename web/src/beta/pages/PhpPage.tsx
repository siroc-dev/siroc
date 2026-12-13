import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";

import { api } from "@/lib/api";
import { formatBytes, type UserUsage } from "@/lib/usage";
import { asList } from "@/lib/lists";
import { jobLabel, type InstallJob, type InstallQueue } from "@/lib/jobs";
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
import { Input } from "@/beta/components/ui/input";
import { Label } from "@/beta/components/ui/label";
import { NativeSelect } from "@/beta/components/ui/native-select";
import { Separator } from "@/beta/components/ui/separator";
import { Skeleton } from "@/beta/components/ui/skeleton";
import { Switch } from "@/beta/components/ui/switch";

type Account = { username: string };
type PHPExt = {
  name: string;
  title: string;
  source: string;
  aptPkg?: string;
  pecl?: string;
  installed: boolean;
  available: boolean;
  zend?: boolean;
};
type FPM = {
  pm: string;
  maxChildren: number;
  startServers: number;
  minSpare: number;
  maxSpare: number;
  idleTimeout: string;
  maxRequests: number;
  memoryLimit: string;
  maxExecutionTime: number;
  maxInputTime: number;
  postMaxSize: string;
  uploadMaxFilesize: string;
  displayErrors: boolean;
  timezone: string;
  disableFunctions: string;
  openBasedir: boolean;
  extensions: Record<string, string[]>;
};

const timezones = [
  "UTC",
  "Asia/Bangkok",
  "Asia/Tokyo",
  "Asia/Singapore",
  "Europe/London",
  "Europe/Berlin",
  "America/New_York",
  "America/Los_Angeles",
];

function errMsg(e: unknown) {
  return e instanceof Error ? e.message : "Request failed";
}

function phpPoolError(s: FPM) {
  if (s.maxChildren < 1 || s.maxChildren > 256) return "Max children must be 1-256.";
  if (s.pm !== "dynamic") return "";
  if (s.minSpare < 1 || s.minSpare > s.maxChildren) return `Min spare must be 1-${s.maxChildren}.`;
  if (s.maxSpare < s.minSpare || s.maxSpare > s.maxChildren) {
    return `Max spare must be between min spare (${s.minSpare}) and max children (${s.maxChildren}).`;
  }
  if (s.startServers < s.minSpare || s.startServers > s.maxSpare) {
    return `Start servers must be between min spare (${s.minSpare}) and max spare (${s.maxSpare}).`;
  }
  return "";
}

function emptyFPM(): FPM {
  return {
    pm: "ondemand",
    maxChildren: 20,
    startServers: 2,
    minSpare: 1,
    maxSpare: 4,
    idleTimeout: "10s",
    maxRequests: 500,
    memoryLimit: "256M",
    maxExecutionTime: 60,
    maxInputTime: 60,
    postMaxSize: "64M",
    uploadMaxFilesize: "64M",
    displayErrors: false,
    timezone: "UTC",
    disableFunctions: "exec,passthru,shell_exec,system,popen,show_source",
    openBasedir: true,
    extensions: {},
  };
}

export function PhpPage() {
  const initialUser = new URLSearchParams(window.location.search).get("user") || "";
  const [admin, setAdmin] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [username, setUsername] = useState(initialUser);
  const [phps, setPhps] = useState<string[]>([]);
  const [phpVer, setPhpVer] = useState("8.3");
  const [exts, setExts] = useState<PHPExt[]>([]);
  const [settings, setSettings] = useState<FPM>(emptyFPM());
  const [custom, setCustom] = useState(false);
  const [peclName, setPeclName] = useState("");
  const [busy, setBusy] = useState("");
  const [jobs, setJobs] = useState<InstallJob[]>([]);
  const [current, setCurrent] = useState<InstallJob | null>(null);
  const [queue, setQueue] = useState<InstallJob[]>([]);
  const [usage, setUsage] = useState<UserUsage | null>(null);
  const [ready, setReady] = useState(false);
  const [err, setErr] = useState("");

  const selected = settings.extensions[phpVer] || [];
  const activeJobs = useMemo(() => {
    const list = [...queue];
    if (current) list.unshift(current);
    return list.filter((j) => j.name === "php-ext");
  }, [current, queue]);

  function extQueued(name: string) {
    const prefix = `${phpVer}:${name.toLowerCase()}`;
    return activeJobs.some((j) => j.version.startsWith(prefix));
  }

  const loadAccounts = useCallback(async () => {
    const me = await api.get<{ admin?: boolean }>("/api/me");
    setAdmin(!!me.admin);
    const [a, p] = await Promise.all([
      api.get<Account[]>("/api/accounts"),
      api.get<string[]>("/api/software/php-versions").catch(() => [] as string[]),
    ]);
    const accts = asList(a);
    const vers = asList(p);
    setAccounts(accts);
    if (vers.length) {
      setPhps(vers);
      setPhpVer((cur) => (vers.includes(cur) ? cur : vers[vers.length - 1]));
    } else {
      setPhps([]);
    }
    setUsername((cur) => {
      if (cur && accts.some((x) => x.username === cur)) return cur;
      return accts[0]?.username || "";
    });
  }, []);

  const loadPHP = useCallback(async (user: string) => {
    if (!user) return;
    const data = await api.get<{ settings: FPM; custom: boolean }>(
      `/api/accounts/${encodeURIComponent(user)}/php`,
    );
    setSettings({ ...emptyFPM(), ...data.settings, extensions: data.settings.extensions || {} });
    setCustom(!!data.custom);
  }, []);

  const loadExts = useCallback(async (ver: string) => {
    if (!ver) return;
    const data = await api.get<{ extensions: PHPExt[] }>(
      `/api/php/extensions?version=${encodeURIComponent(ver)}`,
    );
    setExts(data.extensions || []);
  }, []);

  const loadJobs = useCallback(async () => {
    if (!admin) return 0;
    const data = await api.get<InstallQueue>("/api/software/jobs");
    setJobs(data.jobs || []);
    setCurrent(data.current || null);
    setQueue(data.queue || []);
    return data.active || 0;
  }, [admin]);

  useEffect(() => {
    loadAccounts()
      .catch((e) => setErr(errMsg(e)))
      .finally(() => setReady(true));
  }, [loadAccounts]);

  useEffect(() => {
    if (!username) return;
    loadPHP(username).catch((e) => setErr(errMsg(e)));
  }, [username, loadPHP]);

  useEffect(() => {
    if (!username) {
      setUsage(null);
      return;
    }
    let stop = false;
    async function poll() {
      try {
        const rows = await api.get<UserUsage[]>("/api/usage");
        if (stop) return;
        setUsage(rows.find((u) => u.user === username) || null);
      } catch {
        if (!stop) setUsage(null);
      }
    }
    void poll();
    const t = window.setInterval(poll, 4000);
    return () => {
      stop = true;
      window.clearInterval(t);
    };
  }, [username]);

  useEffect(() => {
    if (!phpVer) return;
    loadExts(phpVer).catch((e) => setErr(errMsg(e)));
  }, [phpVer, loadExts]);

  useEffect(() => {
    if (!admin) return;
    void loadJobs().catch(() => undefined);
    const t = window.setInterval(() => {
      void loadJobs()
        .then((active) => {
          if (active === 0) void loadExts(phpVer).catch(() => undefined);
        })
        .catch(() => undefined);
    }, 2000);
    return () => window.clearInterval(t);
  }, [admin, phpVer, loadJobs, loadExts]);

  function patch<K extends keyof FPM>(key: K, value: FPM[K]) {
    setSettings((cur) => ({ ...cur, [key]: value }));
  }

  function toggleExt(name: string, on: boolean) {
    setSettings((cur) => {
      const have = new Set(cur.extensions[phpVer] || []);
      if (on) have.add(name);
      else have.delete(name);
      return { ...cur, extensions: { ...cur.extensions, [phpVer]: [...have] } };
    });
  }

  const poolError = phpPoolError(settings);

  async function save() {
    if (!username) return;
    const problem = phpPoolError(settings);
    if (problem) {
      setErr(problem);
      return;
    }
    setErr("");
    setBusy("save");
    try {
      await api.put(`/api/accounts/${encodeURIComponent(username)}/php`, {
        ...settings,
        openBasedir: true,
      });
      setCustom(true);
      window.alert(`PHP-FPM saved for ${username}`);
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setBusy("");
    }
  }

  async function installExt(name: string, source: string) {
    setBusy(`${name}:${source}`);
    try {
      await api.post("/api/php/extensions", { version: phpVer, name, source });
      await loadJobs();
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setBusy("");
    }
  }

  async function installPecl() {
    const name = peclName.trim().toLowerCase();
    if (!name) return;
    await installExt(name, "pecl");
    setPeclName("");
  }

  const installing = activeJobs.length > 0;

  if (!ready) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-20 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {err ? <p className="text-sm text-destructive">{err}</p> : null}

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-2">
          <div className="flex flex-col gap-1.5">
            <CardTitle>Account</CardTitle>
            <CardDescription>Per-account PHP-FPM pools, php.ini limits, and extensions.</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {usage ? (
              <>
                <Badge variant="outline">PHP {usage.phpProcesses}</Badge>
                <Badge variant="outline">RAM {formatBytes(usage.memory)}</Badge>
                <Badge variant="outline">CPU {usage.cpu.toFixed(1)}%</Badge>
                <Badge variant="outline">Disk {formatBytes(usage.diskUsed)}</Badge>
              </>
            ) : null}
            <Badge variant={custom ? "default" : "secondary"}>
              {custom ? "Custom applied" : "Defaults"}
            </Badge>
          </div>
        </CardHeader>
        <Separator />
        <CardContent>
          <div className="flex max-w-xs flex-col gap-2">
            <Label>Linux user</Label>
            <NativeSelect
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            >
              {accounts.length === 0 ? <option value="">No accounts</option> : null}
              {accounts.map((a) => (
                <option key={a.username} value={a.username}>
                  {a.username}
                </option>
              ))}
            </NativeSelect>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>PHP-FPM pool</CardTitle>
        </CardHeader>
        <Separator />
        <CardContent>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="flex flex-col gap-2">
              <Label>Process manager</Label>
              <NativeSelect value={settings.pm} onChange={(e) => patch("pm", e.target.value)}>
                <option value="ondemand">ondemand</option>
                <option value="dynamic">dynamic</option>
                <option value="static">static</option>
              </NativeSelect>
            </div>
            <div className="flex flex-col gap-2">
              <Label>Max children</Label>
              <Input
                type="number"
                min={1}
                max={256}
                value={settings.maxChildren}
                onChange={(e) => patch("maxChildren", Number(e.target.value) || 1)}
              />
            </div>
            {settings.pm === "dynamic" ? (
              <>
                <div className="flex flex-col gap-2">
                  <Label>Start servers</Label>
                  <Input
                    type="number"
                    min={1}
                    max={settings.maxChildren}
                    value={settings.startServers}
                    onChange={(e) => patch("startServers", Number(e.target.value) || 1)}
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <Label>Min spare</Label>
                  <Input
                    type="number"
                    min={1}
                    max={settings.maxChildren}
                    value={settings.minSpare}
                    onChange={(e) => patch("minSpare", Number(e.target.value) || 1)}
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <Label>Max spare</Label>
                  <Input
                    type="number"
                    min={1}
                    max={settings.maxChildren}
                    value={settings.maxSpare}
                    onChange={(e) => patch("maxSpare", Number(e.target.value) || 1)}
                  />
                </div>
                <div className="sm:col-span-2 lg:col-span-3">
                  <p className={poolError ? "text-sm text-destructive" : "text-sm text-muted-foreground"}>
                    {poolError || "Start servers must be between min spare and max spare."}
                  </p>
                </div>
              </>
            ) : null}
            {settings.pm === "ondemand" ? (
              <div className="flex flex-col gap-2">
                <Label>Idle timeout</Label>
                <Input
                  value={settings.idleTimeout}
                  onChange={(e) => patch("idleTimeout", e.target.value)}
                />
              </div>
            ) : null}
            <div className="flex flex-col gap-2">
              <Label>Max requests</Label>
              <Input
                type="number"
                min={0}
                value={settings.maxRequests}
                onChange={(e) => patch("maxRequests", Number(e.target.value) || 0)}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>php.ini</CardTitle>
        </CardHeader>
        <Separator />
        <CardContent className="flex flex-col gap-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="flex flex-col gap-2">
              <Label>memory_limit</Label>
              <Input
                value={settings.memoryLimit}
                onChange={(e) => patch("memoryLimit", e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label>max_execution_time</Label>
              <Input
                type="number"
                min={0}
                value={settings.maxExecutionTime}
                onChange={(e) => patch("maxExecutionTime", Number(e.target.value) || 0)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label>max_input_time</Label>
              <Input
                type="number"
                min={0}
                value={settings.maxInputTime}
                onChange={(e) => patch("maxInputTime", Number(e.target.value) || 0)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label>post_max_size</Label>
              <Input
                value={settings.postMaxSize}
                onChange={(e) => patch("postMaxSize", e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label>upload_max_filesize</Label>
              <Input
                value={settings.uploadMaxFilesize}
                onChange={(e) => patch("uploadMaxFilesize", e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label>date.timezone</Label>
              <NativeSelect
                value={settings.timezone}
                onChange={(e) => patch("timezone", e.target.value)}
              >
                {timezones.map((z) => (
                  <option key={z} value={z}>
                    {z}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Switch
              checked={settings.displayErrors}
              onCheckedChange={(v) => patch("displayErrors", v)}
            />
            <Label>display_errors</Label>
          </div>
          <p className="text-sm text-muted-foreground">
            PHP starts in the account home (<span className="font-mono">/home/{username}</span>),
            and open_basedir is that same directory. PHP cannot read files outside that user.
            Temp, uploads, and sessions use <span className="font-mono">~/tmp</span>.
          </p>
          <div className="flex flex-col gap-2">
            <Label>disable_functions</Label>
            <Input
              value={settings.disableFunctions}
              onChange={(e) => patch("disableFunctions", e.target.value)}
            />
            <p className="text-sm text-muted-foreground">
              proc_open stays available so Composer, Symfony, and Laravel Process can run. Shell
              commands stay disabled.
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <CardTitle>Extensions</CardTitle>
          {phps.length ? (
            <CardDescription>PHP {phpVer}</CardDescription>
          ) : null}
        </CardHeader>
        <Separator />
        <CardContent className="flex flex-col gap-4">
          {phps.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No PHP-FPM versions installed. Install PHP from Software.
            </p>
          ) : (
            <div className="flex flex-wrap gap-2">
              {phps.map((v) => (
                <Button
                  key={v}
                  variant={v === phpVer ? "default" : "outline"}
                  size="sm"
                  onClick={() => setPhpVer(v)}
                >
                  PHP {v}
                </Button>
              ))}
            </div>
          )}

          {installing ? (
            <Alert>
              <Loader2 className="animate-spin" />
              <AlertTitle>
                Installing{" "}
                {current && current.name === "php-ext" ? jobLabel(current) : "PHP extension"}
              </AlertTitle>
              {queue.filter((j) => j.name === "php-ext").length ? (
                <AlertDescription>
                  {queue.filter((j) => j.name === "php-ext").length} waiting
                </AlertDescription>
              ) : null}
            </Alert>
          ) : null}

          <div className="grid gap-2 sm:grid-cols-2">
            {exts
              .filter((ext) => ext.source !== "system")
              .map((ext) => {
                const on = selected.includes(ext.name);
                const queued = extQueued(ext.name);
                return (
                  <div
                    key={ext.name}
                    className="flex items-center justify-between gap-2 rounded-lg border border-border p-3"
                  >
                    <div className="flex items-center gap-2">
                      <Switch
                        disabled={!ext.installed}
                        checked={on}
                        onCheckedChange={(v) => toggleExt(ext.name, v)}
                      />
                      <div className="flex flex-col">
                        <span className="text-sm font-medium">{ext.title}</span>
                        <span className="text-xs text-muted-foreground">
                          {ext.name === "ioncube" ? "php_ioncube" : ext.name}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {ext.installed ? (
                        <Badge>installed</Badge>
                      ) : (
                        <Badge variant="outline">
                          {ext.source === "loader" ? "php_ioncube" : ext.source}
                        </Badge>
                      )}
                      {admin && !ext.installed && (ext.source === "apt" || ext.source === "both") ? (
                        <Button
                          variant="outline"
                          size="xs"
                          disabled={queued || busy !== ""}
                          onClick={() => void installExt(ext.name, "apt")}
                        >
                          {queued ? "Queued" : "apt"}
                        </Button>
                      ) : null}
                      {admin && !ext.installed && ext.source === "loader" ? (
                        <Button
                          variant="outline"
                          size="xs"
                          disabled={queued || busy !== ""}
                          onClick={() => void installExt(ext.name, "loader")}
                        >
                          {queued ? "Queued" : "Install"}
                        </Button>
                      ) : null}
                      {admin && !ext.installed && (ext.source === "pecl" || ext.source === "both") ? (
                        <Button
                          variant="outline"
                          size="xs"
                          disabled={queued || busy !== ""}
                          onClick={() => void installExt(ext.name, "pecl")}
                        >
                          {queued ? "Queued" : "PECL"}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
          </div>

          {admin ? (
            <div className="flex flex-wrap items-center gap-2">
              <Input
                className="w-60"
                value={peclName}
                onChange={(e) => setPeclName(e.target.value)}
                placeholder="redis, imagick, swoole…"
              />
              <Button
                variant="outline"
                disabled={!peclName.trim() || busy !== "" || !phpVer || extQueued(peclName.trim())}
                onClick={() => void installPecl()}
              >
                Queue PECL for PHP {phpVer}
              </Button>
            </div>
          ) : null}

          {jobs.some(
            (j) => j.name === "php-ext" && (j.status === "error" || j.status === "done"),
          ) ? (
            <p className="text-sm text-muted-foreground">
              Last jobs:{" "}
              {jobs
                .filter((j) => j.name === "php-ext")
                .slice(0, 5)
                .map((j) => `${jobLabel(j)} ${j.status}`)
                .join(" · ")}
            </p>
          ) : null}
        </CardContent>
      </Card>

      <div>
        <Button disabled={busy === "save" || !username} onClick={() => void save()}>
          {busy === "save" ? "Saving…" : `Save PHP-FPM for ${username || "account"}`}
        </Button>
      </div>
    </div>
  );
}
