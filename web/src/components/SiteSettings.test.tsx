import { fireEvent, render, screen } from "@testing-library/react";
import { App as AntdApp } from "antd";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { setPanelTimezone } from "@/lib/panelTime";
import { SiteSettings, type SiteSection, type SiteSettingsSite } from "./SiteSettings";

vi.mock("@/lib/api", () => ({
  api: {
    get: vi.fn(async (url: string) => {
      if (String(url).includes("/config")) {
        return { ok: true, nginx: "server { listen 80; }\n", apache: "", custom: false };
      }
      if (String(url).includes("/php")) {
        return { settings: { memoryLimit: "256M", maxExecutionTime: 60, timezone: "UTC" } };
      }
      return {
        ok: true,
        subject: "test.com",
        issuer: "Test CA",
        notBefore: "2026-01-01T00:00:00Z",
        notAfter: "2027-01-01T00:00:00Z",
        dnsNames: ["test.com", "www.test.com"],
        serial: "abc",
      };
    }),
    post: vi.fn(async (url: string) => {
      if (String(url).includes("/app")) {
        return {
          ok: true,
          composerRoot: "/home/demo/domains/test.com",
          laravel: { hasComposer: true, composerPkgs: [{ name: "laravel/framework", constraint: "^11.0" }] },
        };
      }
      return {};
    }),
  },
}));

const site: SiteSettingsSite = {
  id: 1,
  username: "demo",
  domain: "test.com",
  docRoot: "/home/demo/domains/test.com/public_html",
  phpVersion: "8.3",
  aliases: ["www.test.com"],
  ssl: false,
  kind: "php",
  createdAt: "2025-07-09T16:13:54Z",
};

function renderSettings(section: SiteSection = "domain", extra?: Partial<SiteSettingsSite>) {
  const onPatch = vi.fn(async () => undefined);
  render(
    <AntdApp>
      <SiteSettings
        site={{ ...site, ...extra }}
        section={section}
        busy={false}
        phpVersions={[{ value: "8.3", label: "PHP 8.3" }]}
        publicName
        onClose={() => undefined}
        onPatch={onPatch}
        onIssueSSL={() => undefined}
        onLocalSSL={() => undefined}
        onDisableSSL={() => undefined}
        onGit={() => undefined}
        onLogs={() => undefined}
        onSSH={() => undefined}
        onLaravel={() => undefined}
      />
    </AntdApp>,
  );
  return { onPatch };
}

