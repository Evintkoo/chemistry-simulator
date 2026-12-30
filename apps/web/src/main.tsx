import { createRoot } from "react-dom/client";
import { RouterProvider } from "@tanstack/react-router";
import "../../../packages/design-tokens/theme.css";
import { AppProviders } from "./app/providers.tsx";
import { applyRootAttributes, rootAttributes } from "./app/rootAttributes.ts";
import { createAppRouter } from "./app/router.tsx";

// Before the first render, so that there is no flash of the wrong accent and no inline script.
applyRootAttributes(document.documentElement, rootAttributes(location.pathname, null));

const root = document.getElementById("root");
if (!root) throw new Error("#root is missing");
const router = createAppRouter();
createRoot(root).render(
  <AppProviders onRefresh={location.reload.bind(location)}>
    <RouterProvider router={router} />
  </AppProviders>,
);
