import { describe, expect, it } from "vitest";
import fr from "@i18n/fr.json";
import th from "@i18n/th.json";
import zh from "@i18n/zh.json";
import { builtinPacks, translate } from "./i18n";

describe("translate", () => {
  it("falls back to English when a string is missing", () => {
    expect(translate(undefined, builtinPacks.en.messages, "nav.dashboard")).toBe("Dashboard");
    expect(translate({ "shell.installing": "" }, builtinPacks.en.messages, "shell.installing", { name: "nginx" })).toBe(
      "Installing nginx",
    );
  });

  it("returns Thai, Chinese, and French for shipped packs", () => {
    expect(translate(th.messages, builtinPacks.en.messages, "nav.dashboard")).toBe("แดชบอร์ด");
    expect(translate(zh.messages, builtinPacks.en.messages, "login.submit")).toBe("登录");
    expect(translate(fr.messages, builtinPacks.en.messages, "login.submit")).toBe("Connexion");
    expect(translate(builtinPacks.en.messages, builtinPacks.en.messages, "shell.installing", { name: "nginx" })).toBe(
      "Installing nginx",
    );
  });
});
