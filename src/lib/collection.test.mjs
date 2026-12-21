import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ajouter, ajouterPlusieurs, modifier, supprimer, acheter, fusionner, compterExemplaires, exemplairesPossedes, modifierPlusieurs, supprimerPlusieurs, apercuModification, champsPerdus, remettreEnWishlist, apercuRemiseEnWishlist } from './collection.js';

const BASE = { numero: '75192-1', nom: 'Faucon', theme: 'Star Wars', annee: 2017, pieces: 7541, statut: 'possédé', etat: 'scellé' };

test('ajouter attribue un id et une date, et ignore l\'id fourni', () => {
  const { sets, ajoute } = ajouter([], { ...BASE, id: 'impose' }, '2026-11-03T10:00:00.000Z');
  assert.equal(sets.length, 1);
  assert.notEqual(ajoute.id, 'impose');
  assert.equal(ajoute.dateAjout, '2026-11-03T10:00:00.000Z');
});

test('ajouter refuse un numéro invalide sans toucher la liste', () => {
  const avant = [];
  const r = ajouter(avant, { ...BASE, numero: 'zzz' });
  assert.equal(r.ajoute, null);
  assert.equal(r.sets, avant);
});

test('deux exemplaires du même set sont deux fiches', () => {
  let { sets } = ajouter([], BASE);
  ({ sets } = ajouter(sets, BASE));
  assert.equal(sets.length, 2);
  assert.equal(compterExemplaires(sets, '75192-1'), 2);
  assert.equal(compterExemplaires(sets, '10294-1'), 0);
});

test('modifier change la fiche voulue et pas les autres', () => {
  let { sets } = ajouter([], BASE);
  ({ sets } = ajouter(sets, { ...BASE, numero: '10294-1', nom: 'Titanic' }));
  const id = sets[0].id;
  const apres = modifier(sets, id, { etat: 'monté', notes: 'sur l\'étagère' });
  assert.equal(apres[0].etat, 'monté');
  assert.equal(apres[0].notes, 'sur l\'étagère');
  assert.equal(apres[1].etat, 'scellé');
});

test('modifier repasse par la validation', () => {
  const { sets } = ajouter([], BASE);
  const apres = modifier(sets, sets[0].id, { annee: 'hier', etat: 'cassé' });
  assert.equal(apres[0].annee, null);
  assert.equal(apres[0].etat, null);
});

test('modifier garde la fiche d\'origine si elle deviendrait invalide', () => {
  const { sets } = ajouter([], BASE);
  assert.equal(modifier(sets, sets[0].id, { numero: '' })[0].numero, '75192-1');
});

test('modifier un id inconnu ne change rien', () => {
  const { sets } = ajouter([], BASE);
  assert.equal(modifier(sets, 'absent', { nom: 'x' }), sets);
});

test('un set souhaité n\'a pas d\'état', () => {
  const { sets } = ajouter([], BASE);
  assert.equal(modifier(sets, sets[0].id, { statut: 'souhaité' })[0].etat, null);
});

test('acheter passe un set souhaité en possédé avec son état', () => {
  const { sets } = ajouter([], { ...BASE, statut: 'souhaité', etat: null });
  const apres = acheter(sets, sets[0].id, 'scellé');
  assert.equal(apres[0].statut, 'possédé');
  assert.equal(apres[0].etat, 'scellé');
});

test('acheter sans état le laisse non précisé', () => {
  const { sets } = ajouter([], { ...BASE, statut: 'souhaité', etat: null });
  assert.equal(acheter(sets, sets[0].id, '')[0].etat, null);
});

test('supprimer retire une seule fiche', () => {
  let { sets } = ajouter([], BASE);
  ({ sets } = ajouter(sets, BASE));
  assert.equal(supprimer(sets, sets[0].id).length, 1);
});

test('fusionner ajoute les nouvelles, remplace les connues, ne supprime rien', () => {
  const a = { ...BASE, id: 'a' };
  const b = { ...BASE, id: 'b', numero: '10294-1', nom: 'Titanic' };
  const existants = [a, b];
  const importes = [{ ...a, nom: 'Faucon modifié' }, { ...BASE, id: 'c', numero: '21330-1', nom: 'Maman' }];
  const r = fusionner(existants, importes);
  assert.equal(r.sets.length, 3);
  assert.equal(r.ajoutes, 1);
  assert.equal(r.misAJour, 1);
  assert.equal(r.sets[0].nom, 'Faucon modifié');
  assert.equal(r.sets.find((s) => s.id === 'b').nom, 'Titanic');
  assert.equal(existants[0].nom, 'Faucon');
});

