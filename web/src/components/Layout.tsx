import { useEffect, useMemo, useState } from "react";
import { Link, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Alert, App, Badge, Button, Flex, Form, Input, Layout as AntLayout, Menu, Modal } from "antd";
import { api } from "@/lib/api";
import { elapsed, jobLabel, type InstallQueue } from "@/lib/jobs";
import { canUsePath, spaClick } from "@/lib/nav";
import { LanguageSwitch } from "@/components/LanguageSwitch";
import { Mark } from "@/components/Mark";
import { StackPrompt } from "@/components/StackPrompt";
import { useBrand } from "@/components/ThemeProvider";
import { useI18n } from "@/lib/i18n";

const { Sider, Content, Header } = AntLayout;

const items = [
  { key: "/", labelKey: "nav.dashboard", blurbKey: "nav.dashboard.blurb" },
  { key: "/accounts", labelKey: "nav.accounts", blurbKey: "nav.accounts.blurb" },
  { key: "/sites", labelKey: "nav.sites", blurbKey: "nav.sites.blurb" },
  { key: "/php", labelKey: "nav.php", blurbKey: "nav.php.blurb" },
  { key: "/files", labelKey: "nav.files", blurbKey: "nav.files.blurb" },
  { key: "/terminal", labelKey: "nav.terminal", blurbKey: "nav.terminal.blurb" },
  { key: "/software", labelKey: "nav.software", blurbKey: "nav.software.blurb" },
  { key: "/supervisor", labelKey: "nav.supervisor", blurbKey: "nav.supervisor.blurb" },
  { key: "/security", labelKey: "nav.security", blurbKey: "nav.security.blurb" },
  { key: "/logs", labelKey: "nav.logs", blurbKey: "nav.logs.blurb" },
  { key: "/databases", labelKey: "nav.databases", blurbKey: "nav.databases.blurb" },
  { key: "/backup", labelKey: "nav.backup", blurbKey: "nav.backup.blurb" },
  { key: "/migrate", labelKey: "nav.migrate", blurbKey: "nav.migrate.blurb" },
  { key: "/tools", labelKey: "nav.tools", blurbKey: "nav.tools.blurb" },
  { key: "/os", labelKey: "nav.os", blurbKey: "nav.os.blurb" },
  { key: "/settings", labelKey: "nav.settings", blurbKey: "nav.settings.blurb" },
  { key: "/monitoring", labelKey: "nav.monitoring", blurbKey: "nav.monitoring.blurb" },
  { key: "/apache", labelKey: "nav.status", blurbKey: "nav.status.blurb" },
];

