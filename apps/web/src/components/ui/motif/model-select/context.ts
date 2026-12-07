import { createContext, useContext } from "react";
import type { KeyboardEvent } from "react";

export const ModelSelectContext = createContext<{
  selected: string | null | undefined;
  onSelect: (id: string) => void;
  navigate: (event: KeyboardEvent<HTMLElement>) => void;
} | null>(null);

export function useModelSelect() {
  const state = useContext(ModelSelectContext);
  if (!state)
    throw new Error("Model select items require a model select panel.");
  return state;
}
