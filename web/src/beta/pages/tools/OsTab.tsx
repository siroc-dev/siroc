import { useEffect, useState } from "react";
import { Plus, Save, Trash2 } from "lucide-react";

import { api } from "@/lib/api";
import { setPanelTimezone } from "@/lib/panelTime";
import { Button } from "@/beta/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/beta/components/ui/card";
import { Input } from "@/beta/components/ui/input";
import { Label } from "@/beta/components/ui/label";
import { NativeSelect } from "@/beta/components/ui/native-select";
import { Separator } from "@/beta/components/ui/separator";
import { Skeleton } from "@/beta/components/ui/skeleton";
import { Switch } from "@/beta/components/ui/switch";

import { errMsg, type SysStatus } from "./types";

function timezoneOptions(st: SysStatus | null) {
  const extra = ["UTC", "Etc/UTC", "Asia/Bangkok", "Asia/Jakarta", "Asia/Ho_Chi_Minh", "Asia/Singapore"];
  const list = [...(st?.timezones || []), st?.timezone || "", ...extra].filter(Boolean) as string[];
  return [...new Set(list)];
}

export function OsTab() {
  const [st, setSt] = useState<SysStatus | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");

  const [timezone, setTimezone] = useState("");
  const [ntp, setNtp] = useState(false);
  const [nameservers, setNameservers] = useState<string[]>([]);
  const [newNs, setNewNs] = useState("");
  const [searchDomain, setSearchDomain] = useState("");
  const [swapMB, setSwapMB] = useState(0);

  function take(data: SysStatus) {
    setSt(data);
    setTimezone(data.timezone || "");
    setNtp(!!data.ntp);
    setNameservers(data.dns || []);
    setSearchDomain(data.search || "");
    setSwapMB(data.swap?.totalMB || 0);
  }

  useEffect(() => {
    let stop = false;
    void api
      .get<SysStatus>("/api/sysops")
      .then((d) => !stop && take(d))
      .catch((e) => !stop && setErr(errMsg(e)));
    return () => {
      stop = true;
    };
  }, []);

  async function apply(tag: string, body: Record<string, unknown>) {
    setBusy(tag);
    setErr("");
    try {
      take(await api.post<SysStatus>("/api/sysops", body));
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy("");
    }
  }

  async function saveTimezone() {
    setBusy("tz");
    setErr("");
    try {
      const data = await api.post<SysStatus>("/api/sysops", { action: "timezone", timezone, ntp });
      take(data);
      setPanelTimezone(data.timezone);
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy("");
    }
  }

  function saveDns(list: string[], search: string) {
    return apply("dns", { action: "dns", nameservers: list, searchDomain: search });
  }

  function addNameserver() {
    const ip = newNs.trim();
    if (!ip) return;
    const next = [...nameservers, ip];
    setNewNs("");
    void saveDns(next, searchDomain);
  }

  function removeNameserver(ip: string) {
    void saveDns(nameservers.filter((n) => n !== ip), searchDomain);
  }

  if (!st) {
    return (
      <div className="flex flex-col gap-2">
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-12 w-full" />
        ))}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {err ? <p className="text-sm text-destructive">{err}</p> : null}

      <Card>
        <CardHeader>
          <CardTitle>Time zone</CardTitle>
        </CardHeader>
        <Separator />
        <CardContent className="flex flex-col gap-4">
          <p className="text-xs text-muted-foreground">
            Host <span className="font-mono">{st.hostname}</span> · {st.time}
          </p>
          <div className="flex flex-wrap items-end gap-4">
            <div className="flex w-full max-w-xs flex-col gap-2">
              <Label htmlFor="tz">Timezone</Label>
              <NativeSelect id="tz" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                {timezoneOptions(st).map((z) => (
                  <option key={z} value={z}>
                    {z}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="flex items-center gap-2">
              <Switch id="ntp" checked={ntp} onCheckedChange={setNtp} />
              <Label htmlFor="ntp">NTP</Label>
            </div>
            <Button disabled={busy === "tz"} onClick={() => void saveTimezone()}>
              <Save data-icon="inline-start" />
              Save
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>DNS</CardTitle>
        </CardHeader>
        <Separator />
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <Label>Nameservers</Label>
            {nameservers.length === 0 ? (
              <p className="text-sm text-muted-foreground">No nameservers</p>
            ) : (
              <div className="flex flex-col gap-2">
                {nameservers.map((ns) => (
                  <div key={ns} className="flex items-center gap-2">
                    <Input readOnly value={ns} className="font-mono" />
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove ${ns}`}
                      disabled={busy === "dns"}
                      onClick={() => removeNameserver(ns)}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex items-center gap-2">
              <Input
                placeholder="1.1.1.1"
                value={newNs}
                onChange={(e) => setNewNs(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && addNameserver()}
              />
              <Button variant="outline" disabled={busy === "dns"} onClick={addNameserver}>
                <Plus data-icon="inline-start" />
                Add
              </Button>
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="search-domain">Search domain</Label>
            <Input
              id="search-domain"
              value={searchDomain}
              onChange={(e) => setSearchDomain(e.target.value)}
            />
          </div>
          <div>
            <Button disabled={busy === "dns"} onClick={() => void saveDns(nameservers, searchDomain)}>
              <Save data-icon="inline-start" />
              Write resolv.conf
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Swap</CardTitle>
        </CardHeader>
        <Separator />
        <CardContent className="flex flex-col gap-4">
          <p className="text-xs text-muted-foreground">
            {st.swap ? `${st.swap.usedMB} / ${st.swap.totalMB} MB ${st.swap.file || ""}` : "No swap"}
          </p>
          <div className="flex flex-wrap items-end gap-4">
            <div className="flex w-40 flex-col gap-2">
              <Label htmlFor="swap">Size (MB)</Label>
              <Input
                id="swap"
                type="number"
                min={0}
                max={32768}
                value={swapMB}
                onChange={(e) => setSwapMB(Number(e.target.value))}
              />
            </div>
            <Button
              variant="outline"
              disabled={busy === "swap"}
              onClick={() => void apply("swap", { action: "swap", swapMB })}
            >
              Apply /swapfile
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
