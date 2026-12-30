// Pages read and write URL search keys, so their tests render them inside a memory router.
import type { ReactNode } from "react";
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from "@tanstack/react-router";

export function inRouter(el: ReactNode, url = "/") {
  const history = createMemoryHistory({ initialEntries: [url] });
  const router = createRouter({ routeTree: createRootRoute({ component: () => <>{el}</> }), history });
  return { history, element: <RouterProvider router={router as never} /> };
}
