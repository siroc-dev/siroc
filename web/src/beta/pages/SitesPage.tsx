import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Archive,
  ArrowLeft,
  BarChart3,
  Ban,
  Database,
  FileText,
  FolderOpen,
  GitBranch,
  Globe,
  Package,
  Lock,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  SquareTerminal,
  Trash2,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

import { api } from "@/lib/api";
import { formatBytes, type UserUsage } from "@/lib/usage";
import { goClassic } from "@/beta/lib/classic";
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
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/beta/components/ui/dropdown-menu";
import { Input } from "@/beta/components/ui/input";
import { Label } from "@/beta/components/ui/label";
import { NativeSelect } from "@/beta/components/ui/native-select";
import { Separator } from "@/beta/components/ui/separator";
import { Skeleton } from "@/beta/components/ui/skeleton";
import { Switch } from "@/beta/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/beta/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/beta/components/ui/table";
import {
  APP_KINDS,
  SITE_KINDS,
  type Account,
  type BackupCron,
  type LEConfig,
  type Site,
  defaultAppCmd,
  defaultDoc,
  errMsg,
  kindLabel,
  leBody,
  leKeyValue,
  siteLabel,
  accountBackupState,
} from "@/beta/pages/sites/types";

function SslBadge({ s }: { s: Site }) {
  if (!s.ssl) return <Badge variant="outline">HTTP</Badge>;
  if (s.sslKind === "letsencrypt") return <Badge>Let's Encrypt</Badge>;
  if (s.sslKind === "custom") return <Badge variant="secondary">Custom SSL</Badge>;
  return <Badge variant="secondary">Local HTTPS</Badge>;
}

function TypeBadge({ s }: { s: Site }) {
  if (APP_KINDS.has(s.kind || "")) {
    return (
      <Badge variant="secondary">
        {kindLabel(s.kind)}
        {s.appPort ? ` :${s.appPort}` : ""}
      </Badge>
    );
  }
  if (s.kind === "proxy") return <Badge variant="outline">Proxy</Badge>;
  if (s.kind === "nginx") return <Badge variant="outline">Direct nginx</Badge>;
  return <Badge variant="outline">PHP {s.phpVersion}</Badge>;
}

