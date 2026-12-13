import { useEffect, useState } from "react";
import {
  Activity,
  ArrowRightLeft,
  Database,
  FileCode,
  FolderOpen,
  Gauge,
  Globe,
  HardDrive,
  LayoutDashboard,
  LineChart,
  Moon,
  Package,
  RefreshCw,
  ScrollText,
  Server,
  Settings,
  Shield,
  Sun,
  Terminal,
  Undo2,
  Users,
  Wrench,
  Zap,
  type LucideIcon,
} from "lucide-react";

import { LanguageSwitch } from "@/components/LanguageSwitch";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useTheme } from "@/beta/components/theme-provider";
import { AccountsPage } from "@/beta/pages/AccountsPage";
import { BackupPage } from "@/beta/pages/BackupPage";
import { DashboardPage } from "@/beta/pages/DashboardPage";
import { DatabasesPage } from "@/beta/pages/DatabasesPage";
import { FilesPage } from "@/beta/pages/FilesPage";
import { LogsPage } from "@/beta/pages/LogsPage";
import { MigratePage } from "@/beta/pages/MigratePage";
import { MonitoringPage } from "@/beta/pages/MonitoringPage";
import { OsUpdatesPage } from "@/beta/pages/OsUpdatesPage";
import { PhpPage } from "@/beta/pages/PhpPage";
import { RedisStatusPage } from "@/beta/pages/RedisStatusPage";
import { SecurityPage } from "@/beta/pages/SecurityPage";
import { SettingsPage } from "@/beta/pages/SettingsPage";
import { SitesPage } from "@/beta/pages/SitesPage";
import { SoftwarePage } from "@/beta/pages/SoftwarePage";
import { StatusPage } from "@/beta/pages/StatusPage";
import { SupervisorPage } from "@/beta/pages/SupervisorPage";
import { TerminalPage } from "@/beta/pages/TerminalPage";
import { ToolsPage } from "@/beta/pages/ToolsPage";
import { goClassic } from "@/beta/lib/classic";
import { Avatar, AvatarFallback } from "@/beta/components/ui/avatar";
import { Badge } from "@/beta/components/ui/badge";
import { Button } from "@/beta/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/beta/components/ui/dialog";
import { Label } from "@/beta/components/ui/label";
import { PasswordInput } from "@/beta/components/ui/password-input";

type PageId =
  | "dashboard"
  | "accounts"
  | "sites"
  | "php"
  | "files"
  | "terminal"
  | "software"
  | "supervisor"
  | "security"
  | "logs"
  | "databases"
  | "redis"
  | "backup"
  | "migrate"
  | "tools"
  | "os"
  | "settings"
  | "monitoring"
  | "status";

type NavItem = {
  icon: LucideIcon;
  labelKey: string;
  page: PageId;
};

const nav: NavItem[] = [
  { icon: LayoutDashboard, labelKey: "nav.dashboard", page: "dashboard" },
  { icon: Users, labelKey: "nav.accounts", page: "accounts" },
  { icon: Globe, labelKey: "nav.sites", page: "sites" },
  { icon: FileCode, labelKey: "nav.php", page: "php" },
  { icon: FolderOpen, labelKey: "nav.files", page: "files" },
  { icon: Terminal, labelKey: "nav.terminal", page: "terminal" },
  { icon: Package, labelKey: "nav.software", page: "software" },
  { icon: Activity, labelKey: "nav.supervisor", page: "supervisor" },
  { icon: Shield, labelKey: "nav.security", page: "security" },
  { icon: ScrollText, labelKey: "nav.logs", page: "logs" },
  { icon: Database, labelKey: "nav.databases", page: "databases" },
  { icon: Zap, labelKey: "nav.redis", page: "redis" },
  { icon: HardDrive, labelKey: "nav.backup", page: "backup" },
  { icon: ArrowRightLeft, labelKey: "nav.migrate", page: "migrate" },
  { icon: Wrench, labelKey: "nav.tools", page: "tools" },
  { icon: RefreshCw, labelKey: "nav.os", page: "os" },
  { icon: Settings, labelKey: "nav.settings", page: "settings" },
  { icon: LineChart, labelKey: "nav.monitoring", page: "monitoring" },
  { icon: Gauge, labelKey: "nav.status", page: "status" },
];

const meta: Record<PageId, { titleKey: string; blurbKey: string }> = {
  dashboard: { titleKey: "nav.dashboard", blurbKey: "nav.dashboard.blurb" },
  accounts: { titleKey: "nav.accounts", blurbKey: "nav.accounts.blurb.beta" },
  sites: { titleKey: "nav.sites", blurbKey: "nav.sites.blurb" },
  php: { titleKey: "nav.php", blurbKey: "nav.php.blurb" },
  files: { titleKey: "nav.files", blurbKey: "nav.files.blurb.beta" },
  terminal: { titleKey: "nav.terminal", blurbKey: "nav.terminal.blurb" },
  software: { titleKey: "nav.software", blurbKey: "nav.software.blurb" },
  supervisor: { titleKey: "nav.supervisor", blurbKey: "nav.supervisor.blurb" },
  security: { titleKey: "nav.security", blurbKey: "nav.security.blurb" },
  logs: { titleKey: "nav.logs", blurbKey: "nav.logs.blurb" },
  databases: { titleKey: "nav.databases", blurbKey: "nav.databases.blurb" },
  redis: { titleKey: "nav.redis", blurbKey: "nav.redis.blurb" },
  backup: { titleKey: "nav.backup", blurbKey: "nav.backup.blurb" },
  migrate: { titleKey: "nav.migrate", blurbKey: "nav.migrate.blurb.beta" },
  tools: { titleKey: "nav.tools", blurbKey: "nav.tools.blurb" },
  os: { titleKey: "nav.os", blurbKey: "nav.os.blurb.beta" },
  settings: { titleKey: "nav.settings", blurbKey: "nav.settings.blurb" },
  monitoring: { titleKey: "nav.monitoring", blurbKey: "nav.monitoring.blurb" },
  status: { titleKey: "nav.status", blurbKey: "nav.status.blurb" },
};

