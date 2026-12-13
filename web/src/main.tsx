import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

const root = createRoot(document.getElementById("root")!);

if (localStorage.getItem("siroc.ui") === "beta") {
  void import("@/beta/BetaRoot").then(({ BetaRoot }) =>
    root.render(
      <StrictMode>
        <BetaRoot />
      </StrictMode>,
    ),
  );
} else {
  void import("@/ClassicRoot").then(({ ClassicRoot }) =>
    root.render(
      <StrictMode>
        <ClassicRoot />
      </StrictMode>,
    ),
  );
}
