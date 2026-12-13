import { useEffect, useRef, useState } from "react";
import { Button, Card, Space, Tag, Typography } from "antd";
import { LanguagePicker } from "@/components/LanguageSwitch";
import { Flag } from "@/components/Flag";
import { api } from "@/lib/api";
import { useI18n, type LanguageInfo } from "@/lib/i18n";

function languageStatus(lang: LanguageInfo, t: (key: string) => string) {
  if (lang.overridden) return t("settings.languages.replaced");
  if (lang.builtin) return t("settings.languages.builtin");
  return t("settings.languages.custom");
}

export function LanguageSettings() {
  const { t, catalog, reload } = useI18n();
  const [admin, setAdmin] = useState<boolean | null>(null);
  const [primary, setPrimary] = useState("");
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [err, setErr] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api
      .get<{ admin?: boolean }>("/api/me")
      .then((me) => setAdmin(!!me.admin))
      .catch(() => setAdmin(false));
  }, []);

  useEffect(() => {
    if (catalog?.default) setPrimary(catalog.default);
  }, [catalog?.default]);

  if (!admin) return null;

  async function run(kind: string, work: () => Promise<void>, ok: string) {
    setBusy(kind);
    setErr("");
    try {
      await work();
      await reload();
      setNote(ok);
    } catch (e) {
      setNote("");
      setErr(e instanceof Error ? e.message : t("settings.failed"));
    } finally {
      setBusy("");
    }
  }

  async function download() {
    setBusy("download");
    setErr("");
    try {
      const res = await fetch("/api/settings/i18n/template", { credentials: "include", cache: "no-store" });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || t("settings.failed"));
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = "en.json";
      link.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setErr(e instanceof Error ? e.message : t("settings.failed"));
    } finally {
      setBusy("");
    }
  }

  return (
    <Card title={t("settings.languages")}>
      <Typography.Paragraph type="secondary" style={{ marginTop: 0 }}>
        {t("settings.languages.help")}
      </Typography.Paragraph>
      {note ? <Typography.Paragraph>{note}</Typography.Paragraph> : null}
      {err ? <Typography.Paragraph type="danger">{err}</Typography.Paragraph> : null}
      <div className="settings-row">
        <div className="settings-label">
          <div className="settings-label-title">{t("settings.languages.primary")}</div>
        </div>
        <Space wrap>
          <LanguagePicker value={primary || catalog?.default || "en"} onChange={setPrimary} ariaLabel={t("settings.languages.primary")} />
          <Button
            type="primary"
            loading={busy === "primary"}
            onClick={() =>
              void run(
                "primary",
                async () => {
                  await api.put("/api/settings/i18n/default", { code: primary || catalog?.default || "en" });
                },
                t("settings.languages.saved"),
              )
            }
          >
            {t("settings.languages.save")}
          </Button>
        </Space>
      </div>
      <Space wrap style={{ marginBottom: 16 }}>
        <Button onClick={() => void download()} loading={busy === "download"}>
          {t("settings.languages.download")}
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            void run(
              "upload",
              async () => {
                await api.upload("/api/settings/i18n", file);
              },
              t("settings.languages.uploaded"),
            );
          }}
        />
        <Button onClick={() => fileRef.current?.click()} loading={busy === "upload"}>
          {t("settings.languages.upload")}
        </Button>
      </Space>
      <div style={{ display: "grid", gap: 8 }}>
        {(catalog?.languages || []).map((lang) => (
          <div key={lang.code} style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
            <Flag code={lang.code} />
            <strong style={{ minWidth: 120 }}>{lang.name}</strong>
            <span>{lang.code}</span>
            <Tag>{languageStatus(lang, t)}</Tag>
            <span>{t("settings.languages.coverage", { done: lang.translated, total: lang.total })}</span>
            {lang.code !== "en" && (!lang.builtin || lang.overridden) ? (
              <Button
                size="small"
                loading={busy === lang.code}
                onClick={() =>
                  void run(
                    lang.code,
                    async () => {
                      await api.delete(`/api/settings/i18n/${lang.code}`);
                    },
                    t("settings.languages.removed"),
                  )
                }
              >
                {lang.builtin ? t("settings.languages.restore") : t("settings.languages.remove")}
              </Button>
            ) : null}
          </div>
        ))}
      </div>
    </Card>
  );
}