export function Layout({
  user,
  admin,
  version,
  stackPrompt,
  onStackDone,
}: {
  user: string;
  admin?: boolean;
  version?: string;
  stackPrompt?: boolean;
  onStackDone?: () => void;
}) {
  const nav = useNavigate();
  const loc = useLocation();
  const { message } = App.useApp();
  const { brand } = useBrand();
  const { t } = useI18n();
  const navItems = items.map((item, index) => ({ ...item, index, label: t(item.labelKey), blurb: t(item.blurbKey) }));
  const [queue, setQueue] = useState<InstallQueue | null>(null);
  const [tick, setTick] = useState(0);
  const [collapsed, setCollapsed] = useState(false);
  const [passOpen, setPassOpen] = useState(false);
  const [passBusy, setPassBusy] = useState(false);
  const [passForm] = Form.useForm();

  useEffect(() => {
    if (!admin) return;
    let stop = false;
    async function poll() {
      try {
        const data = await api.get<InstallQueue>("/api/software/jobs");
        if (!stop) setQueue(data);
      } catch {
        if (!stop) setQueue(null);
      }
    }
    poll();
    const t = setInterval(poll, 2000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [admin]);

  useEffect(() => {
    if (!queue?.current) return;
    const t = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [queue?.current?.id]);

  async function logout() {
    await api.post("/api/logout");
    nav("/login");
  }

  async function changePassword(values: { current: string; next: string }) {
    setPassBusy(true);
    try {
      await api.post("/api/me/password", values);
      message.success(t("shell.passwordUpdated"));
      setPassOpen(false);
      passForm.resetFields();
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("shell.failed"));
    } finally {
      setPassBusy(false);
    }
  }

  const current = queue?.current;
  const waiting = queue?.queue?.length || 0;
  const installing = !!current || waiting > 0;
  const selected = useMemo(() => {
    const status = ["/apache", "/nginx", "/php-fpm", "/mysql", "/mariadb", "/redis"];
    if (status.includes(loc.pathname)) return ["/apache"];
    if (loc.pathname === "/scan-logs" || loc.pathname === "/logs") return ["/logs"];
    if (loc.pathname.startsWith("/sites")) return ["/sites"];
    return [loc.pathname === "/" ? "/" : loc.pathname];
  }, [loc.pathname]);

  const page = navItems.find((i) => selected[0] === i.key) || { label: loc.pathname.slice(1) || t("nav.dashboard"), blurb: "" };
  const menuItems = navItems
    .filter((i) => canUsePath(admin, i.key))
    .map((i) => {
      const n = String(i.index + 1).padStart(2, "0");
      const text =
        i.key === "/software" && installing ? (
          <Badge count={queue?.active || 0} size="small" offset={[8, 0]}>
            {i.label}
          </Badge>
        ) : (
          i.label
        );
      return {
        key: i.key,
        icon: <span className="siroc-nav-no">{n}</span>,
        label: (
          <Link to={i.key} className="cp-nav-link">
            {text}
          </Link>
        ),
      };
    });

  return (
    <AntLayout className="siroc-shell" style={{ minHeight: "100vh" }}>
      <Sider
        collapsible
        collapsed={collapsed}
        onCollapse={setCollapsed}
        breakpoint="lg"
        collapsedWidth={72}
        width={232}
        theme="dark"
      >
        <div className={collapsed ? "siroc-brand is-collapsed" : "siroc-brand"}>
          {brand.hasLogo && brand.logoUrl ? (
            <img src={brand.logoUrl} alt="" className="brand-logo" />
          ) : (
            <Mark size={collapsed ? 28 : 36} />
          )}
          {collapsed ? null : (
            <div>
              <small>{t("shell.brand")}</small>
              <strong>Siroc</strong>
              {version ? <em>v{version}</em> : null}
            </div>
          )}
        </div>
        <Menu
          theme="dark"
          mode="inline"
          selectedKeys={selected}
          items={menuItems}
          onClick={({ key, domEvent }) => {
            spaClick(String(key), nav)(domEvent);
          }}
        />
      </Sider>
      <AntLayout>
        <Header className="cp-header" style={{ padding: "0 28px", height: 58, lineHeight: "normal" }}>
          <Flex align="center" justify="space-between" style={{ height: "100%" }}>
            <div className="siroc-head-copy">
              <h1>{page.label}</h1>
              <p>{page.blurb}</p>
            </div>
            <Flex align="center" gap={8} className="siroc-who">
              <span>{user}</span>
              <Button
                className="siroc-ghost"
                onClick={() => {
                  localStorage.setItem("siroc.ui", "beta");
                  window.location.reload();
                }}
              >
                {t("shell.beta")}
              </Button>
              <Button className="siroc-ghost" onClick={() => setPassOpen(true)}>
                {t("shell.password")}
              </Button>
              <Button className="siroc-ghost" onClick={logout}>
                {t("shell.logout")}
              </Button>
              <LanguageSwitch />
            </Flex>
          </Flex>
        </Header>
        {installing ? (
          <Alert
            type="warning"
            showIcon
            banner
            message={
              current
                ? `${t("shell.installing", { name: jobLabel(current) })}${elapsed(current.startedAt) ? ` · ${elapsed(current.startedAt)}` : ""}`
                : t("shell.installStarting")
            }
            description={
              <Link to="/software">{waiting ? t("shell.installWaiting", { count: waiting }) : t("shell.installProgress")}</Link>
            }
            style={{ cursor: "pointer" }}
            action={<span style={{ display: "none" }}>{tick}</span>}
          />
        ) : null}
        <Content className="siroc-stage" key={loc.pathname} style={{ padding: "26px 28px 48px" }}>
          <Outlet context={{ user, admin }} />
        </Content>
      </AntLayout>
      <Modal
        title={t("shell.changePassword")}
        open={passOpen}
        onCancel={() => {
          setPassOpen(false);
          passForm.resetFields();
        }}
        onOk={() => passForm.submit()}
        confirmLoading={passBusy}
        destroyOnHidden
        okText={t("shell.updatePassword")}
        cancelText={t("shell.cancel")}
      >
        <Form form={passForm} layout="vertical" onFinish={changePassword} requiredMark={false} style={{ marginTop: 8 }}>
          <Form.Item name="current" label={t("shell.currentPassword")} rules={[{ required: true }]}>
            <Input.Password autoComplete="current-password" />
          </Form.Item>
          <Form.Item name="next" label={t("shell.newPassword")} rules={[{ required: true, min: 8 }]}>
            <Input.Password autoComplete="new-password" />
          </Form.Item>
        </Form>
      </Modal>
      <StackPrompt open={!!stackPrompt} onDone={() => onStackDone?.()} />
    </AntLayout>
  );
}
