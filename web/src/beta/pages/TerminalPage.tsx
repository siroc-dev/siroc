import { useCallback, useEffect, useRef, useState } from "react";
import { Copy, ClipboardPaste } from "lucide-react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";

import { api } from "@/lib/api";
import { Badge } from "@/beta/components/ui/badge";
import { Button } from "@/beta/components/ui/button";
import { Label } from "@/beta/components/ui/label";
import { NativeSelect } from "@/beta/components/ui/native-select";

type Account = { username: string };

type TermStatus = "connecting" | "online" | "offline";

const TERM_FONT = 'Consolas, "Liberation Mono", Menlo, Monaco, "Courier New", monospace';

function BetaTerminal({ user }: { user: string }) {
  const host = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const [status, setStatus] = useState<TermStatus>("connecting");

  const copySelection = useCallback(async () => {
    const text = termRef.current?.getSelection() || "";
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      /* ignore clipboard errors */
    }
  }, []);

  const pasteClipboard = useCallback(async () => {
    const term = termRef.current;
    if (!term) return;
    try {
      const text = await navigator.clipboard.readText();
      if (text) term.paste(text);
    } catch {
      /* allow clipboard access or use Ctrl+Shift+V */
    }
  }, []);

  const copyRef = useRef(copySelection);
  const pasteRef = useRef(pasteClipboard);
  copyRef.current = copySelection;
  pasteRef.current = pasteClipboard;

  useEffect(() => {
    if (!host.current || !user) return;
    const term = new Terminal({
      cursorBlink: true,
      fontSize: 14,
      fontFamily: TERM_FONT,
      letterSpacing: 0,
      lineHeight: 1,
      theme: {
        background: "#0f172a",
        foreground: "#e2e8f0",
        cursor: "#a5b4fc",
        selectionBackground: "#4f46e580",
        black: "#0f172a",
        red: "#f87171",
        green: "#4ade80",
        yellow: "#facc15",
        blue: "#818cf8",
        magenta: "#c084fc",
        cyan: "#22d3ee",
        white: "#e2e8f0",
        brightBlack: "#64748b",
        brightRed: "#fca5a5",
        brightGreen: "#86efac",
        brightYellow: "#fde047",
        brightBlue: "#a5b4fc",
        brightMagenta: "#d8b4fe",
        brightCyan: "#67e8f9",
        brightWhite: "#f8fafc",
      },
      scrollback: 5000,
      allowProposedApi: false,
      macOptionIsMeta: true,
      rightClickSelectsWord: false,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host.current);
    termRef.current = term;

    const proto = location.protocol === "https:" ? "wss" : "ws";
    const q = new URLSearchParams({
      user,
      cols: String(term.cols || 120),
      rows: String(term.rows || 32),
    });
    if (user === "root") q.set("root", "1");
    const ws = new WebSocket(`${proto}://${location.host}/api/term?${q.toString()}`);
    ws.binaryType = "arraybuffer";
    setStatus("connecting");

    const sendJSON = (payload: object) => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
    };

    const applyFit = () => {
      try {
        fit.fit();
      } catch {
        return;
      }
      sendJSON({ type: "resize", cols: term.cols, rows: term.rows });
    };

    let fitTimer = 0;
    const scheduleFit = () => {
      window.clearTimeout(fitTimer);
      fitTimer = window.setTimeout(applyFit, 80);
    };

    ws.onopen = () => {
      setStatus("online");
      applyFit();
    };
    ws.onclose = () => {
      setStatus("offline");
      term.write("\r\n\x1b[90m[session closed]\x1b[0m\r\n");
    };
    ws.onerror = () => setStatus("offline");
    ws.onmessage = (ev) => {
      if (typeof ev.data === "string") term.write(ev.data);
      else term.write(new Uint8Array(ev.data as ArrayBuffer));
    };

    const dataSub = term.onData((d) => sendJSON({ type: "in", data: d }));
    term.attachCustomKeyEventHandler((ev) => {
      if (ev.type !== "keydown") return true;
      const mod = ev.ctrlKey || ev.metaKey;
      if (mod && ev.shiftKey && ev.key.toLowerCase() === "c") {
        ev.preventDefault();
        void copyRef.current();
        return false;
      }
      if (mod && !ev.shiftKey && ev.key.toLowerCase() === "c" && term.hasSelection()) {
        ev.preventDefault();
        void copyRef.current();
        return false;
      }
      if (mod && ev.key.toLowerCase() === "v") {
        ev.preventDefault();
        void pasteRef.current();
        return false;
      }
      if (ev.shiftKey && ev.key === "Insert") {
        ev.preventDefault();
        void pasteRef.current();
        return false;
      }
      return true;
    });

    const ro = new ResizeObserver(() => scheduleFit());
    ro.observe(host.current);
    window.addEventListener("resize", scheduleFit);
    const ping = window.setInterval(() => sendJSON({ type: "ping" }), 25000);
    const fontsReady = document.fonts ? document.fonts.ready : Promise.resolve();
    void fontsReady.then(() => {
      requestAnimationFrame(() => {
        applyFit();
        requestAnimationFrame(applyFit);
      });
    });

    return () => {
      window.clearTimeout(fitTimer);
      window.clearInterval(ping);
      window.removeEventListener("resize", scheduleFit);
      ro.disconnect();
      dataSub.dispose();
      ws.close();
      term.dispose();
      termRef.current = null;
    };
  }, [user]);

  const statusLabel =
    status === "online" ? "Connected" : status === "connecting" ? "Connecting" : "Disconnected";

  return (
    <div className="flex flex-1 flex-col gap-2 overflow-hidden rounded-xl border border-border bg-card p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={status === "online" ? "default" : "outline"}>{statusLabel}</Badge>
        <Button variant="outline" size="sm" onClick={() => void copySelection()}>
          <Copy data-icon="inline-start" />
          Copy
        </Button>
        <Button variant="outline" size="sm" onClick={() => void pasteClipboard()}>
          <ClipboardPaste data-icon="inline-start" />
          Paste
        </Button>
        <span className="text-xs text-muted-foreground">
          Ctrl+Shift+C / Ctrl+Shift+V · select then Ctrl+C copies
        </span>
      </div>
      <div
        className="flex-1 overflow-hidden rounded-lg"
        style={{ background: "#0f172a", minHeight: 320 }}
      >
        <div ref={host} className="size-full" />
      </div>
    </div>
  );
}

