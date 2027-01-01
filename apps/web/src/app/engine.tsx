// Whether the engine is there, as the last heartbeat said, and the one sentence that tells it.
import { createContext, useContext } from "react";
import "./engine.css";

export const ENGINE_DOWN = "The engine is not running. New runs wait until it is back.";

export const EngineContext = createContext(false);
export const useEngineDown = (): boolean => useContext(EngineContext);

/** Below the top bar of every page. */
export function EngineNotice() {
  return useEngineDown() ? <p role="status" className="engine-down">{ENGINE_DOWN}</p> : null;
}