export function SitesPage() {
  const [admin, setAdmin] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [sites, setSites] = useState<Site[] | null>(null);
  const [phps, setPhps] = useState<string[]>([]);
  const [usage, setUsage] = useState<UserUsage[]>([]);
  const [bandwidth, setBandwidth] = useState<Record<string, number>>({});
  const [defaultDomain, setDefaultDomain] = useState("");
  const [crons, setCrons] = useState<BackupCron[]>([]);
  const [loadErr, setLoadErr] = useState("");

  const [query, setQuery] = useState("");
  const [tab, setTab] = useState("websites");
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [renameSite, setRenameSite] = useState<Site | null>(null);
  const [moveSite, setMoveSite] = useState<Site | null>(null);

  const [wafBusy, setWafBusy] = useState("");
  const [rebuildBusy, setRebuildBusy] = useState(false);
  const [defaultBusy, setDefaultBusy] = useState(false);
  const [backupBusy, setBackupBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [a, s, p, u, bw] = await Promise.all([
        api.get<Account[]>("/api/accounts"),
        api.get<Site[]>("/api/sites"),
        api.get<string[]>("/api/software/php-versions").catch(() => [] as string[]),
        api.get<UserUsage[]>("/api/usage").catch(() => [] as UserUsage[]),
        api
          .get<{ sites?: { domain: string; bytes: number }[] }>("/api/sites/bandwidth")
          .catch(() => ({ sites: [] as { domain: string; bytes: number }[] })),
      ]);
      setAccounts(a || []);
      setSites(s || []);
      setPhps(p || []);
      setUsage(u || []);
      const map: Record<string, number> = {};
      for (const row of bw.sites || []) if (row?.domain) map[row.domain] = row.bytes || 0;
      setBandwidth(map);
      setLoadErr("");
    } catch (e) {
      setSites((prev) => prev ?? []);
      setLoadErr(errMsg(e));
    }
  }, []);

  useEffect(() => {
    void api
      .get<{ admin?: boolean }>("/api/me")
      .then((me) => setAdmin(!!me.admin))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!admin) return;
    void api
      .get<{ domain?: string }>("/api/sites/default")
      .then((d) => setDefaultDomain(d?.domain || ""))
      .catch(() => undefined);
    void api
      .get<BackupCron[]>("/api/backup/crons")
      .then((rows) => setCrons(rows || []))
      .catch(() => setCrons([]));
  }, [admin]);

  function accountWAFOn(username: string) {
    return accounts.find((a) => a.username === username)?.wafEnabled !== false;
  }

  async function setSiteWAF(s: Site, enabled: boolean) {
    const key = `site:${s.id}`;
    setWafBusy(key);
    try {
      await api.put(`/api/sites/${s.id}/waf`, { enabled });
      await load();
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setWafBusy("");
    }
  }

  async function toggle(s: Site) {
    try {
      await api.patch(`/api/sites/${s.id}`, { enabled: !s.enabled });
      await load();
    } catch (e) {
      window.alert(errMsg(e));
    }
  }

  async function remove(s: Site) {
    if (!window.confirm(`Delete ${siteLabel(s)}? This removes the vhost and its files.`)) return;
    try {
      await api.delete(`/api/sites/${s.id}`);
      if (selectedId === s.id) setSelectedId(null);
      await load();
    } catch (e) {
      window.alert(errMsg(e));
    }
  }

  async function rebuildConfigs() {
    if (!window.confirm("Rebuild nginx and Apache configs for every website and reload them?")) return;
    setRebuildBusy(true);
    try {
      const out = await api.post<{ ok: number; failed?: string[]; message?: string }>(
        "/api/sites/rebuild",
        {},
      );
      window.alert(
        out.failed?.length
          ? out.message || `Rebuilt ${out.ok}. ${out.failed.length} failed.`
          : out.message || `Rebuilt ${out.ok} websites`,
      );
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setRebuildBusy(false);
    }
  }

  async function saveDefault(domain: string) {
    setDefaultBusy(true);
    try {
      const out = await api.put<{ domain?: string }>("/api/sites/default", { domain });
      setDefaultDomain(out?.domain || "");
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setDefaultBusy(false);
    }
  }

  async function setAutoBackup(s: Site, on: boolean) {
    if (accountBackupState(s.username, crons).locked) return;
    setBackupBusy(true);
    try {
      await api.put(`/api/backup/accounts/${encodeURIComponent(s.username)}`, { enabled: on });
      const rows = await api.get<BackupCron[]>("/api/backup/crons");
      setCrons(rows || []);
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setBackupBusy(false);
    }
  }

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const rows = sites || [];
    if (!q) return rows;
    return rows.filter(
      (s) =>
        s.domain.toLowerCase().includes(q) ||
        siteLabel(s).toLowerCase().includes(q) ||
        s.username.toLowerCase().includes(q) ||
        (s.aliases || []).some((a) => a.toLowerCase().includes(q)),
    );
  }, [sites, query]);

  const selectedSite = useMemo(
    () => (selectedId != null ? (sites || []).find((s) => s.id === selectedId) || null : null),
    [sites, selectedId],
  );

  // Site dashboard view (selected via state, not routing).
  if (selectedSite) {
    const backupState = accountBackupState(selectedSite.username, crons);
    return (
      <SiteDashboard
        site={selectedSite}
        accountWafOn={accountWAFOn(selectedSite.username)}
        wafBusy={wafBusy === `site:${selectedSite.id}`}
        diskLabel={formatBytes(usage.find((u) => u.user === selectedSite.username)?.diskUsed || 0)}
        bandwidthLabel={formatBytes(bandwidth[selectedSite.domain] || 0)}
        autoBackup={backupState.on}
        autoBackupBusy={backupBusy}
        autoBackupSummary={backupState.summary}
        autoBackupLocked={backupState.locked}
        onAutoBackup={admin ? (on) => void setAutoBackup(selectedSite, on) : undefined}
        onWaf={(v) => void setSiteWAF(selectedSite, v)}
        onBack={() => setSelectedId(null)}
        onRename={() => setRenameSite(selectedSite)}
        onToggle={() => void toggle(selectedSite)}
        onDelete={() => void remove(selectedSite)}
      />
    );
  }

  const websitesTab = (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-3">
        <Button onClick={() => setCreateOpen(true)} disabled={phps.length === 0}>
          <Plus data-icon="inline-start" />
          Add domain
        </Button>
        <div className="relative w-full max-w-xs">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Find domain…"
            className="pl-8"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="flex-1" />
        {admin ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-muted-foreground">Default website</span>
            <NativeSelect
              className="w-56"
              disabled={defaultBusy}
              value={(sites || []).some((s) => s.domain === defaultDomain) ? defaultDomain : "none"}
              onChange={(e) => void saveDefault(e.target.value === "none" ? "" : e.target.value)}
            >
              <option value="none">None</option>
              {(sites || []).map((s) => (
                <option key={s.id} value={s.domain}>
                  {siteLabel(s)}
                </option>
              ))}
            </NativeSelect>
            <Button variant="outline" disabled={rebuildBusy} onClick={() => void rebuildConfigs()}>
              <RefreshCw data-icon="inline-start" />
              {rebuildBusy ? "Rebuilding…" : "Rebuild configs"}
            </Button>
          </div>
        ) : null}
      </div>

      {loadErr ? <p className="text-sm text-destructive">{loadErr}</p> : null}

      <Card>
        <CardContent>
          {!sites ? (
            <div className="flex flex-col gap-2">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Domain name</TableHead>
                  <TableHead className="w-24">Status</TableHead>
                  <TableHead className="w-28">Bandwidth</TableHead>
                  <TableHead className="w-36">Type</TableHead>
                  <TableHead className="w-32">SSL</TableHead>
                  {admin ? <TableHead className="w-24">User</TableHead> : null}
                  <TableHead className="w-16">WAF</TableHead>
                  <TableHead className="w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {filtered.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={admin ? 8 : 7} className="text-center text-muted-foreground">
                      No websites yet. Install nginx, Apache, and PHP first.
                    </TableCell>
                  </TableRow>
                ) : (
                  filtered.map((s) => {
                    const accountOn = accountWAFOn(s.username);
                    return (
                      <TableRow key={s.id}>
                        <TableCell className="font-medium">
                          <button
                            type="button"
                            className="text-left text-primary hover:underline"
                            onClick={() => setSelectedId(s.id)}
                          >
                            {siteLabel(s)}
                          </button>
                          {s.displayName && s.displayName !== s.domain ? (
                            <div className="text-xs text-muted-foreground">{s.domain}</div>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          {s.enabled ? (
                            <Badge variant="outline">Active</Badge>
                          ) : (
                            <Badge variant="destructive">Disabled</Badge>
                          )}
                        </TableCell>
                        <TableCell className="tabular-nums text-muted-foreground">
                          {formatBytes(bandwidth[s.domain] || 0)}
                        </TableCell>
                        <TableCell>
                          <TypeBadge s={s} />
                        </TableCell>
                        <TableCell>
                          <SslBadge s={s} />
                        </TableCell>
                        {admin ? (
                          <TableCell className="text-muted-foreground">{s.username}</TableCell>
                        ) : null}
                        <TableCell>
                          <Switch
                            size="sm"
                            checked={accountOn && s.wafEnabled !== false}
                            disabled={!accountOn || wafBusy === `site:${s.id}`}
                            onCheckedChange={(v) => void setSiteWAF(s, v)}
                          />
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
                                <DropdownMenuItem onClick={() => setSelectedId(s.id)}>
                                  <Globe />
                                  Open dashboard
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => goClassic(`/sites/${s.id}`)}>
                                  <FileText />
                                  Logs
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => goClassic(`/sites/${s.id}/settings`)}>
                                  <Settings />
                                  Settings
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => setRenameSite(s)}>
                                  <Pencil />
                                  Rename
                                </DropdownMenuItem>
                                {admin ? (
                                  <DropdownMenuItem onClick={() => setMoveSite(s)}>
                                    <ArrowLeft />
                                    Move to account
                                  </DropdownMenuItem>
                                ) : null}
                                <DropdownMenuItem onClick={() => void toggle(s)}>
                                  {s.enabled ? <Ban /> : <Play />}
                                  {s.enabled ? "Disable" : "Enable"}
                                </DropdownMenuItem>
                              </DropdownMenuGroup>
                              <DropdownMenuSeparator />
                              <DropdownMenuGroup>
                                <DropdownMenuItem variant="destructive" onClick={() => void remove(s)}>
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
          )}
        </CardContent>
      </Card>
    </div>
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold">Websites &amp; domains</h1>
          <p className="text-sm text-muted-foreground">
            Open a domain for files, databases, Git, SSL, and logs. New sites start on HTTP.
          </p>
        </div>
      </div>

      {admin ? (
        <Tabs value={tab} onValueChange={(v) => setTab(String(v))}>
          <TabsList>
            <TabsTrigger value="websites">Websites</TabsTrigger>
            <TabsTrigger value="le">Let's Encrypt</TabsTrigger>
            <TabsTrigger value="optimize">Optimize</TabsTrigger>
            <TabsTrigger value="modsec">ModSecurity</TabsTrigger>
          </TabsList>
          <TabsContent value="websites">{websitesTab}</TabsContent>
          <TabsContent value="le">
            <LetsEncryptTab />
          </TabsContent>
          <TabsContent value="optimize">
            <ClassicLinkCard
              title="Web server optimization"
              description="PHP-FPM pools, OPcache, HTTP/2, Brotli, and caching live in the classic optimizer for now."
              buttonLabel="Open Optimize in Classic"
              onClick={() => goClassic("/sites?tab=optimize")}
            />
          </TabsContent>
          <TabsContent value="modsec">
            <ClassicLinkCard
              title="ModSecurity (WAF)"
              description="Per-account toggles, rule sets, and exceptions are managed in the classic ModSecurity panel."
              buttonLabel="Open ModSecurity in Classic"
              onClick={() => goClassic("/sites?tab=waf")}
            />
          </TabsContent>
        </Tabs>
      ) : (
        websitesTab
      )}

      <CreateSiteDialog
        open={createOpen}
        accounts={accounts}
        phps={phps}
        onOpenChange={setCreateOpen}
        onDone={() => {
          setCreateOpen(false);
          void load();
        }}
      />
      <RenameSiteDialog
        site={renameSite}
        onClose={() => setRenameSite(null)}
        onDone={() => {
          setRenameSite(null);
          void load();
        }}
      />
      <MoveSiteDialog
        site={moveSite}
        accounts={accounts}
        onClose={() => setMoveSite(null)}
        onDone={() => {
          setMoveSite(null);
          void load();
        }}
      />
    </div>
  );
}