export function TerminalPage() {
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [admin, setAdmin] = useState(false);
  const [user, setUser] = useState("");
  const [session, setSession] = useState(0);
  const [ready, setReady] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    let stop = false;
    void Promise.all([
      api.get<Account[]>("/api/accounts"),
      api.get<{ admin?: boolean }>("/api/me").catch(() => ({ admin: false })),
    ])
      .then(([a, me]) => {
        if (stop) return;
        const isAdmin = !!me.admin;
        setAccounts(a);
        setAdmin(isAdmin);
        if (a[0]) setUser(a[0].username);
        else if (isAdmin) setUser("root");
      })
      .catch((e) => !stop && setErr(e instanceof Error ? e.message : "Request failed"))
      .finally(() => !stop && setReady(true));
    return () => {
      stop = true;
    };
  }, []);

  return (
    <div className="flex flex-col gap-4" style={{ height: "calc(100vh - 160px)", minHeight: 480 }}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          SSH login shell as the selected Linux user. Copy and paste from the toolbar or keyboard
          shortcuts.
        </p>
        <div className="flex items-end gap-2">
          <div className="flex flex-col gap-1">
            <Label htmlFor="term-user">Account</Label>
            <NativeSelect
              id="term-user"
              className="min-w-52"
              value={user}
              onChange={(e) => setUser(e.target.value)}
            >
              {admin ? <option value="root">System (root)</option> : null}
              {accounts.map((a) => (
                <option key={a.username} value={a.username}>
                  {a.username}
                </option>
              ))}
            </NativeSelect>
          </div>
          <Button
            variant="outline"
            disabled={!user}
            onClick={() => setSession((n) => n + 1)}
          >
            Reconnect
          </Button>
        </div>
      </div>

      {err ? <p className="text-sm text-destructive">{err}</p> : null}

      {!ready ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : user ? (
        <BetaTerminal key={`${user}-${session}`} user={user} />
      ) : (
        <p className="text-sm text-muted-foreground">Create a hosting account first.</p>
      )}
    </div>
  );
}
