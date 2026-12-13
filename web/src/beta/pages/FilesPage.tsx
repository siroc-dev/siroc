import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  ChevronRight,
  CloudDownload,
  Copy,
  Download,
  FilePlus,
  FolderPlus,
  FolderUp,
  Home,
  Lock,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  Scissors,
  Terminal,
  Trash2,
  Upload,
} from "lucide-react";

import { api } from "@/lib/api";
import { formatBytes } from "@/lib/usage";
import { formatPanelTime } from "@/lib/panelTime";
import {
  fileCrumbs,
  isSystemPath,
  joinPath,
  normalizeFileJump,
  parentFilePath,
} from "@/lib/filePaths";
import { goClassic } from "@/beta/lib/classic";
import { Alert, AlertDescription } from "@/beta/components/ui/alert";
import { Badge } from "@/beta/components/ui/badge";
import { Button } from "@/beta/components/ui/button";
import { Card, CardContent } from "@/beta/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/beta/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/beta/components/ui/dropdown-menu";
import { Input } from "@/beta/components/ui/input";
import { Label } from "@/beta/components/ui/label";
import { NativeSelect } from "@/beta/components/ui/native-select";
import { Progress } from "@/beta/components/ui/progress";
import { Skeleton } from "@/beta/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/beta/components/ui/table";

type Account = { username: string };
type Entry = {
  name: string;
  path: string;
  isDir: boolean;
  size: number;
  partial?: boolean;
  mode: string;
  modTime: string;
};
type Listing = {
  path: string;
  absPath?: string;
  root?: boolean;
  jail?: string;
  roots?: string[];
  entries: Entry[];
};
type Clip = { items: { path: string; name: string; isDir: boolean }[]; op: "copy" | "move" };
type UpItem = { key: string; name: string; pct: number; status: "active" | "success" | "error" };

const rootShortcuts = ["/", "/etc", "/home", "/opt/siroc", "/var/log", "/etc/nginx", "/etc/php"];

function errMsg(e: unknown) {
  return e instanceof Error ? e.message : "Request failed";
}

function isSafeName(name: string) {
  const n = name.trim();
  return n !== "" && !n.includes("/") && !n.includes("\\") && n !== "." && n !== "..";
}

function parseMode(mode: string) {
  const s = (mode || "644").replace(/[^0-7]/g, "").slice(-3).padStart(3, "0");
  const n = parseInt(s, 8) || 0;
  return { u: (n >> 6) & 7, g: (n >> 3) & 7, o: n & 7 };
}

function bits(v: number, flag: number) {
  return (v & flag) === flag;
}

function fmtTime(s: string) {
  return formatPanelTime(s) || "—";
}

// Tiny local checkbox primitive — no shared Checkbox in the beta kit yet.
function Check({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className="flex items-center gap-1.5 text-sm">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="size-4 rounded border-input accent-primary"
      />
      {children}
    </label>
  );
}

