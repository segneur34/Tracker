// Banc de test : onglet « fractionné » d'une analyse. Les séances y sont repliées à l'ouverture (22/12) : un script
// qui lit le tableau, les graphes ou les chiffres d'une séance les déplie d'abord.
// Usage : `await evaluate(DEPLIER_SEANCES);` une fois l'onglet rendu ; rend le nombre de titres touchés.

/** Touche les titres repliés un à un (un titre ouvre sa séance dans les trois panneaux), jusqu'au dernier. */
export const DEPLIER_SEANCES = `(async () => {
  let n = 0;
  for (; n < 30; n++) {
    const b = document.querySelector('.an-carte-panels button[title="Déplier cette séance"]');
    if (!b) break;
    b.click();
    await new Promise((r) => setTimeout(r, 150));
  }
  await new Promise((r) => setTimeout(r, 500));
  return n;
})()`;
