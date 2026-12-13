import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { Flag } from "@/components/Flag";
import { builtinPacks, useI18n, type LanguageInfo } from "@/lib/i18n";

const buttonStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 8,
  height: 32,
  padding: "0 10px",
  borderRadius: 8,
  border: "1px solid rgba(127,127,127,.35)",
  background: "transparent",
  color: "inherit",
  cursor: "pointer",
  font: "inherit",
};

function menuStyle(top: number, right: number): CSSProperties {
  return {
    position: "fixed",
    top,
    right,
    zIndex: 1200,
    minWidth: 200,
    maxHeight: 320,
    overflow: "auto",
    padding: 4,
    borderRadius: 8,
    border: "1px solid rgba(127,127,127,.35)",
    background: "var(--ant-color-bg-elevated, var(--popover, #171512))",
    color: "inherit",
    boxShadow: "0 8px 24px rgba(0,0,0,.18)",
  };
}

function itemStyle(active: boolean): CSSProperties {
  return {
    display: "flex",
    alignItems: "center",
    gap: 8,
    width: "100%",
    height: 32,
    padding: "0 8px",
    border: 0,
    borderRadius: 6,
    background: active ? "rgba(226,120,58,.2)" : "transparent",
    color: "inherit",
    cursor: "pointer",
    font: "inherit",
    textAlign: "left",
    fontWeight: active ? 600 : 400,
  };
}

function useMenu(open: boolean, close: () => void, root: RefObject<HTMLDivElement | null>, menu: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    if (!open) return;
    function onPointer(ev: PointerEvent) {
      const target = ev.target as Node;
      if (root.current?.contains(target) || menu.current?.contains(target)) return;
      close();
    }
    function onKey(ev: KeyboardEvent) {
      if (ev.key === "Escape") close();
    }
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close, root, menu]);
}

function place(button: HTMLButtonElement | null) {
  if (!button) return { top: 0, right: 16 };
  const rect = button.getBoundingClientRect();
  return { top: rect.bottom + 6, right: Math.max(8, window.innerWidth - rect.right) };
}

function Menu({ pos, menuRef, children }: { pos: { top: number; right: number }; menuRef: RefObject<HTMLDivElement | null>; children: ReactNode }) {
  return createPortal(
    <div ref={menuRef} role="listbox" style={menuStyle(pos.top, pos.right)}>
      {children}
    </div>,
    document.body,
  );
}

export function LanguageSwitch() {
  const { t, code, catalog, followsDefault, setLanguage } = useI18n();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, right: 16 });
  const root = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = () => setOpen(false);
  useMenu(open, close, root, menu);
  const languages = catalog?.languages?.length ? catalog.languages : shippedLanguages();
  const current = languages.find((lang) => lang.code === code);
  const name = current?.name || builtinName(code);

  function toggle() {
    setPos(place(button.current));
    setOpen((value) => !value);
  }

  function pick(next: string) {
    setLanguage(next);
    setOpen(false);
  }

  return (
    <div ref={root}>
      <button
        ref={button}
        type="button"
        style={buttonStyle}
        aria-label={t("login.language")}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={toggle}
      >
        <Flag code={code} />
        <span>{name}</span>
      </button>
      {open ? (
        <Menu pos={pos} menuRef={menu}>
          <button type="button" style={itemStyle(followsDefault)} onClick={() => pick("")}>
            <Flag code={catalog?.default || code || "en"} />
            <span>{t("lang.panelDefault")}</span>
          </button>
          {languages.map((lang) => (
            <button key={lang.code} type="button" style={itemStyle(!followsDefault && lang.code === code)} onClick={() => pick(lang.code)}>
              <Flag code={lang.code} />
              <span>{lang.name}</span>
            </button>
          ))}
        </Menu>
      ) : null}
    </div>
  );
}

function shippedLanguages(): LanguageInfo[] {
  const total = Object.keys(builtinPacks.en.messages).length;
  return ["en", "th", "zh", "fr"].map((code) => ({
    code,
    name: builtinPacks[code].name,
    builtin: true,
    overridden: false,
    translated: Object.keys(builtinPacks[code].messages).length,
    total,
  }));
}

function builtinName(code: string) {
  if (code === "th") return "ไทย";
  if (code === "zh") return "简体中文";
  if (code === "fr") return "Français";
  if (code === "en") return "English";
  return code;
}

export function LanguagePicker({
  value,
  onChange,
  ariaLabel,
}: {
  value: string;
  onChange: (code: string) => void;
  ariaLabel: string;
}) {
  const { catalog } = useI18n();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, right: 16 });
  const root = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = () => setOpen(false);
  useMenu(open, close, root, menu);
  const languages = catalog?.languages?.length ? catalog.languages : shippedLanguages();
  const current = languages.find((lang) => lang.code === value);

  return (
    <div ref={root}>
      <button
        ref={button}
        type="button"
        style={buttonStyle}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={!catalog}
        onClick={() => {
          setPos(place(button.current));
          setOpen((next) => !next);
        }}
      >
        <Flag code={value || "en"} />
        <span>{current?.name || builtinName(value || "en")}</span>
      </button>
      {open ? (
        <Menu pos={pos} menuRef={menu}>
          {languages.map((lang) => (
            <button
              key={lang.code}
              type="button"
              style={itemStyle(lang.code === value)}
              onClick={() => {
                onChange(lang.code);
                setOpen(false);
              }}
            >
              <Flag code={lang.code} />
              <span>{lang.name}</span>
            </button>
          ))}
        </Menu>
      ) : null}
    </div>
  );
}
