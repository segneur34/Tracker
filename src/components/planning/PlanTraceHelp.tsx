import type { ReactNode } from 'react';
import { useHelp } from '../helpContext';

/** Liste du « ? » du tracé, lue ici : ouvrir une aide ne redessine pas toute la page. */
export default function PlanTraceHelp({ children }: { children: ReactNode }) {
  return useHelp('plan:trace')?.open ? <ul className="plan-help">{children}</ul> : null;
}
