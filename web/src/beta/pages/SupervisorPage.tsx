import { useCallback, useEffect, useState } from "react";
import {
  Download,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  ScrollText,
  Square,
  Trash2,
} from "lucide-react";

import { api } from "@/lib/api";
import { Alert, AlertDescription, AlertTitle } from "@/beta/components/ui/alert";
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

type Proc = { name: string; status: string; pid?: number; uptime?: string; detail?: string };
type Program = {
  name: string;
  command: string;
  directory?: string;
  user?: string;
  autostart: boolean;
  autorestart: boolean;
  numprocs: number;
  stdoutLog?: string;
  file?: string;
  site?: boolean;
  processes?: Proc[];
};
type Status = { installed: boolean; active: boolean; programs?: Program[] };
type Draft = {
  name: string;
  command: string;
  directory: string;
  user: string;
  autostart: boolean;
  autorestart: boolean;
  numprocs: number;
};

const emptyDraft: Draft = {
  name: "",
  command: "",
  directory: "",
  user: "",
  autostart: true,
  autorestart: true,
  numprocs: 1,
};

function errMsg(e: unknown) {
  return e instanceof Error ? e.message : "Request failed";
}

function rowStatus(row: Program) {
  const procs = row.processes || [];
  if (!procs.length) return "NOT LOADED";
  if (procs.every((item) => item.status === "RUNNING")) return "RUNNING";
  if (procs.some((item) => item.status === "RUNNING")) return "PARTIAL";
  return procs[0].status;
}

function StatusTag({ status }: { status: string }) {
  if (status === "RUNNING") return <Badge>{status}</Badge>;
  if (status === "FATAL" || status === "EXITED") {
    return <Badge variant="destructive">{status}</Badge>;
  }
  if (status === "NOT LOADED") return <Badge variant="outline">{status}</Badge>;
  return <Badge variant="secondary">{status}</Badge>;
}

