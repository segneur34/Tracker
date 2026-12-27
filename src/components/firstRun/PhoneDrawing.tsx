import type { ReactNode } from 'react';

/** Un téléphone dessiné, avec ce qu'on y voit au même moment. Un repère pour l'œil : la phrase à côté dit tout. */
function PhoneDrawing({ children }: { children: ReactNode }) {
  return (
    <div className="first-run__phone" aria-hidden="true">
      <span className="first-run__phone-logo">Tracker</span>
      {children}
    </div>
  );
}

export default PhoneDrawing;