test('réimporter son propre export ne crée pas de doublons', () => {
  const a = { ...BASE, id: 'a' };
  const r = fusionner([a], [a]);
  assert.equal(r.sets.length, 1);
  assert.equal(r.ajoutes, 0);
});

test('ajouterPlusieurs garde l\'ordre de la liste, avec des ids distincts', () => {
  const bruts = ['75192', '10294', '21330'].map((numero) => ({ ...BASE, numero, nom: `Set ${numero}` }));
  const { sets, ajoutes } = ajouterPlusieurs([], bruts, new Date('2026-11-03T10:00:00.000Z'));
  assert.equal(sets.length, 3);
  assert.equal(ajoutes.length, 3);
  assert.equal(new Set(sets.map((s) => s.id)).size, 3);
  const dates = sets.map((s) => Date.parse(s.dateAjout));
  assert.ok(dates[0] < dates[1] && dates[1] < dates[2]);
});

test('ajouterPlusieurs ignore une fiche invalide sans bloquer les autres', () => {
  const { sets, ajoutes } = ajouterPlusieurs([], [BASE, { ...BASE, numero: 'zzz' }, { ...BASE, numero: '10294' }]);
  assert.equal(sets.length, 2);
  assert.equal(ajoutes.length, 2);
});

test('ajouterPlusieurs ajoute à la suite des fiches existantes', () => {
  const { sets: avant } = ajouter([], BASE);
  const { sets } = ajouterPlusieurs(avant, [{ ...BASE, numero: '10294' }]);
  assert.equal(sets.length, 2);
  assert.equal(sets[0].id, avant[0].id);
});

// ---------- modifications en masse ----------
const base = (id, o = {}) => ({ id, numero: `${10000 + Number(id.slice(1))}-1`, nom: `Set ${id}`, theme: 'T', annee: 2020, pieces: 100, statut: 'possédé', etat: 'monté', notes: '', image: null, dateAjout: null, emplacement: '', boite: null, notice: null, ...o });
const LISTE = [base('a1'), base('a2', { emplacement: 'cave', etat: 'scellé' }), base('a3', { emplacement: 'salon', boite: 'oui' }), base('a4'), base('w1', { statut: 'souhaité', etat: null }), base('w2', { statut: 'souhaité', etat: null })];
const ids = (...l) => new Set(l);

test('modifierPlusieurs : ne touche que les fiches choisies', () => {
  const r = modifierPlusieurs(LISTE, ids('a1', 'a2'), { emplacement: 'étagère 2' });
  assert.equal(r.find((s) => s.id === 'a1').emplacement, 'étagère 2');
  assert.equal(r.find((s) => s.id === 'a2').emplacement, 'étagère 2');
  assert.equal(r.find((s) => s.id === 'a3').emplacement, 'salon');
  assert.equal(r.find((s) => s.id === 'a4').emplacement, '');
});

test('modifierPlusieurs : un champ absent des changements n\'est pas touché', () => {
  const r = modifierPlusieurs(LISTE, ids('a2'), { boite: 'non' });
  const a2 = r.find((s) => s.id === 'a2');
  assert.equal(a2.boite, 'non');
  assert.equal(a2.emplacement, 'cave');
  assert.equal(a2.etat, 'scellé');
});

test('modifierPlusieurs : plusieurs champs d\'un coup', () => {
  const r = modifierPlusieurs(LISTE, ids('a1', 'a4'), { emplacement: 'bureau', etat: 'en cours', boite: 'oui', notice: 'non' });
  for (const id of ['a1', 'a4']) {
    const s = r.find((x) => x.id === id);
    assert.deepEqual([s.emplacement, s.etat, s.boite, s.notice], ['bureau', 'en cours', 'oui', 'non']);
  }
});

test('modifierPlusieurs : effacer avec les valeurs vides', () => {
  const r = modifierPlusieurs(LISTE, ids('a2', 'a3'), { emplacement: '', boite: null });
  const [a2, a3] = ['a2', 'a3'].map((id) => r.find((s) => s.id === id));
  assert.equal(a2.emplacement, '');
  assert.equal(a3.emplacement, '');
  assert.equal(a3.boite, null);
});

