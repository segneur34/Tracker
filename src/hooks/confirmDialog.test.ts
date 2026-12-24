import { describe, expect, it, vi } from 'vitest';
import { createConfirmDesk } from './confirmDialog';

describe('createConfirmDesk', () => {
  it("rien ne part avant « Confirmer », puis une seule fois, même confirmé deux fois", () => {
    const desk = createConfirmDesk();
    const go = vi.fn();
    desk.ask('Supprimer ?', go, { danger: true });
    const question = desk.store.get()!;
    expect(question).toEqual({ message: 'Supprimer ?', danger: true });
    expect(go).not.toHaveBeenCalled();
    desk.answer(question, true);
    desk.answer(question, true);
    expect(go).toHaveBeenCalledTimes(1);
    expect(desk.store.get()).toBeNull();
  });

  it("« Annuler » et la page quittée ne font rien, et une réponse tardive non plus", () => {
    const desk = createConfirmDesk();
    const go = vi.fn();
    desk.ask('Un ?', go);
    const first = desk.store.get()!;
    desk.answer(first, false);
    desk.answer(first, true);
    desk.ask('Deux ?', go);
    const second = desk.store.get()!;
    desk.dismiss();
    desk.answer(second, true);
    expect(go).not.toHaveBeenCalled();
  });

  it('une seconde question pendant la première est refusée, la première garde son action', () => {
    const desk = createConfirmDesk();
    const first = vi.fn();
    const second = vi.fn();
    desk.ask('Un ?', first);
    desk.ask('Deux ?', second);
    expect(desk.store.get()?.message).toBe('Un ?');
    desk.answer(desk.store.get()!, true);
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).not.toHaveBeenCalled();
  });

  it("l'action peut poser à son tour une question", () => {
    const desk = createConfirmDesk();
    const go = vi.fn();
    desk.ask('Un ?', () => desk.ask('Deux ?', go));
    desk.answer(desk.store.get()!, true);
    expect(desk.store.get()?.message).toBe('Deux ?');
    desk.answer(desk.store.get()!, true);
    expect(go).toHaveBeenCalledTimes(1);
  });
});
