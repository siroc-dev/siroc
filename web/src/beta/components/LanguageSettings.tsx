import { useEffect, useRef, useState } from "react";
import { Flag } from "@/components/Flag";
import { LanguagePicker } from "@/components/LanguageSwitch";
import { api } from "@/lib/api";
import { useI18n, type LanguageInfo } from "@/lib/i18n";
import { Button } from "@/beta/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/beta/components/ui/card";
import { Label } from "@/beta/components/ui/label";
import { Separator } from "@/beta/components/ui/separator";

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
    <Card>
      <CardHeader>
        <CardTitle>{t("settings.languages")}</CardTitle>
        <CardDescription>{t("settings.languages.help")}</CardDescription>
      </CardHeader>
      <Separator />
      <CardContent className="flex flex-col gap-4 pt-4">
        {note ? <p className="text-sm text-muted-foreground">{note}</p> : null}
        {err ? <p className="text-sm text-destructive">{err}</p> : null}
        <div className="flex flex-col gap-2">
          <Label>{t("settings.languages.primary")}</Label>
          <div className="flex flex-wrap items-center gap-2">
            <LanguagePicker value={primary || catalog?.default || "en"} onChange={setPrimary} ariaLabel={t("settings.languages.primary")} />
            <Button
              disabled={busy === "primary"}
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
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" disabled={busy === "download"} onClick={() => void download()}>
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
          <Button variant="outline" disabled={busy === "upload"} onClick={() => fileRef.current?.click()}>
            {t("settings.languages.upload")}
          </Button>
        </div>
        <div className="flex flex-col gap-2">
          {(catalog?.languages || []).map((lang) => (
            <div key={lang.code} className="flex flex-wrap items-center gap-3 text-sm">
              <Flag code={lang.code} />
              <span className="min-w-28 font-medium">{lang.name}</span>
              <span className="text-muted-foreground">{lang.code}</span>
              <span>{languageStatus(lang, t)}</span>
              <span className="text-muted-foreground">
                {t("settings.languages.coverage", { done: lang.translated, total: lang.total })}
              </span>
              {lang.code !== "en" && (!lang.builtin || lang.overridden) ? (
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy === lang.code}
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
      </CardContent>
    </Card>
  );
}
