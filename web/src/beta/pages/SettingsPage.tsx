import { useEffect, useMemo, useRef, useState } from "react";
import { Monitor, Moon, RotateCcw, Sun, Upload } from "lucide-react";

import { LanguageSettings } from "@/beta/components/LanguageSettings";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { setPanelTimezone } from "@/lib/panelTime";
import {
  THEME_COLORS,
  type Brand,
  type ThemeColor,
  type ThemeStyle,
} from "@/lib/theme";
import { Button } from "@/beta/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/beta/components/ui/card";
import { Label } from "@/beta/components/ui/label";
import { NativeSelect } from "@/beta/components/ui/native-select";
import { Separator } from "@/beta/components/ui/separator";
import { Skeleton } from "@/beta/components/ui/skeleton";
import { Switch } from "@/beta/components/ui/switch";

type Sys = {
  time: string;
  timezone: string;
  ntp: boolean;
  timezones?: string[];
};

const DEFAULT_BRAND: Brand = {
  themeStyle: "dark",
  themeColor: "default",
};

function errMsg(e: unknown, fallback: string) {
  return e instanceof Error ? e.message : fallback;
}

function timezoneOptions(st: Sys | null) {
  const extra = ["UTC", "Etc/UTC", "Asia/Bangkok", "Asia/Jakarta", "Asia/Ho_Chi_Minh", "Asia/Singapore"];
  const list = [...(st?.timezones || []), st?.timezone || "", ...extra].filter(Boolean);
  return [...new Set(list)];
}

const STYLES: { id: ThemeStyle; labelKey: string; icon: typeof Monitor }[] = [
  { id: "auto", labelKey: "settings.theme.auto", icon: Monitor },
  { id: "light", labelKey: "settings.theme.light", icon: Sun },
  { id: "dark", labelKey: "settings.theme.dark", icon: Moon },
];

