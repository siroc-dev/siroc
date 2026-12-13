import { useEffect, useState } from "react";
import { RefreshCw, DownloadCloud } from "lucide-react";

import { api } from "@/lib/api";
import { shouldReloadForVersion } from "@/lib/panelRefresh";
import { formatPanelTime } from "@/lib/panelTime";
import { Alert, AlertDescription } from "@/beta/components/ui/alert";
import { Badge } from "@/beta/components/ui/badge";
import { Button } from "@/beta/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/beta/components/ui/card";
import { Label } from "@/beta/components/ui/label";
import { Separator } from "@/beta/components/ui/separator";
import { Skeleton } from "@/beta/components/ui/skeleton";
import { Switch } from "@/beta/components/ui/switch";

import { errMsg, type UpdateStatus } from "./types";

const DEFAULT_CHANNEL = "https://get.siroc.dev";

function sleep(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

async function refreshAfterUpdate(previous: string) {
  let sawDown = false;
  for (let i = 0; i < 90; i++) {
    await sleep(2000);
    try {
      const me = await api.get<{ version?: string; agentOk?: boolean }>("/api/me");
      if (shouldReloadForVersion(previous, me.version || "", sawDown, !!me.agentOk)) {
        window.location.reload();
        return;
      }
    } catch {
      sawDown = true;
    }
  }
}

export function UpdatesTab() {
  const [st, setSt] = useState<UpdateStatus | null>(null);
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");

  useEffect(() => {
    let stop = false;
    void api
      .get<UpdateStatus>("/api/panel/update")
      .then((d) => !stop && setSt(d))
      .catch((e) => !stop && setErr(errMsg(e)));
    return () => {
      stop = true;
    };
  }, []);

  async function setAuto(on: boolean) {
    setBusy("auto");
    setErr("");
    try {
      const data = await api.post<UpdateStatus>("/api/panel/update", { action: "auto", auto: on });
      setSt(data);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy("");
    }
  }

  async function run(action: string) {
    setBusy(action);
    setErr("");
    try {
      const data = await api.post<UpdateStatus>("/api/panel/update", { action });
      setSt(data);
      if (data.restarting) {
        await refreshAfterUpdate(st?.version || data.version || "");
      }
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy("");
    }
  }

  const channel = st?.channel || DEFAULT_CHANNEL;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Siroc updates</CardTitle>
      </CardHeader>
      <Separator />
      <CardContent className="flex flex-col gap-4">
        {!st ? (
          <div className="flex flex-col gap-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-10 w-full" />
            ))}
          </div>
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="outline">Installed {st.version || "…"}</Badge>
              {st.latest ? (
                <Badge variant={st.available ? "secondary" : "default"}>Latest {st.latest}</Badge>
              ) : null}
              {st.available ? <Badge variant="destructive">Update available</Badge> : null}
              {st.checkedAt ? (
                <span className="text-xs text-muted-foreground">
                  Checked {formatPanelTime(st.checkedAt) || st.checkedAt}
                </span>
              ) : null}
            </div>

            {st.message ? (
              <Alert variant={st.available ? "default" : "default"}>
                <AlertDescription>{st.message}</AlertDescription>
              </Alert>
            ) : null}

            <div className="flex items-center justify-between gap-4">
              <div className="flex flex-col gap-1">
                <Label htmlFor="auto-update">Automatic updates</Label>
                <p className="text-xs text-muted-foreground">
                  {st.autoUpdate === false
                    ? "Automatic updates are off. Check for updates and Apply update still work."
                    : "The panel checks the public channel every hour and installs a newer version automatically."}
                </p>
              </div>
              <Switch
                id="auto-update"
                checked={st.autoUpdate !== false}
                disabled={busy === "auto"}
                onCheckedChange={(on) => void setAuto(on)}
              />
            </div>

            <p className="text-xs text-muted-foreground">
              Channel <span className="font-mono">{channel}</span>
            </p>

            {err ? <p className="text-sm text-destructive">{err}</p> : null}

            <div className="flex flex-wrap gap-2">
              <Button variant="outline" disabled={busy === "check"} onClick={() => void run("check")}>
                <RefreshCw data-icon="inline-start" />
                Check for updates
              </Button>
              <Button disabled={busy === "apply"} onClick={() => void run("apply")}>
                <DownloadCloud data-icon="inline-start" />
                Apply update
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
