import { useEffect, useRef, useState, type ReactNode } from "react";
import { DesktopOutlined, MoonOutlined, SunOutlined } from "@ant-design/icons";
import { Alert, App, Button, Card, ColorPicker, Form, Select, Space, Switch, Tag, Typography } from "antd";
import { LanguageSettings } from "@/components/LanguageSettings";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { setPanelTimezone } from "@/lib/panelTime";
import { useBrand } from "@/components/ThemeProvider";
import { PageSkeleton } from "@/components/PageSkeleton";
import { THEME_COLORS, type Brand, type ThemeColor, type ThemeStyle } from "@/lib/theme";

type PanelCert = {
  ip: string;
  email: string;
  issuer: string;
  notAfter: string;
  coversIp: boolean;
  letsEncrypt: boolean;
  message?: string;
};

type Sys = {
  time: string;
  timezone: string;
  ntp: boolean;
  timezones?: string[];
};

function timezoneOptions(st: Sys | null) {
  const extra = ["UTC", "Etc/UTC", "Asia/Bangkok", "Asia/Jakarta", "Asia/Ho_Chi_Minh", "Asia/Singapore"];
  const list = [...(st?.timezones || []), st?.timezone || "", ...extra].filter(Boolean);
  return [...new Set(list)].map((z) => ({ value: z, label: z }));
}

function StyleCard({
  active,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  icon: ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button type="button" className={`settings-choice${active ? " is-active" : ""}`} onClick={onClick}>
      <span className="settings-choice-icon">{icon}</span>
      <span>{label}</span>
    </button>
  );
}