export function SettingsPage() {
  const [sys, setSys] = useState<Sys | null>(null);
  const [brand, setBrand] = useState<Brand | null>(null);
  const [tz, setTz] = useState("");
  const [ntp, setNtp] = useState(false);
  const [busy, setBusy] = useState("");
  const [status, setStatus] = useState("");
  const [err, setErr] = useState("");
  const { t } = useI18n();

  const logoInput = useRef<HTMLInputElement>(null);
  const favInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let stop = false;
    void Promise.all([
      api.get<Sys>("/api/sysops"),
      api.get<Brand>("/api/brand").catch(() => DEFAULT_BRAND),
    ])
      .then(([s, b]) => {
        if (stop) return;
        setSys(s);
        setTz(s.timezone);
        setNtp(s.ntp);
        setBrand({ ...DEFAULT_BRAND, ...b });
      })
      .catch((e) => !stop && setErr(errMsg(e, t("settings.requestFailed"))));
    return () => {
      stop = true;
    };
  }, []);

  function flash(msg: string) {
    setStatus(msg);
    setErr("");
    window.setTimeout(() => setStatus(""), 4000);
  }

  async function saveTheme(next: Brand) {
    setBrand(next);
    setBusy("theme");
    setErr("");
    try {
      const saved = await api.put<Brand>("/api/settings/panel", {
        themeStyle: next.themeStyle,
        themeColor: next.themeColor,
        themeCustom: next.themeCustom || "",
      });
      setBrand({ ...next, ...saved });
      flash(t("settings.theme.saved"));
    } catch (e) {
      setErr(errMsg(e, t("settings.requestFailed")));
    } finally {
      setBusy("");
    }
  }

  async function saveTimezone() {
    setBusy("tz");
    setErr("");
    try {
      const data = await api.post<Sys>("/api/sysops", { action: "timezone", timezone: tz, ntp });
      setSys(data);
      setTz(data.timezone);
      setNtp(data.ntp);
      setPanelTimezone(data.timezone);
      flash(t("settings.timezone.saved", { zone: data.timezone, time: data.time }));
    } catch (e) {
      setErr(errMsg(e, t("settings.requestFailed")));
    } finally {
      setBusy("");
    }
  }

  async function upload(kind: "logo" | "favicon", file: File) {
    setBusy(kind);
    setErr("");
    try {
      const saved = await api.upload<Brand>(`/api/settings/brand/${kind}`, file);
      setBrand((b) => ({ ...(b || DEFAULT_BRAND), ...saved }));
      flash(kind === "logo" ? t("settings.logo.updated") : t("settings.favicon.updated"));
    } catch (e) {
      setErr(errMsg(e, t("settings.requestFailed")));
    } finally {
      setBusy("");
    }
  }

  async function resetBrand(kind: "logo" | "favicon") {
    setBusy(kind);
    setErr("");
    try {
      const saved = await api.delete<Brand>(`/api/settings/brand/${kind}`);
      setBrand((b) => ({ ...(b || DEFAULT_BRAND), ...saved }));
      flash(t("settings.resetDone"));
    } catch (e) {
      setErr(errMsg(e, t("settings.requestFailed")));
    } finally {
      setBusy("");
    }
  }

  const tzList = useMemo(() => timezoneOptions(sys), [sys]);

  if (!sys || !brand) {
    return (
      <div className="flex flex-col gap-4">
        {Array.from({ length: 3 }).map((_, i) => (
          <Skeleton key={i} className="h-48 w-full rounded-xl" />
        ))}
      </div>
    );
  }

  const customColor = /^#[0-9a-fA-F]{6}$/.test(brand.themeCustom || "")
    ? (brand.themeCustom as string)
    : "#4f46e5";

  return (
    <div className="flex flex-col gap-4">
      {status ? <p className="text-sm text-muted-foreground">{status}</p> : null}
      {err ? <p className="text-sm text-destructive">{err}</p> : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("settings.timezone")}</CardTitle>
          <CardDescription>
            {t("settings.timezone.help", { time: sys.time || "—" })}
          </CardDescription>
        </CardHeader>
        <Separator />
        <CardContent className="flex flex-wrap items-end gap-4 pt-4">
          <div className="flex flex-col gap-2">
            <Label htmlFor="tz">{t("settings.timezone.label")}</Label>
            <NativeSelect
              id="tz"
              className="min-w-72"
              value={tz}
              onChange={(e) => setTz(e.target.value)}
            >
              {tzList.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="ntp">{t("settings.ntp")}</Label>
            <div className="flex h-8 items-center">
              <Switch id="ntp" checked={ntp} onCheckedChange={setNtp} />
            </div>
          </div>
          <Button onClick={() => void saveTimezone()} disabled={busy === "tz"}>
            {busy === "tz" ? t("settings.saving") : t("settings.save")}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("settings.theme")}</CardTitle>
          <CardDescription>
            {t("settings.theme.help")}
          </CardDescription>
        </CardHeader>
        <Separator />
        <CardContent className="flex flex-col gap-6 pt-4">
          <div className="flex flex-col gap-2">
            <Label>{t("settings.theme.style")}</Label>
            <div className="flex flex-wrap gap-2">
              {STYLES.map((s) => {
                const Icon = s.icon;
                const active = brand.themeStyle === s.id;
                return (
                  <Button
                    key={s.id}
                    variant={active ? "default" : "outline"}
                    disabled={busy === "theme"}
                    onClick={() => void saveTheme({ ...brand, themeStyle: s.id })}
                  >
                    <Icon data-icon="inline-start" />
                    {t(s.labelKey)}
                  </Button>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground">
              {t("settings.theme.styleHelp")}
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <Label>{t("settings.theme.color")}</Label>
            <div className="flex flex-wrap gap-2">
              {THEME_COLORS.map((c) => {
                const active = brand.themeColor === c.id;
                const swatch = c.id === "custom" ? brand.themeCustom || c.primary : c.primary;
                return (
                  <button
                    key={c.id}
                    type="button"
                    disabled={busy === "theme"}
                    onClick={() =>
                      void saveTheme({
                        ...brand,
                        themeColor: c.id as ThemeColor,
                        themeCustom:
                          c.id === "custom" ? brand.themeCustom || "#4f46e5" : brand.themeCustom,
                      })
                    }
                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-sm transition-colors disabled:opacity-50 ${
                      active ? "border-primary bg-muted" : "border-border hover:bg-muted"
                    }`}
                  >
                    <span
                      className="size-4 rounded-full border border-border"
                      style={{ background: swatch }}
                    />
                    {t(`theme.color.${c.id}`)}
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground">
              {t("settings.theme.colorHelpBeta")}
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              {brand.themeColor === "custom" ? (
                <input
                  type="color"
                  aria-label={t("settings.customColor")}
                  disabled={busy === "theme"}
                  value={customColor}
                  onChange={(e) =>
                    void saveTheme({
                      ...brand,
                      themeColor: "custom",
                      themeCustom: e.target.value,
                    })
                  }
                  className="h-8 w-14 cursor-pointer rounded-lg border border-input bg-transparent"
                />
              ) : null}
              <Button
                variant="outline"
                disabled={busy === "theme"}
                onClick={() => void saveTheme({ ...brand, themeColor: "default", themeCustom: "" })}
              >
                <RotateCcw data-icon="inline-start" />
                {t("settings.theme.restore")}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t("settings.logoCardBeta")}</CardTitle>
          <CardDescription>
            {t("settings.logo.cardHelp")}
          </CardDescription>
        </CardHeader>
        <Separator />
        <CardContent className="flex flex-col gap-6 pt-4">
          <div className="flex flex-col gap-2">
            <Label>{t("settings.logo")}</Label>
            <div className="flex items-center gap-4">
              <div className="flex size-12 items-center justify-center overflow-hidden rounded-lg border border-border bg-muted">
                {brand.hasLogo && brand.logoUrl ? (
                  <img src={brand.logoUrl} alt={t("settings.logo")} className="size-full object-contain" />
                ) : (
                  <span className="text-lg font-semibold">S</span>
                )}
              </div>
              <input
                ref={logoInput}
                type="file"
                accept=".png,.jpg,.jpeg,.svg,.webp,.gif,image/*"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void upload("logo", file);
                }}
              />
              <Button
                variant="outline"
                disabled={busy === "logo"}
                onClick={() => logoInput.current?.click()}
              >
                <Upload data-icon="inline-start" />
                {t("settings.logo.upload")}
              </Button>
              <Button
                variant="ghost"
                disabled={!brand.hasLogo || busy === "logo"}
                onClick={() => void resetBrand("logo")}
              >
                {t("settings.reset")}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {t("settings.logo.helpBeta")}
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <Label>{t("settings.favicon")}</Label>
            <div className="flex items-center gap-4">
              <div className="flex size-9 items-center justify-center overflow-hidden rounded-lg border border-border bg-muted">
                {brand.hasFavicon && brand.faviconUrl ? (
                  <img src={brand.faviconUrl} alt={t("settings.favicon")} className="size-full object-contain" />
                ) : (
                  <span className="text-xs font-semibold">aa</span>
                )}
              </div>
              <input
                ref={favInput}
                type="file"
                accept=".ico,.png,.svg,.jpg,.jpeg,.webp,image/*"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (file) void upload("favicon", file);
                }}
              />
              <Button
                variant="outline"
                disabled={busy === "favicon"}
                onClick={() => favInput.current?.click()}
              >
                <Upload data-icon="inline-start" />
                {t("settings.favicon.upload")}
              </Button>
              <Button
                variant="ghost"
                disabled={!brand.hasFavicon || busy === "favicon"}
                onClick={() => void resetBrand("favicon")}
              >
                {t("settings.reset")}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {t("settings.favicon.helpBeta")}
            </p>
          </div>
        </CardContent>
      </Card>

      <LanguageSettings />
    </div>
  );
}
