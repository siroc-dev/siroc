import { BrowserRouter } from "react-router-dom";
import { App as AntdApp } from "antd";
import { I18nProvider } from "@/lib/i18n";
import { ThemeProvider } from "@/components/ThemeProvider";
import { App } from "./App";
import { installChunkReload } from "@/lib/chunkReload";
import "./index.css";

installChunkReload();

export function ClassicRoot() {
  return (
    <ThemeProvider>
      <I18nProvider>
        <AntdApp>
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </AntdApp>
      </I18nProvider>
    </ThemeProvider>
  );
}
