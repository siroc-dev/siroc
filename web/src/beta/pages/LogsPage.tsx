import { useCallback, useEffect, useMemo, useState } from "react";
import { Download, RefreshCw } from "lucide-react";

import { api } from "@/lib/api";
import { goClassic } from "@/beta/lib/classic";
import { formatBytes } from "@/lib/usage";
import {
  filterEntries,
  logRows,
  type SiteLogEntry,
  type SiteLogFile,
  type SiteLogsData,
} from "@/components/SiteLogs.parse";
import { Alert, AlertDescription } from "@/beta/components/ui/alert";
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/beta/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/beta/components/ui/tabs";

type LogFile = {
  id: string;
  group: string;
  title: string;
  path?: string;
  kind?: string;
  exists: boolean;
  size?: number;
  modTime?: string;
};
type LogResp = {
  files?: LogFile[];
  current?: LogFile;
  entries?: SiteLogEntry[];
  content?: string;
  truncated?: boolean;
  message?: string;
};
type SiteOpt = { id: number; domain: string; displayName?: string };
type ScanFinding = { severity: string; title: string; count?: number; detail?: string };
type ScanResult = {
  ok: boolean;
  id: string;
  tool: string;
  target: string;
  report?: string;
  output?: string;
  title?: string;
  summary?: string;
  findings?: ScanFinding[];
  high?: number;
  medium?: number;
  low?: number;
  info?: number;
  createdAt?: string;
};

const ADMIN_TABS = [
  { key: "panel", label: "Panel" },
  { key: "website", label: "Website" },
  { key: "server", label: "Server" },
  { key: "ssh", label: "SSH" },
  { key: "cron", label: "Cron / syslog" },
  { key: "scan", label: "Scan" },
];

function errMsg(e: unknown) {
  return e instanceof Error ? e.message : "Request failed";
}

function toolLabel(id: string) {
  if (id === "nikto") return "Nikto";
  if (id === "zap") return "OWASP ZAP";
  if (id === "wpscan") return "WPScan";
  if (id === "amwscan") return "PHP Antimalware Scanner";
  if (id === "openvas") return "OpenVAS / Greenbone";
  return id;
}

function LogLines({ rows, query }: { rows: SiteLogEntry[]; query: string }) {
  const visible = useMemo(() => filterEntries(rows, query, []), [rows, query]);
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-48">Time</TableHead>
          <TableHead className="w-24">Level</TableHead>
          <TableHead>Message</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {visible.length === 0 ? (
          <TableRow>
            <TableCell colSpan={3} className="text-center text-muted-foreground">
              Empty
            </TableCell>
          </TableRow>
        ) : (
          visible.map((e, i) => (
            <TableRow key={i}>
              <TableCell className="font-mono text-xs text-muted-foreground">{e.time || "—"}</TableCell>
              <TableCell>
                <Badge variant={e.level === "error" ? "destructive" : e.level === "warning" ? "secondary" : "outline"}>
                  {e.level}
                </Badge>
              </TableCell>
              <TableCell className="font-mono text-xs break-all whitespace-pre-wrap">{e.message}</TableCell>
            </TableRow>
          ))
        )}
      </TableBody>
    </Table>
  );
}

