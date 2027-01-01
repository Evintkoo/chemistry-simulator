// A page under the real providers and a memory router, in front of the scripted server.
import type { ReactNode } from "react";
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";
import { renderApp } from "../../../app/testdata/app.tsx";
import type { Routes } from "../../../../../../tests/web/testServer.ts";

export async function renderPage(element: ReactNode, routes: Routes = {}) {
  const root = createRootRoute({ component: () => <>{element}</> });
  const router = createRouter({ routeTree: root, history: createMemoryHistory() });
  const app = await renderApp(<RouterProvider router={router} />, routes);
  return { ...app, at: () => router.state.location };
}