export function FilesPage() {
  const [admin, setAdmin] = useState(false);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [user, setUser] = useState("");
  const [ready, setReady] = useState(false);
  const [listing, setListing] = useState<Listing>({ path: "/", entries: [] });
  const [pathDraft, setPathDraft] = useState("/");
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [clip, setClip] = useState<Clip | null>(null);
  const pendingJump = useRef<string | null>(null);

  // dialog state
  const [fileOpen, setFileOpen] = useState(false);
  const [newFile, setNewFile] = useState("");
  const [folderOpen, setFolderOpen] = useState(false);
  const [newFolder, setNewFolder] = useState("");
  const [renameItem, setRenameItem] = useState<Entry | null>(null);
  const [renameName, setRenameName] = useState("");
  const [perm, setPerm] = useState<Entry | null>(null);
  const [modeBits, setModeBits] = useState({ u: 6, g: 4, o: 4 });
  const [uploadOpen, setUploadOpen] = useState(false);
  const [upItems, setUpItems] = useState<UpItem[]>([]);
  const [upBusy, setUpBusy] = useState(false);
  const [upErr, setUpErr] = useState("");
  const [fetchOpen, setFetchOpen] = useState(false);
  const [fetchUrl, setFetchUrl] = useState("");
  const [fetchName, setFetchName] = useState("");
  const [editPath, setEditPath] = useState("");
  const [editAbs, setEditAbs] = useState("");
  const [content, setContent] = useState("");
  const [editBusy, setEditBusy] = useState(false);
  const [editErr, setEditErr] = useState("");

  const root = user === "root";

  const load = useCallback(
    async (path: string) => {
      if (!user) return;
      try {
        const data = await api.get<Listing>(
          `/api/files?user=${encodeURIComponent(user)}&path=${encodeURIComponent(path)}`,
        );
        setListing(data);
      } catch (e) {
        window.alert(errMsg(e));
      }
    },
    [user],
  );

  // Initial account + admin discovery.
  useEffect(() => {
    void (async () => {
      let isAdmin = false;
      try {
        const me = await api.get<{ admin?: boolean }>("/api/me");
        isAdmin = !!me.admin;
        setAdmin(isAdmin);
      } catch {
        /* non-fatal */
      }
      try {
        const a = await api.get<Account[]>("/api/accounts");
        setAccounts(a);
        if (a[0]) setUser(a[0].username);
        else if (isAdmin) setUser("root");
        else setReady(true);
      } catch (e) {
        window.alert(errMsg(e));
        setReady(true);
      }
    })();
  }, []);

  // Load the home directory whenever the selected account changes.
  useEffect(() => {
    if (!user) return;
    const start = pendingJump.current ?? "/";
    pendingJump.current = null;
    setReady(false);
    void load(start).finally(() => setReady(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, load]);

  useEffect(() => {
    setPathDraft(listing.path || "/");
  }, [listing.path]);

  function parent() {
    return parentFilePath(listing.path, listing.jail);
  }

  async function goPath() {
    const path = normalizeFileJump(pathDraft);
    setPathDraft(path);
    if (admin && user !== "root" && isSystemPath(path)) {
      pendingJump.current = path;
      setUser("root");
      return;
    }
    await load(path);
  }

  async function open(e: Entry) {
    if (e.isDir) {
      await load(e.path);
      return;
    }
    await openEditor(e.path);
  }

  async function openEditor(path: string) {
    setEditErr("");
    try {
      const data = await api.get<{ content: string; absPath?: string }>(
        `/api/files/content?user=${encodeURIComponent(user)}&path=${encodeURIComponent(path)}`,
      );
      setEditPath(path);
      setEditAbs(data.absPath || "");
      setContent(data.content);
    } catch (e) {
      const msg = errMsg(e);
      if (msg === "path is a directory") {
        await load(path);
        return;
      }
      window.alert(msg);
    }
  }

  async function saveEdit(close: boolean) {
    if (!editPath) return;
    setEditBusy(true);
    setEditErr("");
    try {
      await api.put("/api/files/content", { user, path: editPath, content });
      if (close) setEditPath("");
    } catch (e) {
      setEditErr(errMsg(e));
    } finally {
      setEditBusy(false);
    }
  }

  async function makeFile() {
    if (!isSafeName(newFile)) {
      window.alert("Enter a file name without slashes");
      return;
    }
    const path = joinPath(listing.path, newFile.trim());
    try {
      await api.put("/api/files/content", { user, path, content: "" });
      setNewFile("");
      setFileOpen(false);
      await load(listing.path);
      await openEditor(path);
    } catch (e) {
      window.alert(errMsg(e));
    }
  }

  async function makeFolder() {
    if (!isSafeName(newFolder)) {
      window.alert("Enter a folder name without slashes");
      return;
    }
    const path = joinPath(listing.path, newFolder.trim());
    try {
      await api.post("/api/files/mkdir", { user, path });
      setNewFolder("");
      setFolderOpen(false);
      await load(listing.path);
    } catch (e) {
      window.alert(errMsg(e));
    }
  }

  async function applyRename() {
    if (!renameItem) return;
    const name = renameName.trim();
    if (!isSafeName(name)) {
      window.alert("Use a file name without / or ..");
      return;
    }
    if (name === renameItem.name) {
      setRenameItem(null);
      return;
    }
    const parentDir = renameItem.path.replace(/\/[^/]+$/, "") || "/";
    setBusy(true);
    try {
      await api.post("/api/files/rename", { user, path: renameItem.path, dest: joinPath(parentDir, name) });
      setRenameItem(null);
      await load(listing.path);
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  async function remove(e: Entry) {
    if (!window.confirm(`Move "${e.name}" to Trash? It is kept for 15 days.`)) return;
    setBusy(true);
    try {
      await api.delete(`/api/files?user=${encodeURIComponent(user)}&path=${encodeURIComponent(e.path)}`);
      if (editPath === e.path) setEditPath("");
      if (clip?.items.some((i) => i.path === e.path)) setClip(null);
      await load(listing.path);
    } catch (err) {
      window.alert(errMsg(err));
    } finally {
      setBusy(false);
    }
  }

  function setClipboard(e: Entry, op: "copy" | "move") {
    setClip({ items: [{ path: e.path, name: e.name, isDir: e.isDir }], op });
  }

  async function pasteInto(dir: string) {
    if (!clip?.items.length) return;
    setBusy(true);
    try {
      for (const item of clip.items) {
        const dest = joinPath(dir, item.name);
        if (clip.op === "move") {
          await api.post("/api/files/rename", { user, path: item.path, dest });
        } else {
          await api.post("/api/files/copy", { user, path: item.path, dest });
        }
      }
      if (clip.op === "move") setClip(null);
      await load(listing.path);
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  function openPerm(e: Entry) {
    const p = parseMode(e.mode);
    setModeBits({ u: p.u, g: p.g, o: p.o });
    setPerm(e);
  }

  function toggleBit(who: "u" | "g" | "o", flag: number, on: boolean) {
    setModeBits((cur) => ({ ...cur, [who]: on ? cur[who] | flag : cur[who] & ~flag }));
  }

  async function savePerm() {
    if (!perm) return;
    const mode = ((modeBits.u << 6) | (modeBits.g << 3) | modeBits.o).toString(8).padStart(3, "0");
    setBusy(true);
    try {
      await api.post("/api/files/chmod", { user, path: perm.path, mode });
      setPerm(null);
      await load(listing.path);
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  function download(e: Entry) {
    const q = new URLSearchParams({ user, path: e.path });
    const a = document.createElement("a");
    a.href = `/api/files/download?${q.toString()}`;
    a.download = e.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  async function uploadMany(files: File[]) {
    if (!user || !files.length) return;
    setUpErr("");
    setUpBusy(true);
    setUpItems(files.map((f, i) => ({ key: `${i}-${f.name}`, name: f.name, pct: 0, status: "active" })));
    let ok = 0;
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      const key = `${i}-${f.name}`;
      const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || "";
      const q = new URLSearchParams({ user, path: listing.path });
      if (rel) q.set("relpath", rel);
      try {
        await api.uploadProgress<unknown>(`/api/files/upload?${q.toString()}`, f, (pct) => {
          setUpItems((prev) => prev.map((it) => (it.key === key ? { ...it, pct } : it)));
        });
        ok++;
        setUpItems((prev) =>
          prev.map((it) => (it.key === key ? { ...it, pct: 100, status: "success" } : it)),
        );
      } catch (e) {
        setUpItems((prev) => prev.map((it) => (it.key === key ? { ...it, status: "error" } : it)));
        setUpErr(errMsg(e));
      }
    }
    setUpBusy(false);
    await load(listing.path);
    if (ok === files.length) {
      setUploadOpen(false);
      setUpItems([]);
    }
  }

  async function remoteFetch() {
    if (!fetchUrl.trim()) return;
    setBusy(true);
    try {
      const out = await api.post<{ dest?: string }>("/api/files/fetch", {
        user,
        path: listing.path,
        url: fetchUrl.trim(),
        dest: fetchName.trim(),
      });
      setFetchOpen(false);
      setFetchUrl("");
      setFetchName("");
      await load(listing.path);
      if (out.dest) await load(listing.path);
    } catch (e) {
      window.alert(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  const options = [
    ...(admin ? [{ value: "root", label: "System (root)" }] : []),
    ...accounts.map((a) => ({ value: a.username, label: a.username })),
  ];

  const rows = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return [...listing.entries]
      .filter((e) => !q || e.name.toLowerCase().includes(q))
      .sort((a, b) => {
        if (a.isDir !== b.isDir) return a.isDir ? -1 : 1;
        return a.name.localeCompare(b.name, undefined, { sensitivity: "base" });
      });
  }, [listing.entries, filter]);

  const crumbs = fileCrumbs(listing.path, listing.jail);
  const shortcuts = root ? rootShortcuts : listing.roots || [];

  const permWho: { key: "u" | "g" | "o"; label: string }[] = [
    { key: "u", label: "Owner" },
    { key: "g", label: "Group" },
    { key: "o", label: "Others" },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold">File manager</h2>
        <div className="w-full max-w-xs">
          <NativeSelect
            value={user}
            onChange={(e) => setUser(e.target.value)}
            aria-label="Account"
          >
            {options.length === 0 ? <option value="">No accounts</option> : null}
            {options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>

      {!user ? (
        <Alert>
          <AlertDescription>Create a hosting account first.</AlertDescription>
        </Alert>
      ) : null}

      {/* Toolbar */}
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={!user} onClick={() => setFileOpen(true)}>
          <FilePlus data-icon="inline-start" />
          New file
        </Button>
        <Button variant="outline" disabled={!user} onClick={() => setFolderOpen(true)}>
          <FolderPlus data-icon="inline-start" />
          New folder
        </Button>
        <Button variant="outline" disabled={!user} onClick={() => setUploadOpen(true)}>
          <Upload data-icon="inline-start" />
          Upload
        </Button>
        <Button
          variant="outline"
          disabled={!user || !clip || busy}
          onClick={() => void pasteInto(listing.path)}
        >
          <Copy data-icon="inline-start" />
          Paste
        </Button>
        <Button
          variant="outline"
          disabled={!user || listing.path === "/"}
          onClick={() => void load(parent())}
        >
          <FolderUp data-icon="inline-start" />
          Go up
        </Button>
        <Button variant="outline" disabled={!user} onClick={() => void load(listing.path)}>
          <RefreshCw data-icon="inline-start" />
          Refresh
        </Button>
        <Button variant="outline" disabled={!user} onClick={() => setFetchOpen(true)}>
          <CloudDownload data-icon="inline-start" />
          Remote download
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button variant="ghost" size="icon" aria-label="More">
                <MoreHorizontal />
              </Button>
            }
          />
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => goClassic("/files")}>
              <Terminal />
              Terminal / Search (Classic)
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="ml-auto w-full max-w-xs">
          <Input
            placeholder="Search in this folder"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            disabled={!user}
          />
        </div>
      </div>

      {/* Path jump + breadcrumb */}
      <div className="flex flex-wrap items-center gap-2">
        <Input
          className="max-w-md font-mono"
          value={pathDraft}
          spellCheck={false}
          disabled={!user}
          placeholder={root ? "/etc/ssh" : "/domains/example/public_html"}
          onChange={(e) => setPathDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void goPath();
          }}
        />
        <Button variant="outline" disabled={!user} onClick={() => void goPath()}>
          Open
        </Button>
        {root ? <Badge variant="destructive">root</Badge> : null}
      </div>

      <div className="flex flex-wrap items-center gap-1 text-sm">
        {crumbs.map((c, i) => (
          <span key={c.path} className="flex items-center gap-1">
            {i > 0 ? <ChevronRight className="size-3 text-muted-foreground" /> : null}
            <button
              type="button"
              className="inline-flex items-center gap-1 rounded px-1 text-muted-foreground hover:text-foreground"
              onClick={() => void load(c.path)}
            >
              {c.path === "/" ? <Home className="size-3.5" /> : null}
              {c.title}
            </button>
          </span>
        ))}
        {listing.absPath && listing.absPath !== listing.path ? (
          <span className="ml-2 font-mono text-xs text-muted-foreground">{listing.absPath}</span>
        ) : null}
      </div>

      {shortcuts.length ? (
        <div className="flex flex-wrap gap-1">
          {shortcuts.map((p) => (
            <Button key={p} variant="ghost" size="xs" onClick={() => void load(p)}>
              {p}
            </Button>
          ))}
        </div>
      ) : null}

      {clip ? (
        <p className="text-sm text-muted-foreground">
          {clip.op === "move" ? "Moving" : "Copied"}{" "}
          <span className="font-mono text-foreground">
            {clip.items.length === 1 ? clip.items[0].name : `${clip.items.length} items`}
          </span>{" "}
          — open a folder, then Paste.{" "}
          <button
            type="button"
            className="text-primary underline-offset-4 hover:underline"
            onClick={() => setClip(null)}
          >
            Cancel
          </button>
        </p>
      ) : null}

      <Card>
        <CardContent>
          {!ready ? (
            <div className="flex flex-col gap-2">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Size</TableHead>
                  <TableHead>Modified</TableHead>
                  <TableHead>Permissions</TableHead>
                  <TableHead className="w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="text-center text-muted-foreground">
                      This folder is empty
                    </TableCell>
                  </TableRow>
                ) : (
                  rows.map((e) => (
                    <TableRow key={e.path}>
                      <TableCell>
                        <button
                          type="button"
                          className="inline-flex items-center gap-2 font-medium hover:underline"
                          onClick={() => void open(e)}
                        >
                          {e.isDir ? (
                            <FolderUp className="size-4 text-muted-foreground" />
                          ) : (
                            <FilePlus className="size-4 text-muted-foreground" />
                          )}
                          <span>{e.name}</span>
                        </button>
                      </TableCell>
                      <TableCell className="tabular-nums text-muted-foreground">
                        {e.isDir ? "—" : formatBytes(e.size || 0)}
                      </TableCell>
                      <TableCell className="text-muted-foreground">{fmtTime(e.modTime)}</TableCell>
                      <TableCell className="font-mono text-muted-foreground">{e.mode}</TableCell>
                      <TableCell>
                        <DropdownMenu>
                          <DropdownMenuTrigger
                            render={
                              <Button variant="ghost" size="icon-sm" aria-label="Actions">
                                <MoreHorizontal />
                              </Button>
                            }
                          />
                          <DropdownMenuContent align="end">
                            <DropdownMenuGroup>
                              <DropdownMenuItem onClick={() => void open(e)}>
                                {e.isDir ? <FolderUp /> : <Pencil />}
                                {e.isDir ? "Open" : "Edit"}
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                onClick={() => {
                                  setRenameItem(e);
                                  setRenameName(e.name);
                                }}
                              >
                                <Pencil />
                                Rename
                              </DropdownMenuItem>
                              {!e.isDir ? (
                                <DropdownMenuItem onClick={() => download(e)}>
                                  <Download />
                                  Download
                                </DropdownMenuItem>
                              ) : null}
                              <DropdownMenuItem onClick={() => openPerm(e)}>
                                <Lock />
                                Permissions
                              </DropdownMenuItem>
                            </DropdownMenuGroup>
                            <DropdownMenuSeparator />
                            <DropdownMenuGroup>
                              <DropdownMenuItem onClick={() => setClipboard(e, "copy")}>
                                <Copy />
                                Copy
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={() => setClipboard(e, "move")}>
                                <Scissors />
                                Move
                              </DropdownMenuItem>
                              {e.isDir ? (
                                <DropdownMenuItem
                                  disabled={!clip || busy}
                                  onClick={() => void pasteInto(e.path)}
                                >
                                  <Copy />
                                  Paste into
                                </DropdownMenuItem>
                              ) : null}
                            </DropdownMenuGroup>
                            <DropdownMenuSeparator />
                            <DropdownMenuGroup>
                              <DropdownMenuItem
                                variant="destructive"
                                disabled={busy}
                                onClick={() => void remove(e)}
                              >
                                <Trash2 />
                                Move to Trash
                              </DropdownMenuItem>
                            </DropdownMenuGroup>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* New file */}
      <Dialog open={fileOpen} onOpenChange={setFileOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New file</DialogTitle>
            <DialogDescription>Create a file in {listing.path}.</DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            placeholder="index.php"
            value={newFile}
            onChange={(e) => setNewFile(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void makeFile();
            }}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setFileOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void makeFile()}>Create</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* New folder */}
      <Dialog open={folderOpen} onOpenChange={setFolderOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New folder</DialogTitle>
            <DialogDescription>Create a folder in {listing.path}.</DialogDescription>
          </DialogHeader>
          <Input
            autoFocus
            placeholder="httpdocs"
            value={newFolder}
            onChange={(e) => setNewFolder(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void makeFolder();
            }}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setFolderOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void makeFolder()}>Create</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Rename */}
      <Dialog open={!!renameItem} onOpenChange={(v) => !v && setRenameItem(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Rename {renameItem?.name}</DialogTitle>
          </DialogHeader>
          <Input
            autoFocus
            value={renameName}
            onChange={(e) => setRenameName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void applyRename();
            }}
          />
          <DialogFooter>
            <Button variant="outline" onClick={() => setRenameItem(null)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={() => void applyRename()} disabled={busy}>
              {busy ? "Renaming…" : "Rename"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Permissions */}
      <Dialog open={!!perm} onOpenChange={(v) => !v && setPerm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Permissions · {perm?.name}</DialogTitle>
            <DialogDescription>
              Mode {((modeBits.u << 6) | (modeBits.g << 3) | modeBits.o).toString(8).padStart(3, "0")}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            {permWho.map((w) => (
              <div key={w.key} className="flex flex-col gap-1.5">
                <Label>{w.label}</Label>
                <div className="flex gap-4">
                  <Check checked={bits(modeBits[w.key], 4)} onChange={(v) => toggleBit(w.key, 4, v)}>
                    Read
                  </Check>
                  <Check checked={bits(modeBits[w.key], 2)} onChange={(v) => toggleBit(w.key, 2, v)}>
                    Write
                  </Check>
                  <Check checked={bits(modeBits[w.key], 1)} onChange={(v) => toggleBit(w.key, 1, v)}>
                    Execute
                  </Check>
                </div>
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPerm(null)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={() => void savePerm()} disabled={busy}>
              {busy ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Upload */}
      <Dialog open={uploadOpen} onOpenChange={(v) => !upBusy && setUploadOpen(v)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Upload to {listing.path}</DialogTitle>
            <DialogDescription>Files are uploaded to the current folder.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <input
              type="file"
              multiple
              disabled={upBusy}
              className="block w-full text-sm text-muted-foreground file:mr-3 file:rounded-lg file:border file:border-input file:bg-background file:px-2.5 file:py-1 file:text-sm file:font-medium hover:file:bg-muted"
              onChange={(e) => {
                const files = Array.from(e.target.files || []);
                if (files.length) void uploadMany(files);
                e.target.value = "";
              }}
            />
            {upItems.length ? (
              <div className="flex flex-col gap-2">
                {upItems.map((it) => (
                  <div key={it.key} className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="truncate" title={it.name}>
                        {it.name}
                      </span>
                      <span
                        className={
                          it.status === "error"
                            ? "text-destructive"
                            : "text-muted-foreground tabular-nums"
                        }
                      >
                        {it.status === "error" ? "failed" : `${it.pct}%`}
                      </span>
                    </div>
                    <Progress value={it.pct} />
                  </div>
                ))}
              </div>
            ) : null}
            {upErr ? <p className="text-sm text-destructive">{upErr}</p> : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => !upBusy && setUploadOpen(false)} disabled={upBusy}>
              {upBusy ? "Uploading…" : "Close"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Remote download */}
      <Dialog open={fetchOpen} onOpenChange={setFetchOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remote download</DialogTitle>
            <DialogDescription>Fetches an HTTP(S) URL into {listing.path}.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Input
              autoFocus
              placeholder="https://example.com/file.zip"
              value={fetchUrl}
              onChange={(e) => setFetchUrl(e.target.value)}
            />
            <Input
              placeholder="optional filename"
              value={fetchName}
              onChange={(e) => setFetchName(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFetchOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={() => void remoteFetch()} disabled={busy}>
              {busy ? "Downloading…" : "Download"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit file */}
      <Dialog open={!!editPath} onOpenChange={(v) => !v && setEditPath("")}>
        <DialogContent className="sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle className="truncate">{editPath || "Edit file"}</DialogTitle>
            {editAbs ? (
              <DialogDescription className="font-mono">{editAbs}</DialogDescription>
            ) : null}
          </DialogHeader>
          <textarea
            value={content}
            onChange={(e) => setContent(e.target.value)}
            spellCheck={false}
            className="h-[60vh] w-full resize-none rounded-lg border border-input bg-transparent p-3 font-mono text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
            onKeyDown={(e) => {
              if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
                e.preventDefault();
                void saveEdit(false);
              }
            }}
          />
          {editErr ? <p className="text-sm text-destructive">{editErr}</p> : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditPath("")} disabled={editBusy}>
              Cancel
            </Button>
            <Button variant="outline" onClick={() => void saveEdit(false)} disabled={editBusy}>
              {editBusy ? "Saving…" : "Save"}
            </Button>
            <Button onClick={() => void saveEdit(true)} disabled={editBusy}>
              Save & Exit
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
