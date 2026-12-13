import { useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";

import { api } from "@/lib/api";
import { formatBytes } from "@/lib/usage";
import { Alert, AlertDescription } from "@/beta/components/ui/alert";
import { Badge } from "@/beta/components/ui/badge";
import { Button } from "@/beta/components/ui/button";
import {
  Card,
  CardContent,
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
import { Input } from "@/beta/components/ui/input";
import { Label } from "@/beta/components/ui/label";
import { NativeSelect } from "@/beta/components/ui/native-select";
import { PasswordInput } from "@/beta/components/ui/password-input";
import { Progress } from "@/beta/components/ui/progress";
import { Separator } from "@/beta/components/ui/separator";
import { Switch } from "@/beta/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/beta/components/ui/table";

type Site = { domain: string; owner: string };
type SizeRow = { domain: string; owner: string; webBytes: number; dbBytes: number };
type SizeList = { sites?: SizeRow[]; webBytes?: number; dbBytes?: number };
type Item = {
  domain: string;
  owner: string;
  status: string;
  step?: string;
  percent: number;
  message?: string;
};
type Job = { status: string; message?: string; phpVersion?: string; items: Item[] };
type SavedMachine = {
  mode?: string;
  host?: string;
  port?: number;
  username?: string;
  insecure?: boolean;
  keyName?: string;
  hasPassword?: boolean;
  hasKey?: boolean;
  hasPassphrase?: boolean;
};

type ConnValues = {
  host: string;
  port: number;
  username: string;
  password?: string;
  insecure?: boolean;
  mode?: string;
  keyPassphrase?: string;
};

const STATUS_TEXT: Record<string, string> = {
  queued: "Queued",
  running: "Running",
  records: "Saving",
  done: "Done",
  failed: "Failed",
};

function errMsg(e: unknown) {
  return e instanceof Error ? e.message : "Request failed";
}

function newestPHP(list: string[]) {
  for (const v of ["8.4", "8.3", "8.2", "8.1", "7.4"]) {
    if (list.includes(v)) return v;
  }
  return list[0] || "";
}

function statusBadge(status: string) {
  const text = STATUS_TEXT[status] || status;
  if (status === "done") return <Badge>{text}</Badge>;
  if (status === "failed") return <Badge variant="destructive">{text}</Badge>;
  if (status === "queued") return <Badge variant="outline">{text}</Badge>;
  return <Badge variant="secondary">{text}</Badge>;
}

export function MigratePage() {
  const [phpList, setPhpList] = useState<string[]>([]);
  const [php, setPhp] = useState("");
  const [sites, setSites] = useState<Site[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [listing, setListing] = useState(false);
  const [measuring, setMeasuring] = useState(false);
  const [starting, setStarting] = useState(false);
  const [sizes, setSizes] = useState<SizeList | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [saved, setSaved] = useState<SavedMachine | null>(null);

  // form fields
  const [mode, setMode] = useState("ssh");
  const [host, setHost] = useState("");
  const [port, setPort] = useState(22);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [keyPassphrase, setKeyPassphrase] = useState("");
  const [insecure, setInsecure] = useState(true);

  // key state
  const [keyText, setKeyText] = useState("");
  const [keyName, setKeyName] = useState("");
  const [keyRemoved, setKeyRemoved] = useState(false);

  const running = job?.status === "running";

  useEffect(() => {
    api
      .get<string[]>("/api/software/php-versions")
      .then((list) => {
        const versions = list || [];
        setPhpList(versions);
        setPhp(newestPHP(versions));
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    api
      .get<SavedMachine>("/api/migrate/directadmin/machine")
      .then((data) => {
        if (!data) return;
        setSaved(data);
        setMode(data.mode || "ssh");
        setHost(data.host || "");
        setPort(data.port || (data.mode === "api" ? 2222 : 22));
        setUsername(data.username || "");
        setInsecure(data.insecure !== false);
        if (data.keyName) setKeyName(data.keyName);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    let stop = false;
    const poll = () => {
      api
        .get<Job>("/api/migrate/directadmin")
        .then((data) => {
          if (!stop) setJob(data);
        })
        .catch(() => undefined);
    };
    poll();
    const t = window.setInterval(poll, 2000);
    return () => {
      stop = true;
      window.clearInterval(t);
    };
  }, []);

  function values(): ConnValues {
    return { host, port, username, password, insecure, mode, keyPassphrase };
  }

  function connection(v: ConnValues) {
    const ssh = (v.mode || "ssh") !== "api";
    const useSavedKey = ssh && !keyText && !keyRemoved && !!saved?.hasKey;
    return {
      ...v,
      keyName: ssh ? keyName : "",
      privateKey: ssh && keyText ? keyText : "",
      keyPassphrase: ssh ? v.keyPassphrase || "" : "",
      useSavedKey,
      useSavedPassword: !v.password && !!saved?.hasPassword,
      useSavedPassphrase: ssh && !v.keyPassphrase && !!saved?.hasPassphrase && !keyText && useSavedKey,
    };
  }

  async function refreshSaved() {
    const data = await api.get<SavedMachine>("/api/migrate/directadmin/machine");
    setSaved(data);
    setKeyName(data?.keyName || "");
    setKeyText("");
    setKeyRemoved(false);
    setPassword("");
    setKeyPassphrase("");
  }

  async function onKeyFile(file: File | null) {
    if (!file) return;
    if (file.size > 256 * 1024) {
      window.alert("Key file is too large");
      return;
    }
    const text = await file.text();
    if (!text.includes("PuTTY-User-Key-File-") && !text.includes("PRIVATE KEY")) {
      window.alert("Choose a PuTTY PPK or OpenSSH private key");
      setKeyText("");
      setKeyName("");
      return;
    }
    setKeyText(text);
    setKeyName(file.name);
    setKeyRemoved(false);
  }

  async function listSites() {
    const v = values();
    const ssh = (v.mode || "ssh") !== "api";
    const body = connection(v);
    if (ssh && !v.password && !keyText && !body.useSavedKey && !body.useSavedPassword) {
      window.alert("Enter a password or upload a PPK file");
      return;
    }
    if (!ssh && !v.password && !body.useSavedPassword) {
      window.alert("Password is required");
      return;
    }
    setListing(true);
    try {
      const data = await api.post<{ sites: Site[] }>("/api/migrate/directadmin/list", body);
      const next = data.sites || [];
      setSites(next);
      setPicked(next.map((s) => s.domain));
      await refreshSaved();
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setListing(false);
    }
  }

  function selectedSites() {
    return sites.filter((s) => picked.includes(s.domain));
  }

  async function measure() {
    const v = values();
    const selected = selectedSites();
    if (selected.length === 0) {
      window.alert("Select at least one website");
      return;
    }
    if (!php) {
      window.alert("Choose a PHP version");
      return;
    }
    if ((v.mode || "ssh") === "api") {
      window.alert("Connect with SSH to measure the website and database size");
      return;
    }
    setMeasuring(true);
    try {
      const data = await api.post<SizeList>("/api/migrate/directadmin/size", {
        ...connection(v),
        sites: selected,
      });
      setSizes(data);
      await refreshSaved();
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setMeasuring(false);
    }
  }

  async function start() {
    const v = values();
    const selected = selectedSites();
    if (selected.length === 0) {
      window.alert("Select at least one website");
      return;
    }
    if (!php) {
      window.alert("Choose a PHP version");
      return;
    }
    setStarting(true);
    try {
      const data = await api.post<Job>("/api/migrate/directadmin", {
        ...connection(v),
        sites: selected,
        phpVersion: php,
      });
      setJob(data);
      setSizes(null);
      await refreshSaved();
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setStarting(false);
    }
  }

  const all = sites.length > 0 && picked.length === sites.length;

  const totalDb = sizes?.dbBytes ?? 0;

  return (
    <div className="flex flex-col gap-4">
      <h2 className="font-heading text-lg font-medium">Migrate</h2>
      <Card>
        <CardContent className="flex flex-col gap-4">
          <p className="text-sm text-muted-foreground">
            Copy websites from DirectAdmin over SSH as root, or as a user that can sudo. Log in with a
            password or a PuTTY PPK file. The host, username, and private key are saved on this server. The
            DirectAdmin API login still works. Files, databases, and the account are imported. Subdomains of a
            selected website come with it. Mail, DNS, and certificates are not. The DirectAdmin username
            becomes the account on this server.
          </p>
          <div className="flex flex-col gap-2">
            <Label>Connection</Label>
            <NativeSelect
              value={mode}
              onChange={(e) => {
                const value = e.target.value;
                setMode(value);
                setPort(value === "ssh" ? 22 : 2222);
                setSites([]);
                setPicked([]);
              }}
            >
              <option value="ssh">SSH (root or sudo)</option>
              <option value="api">DirectAdmin API</option>
            </NativeSelect>
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="m-host">Host</Label>
            <Input
              id="m-host"
              autoComplete="off"
              placeholder={mode === "ssh" ? "203.0.113.10" : "203.0.113.10 or https://panel.example:2222"}
              value={host}
              onChange={(e) => setHost(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="m-port">Port</Label>
            <Input
              id="m-port"
              type="number"
              min={1}
              max={65535}
              className="w-40"
              value={port}
              onChange={(e) => setPort(Number(e.target.value))}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="m-user">Username</Label>
            <Input
              id="m-user"
              autoComplete="off"
              placeholder={mode === "ssh" ? "root" : ""}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor="m-pass">{mode === "ssh" ? "Password" : "Password or login key"}</Label>
            <PasswordInput
              id="m-pass"
              autoComplete="new-password"
              placeholder={saved?.hasPassword ? "Saved — leave blank to keep it" : ""}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          {mode === "ssh" ? (
            <>
              <div className="flex flex-col gap-2">
                <Label>Private key</Label>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="file"
                    accept=".ppk,.pem"
                    onChange={(e) => void onKeyFile(e.target.files?.[0] || null)}
                    className="text-sm text-muted-foreground file:mr-3 file:rounded-md file:border file:border-input file:bg-transparent file:px-2.5 file:py-1 file:text-sm file:font-medium file:text-foreground"
                  />
                  {keyName ? (
                    <span className="flex items-center gap-2 text-sm">
                      {keyName}
                      <Button
                        variant="link"
                        size="xs"
                        className="px-0"
                        onClick={() => {
                          setKeyText("");
                          setKeyName("");
                          setKeyRemoved(true);
                          setKeyPassphrase("");
                        }}
                      >
                        Remove
                      </Button>
                    </span>
                  ) : null}
                </div>
              </div>
              {keyName ? (
                <div className="flex flex-col gap-2">
                  <Label htmlFor="m-passphrase">Key passphrase</Label>
                  <PasswordInput
                    id="m-passphrase"
                    autoComplete="new-password"
                    placeholder={
                      saved?.hasPassphrase
                        ? "Saved — leave blank to keep it"
                        : "Leave empty if the PPK has no passphrase"
                    }
                    value={keyPassphrase}
                    onChange={(e) => setKeyPassphrase(e.target.value)}
                  />
                </div>
              ) : null}
              <p className="text-xs text-muted-foreground">
                Root runs the copy directly. Any other user uses sudo with the password. Leave the password
                empty when the key logs in as root. The panel accepts the SSH key of the host you enter.
              </p>
            </>
          ) : (
            <div className="flex items-center justify-between gap-4">
              <Label htmlFor="m-insecure">Allow a self-signed certificate</Label>
              <Switch id="m-insecure" checked={insecure} onCheckedChange={setInsecure} />
            </div>
          )}
          <div>
            <Button disabled={listing} onClick={() => void listSites()}>
              {listing ? "Listing…" : "List websites"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {sites.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Websites</CardTitle>
          </CardHeader>
          <Separator />
          <CardContent className="flex flex-col gap-4">
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4"
                  checked={all}
                  ref={(el) => {
                    if (el) el.indeterminate = picked.length > 0 && !all;
                  }}
                  onChange={(e) => setPicked(e.target.checked ? sites.map((s) => s.domain) : [])}
                />
                Select all
              </label>
              <div className="flex flex-col gap-1">
                <NativeSelect
                  className="w-40"
                  value={php}
                  onChange={(e) => setPhp(e.target.value)}
                >
                  <option value="">PHP version</option>
                  {phpList.map((v) => (
                    <option key={v} value={v}>
                      PHP {v}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <Button
                disabled={picked.length === 0 || running || measuring || starting}
                onClick={() => void measure()}
              >
                {measuring ? "Measuring…" : "Migrate selected"}
              </Button>
            </div>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-10" />
                  <TableHead>Website</TableHead>
                  <TableHead>Account</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {sites.map((s) => {
                  const checked = picked.includes(s.domain);
                  return (
                    <TableRow key={s.domain}>
                      <TableCell>
                        <input
                          type="checkbox"
                          className="size-4"
                          checked={checked}
                          onChange={(e) =>
                            setPicked((cur) =>
                              e.target.checked
                                ? [...cur, s.domain]
                                : cur.filter((d) => d !== s.domain),
                            )
                          }
                        />
                      </TableCell>
                      <TableCell className="font-medium">{s.domain}</TableCell>
                      <TableCell className="text-muted-foreground">{s.owner}</TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}

      <Dialog open={!!sizes} onOpenChange={(v) => !v && setSizes(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Confirm size before migrating</DialogTitle>
            <DialogDescription>
              These file and database sizes will be copied. Mail, DNS, and certificates are not.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Website</TableHead>
                  <TableHead>Files</TableHead>
                  <TableHead>Databases</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(sizes?.sites || []).map((row) => (
                  <TableRow key={row.domain}>
                    <TableCell className="font-medium">{row.domain}</TableCell>
                    <TableCell className="tabular-nums">{formatBytes(row.webBytes || 0)}</TableCell>
                    <TableCell className="tabular-nums">
                      {row.dbBytes < 0 ? "Unknown" : formatBytes(row.dbBytes || 0)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <p className="text-sm">
              Total files {formatBytes(sizes?.webBytes || 0)}
              {" · "}
              Total databases {totalDb < 0 ? "Unknown" : formatBytes(sizes?.dbBytes || 0)}
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSizes(null)} disabled={starting}>
              Cancel
            </Button>
            <Button onClick={() => void start()} disabled={starting}>
              {starting ? "Starting…" : "Migrate"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {job && job.items && job.items.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Progress</CardTitle>
          </CardHeader>
          <Separator />
          <CardContent className="flex flex-col gap-3">
            {job.message ? (
              job.items.some((item) => item.status === "failed") && !running ? (
                <Alert variant="destructive">
                  <TriangleAlert />
                  <AlertDescription>{job.message}</AlertDescription>
                </Alert>
              ) : (
                <Alert>
                  <AlertDescription>{job.message}</AlertDescription>
                </Alert>
              )
            ) : null}
            {running ? (
              <p className="text-sm text-muted-foreground">
                You can leave this page. Each website keeps its own progress.
              </p>
            ) : null}
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Website</TableHead>
                  <TableHead>Account</TableHead>
                  <TableHead className="w-48">Progress</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Detail</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {job.items.map((item) => (
                  <TableRow key={item.domain}>
                    <TableCell className="font-medium">{item.domain}</TableCell>
                    <TableCell className="text-muted-foreground">{item.owner}</TableCell>
                    <TableCell>
                      <Progress value={item.percent || 0} />
                    </TableCell>
                    <TableCell>{statusBadge(item.status)}</TableCell>
                    <TableCell className="text-muted-foreground">{item.message}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
