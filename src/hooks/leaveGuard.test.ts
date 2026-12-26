import { describe, expect, it, vi } from 'vitest';
import { dispatchBack, pushBackLayer, setBackNavigator } from '../platform/backButton';
import { createHistoryGuard, createLeaveDesk, hasUnsavedWork, installLeaveGuard, type LeaveChoice } from './leaveGuard';

describe('fermeture ou rechargement de l\'onglet', () => {
  it('retenu pendant un import, libre sans rien en cours (L4-2)', () => {
    const listeners = new Map<string, (event: { preventDefault: () => void }) => void>();
    vi.stubGlobal('document', { addEventListener: () => undefined });
    vi.stubGlobal('window', { addEventListener: (type: string, listener: (event: { preventDefault: () => void }) => void) => listeners.set(type, listener) });
    try {
      let importing = false;
      installLeaveGuard(() => importing);
      const held = (): boolean => {
        const preventDefault = vi.fn();
        listeners.get('beforeunload')?.({ preventDefault });
        return preventDefault.mock.calls.length > 0;
      };
      expect(hasUnsavedWork()).toBe(false);
      expect(held()).toBe(false);
      importing = true;
      expect(held()).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

/**
 * Historique de navigateur minimal : une pile d'entrées, `back()` qui
 * recule puis prévient (`popstate`) à la demande, comme le navigateur le fait
 * un peu plus tard.
 */
const makeBrowser = (answers: boolean[], canLeave?: (go: () => void) => boolean) => {
  const entries: Array<{ href: string; guard: boolean }> = [{ href: '/a', guard: false }, { href: '/s', guard: false }];
  let at = 1;
  let queued = 0;
  const asked: number[] = [];
  const guard = createHistoryGuard(
    {
      pushGuard: () => {
        entries.splice(at + 1);
        entries.push({ href: entries[at].href, guard: true });
        at += 1;
      },
      back: () => {
        queued += 1;
      },
      onGuard: () => entries[at].guard,
      href: () => entries[at].href,
    },
    (go) => {
      asked.push(at);
      return canLeave ? canLeave(go) : answers.shift() ?? false;
    }
  );
  /** Le navigateur exécute les retours demandés, chacun suivi de son `popstate`. */
  const flush = () => {
    while (queued > 0) {
      queued -= 1;
      if (at > 0) at -= 1;
      guard.popstate();
    }
  };
  return {
    guard,
    asked,
    flush,
    /** Bouton « précédent » de l'utilisateur. */
    userBack: () => {
      queued += 1;
      flush();
    },
    /** Navigation du routeur (lien) : une nouvelle entrée sans marque. */
    navigate: (href: string) => {
      entries.splice(at + 1);
      entries.push({ href, guard: false });
      at += 1;
    },
    /** Navigation du routeur en remplacement (`replace`). */
    replace: (href: string) => {
      entries[at] = { href, guard: false };
    },
    /** Adresses où « précédent » peut mener, page courante comprise. */
    reachable: () => entries.slice(0, at + 1).map((e) => e.href),
    here: () => ({ ...entries[at], at, length: entries.length }),
  };
};

describe('createHistoryGuard', () => {
  it('pose une seule entrée garde, même armée deux fois', () => {
    const b = makeBrowser([]);
    b.guard.arm();
    b.guard.arm();
    expect(b.here()).toEqual({ href: '/s', guard: true, at: 2, length: 3 });
  });

  it('retour refusé : on reste sur la page, la garde est remise', () => {
    const b = makeBrowser([false, false]);
    b.guard.arm();
    b.userBack();
    expect(b.here()).toEqual({ href: '/s', guard: true, at: 2, length: 3 });
    b.userBack();
    expect(b.asked).toHaveLength(2);
    expect(b.here().href).toBe('/s');
  });

  it('retour accepté : on part vraiment, une entrée de plus en arrière', () => {
    const b = makeBrowser([true]);
    b.guard.arm();
    b.userBack();
    expect(b.here().href).toBe('/a');
    expect(b.here().guard).toBe(false);
    // L'avertissement levé après coup ne touche plus à l'historique.
    b.guard.disarm();
    b.flush();
    expect(b.here().href).toBe('/a');
  });

  it('levée propre (Enregistrer, Annuler) : la garde est retirée sans question', () => {
    const b = makeBrowser([]);
    b.guard.arm();
    b.guard.disarm();
    b.flush();
    expect(b.here()).toEqual({ href: '/s', guard: false, at: 1, length: 3 });
    expect(b.asked).toHaveLength(0);
    // Un retour ensuite part sans demander.
    b.userBack();
    expect(b.here().href).toBe('/a');
    expect(b.asked).toHaveLength(0);
  });

  it('départ choisi sur la page (« Enregistrer ») : fait une fois la garde retirée, la page ne reste pas dessous', () => {
    const b = makeBrowser([]);
    const steps: string[] = [];
    b.guard.arm();
    b.guard.disarm(() => steps.push(`${b.here().href}, garde ${b.here().guard}`));
    expect(steps).toEqual([]);
    b.flush();
    expect(steps).toEqual(['/s, garde false']);
    // Une seule fois, et aussitôt sans garde posée.
    b.userBack();
    expect(steps).toHaveLength(1);
    b.guard.disarm(() => steps.push('direct'));
    expect(steps).toEqual(['/s, garde false', 'direct']);
  });

  it('session changée de module : l\'ancienne analyse n\'est plus dans l\'historique (L5-4)', () => {
    let yes = (): void => undefined;
    const desk = createLeaveDesk((_, onYes) => { yes = onYes; });
    const b = makeBrowser([], desk.canLeave);
    desk.set({ message: 'Quitter ?', discard: () => undefined });
    b.guard.arm();
    // `askToReplacePage` : la question, la garde retirée, puis le remplacement.
    desk.leave(() => b.guard.disarm(() => b.replace('/velo')));
    expect(b.reachable()).toEqual(['/a', '/s', '/s']);
    yes();
    b.flush();
    expect(b.reachable()).toEqual(['/a', '/velo']);
    b.userBack();
    expect(b.here().href).toBe('/a');
  });

  it('levée puis reposée avant le retrait : la garde est remise en tête', () => {
    const b = makeBrowser([false]);
    b.guard.arm();
    b.guard.disarm();
    b.guard.arm();
    b.flush();
    expect(b.here()).toEqual({ href: '/s', guard: true, at: 2, length: 3 });
    b.userBack();
    expect(b.asked).toHaveLength(1);
    expect(b.here().href).toBe('/s');
  });

  it('levée puis reposée après le retrait : une garde, pas deux', () => {
    const b = makeBrowser([]);
    b.guard.arm();
    b.guard.disarm();
    b.flush();
    b.guard.arm();
    expect(b.here()).toEqual({ href: '/s', guard: true, at: 2, length: 3 });
  });

  it('départ par un lien : la garde reste dessous et se traverse sans question au retour', () => {
    const b = makeBrowser([]);
    b.guard.arm();
    b.navigate('/liste');
    b.guard.disarm();
    b.flush();
    expect(b.here()).toEqual({ href: '/liste', guard: false, at: 3, length: 4 });
    b.userBack();
    expect(b.here()).toEqual({ href: '/s', guard: false, at: 1, length: 4 });
    expect(b.asked).toHaveLength(0);
  });

  it('un popstate sans garde posée ne fait rien', () => {
    const b = makeBrowser([]);
    b.userBack();
    expect(b.here().href).toBe('/a');
    expect(b.asked).toHaveLength(0);
  });
});

describe('createLeaveDesk, question de confirmation', () => {
  it('sans avertissement, on part tout de suite sans question', () => {
    const confirm = vi.fn();
    const go = vi.fn();
    createLeaveDesk(confirm).leave(go);
    expect(go).toHaveBeenCalledTimes(1);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('refusée, on reste et rien n\'est abandonné ; acceptée, le brouillon l\'est, puis on part', () => {
    const answers = [false, true];
    const desk = createLeaveDesk((_, onYes) => { if (answers.shift()) onYes(); });
    const steps: string[] = [];
    desk.set({ message: 'Quitter ?', discard: () => steps.push('abandonné') });
    desk.leave(() => steps.push('parti'));
    expect(steps).toEqual([]);
    expect(desk.current()).not.toBeNull();
    desk.leave(() => steps.push('parti'));
    expect(steps).toEqual(['abandonné', 'parti']);
    expect(desk.current()).toBeNull();
  });

  /** Garde à question : la réponse est donnée plus tard par `yes`. */
  const makeQuestionPage = () => {
    let yes: (() => void) | null = null;
    const asked: string[] = [];
    const desk = createLeaveDesk((message, onYes) => {
      asked.push(message);
      yes = onYes;
    });
    return { desk, asked, yes: () => yes?.() };
  };

  it('retour d\'Android : retenu, puis on remonte une fois, le brouillon abandonné, seulement après le « oui »', () => {
    const p = makeQuestionPage();
    const discard = vi.fn();
    const navigate = vi.fn(() => true);
    const remove = setBackNavigator(navigate);
    p.desk.set({ message: 'Quitter ?', discard });
    expect(dispatchBack(p.desk.canLeave)).toBe('held');
    expect(discard).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    p.yes();
    expect(discard).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenCalledTimes(1);
    remove();
  });

  it('retour du navigateur : la garde est remise, puis le « oui » recule d\'une page, pas de deux', () => {
    const p = makeQuestionPage();
    const discard = vi.fn();
    p.desk.set({ message: 'Quitter ?', discard });
    const b = makeBrowser([], p.desk.canLeave);
    b.guard.arm();
    b.userBack();
    expect(b.here()).toEqual({ href: '/s', guard: true, at: 2, length: 3 });
    expect(discard).not.toHaveBeenCalled();
    p.yes();
    b.flush();
    expect(b.here()).toEqual({ href: '/a', guard: false, at: 0, length: 3 });
    expect(discard).toHaveBeenCalledTimes(1);
  });

  it('avertissement changé pendant la question : le nouveau redemande, rien n\'est abandonné ; levé, on part', () => {
    const p = makeQuestionPage();
    const discard = vi.fn();
    const go = vi.fn();
    p.desk.set({ message: 'Vent ?', discard });
    p.desk.leave(go);
    p.desk.set({ message: 'Vent, notes ?', discard });
    p.yes();
    expect(p.asked).toEqual(['Vent ?', 'Vent, notes ?']);
    expect(go).not.toHaveBeenCalled();
    p.desk.clear();
    p.yes();
    expect(go).toHaveBeenCalledTimes(1);
    expect(discard).not.toHaveBeenCalled();
  });
});

describe('nom et brouillon de la session en attente ensemble (L5-3)', () => {
  /** Une page aux deux avertissements ; `answer` répond à la question ouverte. */
  const makePage = () => {
    const lost: string[] = [];
    const asked: string[] = [];
    let yes: (() => void) | null = null;
    const desk = createLeaveDesk((message, onYes) => {
      asked.push(message);
      yes = onYes;
    });
    const draft = { message: 'Brouillon ?', discard: () => { lost.push('brouillon'); } };
    const name = { message: 'Nom ?', discard: () => { lost.push('nom'); } };
    desk.set(draft);
    desk.set(name);
    return {
      desk, draft, name, asked, lost,
      answer: (ok: boolean) => {
        const go = yes;
        yes = null;
        if (ok) go?.();
      },
    };
  };

  it('chacun pose sa question ; on ne part, et rien n\'est abandonné, qu\'après les deux « oui »', () => {
    const p = makePage();
    const go = vi.fn(() => expect(p.lost).toEqual(['brouillon', 'nom']));
    p.desk.leave(go);
    expect(p.asked).toEqual(['Nom ?']);
    p.answer(true);
    expect(p.asked).toEqual(['Nom ?', 'Brouillon ?']);
    expect(p.lost).toEqual([]);
    expect(go).not.toHaveBeenCalled();
    p.answer(true);
    expect(go).toHaveBeenCalledTimes(1);
    expect(p.desk.current()).toBeNull();
  });

  it('second refusé : on reste, le nom tapé et le brouillon intacts, et le départ suivant redemande les deux', () => {
    const p = makePage();
    const go = vi.fn();
    p.desk.leave(go);
    p.answer(true);
    p.answer(false);
    expect(p.lost).toEqual([]);
    expect(go).not.toHaveBeenCalled();
    p.desk.leave(go);
    p.answer(true);
    expect(p.asked).toEqual(['Nom ?', 'Brouillon ?', 'Nom ?', 'Brouillon ?']);
  });

  it('nom validé ou annulé : la question du brouillon reste, et l\'inverse', () => {
    const p = makePage();
    p.desk.clear(p.name);
    expect(p.desk.current()).toBe(p.draft);
    p.desk.leave(vi.fn());
    expect(p.asked).toEqual(['Brouillon ?']);
    const q = makePage();
    q.desk.clear(q.draft);
    q.desk.leave(vi.fn());
    expect(q.asked).toEqual(['Nom ?']);
  });

  it('retour d\'Android : retenu, puis on remonte une seule fois', () => {
    const p = makePage();
    const navigate = vi.fn(() => true);
    const remove = setBackNavigator(navigate);
    expect(dispatchBack(p.desk.canLeave)).toBe('held');
    p.answer(true);
    expect(navigate).not.toHaveBeenCalled();
    p.answer(true);
    expect(navigate).toHaveBeenCalledTimes(1);
    remove();
  });

  it('retour du navigateur : une page en arrière après les deux « oui », pas deux', () => {
    const p = makePage();
    const b = makeBrowser([], p.desk.canLeave);
    b.guard.arm();
    b.userBack();
    p.answer(true);
    b.flush();
    expect(b.here()).toEqual({ href: '/s', guard: true, at: 2, length: 3 });
    p.answer(true);
    b.flush();
    expect(b.here()).toEqual({ href: '/a', guard: false, at: 0, length: 3 });
  });
});

/**
 * Une page à fenêtre et les trois sortes de départ. `depart` le demande ; `choice` est la fenêtre ouverte (`null` :
 * fermée) ; `page` dit où l'on est ; `lost`, combien de fois l'itinéraire en cours a été supprimé.
 */
const makeWindowPage = (kind: 'lien' | 'retour d\'Android' | 'retour du navigateur') => {
  const confirm = vi.fn((_: string, onYes: () => void) => onYes());
  const desk = createLeaveDesk(confirm);
  const state = { choice: null as LeaveChoice | null, lost: 0 };
  desk.set({ ask: (choice) => { state.choice = choice; }, discard: () => { state.lost += 1; } });
  const browser = makeBrowser([], desk.canLeave);
  browser.guard.arm();
  let navigated: string | null = null;
  const depart = (): void => {
    if (kind === 'lien') desk.leave(() => browser.navigate('/a'));
    else if (kind === 'retour du navigateur') browser.userBack();
    else {
      const remove = setBackNavigator(() => {
        navigated = '/a';
        return true;
      });
      expect(dispatchBack(desk.canLeave)).toBe('held');
      // Le choix vient plus tard : la page du dessus est lue à ce moment-là.
      cleanup.push(remove);
    }
  };
  const cleanup: Array<() => void> = [];
  return {
    desk, confirm, state, browser, depart,
    page: () => {
      browser.flush();
      return kind === 'retour d\'Android' ? navigated ?? '/s' : browser.here().href;
    },
    done: () => cleanup.forEach((fn) => fn()),
  };
};

describe.each(['lien', 'retour d\'Android', 'retour du navigateur'] as const)('fenêtre à trois issues, %s', (kind) => {
  it('le départ est retenu tant que la fenêtre n\'a pas répondu ; fermée, on reste et le suivant redemande', () => {
    const p = makeWindowPage(kind);
    p.depart();
    expect(p.state.choice).not.toBeNull();
    expect(p.page()).toBe('/s');
    p.state.choice = null;
    expect(p.desk.current()).not.toBeNull();
    p.depart();
    expect(p.state.choice).not.toBeNull();
    expect(p.page()).toBe('/s');
    expect(p.state.lost).toBe(0);
    expect(p.confirm).not.toHaveBeenCalled();
    p.done();
  });

  it('« Garder pour plus tard » : on part, rien n\'est supprimé', () => {
    const p = makeWindowPage(kind);
    p.depart();
    p.state.choice?.keep();
    expect(p.page()).toBe('/a');
    expect(p.state.lost).toBe(0);
    expect(p.desk.current()).toBeNull();
    p.done();
  });

  it('« Supprimer » : supprimé une fois, avant le départ', () => {
    const p = makeWindowPage(kind);
    p.depart();
    p.state.choice?.discard();
    expect(p.state.lost).toBe(1);
    expect(p.page()).toBe('/a');
    p.done();
  });
});

describe('fenêtre à trois issues, historique et touche retour', () => {
  it('retour du navigateur retenu : la garde est remise, puis le départ choisi recule d\'une page, pas de deux', () => {
    const p = makeWindowPage('retour du navigateur');
    p.depart();
    expect(p.browser.here()).toEqual({ href: '/s', guard: true, at: 2, length: 3 });
    p.state.choice?.keep();
    p.browser.flush();
    expect(p.browser.here()).toEqual({ href: '/a', guard: false, at: 0, length: 3 });
    // La page démontée lève son avertissement après coup : l'historique ne bouge plus.
    p.browser.guard.disarm();
    p.browser.flush();
    expect(p.browser.here().at).toBe(0);
  });

  it('retour d\'Android fenêtre ouverte : elle se ferme, on reste, sans nouvelle question', () => {
    const p = makeWindowPage('retour d\'Android');
    p.depart();
    const first = p.state.choice;
    const close = vi.fn(() => { p.state.choice = null; });
    pushBackLayer(close);
    expect(dispatchBack(p.desk.canLeave)).toBe('layer');
    expect(close).toHaveBeenCalledTimes(1);
    expect(first).not.toBeNull();
    expect(p.state.choice).toBeNull();
    expect(p.page()).toBe('/s');
    p.done();
  });

  it('avertissement levé par sa page : un autre, posé depuis, reste en place', () => {
    const desk = createLeaveDesk(() => undefined);
    const first = { message: 'un', discard: () => undefined };
    const second = { message: 'deux', discard: () => undefined };
    desk.set(first);
    desk.set(second);
    desk.clear(first);
    expect(desk.current()).toBe(second);
    desk.clear();
    expect(desk.current()).toBeNull();
  });
});