export function Settings() {
  const { message } = App.useApp();
  const { brand, setBrand } = useBrand();
  const { t } = useI18n();
  const [sys, setSys] = useState<Sys | null>(null);
  const [cert, setCert] = useState<PanelCert | null>(null);
  const [certError, setCertError] = useState("");
  const [busy, setBusy] = useState("");
  const [tzForm] = Form.useForm();
  const logoInput = useRef<HTMLInputElement>(null);
  const favInput = useRef<HTMLInputElement>(null);
  const [ready, setReady] = useState(false);

  async function loadSys() {
    const data = await api.get<Sys>("/api/sysops");
    setSys(data);
    tzForm.setFieldsValue({ timezone: data.timezone, ntp: data.ntp });
  }

  async function loadCert() {
    try {
      setCert(await api.get<PanelCert>("/api/settings/certificate"));
      setCertError("");
    } catch (err) {
      setCertError(err instanceof Error ? err.message : t("settings.failed"));
    }
  }

  useEffect(() => {
    Promise.all([loadSys(), loadCert()])
      .catch((e) => message.error(e.message))
      .finally(() => setReady(true));
  }, []);

  async function issueCert() {
    setBusy("cert");
    try {
      const saved = await api.post<PanelCert>("/api/settings/certificate", {});
      setCert(saved);
      setCertError("");
      message.success(saved.message || t("settings.cert.issued"));
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("settings.failed"));
    } finally {
      setBusy("");
    }
  }

  async function saveTheme(next: Brand) {
    setBrand(next);
    setBusy("theme");
    try {
      const saved = await api.put<Brand>("/api/settings/panel", {
        themeStyle: next.themeStyle,
        themeColor: next.themeColor,
        themeCustom: next.themeCustom || "",
      });
      setBrand({ ...next, ...saved });
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("settings.failed"));
    } finally {
      setBusy("");
    }
  }

  async function saveTimezone(values: { timezone: string; ntp: boolean }) {
    setBusy("tz");
    try {
      const data = await api.post<Sys>("/api/sysops", { action: "timezone", timezone: values.timezone, ntp: !!values.ntp });
      setSys(data);
      tzForm.setFieldsValue({ timezone: data.timezone, ntp: data.ntp });
      setPanelTimezone(data.timezone);
      message.success(t("settings.timezone.saved", { zone: data.timezone, time: data.time }));
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("settings.failed"));
    } finally {
      setBusy("");
    }
  }

  async function upload(kind: "logo" | "favicon", file: File) {
    setBusy(kind);
    try {
      const saved = await api.upload<Brand>(`/api/settings/brand/${kind}`, file);
      setBrand({ ...brand, ...saved });
      message.success(kind === "logo" ? t("settings.logo.updated") : t("settings.favicon.updated"));
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("settings.failed"));
    } finally {
      setBusy("");
    }
  }

  async function resetBrand(kind: "logo" | "favicon") {
    setBusy(kind);
    try {
      const saved = await api.delete<Brand>(`/api/settings/brand/${kind}`);
      setBrand({ ...brand, ...saved });
      message.success(t("settings.resetDone"));
    } catch (err) {
      message.error(err instanceof Error ? err.message : t("settings.failed"));
    } finally {
      setBusy("");
    }
  }

  if (!ready) return <PageSkeleton cards={2} rows={6} />;

  return (
    <div className="cp-page">
      <Typography.Title level={3} style={{ margin: 0 }}>
        {t("settings.title")}
      </Typography.Title>

      <Card title={t("settings.cert")}>
        <Typography.Paragraph type="secondary" style={{ marginTop: 0 }}>
          {t("settings.cert.help")}
        </Typography.Paragraph>
        {certError ? <Alert type="error" showIcon message={certError} style={{ marginBottom: 16 }} /> : null}
        <Space direction="vertical" size={8}>
          <div>
            {t("settings.cert.ip")}: {cert?.ip || "—"}
            {cert?.letsEncrypt && cert.coversIp ? (
              <Tag color="success" style={{ marginLeft: 8 }}>
                {t("settings.cert.trusted")}
              </Tag>
            ) : (
              <Tag style={{ marginLeft: 8 }}>{t("settings.cert.untrusted")}</Tag>
            )}
          </div>
          <div>{t("settings.cert.email")}: {cert?.email || "ssl@siroc.dev"}</div>
          <div>{t("settings.cert.issuer")}: {cert?.issuer || "—"}</div>
          <div>{t("settings.cert.expires")}: {cert?.notAfter ? new Date(cert.notAfter).toLocaleString() : "—"}</div>
          <Button type="primary" onClick={() => void issueCert()} loading={busy === "cert"}>
            {cert?.letsEncrypt && cert.coversIp ? t("settings.cert.renew") : t("settings.cert.issue")}
          </Button>
        </Space>
      </Card>

      <Card title={t("settings.timezone")}>
        <Typography.Paragraph type="secondary" style={{ marginTop: 0 }}>
          {t("settings.timezone.help", { time: sys?.time || "—" })}
        </Typography.Paragraph>
        <Form form={tzForm} layout="inline" onFinish={saveTimezone}>
          <Form.Item name="timezone" label={t("settings.timezone.label")}>
            <Select
              showSearch
              optionFilterProp="label"
              placeholder={t("settings.timezone.search")}
              style={{ minWidth: 280 }}
              options={timezoneOptions(sys)}
            />
          </Form.Item>
          <Form.Item name="ntp" label={t("settings.ntp")} valuePropName="checked">
            <Switch />
          </Form.Item>
          <Button type="primary" htmlType="submit" loading={busy === "tz"}>
            {t("settings.save")}
          </Button>
        </Form>
      </Card>

      <Card title={t("settings.theme")}>
        <div className="settings-row">
          <div className="settings-label">
            <div className="settings-label-title">{t("settings.theme.style")}</div>
          </div>
          <div>
            <Space size={12}>
              <StyleCard
                active={brand.themeStyle === "auto"}
                icon={<DesktopOutlined />}
                label={t("settings.theme.auto")}
                onClick={() => saveTheme({ ...brand, themeStyle: "auto" as ThemeStyle })}
              />
              <StyleCard
                active={brand.themeStyle === "light"}
                icon={<SunOutlined />}
                label={t("settings.theme.light")}
                onClick={() => saveTheme({ ...brand, themeStyle: "light" })}
              />
              <StyleCard
                active={brand.themeStyle === "dark"}
                icon={<MoonOutlined />}
                label={t("settings.theme.dark")}
                onClick={() => saveTheme({ ...brand, themeStyle: "dark" })}
              />
            </Space>
            <div className="settings-help">{t("settings.theme.styleHelp")}</div>
          </div>
        </div>

        <div className="settings-row">
          <div className="settings-label">
            <div className="settings-label-title">{t("settings.theme.color")}</div>
          </div>
          <div>
            <Space size={12} wrap>
              {THEME_COLORS.map((c) => {
                const active = brand.themeColor === c.id;
                const swatch = c.id === "custom" ? brand.themeCustom || c.primary : c.primary;
                return (
                  <button
                    key={c.id}
                    type="button"
                    className={`settings-choice${active ? " is-active" : ""}`}
                    onClick={() =>
                      saveTheme({
                        ...brand,
                        themeColor: c.id,
                        themeCustom: c.id === "custom" ? brand.themeCustom || "#4f46e5" : brand.themeCustom,
                      })
                    }
                  >
                    <span className="settings-swatch" style={{ background: swatch }} />
                    <span>{t(`theme.color.${c.id}`)}</span>
                  </button>
                );
              })}
            </Space>
            <div className="settings-help">{t("settings.theme.colorHelp")}</div>
            <Space style={{ marginTop: 12 }} wrap>
              {brand.themeColor === "custom" ? (
                <ColorPicker
                  value={brand.themeCustom || "#4f46e5"}
                  disabled={busy === "theme"}
                  onChangeComplete={(color) => saveTheme({ ...brand, themeColor: "custom" as ThemeColor, themeCustom: color.toHexString() })}
                />
              ) : null}
              <Button
                onClick={() => saveTheme({ ...brand, themeColor: "default", themeCustom: "" })}
                loading={busy === "theme"}
              >
                {t("settings.theme.restore")}
              </Button>
            </Space>
          </div>
        </div>
      </Card>

      <Card title={t("settings.logoCard")}>
        <div className="settings-row">
          <div className="settings-label">
            <div className="settings-label-title">{t("settings.logo")}</div>
          </div>
          <div>
            <div className="settings-preview">{brand.hasLogo && brand.logoUrl ? <img src={brand.logoUrl} alt={t("settings.logo")} /> : <span>S</span>}</div>
            <div className="settings-help">{t("settings.logo.help")}</div>
            <Space style={{ marginTop: 12 }}>
              <input
                ref={logoInput}
                type="file"
                accept=".png,.jpg,.jpeg,.svg,.webp,.gif,image/*"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) upload("logo", file);
                }}
              />
              <Button onClick={() => logoInput.current?.click()} loading={busy === "logo"}>
                {t("settings.logo.upload")}
              </Button>
              <Button onClick={() => resetBrand("logo")} disabled={!brand.hasLogo} loading={busy === "logo"}>
                {t("settings.reset")}
              </Button>
            </Space>
          </div>
        </div>

        <div className="settings-row" style={{ borderBottom: 0, paddingBottom: 0 }}>
          <div className="settings-label">
            <div className="settings-label-title">{t("settings.favicon")}</div>
          </div>
          <div>
            <div className="settings-preview settings-preview-sm">
              {brand.hasFavicon && brand.faviconUrl ? <img src={brand.faviconUrl} alt={t("settings.favicon")} /> : <span>aa</span>}
            </div>
            <div className="settings-help">{t("settings.favicon.help")}</div>
            <Space style={{ marginTop: 12 }}>
              <input
                ref={favInput}
                type="file"
                accept=".ico,.png,.svg,.jpg,.jpeg,.webp,image/*"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) upload("favicon", file);
                }}
              />
              <Button onClick={() => favInput.current?.click()} loading={busy === "favicon"}>
                {t("settings.favicon.upload")}
              </Button>
              <Button onClick={() => resetBrand("favicon")} disabled={!brand.hasFavicon} loading={busy === "favicon"}>
                {t("settings.reset")}
              </Button>
            </Space>
          </div>
        </div>
      </Card>

      <LanguageSettings />
    </div>
  );
}
