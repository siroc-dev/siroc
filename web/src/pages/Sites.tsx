import { useEffect, useMemo, useState } from "react";
import { Link, useMatch, useNavigate, useOutletContext, useParams, useSearchParams } from "react-router-dom";
import { MoreOutlined, ReloadOutlined } from "@ant-design/icons";
import { Alert, App, Button, Card, Col, Dropdown, Form, Input, InputNumber, Modal, Row, Select, Space, Switch, Table, Tabs, Tag, Typography } from "antd";
import { api, RequestError } from "@/lib/api";
import { PageSkeleton } from "@/components/PageSkeleton";
import { asList } from "@/lib/lists";
import { formatBytes, type UserUsage } from "@/lib/usage";
import { SiteDash, type SiteDashAction } from "@/components/SiteDash";
import { SiteFTP } from "@/components/SiteFTP";
import { matchNginxRewrite, nginxRewriteBody, NGINX_REWRITE_OPTIONS } from "@/lib/nginxRewrites";
import { AppPackages, type PkgHit, type PkgRow } from "@/components/AppPackages";
import { WebOptimize } from "@/components/WebOptimize";
import { ArtisanRun, type ArtisanCmd } from "@/components/ArtisanRun";
import { LaravelQueues, type LaravelQueueRow, type LaravelSchedule } from "@/components/LaravelQueues";
import { SiteLogs } from "@/components/SiteLogs";
import { SiteWAFRules } from "@/components/SiteWAFRules";
import { AccountWAF } from "@/components/AccountWAF";
import { SiteGit } from "@/components/SiteGit";
import { SiteComposer } from "@/components/SiteComposer";
import { SiteSettings, isSiteSection, type SiteOptions, type SiteSection } from "@/components/SiteSettings";
import { PathPicker } from "@/components/PathPicker";
import type { FormInstance } from "antd/es/form";

type Account = { username: string; wafEnabled?: boolean };
function homePrefix(user: string) {
  return user ? `/home/${user}/` : "/home/";
}

function toRel(user: string, abs: string) {
  if (!abs) return "";
  const p = homePrefix(user);
  if (abs.startsWith(p)) return abs.slice(p.length);
  if (user && abs === `/home/${user}`) return "";
  if (abs.startsWith("/")) return abs;
  return abs;
}

function siteLabel(s: { domain: string; displayName?: string }) {
  return s.displayName || s.domain;
}

type AccountCron = {
  id: number;
  account: string;
  enabled: boolean;
  cycle?: string;
  minute?: number;
  hour?: number;
  weekday?: number;
  monthday?: number;
};

const backupWeekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

function cronSummary(c: AccountCron) {
  const hour = c.hour ?? 0;
  const minute = c.minute ?? 0;
  const hm = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  if (c.cycle === "hourly") return `Hourly at :${String(minute).padStart(2, "0")}`;
  if (c.cycle === "weekly") return `Weekly on ${backupWeekdays[c.weekday ?? 0] || "Sunday"} at ${hm}`;
  if (c.cycle === "monthly") return `Monthly on day ${c.monthday || 1} at ${hm}`;
  return `Daily at ${hm}`;
}

function accountBackupState(username: string, crons: AccountCron[]) {
  const own = crons.find((c) => c.account === username && c.enabled);
  const allOn = crons.some((c) => c.account === "*" && c.enabled);
  if (own) return { on: true, locked: false, summary: cronSummary(own) };
  if (allOn) return { on: true, locked: true, summary: "Included in the all-accounts schedule" };
  return { on: false, locked: false, summary: "Off for this account" };
}

function defaultDoc(domain: string) {
  const d = (domain || "").trim().toLowerCase();
  return d ? `domains/${d}/public_html` : "";
}

function LaravelPath({
  site,
  using,
  busy,
  onSave,
}: {
  site: Site;
  using?: string;
  busy: boolean;
  onSave: (path: string) => void;
}) {
  const [path, setPath] = useState(site.options?.laravelRoot || "");
  return (
    <Space direction="vertical" size={8} style={{ width: "100%" }}>
      <Typography.Text>App path</Typography.Text>
      <Space.Compact style={{ width: "100%" }}>
        <PathPicker
          user={site.username || "root"}
          relativeTo={site.username ? `/home/${site.username}` : undefined}
          addonBefore={homePrefix(site.username)}
          value={path}
          onChange={setPath}
          dirsOnly
          placeholder="domains/example.com"
        />
        <Button type="primary" loading={busy} onClick={() => onSave(path.trim())}>
          Save path
        </Button>
      </Space.Compact>
      <Typography.Text type="secondary">
        {using ? `Using ${using}. ` : ""}
        Leave empty to detect artisan in the document root or the folder above it.
      </Typography.Text>
    </Space>
  );
}

function DocRootInput({ user, value, onChange }: { user: string; value?: string; onChange?: (value: string) => void }) {
  const abs = (value || "").startsWith("/");
  return (
    <PathPicker
      user={user || "root"}
      relativeTo={abs ? undefined : user ? `/home/${user}` : undefined}
      addonBefore={abs ? undefined : homePrefix(user)}
      value={value}
      onChange={onChange}
      dirsOnly
      placeholder={abs ? "/mnt/data/site/public_html" : "domains/site.test/public_html"}
    />
  );
}

type Site = {
  id: number;
  username: string;
  domain: string;
  displayName?: string;
  displayAliases?: string[];
  docRoot: string;
  phpVersion: string;
  enabled: boolean;
  aliases: string[];
  aliasAdded?: string[];
  skipped?: string[];
  ssl: boolean;
  sslKind?: string;
  sslExpiry?: string;
  rewrite?: string;
  kind?: string;
  proxyPass?: string;
  appPort?: number;
  appCmd?: string;
  wafEnabled?: boolean;
  wafDisabledIds?: number[];
  wafPaths?: string[];
  createdAt?: string;
  options?: SiteOptions;
};

const SITE_KINDS = [
  { value: "php", label: "PHP / Apache" },
  { value: "nginx", label: "Direct nginx" },
  { value: "proxy", label: "Reverse proxy" },
  { value: "nodejs", label: "Node.js" },
  { value: "python", label: "Python" },
  { value: "go", label: "Go" },
  { value: "rust", label: "Rust" },
  { value: "docker", label: "Docker" },
];

const APP_KINDS = new Set(["nodejs", "python", "go", "rust", "docker"]);

function kindLabel(kind?: string) {
  return SITE_KINDS.find((k) => k.value === kind)?.label || kind || "PHP / Apache";
}

function defaultAppCmd(kind: string) {
  switch (kind) {
    case "nodejs":
      return "node server.js";
    case "python":
      return "python3 app.py";
    case "go":
      return "go run .";
    case "rust":
      return "cargo run --release";
    case "docker":
      return "docker compose up --build --abort-on-container-exit";
    default:
      return "";
  }
}

type AppRuntime = {
  ok: boolean;
  kind: string;
  active: boolean;
  status?: string;
  port?: number;
  cmd?: string;
  unit?: string;
  log?: string;
  message?: string;
};

type LEConfig = {
  email: string;
  server: string;
  directory?: string;
  keyType: string;
  rsaKeySize?: number;
  eabKid?: string;
  hasEabHmac?: boolean;
  noVerify?: boolean;
  registered?: boolean;
  accountUri?: string;
  certbotInstalled?: boolean;
};

const reservedTLD = new Set(["test", "localhost", "invalid", "example", "local", "onion", "internal", "lan", "home", "corp", "private", "localdomain"]);

function publicHostname(d: string) {
  const parts = (d || "").toLowerCase().replace(/\.$/, "").split(".").filter(Boolean);
  if (parts.length < 2) return false;
  const tld = parts[parts.length - 1];
  return tld.length >= 2 && !reservedTLD.has(tld);
}

function leKeyValue(cfg?: LEConfig | null) {
  if (!cfg) return "ecdsa";
  if (cfg.keyType === "rsa" && cfg.rsaKeySize === 4096) return "rsa4096";
  if (cfg.keyType === "rsa") return "rsa2048";
  if (cfg.keyType === "ecdsa-p384") return "ecdsa-p384";
  return "ecdsa";
}

type LaravelStatus = {
  queue: boolean;
  queueName?: string;
  workers: number;
  queues?: LaravelQueueRow[];
  processes?: LaravelQueueRow["processes"];
  scheduler: boolean;
  schedule?: LaravelSchedule[];
  scheduleLast?: string;
  envExists: boolean;
  env?: string;
  hasComposer: boolean;
  hasPackage: boolean;
  hasArtisan: boolean;
  composerPkgs?: PkgRow[];
  npmPkgs?: PkgRow[];
  npmScripts?: string[];
  artisanCmds?: ArtisanCmd[];
};

type WPUser = { id: number; login: string; email: string; name: string; roles: string };
type WPPlugin = { name: string; status: string; version: string; update?: string; title: string };
type WPIssue = { id: string; level: string; title: string; detail: string };
type WPUpdates = { core?: string; plugins?: WPPlugin[]; themes?: string[] };
type WPStatus = {
  name: string;
  url: string;
  home: string;
  version: string;
  prefix?: string;
  xmlrpcBlocked?: boolean;
  pingbacksOff?: boolean;
  cron?: boolean;
  cronSystem?: boolean;
  uploadsPhpBlocked?: boolean;
  users?: WPUser[];
  usersAt?: string;
  cachedAt?: string;
  plugins?: WPPlugin[];
  updates?: WPUpdates;
  security?: WPIssue[];
  wpCmds?: ArtisanCmd[];
};

type SiteApp = {
  ok: boolean;
  kind: string;
  appRoot?: string;
  message?: string;
  output?: string;
  loginUrls?: string[];
  password?: string;
  laravel?: LaravelStatus;
  wordpress?: WPStatus;
  pkgHits?: PkgHit[];
};

function sslTag(s: Site) {
  if (!s.ssl) return <Tag>HTTP</Tag>;
  if (s.sslKind === "letsencrypt") return <Tag color="success">Let's Encrypt</Tag>;
  if (s.sslKind === "custom") return <Tag color="processing">Custom SSL</Tag>;
  return <Tag color="processing">Local HTTPS</Tag>;
}