// ---------------------- Panel / Server / SSH / Cron ----------------------
function SystemLogsView({ group }: { group: string }) {
  const [files, setFiles] = useState<LogFile[]>([]);
  const [cur, setCur] = useState<LogFile | null>(null);
  const [entries, setEntries] = useState<SiteLogEntry[]>([]);
  const [content, setContent] = useState("");
  const [trunc, setTrunc] = useState(false);
  const [hint, setHint] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [raw, setRaw] = useState(false);

  const load = useCallback(
    async (id?: string) => {
      setBusy(true);
      setErr("");
      try {
        const qs = new URLSearchParams();
        if (id) qs.set("id", id);
        else qs.set("group", group);
        const out = await api.get<LogResp>(`/api/system-logs?${qs.toString()}`);
        setFiles(out.files || []);
        setCur(out.current || null);
        setEntries(logRows(out.entries, out.content));
        setContent(out.content || "");
        setTrunc(!!out.truncated);
        setHint(out.message || "");
      } catch (e) {
        setErr(errMsg(e));
      } finally {
        setBusy(false);
      }
    },
    [group],
  );

  useEffect(() => {
    void load();
  }, [load]);

  const shown = files.filter((f) => f.group === group);
  const rawFiltered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    if (!needle) return content;
    return content
      .split("\n")
      .filter((line) => line.toLowerCase().includes(needle))
      .join("\n");
  }, [content, q]);

  return (
    <div className="grid gap-4 md:grid-cols-[220px_1fr]">
      <div className="flex flex-col gap-1">
        {shown.length === 0 ? (
          <p className="text-sm text-muted-foreground">No logs in this group.</p>
        ) : (
          shown.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => void load(f.id)}
              className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-sm transition-colors ${
                cur?.id === f.id ? "border-primary bg-muted" : "border-border hover:bg-muted"
              }`}
            >
              <span className="truncate">{f.title}</span>
              <Badge variant={f.exists ? "default" : "outline"}>{f.exists ? "Ready" : "Missing"}</Badge>
            </button>
          ))
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center justify-between gap-2">
            <span>{cur?.title || "Log"}</span>
            <div className="flex flex-wrap items-center gap-2">
              {cur?.size ? <span className="text-xs text-muted-foreground">{formatBytes(cur.size)}</span> : null}
              <Input
                className="h-7 w-44"
                placeholder="Filter lines"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
              <Button variant="outline" size="sm" onClick={() => setRaw((v) => !v)}>
                {raw ? "Table" : "Raw"}
              </Button>
              <Button variant="outline" size="sm" disabled={busy} onClick={() => void load(cur?.id)}>
                <RefreshCw data-icon="inline-start" />
                Refresh
              </Button>
            </div>
          </CardTitle>
        </CardHeader>
        <Separator />
        <CardContent className="flex flex-col gap-3 pt-4">
          {err ? <p className="text-sm text-destructive">{err}</p> : null}
          {hint ? (
            <Alert>
              <AlertDescription>{hint}</AlertDescription>
            </Alert>
          ) : null}
          {trunc ? <p className="text-xs text-muted-foreground">Showing the last 256 KB, newest first.</p> : null}
          {raw ? (
            <pre className="max-h-[32rem] overflow-auto rounded-lg border border-border bg-muted/30 p-3 font-mono text-xs break-all whitespace-pre-wrap">
              {rawFiltered || (busy ? "Loading…" : "Empty")}
            </pre>
          ) : (
            <div className="max-h-[32rem] overflow-auto rounded-lg border border-border">
              <LogLines rows={entries} query={q} />
            </div>
          )}
          {cur?.path ? <p className="text-xs text-muted-foreground">{cur.path}</p> : null}
        </CardContent>
      </Card>
    </div>
  );
}

// -------------------------------- Website --------------------------------
function SiteLogsView({ siteId, domain }: { siteId: number; domain: string }) {
  const [data, setData] = useState<SiteLogsData | null>(null);
  const [id, setId] = useState("");
  const [query, setQuery] = useState("");
  const [raw, setRaw] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (next = "", probe = false) => {
      setBusy(true);
      setErr("");
      try {
        const q = new URLSearchParams();
        if (next) q.set("id", next);
        if (probe) q.set("probe", "1");
        const qs = q.toString() ? `?${q.toString()}` : "";
        const out = await api.get<SiteLogsData>(`/api/sites/${siteId}/logs${qs}`);
        setData(out);
        if (out.current?.id) setId(out.current.id);
      } catch (e) {
        setErr(errMsg(e));
      } finally {
        setBusy(false);
      }
    },
    [siteId],
  );

  useEffect(() => {
    void load("");
  }, [load]);

  async function clearLogs(all: boolean) {
    setBusy(true);
    setErr("");
    try {
      const out = await api.post<SiteLogsData>(`/api/sites/${siteId}/logs/clear`, { id: all ? "" : id });
      setData(out);
      if (out.current?.id) setId(out.current.id);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  function download() {
    const blob = new Blob([data?.content || ""], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${domain}-${data?.current?.label || "site"}.log`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const files: SiteLogFile[] = data?.files || [];
  const entries = logRows(data?.entries, data?.content);

  return (
    <div className="grid gap-4 md:grid-cols-[220px_1fr]">
      <div className="flex flex-col gap-1">
        <p className="px-1 pb-1 text-xs text-muted-foreground">Files · {domain}</p>
        {files.length === 0 ? (
          <p className="text-sm text-muted-foreground">No log files yet.</p>
        ) : (
          files.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                setId(f.id);
                void load(f.id);
              }}
              className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-left text-sm transition-colors ${
                f.id === id ? "border-primary bg-muted" : "border-border hover:bg-muted"
              }`}
            >
              <span className="truncate">{f.label}</span>
              <span className="text-xs text-muted-foreground">
                {f.exists ? (f.size ? formatBytes(f.size) : "empty") : "none"}
              </span>
            </button>
          ))
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center justify-between gap-2">
            <span>{data?.current?.label || "Website logs"}</span>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                className="h-7 w-44"
                placeholder="Search logs"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <Button variant="outline" size="sm" onClick={() => setRaw((v) => !v)}>
                {raw ? "Table" : "Raw"}
              </Button>
              <Button variant="outline" size="sm" disabled={!data?.content} onClick={download}>
                <Download data-icon="inline-start" />
                Download
              </Button>
              <Button variant="outline" size="sm" disabled={busy} onClick={() => void load(id, true)}>
                Test request
              </Button>
              <Button variant="outline" size="sm" disabled={busy} onClick={() => void load(id)}>
                <RefreshCw data-icon="inline-start" />
                Refresh
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="text-destructive"
                disabled={!id || busy}
                onClick={() => {
                  if (!window.confirm("Empty this log file?")) return;
                  void clearLogs(false);
                }}
              >
                Clear
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="text-destructive"
                disabled={busy}
                onClick={() => {
                  if (!window.confirm("Empty every log for this website? Rotated copies are deleted.")) return;
                  void clearLogs(true);
                }}
              >
                Clear all
              </Button>
            </div>
          </CardTitle>
        </CardHeader>
        <Separator />
        <CardContent className="flex flex-col gap-3 pt-4">
          {err ? <p className="text-sm text-destructive">{err}</p> : null}
          {data?.hint ? (
            <Alert>
              <AlertDescription>{data.hint}</AlertDescription>
            </Alert>
          ) : null}
          {data?.truncated ? (
            <p className="text-xs text-muted-foreground">Showing the last 256 KB, newest first.</p>
          ) : null}
          {raw ? (
            <pre className="max-h-[32rem] overflow-auto rounded-lg border border-border bg-muted/30 p-3 font-mono text-xs break-all whitespace-pre-wrap">
              {data?.content || (busy ? "Loading…" : "No log yet.")}
            </pre>
          ) : (
            <div className="max-h-[32rem] overflow-auto rounded-lg border border-border">
              <LogLines rows={entries} query={query} />
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function WebsiteTab() {
  const [sites, setSites] = useState<SiteOpt[]>([]);
  const [siteId, setSiteId] = useState(0);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let stop = false;
    void api
      .get<SiteOpt[]>("/api/sites")
      .then((rows) => {
        if (stop) return;
        setSites(rows || []);
        setSiteId((cur) => cur || rows?.[0]?.id || 0);
      })
      .catch(() => setSites([]))
      .finally(() => !stop && setReady(true));
    return () => {
      stop = true;
    };
  }, []);

  const site = sites.find((s) => s.id === siteId);

  if (!ready) return <Skeleton className="h-64 w-full rounded-xl" />;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <Label>Website</Label>
        <NativeSelect
          className="max-w-xs"
          value={String(siteId)}
          onChange={(e) => setSiteId(Number(e.target.value))}
        >
          {sites.length === 0 ? <option value="0">No websites</option> : null}
          {sites.map((s) => (
            <option key={s.id} value={String(s.id)}>
              {s.displayName || s.domain}
            </option>
          ))}
        </NativeSelect>
      </div>
      {site ? (
        <SiteLogsView siteId={site.id} domain={site.displayName || site.domain} />
      ) : (
        <p className="text-sm text-muted-foreground">Create a website first.</p>
      )}
    </div>
  );
}

// ---------------------------------- Scan ----------------------------------
function ScanTab() {
  const [logs, setLogs] = useState<ScanResult[]>([]);
  const [detail, setDetail] = useState<ScanResult | null>(null);
  const [tool, setTool] = useState("");
  const [err, setErr] = useState("");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let stop = false;
    void api
      .get<ScanResult[]>("/api/security/logs")
      .then((list) => !stop && setLogs(list || []))
      .catch((e) => !stop && setErr(errMsg(e)))
      .finally(() => !stop && setReady(true));
    return () => {
      stop = true;
    };
  }, []);

  const rows = useMemo(() => {
    const list = tool ? logs.filter((l) => l.tool === tool) : logs;
    return [...list].sort(
      (a, b) => Date.parse(b.createdAt || "") - Date.parse(a.createdAt || "") || b.id.localeCompare(a.id),
    );
  }, [logs, tool]);

  if (!ready) return <Skeleton className="h-64 w-full rounded-xl" />;

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center justify-between gap-2">
            Past scans
            <div className="flex flex-wrap items-center gap-2">
              <NativeSelect className="w-48" value={tool} onChange={(e) => setTool(e.target.value)}>
                <option value="">All tools</option>
                <option value="nikto">Nikto</option>
                <option value="zap">OWASP ZAP</option>
                <option value="wpscan">WPScan</option>
                <option value="amwscan">PHP Antimalware Scanner</option>
                <option value="openvas">OpenVAS / Greenbone</option>
              </NativeSelect>
              <Button variant="outline" size="sm" onClick={() => goClassic("/security")}>
                Run a scan
              </Button>
            </div>
          </CardTitle>
        </CardHeader>
        <Separator />
        <CardContent className="pt-4">
          {err ? <p className="mb-3 text-sm text-destructive">{err}</p> : null}
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>When</TableHead>
                <TableHead>Tool</TableHead>
                <TableHead>Target</TableHead>
                <TableHead>Result</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="text-center text-muted-foreground">
                    No scans yet.
                  </TableCell>
                </TableRow>
              ) : (
                rows.map((r) => (
                  <TableRow
                    key={r.id}
                    className="cursor-pointer"
                    onClick={() => setDetail(r)}
                    data-state={detail?.id === r.id ? "selected" : undefined}
                  >
                    <TableCell className="font-mono text-xs text-muted-foreground">{r.createdAt || r.id}</TableCell>
                    <TableCell>{toolLabel(r.tool)}</TableCell>
                    <TableCell className="max-w-xs truncate">{r.target}</TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1">
                        <Badge variant={r.ok ? "default" : "destructive"}>{r.ok ? "Done" : "Failed"}</Badge>
                        <Badge variant="destructive">{r.high || 0} high</Badge>
                        <Badge variant="secondary">{r.medium || 0} med</Badge>
                        <Badge variant="outline">{(r.low || 0) + (r.info || 0)} other</Badge>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {detail ? (
        <Card>
          <CardHeader>
            <CardTitle>{detail.title || toolLabel(detail.tool)}</CardTitle>
            <CardDescription>{detail.id}</CardDescription>
          </CardHeader>
          <Separator />
          <CardContent className="flex flex-col gap-3 pt-4">
            <p className="whitespace-pre-wrap text-sm">{detail.summary || "Scan finished."}</p>
            <div className="flex flex-wrap gap-1.5">
              <Badge variant="destructive">{detail.high || 0} high</Badge>
              <Badge variant="secondary">{detail.medium || 0} medium</Badge>
              <Badge variant="outline">{detail.low || 0} low</Badge>
              <Badge variant="outline">{detail.info || 0} info</Badge>
            </div>
            {detail.findings && detail.findings.length ? (
              <div className="max-h-72 overflow-auto rounded-lg border border-border">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Severity</TableHead>
                      <TableHead>Finding</TableHead>
                      <TableHead>Detail</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {detail.findings.map((f, i) => (
                      <TableRow key={i}>
                        <TableCell className="capitalize">{f.severity}</TableCell>
                        <TableCell>{f.title}</TableCell>
                        <TableCell className="text-muted-foreground">{f.detail || "—"}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : null}
            {detail.report ? (
              <a
                href={detail.report}
                target="_blank"
                rel="noreferrer"
                className="text-sm text-primary underline underline-offset-4"
              >
                Open original report
              </a>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}

export function LogsPage() {
  const [admin, setAdmin] = useState<boolean | null>(null);
  const [tab, setTab] = useState("panel");

  useEffect(() => {
    let stop = false;
    void api
      .get<{ admin?: boolean }>("/api/me")
      .then((me) => {
        if (stop) return;
        const isAdmin = !!me.admin;
        setAdmin(isAdmin);
        setTab(isAdmin ? "panel" : "website");
      })
      .catch(() => {
        if (stop) return;
        setAdmin(false);
        setTab("website");
      });
    return () => {
      stop = true;
    };
  }, []);

  if (admin === null) {
    return <Skeleton className="h-64 w-full rounded-xl" />;
  }

  if (!admin) {
    return <WebsiteTab />;
  }

  return (
    <Tabs value={tab} onValueChange={(v) => setTab(v as string)}>
      <TabsList>
        {ADMIN_TABS.map((t) => (
          <TabsTrigger key={t.key} value={t.key}>
            {t.label}
          </TabsTrigger>
        ))}
      </TabsList>

      <TabsContent value="panel">
        <SystemLogsView group="panel" />
      </TabsContent>
      <TabsContent value="website">
        <WebsiteTab />
      </TabsContent>
      <TabsContent value="server">
        <SystemLogsView group="server" />
      </TabsContent>
      <TabsContent value="ssh">
        <SystemLogsView group="ssh" />
      </TabsContent>
      <TabsContent value="cron">
        <SystemLogsView group="cron" />
      </TabsContent>
      <TabsContent value="scan">
        <ScanTab />
      </TabsContent>
    </Tabs>
  );
}
