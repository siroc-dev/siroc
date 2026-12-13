import "@/beta/index.css";
import { ThemeProvider } from "@/beta/components/theme-provider";
import { BetaApp } from "@/beta/BetaApp";
import { I18nProvider } from "@/lib/i18n";

export function BetaRoot() {
  return (
    <ThemeProvider defaultTheme="dark" storageKey="siroc.beta.theme">
      <I18nProvider>
        <BetaApp />
      </I18nProvider>
    </ThemeProvider>
  );
}