test('modifierPlusieurs : le modèle s\'applique aussi en masse (rien de tel pour un souhaité)', () => {
  const r = modifierPlusieurs(LISTE, ids('w1'), { emplacement: 'salon', etat: 'scellé', boite: 'oui' });
  const w1 = r.find((s) => s.id === 'w1');
  assert.equal(w1.emplacement, '');
  assert.equal(w1.etat, null);
  assert.equal(w1.boite, null);
});

test('modifierPlusieurs : « acheté » en masse passe en possédé avec l\'état', () => {
  const r = modifierPlusieurs(LISTE, ids('w1', 'w2'), { statut: 'possédé', etat: 'scellé' });
  for (const id of ['w1', 'w2']) {
    const s = r.find((x) => x.id === id);
    assert.equal(s.statut, 'possédé');
    assert.equal(s.etat, 'scellé');
  }
});

test('modifierPlusieurs : ne modifie pas la liste d\'origine, ignore les ids inconnus', () => {
  const avant = JSON.stringify(LISTE);
  const r = modifierPlusieurs(LISTE, ids('a1', 'inconnu'), { emplacement: 'x' });
  assert.equal(JSON.stringify(LISTE), avant);
  assert.equal(r.length, LISTE.length);
  assert.equal(modifierPlusieurs(LISTE, ids(), { emplacement: 'x' }).every((s, i) => s === LISTE[i]), true);
});

test('supprimerPlusieurs : retire exactement les fiches choisies', () => {
  const r = supprimerPlusieurs(LISTE, ids('a1', 'w2', 'inconnu'));
  assert.deepEqual(r.map((s) => s.id), ['a2', 'a3', 'a4', 'w1']);
  assert.equal(LISTE.length, 6);
});

test('apercuModification : fiches modifiées, déjà à jour et écrasées', () => {
  // a1 : vide → étagère (modifié, rien d'écrasé) ; a2 : cave → étagère (écrasé) ;
  // a3 : salon → étagère (écrasé) ; a4 : déjà « étagère » (inchangé).
  const liste = LISTE.map((s) => (s.id === 'a4' ? { ...s, emplacement: 'étagère' } : s));
  const a = apercuModification(liste, ids('a1', 'a2', 'a3', 'a4'), { emplacement: 'étagère' });
  assert.deepEqual(a, { total: 4, modifies: 3, inchanges: 1, ecrases: { emplacement: 2, etat: 0, boite: 0, notice: 0 }, etiquettesRefusees: 0 });
});

test('apercuModification : plusieurs champs comptés séparément', () => {
  const a = apercuModification(LISTE, ids('a1', 'a2', 'a3'), { etat: 'monté', boite: 'oui' });
  // état : a1 et a3 sont déjà monté, a2 (scellé) est écrasé ; boîte : a3 déjà « oui », a1 et a2 vides.
  assert.equal(a.ecrases.etat, 1);
  assert.equal(a.ecrases.boite, 0);
  assert.equal(a.modifies, 2);
  assert.equal(a.inchanges, 1);
});

test('apercuModification : effacer compte comme une valeur perdue', () => {
  const a = apercuModification(LISTE, ids('a2', 'a3', 'a4'), { emplacement: '' });
  assert.equal(a.ecrases.emplacement, 2);
  assert.equal(a.modifies, 2);
});

test('apercuModification : suit la validation (rien d\'écrasé sur un souhaité)', () => {
  const a = apercuModification(LISTE, ids('w1', 'w2'), { emplacement: 'cave' });
  assert.equal(a.modifies, 0);
  assert.equal(a.inchanges, 2);
});

test('apercuModification : l\'aperçu et l\'application sont d\'accord', () => {
  const ch = { emplacement: 'étagère', etat: 'monté' };
  const choisis = ids('a1', 'a2', 'a3', 'a4');
  const a = apercuModification(LISTE, choisis, ch);
  const apres = modifierPlusieurs(LISTE, choisis, ch);
  const vraiment = LISTE.filter((s, i) => choisis.has(s.id) && JSON.stringify(s) !== JSON.stringify(apres[i])).length;
  assert.equal(a.modifies, vraiment);
});

