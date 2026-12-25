import { createContext, useContext } from 'react';
import type { AppTab } from './tabs';

export interface AppNav {
  activeTab: AppTab;
  goToTab: (tab: AppTab) => void;
}

export const NavContext = createContext<AppNav>({ activeTab: 'cv', goToTab: () => {} });

export function useAppNav(): AppNav {
  return useContext(NavContext);
}
