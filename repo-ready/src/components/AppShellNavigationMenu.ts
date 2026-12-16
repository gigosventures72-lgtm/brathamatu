import { createContext, useContext } from "react";

export type AppShellNavigationMenu = {
  isOpen: boolean;
  open: () => void;
};

export const AppShellNavigationMenuContext = createContext<AppShellNavigationMenu | null>(null);

export function useAppShellNavigationMenu() {
  const menu = useContext(AppShellNavigationMenuContext);
  if (!menu) throw new Error("The navigation menu is only available inside AppShell.");
  return menu;
}