test('acheter un set souhaité efface sa priorité', () => {
  const [s] = ajouter([], { ...BASE, statut: 'souhaité', priorite: 'forte' }).sets;
  assert.equal(s.priorite, 'forte');
  assert.equal(acheter([s], s.id, 'scellé')[0].priorite, null);
});

test('acheter note le jour de l\'achat (jour de Paris)', () => {
  const [s] = ajouter([], { ...BASE, statut: 'souhaité' }).sets;
  const achete = acheter([s], s.id, 'scellé', new Date('2026-11-03T23:50:00+01:00'))[0];
  assert.equal(achete.statut, 'possédé');
  assert.equal(achete.dateAchat, '2026-11-03');
});

test('exemplairesPossedes : compte par numéro les sets possédés, pas les souhaités', () => {
  const sets = [
    { numero: '75192-1', statut: 'possédé' }, { numero: '75192-1', statut: 'possédé' }, { numero: '75192-1', statut: 'souhaité' },
    { numero: '10294-1', statut: 'possédé' }, { numero: '21330-1', statut: 'souhaité' },
  ];
  const n = exemplairesPossedes(sets);
  assert.equal(n.get('75192-1'), 2);
  assert.equal(n.get('10294-1'), 1);
  assert.equal(n.has('21330-1'), false);
  assert.equal(exemplairesPossedes([]).size, 0);
});

const E = (id, etiquettes) => ({ ...base(id), etiquettes });

test('étiquettes en masse : ajout et retrait propres à chaque set, sans toucher aux autres', () => {
  const liste = [E('a1', ['cadeau']), E('a2', []), E('a3', ['à offrir', 'cadeau']), E('a4', ['x'])];
  const r = modifierPlusieurs(liste, ids('a1', 'a2', 'a3'), { etiquettes: { ajouter: ['Noël'], retirer: ['Cadeau'] } });
  assert.deepEqual(r.find((s) => s.id === 'a1').etiquettes, ['Noël']);
  assert.deepEqual(r.find((s) => s.id === 'a2').etiquettes, ['Noël']);
  assert.deepEqual(r.find((s) => s.id === 'a3').etiquettes, ['à offrir', 'Noël']);
  assert.deepEqual(r.find((s) => s.id === 'a4').etiquettes, ['x']);
});

test('étiquettes en masse : une étiquette déjà présente (casse et accents ignorés) n\'est pas dupliquée', () => {
  const r = modifierPlusieurs([E('a1', ['Noël'])], ids('a1'), { etiquettes: { ajouter: ['noel'] } });
  assert.deepEqual(r[0].etiquettes, ['Noël']);
});

test('étiquettes en masse : au-delà de 8, le set reste tel quel et le refus est compté', () => {
  const pleine = Array.from({ length: 8 }, (_, i) => `e${i}`);
  const liste = [E('a1', pleine), E('a2', ['x'])];
  const changements = { etiquettes: { ajouter: ['de trop'] } };
  const r = modifierPlusieurs(liste, ids('a1', 'a2'), changements);
  assert.deepEqual(r[0].etiquettes, pleine);
  assert.deepEqual(r[1].etiquettes, ['x', 'de trop']);
  const a = apercuModification(liste, ids('a1', 'a2'), changements);
  assert.equal(a.etiquettesRefusees, 1);
  assert.equal(a.modifies, 1);
  assert.equal(a.inchanges, 1);
});

test('apercuModification : retirer une étiquette absente ne modifie personne', () => {
  const a = apercuModification([E('a1', ['x'])], ids('a1'), { etiquettes: { retirer: ['y'] } });
  assert.equal(a.modifies, 0);
  assert.equal(a.inchanges, 1);
});

// ---- Collection vers wishlist ----

const POSSEDE = {
  ...BASE, id: 'a', etat: 'monté', emplacement: 'Salon', boite: 'oui', notice: 'non', dateAchat: '2025-03-01', dateMontage: '2025-04-02',
  etiquettes: ['cadeau'], notes: 'offert', image: 'https://cdn.rebrickable.com/a.jpg', imageListe: 'photo', dateSortie: '2017-10-01', sortieSource: 'brickset',
};
const liste = () => [normaliserForTest(POSSEDE), normaliserForTest({ ...BASE, id: 'b', numero: '10294-1', nom: 'Titanic', etat: 'neuf' }), normaliserForTest({ ...BASE, id: 'c', numero: '21357-1', nom: 'Luxo', statut: 'souhaité', priorite: 'forte', etat: null })];
function normaliserForTest(brut) { return modifier([{ ...brut }], brut.id, {})[0]; }