describe("SiteSettings", () => {
  beforeEach(() => setPanelTimezone("UTC"));

  it("pages the domain list after twenty names", () => {
    const aliases = Array.from({ length: 25 }, (_, i) => `a${i}.test.com`);
    renderSettings("domain", { aliases });
    expect(screen.getByText("a0.test.com")).toBeTruthy();
    expect(screen.queryByText("a24.test.com")).toBeNull();
    expect(screen.getByText("Total 26")).toBeTruthy();
  });

  it("opens on Domain Manager with the primary name locked", () => {
    renderSettings();
    expect(screen.getByRole("button", { name: "Back" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Domains" })).toBeTruthy();
    expect(screen.getByText("Added 2025-07-09 16:13:54")).toBeTruthy();
    expect(screen.getByText("www.test.com")).toBeTruthy();
    expect(screen.getByText("Primary")).toBeTruthy();
    expect(screen.queryByText(/Site modification/)).toBeNull();
  });

  it("loads the nginx file with save ready", async () => {
    renderSettings("config");
    expect(await screen.findByDisplayValue(/listen 80/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Test" })).toBeNull();
    expect(screen.getByRole("button", { name: "Save" })).toHaveProperty("disabled", false);
  });

  it("shows the deployed certificate without a business-certificate tab", async () => {
    renderSettings("ssl", { ssl: true, sslKind: "custom" });
    expect(await screen.findByRole("tab", { name: "Certificate" })).toBeTruthy();
    expect(await screen.findByText(/Other certificate/)).toBeTruthy();
    expect(screen.getByText(/Test CA/)).toBeTruthy();
    expect(screen.getByText(/test.com, www.test.com/)).toBeTruthy();
    expect(screen.getByText("Redirect HTTP to HTTPS")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Disable SSL" })).toBeTruthy();
    expect(screen.queryByRole("tab", { name: "Business certificate" })).toBeNull();
    expect(screen.queryByRole("tab", { name: "Current Certs - [Deployed]" })).toBeNull();
    expect(screen.getByRole("tab", { name: "Let's Encrypt" })).toBeTruthy();
    expect(screen.getByRole("tab", { name: "Paste a certificate" })).toBeTruthy();
  });

  it("switches to PHP and maintenance", () => {
    renderSettings();
    fireEvent.click(screen.getByRole("tab", { name: "PHP" }));
    expect(screen.getByText("memory_limit")).toBeTruthy();
    expect(screen.getByText("upload_max_filesize")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Maintenance" }));
    expect(screen.getByText(/HTTP 503/)).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Hotlink" }));
    expect(screen.getByText("www.test.com")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add" })).toBeTruthy();
  });

  it("explains the nginx cache presets", () => {
    renderSettings("server");
    expect(screen.getByText("Nginx cache")).toBeTruthy();
    expect(screen.getByText(/A cookie from the application is ignored/)).toBeTruthy();
    expect(screen.getByText("Keep a successful page")).toBeTruthy();
    expect(screen.getByText("Never cache these paths")).toBeTruthy();
    expect(screen.getByText(/90% of the disk/)).toBeTruthy();
    expect(screen.getByPlaceholderText("1g")).toBeTruthy();
    expect(screen.getByText(/X-Cache-Status/)).toBeTruthy();
  });

  it("changes the primary domain and renames its folder", async () => {
    const onRename = vi.fn(async () => undefined);
    render(
      <AntdApp>
        <SiteSettings
          site={site}
          section="domain"
          busy={false}
          phpVersions={[{ value: "8.3", label: "PHP 8.3" }]}
          publicName
          onClose={() => undefined}
          onPatch={async () => undefined}
          onIssueSSL={() => undefined}
          onLocalSSL={() => undefined}
          onDisableSSL={() => undefined}
          onGit={() => undefined}
          onLogs={() => undefined}
          onSSH={() => undefined}
          onLaravel={() => undefined}
          onRename={onRename}
        />
      </AntdApp>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Change" }));
    expect(await screen.findByText(/Renames the folder domains\/test.com/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("New domain"), { target: { value: "new.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    expect(onRename).toHaveBeenCalledWith("new.test");
  });

  it("lets Let's Encrypt include a chosen subset when the site has several names", () => {
    const onIssueSSL = vi.fn();
    render(
      <AntdApp>
        <SiteSettings
          site={{ ...site, aliases: ["www.test.com", "shop.test.com"] }}
          section="ssl"
          busy={false}
          phpVersions={[{ value: "8.3", label: "PHP 8.3" }]}
          publicName
          onClose={() => undefined}
          onPatch={async () => undefined}
          onIssueSSL={onIssueSSL}
          onLocalSSL={() => undefined}
          onDisableSSL={() => undefined}
          onGit={() => undefined}
          onLogs={() => undefined}
          onSSH={() => undefined}
          onLaravel={() => undefined}
        />
      </AntdApp>,
    );
    fireEvent.click(screen.getByRole("tab", { name: "Let's Encrypt" }));
    expect(screen.getByRole("checkbox", { name: /Primary/ })).toHaveProperty("disabled", true);
    fireEvent.click(screen.getByRole("checkbox", { name: "shop.test.com" }));
    fireEvent.click(screen.getByRole("button", { name: "Issue Let's Encrypt" }));
    expect(onIssueSSL).toHaveBeenCalledWith(["test.com", "www.test.com"]);
  });

  it("shows composer packages and the composer.json directory", async () => {
    renderSettings("composer");
    expect(screen.getByText("composer.json directory")).toBeTruthy();
    expect(await screen.findByText("laravel/framework")).toBeTruthy();
    expect(screen.getByPlaceholderText("/home/demo/domains/test.com")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Update" }));
    expect(api.post).toHaveBeenCalledWith("/api/sites/1/app", { action: "composer", composer: "update" });
  });
});
