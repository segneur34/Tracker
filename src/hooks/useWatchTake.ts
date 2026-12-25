import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { analysisPath, sessionFamily } from '../core/parentPage';
import type { SportFamily } from '../core/sportProfiles';
import type { WatchMemorySpan } from '../library/watchIntake';
import { askThen } from './confirmDialog';
import { askToLeave } from './leaveGuard';
import { analysisOriginOf } from './useLibraryNavigation';
import { librarySession, takeWatchSession, useLibrarySelector, watchOfferNow, watchTakeRequest } from './useSessionLibrary';

/**
 * « Prendre celle de la montre » (lot 341), d'un bandeau ou de la bande d'une analyse : la question, l'échange
 * (`hooks/sessionLibrary/watchTake.ts`), puis l'analyse de la nouvelle session.
 */

/** Module d'une session à classer : aucun n'est plus juste qu'un autre. */
const UNCLASSIFIED_FAMILY: SportFamily = 'course';

/** Temps que la montre a de plus que le téléphone sur cette sortie, en secondes ; `null` s'il n'y a rien, ou plus rien, à prendre. */
export const useWatchExtraS = (span: WatchMemorySpan): number | null => useLibrarySelector(() => watchOfferNow(span)?.extraS ?? null);

/** Parmi ces sorties de la montre, la première à proposer ; `null` sinon. */
export const useOfferedSpan = <T extends WatchMemorySpan>(spans: readonly T[]): T | null =>
  useLibrarySelector(() => spans.find((span) => watchOfferNow(span) !== null) ?? null);

/** Demande, échange, puis ouvre la nouvelle session ; `busy` : la question acceptée, l'échange est en route. */
export const useWatchTake = (): { busy: boolean; take: (span: WatchMemorySpan) => void } => {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  const open = useCallback((file: string) => askToLeave(() => {
    // Lue maintenant : la page a pu changer pendant l'échange. L'analyse de la session partie est remplacée, sans retour vers elle.
    const { search } = window.location;
    const shown = new URLSearchParams(search).get('session');
    navigate(analysisPath(sessionFamily(librarySession(file), UNCLASSIFIED_FAMILY), file, analysisOriginOf(search)),
      { replace: shown !== null && librarySession(shown) === undefined });
  }), [navigate]);

  const take = useCallback((span: WatchMemorySpan) => {
    void watchTakeRequest(span).then((question) => {
      if (question === null) return;
      askThen(question, () => {
        setBusy(true);
        void takeWatchSession(span).then((file) => {
          setBusy(false);
          if (file !== null) open(file);
        });
      });
    });
  }, [open]);

  return { busy, take };
};
