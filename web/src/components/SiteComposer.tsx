import { useEffect, useState } from "react";
import { App, Button, Space, Typography } from "antd";
import { AppPackages, type PkgHit, type PkgRow } from "@/components/AppPackages";
import { PathPicker } from "@/components/PathPicker";
import { api } from "@/lib/api";

export type SiteComposerSite = {
  id: number;
  username: string;
  kind?: string;
  options?: { composerRoot?: string };
};

export function SiteComposer({
  site,
  busy,
  onSavePath,
  onSSH,
  onLaravel,
}: {
  site: SiteComposerSite;
  busy?: boolean;
  onSavePath: (path: string) => Promise<unknown> | void;
  onSSH?: () => void;
  onLaravel?: () => void;
}) {
  const { message } = App.useApp();
  const [composerPath, setComposerPath] = useState(site.options?.composerRoot || "");
  const [composerDir, setComposerDir] = useState("");
  const [composerPkgs, setComposerPkgs] = useState<PkgRow[]>([]);
  const [hasComposer, setHasComposer] = useState(false);
  const [composerOut, setComposerOut] = useState("");
  const [composerBusy, setComposerBusy] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setComposerPath(site.options?.composerRoot || "");
  }, [site.id, site.options?.composerRoot]);

  useEffect(() => {
    let stop = false;
    setLoaded(false);
    setComposerBusy(true);
    api
      .post<{ composerRoot?: string; laravel?: { hasComposer?: boolean; composerPkgs?: PkgRow[] } }>(`/api/sites/${site.id}/app`, { action: "packages" })
      .then((out) => {
        if (stop) return;
        setComposerDir(out.composerRoot || "");
        setHasComposer(!!out.laravel?.hasComposer);
        setComposerPkgs(out.laravel?.composerPkgs || []);
      })
      .catch((err: unknown) => {
        if (!stop) message.error(err instanceof Error ? err.message : "Could not read composer.json");
      })
      .finally(() => {
        if (!stop) {
          setComposerBusy(false);
          setLoaded(true);
        }
      });
    return () => {
      stop = true;
    };
  }, [site.id, site.options?.composerRoot, message]);

  async function runComposer(command: string) {
    setComposerBusy(true);
    setComposerOut("");
    try {
      const out = await api.post<{ composerRoot?: string; output?: string; laravel?: { hasComposer?: boolean; composerPkgs?: PkgRow[] } }>(`/api/sites/${site.id}/app`, {
        action: "composer",
        composer: command,
      });
      setComposerOut(out.output || "");
      setHasComposer(!!out.laravel?.hasComposer);
      setComposerPkgs(out.laravel?.composerPkgs || []);
      if (out.composerRoot) setComposerDir(out.composerRoot);
      message.success("Composer finished");
    } catch (err) {
      message.error(err instanceof Error ? err.message : "Composer failed");
    } finally {
      setComposerBusy(false);
    }
  }

  async function searchComposer(query: string): Promise<PkgHit[]> {
    const out = await api.post<{ pkgHits?: PkgHit[] }>(`/api/sites/${site.id}/app`, { action: "pkg-search", name: "composer", composer: query });
    return out.pkgHits || [];
  }

  return (
    <Space direction="vertical" size={12} style={{ width: "100%" }}>
      <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
        Composer runs as {site.username}. Leave the directory empty to use the folder above the document root when composer.json is there.
      </Typography.Paragraph>
      <div>
        <Typography.Text type="secondary">composer.json directory</Typography.Text>
        <Space.Compact style={{ width: "100%", marginTop: 4 }}>
          <PathPicker
            user={site.username || "root"}
            relativeTo={site.username ? `/home/${site.username}` : undefined}
            value={composerPath}
            onChange={setComposerPath}
            dirsOnly
            placeholder={composerDir || "domains/example.com"}
          />
          <Button loading={busy} onClick={() => void onSavePath(composerPath.trim())}>
            Save path
          </Button>
        </Space.Compact>
        {composerDir ? (
          <Typography.Paragraph type="secondary" style={{ marginTop: 8, marginBottom: 0 }}>
            Using {composerDir}
          </Typography.Paragraph>
        ) : null}
      </div>
      {loaded && hasComposer ? (
        <AppPackages
          kind="composer"
          busy={composerBusy}
          packages={composerPkgs}
          onRun={runComposer}
          onSearch={searchComposer}
          onUpdate={(name) => void runComposer(`update ${name}`)}
        />
      ) : null}
      {loaded && !hasComposer ? (
        <Typography.Paragraph style={{ marginBottom: 0 }}>No composer.json in this directory.</Typography.Paragraph>
      ) : null}
      {composerOut ? <pre className="cmd-out">{composerOut}</pre> : null}
      {onSSH || onLaravel ? (
        <Space wrap>
          {onSSH ? <Button onClick={onSSH}>Open SSH</Button> : null}
          {onLaravel ? <Button onClick={onLaravel}>Laravel tools</Button> : null}
        </Space>
      ) : null}
    </Space>
  );
}