function mergeApp(cur: SiteApp | null, out: SiteApp): SiteApp {
  let next = out;
  if (cur?.laravel && out.laravel) {
    next = {
      ...next,
      laravel: {
        ...out.laravel,
        composerPkgs: out.laravel.composerPkgs ?? cur.laravel.composerPkgs,
        npmPkgs: out.laravel.npmPkgs ?? cur.laravel.npmPkgs,
        npmScripts: out.laravel.npmScripts ?? cur.laravel.npmScripts,
        artisanCmds: out.laravel.artisanCmds ?? cur.laravel.artisanCmds,
        env: out.laravel.env ?? cur.laravel.env,
      },
    };
  }
  if (cur?.wordpress && out.wordpress) {
    next = {
      ...next,
      wordpress: {
        ...out.wordpress,
        users: out.wordpress.users ?? cur.wordpress.users,
        plugins: out.wordpress.plugins ?? cur.wordpress.plugins,
        updates: out.wordpress.updates ?? cur.wordpress.updates,
        security: out.wordpress.security ?? cur.wordpress.security,
        wpCmds: out.wordpress.wpCmds ?? cur.wordpress.wpCmds,
        prefix: out.wordpress.prefix || cur.wordpress.prefix,
      },
    };
  } else if (cur?.wordpress && !out.wordpress) {
    next = { ...next, wordpress: cur.wordpress };
  }
  return next;
}

function randomWPPrefix() {
  const letters = "abcdefghijklmnopqrstuvwxyz";
  const alnum = letters + "0123456789";
  const bytes = new Uint8Array(5);
  crypto.getRandomValues(bytes);
  let s = letters[bytes[0] % letters.length];
  for (let i = 1; i < 5; i++) s += alnum[bytes[i] % alnum.length];
  return `${s}_`;
}

function wpStaffUsers(users?: WPUser[]) {
  return (users || []).filter((u) => /\b(administrator|editor)\b/i.test(u.roles || ""));
}

function wpUsersUpdated(at?: string) {
  if (!at) return "";
  const when = new Date(at);
  if (Number.isNaN(when.getTime())) return "";
  return ` Updated ${when.toLocaleString()}.`;
}

function randomWPLogin() {
  const letters = "abcdefghijklmnopqrstuvwxyz";
  const alnum = letters + "0123456789";
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let s = letters[bytes[0] % letters.length];
  for (let i = 1; i < 8; i++) s += alnum[bytes[i] % alnum.length];
  return s;
}

function RewriteBlock({ form }: { form: FormInstance }) {
  return (
    <Form.Item noStyle shouldUpdate>
      {() => {
        const current = (form.getFieldValue("rewrite") as string) || "";
        return (
          <Form.Item
            label="Nginx rewrite"
            extra="Location blocks go in the server. A location / you write replaces the default one. Other directives stay inside the default location /."
          >
            <Select
              showSearch
              allowClear
              placeholder="Common templates"
              optionFilterProp="label"
              value={matchNginxRewrite(current)}
              options={NGINX_REWRITE_OPTIONS}
              onChange={(id) => form.setFieldsValue({ rewrite: nginxRewriteBody(id) })}
              style={{ width: "100%", marginBottom: 8 }}
            />
            <Form.Item name="rewrite" noStyle>
              <Input.TextArea
                rows={6}
                spellCheck={false}
                placeholder={"rewrite ^/old$ /new permanent;\ntry_files $uri $uri/ /index.php?$args;"}
                style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" }}
              />
            </Form.Item>
          </Form.Item>
        );
      }}
    </Form.Item>
  );
}

function bandwidthMap(raw: { sites?: { domain: string; bytes: number }[] } | null) {
  const out: Record<string, number> = {};
  for (const row of raw?.sites || []) {
    if (row?.domain) out[row.domain] = row.bytes || 0;
  }
  return out;
}