export function SupervisorPage() {
  const [st, setSt] = useState<Status | null>(null);
  const [busy, setBusy] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [editing, setEditing] = useState("");
  const [err, setErr] = useState("");
  const [del, setDel] = useState<Program | null>(null);
  const [log, setLog] = useState<{ name: string; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api.get<Status>("/api/supervisor");
      setSt(data);
    } catch (e) {
      setErr(errMsg(e));
      setSt((prev) => prev ?? { installed: false, active: false, programs: [] });
    }
  }, []);

  useEffect(() => {
    let stop = false;
    const tick = () => {
      if (!stop) void load();
    };
    tick();
    const t = window.setInterval(tick, 4000);
    return () => {
      stop = true;
      window.clearInterval(t);
    };
  }, [load]);

  async function run(key: string, work: () => Promise<Status | void>) {
    setBusy(key);
    setErr("");
    try {
      const next = await work();
      if (next) setSt(next);
      else await load();
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setBusy("");
    }
  }

  async function save() {
    if (!draft) return;
    const body = {
      name: draft.name.trim(),
      command: draft.command.trim(),
      directory: draft.directory.trim(),
      user: draft.user.trim(),
      autostart: draft.autostart,
      autorestart: draft.autorestart,
      numprocs: draft.numprocs || 1,
    };
    const path = editing
      ? `/api/supervisor/programs/${encodeURIComponent(editing)}`
      : "/api/supervisor/programs";
    await run("save", async () => {
      const next = editing
        ? await api.put<Status>(path, body)
        : await api.post<Status>(path, body);
      setDraft(null);
      setEditing("");
      return next;
    });
  }

  async function confirmDelete() {
    if (!del) return;
    const name = del.name;
    await run(`delete:${name}`, async () => {
      const next = await api.delete<Status>(
        `/api/supervisor/programs/${encodeURIComponent(name)}`,
      );
      setDel(null);
      return next;
    });
  }

  async function openLog(name: string) {
    setBusy(`log:${name}`);
    try {
      const out = await api.get<{ text: string }>(
        `/api/supervisor/programs/${encodeURIComponent(name)}/log`,
      );
      setLog({ name, text: out.text || "" });
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setBusy("");
    }
  }

  const rows = st?.programs || [];

  if (!st) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-9 w-72" />
        <Skeleton className="h-64 w-full rounded-xl" />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {!st.installed ? (
          <Button
            disabled={busy === "install"}
            onClick={() =>
              void run("install", () => api.post<Status>("/api/supervisor/install", {}))
            }
          >
            <Download data-icon="inline-start" />
            Install
          </Button>
        ) : (
          <>
            <Button
              variant="outline"
              disabled={busy === "start"}
              onClick={() =>
                void run("start", () =>
                  api.post<Status>("/api/supervisor/service", { action: "start" }),
                )
              }
            >
              <Play data-icon="inline-start" />
              Start
            </Button>
            <Button
              variant="outline"
              disabled={busy === "stop"}
              onClick={() =>
                void run("stop", () =>
                  api.post<Status>("/api/supervisor/service", { action: "stop" }),
                )
              }
            >
              <Square data-icon="inline-start" />
              Stop
            </Button>
            <Button
              variant="outline"
              disabled={busy === "restart"}
              onClick={() =>
                void run("restart", () =>
                  api.post<Status>("/api/supervisor/service", { action: "restart" }),
                )
              }
            >
              <RotateCcw data-icon="inline-start" />
              Restart
            </Button>
            <Button
              variant="outline"
              disabled={busy === "reload"}
              onClick={() =>
                void run("reload", () => api.post<Status>("/api/supervisor/reload", {}))
              }
            >
              <RefreshCw data-icon="inline-start" />
              Reload
            </Button>
            <Button
              className="ml-auto"
              onClick={() => {
                setEditing("");
                setErr("");
                setDraft({ ...emptyDraft });
              }}
            >
              <Plus data-icon="inline-start" />
              Add program
            </Button>
          </>
        )}
      </div>

      {!st.installed ? (
        <Alert>
          <AlertTitle>Supervisor is not installed</AlertTitle>
          <AlertDescription>
            Install it to add programs and start them.
          </AlertDescription>
        </Alert>
      ) : (
        <p className="text-sm text-muted-foreground">
          Service is {st.active ? "running" : "stopped"}. Programs named siroc- belong to a
          website and stay editable from that site.
        </p>
      )}
      {err ? <p className="text-sm text-destructive">{err}</p> : null}

      <Card>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Command</TableHead>
                <TableHead>Workers</TableHead>
                <TableHead className="w-10" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-center text-muted-foreground">
                    No programs
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((row) => {
                  const status = rowStatus(row);
                  const running = (row.processes || []).filter(
                    (item) => item.status === "RUNNING",
                  ).length;
                  return (
                    <TableRow key={row.name}>
                      <TableCell>
                        <div className="flex flex-col gap-0.5">
                          <span className="flex items-center gap-2 font-medium">
                            {row.name}
                            {row.site ? <Badge variant="outline">Website</Badge> : null}
                          </span>
                          <span className="text-xs text-muted-foreground">
                            {row.user || "default user"}
                            {row.directory ? ` · ${row.directory}` : ""}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>
                        <StatusTag status={status} />
                      </TableCell>
                      <TableCell className="max-w-xs truncate font-mono text-xs text-muted-foreground">
                        {row.command || "—"}
                      </TableCell>
                      <TableCell className="tabular-nums">
                        {running}/{row.numprocs || 1}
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
                              <DropdownMenuItem
                                disabled={!st.installed || busy === `start:${row.name}`}
                                onClick={() =>
                                  void run(`start:${row.name}`, () =>
                                    api.post<Status>(
                                      `/api/supervisor/programs/${encodeURIComponent(row.name)}/start`,
                                      {},
                                    ),
                                  )
                                }
                              >
                                <Play />
                                Start
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                disabled={!st.installed || busy === `stop:${row.name}`}
                                onClick={() =>
                                  void run(`stop:${row.name}`, () =>
                                    api.post<Status>(
                                      `/api/supervisor/programs/${encodeURIComponent(row.name)}/stop`,
                                      {},
                                    ),
                                  )
                                }
                              >
                                <Square />
                                Stop
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                disabled={!st.installed || busy === `restart:${row.name}`}
                                onClick={() =>
                                  void run(`restart:${row.name}`, () =>
                                    api.post<Status>(
                                      `/api/supervisor/programs/${encodeURIComponent(row.name)}/restart`,
                                      {},
                                    ),
                                  )
                                }
                              >
                                <RotateCcw />
                                Restart
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => void openLog(row.name)}>
                                <ScrollText />
                                Log
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                disabled={row.site}
                                onClick={() => {
                                  setEditing(row.name);
                                  setErr("");
                                  setDraft({
                                    name: row.name,
                                    command: row.command,
                                    directory: row.directory || "",
                                    user: row.user || "",
                                    autostart: row.autostart,
                                    autorestart: row.autorestart,
                                    numprocs: row.numprocs || 1,
                                  });
                                }}
                              >
                                <Pencil />
                                Edit
                              </DropdownMenuItem>
                            </DropdownMenuGroup>
                            <DropdownMenuSeparator />
                            <DropdownMenuGroup>
                              <DropdownMenuItem
                                variant="destructive"
                                disabled={row.site || busy === `delete:${row.name}`}
                                onClick={() => setDel(row)}
                              >
                                <Trash2 />
                                Delete
                              </DropdownMenuItem>
                            </DropdownMenuGroup>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Dialog
        open={!!draft}
        onOpenChange={(v) => {
          if (!v) {
            setDraft(null);
            setEditing("");
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? `Edit ${editing}` : "Add program"}</DialogTitle>
            <DialogDescription>
              A supervisor program runs one or more long-lived worker processes.
            </DialogDescription>
          </DialogHeader>
          {draft ? (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Label htmlFor="sv-name">Name</Label>
                <Input
                  id="sv-name"
                  disabled={!!editing}
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder="worker"
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="sv-cmd">Command</Label>
                <Input
                  id="sv-cmd"
                  value={draft.command}
                  onChange={(e) => setDraft({ ...draft, command: e.target.value })}
                  placeholder="/usr/bin/php /var/www/worker.php"
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="sv-dir">Directory</Label>
                <Input
                  id="sv-dir"
                  value={draft.directory}
                  onChange={(e) => setDraft({ ...draft, directory: e.target.value })}
                  placeholder="/var/www"
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="sv-user">User</Label>
                <Input
                  id="sv-user"
                  value={draft.user}
                  onChange={(e) => setDraft({ ...draft, user: e.target.value })}
                  placeholder="www-data"
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="sv-workers">Workers</Label>
                <Input
                  id="sv-workers"
                  type="number"
                  min={1}
                  max={32}
                  value={draft.numprocs}
                  onChange={(e) =>
                    setDraft({ ...draft, numprocs: Number(e.target.value) || 1 })
                  }
                />
              </div>
              <div className="flex flex-wrap gap-6">
                <div className="flex items-center gap-2">
                  <Switch
                    checked={draft.autostart}
                    onCheckedChange={(checked) => setDraft({ ...draft, autostart: checked })}
                  />
                  <Label>Autostart</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    checked={draft.autorestart}
                    onCheckedChange={(checked) =>
                      setDraft({ ...draft, autorestart: checked })
                    }
                  />
                  <Label>Autorestart</Label>
                </div>
              </div>
              {err ? <p className="text-sm text-destructive">{err}</p> : null}
            </div>
          ) : null}
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setDraft(null);
                setEditing("");
              }}
              disabled={busy === "save"}
            >
              Cancel
            </Button>
            <Button onClick={() => void save()} disabled={busy === "save"}>
              {busy === "save" ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!del} onOpenChange={(v) => !v && setDel(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {del?.name}?</DialogTitle>
            <DialogDescription>
              This removes the supervisor program and stops its workers.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDel(null)}
              disabled={busy === `delete:${del?.name}`}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => void confirmDelete()}
              disabled={busy === `delete:${del?.name}`}
            >
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!log} onOpenChange={(v) => !v && setLog(null)}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>Log · {log?.name}</DialogTitle>
          </DialogHeader>
          <Separator />
          <pre className="max-h-[420px] overflow-auto rounded-lg bg-muted p-3 font-mono text-xs whitespace-pre-wrap">
            {log?.text || "Log is empty."}
          </pre>
          <DialogFooter>
            <Button variant="outline" onClick={() => setLog(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
