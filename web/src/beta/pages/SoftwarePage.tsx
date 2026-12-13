import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Loader2,
  MoreHorizontal,
  Play,
  RotateCw,
  ScrollText,
  Search,
  Square,
} from "lucide-react";

import { api } from "@/lib/api";
import {
  elapsed,
  jobLabel,
  type InstallJob,
  type InstallQueue,
} from "@/lib/jobs";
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

type Pkg = {
  name: string;
  title: string;
  description?: string;
  installed: boolean;
  version: string;
  service: string;
  active: boolean;
  versions?: string[];
  installedVersions?: string[];
  cliVersion?: string;
  exclusiveOf?: string;
};

type InstallKind = "install" | "update";
type Filter = "all" | "installed" | "available" | "running";

// Group packages into readable sections. Anything not listed lands in "Other".
const CATEGORIES: { id: string; label: string; names: string[] }[] = [
  { id: "web", label: "Web stack", names: ["nginx", "apache", "php"] },
  { id: "db", label: "Databases & cache", names: ["mysql", "mariadb", "redis", "memcached"] },
  {
    id: "runtime",
    label: "Languages & runtimes",
    names: ["python", "nodejs", "golang", "rust", "docker", "composer", "git", "ffmpeg"],
  },
  {
    id: "security",
    label: "Security",
    names: ["ufw", "waf", "fail2ban", "clamav", "amwscan", "nikto", "zap", "wpscan", "openvas"],
  },
  { id: "ssl", label: "SSL & backup", names: ["certbot", "rclone"] },
  { id: "access", label: "Remote access", names: ["openssh", "vsftpd"] },
  { id: "apps", label: "Apps & tools", names: ["supervisor", "wp-cli", "phpmyadmin", "goaccess", "quota"] },
];

const FILTERS: { id: Filter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "installed", label: "Installed" },
  { id: "available", label: "Available" },
  { id: "running", label: "Running" },
];

function errMsg(e: unknown) {
  return e instanceof Error ? e.message : "Request failed";
}

function categoryOf(name: string): string {
  for (const c of CATEGORIES) if (c.names.includes(name)) return c.id;
  return "other";
}

// Inline log viewer: polls the saved install log endpoint the classic UI uses
// (/api/software/logs/:name). Replaces the xterm-based shared component.
function LogView({ name, live }: { name: string; live: boolean }) {
  const [text, setText] = useState("");
  const offset = useRef(0);
  const box = useRef<HTMLPreElement>(null);

  useEffect(() => {
    offset.current = 0;
    setText("");
    if (!name) return;
    let stop = false;
    const path = `/api/software/logs/${encodeURIComponent(name)}`;
    async function pull() {
      if (stop) return;
      try {
        const data = await api.get<{ text: string; offset: number }>(
          `${path}?offset=${offset.current}`,
        );
        if (stop || !data) return;
        if (data.text) setText((prev) => prev + data.text);
        if (typeof data.offset === "number") offset.current = data.offset;
      } catch {
        /* the next poll retries */
      }
    }
    const start = window.setTimeout(() => void pull(), 50);
    const timer = live ? window.setInterval(() => void pull(), 1000) : undefined;
    return () => {
      stop = true;
      window.clearTimeout(start);
      if (timer) window.clearInterval(timer);
    };
  }, [name, live]);

  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [text]);

  return (
    <pre
      ref={box}
      className="h-64 overflow-auto rounded-lg bg-muted p-3 font-mono text-xs whitespace-pre-wrap"
    >
      {text || "Waiting for output…"}
    </pre>
  );
}