test('champsPerdus : seulement ce que le set a réellement', () => {
  const [a, b] = liste();
  assert.deepEqual(champsPerdus(a), ['état « monté »', 'emplacement « Salon »', 'boîte présente', 'notice absente', 'date d\'achat', 'date de montage']);
  assert.deepEqual(champsPerdus(b), ['état « neuf »']);
  assert.deepEqual(champsPerdus({ ...b, etat: null }), []);
});

test('remettre en wishlist : le set change de statut, ce qui ne vaut que possédé est effacé, le reste est gardé', () => {
  const apres = remettreEnWishlist(liste(), new Set(['a']), 'un-jour');
  const a = apres.find((s) => s.id === 'a');
  assert.equal(a.statut, 'souhaité');
  assert.equal(a.priorite, 'un-jour');
  for (const champ of ['etat', 'boite', 'notice', 'dateAchat', 'dateMontage']) assert.equal(a[champ], null, champ);
  assert.equal(a.emplacement, '');
  assert.deepEqual([a.etiquettes, a.notes, a.image, a.imageListe, a.dateSortie, a.sortieSource, a.id, a.nom], [['cadeau'], 'offert', 'https://cdn.rebrickable.com/a.jpg', 'photo', '2017-10-01', 'brickset', 'a', 'Faucon']);
  assert.equal(apres.find((s) => s.id === 'b').statut, 'possédé', 'les autres sets ne bougent pas');
});

test('remettre en wishlist : sans priorité, ou avec une priorité invalide, le set arrive sans priorité', () => {
  assert.equal(remettreEnWishlist(liste(), new Set(['a']))[0].priorite, null);
  assert.equal(remettreEnWishlist(liste(), new Set(['a']), 'urgentissime')[0].priorite, null);
  assert.equal(remettreEnWishlist(liste(), new Set(['a']), 'forte')[0].priorite, 'forte');
});

test('remettre en wishlist : un set déjà souhaité garde sa priorité, un id inconnu ne fait rien', () => {
  const avant = liste();
  const apres = remettreEnWishlist(avant, new Set(['c', 'inconnu']), 'pas-presse');
  assert.equal(apres.find((s) => s.id === 'c').priorite, 'forte');
  assert.deepEqual(apres, avant);
});

test('remettre en wishlist en masse : plusieurs sets d\'un coup, deux exemplaires séparés', () => {
  const sets = [...liste(), normaliserForTest({ ...POSSEDE, id: 'a2' })];
  const apres = remettreEnWishlist(sets, new Set(['a', 'b']), 'forte');
  assert.deepEqual(apres.map((s) => s.statut), ['souhaité', 'souhaité', 'souhaité', 'possédé']);
  assert.equal(apres.filter((s) => s.numero === '75192-1' && s.statut === 'possédé').length, 1);
});

test('aperçu de la remise en wishlist : combien de sets perdent chaque champ, sans compter les souhaités', () => {
  const sets = liste();
  const r = apercuRemiseEnWishlist(sets, new Set(['a', 'b', 'c']));
  assert.deepEqual(r, { total: 2, perdus: { etat: 2, emplacement: 1, boite: 1, notice: 1, dateAchat: 1, dateMontage: 1 } });
  assert.deepEqual(apercuRemiseEnWishlist(sets, new Set()), { total: 0, perdus: { etat: 0, emplacement: 0, boite: 0, notice: 0, dateAchat: 0, dateMontage: 0 } });
});

test('aller-retour : l\'achat remet un état et la date du jour, sans rendre l\'ancien état', () => {
  const retour = remettreEnWishlist(liste(), new Set(['a']), 'forte');
  const rachete = acheter(retour, 'a', 'scellé', new Date('2026-11-11T00:00:00+01:00'));
  const a = rachete.find((s) => s.id === 'a');
  assert.deepEqual([a.statut, a.etat, a.dateAchat, a.priorite, a.emplacement], ['possédé', 'scellé', '2026-11-11', null, '']);
});