function ClassicLinkCard({
  title,
  description,
  buttonLabel,
  onClick,
}: {
  title: string;
  description: string;
  buttonLabel: string;
  onClick: () => void;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent>
        <Button variant="outline" onClick={onClick}>
          {buttonLabel}
        </Button>
      </CardContent>
    </Card>
  );
}

type Tile = { icon: LucideIcon; label: string; hint: string; onClick: () => void };

function SiteDashboard({
  site,
  accountWafOn,
  wafBusy,
  diskLabel,
  bandwidthLabel,
  autoBackup,
  autoBackupBusy,
  autoBackupSummary,
  autoBackupLocked,
  onAutoBackup,
  onWaf,
  onBack,
  onRename,
  onToggle,
  onDelete,
}: {
  site: Site;
  accountWafOn: boolean;
  wafBusy: boolean;
  diskLabel: string;
  bandwidthLabel: string;
  autoBackup: boolean;
  autoBackupBusy: boolean;
  autoBackupSummary: string;
  autoBackupLocked: boolean;
  onAutoBackup?: (on: boolean) => void;
  onWaf: (on: boolean) => void;
  onBack: () => void;
  onRename: () => void;
  onToggle: () => void;
  onDelete: () => void;
}) {
  const docRel = site.docRoot || `domains/${site.domain}`;
  const tiles: Tile[] = [
    {
      icon: FolderOpen,
      label: "File manager",
      hint: "Browse and edit site files",
      onClick: () =>
        goClassic(
          `/files?user=${encodeURIComponent(site.username)}&path=${encodeURIComponent(docRel)}`,
        ),
    },
    {
      icon: Database,
      label: "Databases",
      hint: "MySQL databases & users",
      onClick: () =>
        goClassic(
          `/databases?user=${encodeURIComponent(site.username)}&domain=${encodeURIComponent(site.domain)}`,
        ),
    },
    {
      icon: Archive,
      label: "Backup",
      hint: "Snapshots & restore",
      onClick: () => goClassic("/backup"),
    },
    {
      icon: Settings,
      label: "PHP & hosting",
      hint: "PHP version & limits",
      onClick: () => goClassic(`/sites/${site.id}/settings?section=php`),
    },
    {
      icon: FileText,
      label: "Logs",
      hint: "Access & error logs",
      onClick: () => goClassic(`/sites/${site.id}`),
    },
    {
      icon: SquareTerminal,
      label: "SSH terminal",
      hint: "Shell as the site user",
      onClick: () => goClassic(`/terminal?user=${encodeURIComponent(site.username)}`),
    },
    {
      icon: GitBranch,
      label: "Git",
      hint: "Deploy from a repository",
      onClick: () => goClassic(`/sites/${site.id}`),
    },
    {
      icon: Package,
      label: "Composer",
      hint: "Packages, require, and update",
      onClick: () => goClassic(`/sites/${site.id}/settings?section=composer`),
    },
    {
      icon: BarChart3,
      label: "Statistics",
      hint: "GoAccess traffic reports",
      onClick: () => goClassic(`/sites/${site.id}`),
    },
    {
      icon: Lock,
      label: "SSL / TLS",
      hint: "Certificates & HTTPS",
      onClick: () => goClassic(`/sites/${site.id}/settings?section=ssl`),
    },
    {
      icon: Settings,
      label: "Site settings",
      hint: "Full 17-section editor",
      onClick: () => goClassic(`/sites/${site.id}/settings`),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="outline" size="icon-sm" aria-label="Back" onClick={onBack}>
            <ArrowLeft />
          </Button>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-semibold">{siteLabel(site)}</h1>
              {site.enabled ? (
                <Badge variant="outline">Active</Badge>
              ) : (
                <Badge variant="destructive">Disabled</Badge>
              )}
              <SslBadge s={site} />
            </div>
            <p className="text-sm text-muted-foreground">
              {kindLabel(site.kind)} · {site.username} · disk {diskLabel} · bandwidth {bandwidthLabel}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={onRename}>
            <Pencil data-icon="inline-start" />
            Rename
          </Button>
          <Button variant="outline" onClick={onToggle}>
            {site.enabled ? <Ban data-icon="inline-start" /> : <Play data-icon="inline-start" />}
            {site.enabled ? "Disable" : "Enable"}
          </Button>
          <Button variant="destructive" onClick={onDelete}>
            <Trash2 data-icon="inline-start" />
            Delete
          </Button>
        </div>
      </div>

      <Card>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <ShieldCheck className="size-5 text-muted-foreground" />
              <div>
                <div className="text-sm font-medium">ModSecurity (WAF)</div>
                <div className="text-xs text-muted-foreground">
                  {accountWafOn
                    ? "Filters malicious requests for this website."
                    : "Turn the WAF on for this account first."}
                </div>
              </div>
            </div>
            <Switch
              checked={accountWafOn && site.wafEnabled !== false}
              disabled={!accountWafOn || wafBusy}
              onCheckedChange={(v) => onWaf(v)}
            />
          </div>
          {onAutoBackup ? (
            <>
              <Separator />
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <Archive className="size-5 text-muted-foreground" />
                  <div>
                    <div className="text-sm font-medium">Automatic backup</div>
                    <div className="text-xs text-muted-foreground">{autoBackupSummary}</div>
                  </div>
                </div>
                <Switch
                  checked={autoBackup}
                  disabled={autoBackupBusy || autoBackupLocked}
                  onCheckedChange={(v) => onAutoBackup(v)}
                />
              </div>
            </>
          ) : null}
        </CardContent>
      </Card>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {tiles.map((t) => (
          <button key={t.label} type="button" onClick={t.onClick} className="text-left">
            <Card className="h-full transition-colors hover:bg-muted/40">
              <CardHeader>
                <CardDescription className="flex items-center gap-2">
                  <t.icon className="size-4" />
                  {t.label}
                </CardDescription>
                <CardTitle className="text-base">{t.hint}</CardTitle>
              </CardHeader>
            </Card>
          </button>
        ))}
      </div>
    </div>
  );
}

function CreateSiteDialog({
  open,
  accounts,
  phps,
  onOpenChange,
  onDone,
}: {
  open: boolean;
  accounts: Account[];
  phps: string[];
  onOpenChange: (v: boolean) => void;
  onDone: () => void;
}) {
  const [username, setUsername] = useState("");
  const [domain, setDomain] = useState("");
  const [docRoot, setDocRoot] = useState("");
  const [docEdited, setDocEdited] = useState(false);
  const [aliases, setAliases] = useState("");
  const [kind, setKind] = useState("php");
  const [phpVersion, setPhpVersion] = useState("");
  const [proxyPass, setProxyPass] = useState("");
  const [appCmd, setAppCmd] = useState("");
  const [appPort, setAppPort] = useState("");
  const [rewrite, setRewrite] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    if (!open) return;
    setUsername(accounts[0]?.username || "");
    setDomain("");
    setDocRoot("");
    setDocEdited(false);
    setAliases("");
    setKind("php");
    setPhpVersion(phps.length ? phps[phps.length - 1] : "");
    setProxyPass("");
    setAppCmd("");
    setAppPort("");
    setRewrite("");
    setErr("");
  }, [open, accounts, phps]);

  function onDomainChange(v: string) {
    setDomain(v);
    if (!docEdited) setDocRoot(defaultDoc(v));
  }

  function onKindChange(v: string) {
    setKind(v);
    if (APP_KINDS.has(v) && !appCmd) setAppCmd(defaultAppCmd(v));
  }

  async function submit() {
    setErr("");
    if (!username) return setErr("Pick an account.");
    if (!domain.trim()) return setErr("Enter a domain.");
    if (kind === "proxy" && !proxyPass.trim()) return setErr("Enter the proxy URL.");
    const body: Record<string, unknown> = { username, domain: domain.trim(), kind };
    const aliasList = aliases
      .split(/[,\s]+/)
      .map((a) => a.trim())
      .filter(Boolean);
    if (aliasList.length) body.aliases = aliasList;
    if (docRoot.trim()) body.docRoot = docRoot.trim();
    if (rewrite.trim()) body.rewrite = rewrite;
    if (kind === "proxy") body.proxyPass = proxyPass.trim();
    else if (APP_KINDS.has(kind)) {
      if (appCmd.trim()) body.appCmd = appCmd.trim();
      if (appPort.trim()) body.appPort = Number(appPort);
    } else if (kind === "php") {
      body.phpVersion = phpVersion;
    }
    setBusy(true);
    try {
      await api.post<Site>("/api/sites", body);
      onDone();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  const isApp = APP_KINDS.has(kind);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>New website</DialogTitle>
          <DialogDescription>
            Create an nginx/Apache vhost. HTTPS starts with a local certificate.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-2">
            <Label htmlFor="cs-user">Account</Label>
            <NativeSelect
              id="cs-user"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            >
              {accounts.map((a) => (
                <option key={a.username} value={a.username}>
                  {a.username}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="cs-domain">Domain</Label>
            <Input
              id="cs-domain"
              autoFocus
              placeholder="site.test"
              value={domain}
              onChange={(e) => onDomainChange(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2 sm:col-span-2">
            <Label htmlFor="cs-docroot">Document root</Label>
            <Input
              id="cs-docroot"
              placeholder="domains/site.test/public_html"
              value={docRoot}
              onChange={(e) => {
                setDocEdited(true);
                setDocRoot(e.target.value);
              }}
            />
          </div>
          <div className="flex flex-col gap-2 sm:col-span-2">
            <Label htmlFor="cs-aliases">Aliases</Label>
            <Input
              id="cs-aliases"
              placeholder="www.site.test, *.site.test"
              value={aliases}
              onChange={(e) => setAliases(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="cs-kind">Type</Label>
            <NativeSelect id="cs-kind" value={kind} onChange={(e) => onKindChange(e.target.value)}>
              {SITE_KINDS.map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </NativeSelect>
          </div>
          {kind === "php" ? (
            <div className="flex flex-col gap-2">
              <Label htmlFor="cs-php">PHP</Label>
              <NativeSelect
                id="cs-php"
                value={phpVersion}
                onChange={(e) => setPhpVersion(e.target.value)}
              >
                {phps.map((v) => (
                  <option key={v} value={v}>
                    PHP {v}
                  </option>
                ))}
              </NativeSelect>
            </div>
          ) : null}
          {kind === "proxy" ? (
            <div className="flex flex-col gap-2 sm:col-span-2">
              <Label htmlFor="cs-proxy">Proxy URL</Label>
              <Input
                id="cs-proxy"
                placeholder="https://doujinfast.com"
                value={proxyPass}
                onChange={(e) => setProxyPass(e.target.value)}
              />
            </div>
          ) : null}
          {isApp ? (
            <>
              <div className="flex flex-col gap-2">
                <Label htmlFor="cs-cmd">Start command</Label>
                <Input
                  id="cs-cmd"
                  placeholder={defaultAppCmd(kind)}
                  value={appCmd}
                  onChange={(e) => setAppCmd(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-2">
                <Label htmlFor="cs-port">Port</Label>
                <Input
                  id="cs-port"
                  type="number"
                  min={1024}
                  max={65535}
                  placeholder="auto"
                  value={appPort}
                  onChange={(e) => setAppPort(e.target.value)}
                />
              </div>
            </>
          ) : null}
          {kind === "nginx" || kind === "php" ? (
            <div className="flex flex-col gap-2 sm:col-span-2">
              <Label htmlFor="cs-rewrite">Nginx rewrite (optional)</Label>
              <textarea
                id="cs-rewrite"
                rows={4}
                spellCheck={false}
                className="w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 font-mono text-sm outline-none transition-colors focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
                placeholder={"try_files $uri $uri/ /index.php?$args;"}
                value={rewrite}
                onChange={(e) => setRewrite(e.target.value)}
              />
            </div>
          ) : null}
        </div>
        {err ? <p className="text-sm text-destructive">{err}</p> : null}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy ? "Creating…" : "Create vhost"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RenameSiteDialog({
  site,
  onClose,
  onDone,
}: {
  site: Site | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [domain, setDomain] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    setDomain(site ? siteLabel(site) : "");
    setErr("");
  }, [site]);

  async function submit() {
    if (!site) return;
    setErr("");
    if (!domain.trim()) return setErr("Enter a new domain.");
    setBusy(true);
    try {
      await api.post(`/api/sites/${site.id}/rename`, { domain: domain.trim() });
      onDone();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={!!site} onOpenChange={(v) => !v && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Rename {site?.domain}</DialogTitle>
          <DialogDescription>
            Renames the folder and moves the files. Let's Encrypt must be issued again.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Label htmlFor="rs-domain">New domain</Label>
          <Input
            id="rs-domain"
            autoFocus
            placeholder="site.test"
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
          />
          {err ? <p className="text-sm text-destructive">{err}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy}>
            {busy ? "Renaming…" : "Rename"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function MoveSiteDialog({
  site,
  accounts,
  onClose,
  onDone,
}: {
  site: Site | null;
  accounts: Account[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [username, setUsername] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const options = useMemo(
    () => accounts.filter((a) => a.username !== site?.username),
    [accounts, site],
  );

  useEffect(() => {
    setUsername(options[0]?.username || "");
    setErr("");
  }, [site, options]);

  async function submit() {
    if (!site) return;
    setErr("");
    if (!username) return setErr("Select an account.");
    setBusy(true);
    try {
      await api.post(`/api/sites/${site.id}/move`, { username });
      onDone();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={!!site} onOpenChange={(v) => !v && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Move {site?.domain}</DialogTitle>
          <DialogDescription>
            Moves the website and its files to another account. Databases stay with{" "}
            {site?.username}.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-2">
          <Label htmlFor="ms-user">Account</Label>
          <NativeSelect id="ms-user" value={username} onChange={(e) => setUsername(e.target.value)}>
            {options.map((a) => (
              <option key={a.username} value={a.username}>
                {a.username}
              </option>
            ))}
          </NativeSelect>
          {err ? <p className="text-sm text-destructive">{err}</p> : null}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={busy || !options.length}>
            {busy ? "Moving…" : "Move"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function LetsEncryptTab() {
  const [cfg, setCfg] = useState<LEConfig | null>(null);
  const [email, setEmail] = useState("");
  const [server, setServer] = useState("production");
  const [directory, setDirectory] = useState("");
  const [key, setKey] = useState("ecdsa");
  const [eabKid, setEabKid] = useState("");
  const [eabHmac, setEabHmac] = useState("");
  const [noVerify, setNoVerify] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");

  const loadLE = useCallback(async () => {
    try {
      const data = await api.get<LEConfig>("/api/ssl/letsencrypt");
      setCfg(data);
      setEmail(data.email || "");
      setServer(data.server || "production");
      setDirectory(data.directory || "");
      setKey(leKeyValue(data));
      setEabKid(data.eabKid || "");
      setEabHmac(data.hasEabHmac ? "********" : "");
      setNoVerify(!!data.noVerify);
    } catch (e) {
      setErr(errMsg(e));
    }
  }, []);

  useEffect(() => {
    void loadLE();
  }, [loadLE]);

  function body() {
    return leBody({ email, server, directory, key, eabKid, eabHmac, noVerify });
  }

  async function save() {
    setErr("");
    setNote("");
    if (!email.trim()) return setErr("Enter a valid account email.");
    setBusy(true);
    try {
      await api.put("/api/ssl/letsencrypt", body());
      setNote("Let's Encrypt settings saved.");
      await loadLE();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  async function createAccount() {
    setErr("");
    setNote("");
    setBusy(true);
    try {
      const out = await api.post<{ registered?: boolean; message?: string }>(
        "/api/ssl/letsencrypt/account",
        body(),
      );
      setNote(out.message || (out.registered ? "Let's Encrypt account is ready." : "Account request finished."));
      await loadLE();
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      {cfg?.registered ? (
        <Alert>
          <ShieldCheck />
          <AlertTitle>Let's Encrypt account is registered</AlertTitle>
          <AlertDescription>
            {cfg.accountUri ? `Account: ${cfg.accountUri}` : "Certbot can issue certificates with this account."}
          </AlertDescription>
        </Alert>
      ) : cfg && !cfg.certbotInstalled ? (
        <Alert>
          <ShieldCheck />
          <AlertTitle>Certbot is not installed yet</AlertTitle>
          <AlertDescription>
            Install Let's Encrypt (Certbot) from Software. The account is created automatically, or
            click Create account after that.
          </AlertDescription>
        </Alert>
      ) : (
        <Alert>
          <ShieldCheck />
          <AlertTitle>Let's Encrypt account is not registered yet</AlertTitle>
          <AlertDescription>
            Save the email, then create the account. Production HTTP-01 needs port 80 reachable from
            the internet.
          </AlertDescription>
        </Alert>
      )}

      <Card>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="le-email">Account email</Label>
            <Input
              id="le-email"
              type="email"
              placeholder="admin@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="le-server">ACME server</Label>
            <NativeSelect id="le-server" value={server} onChange={(e) => setServer(e.target.value)}>
              <option value="production">Let's Encrypt (production)</option>
              <option value="staging">Let's Encrypt (staging)</option>
              <option value="custom">Custom ACME directory</option>
            </NativeSelect>
          </div>
          {server === "custom" ? (
            <>
              <div className="flex flex-col gap-2">
                <Label htmlFor="le-dir">ACME directory URL</Label>
                <Input
                  id="le-dir"
                  placeholder="https://acme.example.com/directory"
                  value={directory}
                  onChange={(e) => setDirectory(e.target.value)}
                />
              </div>
              <div className="flex items-center justify-between gap-4">
                <Label htmlFor="le-noverify">Skip TLS verify</Label>
                <Switch id="le-noverify" checked={noVerify} onCheckedChange={setNoVerify} />
              </div>
            </>
          ) : null}
          <div className="flex flex-col gap-2">
            <Label htmlFor="le-key">Certificate key</Label>
            <NativeSelect id="le-key" value={key} onChange={(e) => setKey(e.target.value)}>
              <option value="ecdsa">ECDSA P-256</option>
              <option value="ecdsa-p384">ECDSA P-384</option>
              <option value="rsa2048">RSA 2048</option>
              <option value="rsa4096">RSA 4096</option>
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="le-kid">EAB Key ID</Label>
            <Input
              id="le-kid"
              placeholder="optional"
              value={eabKid}
              onChange={(e) => setEabKid(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="le-hmac">EAB HMAC key</Label>
            <Input
              id="le-hmac"
              placeholder="optional"
              value={eabHmac}
              onChange={(e) => setEabHmac(e.target.value)}
            />
          </div>
          {note ? <p className="text-sm text-muted-foreground">{note}</p> : null}
          {err ? <p className="text-sm text-destructive">{err}</p> : null}
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void save()} disabled={busy}>
              {busy ? "Saving…" : "Save settings"}
            </Button>
            <Button variant="outline" onClick={() => void createAccount()} disabled={busy}>
              {cfg?.registered ? "Update Let's Encrypt account" : "Create Let's Encrypt account"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