export function SoftwarePage() {
  const [list, setList] = useState<Pkg[]>([]);
  const [jobs, setJobs] = useState<InstallJob[]>([]);
  const [current, setCurrent] = useState<InstallJob | null>(null);
  const [queue, setQueue] = useState<InstallJob[]>([]);
  const [busy, setBusy] = useState("");
  const [cliPick, setCliPick] = useState<Record<string, string>>({});
  const [locking, setLocking] = useState<string[]>([]);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [modal, setModal] = useState<{ pkg: Pkg; kind: InstallKind } | null>(null);
  const [modalVer, setModalVer] = useState("");
  const [pinnedLog, setPinnedLog] = useState("");
  const [ready, setReady] = useState(false);
  const [err, setErr] = useState("");

  const titles = Object.fromEntries(list.map((p) => [p.name, p.title]));
  const label = (job: InstallJob) =>
    job.name === "php-ext"
      ? jobLabel(job)
      : `${titles[job.name] || job.name}${job.version ? ` ${job.version}` : ""}`;

  const loadPkgs = useCallback(async () => {
    const pkgs = await api.get<Pkg[]>("/api/software");
    setList(pkgs);
    setCliPick((cur) => {
      const next = { ...cur };
      for (const p of pkgs) {
        if (p.cliVersion) next[p.name] = p.cliVersion;
        else if (p.installedVersions?.[0]) next[p.name] = p.installedVersions[0];
      }
      return next;
    });
  }, []);

  const loadJobs = useCallback(async () => {
    const data = await api.get<InstallQueue>("/api/software/jobs");
    const nextCurrent = data.current || null;
    const nextQueue = data.queue || [];
    setJobs(data.jobs || []);
    setCurrent(nextCurrent);
    setQueue(nextQueue);
    const active = nextCurrent ? [nextCurrent, ...nextQueue] : nextQueue;
    setLocking((cur) =>
      cur.filter((key) => {
        const [name, version = ""] = key.split("@");
        return active.some(
          (j) => j.name === name && (!version || !j.version || j.version === version),
        );
      }),
    );
    return data.active || 0;
  }, []);

  useEffect(() => {
    Promise.all([
      loadPkgs().catch((e) => setErr(errMsg(e))),
      loadJobs().catch((e) => setErr(errMsg(e))),
    ]).finally(() => setReady(true));
    const t = window.setInterval(() => {
      void loadJobs()
        .then((active) => {
          if (active === 0) void loadPkgs().catch(() => undefined);
        })
        .catch(() => undefined);
    }, 2000);
    return () => window.clearInterval(t);
  }, [loadJobs, loadPkgs]);

  function jobKey(name: string, version = "") {
    return `${name}@${version}`;
  }

  function isQueued(name: string, version = "") {
    if (locking.includes(jobKey(name, version)) || locking.includes(jobKey(name, ""))) {
      return true;
    }
    const items = current ? [current, ...queue] : queue;
    return items.some(
      (j) => j.name === name && (!version || !j.version || j.version === version),
    );
  }

  function openInstall(pkg: Pkg, kind: InstallKind) {
    const versions = pkg.versions || [];
    const installed = new Set(pkg.installedVersions || []);
    let missing = versions[versions.length - 1] || "";
    for (let i = versions.length - 1; i >= 0; i--) {
      if (!installed.has(versions[i])) {
        missing = versions[i];
        break;
      }
    }
    setModalVer(
      kind === "update"
        ? pkg.cliVersion || pkg.installedVersions?.[0] || versions[0] || ""
        : missing,
    );
    setModal({ pkg, kind });
  }

  async function queueJob(name: string, version = "") {
    const key = jobKey(name, version);
    if (isQueued(name, version)) return;
    setLocking((cur) => (cur.includes(key) ? cur : [...cur, key]));
    try {
      await api.post("/api/software/install", { name, version });
      setModal(null);
      await loadJobs();
    } catch (e) {
      setLocking((cur) => cur.filter((k) => k !== key));
      window.alert(errMsg(e));
    }
  }

  async function confirmModal() {
    if (!modal) return;
    if (modal.kind === "update") {
      const ver = modalVer ? `upgrade:${modalVer}` : "upgrade";
      await queueJob(modal.pkg.name, ver);
      return;
    }
    await queueJob(modal.pkg.name, modalVer);
  }

  async function cancel(id: number) {
    try {
      await api.delete(`/api/software/jobs/${id}`);
      await loadJobs();
    } catch (e) {
      window.alert(errMsg(e));
    }
  }

  async function cleanTemp() {
    setBusy("clean-temp");
    try {
      const out = await api.post<{ message?: string }>("/api/software/clean-temp");
      window.alert(out.message || "Temp cleaned");
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setBusy("");
    }
  }

  async function cleanLog() {
    if (!window.confirm("Clear finished queue history and old system logs?")) return;
    setBusy("clean-log");
    try {
      const out = await api.post<{ message?: string }>("/api/software/clean-log");
      window.alert(out.message || "Logs cleaned");
      await loadJobs();
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setBusy("");
    }
  }

  async function setCLI(name: string, version: string) {
    setBusy("cli-" + name);
    try {
      await api.post("/api/software/cli", { name, version });
      await loadPkgs();
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setBusy("");
    }
  }

  async function svc(name: string, action: string) {
    try {
      await api.post("/api/software/service", { name, action });
      await loadPkgs();
    } catch (e) {
      window.alert(errMsg(e));
    }
  }

  const recent = jobs
    .filter((j) => j.status !== "queued" && j.status !== "running")
    .slice(0, 8);
  const active = !!current || queue.length > 0;
  const logName = pinnedLog || current?.name || "";
  const showLog = !!logName;

  const counts = useMemo(() => {
    let installed = 0;
    let running = 0;
    for (const p of list) {
      if (p.installed) installed++;
      if (p.installed && p.service && p.active) running++;
    }
    return { installed, running, available: list.length - installed, total: list.length };
  }, [list]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return list.filter((p) => {
      if (filter === "installed" && !p.installed) return false;
      if (filter === "available" && p.installed) return false;
      if (filter === "running" && !(p.installed && p.service && p.active)) return false;
      if (needle && !`${p.title} ${p.name} ${p.description || ""}`.toLowerCase().includes(needle)) {
        return false;
      }
      return true;
    });
  }, [list, q, filter]);

  const grouped = useMemo(() => {
    const sections: { id: string; label: string; items: Pkg[] }[] = [];
    for (const c of CATEGORIES) {
      const items = rows.filter((p) => categoryOf(p.name) === c.id);
      if (items.length) sections.push({ id: c.id, label: c.label, items });
    }
    const other = rows.filter((p) => categoryOf(p.name) === "other");
    if (other.length) sections.push({ id: "other", label: "Other", items: other });
    return sections;
  }, [rows]);

  if (!ready) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-20 w-full rounded-xl" />
        <Skeleton className="h-96 w-full rounded-xl" />
      </div>
    );
  }

  function renderRow(p: Pkg) {
    const pending = isQueued(p.name);
    const installing = current?.name === p.name;
    const status = installing
      ? "Installing"
      : pending
        ? "Queued"
        : !p.installed
          ? "Missing"
          : p.service
            ? p.active
              ? "Running"
              : "Stopped"
            : "Installed";
    const statusVariant =
      pending || installing || status === "Stopped"
        ? "secondary"
        : status === "Missing"
          ? "outline"
          : "default";
    const multi = (p.installedVersions || []).length > 1;
    return (
      <TableRow key={p.name}>
        <TableCell className="align-top whitespace-normal">
          <div className="flex flex-col gap-0.5">
            <span className="font-medium">{p.title}</span>
            {p.description ? (
              <span className="text-xs text-muted-foreground">{p.description}</span>
            ) : null}
            {p.exclusiveOf ? (
              <span className="text-xs text-muted-foreground">Conflicts with {p.exclusiveOf}</span>
            ) : null}
          </div>
        </TableCell>
        <TableCell className="align-top">
          <div className="flex flex-col gap-1.5">
            <span className="tabular-nums">{p.version || "—"}</span>
            {p.cliVersion ? (
              <span className="text-xs text-muted-foreground">CLI {p.cliVersion}</span>
            ) : null}
            {multi ? (
              <div className="flex items-center gap-2">
                <NativeSelect
                  className="h-7 w-28"
                  value={cliPick[p.name] || p.cliVersion || ""}
                  onChange={(e) => setCliPick((cur) => ({ ...cur, [p.name]: e.target.value }))}
                >
                  {(p.installedVersions || []).map((v) => (
                    <option key={v} value={v}>
                      {v}
                      {p.cliVersion === v ? " (current)" : ""}
                    </option>
                  ))}
                </NativeSelect>
                <Button
                  variant="outline"
                  size="xs"
                  disabled={busy === "cli-" + p.name}
                  onClick={() => void setCLI(p.name, cliPick[p.name] || (p.installedVersions || [])[0])}
                >
                  Set CLI
                </Button>
              </div>
            ) : null}
          </div>
        </TableCell>
        <TableCell className="align-top">
          <Badge variant={statusVariant}>
            {installing ? <Loader2 className="animate-spin" data-icon="inline-start" /> : null}
            {status}
          </Badge>
        </TableCell>
        <TableCell className="align-top">
          <div className="flex flex-wrap items-center justify-end gap-1">
            {!p.installed || p.name === "php" ? (
              <Button
                size="xs"
                variant={p.installed ? "outline" : "default"}
                disabled={pending}
                onClick={() => openInstall(p, "install")}
              >
                Install
              </Button>
            ) : null}
            {p.installed ? (
              <Button
                variant="outline"
                size="xs"
                disabled={pending}
                onClick={() => openInstall(p, "update")}
              >
                Update
              </Button>
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button variant="ghost" size="icon-xs" aria-label="More actions">
                    <MoreHorizontal />
                  </Button>
                }
              />
              <DropdownMenuContent align="end">
                {p.installed && p.service ? (
                  <>
                    <DropdownMenuItem onClick={() => void svc(p.name, "start")}>
                      <Play />
                      Start
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => void svc(p.name, "stop")}>
                      <Square />
                      Stop
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => void svc(p.name, "restart")}>
                      <RotateCw />
                      Restart
                    </DropdownMenuItem>
                  </>
                ) : null}
                <DropdownMenuItem onClick={() => setPinnedLog(p.name)}>
                  <ScrollText />
                  View log
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </TableCell>
      </TableRow>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {err ? <p className="text-sm text-destructive">{err}</p> : null}

      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-2">
          <div className="flex flex-col gap-1.5">
            <CardTitle className="flex items-center gap-2">
              Install queue
              {current ? (
                <Badge variant="secondary">
                  <Loader2 className="animate-spin" data-icon="inline-start" />
                  Running
                </Badge>
              ) : active ? (
                <Badge variant="secondary">{queue.length} queued</Badge>
              ) : (
                <Badge variant="outline">Idle</Badge>
              )}
            </CardTitle>
            <CardDescription>Installs and updates run one at a time.</CardDescription>
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={busy === "clean-temp"}
              onClick={() => void cleanTemp()}
            >
              Clean temp
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={busy === "clean-log"}
              onClick={() => void cleanLog()}
            >
              Clean log
            </Button>
          </div>
        </CardHeader>

        {active || showLog || recent.length ? <Separator /> : null}

        <CardContent className="flex flex-col gap-3">
          {current ? (
            <Alert>
              <Loader2 className="animate-spin" />
              <AlertTitle>Now installing: {label(current)}</AlertTitle>
              <AlertDescription>Running {elapsed(current.startedAt) || "Starting…"}</AlertDescription>
            </Alert>
          ) : null}

          {queue.map((j, i) => (
            <div key={j.id} className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-sm">
                <span className="text-muted-foreground">{i + 1}.</span>
                <span className="font-medium">{label(j)}</span>
                <Badge variant="secondary">Queued</Badge>
              </span>
              <Button variant="outline" size="xs" onClick={() => void cancel(j.id)}>
                Cancel
              </Button>
            </div>
          ))}

          {showLog ? (
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">
                  Install log · {titles[logName] || logName}
                </span>
                <div className="flex gap-2">
                  {current && pinnedLog && pinnedLog !== current.name ? (
                    <Button variant="link" size="sm" onClick={() => setPinnedLog("")}>
                      Follow {titles[current.name] || current.name}
                    </Button>
                  ) : null}
                  {pinnedLog && !current ? (
                    <Button variant="link" size="sm" onClick={() => setPinnedLog("")}>
                      Close
                    </Button>
                  ) : null}
                </div>
              </div>
              <LogView name={logName} live={!!current && current.name === logName} />
            </div>
          ) : !active ? (
            <p className="text-sm text-muted-foreground">
              Nothing installing. Queue a package below, or open a saved log from a package’s menu.
            </p>
          ) : null}

          {recent.length ? (
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                Recent
              </span>
              {recent.map((j) => (
                <div key={j.id} className="flex items-center justify-between gap-2">
                  <span
                    className={
                      j.status === "error"
                        ? "flex-1 truncate text-sm text-destructive"
                        : "flex-1 truncate text-sm text-muted-foreground"
                    }
                  >
                    {jobLabel(j)} — {j.status}
                    {j.message && j.status === "error"
                      ? `: ${j.message.split("\n")[0].slice(0, 180)}`
                      : ""}
                  </span>
                  <Button variant="link" size="xs" onClick={() => setPinnedLog(j.name)}>
                    Log
                  </Button>
                </div>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-col gap-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex flex-col gap-1">
              <CardTitle>Packages</CardTitle>
              <CardDescription>
                {counts.installed} installed · {counts.running} running · {counts.available}{" "}
                available
              </CardDescription>
            </div>
            <div className="relative w-full max-w-xs">
              <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                placeholder="Search packages"
                className="pl-8"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-1">
            {FILTERS.map((f) => (
              <Button
                key={f.id}
                variant={filter === f.id ? "secondary" : "ghost"}
                size="xs"
                onClick={() => setFilter(f.id)}
              >
                {f.label}
              </Button>
            ))}
          </div>
        </CardHeader>
        <Separator />
        <CardContent>
          <Table className="table-fixed">
            <TableHeader>
              <TableRow>
                <TableHead>Package</TableHead>
                <TableHead className="w-40">Version</TableHead>
                <TableHead className="w-28">Status</TableHead>
                <TableHead className="w-40 text-right">Operate</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {grouped.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-center text-muted-foreground">
                    No packages match
                  </TableCell>
                </TableRow>
              ) : (
                grouped.map((section) => (
                  <Fragment key={section.id}>
                    <TableRow className="hover:bg-transparent">
                      <TableCell
                        colSpan={4}
                        className="bg-muted/40 py-1.5 text-xs font-medium tracking-wide text-muted-foreground uppercase"
                      >
                        {section.label}
                      </TableCell>
                    </TableRow>
                    {section.items.map((p) => renderRow(p))}
                  </Fragment>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog open={!!modal} onOpenChange={(v) => !v && setModal(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {modal?.kind === "update"
                ? `Update ${modal.pkg.title}`
                : `Install ${modal?.pkg.title || ""}`}
            </DialogTitle>
            {modal?.pkg.description ? (
              <DialogDescription>{modal.pkg.description}</DialogDescription>
            ) : null}
          </DialogHeader>
          {modal ? (
            <div className="flex flex-col gap-4">
              {modal.pkg.exclusiveOf ? (
                <Alert variant="destructive">
                  <AlertDescription>Conflicts with {modal.pkg.exclusiveOf}</AlertDescription>
                </Alert>
              ) : null}
              {modal.kind === "update" &&
              (modal.pkg.name === "mysql" || modal.pkg.name === "mariadb") ? (
                <Alert>
                  <AlertDescription>
                    Databases are dumped before the packages change. The file is
                    /var/backups/siroc/db-upgrade. The newest 3 dumps are kept. The database has to
                    be running.
                  </AlertDescription>
                </Alert>
              ) : null}
              {(modal.pkg.versions || []).length > 0 ? (
                <div className="flex flex-col gap-2">
                  <Label>Version</Label>
                  <NativeSelect value={modalVer} onChange={(e) => setModalVer(e.target.value)}>
                    {(modal.pkg.versions || []).map((v) => (
                      <option key={v} value={v}>
                        {v}
                        {modal.pkg.installedVersions?.includes(v) ? " (installed)" : ""}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  This package has a single install path. Confirm to add it to the queue.
                </p>
              )}
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setModal(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => void confirmModal()}
              disabled={
                !!modal &&
                isQueued(
                  modal.pkg.name,
                  modal.kind === "update" ? (modalVer ? `upgrade:${modalVer}` : "upgrade") : modalVer,
                )
              }
            >
              {modal?.kind === "update" ? "Queue update" : "Queue install"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
