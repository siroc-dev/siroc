// Switch back to the classic (Ant Design) UI and land on a specific route.
// Beta and classic are separate bundles toggled by localStorage + full reload,
// so any section the beta UI does not implement yet falls back to classic here.
export function goClassic(path: string) {
  localStorage.removeItem("siroc.ui");
  window.location.assign(path);
}