export function Sites() {
  const { message, modal } = App.useApp();
  const nav = useNavigate();
  const [search, setSearch] = useSearchParams();
  const settingsOn = !!useMatch("/sites/:id/settings");
  const sectionParam = search.get("section");
  const settingsSection: SiteSection = isSiteSection(sectionParam) ? sectionParam : "domain";
  const { id: siteIdParam } = useParams();
  const { admin } = useOutletContext<{ user: string; admin?: boolean }>();
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [sites, setSites] = useState<Site[]>([]);
  const [usage, setUsage] = useState<UserUsage[]>([]);
  const [bandwidth, setBandwidth] = useState<Record<string, number>>({});
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<number[]>([]);
  const [infoSite, setInfoSite] = useState<Site | null>(null);
  const [ftpSite, setFtpSite] = useState<Site | null>(null);
  const [phps, setPhps] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [rebuildBusy, setRebuildBusy] = useState(false);
  const [defaultDomain, setDefaultDomain] = useState("");
  const [defaultBusy, setDefaultBusy] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [logSite, setLogSite] = useState<Site | null>(null);
  const [gitSite, setGitSite] = useState<Site | null>(null);
  const [composerSite, setComposerSite] = useState<Site | null>(null);
  const [stats, setStats] = useState<Site | null>(null);
  const [statsSrc, setStatsSrc] = useState("");
  const [statsErr, setStatsErr] = useState("");
  const [statsBusy, setStatsBusy] = useState(false);
  const [form] = Form.useForm();
  const [renameForm] = Form.useForm();
  const [renameSite, setRenameSite] = useState<Site | null>(null);
  const [moveForm] = Form.useForm();
  const [moveSite, setMoveSite] = useState<Site | null>(null);
  const [appSite, setAppSite] = useState<Site | null>(null);
  const [appKind, setAppKind] = useState<"laravel" | "wordpress" | null>(null);
  const [app, setApp] = useState<SiteApp | null>(null);
  const [appBusy, setAppBusy] = useState(false);
  const [envText, setEnvText] = useState("");
  const [wpName, setWpName] = useState("");
  const [wpUrl, setWpUrl] = useState("");
  const [wpPrefix, setWpPrefix] = useState("");
  const [wpForm] = Form.useForm();
  const [loginUrls, setLoginUrls] = useState<string[]>([]);
  const [wpPassUser, setWpPassUser] = useState<WPUser | null>(null);
  const [wpPassShown, setWpPassShown] = useState("");
  const [wpPassForm] = Form.useForm();
  const [leForm] = Form.useForm();
  const [leBusy, setLeBusy] = useState(false);
  const [leAccount, setLeAccount] = useState<LEConfig | null>(null);
  const [runtimeSite, setRuntimeSite] = useState<Site | null>(null);
  const [runtime, setRuntime] = useState<AppRuntime | null>(null);
  const [runtimeBusy, setRuntimeBusy] = useState(false);
  const [wafBusy, setWafBusy] = useState("");
  const [sslLog, setSslLog] = useState("");
  const [rulesOpen, setRulesOpen] = useState(false);
  const [accountCrons, setAccountCrons] = useState<AccountCron[]>([]);
  const [backupBusy, setBackupBusy] = useState(false);
  const [ready, setReady] = useState(false);

  async function load() {
    const [a, s, p, u, bw] = await Promise.all([
      api.get<Account[]>("/api/accounts"),
      api.get<Site[]>("/api/sites"),
      api.get<string[]>("/api/software/php-versions").catch(() => [] as string[]),
      api.get<UserUsage[]>("/api/usage").catch(() => [] as UserUsage[]),
      api.get<{ sites?: { domain: string; bytes: number }[] }>("/api/sites/bandwidth").catch(() => ({ sites: [] })),
    ]);
    const accounts = asList(a);
    const sites = asList(s);
    const phps = asList(p);
    setAccounts(accounts);
    setSites(sites);
    setUsage(asList(u));
    setBandwidth(bandwidthMap(bw));
    setPhps(phps);
    if (admin) {
      const d = await api.get<{ domain?: string }>("/api/sites/default").catch(() => ({ domain: "" }));
      setDefaultDomain(d?.domain || "");
    }
    if (accounts[0] && !form.getFieldValue("username")) {
      form.setFieldsValue({ username: accounts[0].username, phpVersion: phps.length ? phps[phps.length - 1] : "8.3" });
    }
  }

  async function saveDefault(domain: string) {
    setDefaultBusy(true);
    try {
      const out = await api.put<{ domain?: string }>("/api/sites/default", { domain });
      setDefaultDomain(out?.domain || "");
      message.success(domain ? "Default website saved" : "Default website cleared");
    } catch (err) {
      message.error(err instanceof RequestError ? err.message : "Could not save the default website");
    } finally {
      setDefaultBusy(false);
    }
  }

  async function rebuildConfigs() {
    setRebuildBusy(true);
    try {
      const out = await api.post<{ ok: number; failed?: string[]; message?: string }>("/api/sites/rebuild", {});
      if (out.failed?.length) message.warning(out.message || `Rebuilt ${out.ok}. ${out.failed.length} failed.`);
      else message.success(out.message || `Rebuilt ${out.ok} websites`);
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Rebuild failed");
    } finally {
      setRebuildBusy(false);
    }
  }

  async function loadLE() {
    if (!admin) return;
    const data = await api.get<LEConfig>("/api/ssl/letsencrypt");
    leForm.setFieldsValue({
      email: data.email,
      server: data.server || "production",
      directory: data.directory,
      key: leKeyValue(data),
      eabKid: data.eabKid,
      eabHmac: data.hasEabHmac ? "********" : "",
      noVerify: data.noVerify,
    });
    setLeAccount(data);
  }

  function accountWAFOn(username: string) {
    return accounts.find((a) => a.username === username)?.wafEnabled !== false;
  }

  async function setSiteWAF(s: Site, enabled: boolean) {
    const key = `site:${s.id}`;
    setWafBusy(key);
    try {
      await api.put(`/api/sites/${s.id}/waf`, { enabled });
      message.success(enabled ? `ModSecurity on for ${siteLabel(s)}` : `ModSecurity off for ${siteLabel(s)}`);
      await load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setWafBusy("");
    }
  }

  useEffect(() => {
    Promise.all([
      load().catch((e) => message.error(e.message)),
      loadLE().catch((e) => message.error(e.message)),
    ]).finally(() => setReady(true));
  }, []);

  function leBody(v: { email?: string; server: string; directory?: string; key: string; eabKid?: string; eabHmac?: string; noVerify?: boolean }) {
    const key = v.key;
    const body: Record<string, unknown> = {
      email: v.email || "",
      server: v.server,
      directory: v.directory || "",
      keyType: key === "rsa2048" || key === "rsa4096" ? "rsa" : key,
      rsaKeySize: key === "rsa4096" ? 4096 : key === "rsa2048" ? 2048 : 0,
      eabKid: v.eabKid || "",
      noVerify: !!v.noVerify,
    };
    if (v.eabHmac && v.eabHmac !== "********") body.eabHmac = v.eabHmac;
    return body;
  }

  async function saveLE(v: { email?: string; server: string; directory?: string; key: string; eabKid?: string; eabHmac?: string; noVerify?: boolean }) {
    setLeBusy(true);
    try {
      await api.put("/api/ssl/letsencrypt", leBody(v));
      message.success("Let's Encrypt settings saved");
      await loadLE();
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setLeBusy(false);
    }
  }

  async function createLEAccount() {
    setLeBusy(true);
    try {
      const v = await leForm.validateFields();
      const out = await api.post<{ registered?: boolean; message?: string }>("/api/ssl/letsencrypt/account", leBody(v));
      message.success(out.message || (out.registered ? "Let's Encrypt account is ready" : "Account request finished"));
      await loadLE();
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setLeBusy(false);
    }
  }

  function phpOptions(current?: string) {
    const list = [...phps];
    if (current && !list.includes(current)) list.unshift(current);
    return list.map((v) => ({ value: v, label: `PHP ${v}` }));
  }

  async function create(values: { username: string; domain: string; phpVersion: string; aliases?: string[]; docRoot?: string; kind?: string; proxyPass?: string; appPort?: number; appCmd?: string; rewrite?: string }) {
    setBusy(true);
    try {
      const st = await api.post<Site>("/api/sites", values);
      form.resetFields();
      setCreateOpen(false);
      message.success("Website created");
      if (st.skipped?.length) message.info(st.skipped.length === 1 ? "1 duplicate domain skipped" : `${st.skipped.length} duplicate domains skipped`);
      await load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  function routeSite() {
    return sites.find((s) => String(s.id) === siteIdParam) || null;
  }

  function openEdit(s: Site, section: SiteSection = "domain") {
    setSslLog("");
    nav(`/sites/${s.id}/settings?section=${section}`);
  }

  async function saveComposerRoot(s: Site, path: string) {
    setBusy(true);
    try {
      const st = await api.patch<Site>(`/api/sites/${s.id}`, {
        options: { ...(s.options || {}), composerRoot: path },
      });
      message.success("Composer path saved");
      if (st?.id) {
        setSites((cur) => cur.map((row) => (row.id === st.id ? { ...row, ...st } : row)));
        setComposerSite((cur) => (cur && cur.id === st.id ? { ...cur, ...st } : cur));
      }
      await load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  async function patchSite(body: Record<string, unknown>, ok: string) {
    const current = routeSite();
    if (!current) return;
    setBusy(true);
    try {
      const st = await api.patch<Site>(`/api/sites/${current.id}`, body);
      message.success(ok);
      if (st?.id) setSites((cur) => cur.map((s) => (s.id === st.id ? { ...s, ...st } : s)));
      await load();
      return st;
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  function openRename(s: Site) {
    setRenameSite(s);
    renameForm.setFieldsValue({ domain: siteLabel(s) });
  }

  async function saveRename(values: { domain: string }) {
    if (!renameSite) return;
    setBusy(true);
    try {
      await api.post(`/api/sites/${renameSite.id}/rename`, { domain: values.domain });
      message.success(`${siteLabel(renameSite)} renamed to ${values.domain}`);
      setRenameSite(null);
      await load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  function openMove(s: Site) {
    setMoveSite(s);
    moveForm.resetFields();
  }

  async function saveMove(values: { username: string }) {
    if (!moveSite) return;
    setBusy(true);
    try {
      await api.post(`/api/sites/${moveSite.id}/move`, { username: values.username });
      message.success(`${siteLabel(moveSite)} moved to ${values.username}`);
      setMoveSite(null);
      await load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  async function openRuntime(s: Site) {
    setRuntimeSite(s);
    setRuntime(null);
    setRuntimeBusy(true);
    try {
      const out = await api.post<AppRuntime>(`/api/sites/${s.id}/runtime`, { action: "status" });
      setRuntime(out);
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setRuntimeBusy(false);
    }
  }

  async function runRuntime(action: string) {
    if (!runtimeSite) return;
    setRuntimeBusy(true);
    try {
      const out = await api.post<AppRuntime>(`/api/sites/${runtimeSite.id}/runtime`, { action });
      setRuntime(out);
      message.success(action === "logs" ? "Log refreshed" : `App ${action}`);
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setRuntimeBusy(false);
    }
  }

  async function toggle(s: Site) {
    try {
      await api.patch(`/api/sites/${s.id}`, { enabled: !s.enabled });
      await load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Failed");
    }
  }

  async function issueSSL(domains?: string[]) {
    const current = routeSite();
    if (!current) return;
    setBusy(true);
    setSslLog("");
    try {
      const body = domains && domains.length ? { domains } : {};
      const st = await api.post<Site & { log?: string }>(`/api/sites/${current.id}/ssl`, body);
      setSslLog(st.log || "");
      message.success(`Let's Encrypt issued for ${siteLabel(current)}`);
      await load();
    } catch (err) {
      if (err instanceof RequestError && err.log) setSslLog(err.log);
      message.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  async function useLocalSSL() {
    const current = routeSite();
    if (!current) return;
    setBusy(true);
    try {
      await api.patch<Site>(`/api/sites/${current.id}`, { ssl: true, sslKind: "local" });
      message.success(`Local HTTPS enabled for ${siteLabel(current)}`);
      await load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  async function customSSL(cert: string, key: string) {
    const current = routeSite();
    if (!current) return;
    setBusy(true);
    try {
      await api.post<Site>(`/api/sites/${current.id}/ssl/custom`, { cert, key });
      message.success(`Certificate installed for ${siteLabel(current)}`);
      await load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Failed");
      throw err;
    } finally {
      setBusy(false);
    }
  }

  async function disableSSL() {
    const current = routeSite();
    if (!current) return;
    setBusy(true);
    try {
      await api.delete<Site>(`/api/sites/${current.id}/ssl`);
      message.success(`HTTPS disabled for ${siteLabel(current)}`);
      await load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setBusy(false);
    }
  }

  async function loadStats(s: Site, refresh: boolean) {
    setStatsBusy(true);
    setStatsErr("");
    try {
      await api.post(`/api/sites/${s.id}/stats`, { refresh });
      setStatsSrc(`/api/sites/${s.id}/stats.html?t=${Date.now()}`);
    } catch (err) {
      setStatsSrc("");
      setStatsErr(err instanceof Error ? err.message : "Failed");
    } finally {
      setStatsBusy(false);
    }
  }

  function openStats(s: Site) {
    setStats(s);
    setStatsSrc("");
    setStatsErr("");
    loadStats(s, false);
  }

  async function remove(id: number) {
    try {
      await api.delete(`/api/sites/${id}`);
      setPicked((cur) => cur.filter((x) => x !== id));
      if (siteIdParam && String(id) === siteIdParam) nav("/sites");
      await load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Failed");
    }
  }

  async function removePicked() {
    const ids = sites.filter((s) => picked.includes(s.id)).map((s) => s.id);
    if (!ids.length) return;
    try {
      const out = await api.post<{ deleted: number; failed?: string[] }>("/api/sites/delete", { ids });
      const failed = out.failed?.filter(Boolean) || [];
      if (failed.length) message.warning(failed[0]);
      else message.success(ids.length === 1 ? "Website deleted" : `${out.deleted || ids.length} websites deleted`);
      setPicked([]);
      if (siteIdParam && ids.some((id) => String(id) === siteIdParam)) nav("/sites");
      await load();
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Failed");
    }
  }

  async function runApp(site: Site, body: Record<string, unknown>) {
    setAppBusy(true);
    try {
      const out = await api.post<SiteApp>(`/api/sites/${site.id}/app`, body);
      setApp((cur) => mergeApp(cur, out));
      if (out.laravel?.env != null) setEnvText(out.laravel.env);
      if (out.wordpress) {
        setWpName(out.wordpress.name || "");
        setWpUrl(out.wordpress.url || out.wordpress.home || "");
        if (out.wordpress.prefix) setWpPrefix(out.wordpress.prefix);
      }
      if (out.loginUrls?.length) setLoginUrls(out.loginUrls);
      if (out.message && out.output) message.warning(out.message);
      else if (out.output) message.success("Command finished");
      else if (out.message) message.success(out.message);
      return out;
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Failed");
      return null;
    } finally {
      setAppBusy(false);
    }
  }

  async function randomWPPassword() {
    try {
      const data = await api.get<{ password: string }>("/api/password/suggest");
      wpPassForm.setFieldValue("password", data.password);
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Cannot generate password");
    }
  }

  async function resetWPUserPassword(values: { password: string }) {
    if (!appSite || !wpPassUser) return;
    const out = await runApp(appSite, { action: "reset-password", userId: wpPassUser.id, password: values.password });
    if (out?.password) setWpPassShown(out.password);
  }

  async function openApp(s: Site, kind: "laravel" | "wordpress") {
    setAppSite(s);
    setAppKind(kind);
    setApp(null);
    setEnvText("");
    setLoginUrls([]);
    const out = await runApp(s, { action: "status", focus: kind });
    if (!out) return;
    if (kind === "laravel" && out.kind === "laravel") {
      await runApp(s, { action: "env-get" });
      void loadPackages(s);
    }
    if (kind === "wordpress" && out.kind !== "wordpress") {
      wpForm.setFieldsValue({
        title: siteLabel(s),
        url: `http://${s.domain}`,
        prefix: randomWPPrefix(),
        adminUser: randomWPLogin(),
        dbSuffix: "wp",
      });
    }
  }

  async function saveLaravelPath(path: string) {
    if (!appSite) return;
    setAppBusy(true);
    try {
      const options = { ...(appSite.options || {}), laravelRoot: path };
      const st = await api.patch<Site>(`/api/sites/${appSite.id}`, { options });
      const next = st?.id ? { ...appSite, ...st } : { ...appSite, options };
      setSites((cur) => cur.map((s) => (s.id === next.id ? { ...s, ...next } : s)));
      setAppSite(next);
      message.success(path ? "Laravel path saved" : "Laravel path cleared");
      await openApp(next, "laravel");
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Failed");
      setAppBusy(false);
    }
  }

  async function loadPackages(s: Site) {
    try {
      const out = await api.post<SiteApp>(`/api/sites/${s.id}/app`, { action: "packages" });
      setApp((cur) => (cur ? { ...cur, laravel: out.laravel || cur.laravel } : out));
    } catch {
      /* outdated lookup can fail offline */
    }
  }

  async function searchPkgs(kind: "composer" | "npm", query: string): Promise<PkgHit[]> {
    if (!appSite) return [];
    const body =
      kind === "npm"
        ? { action: "pkg-search", name: "npm", npm: query }
        : { action: "pkg-search", name: "composer", composer: query };
    const out = await api.post<SiteApp>(`/api/sites/${appSite.id}/app`, body);
    return out.pkgHits || [];
  }

  const openSite = sites.find((s) => String(s.id) === siteIdParam) || null;
  const backupState = openSite ? accountBackupState(openSite.username, accountCrons) : { on: false, locked: false, summary: "Off for this account" };
  useEffect(() => {
    if (!admin || !openSite) return;
    let stop = false;
    api
      .get<AccountCron[]>("/api/backup/crons")
      .then((rows) => {
        if (!stop) setAccountCrons(rows || []);
      })
      .catch(() => {
        if (!stop) setAccountCrons([]);
      });
    return () => {
      stop = true;
    };
  }, [admin, openSite?.id]);

  async function setAutoBackup(on: boolean) {
    if (!openSite || backupState.locked) return;
    setBackupBusy(true);
    try {
      await api.put(`/api/backup/accounts/${encodeURIComponent(openSite.username)}`, { enabled: on });
      const rows = await api.get<AccountCron[]>("/api/backup/crons");
      setAccountCrons(rows || []);
      message.success(on ? "Automatic backup is on" : "Automatic backup is off");
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Failed");
    } finally {
      setBackupBusy(false);
    }
  }
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sites;
    return sites.filter((s) => s.domain.toLowerCase().includes(q) || siteLabel(s).toLowerCase().includes(q) || s.username.toLowerCase().includes(q) || (s.aliases || []).some((a) => a.toLowerCase().includes(q)) || (s.displayAliases || []).some((a) => a.toLowerCase().includes(q)));
  }, [sites, query]);

  function siteFilesPath(s: Site) {
    return toRel(s.username, s.docRoot) || "domains/" + s.domain;
  }

  function runDash(s: Site, key: SiteDashAction) {
    if (key === "files") nav(`/files?user=${encodeURIComponent(s.username)}&path=${encodeURIComponent(siteFilesPath(s))}`);
    if (key === "ftp") setFtpSite(s);
    if (key === "databases") nav(`/databases?user=${encodeURIComponent(s.username)}&domain=${encodeURIComponent(s.domain)}`);
    if (key === "backup") nav("/backup");
    if (key === "info") setInfoSite(s);
    if (key === "php") openEdit(s, "php");
    if (key === "ssl") openEdit(s, "ssl");
    if (key === "edit") openEdit(s, "domain");
    if (key === "logs") setLogSite(s);
    if (key === "ssh") nav(`/terminal?user=${encodeURIComponent(s.username)}`);
    if (key === "git") setGitSite(s);
    if (key === "composer") setComposerSite(s);
    if (key === "stats") openStats(s);
    if (key === "laravel") void openApp(s, "laravel");
    if (key === "wordpress") void openApp(s, "wordpress");
    if (key === "app") void openRuntime(s);
    if (key === "rename") openRename(s);
    if (key === "move") openMove(s);
    if (key === "toggle") void toggle(s);
  }

  const sitesTable = (
    <Card>
      <div className="site-list-toolbar">
        <Space>
          <Typography.Text type="secondary">{filtered.length} {filtered.length === 1 ? "domain" : "domains"}</Typography.Text>
          <Button
            danger
            disabled={!picked.length}
            onClick={() => {
              const rows = sites.filter((s) => picked.includes(s.id));
              if (!rows.length) return;
              modal.confirm({
                title: rows.length === 1 ? `Delete ${siteLabel(rows[0])}?` : `Delete ${rows.length} websites?`,
                content: rows.map((s) => siteLabel(s)).join(", "),
                okText: "Delete",
                okButtonProps: { danger: true },
                onOk: () => removePicked(),
              });
            }}
          >
            {picked.length ? `Delete ${picked.length} selected` : "Delete selected"}
          </Button>
          {admin ? (
            <>
              <Typography.Text type="secondary">Default website</Typography.Text>
              <Select
                style={{ minWidth: 220 }}
                loading={defaultBusy}
                disabled={defaultBusy}
                title="Requests to the server IP or an unknown name open this website. HTTPS uses it when the site has a certificate."
                value={sites.some((s) => s.domain === defaultDomain) ? defaultDomain : "none"}
                onChange={(domain) => void saveDefault(domain === "none" ? "" : domain)}
                options={[
                  { value: "none", label: "None" },
                  ...sites.map((s) => ({ value: s.domain, label: siteLabel(s) })),
                ]}
              />
              <Button
                loading={rebuildBusy}
                onClick={() => modal.confirm({
                  title: "Rebuild nginx and Apache configs?",
                  content: "Rewrites every website from its saved settings and reloads nginx and Apache. A proxy hostname is connected to the IP in Hosts.",
                  okText: "Rebuild",
                  onOk: () => rebuildConfigs(),
                })}
              >
                Rebuild configs
              </Button>
            </>
          ) : null}
        </Space>
        <Input.Search
          allowClear
          placeholder="Find domain…"
          style={{ maxWidth: 280 }}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      <Table
        rowKey="id"
        dataSource={filtered}
        pagination={false}
        rowSelection={{
          selectedRowKeys: picked,
          preserveSelectedRowKeys: true,
          onChange: (keys) => setPicked(keys.map((key) => Number(key))),
        }}
        locale={{ emptyText: "No websites yet. Install nginx, Apache, and PHP first." }}
        columns={[
          {
            title: "Domain name",
            ellipsis: true,
            render: (_, s) => (
              <>
                <Link className="site-list-domain" to={`/sites/${s.id}`}>
                  {siteLabel(s)}
                </Link>
                {s.displayName && s.displayName !== s.domain ? <div className="site-list-puny">{s.domain}</div> : null}
              </>
            ),
          },
          {
            title: "Status",
            width: 110,
            render: (_, s) => <Tag color={s.enabled ? "success" : "default"}>{s.enabled ? "Active" : "Disabled"}</Tag>,
          },
          {
            title: "Bandwidth",
            width: 120,
            render: (_, s) => formatBytes(bandwidth[s.domain] || 0),
          },
          {
            title: "Type",
            width: 130,
            render: (_, s) =>
              APP_KINDS.has(s.kind || "") ? (
                <Tag color="blue">{kindLabel(s.kind)}{s.appPort ? ` :${s.appPort}` : ""}</Tag>
              ) : s.kind === "proxy" ? (
                <Tag>Proxy</Tag>
              ) : s.kind === "nginx" ? (
                <Tag>Direct nginx</Tag>
              ) : (
                <Tag>PHP {s.phpVersion}</Tag>
              ),
          },
          {
            title: "SSL",
            width: 140,
            render: (_, s) => sslTag(s),
          },
          ...(admin ? [{ title: "User", dataIndex: "username" as const, width: 90 }] : []),
          {
            title: "WAF",
            width: 80,
            render: (_: unknown, s: Site) => {
              const accountOn = accountWAFOn(s.username);
              return (
                <Switch
                  size="small"
                  checked={accountOn && s.wafEnabled !== false}
                  disabled={!accountOn || wafBusy === `site:${s.id}`}
                  loading={wafBusy === `site:${s.id}`}
                  onChange={(v) => void setSiteWAF(s, v)}
                />
              );
            },
          },
          {
            title: "",
            width: 56,
            align: "right",
            render: (_, s) => (
              <Dropdown
                trigger={["click"]}
                menu={{
                  items: [
                    { key: "open", label: "Open dashboard" },
                    { key: "logs", label: "Logs" },
                    { key: "git", label: "Git deploy" },
                    { key: "composer", label: "Composer" },
                    { key: "stats", label: "Stats" },
                    { key: "edit", label: "Settings" },
                    { key: "rename", label: "Rename" },
                    ...(admin ? [{ key: "move", label: "Move to account" }] : []),
                    ...(APP_KINDS.has(s.kind || "") ? [{ key: "app", label: "App" }] : []),
                    ...(!APP_KINDS.has(s.kind || "") && s.kind !== "proxy" && s.kind !== "nginx"
                      ? [
                          { key: "laravel", label: "Laravel" },
                          { key: "wordpress", label: "WordPress" },
                        ]
                      : []),
                    { key: "toggle", label: s.enabled ? "Disable" : "Enable" },
                    { type: "divider" },
                    { key: "delete", label: "Delete", danger: true },
                  ],
                  onClick: ({ key }) => {
                    if (key === "open") nav(`/sites/${s.id}`);
                    if (key === "logs") setLogSite(s);
                    if (key === "git") setGitSite(s);
                    if (key === "composer") setComposerSite(s);
                    if (key === "stats") openStats(s);
                    if (key === "edit") openEdit(s);
                    if (key === "rename") openRename(s);
                    if (key === "move") openMove(s);
                    if (key === "app") void openRuntime(s);
                    if (key === "laravel") void openApp(s, "laravel");
                    if (key === "wordpress") void openApp(s, "wordpress");
                    if (key === "toggle") void toggle(s);
                    if (key === "delete") {
                      modal.confirm({
                        title: `Delete ${siteLabel(s)}?`,
                        okText: "Delete",
                        okButtonProps: { danger: true },
                        onOk: () => remove(s.id),
                      });
                    }
                  },
                }}
              >
                <Button size="small" icon={<MoreOutlined />} />
              </Dropdown>
            ),
          },
        ]}
      />
    </Card>
  );

  const leStatus = leAccount?.registered
    ? { type: "success" as const, message: "Let's Encrypt account is registered", description: leAccount.accountUri ? `Account: ${leAccount.accountUri}` : "Certbot can issue certificates with this account." }
    : leAccount && !leAccount.certbotInstalled
      ? { type: "warning" as const, message: "Certbot is not installed yet", description: "Install Let's Encrypt (Certbot) from Software. The account will be created automatically, or click Create account after that." }
      : { type: "info" as const, message: "Let's Encrypt account is not registered yet", description: "Save the email, then create the account. Production HTTP-01 needs port 80 reachable from the internet." };

  const leTab = (
    <Card>
      <Alert type={leStatus.type} showIcon style={{ marginBottom: 16 }} message={leStatus.message} description={leStatus.description} />
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        message="Let's Encrypt only issues certificates for public domains"
        description="Names like a02.test are not a public TLD. Use local HTTPS for lab sites, or set a custom ACME directory (Pebble, step-ca, ZeroSSL)."
      />
      <Form form={leForm} layout="vertical" onFinish={saveLE} requiredMark={false}>
        <Form.Item
          name="email"
          label="Account email"
          extra="Registers the Let's Encrypt ACME account and receives expiry notices."
          rules={[{ required: true, type: "email", message: "Enter a valid email" }]}
        >
          <Input placeholder="admin@example.com" />
        </Form.Item>
        <Form.Item name="server" label="ACME server">
          <Select
            options={[
              { value: "production", label: "Let's Encrypt (production)" },
              { value: "staging", label: "Let's Encrypt (staging)" },
              { value: "custom", label: "Custom ACME directory" },
            ]}
          />
        </Form.Item>
        <Form.Item noStyle shouldUpdate>
          {() =>
            leForm.getFieldValue("server") === "custom" ? (
              <>
                <Form.Item
                  name="directory"
                  label="ACME directory URL"
                  rules={[{ required: true, message: "Directory URL required" }]}
                >
                  <Input placeholder="https://acme.example.com/directory" />
                </Form.Item>
                <Form.Item name="noVerify" label="Skip TLS verify" valuePropName="checked">
                  <Switch />
                </Form.Item>
              </>
            ) : null
          }
        </Form.Item>
        <Form.Item name="key" label="Certificate key">
          <Select
            options={[
              { value: "ecdsa", label: "ECDSA P-256" },
              { value: "ecdsa-p384", label: "ECDSA P-384" },
              { value: "rsa2048", label: "RSA 2048" },
              { value: "rsa4096", label: "RSA 4096" },
            ]}
          />
        </Form.Item>
        <Form.Item name="eabKid" label="EAB Key ID" extra="Required by some CAs such as ZeroSSL or Google Trust Services.">
          <Input placeholder="optional" />
        </Form.Item>
        <Form.Item name="eabHmac" label="EAB HMAC key">
          <Input.Password placeholder="optional" />
        </Form.Item>
        <Space>
          <Button type="primary" htmlType="submit" loading={leBusy}>
            Save settings
          </Button>
          <Button onClick={() => void createLEAccount()} loading={leBusy}>
            {leAccount?.registered ? "Update Let's Encrypt account" : "Create Let's Encrypt account"}
          </Button>
        </Space>
      </Form>
    </Card>
  );

  const wafTab = <AccountWAF admin onChanged={() => void load()} />;

  if (!ready) return <PageSkeleton />;

  return (
    <div className="cp-page">
      {settingsOn ? null : (
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16 }}>
        <div>
          <Typography.Title level={3} style={{ margin: 0 }}>
            Websites & domains
          </Typography.Title>
          <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
            Open a domain for files, FTP, databases, Git, SSL, and logs. New sites start on HTTP. Add HTTPS from the SSL tab.
          </Typography.Paragraph>
        </div>
        <Button type="primary" onClick={() => setCreateOpen(true)} disabled={phps.length === 0}>
          Add domain
        </Button>
      </div>
      )}
      {!settingsOn && openSite ? (
        <Card>
          <SiteDash
            site={openSite}
            admin={admin}
            accountWaf={accountWAFOn(openSite.username)}
            siteWafBusy={wafBusy === `site:${openSite.id}`}
            diskLabel={formatBytes(usage.find((u) => u.user === openSite.username)?.diskUsed || 0)}
            bandwidthLabel={formatBytes(bandwidth[openSite.domain] || 0)}
            onBack={() => nav("/sites")}
            onOpen={(key) => runDash(openSite, key)}
            onWaf={(v) => void setSiteWAF(openSite, v)}
            onRules={() => setRulesOpen(true)}
            autoBackup={backupState.on}
            autoBackupBusy={backupBusy}
            autoBackupSummary={backupState.summary}
            autoBackupLocked={backupState.locked}
            onAutoBackup={admin ? (on) => void setAutoBackup(on) : undefined}
          />
        </Card>
      ) : null}
      <Modal
        title={openSite ? `Rule exceptions · ${openSite.domain}` : "Rule exceptions"}
        open={rulesOpen && !!openSite}
        onCancel={() => setRulesOpen(false)}
        footer={null}
        width={760}
        destroyOnHidden
      >
        {openSite ? (
          <SiteWAFRules
            siteId={openSite.id}
            domain={openSite.domain}
            onPaths={(paths) => setSites((cur) => cur.map((s) => (s.id === openSite.id ? { ...s, wafPaths: paths } : s)))}
          />
        ) : null}
      </Modal>
      {settingsOn || openSite ? null : admin ? (
        <Tabs
          activeKey={["le", "optimize", "waf"].includes(search.get("tab") || "") ? search.get("tab")! : "sites"}
          onChange={(key) => {
            const next = new URLSearchParams(search);
            if (key === "sites") next.delete("tab");
            else next.set("tab", key);
            setSearch(next, { replace: true });
          }}
          items={[
            { key: "sites", label: <Link to="/sites">Websites</Link>, children: sitesTable },
            { key: "le", label: <Link to="/sites?tab=le">Let's Encrypt</Link>, children: leTab },
            { key: "optimize", label: <Link to="/sites?tab=optimize">Optimize</Link>, children: <WebOptimize /> },
            { key: "waf", label: <Link to="/sites?tab=waf">ModSecurity</Link>, children: wafTab },
          ]}
        />
      ) : openSite ? null : (
        sitesTable
      )}

      <Modal
        title={ftpSite ? `FTP · ${ftpSite.displayName || ftpSite.domain}` : "FTP"}
        open={!!ftpSite}
        onCancel={() => setFtpSite(null)}
        footer={<Button onClick={() => setFtpSite(null)}>Close</Button>}
        destroyOnHidden
        width={760}
      >
        {ftpSite ? <SiteFTP username={ftpSite.username} domain={ftpSite.domain} docRoot={ftpSite.docRoot} admin={admin} /> : null}
      </Modal>
      <Modal
        title={infoSite ? `Connection · ${infoSite.domain}` : "Connection"}
        open={!!infoSite}
        onCancel={() => setInfoSite(null)}
        footer={<Button onClick={() => setInfoSite(null)}>Close</Button>}
      >
        {infoSite ? (
          <Space direction="vertical" size={8} style={{ width: "100%" }}>
            <div>
              <Typography.Text type="secondary">Website</Typography.Text>
              <div>
                <Typography.Text copyable>{infoSite.domain}</Typography.Text>
              </div>
            </div>
            <div>
              <Typography.Text type="secondary">Linux user</Typography.Text>
              <div>
                <Typography.Text copyable>{infoSite.username}</Typography.Text>
              </div>
            </div>
            <div>
              <Typography.Text type="secondary">Document root</Typography.Text>
              <div>
                <Typography.Text copyable>{infoSite.docRoot}</Typography.Text>
              </div>
            </div>
            <div>
              <Typography.Text type="secondary">Type</Typography.Text>
              <div>{kindLabel(infoSite.kind)}{infoSite.phpVersion && !APP_KINDS.has(infoSite.kind || "") && infoSite.kind !== "proxy" && infoSite.kind !== "nginx" ? ` ${infoSite.phpVersion}` : ""}</div>
            </div>
          </Space>
        ) : null}
      </Modal>

      <Modal
        title="New website"
        open={createOpen}
        onCancel={() => setCreateOpen(false)}
        onOk={() => form.submit()}
        confirmLoading={busy}
        destroyOnHidden
        className="site-create-mod"
        width={880}
        okText="Create vhost"
        okButtonProps={{ disabled: phps.length === 0 && !APP_KINDS.has(form.getFieldValue("kind")) && form.getFieldValue("kind") !== "proxy" && form.getFieldValue("kind") !== "nginx" }}
      >
        <Form form={form} layout="vertical" onFinish={create} requiredMark={false} style={{ marginTop: 8 }}>
          <Row gutter={[16, 0]}>
            <Col xs={24} md={12}>
              <Form.Item name="username" label="Account" rules={[{ required: true }]}>
                <Select
                  options={accounts.map((a) => ({ value: a.username, label: a.username }))}
                  onChange={() => {
                    const d = form.getFieldValue("domain");
                    if (d) form.setFieldsValue({ docRoot: defaultDoc(d) });
                  }}
                />
              </Form.Item>
              <Form.Item name="domain" label="Domain" rules={[{ required: true }]}>
                <Input
                  placeholder="site.test"
                  onChange={(e) => {
                    const d = e.target.value;
                    const cur = form.getFieldValue("docRoot") as string | undefined;
                    if (!cur || (cur.startsWith("domains/") && !cur.startsWith("/"))) form.setFieldsValue({ docRoot: defaultDoc(d) });
                  }}
                />
              </Form.Item>
              <Form.Item noStyle shouldUpdate>
                {() => {
                  const user = (form.getFieldValue("username") as string) || "";
                  return (
                    <Form.Item name="docRoot" label="Document root" extra={`Defaults to ${homePrefix(user)}. A path that starts with / uses another disk, such as /mnt/data/site/public_html.`}>
                      <DocRootInput user={user} />
                    </Form.Item>
                  );
                }}
              </Form.Item>
              <Form.Item name="aliases" label="Aliases" extra="www.site.test or *.site.test for every subdomain">
                <Select mode="tags" tokenSeparators={[",", " "]} placeholder="www.site.test, *.site.test" />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item name="kind" label="Type" initialValue="php">
                <Select
                  options={SITE_KINDS}
                  onChange={(v) => {
                    if (APP_KINDS.has(v) && !form.getFieldValue("appCmd")) {
                      form.setFieldsValue({ appCmd: defaultAppCmd(v) });
                    }
                  }}
                />
              </Form.Item>
              <Form.Item noStyle shouldUpdate>
                {() => {
                  const kind = form.getFieldValue("kind") as string;
                  if (kind === "nginx") {
                    return <Typography.Paragraph type="secondary">Nginx serves the document root itself. PHP and Apache are not used.</Typography.Paragraph>;
                  }
                  if (kind === "proxy") {
                    return (
                      <Form.Item name="proxyPass" label="Proxy URL" rules={[{ required: true }]} extra="Hostname or IP, such as https://doujinfast.com or http://127.0.0.1:3000/. Add the hostname in System tools → Hosts before saving. After you change that IP, use Rebuild configs.">
                        <Input placeholder="https://doujinfast.com" />
                      </Form.Item>
                    );
                  }
                  if (APP_KINDS.has(kind)) {
                    return (
                      <>
                        <Form.Item name="appCmd" label="Start command" extra="Runs as the Linux user. PORT is set automatically.">
                          <Input placeholder={defaultAppCmd(kind)} />
                        </Form.Item>
                        <Form.Item name="appPort" label="Port" extra="Leave empty to assign 30000+ automatically. nginx proxies to 127.0.0.1:port.">
                          <InputNumber min={1024} max={65535} style={{ width: "100%" }} placeholder="auto" />
                        </Form.Item>
                      </>
                    );
                  }
                  return (
                    <Form.Item name="phpVersion" label="PHP" rules={[{ required: true }]}>
                      <Select options={phpOptions()} />
                    </Form.Item>
                  );
                }}
              </Form.Item>
              <RewriteBlock form={form} />
            </Col>
          </Row>
          <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
            HTTPS is turned on with a local certificate. HTTP stays on HTTP until you turn on Redirect HTTP to HTTPS.
          </Typography.Paragraph>
        </Form>
      </Modal>

      {settingsOn && openSite ? (
        <SiteSettings
          site={openSite}
          section={settingsSection}
          busy={busy}
          phpVersions={phpOptions(openSite.phpVersion)}
          publicName={publicHostname(openSite.domain)}
          onClose={() => nav(`/sites/${openSite.id}`)}
          onSection={(section) => setSearch({ section }, { replace: true })}
          onPatch={patchSite}
          onIssueSSL={issueSSL}
          sslLog={sslLog}
          onLocalSSL={useLocalSSL}
          onDisableSSL={disableSSL}
          onCustomSSL={customSSL}
          onGit={() => setGitSite(openSite)}
          onLogs={() => setLogSite(openSite)}
          onSSH={() => nav(`/terminal?user=${encodeURIComponent(openSite.username)}`)}
          onLaravel={() => void openApp(openSite, "laravel")}
          onRename={async (domain) => {
            setBusy(true);
            try {
              await api.post(`/api/sites/${openSite.id}/rename`, { domain });
              message.success(`${siteLabel(openSite)} renamed to ${domain}`);
              await load();
            } catch (err) {
              message.error(err instanceof Error ? err.message : "Failed");
              throw err;
            } finally {
              setBusy(false);
            }
          }}
        />
      ) : settingsOn ? (
        <Button onClick={() => nav("/sites")}>Back</Button>
      ) : null}

      <Modal
        title={renameSite ? `Rename ${renameSite.domain}` : "Rename website"}
        open={!!renameSite}
        onCancel={() => setRenameSite(null)}
        onOk={() => renameForm.submit()}
        confirmLoading={busy}
        destroyOnHidden
        okText="Rename"
      >
        <Form form={renameForm} layout="vertical" onFinish={saveRename} requiredMark={false} style={{ marginTop: 8 }}>
          <Form.Item
            name="domain"
            label="New domain"
            extra={
              renameSite
                ? `Renames the folder domains/${renameSite.domain} to the new domain and moves the website files with it. Let's Encrypt must be issued again.`
                : undefined
            }
            rules={[{ required: true, message: "Domain required" }]}
          >
            <Input placeholder="site.test" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={moveSite ? `Move ${moveSite.domain}` : "Move website"}
        open={!!moveSite}
        onCancel={() => setMoveSite(null)}
        onOk={() => moveForm.submit()}
        confirmLoading={busy}
        destroyOnHidden
        okText="Move"
      >
        <Form form={moveForm} layout="vertical" onFinish={saveMove} requiredMark={false} style={{ marginTop: 8 }}>
          <Form.Item
            name="username"
            label="Account"
            extra={moveSite ? `Moves ${moveSite.domain} and its files from ${moveSite.username} to this account. Databases stay with ${moveSite.username}.` : undefined}
            rules={[{ required: true, message: "Account required" }]}
          >
            <Select
              showSearch
              optionFilterProp="label"
              options={accounts.filter((a) => a.username !== moveSite?.username).map((a) => ({ value: a.username, label: a.username }))}
              placeholder="Select an account"
            />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title={runtimeSite ? `${kindLabel(runtimeSite.kind)} · ${runtimeSite.domain}` : "App"}
        open={!!runtimeSite}
        onCancel={() => {
          setRuntimeSite(null);
          setRuntime(null);
        }}
        footer={
          <Space wrap>
            <Button loading={runtimeBusy} onClick={() => void runRuntime("start")}>
              Start
            </Button>
            <Button loading={runtimeBusy} onClick={() => void runRuntime("restart")}>
              Restart
            </Button>
            <Button loading={runtimeBusy} onClick={() => void runRuntime("stop")}>
              Stop
            </Button>
            <Button loading={runtimeBusy} onClick={() => void runRuntime("logs")}>
              Logs
            </Button>
            <Button onClick={() => setRuntimeSite(null)}>Close</Button>
          </Space>
        }
        width={720}
        destroyOnHidden
      >
        {runtimeSite ? (
          <Space direction="vertical" style={{ width: "100%" }} size={12}>
            <Space wrap>
              <Tag color={runtime?.active ? "success" : "default"}>{runtime?.status || (runtimeBusy ? "…" : "unknown")}</Tag>
              {runtimeSite.appPort ? <Tag>PORT {runtimeSite.appPort}</Tag> : null}
              <Typography.Text type="secondary">{runtime?.unit || runtimeSite.appCmd}</Typography.Text>
            </Space>
            <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
              Command: <code>{runtime?.cmd || runtimeSite.appCmd || defaultAppCmd(runtimeSite.kind || "")}</code>
              {runtimeSite.proxyPass ? (
                <>
                  {" "}
                  · nginx → <code>{runtimeSite.proxyPass}</code>
                </>
              ) : null}
            </Typography.Paragraph>
            {runtime?.message ? <Alert type="warning" showIcon message={runtime.message} /> : null}
            <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
              Starter files are created in the document root if it is empty. Install the runtime from Software (Node.js, Python, Go, Rust, or Docker).
            </Typography.Paragraph>
            <pre
              style={{
                margin: 0,
                maxHeight: 320,
                overflow: "auto",
                padding: 12,
                background: "#0f172a",
                color: "#e2e8f0",
                borderRadius: 8,
                fontSize: 12,
              }}
            >
              {runtime?.log || (runtimeBusy ? "Loading…" : "No log yet")}
            </pre>
          </Space>
        ) : null}
      </Modal>

      <Modal
        title={gitSite ? `Git deploy · ${gitSite.domain}` : "Git deploy"}
        open={!!gitSite}
        onCancel={() => setGitSite(null)}
        footer={<Button onClick={() => setGitSite(null)}>Close</Button>}
        width={760}
        destroyOnHidden
      >
        {gitSite ? <SiteGit siteId={gitSite.id} domain={gitSite.domain} username={gitSite.username} docRoot={gitSite.docRoot} /> : null}
      </Modal>

      <Modal
        title={composerSite ? `Composer · ${composerSite.domain}` : "Composer"}
        open={!!composerSite}
        onCancel={() => setComposerSite(null)}
        footer={<Button onClick={() => setComposerSite(null)}>Close</Button>}
        width={1040}
        destroyOnHidden
      >
        {composerSite ? (
          <SiteComposer
            site={composerSite}
            busy={busy}
            onSavePath={(path) => saveComposerRoot(composerSite, path)}
            onSSH={() => nav(`/terminal?user=${encodeURIComponent(composerSite.username)}`)}
            onLaravel={
              !APP_KINDS.has(composerSite.kind || "") && composerSite.kind !== "proxy" && composerSite.kind !== "nginx"
                ? () => {
                    const s = composerSite;
                    setComposerSite(null);
                    void openApp(s, "laravel");
                  }
                : undefined
            }
          />
        ) : null}
      </Modal>

      <Modal
        title={logSite ? `Logs · ${logSite.domain}` : "Logs"}
        open={!!logSite}
        onCancel={() => setLogSite(null)}
        footer={<Button onClick={() => setLogSite(null)}>Close</Button>}
        width={1240}
        destroyOnHidden
        styles={{ body: { paddingTop: 12 } }}
      >
        {logSite ? <SiteLogs siteId={logSite.id} domain={logSite.domain} /> : null}
      </Modal>

      <Modal
        className="goaccess-mod"
        title={stats ? `GoAccess · ${stats.domain}` : "GoAccess"}
        open={!!stats}
        onCancel={() => setStats(null)}
        footer={
          <Space>
            <Button loading={statsBusy} disabled={!stats} onClick={() => stats && loadStats(stats, true)}>
              Rebuild
            </Button>
            <Button onClick={() => setStats(null)}>Close</Button>
          </Space>
        }
        width="100vw"
        destroyOnHidden
        styles={{ body: { padding: 0, overflow: "hidden" } }}
      >
        <div className="goaccess-body">
          {statsErr ? <Alert type="error" showIcon message={statsErr} style={{ margin: 12 }} /> : null}
          {statsBusy && !statsSrc ? <Typography.Text type="secondary">Building report…</Typography.Text> : null}
          {statsSrc ? <iframe className="goaccess-frame" title="GoAccess" src={statsSrc} /> : null}
        </div>
      </Modal>

      <Modal
        title={appSite ? `${appKind === "laravel" ? "Laravel" : "WordPress"} · ${appSite.domain}` : "App"}
        open={!!appSite}
        onCancel={() => {
          setAppSite(null);
          setAppKind(null);
          setWpPassUser(null);
          setWpPassShown("");
        }}
        footer={
          <Button
            onClick={() => {
              setAppSite(null);
              setWpPassUser(null);
              setWpPassShown("");
            }}
          >
            Close
          </Button>
        }
        width={1040}
        destroyOnHidden
      >
        {appBusy && !app ? <Typography.Text type="secondary">Loading…</Typography.Text> : null}
        {app && appKind === "laravel" && appSite ? (
          <Space direction="vertical" size={16} style={{ width: "100%", marginBottom: app.kind === "laravel" ? 16 : 0 }}>
            <LaravelPath key={`${appSite.id}:${appSite.options?.laravelRoot || ""}`} site={appSite} using={app.kind === "laravel" ? app.appRoot : undefined} busy={appBusy} onSave={(path) => void saveLaravelPath(path)} />
            {app.kind !== "laravel" ? (
              <Alert type="info" showIcon message={app.message || "No artisan file in this directory. Choose the folder that contains artisan."} />
            ) : null}
          </Space>
        ) : null}
        {app && appKind === "wordpress" && app.kind !== "wordpress" ? (
          <Space direction="vertical" size={16} style={{ width: "100%" }}>
            <Alert type="info" showIcon message="No WordPress found. Fill the form to install core, create a database, and finish wp-admin in one step." />
            <Form
              form={wpForm}
              layout="vertical"
              initialValues={{ title: appSite?.domain, adminUser: randomWPLogin(), dbSuffix: "wp", url: appSite ? `http://${appSite.domain}` : "", prefix: randomWPPrefix() }}
              onFinish={async (v) => {
                if (!appSite) return;
                setAppBusy(true);
                try {
                  const out = await api.post<SiteApp>(`/api/sites/${appSite.id}/wordpress`, v);
                  setApp(out);
                  if (out.wordpress) {
                    setWpName(out.wordpress.name || "");
                    setWpUrl(out.wordpress.url || out.wordpress.home || "");
                    setWpPrefix(out.wordpress.prefix || "");
                  }
                  message.success("WordPress installed");
                } catch (err) {
                  message.error(err instanceof Error ? err.message : "Failed");
                } finally {
                  setAppBusy(false);
                }
              }}
            >
              <Form.Item name="title" label="Site title" rules={[{ required: true }]}>
                <Input />
              </Form.Item>
              <Form.Item name="url" label="Site URL">
                <Input />
              </Form.Item>
              <Form.Item label="Admin user" extra="Random username is used unless you change it. Avoid admin.">
                <Space.Compact style={{ width: "100%" }}>
                  <Form.Item name="adminUser" noStyle rules={[{ required: true, message: "Admin user required" }]}>
                    <Input />
                  </Form.Item>
                  <Button onClick={() => wpForm.setFieldValue("adminUser", randomWPLogin())}>Randomize</Button>
                </Space.Compact>
              </Form.Item>
              <Form.Item name="adminPass" label="Admin password" rules={[{ required: true, min: 8 }]}>
                <Input.Password />
              </Form.Item>
              <Form.Item name="adminEmail" label="Admin email">
                <Input />
              </Form.Item>
              <Form.Item name="dbSuffix" label="Database suffix" extra="Creates account_suffix and a matching DB user.">
                <Input />
              </Form.Item>
              <Form.Item label="Table prefix" extra="Random prefix is used unless you change it. Must start with a letter and end with _.">
                <Space.Compact style={{ width: "100%" }}>
                  <Form.Item name="prefix" noStyle rules={[{ required: true, message: "Prefix required" }]}>
                    <Input />
                  </Form.Item>
                  <Button onClick={() => wpForm.setFieldValue("prefix", randomWPPrefix())}>Randomize</Button>
                </Space.Compact>
              </Form.Item>
              <Button type="primary" htmlType="submit" loading={appBusy}>
                Install WordPress
              </Button>
            </Form>
          </Space>
        ) : null}
        {appSite && app && appKind === "laravel" && app.kind === "laravel" ? (
          <Tabs
            items={[
              {
                key: "app",
                label: "App",
                children: (
                  <Space direction="vertical" size={16} style={{ width: "100%" }}>
                    {app.laravel ? (
                      <LaravelQueues
                        laravel={app.laravel}
                        busy={appBusy}
                        onToggle={(on, rows) => void runApp(appSite, { action: "queue", queue: on, queues: rows })}
                        onApply={(rows) => void runApp(appSite, { action: "queue", queue: true, queues: rows })}
                        onScheduler={(on) => void runApp(appSite, { action: "scheduler", scheduler: on })}
                      />
                    ) : null}
                    {app.output ? (
                      <pre className="cmd-out">{app.output}</pre>
                    ) : null}
                  </Space>
                ),
              },
              {
                key: "artisan",
                label: "Artisan",
                children: (
                  <Space direction="vertical" size={12} style={{ width: "100%" }}>
                    <ArtisanRun
                      disabled={!app.laravel?.hasArtisan}
                      busy={appBusy}
                      commands={app.laravel?.artisanCmds || []}
                      onRun={(command) => void runApp(appSite, { action: "artisan", artisan: command })}
                    />
                    {app.output ? (
                      <pre className="cmd-out">{app.output}</pre>
                    ) : null}
                  </Space>
                ),
              },
              {
                key: "composer",
                label: (() => {
                  const n = (app.laravel?.composerPkgs || []).filter((p) => p.update).length;
                  return n ? `Composer (${n})` : "Composer";
                })(),
                children: (
                  <Space direction="vertical" size={12} style={{ width: "100%" }}>
                    <AppPackages
                      kind="composer"
                      disabled={!app.laravel?.hasComposer}
                      busy={appBusy}
                      packages={app.laravel?.composerPkgs || []}
                      onRun={(command) => void runApp(appSite, { action: "composer", composer: command })}
                      onSearch={(q) => searchPkgs("composer", q)}
                      onUpdate={(name) => void runApp(appSite, { action: "composer", composer: `update ${name}` })}
                    />
                    {app.output ? (
                      <pre className="cmd-out">{app.output}</pre>
                    ) : null}
                  </Space>
                ),
              },
              {
                key: "node",
                label: (() => {
                  const n = (app.laravel?.npmPkgs || []).filter((p) => p.update).length;
                  return n ? `Node (${n})` : "Node";
                })(),
                children: (
                  <Space direction="vertical" size={12} style={{ width: "100%" }}>
                    <AppPackages
                      kind="npm"
                      disabled={!app.laravel?.hasPackage}
                      busy={appBusy}
                      packages={app.laravel?.npmPkgs || []}
                      scripts={app.laravel?.npmScripts}
                      onRun={(command) => void runApp(appSite, { action: "npm", npm: command })}
                      onSearch={(q) => searchPkgs("npm", q)}
                      onUpdate={(name) => void runApp(appSite, { action: "npm", npm: `update ${name}` })}
                    />
                    {app.output ? (
                      <pre className="cmd-out">{app.output}</pre>
                    ) : null}
                  </Space>
                ),
              },
              {
                key: "env",
                label: ".env",
                children: (
                  <Space direction="vertical" size={12} style={{ width: "100%" }}>
                    <Input.TextArea
                      rows={16}
                      value={envText}
                      onChange={(e) => setEnvText(e.target.value)}
                      spellCheck={false}
                      style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" }}
                    />
                    <Button type="primary" loading={appBusy} onClick={() => void runApp(appSite, { action: "env-set", env: envText })}>
                      Save .env
                    </Button>
                  </Space>
                ),
              },
            ]}
          />
        ) : null}
        {appSite && app && appKind === "wordpress" && app.kind === "wordpress" ? (
          <Tabs
            items={[
              {
                key: "site",
                label: "Site",
                children: (
                  <Space direction="vertical" size={12} style={{ width: "100%" }}>
                    <Space style={{ width: "100%", justifyContent: "space-between" }} align="start">
                      <Typography.Text type="secondary">
                        WordPress {app.wordpress?.version} · {app.appRoot}
                        <br />
                        Site title, URL, plugins, and WP-CLI commands are cached for 1 hour.{wpUsersUpdated(app.wordpress?.cachedAt)}
                      </Typography.Text>
                      <Button loading={appBusy} onClick={() => void runApp(appSite, { action: "site-refresh" })}>
                        Refresh
                      </Button>
                    </Space>
                    <Space wrap align="center">
                      <Switch
                        checked={app.wordpress?.cron !== false}
                        loading={appBusy}
                        onChange={(on) => void runApp(appSite, { action: "cron", cron: on })}
                      />
                      <Typography.Text>Cron</Typography.Text>
                    </Space>
                    <Typography.Text type="secondary">
                      {app.wordpress?.cronSystem
                        ? "A system job runs WordPress tasks every minute. Page visits do not trigger cron."
                        : app.wordpress?.cron === false
                          ? "Scheduled tasks do not run."
                          : "WordPress runs cron when someone visits the site. Turn this off to stop scheduled tasks. Turn it back on to run them every minute from the system."}
                    </Typography.Text>
                    <Typography.Text>Site title</Typography.Text>
                    <Input value={wpName} onChange={(e) => setWpName(e.target.value)} />
                    <Typography.Text>Site URL</Typography.Text>
                    <Input value={wpUrl} onChange={(e) => setWpUrl(e.target.value)} placeholder="http://site.test:8080" />
                    <Button
                      type="primary"
                      loading={appBusy}
                      onClick={() => void runApp(appSite, { action: "settings", name: wpName, url: wpUrl })}
                    >
                      Save site settings
                    </Button>
                    <Typography.Text>Table prefix</Typography.Text>
                    <Typography.Text type="secondary">Current: {app.wordpress?.prefix || wpPrefix || "wp_"}</Typography.Text>
                    <Space.Compact style={{ width: "100%" }}>
                      <Input value={wpPrefix} onChange={(e) => setWpPrefix(e.target.value)} placeholder="wp_" />
                      <Button onClick={() => setWpPrefix(randomWPPrefix())}>Randomize</Button>
                      <Button
                        loading={appBusy}
                        disabled={!wpPrefix.trim()}
                        onClick={() => {
                          const next = wpPrefix.trim().endsWith("_") ? wpPrefix.trim() : `${wpPrefix.trim()}_`;
                          modal.confirm({
                            title: `Change table prefix to ${next}?`,
                            content: `Renames all ${app.wordpress?.prefix || "wp_"} tables and updates wp-config.php. Back up the database first.`,
                            okText: "Change prefix",
                            onOk: () => runApp(appSite, { action: "prefix", prefix: next }),
                          });
                        }}
                      >
                        Save prefix
                      </Button>
                    </Space.Compact>
                    {app.output ? (
                      <pre className="cmd-out">{app.output}</pre>
                    ) : null}
                  </Space>
                ),
              },
              {
                key: "wpcli",
                label: "WP-CLI",
                children: (
                  <Space direction="vertical" size={12} style={{ width: "100%" }}>
                    <ArtisanRun
                      kind="wp"
                      busy={appBusy}
                      commands={app.wordpress?.wpCmds || []}
                      onRun={(command) => void runApp(appSite, { action: "wpcli", wpcli: command })}
                    />
                    {app.output ? (
                      <pre className="cmd-out">{app.output}</pre>
                    ) : null}
                  </Space>
                ),
              },
              {
                key: "users",
                label: "Users",
                children: (
                  <Space direction="vertical" size={12} style={{ width: "100%" }}>
                    <Space style={{ width: "100%", justifyContent: "space-between" }} align="start">
                      <Typography.Text type="secondary">
                        Administrator and editor only. Cached for 1 hour.{wpUsersUpdated(app.wordpress?.usersAt)}
                      </Typography.Text>
                      <Button loading={appBusy} onClick={() => void runApp(appSite, { action: "users-refresh" })}>
                        Refresh
                      </Button>
                    </Space>
                  <Table
                    rowKey="id"
                    size="small"
                    pagination={{ pageSize: 20, hideOnSinglePage: true }}
                    locale={{ emptyText: "No administrator or editor users" }}
                    dataSource={wpStaffUsers(app.wordpress?.users)}
                    columns={[
                      { title: "Login", dataIndex: "login" },
                      { title: "Name", dataIndex: "name" },
                      { title: "Email", dataIndex: "email" },
                      { title: "Roles", dataIndex: "roles" },
                      {
                        title: "",
                        width: 340,
                        render: (_, u) => (
                          <Space wrap>
                            <Button size="small" loading={appBusy} onClick={() => void runApp(appSite, { action: "login", userId: u.id })}>
                              Login as
                            </Button>
                            <Button
                              size="small"
                              loading={appBusy}
                              onClick={() => {
                                setWpPassShown("");
                                wpPassForm.resetFields();
                                setWpPassUser(u);
                              }}
                            >
                              Reset password
                            </Button>
                            <Button
                              size="small"
                              loading={appBusy}
                              onClick={() => {
                                const next = randomWPLogin();
                                modal.confirm({
                                  title: `Rename ${u.login} to ${next}?`,
                                  content: "Existing wp-admin logins must use the new username. Password is unchanged.",
                                  okText: "Rename",
                                  onOk: () => runApp(appSite, { action: "rename-user", userId: u.id, login: next }),
                                });
                              }}
                            >
                              {u.login.toLowerCase() === "admin" ? "Randomize admin" : "Randomize login"}
                            </Button>
                          </Space>
                        ),
                      },
                    ]}
                  />
                  </Space>
                ),
              },
              {
                key: "plugins",
                label: "Plugins",
                children: (
                  <Space direction="vertical" size={12} style={{ width: "100%" }}>
                    <Space style={{ width: "100%", justifyContent: "space-between" }}>
                      <Typography.Text type="secondary">Cached with the website for 1 hour.{wpUsersUpdated(app.wordpress?.cachedAt)}</Typography.Text>
                      <Button loading={appBusy} onClick={() => void runApp(appSite, { action: "site-refresh" })}>
                        Refresh
                      </Button>
                    </Space>
                  <Table
                    rowKey="name"
                    size="small"
                    pagination={false}
                    dataSource={app.wordpress?.plugins || []}
                    columns={[
                      { title: "Plugin", render: (_, p) => p.title || p.name },
                      { title: "Version", dataIndex: "version", width: 90 },
                      {
                        title: "Status",
                        width: 110,
                        render: (_, p) => <Tag color={p.status === "active" ? "success" : "default"}>{p.status}</Tag>,
                      },
                      {
                        title: "",
                        width: 210,
                        render: (_, p) => (
                          <Space>
                            {p.status === "active" ? (
                              <Button size="small" loading={appBusy} onClick={() => void runApp(appSite, { action: "plugin-off", plugin: p.name })}>
                                Disable
                              </Button>
                            ) : (
                              <Button size="small" loading={appBusy} onClick={() => void runApp(appSite, { action: "plugin-on", plugin: p.name })}>
                                Enable
                              </Button>
                            )}
                            <Button
                              size="small"
                              danger
                              loading={appBusy}
                              onClick={() =>
                                modal.confirm({
                                  title: `Uninstall ${p.title || p.name}?`,
                                  okText: "Uninstall",
                                  okButtonProps: { danger: true },
                                  onOk: () => runApp(appSite, { action: "plugin-uninstall", plugin: p.name }),
                                })
                              }
                            >
                              Uninstall
                            </Button>
                          </Space>
                        ),
                      },
                    ]}
                  />
                  </Space>
                ),
              },
              {
                key: "updates",
                label: "Updates",
                children: (
                  <Space direction="vertical" size={12} style={{ width: "100%" }}>
                    <Space wrap>
                      <Button loading={appBusy} onClick={() => void runApp(appSite, { action: "updates" })}>
                        Check updates
                      </Button>
                      <Button loading={appBusy} onClick={() => void runApp(appSite, { action: "update-core" })}>
                        Update core
                      </Button>
                      <Button loading={appBusy} onClick={() => void runApp(appSite, { action: "update-plugins" })}>
                        Update plugins
                      </Button>
                    </Space>
                    {app.wordpress?.updates ? (
                      <>
                        <Typography.Text>Core: {app.wordpress.updates.core || "up to date"}</Typography.Text>
                        {(app.wordpress.updates.plugins || []).map((p) => (
                          <div key={p.name}>
                            {p.title || p.name} {p.version} → {p.update}
                          </div>
                        ))}
                        {(app.wordpress.updates.themes || []).map((t) => (
                          <div key={t}>Theme {t}</div>
                        ))}
                      </>
                    ) : (
                      <Typography.Text type="secondary">Click Check updates.</Typography.Text>
                    )}
                    {app.output ? (
                      <pre className="cmd-out">{app.output}</pre>
                    ) : null}
                  </Space>
                ),
              },
              {
                key: "security",
                label: "Security",
                children: (
                  <Space direction="vertical" size={12} style={{ width: "100%" }}>
                    <Space wrap align="center">
                      <Switch
                        checked={!!app.wordpress?.xmlrpcBlocked}
                        loading={appBusy}
                        onChange={(on) => void runApp(appSite, { action: "xmlrpc", xmlrpc: on })}
                      />
                      <Typography.Text>Block xmlrpc.php</Typography.Text>
                    </Space>
                    <Typography.Text type="secondary">Stops XML-RPC brute force and the WordPress mobile app endpoint.</Typography.Text>
                    <Space wrap align="center">
                      <Switch
                        checked={!!app.wordpress?.pingbacksOff}
                        loading={appBusy}
                        onChange={(on) => void runApp(appSite, { action: "pingbacks", pingbacks: on })}
                      />
                      <Typography.Text>Block pingbacks</Typography.Text>
                    </Space>
                    <Typography.Text type="secondary">Closes pingbacks/trackbacks on posts and removes the X-Pingback header.</Typography.Text>
                    <Space wrap align="center">
                      <Switch
                        checked={!!app.wordpress?.uploadsPhpBlocked}
                        loading={appBusy}
                        onChange={(on) => void runApp(appSite, { action: "uploads-php", uploadsPhp: on })}
                      />
                      <Typography.Text>Block PHP in uploads folder</Typography.Text>
                    </Space>
                    <Typography.Text type="secondary">
                      Returns 403 for PHP under wp-content/uploads and rejects PHP file uploads in WordPress.
                    </Typography.Text>
                    <Button loading={appBusy} onClick={() => void runApp(appSite, { action: "security" })}>
                      Analyze
                    </Button>
                    <Table
                      rowKey="id"
                      size="small"
                      pagination={false}
                      dataSource={app.wordpress?.security || []}
                      columns={[
                        {
                          title: "Level",
                          width: 90,
                          render: (_, i) => (
                            <Tag color={i.level === "ok" ? "success" : i.level === "warn" ? "warning" : "default"}>{i.level}</Tag>
                          ),
                        },
                        { title: "Issue", dataIndex: "title" },
                        { title: "Detail", dataIndex: "detail" },
                      ]}
                    />
                  </Space>
                ),
              },
            ]}
          />
        ) : null}
      </Modal>

      <Modal
        title="WordPress login as"
        open={loginUrls.length > 0}
        onCancel={() => setLoginUrls([])}
        footer={<Button onClick={() => setLoginUrls([])}>Close</Button>}
      >
        <Typography.Paragraph>The link works once and expires in 2 minutes. Use the port that matches how you open the site.</Typography.Paragraph>
        <Space direction="vertical">
          {loginUrls.map((u) => (
            <Typography.Link key={u} href={u} target="_blank" rel="noreferrer">
              {u}
            </Typography.Link>
          ))}
        </Space>
      </Modal>

      <Modal
        title={wpPassUser ? `Reset password · ${wpPassUser.login}` : "Reset password"}
        open={!!wpPassUser}
        onCancel={() => {
          setWpPassUser(null);
          setWpPassShown("");
        }}
        onOk={() => (wpPassShown ? setWpPassUser(null) : wpPassForm.submit())}
        confirmLoading={appBusy}
        destroyOnHidden
        okText={wpPassShown ? "Done" : "Reset password"}
      >
        <Form form={wpPassForm} layout="vertical" onFinish={resetWPUserPassword} requiredMark={false} style={{ marginTop: 8 }}>
          <Alert
            type="info"
            showIcon
            style={{ marginBottom: 12 }}
            message="This replaces the WordPress login password and signs that user out. WordPress does not email the new password."
          />
          {wpPassShown ? (
            <>
              <Typography.Text type="secondary">New password</Typography.Text>
              <Typography.Paragraph copyable style={{ marginBottom: 0 }}>
                {wpPassShown}
              </Typography.Paragraph>
            </>
          ) : (
            <>
              <Form.Item name="password" label="New password" rules={[{ required: true, min: 8, message: "Use at least 8 characters" }]}>
                <Input.Password autoComplete="new-password" />
              </Form.Item>
              <Button icon={<ReloadOutlined />} onClick={() => void randomWPPassword()}>
                Random password
              </Button>
            </>
          )}
        </Form>
      </Modal>
    </div>
  );
}
