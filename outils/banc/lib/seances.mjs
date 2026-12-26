// Banc de test : onglet « fractionné » d'une analyse, une carte par série (lot 330). Les séries y sont repliées à
// l'ouverture (22/12) et n'ont qu'une vue à la fois : un script les déplie, puis choisit la vue qu'il veut lire.
// Usage : `await evaluate(DEPLIER_SEANCES);` une fois l'onglet rendu ; rend le nombre de cartes dépliées.
//         `await evaluate(vueSeries('Tableau'));` ensuite ; rend le nombre de séries passées à cette vue.
//         `await evaluate(choisirRepetition(1));` choisit la répétition de ce numéro dans la première série (vues à barres).

/**
 * Page Enregistrer : ouvre la séance à lancer, repliée depuis le lot 359, pour lire ou régler ses blocs. « sans repli »
 * sur une version d'avant, où elle est toujours ouverte.
 */
export const DEPLIER_SEANCE_A_LANCER = `(async () => {
  const b = document.querySelector('.ivl-fold');
  if (!b) return 'sans repli';
  if (b.getAttribute('aria-expanded') !== 'true') b.click();
  await new Promise((r) => setTimeout(r, 100));
  return b.getAttribute('aria-expanded') === 'true' ? 'ouverte' : 'fermée';
})()`;

/** Déplie les cartes de série une à une, jusqu'à la dernière. */
export const DEPLIER_SEANCES = `(async () => {
  let n = 0;
  for (; n < 30; n++) {
    const b = document.querySelector('.an-carte-panels button[title="Déplier cette série"]');
    if (!b) break;
    b.click();
    await new Promise((r) => setTimeout(r, 150));
  }
  await new Promise((r) => setTimeout(r, 500));
  return n;
})()`;

/** Met chaque série dépliée sur une vue : « Vitesse » (« Allure »), « Cœur », « Courbes » ou « Tableau ». */
export const vueSeries = (nom) => `(async () => {
  const tabs = [...document.querySelectorAll('.an-ivl-modes button')].filter((b) => b.textContent.trim() === ${JSON.stringify(nom)});
  tabs.forEach((b) => b.click());
  await new Promise((r) => setTimeout(r, 600));
  return tabs.length;
})()`;

/** Touche la colonne d'une répétition, dans les barres ou la vue du cœur de la première série. */
export const choisirRepetition = (numero) => `(async () => {
  const b = [...document.querySelectorAll('.an-ivl-graph__cols button')].find((x) => x.getAttribute('aria-label')?.startsWith(${JSON.stringify(`Répétition ${numero},`)}));
  if (!b) return 'absente';
  b.click();
  await new Promise((r) => setTimeout(r, 400));
  return b.getAttribute('aria-label') + (b.getAttribute('aria-pressed') === 'true' ? ' (choisie)' : ' (pas choisie)');
})()`;