export function BetaApp() {
  const [page, setPage] = useState<PageId>("dashboard");
  const [passOpen, setPassOpen] = useState(false);
  const { theme, setTheme } = useTheme();
  const { t } = useI18n();
  const current = meta[page];
  const dark = theme === "dark";

  return (
    <div className="flex min-h-svh bg-background text-foreground">
      <aside className="hidden w-60 shrink-0 flex-col gap-0.5 overflow-y-auto border-r p-4 md:flex">
        <div className="flex items-center gap-3 px-2 pb-4">
          <div className="flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <Server className="size-5" />
          </div>
          <div className="flex flex-col">
            <span className="text-[10px] tracking-widest text-muted-foreground uppercase">
              {t("shell.brand")}
            </span>
            <span className="font-heading text-lg leading-none font-semibold">Siroc</span>
          </div>
        </div>
        {nav.map((item) => (
          <Button
            key={item.page}
            variant={item.page === page ? "secondary" : "ghost"}
            className="justify-start"
            onClick={() => setPage(item.page)}
          >
            <item.icon data-icon="inline-start" />
            {t(item.labelKey)}
          </Button>
        ))}
      </aside>

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between gap-4 border-b px-6 py-4">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <h1 className="font-heading text-xl font-semibold">{t(current.titleKey)}</h1>
              <Badge variant="secondary">{t("shell.beta")}</Badge>
            </div>
            <p className="text-sm text-muted-foreground">{t(current.blurbKey)}</p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("shell.toggleTheme")}
              onClick={() => setTheme(dark ? "light" : "dark")}
            >
              {dark ? <Sun /> : <Moon />}
            </Button>
            <Button variant="ghost" onClick={() => setPassOpen(true)}>
              {t("shell.password")}
            </Button>
            <Button variant="outline" onClick={() => goClassic("/")}>
              <Undo2 data-icon="inline-start" />
              {t("shell.classic")}
            </Button>
            <Avatar>
              <AvatarFallback>A</AvatarFallback>
            </Avatar>
            <LanguageSwitch />
          </div>
        </header>

        <div className="p-6">
          {page === "dashboard" ? <DashboardPage /> : null}
          {page === "accounts" ? <AccountsPage /> : null}
          {page === "sites" ? <SitesPage /> : null}
          {page === "php" ? <PhpPage /> : null}
          {page === "files" ? <FilesPage /> : null}
          {page === "terminal" ? <TerminalPage /> : null}
          {page === "software" ? <SoftwarePage /> : null}
          {page === "supervisor" ? <SupervisorPage /> : null}
          {page === "security" ? <SecurityPage /> : null}
          {page === "logs" ? <LogsPage /> : null}
          {page === "databases" ? <DatabasesPage /> : null}
          {page === "redis" ? <RedisStatusPage /> : null}
          {page === "backup" ? <BackupPage /> : null}
          {page === "migrate" ? <MigratePage /> : null}
          {page === "tools" ? <ToolsPage /> : null}
          {page === "os" ? <OsUpdatesPage /> : null}
          {page === "settings" ? <SettingsPage /> : null}
          {page === "monitoring" ? <MonitoringPage /> : null}
          {page === "status" ? <StatusPage /> : null}
        </div>
      </main>

      <ChangePasswordDialog open={passOpen} onOpenChange={setPassOpen} />
    </div>
  );
}

function ChangePasswordDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(false);
  const { t } = useI18n();

  useEffect(() => {
    if (open) {
      setCurrent("");
      setNext("");
      setErr("");
      setDone(false);
    }
  }, [open]);

  async function submit() {
    setErr("");
    if (next.length < 8) return setErr(t("shell.passwordMin"));
    setBusy(true);
    try {
      await api.post("/api/me/password", { current, next });
      setDone(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : t("shell.failed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("shell.changePassword")}</DialogTitle>
          <DialogDescription>{t("shell.changePassword.help")}</DialogDescription>
        </DialogHeader>
        {done ? (
          <p className="text-sm text-muted-foreground">{t("shell.passwordUpdated")}</p>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="cp-current">{t("shell.currentPassword")}</Label>
              <PasswordInput
                id="cp-current"
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="cp-next">{t("shell.newPassword")}</Label>
              <PasswordInput id="cp-next" value={next} onChange={(e) => setNext(e.target.value)} />
            </div>
            {err ? <p className="text-sm text-destructive">{err}</p> : null}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
            {done ? t("shell.close") : t("shell.cancel")}
          </Button>
          {!done ? (
            <Button onClick={() => void submit()} disabled={busy}>
              {busy ? t("shell.updating") : t("shell.updatePassword")}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
