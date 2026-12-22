// Parcourt chaque écran de l'application, dans les deux thèmes et quatre largeurs,
// et vérifie ce qu'une relecture de code ne voit pas : accessibilité (axe-core,
// WCAG 2.1 A et AA, dont les contrastes), cibles tactiles d'au moins 48 px,
// débordements horizontaux, et position de la navigation (barre du bas / rail).
//
// Lance `vite preview` sur le dossier `dist` : construire d'abord (`npm run build`).
// Sortie non nulle au moindre écart, pour bloquer le déploiement.
//
//   CHROMIUM=/opt/pw-browsers/chromium npm run verif:ui   (navigateur local)
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
// VERIF_PORT et VERIF_CONFIGS (« dark:360,light:360 ») servent à `verif-ui-parallele.mjs`, qui lance plusieurs copies de ce script, chacune sur son
// port et sur une partie des configurations (thème × largeur). Sans eux : le port 4174 et toutes les configurations, comme avant.
const PORT = Number(process.env.VERIF_PORT) || 4174;
const CONFIGS = process.env.VERIF_CONFIGS ? new Set(process.env.VERIF_CONFIGS.split(',')) : null;
const URL = `http://localhost:${PORT}/Bricks_List/`;
const THEMES = ['dark', 'light'];
// 360 et 412 px sont presque la même mise en page : on garde 360 (le plus étroit). 900 px : la feuille en deux colonnes ; 1280 px : le
// panneau de détail à droite (à partir de 840 px).
const LARGEURS = [360, 900, 1280];
// Un parcours qui VÉRIFIE un comportement (il appelle `exiger`) ne dépend ni du thème ni de la largeur au-delà des deux familles de mise en
// page : la feuille (360 px) et le panneau (1280 px), chacune dans les deux thèmes. Les autres parcours (de simples écrans, contrôlés par axe, cibles et
// débordements) passent dans toutes les configurations.
const CONFIGS_COMPORTEMENT = new Set(['dark:360', 'light:360', 'dark:1280', 'light:1280']);
const estComportement = (aller) => /\bexiger\(/.test(String(aller));
// VERIF_PARTIE=« i/n » : cette copie ne joue que les parcours dont le rang vaut i modulo n (voir `verif-ui-parallele.mjs` et le CI).
const PARTIE = (() => { const m = /^(\d+)\/(\d+)$/.exec(process.env.VERIF_PARTIE ?? ''); return m ? { i: Number(m[1]), n: Number(m[2]) } : null; })();

// Une collection qui exerce les cas difficiles : textes longs, données absentes,
// états variés, wishlist, image absente et image présente.
const THEMES_SETS = ['Star Wars', 'Icons', 'Technic', 'Ideas', 'City'];
// Une date « AAAA-MM-JJ » à `n` jours d'aujourd'hui (négatif : passée).
const dansJours = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const SETS = [];
for (let i = 0; i < 16; i += 1) {
  SETS.push({
    id: `p${i}`, numero: i === 5 ? '10000-1' : `${10000 + i}-1`, // p0 et p5 : un doublon, pour le badge ×2
    nom: `Set numéro ${i} avec un nom assez long pour passer à la ligne`,
    theme: i % 7 === 3 ? '' : THEMES_SETS[i % 5], annee: i % 6 === 2 ? null : 2008 + ((i * 3) % 17),
    pieces: i % 5 === 1 ? null : 300 + i * 211, statut: 'possédé', etat: ['scellé', 'neuf', 'en cours', 'monté', null][i % 5],
    emplacement: i % 3 === 0 ? 'étagère 2' : '', boite: ['oui', 'non', null][i % 3], notice: [null, 'oui', 'non'][i % 3],
    etiquettes: i % 3 === 1 ? ['cadeau', 'à revendre'] : [],
    dateAchat: i % 4 === 0 ? '2026-03-01' : null, dateMontage: i % 8 === 0 ? '2026-03-15' : null,
    sousTheme: [null, 'Mario Kart', 'Mario Kart', 'Technic Supercars'][i] ?? null, // null : jamais demandé à Brickset
    notes: 'une note', image: i % 2 ? 'https://cdn.rebrickable.com/media/sets/test.png' : null, dateAjout: `2026-0${1 + (i % 9)}-10T00:00:00.000Z`,
  });
}
for (let k = 0; k < 3; k += 1) {
  SETS.push({ id: `w${k}`, numero: `${20000 + k}-1`, nom: `Souhait ${k}`, theme: 'Icons', annee: 2024, pieces: 1500 * (k + 1), statut: 'souhaité', priorite: ['forte', 'un-jour', 'pas-presse', null][k % 4], etat: null, notes: '', image: null, dateSortie: [`${new Date().getFullYear() + 1}-03-01`, '2020-05-05', null][k], sortieSource: ['manuelle', 'brickset', null][k], prix: [249, null, 59.99][k], prixSource: ['manuelle', null, 'brickset-de'][k], dateRetrait: [dansJours(90), dansJours(-30), null][k], dateAjout: '2026-10-10T00:00:00.000Z' });
}
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

async function attendreServeur() {
  for (let i = 0; i < 60; i += 1) {
    try { if ((await fetch(URL)).ok) return; } catch { /* pas encore prêt */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('vite preview ne répond pas : le dossier dist existe-t-il (npm run build) ?');
}

// Les écarts d'une page ouverte sur un écran donné.
async function verifier(page, largeur) {
  const axe = await page.evaluate(async (source) => {
    // eslint-disable-next-line no-new-func
    new Function(source).call(window);
    const r = await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } });
    return r.violations.map((v) => `${v.id} (${v.nodes.length}) ${v.nodes[0].target.join(' ')} : ${v.help}`);
  }, AXE);

  const mesures = await page.evaluate((largeurPage) => {
    const visible = (r, s) => r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
    const petits = [];
    for (const el of document.querySelectorAll('button, select, input:not([type=hidden]), textarea, a[href]')) {
      if (el.disabled) continue;
      // Une case ou un champ fichier se touche par son <label> : c'est lui la cible.
      const cible = el.matches('input[type=checkbox], input[type=file]') ? el.closest('label') ?? el : el;
      const r = cible.getBoundingClientRect(); const s = getComputedStyle(cible);
      if (visible(r, s) && r.height < 47.5) petits.push(`${el.tagName.toLowerCase()} « ${(el.textContent || el.getAttribute('aria-label') || el.placeholder || '').trim().slice(0, 24)} » ${Math.round(r.height)} px`);
    }
    const nav = document.querySelector('.nav')?.getBoundingClientRect();
    const dialogue = document.querySelector('dialog[open]');
    const corps = dialogue?.querySelector('.sheet__corps') ?? dialogue; // la visionneuse plein écran n'a pas de corps de feuille
    const rd = dialogue?.getBoundingClientRect();
    return {
      petits: [...new Set(petits)],
      debordePage: document.documentElement.scrollWidth > innerWidth,
      debordeFeuille: Boolean(dialogue) && (rd.left < 0 || rd.right > innerWidth + 0.5 || corps.scrollWidth > corps.clientWidth),
      saisie: Boolean(document.querySelector('.appli--saisie')),
      dockEnBas: (() => { const d = document.querySelector('.dock')?.getBoundingClientRect(); return Boolean(d) && d.bottom <= innerHeight + 0.5 && d.bottom > innerHeight - 120; })(),
      nav: nav ? { enBas: Math.abs(nav.bottom - innerHeight) < 1 && nav.width >= innerWidth - 1, aGauche: nav.left === 0 && nav.top === 0 && nav.width < 200 && Math.abs(nav.bottom - innerHeight) < 1 } : null,
      largeurPage,
    };
  }, largeur);

  const ecarts = [...axe.map((a) => `axe : ${a}`), ...mesures.petits.map((p) => `cible < 48 px : ${p}`)];
  if (mesures.debordePage) ecarts.push('débordement horizontal de la page');
  if (mesures.debordeFeuille) ecarts.push('feuille qui déborde de l\'écran');
  if (mesures.saisie && largeur < 600) {
    // Pendant la saisie la navigation est rangée à dessein ; la recherche doit alors rester visible en bas.
    if (!mesures.dockEnBas) ecarts.push('recherche : devrait rester visible en bas pendant la saisie');
  }
  else if (!mesures.nav) ecarts.push('navigation absente');
  else if (largeur < 600 && !mesures.nav.enBas) ecarts.push('navigation : devrait être une barre en bas');
  else if (largeur >= 600 && !mesures.nav.aGauche) ecarts.push('navigation : devrait être un rail à gauche');
  return ecarts;
}

// Les contrôles principaux n'ont plus de texte visible à toutes les largeurs : on les vise par leur nom accessible.
const AJOUTER = 'button[aria-label="Ajouter un set"]';
// Le + ouvre l'ajout rapide ; le formulaire complet est derrière « Plus d'options ».
const PLUS_OPTIONS = 'dialog[open] button:has-text("Plus d\'options")';
const FORMULAIRE = async (p) => { await p.click(AJOUTER); await p.click(PLUS_OPTIONS); await p.waitForSelector('.sheet--plein'); };
const REGLAGES = 'button[aria-label="Réglages"]';
// « Récupérer dates et prix » vit dans Réglages > Brickset (il n'est plus sur la wishlist).
const mettreAJourParLesReglages = async (p) => {
  await p.click(REGLAGES);
  await p.click('dialog[open] summary:has-text("Brickset")');
  await p.click('dialog[open] button:has-text("Récupérer dates et prix")');
};
const FILTRES = 'button[aria-label^="Filtres"]';
const GRILLE = 'button[aria-label="Afficher en grille"]';
const SELECTIONNER = 'button[aria-label="Sélectionner des sets"]';
// Le tri se règle dans la feuille « Filtres et tri » : on l'ouvre, on choisit, on la referme.
async function trier(p, libelle) {
  await p.click(FILTRES);
  await p.click(`dialog[open] .rubrique .puce:has-text("${libelle}")`);
  await p.click('dialog[open] .bouton--plein');
}

// Les parcours qui vérifient un comportement (et pas seulement un rendu) lèvent une erreur au moindre
// écart : elle est rapportée comme « écran inaccessible » avec ce message.
const exiger = (ok, message) => { if (!ok) throw new Error(message); };
async function filtrerTheme(p, theme) {
  await p.click(FILTRES);
  await p.click('dialog[open] .groupe__ligne:has-text("Thème")');
  await p.click(`dialog[open] .groupe:has(.groupe__ligne:has-text("Thème")) .puce:text-is("${theme}")`);
  await p.click('dialog[open] .bouton--plein');
}
// Choisit une « photo de téléphone » (1 600 × 1 200, dessinée à la volée) dans le champ galerie de la fiche.
async function choisirPhoto(p) {
  await ouvrirImages(p);
  await p.evaluate(async () => {
    const c = document.createElement('canvas'); c.width = 1600; c.height = 1200;
    const x = c.getContext('2d'); const g = x.createLinearGradient(0, 0, 1600, 1200);
    g.addColorStop(0, '#c33'); g.addColorStop(1, '#36c'); x.fillStyle = g; x.fillRect(0, 0, 1600, 1200);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.9));
    const dt = new DataTransfer(); dt.items.add(new File([blob], 'photo.jpg', { type: 'image/jpeg' }));
    const champ = document.querySelector('input[type=file][accept="image/*"]:not([capture])');
    champ.files = dt.files; champ.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
// Taille (octets) de la première photo en stock, 0 s'il n'y en a aucune, -1 si la base est illisible.
// Nombre d'images gardées sur l'appareil dans un magasin d'IndexedDB (« boites » ou « rendus »), -1 si la base est illisible.
const nbBoitesStock = (p, magasin = 'boites') => p.evaluate((m) => new Promise((res) => {
  const o = indexedDB.open('bl_photos');
  o.onsuccess = () => {
    if (!o.result.objectStoreNames.contains(m)) return res(0);
    const g = o.result.transaction(m).objectStore(m).count();
    g.onsuccess = () => res(g.result); g.onerror = () => res(-1);
  };
  o.onerror = () => res(-1);
}), magasin);
const tailleEnStock = (p) => p.evaluate(() => new Promise((res) => {
  const o = indexedDB.open('bl_photos');
  o.onsuccess = () => { const g = o.result.transaction('photos').objectStore('photos').getAll(); g.onsuccess = () => res(g.result[0] ? g.result[0].size : 0); g.onerror = () => res(-1); };
  o.onerror = () => res(-1);
}));
// Les boutons d'images de la fiche (planche, chercher, garder, boîte, photo) sont repliés sous le chevron « Images et photos » : on l'ouvre.
async function ouvrirImages(p) {
  const b = p.locator('.photo-menu__bouton');
  if ((await b.getAttribute('aria-expanded')) === 'false') await b.click();
}
// Des sorties à venir de délais différents, pour voir le bandeau « Sort dans… » : Souhait 0 dans 200 jours (loin), Souhait 1 dans 60 (mois), Souhait 2 dans
// 10 (proche), sans retrait (un set qui a le bandeau de retrait n'a pas celui de sortie). Les dates du semis de départ dépendent du jour du contrôle.
async function sortiesParPaliers(p) {
  await p.evaluate((dates) => {
    const d = JSON.parse(localStorage.getItem('bl_v1'));
    const iso = (n) => { const x = new Date(); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
    for (const [nom, jours] of Object.entries(dates)) { const s = d.sets.find((x) => x.nom === nom); s.dateSortie = iso(jours); s.sortieSource = 'manuelle'; s.dateRetrait = null; }
    localStorage.setItem('bl_v1', JSON.stringify(d));
  }, { 'Souhait 0': 200, 'Souhait 1': 60, 'Souhait 2': 10 });
  await p.reload();
  await p.waitForSelector('.nav__item');
}
// Les sous-onglets de l'écran Stats (Aperçu, Répartition, Suivi, Wishlist) : on ouvre celui qu'on veut.
async function ongletStats(p, cle) {
  await p.click(`#stats-onglet-${cle}`);
  await p.waitForSelector(`#stats-onglet-${cle}[aria-selected=true]`);
}
// Dans le carrousel de la fiche, avance jusqu'à la diapositive dont la légende contient `texte` (« Ajouter une photo », « Ma photo »…).
async function allerA(p, texte) {
  for (let i = 0; i < 9; i += 1) {
    if ((await p.locator('.heros__legende').innerText()).includes(texte)) return;
    await p.click('button[aria-label="Image suivante"]');
  }
  throw new Error(`diapositive « ${texte} » introuvable`);
}
const nbFiltresActifs = async (p) => Number(((await p.getAttribute(FILTRES, 'aria-label')).match(/(\d+) actif/) ?? [0, 0])[1]);

const ECRANS = {
  'liste': async () => {},
  // Comportements : chaque onglet garde ses filtres, et ils survivent à un rechargement.
  'filtres conservés après rechargement': async (p) => {
    const total = await p.locator('.carte').count();
    await filtrerTheme(p, 'Icons');
    const filtrees = await p.locator('.carte').count();
    exiger(filtrees > 0 && filtrees < total, 'le filtre ne réduit pas la liste');
    await p.reload(); await p.waitForSelector('.carte');
    exiger(await p.locator('.carte').count() === filtrees, 'le filtre n\'a pas survécu au rechargement');
    exiger(await nbFiltresActifs(p) === 1, 'la pastille ne compte pas le filtre rétabli');
  },
  'onglets : filtres indépendants': async (p) => {
    await filtrerTheme(p, 'Icons');
    await p.click('.nav__item:has-text("Wishlist")');
    exiger(await nbFiltresActifs(p) === 0, 'la wishlist hérite du filtre de la collection');
    await p.click(FILTRES);
    await p.click('dialog[open] .groupe__ligne:has-text("Priorité")');
    await p.locator('dialog[open] .groupe:has(.groupe__ligne:has-text("Priorité")) .puce').nth(1).click();
    await p.click('dialog[open] .bouton--plein');
    exiger(await nbFiltresActifs(p) === 1, 'le filtre de la wishlist n\'est pas appliqué');
    await p.click('.nav__item:has-text("Collection")');
    exiger(await nbFiltresActifs(p) === 1, 'la collection a perdu son filtre');
    await p.click(FILTRES);
    exiger(await p.locator('dialog[open] .groupe__ligne:has-text("Thème") .groupe__valeur:text-is("Icons")').count() === 1, 'la collection n\'a pas gardé son thème');
  },
  // Un export partagé en .txt (repli de Chrome Android) s'importe comme le .json.
  'import d\'un fichier .txt': async (p) => {
    await p.click(REGLAGES);
    await p.click('dialog[open] summary:has-text("Restaurer un fichier")');
    const contenu = JSON.stringify({ version: 1, sets: [{ id: 'imp1', numero: '30009-1', nom: 'Set importé', statut: 'possédé', theme: 'City', annee: 2024, pieces: 300, etat: 'neuf', dateAjout: '2026-10-10T00:00:00.000Z' }] });
    await p.setInputFiles('dialog[open] label:has-text("Choisir un fichier JSON") input[type=file]', { name: 'transfert.txt', mimeType: 'text/plain', buffer: Buffer.from(contenu) });
    await p.waitForSelector('dialog[open] .avis:has-text("1 set lu")');
    await p.click('dialog[open] button:has-text("Fusionner")');
    await p.waitForSelector('dialog[open] [role=status]:has-text("1 ajouté")');
    exiger(await p.evaluate(() => JSON.parse(localStorage.getItem('bl_v1')).sets.some((x) => x.numero === '30009-1')), 'le set importé n\'est pas enregistré');
  },
  // Boîte (BrickLink) si elle existe, sinon rendu Rebrickable, sinon le numéro. Le test simule BrickLink :
  // les numéros impairs ont une photo, les pairs répondent 404.
  'boîtes : repli sur le rendu puis le numéro': async (p) => {
    const base = { statut: 'possédé', theme: 'City', annee: 2024, pieces: 300, etat: 'neuf', dateAjout: '2026-10-11T00:00:00.000Z' };
    await p.evaluate((b) => {
      const d = JSON.parse(localStorage.getItem('bl_v1'));
      d.sets.push({ ...b, id: 'bA', numero: '30001-1', nom: 'Boîte test A', image: null }, { ...b, id: 'bB', numero: '30002-1', nom: 'Boîte test B', image: 'https://cdn.rebrickable.com/media/sets/test.png' }, { ...b, id: 'bC', numero: '30004-1', nom: 'Boîte test C', image: null });
      localStorage.setItem('bl_v1', JSON.stringify(d));
    }, base);
    await p.reload(); await p.waitForSelector('.carte');
    await p.fill('input[type=search]', 'Boîte test');
    await p.waitForFunction(() => document.querySelectorAll('.carte').length === 3);
    await p.waitForFunction(() => {
      const source = (c) => { const i = c.querySelector('img.vignette'); return !i ? 'numero' : i.src.includes('bricklink') ? 'boite' : i.src.includes('rebrickable') ? 'rendu' : '?'; };
      const lues = Object.fromEntries([...document.querySelectorAll('.carte')].map((c) => [c.querySelector('.carte__nom').textContent.trim().slice(-1), source(c)]));
      return lues.A === 'boite' && lues.B === 'rendu' && lues.C === 'numero';
    });
    await p.locator('input[type=search]').blur();
  },
  // Photo personnelle : l'onglet vide, la feuille de recadrage, puis le parcours complet (enregistrer, relire
  // après rechargement, retirer). La photo gardée doit être réduite (quelques centaines de Ko au plus).
  'fiche (ma photo, vide)': async (p) => {
    await p.locator('.carte').first().click();
    await allerA(p, 'Ajouter une photo');
    await p.waitForSelector('.photo-vide');
  },
  'photo : recadrage': async (p) => {
    await p.locator('.carte').first().click();
    await allerA(p, 'Ajouter une photo');
    await choisirPhoto(p);
    await p.waitForSelector('dialog[open] .recadrage__image');
  },
  // Boîtes gardées sur l'appareil : chaque boîte affichée depuis BrickLink est enregistrée, puis servie en premier
  // quand BrickLink ne répond plus. Le BrickLink de test donne une photo aux numéros impairs, 404 aux pairs.
  'boîtes : gardées puis servies sans BrickLink': async (p) => {
    for (let i = 0; i < 40 && await nbBoitesStock(p) === 0; i += 1) await p.waitForTimeout(150);
    exiger(await nbBoitesStock(p) > 0, 'aucune boîte affichée n\'a été gardée sur l\'appareil');
    await p.route('https://img.bricklink.com/**', (r) => r.abort());
    await p.reload(); await p.waitForSelector('.carte');
    await p.waitForFunction(() => document.querySelectorAll('.carte img.vignette[data-origine="boite"]').length > 0);
  },
  'boîtes : sauvegarder toutes (réglages)': async (p) => {
    await p.click(REGLAGES);
    await p.click('dialog[open] summary:has-text("Images gardées")');
    await p.click('dialog[open] button:has-text("Garder toutes les images")');
    await p.waitForSelector('dialog[open] .avis:has-text("sauvegardée")', { timeout: 40000 });
    const attendu = await p.evaluate(() => new Set(JSON.parse(localStorage.getItem('bl_v1')).sets.map((x) => x.numero).filter((n) => parseInt(n, 10) % 2 === 1)).size);
    exiger(attendu > 0 && await nbBoitesStock(p) === attendu, `les boîtes disponibles doivent toutes être gardées (attendu ${attendu}, gardé ${await nbBoitesStock(p)})`);
    const dit = await p.locator('dialog[open] .avis').first().innerText();
    exiger(/sans photo chez BrickLink \(.+\(\d{3,7}-\d\)/.test(dit), `le message doit nommer les sets sans boîte : « ${dit} »`);
  },
  // Rendus Rebrickable : leur CDN n'a pas de CORS, la copie passe par le relais (simulé ici). Sans relais configuré,
  // la sauvegarde le dit ; avec, les rendus sont gardés puis servis quand Rebrickable ne répond plus.
  'rendus : sans relais, la sauvegarde le dit': async (p) => {
    await p.evaluate(() => localStorage.removeItem('bl_relais'));
    await p.reload(); await p.waitForSelector('.carte');
    await p.click(REGLAGES);
    await p.click('dialog[open] summary:has-text("Images gardées")');
    await p.click('dialog[open] button:has-text("Garder toutes les images")');
    await p.waitForSelector('dialog[open] [role=alert]:has-text("ajoute le relais")', { timeout: 40000 });
    exiger(await nbBoitesStock(p, 'rendus') === 0, 'sans relais, aucun rendu ne doit être gardé');
  },
  'rendus : copiés par le relais puis servis sans Rebrickable': async (p) => {
    let demandes = 0;
    await p.route('https://relais-test.example/image**', (r) => { demandes += 1; return r.fulfill({ status: 200, contentType: 'image/png', body: PNG, headers: { 'Access-Control-Allow-Origin': '*' } }); });
    await p.evaluate(() => localStorage.setItem('bl_relais', JSON.stringify({ url: 'https://relais-test.example', jeton: '' })));
    await p.reload(); await p.waitForSelector('.carte');
    await p.click(REGLAGES);
    await p.click('dialog[open] summary:has-text("Images gardées")');
    await p.click('dialog[open] button:has-text("Garder toutes les images")');
    await p.waitForSelector('dialog[open] .avis:has-text("rendu")', { timeout: 40000 });
    const attendu = await p.evaluate(() => new Set(JSON.parse(localStorage.getItem('bl_v1')).sets.filter((x) => x.image).map((x) => x.numero)).size);
    exiger(attendu > 0 && await nbBoitesStock(p, 'rendus') === attendu, `tous les rendus doivent être gardés (attendu ${attendu}, gardé ${await nbBoitesStock(p, 'rendus')}, ${demandes} demandes au relais)`);
    // Rebrickable coupé, rendu demandé en premier : l'image vient de l'appareil.
    await p.route('https://cdn.rebrickable.com/**', (r) => r.abort());
    await p.evaluate(() => localStorage.setItem('bl_image_liste', 'rendu'));
    await p.reload(); await p.waitForSelector('.carte');
    await p.waitForFunction(() => document.querySelectorAll('.carte img.vignette[data-origine="rendu"]').length > 0);
  },
  // Une image refusée par le relais (trop grosse…) ne doit pas arrêter la copie des autres : elle est comptée et nommée.
  'rendus : une image refusée n\'arrête pas la sauvegarde': async (p) => {
    let demandes = 0;
    await p.route('https://relais-test.example/image**', (r) => {
      demandes += 1;
      const cors = { 'Access-Control-Allow-Origin': '*' };
      return demandes === 1
        ? r.fulfill({ status: 502, contentType: 'application/json', headers: cors, body: JSON.stringify({ erreur: 'taille' }) })
        : r.fulfill({ status: 200, contentType: 'image/png', body: PNG, headers: cors });
    });
    await p.evaluate(() => localStorage.setItem('bl_relais', JSON.stringify({ url: 'https://relais-test.example', jeton: '' })));
    await p.reload(); await p.waitForSelector('.carte');
    await p.click(REGLAGES);
    await p.click('dialog[open] summary:has-text("Images gardées")');
    await p.click('dialog[open] button:has-text("Garder toutes les images")');
    await p.waitForSelector('dialog[open] [role=alert]:has-text("refusé")', { timeout: 40000 });
    const attendu = await p.evaluate(() => new Set(JSON.parse(localStorage.getItem('bl_v1')).sets.filter((x) => x.image).map((x) => x.numero)).size);
    exiger(attendu > 1 && await nbBoitesStock(p, 'rendus') === attendu - 1, `les autres rendus doivent être gardés (attendu ${attendu - 1}, gardé ${await nbBoitesStock(p, 'rendus')}, ${demandes} demandes)`);
    const texte = await p.locator('dialog[open] [role=alert]').innerText();
    exiger(/1 refusé \(\d{3,7}-\d\)/.test(texte), `le message doit nommer le set refusé : « ${texte} »`);
  },
  // Dans un contexte de navigateur NEUF (aucun cache, aucun service worker, aucune boîte gardée) : un appareil qui n'a
  // jamais vu BrickLink. Les contextes du parcours partagent leurs caches, qui resservaient des images malgré la coupure.
  'boîtes : BrickLink en maintenance, la sauvegarde s\'arrête': async (p) => {
    const donnees = await p.evaluate(() => localStorage.getItem('bl_v1'));
    const neuf = await p.context().browser().newContext({ viewport: p.viewportSize() });
    try {
      let appels = 0;
      await neuf.route('https://img.bricklink.com/**', (r) => { appels += 1; return r.abort(); });
      await neuf.route('https://cdn.rebrickable.com/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
      const q = await neuf.newPage();
      q.setDefaultTimeout(4000);
      await q.goto(URL);
      await q.evaluate((d) => { localStorage.clear(); localStorage.setItem('bl_v1', d); }, donnees);
      await q.reload(); await q.waitForSelector('.carte');
      appels = 0;
      await q.click(REGLAGES);
      await q.click('dialog[open] summary:has-text("Images gardées")');
      await q.click('dialog[open] button:has-text("Garder toutes les images")');
      try {
        await q.waitForSelector('dialog[open] [role=alert]:has-text("BrickLink ne répond pas")', { timeout: 40000 });
      } catch {
        const vu = (await q.locator('dialog[open] .avis').allInnerTexts()).join(' | ');
        throw new Error(`pas d'arrêt de la sauvegarde (${appels} demandes à BrickLink) ; la feuille dit : « ${vu} »`);
      }
      exiger(appels <= 6, `la sauvegarde doit s'arrêter vite quand BrickLink ne répond pas (${appels} demandes)`);
    } finally {
      await neuf.close();
    }
  },
  // Sauvegarde complète : l'export contient toutes les images (photos perso, boîtes, rendus), et réimporter ce
  // fichier sur un appareil vidé les restaure. On sème une image dans chaque magasin, on exporte, on vide
  // IndexedDB, puis on réimporte : les décomptes doivent être identiques.
  'sauvegarde : export avec images puis restauration': async (p) => {
    await p.evaluate(() => new Promise((res, rej) => {
      const premier = JSON.parse(localStorage.getItem('bl_v1')).sets[0];
      const c = document.createElement('canvas'); c.width = 64; c.height = 48;
      c.getContext('2d').fillRect(0, 0, 32, 24);
      c.toBlob((blob) => {
        const o = indexedDB.open('bl_photos');
        o.onerror = () => rej(o.error);
        o.onsuccess = () => {
          const tx = o.result.transaction(['photos', 'boites', 'rendus', 'extras'], 'readwrite');
          tx.objectStore('extras').put(blob, `${premier.numero}|75192_Box1_V39.jpg`); // une image gardée de la galerie Brickset
          tx.objectStore('photos').put(blob, premier.id);
          tx.objectStore('photos').put(blob, `${premier.id}#2`); // une deuxième photo du même set
          tx.objectStore('boites').put(blob, premier.numero);
          tx.objectStore('rendus').put(blob, premier.numero);
          tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error);
        };
      }, 'image/jpeg', 0.8);
    }));
    const avant = [await nbBoitesStock(p, 'photos'), await nbBoitesStock(p, 'boites'), await nbBoitesStock(p, 'rendus'), await nbBoitesStock(p, 'extras')];
    exiger(avant.every((n) => n >= 1), `le semis d'images a échoué (${avant})`);
    await p.click(REGLAGES);
    await p.click('dialog[open] summary:has-text("Exporter")');
    const [telechargement] = await Promise.all([p.waitForEvent('download'), p.click('dialog[open] button:has-text("Enregistrer le fichier")')]);
    const fichier = readFileSync(await telechargement.path());
    const exporte = JSON.parse(fichier.toString('utf8'));
    const nb = (g) => Object.keys(exporte.images?.[g] ?? {}).length;
    // Une boîte peut encore arriver de BrickLink pendant le parcours : le fichier en a au moins autant que le semis.
    const dansFichier = [nb('photos'), nb('boites'), nb('rendus'), nb('extras')];
    exiger(dansFichier.every((n, i) => n >= avant[i]), `l'export doit contenir toutes les images (au moins ${avant}, fichier ${dansFichier})`);
    exiger(Object.values(exporte.images.photos).every((v) => v.startsWith('/9j/')), 'les images exportées doivent être des JPEG');
    exiger(Object.keys(exporte.images.photos).some((k) => k.endsWith('#2')), 'la deuxième photo d\'un set doit être dans l\'export');
    exiger(exporte.sets.find((x) => x.nom === 'Souhait 0')?.prix === 249 && exporte.sets.find((x) => x.nom === 'Souhait 2')?.prixSource === 'brickset-de', 'les prix doivent être dans l\'export');
    await p.waitForSelector('dialog[open] [role=status]:has-text("image")');
    // L'appareil perd ses images.
    await p.evaluate(() => new Promise((res, rej) => {
      const o = indexedDB.open('bl_photos');
      o.onerror = () => rej(o.error);
      o.onsuccess = () => {
        const tx = o.result.transaction(['photos', 'boites', 'rendus', 'extras'], 'readwrite');
        for (const m of ['photos', 'boites', 'rendus', 'extras']) tx.objectStore(m).clear();
        tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error);
      };
    }));
    exiger(await nbBoitesStock(p, 'photos') === 0 && await nbBoitesStock(p, 'rendus') === 0, 'IndexedDB aurait dû être vidée');
    await p.click('dialog[open] summary:has-text("Restaurer un fichier")');
    await p.setInputFiles('dialog[open] label:has-text("Choisir un fichier JSON") input[type=file]', { name: 'sauvegarde.json', mimeType: 'application/json', buffer: fichier });
    await p.waitForSelector('dialog[open] .avis:has-text("remplaceront celles de cet appareil")');
    await p.click('dialog[open] button:has-text("Fusionner")');
    await p.waitForSelector('dialog[open] [role=status]:has-text("restaurée")', { timeout: 40000 });
    const apres = [await nbBoitesStock(p, 'photos'), await nbBoitesStock(p, 'boites'), await nbBoitesStock(p, 'rendus'), await nbBoitesStock(p, 'extras')];
    exiger(apres.every((n, i) => n === dansFichier[i]), `les images doivent revenir à l'identique (fichier ${dansFichier}, après ${apres})`);
  },
  // Collection vers wishlist : la confirmation dit ce qui est perdu, la priorité se choisit, et l'annulation
  // juste après remet le set exactement comme avant (état et date d'achat compris).
  'fiche (remettre en wishlist)': async (p) => {
    await p.locator('.carte').first().click();
    await p.click('button.fiche__remise');
    await p.waitForSelector('[role=alertdialog]:has-text("Perdus")');
  },
  'remettre en wishlist : fiche, avec annulation': async (p) => {
    const lire = () => p.evaluate(() => JSON.parse(localStorage.getItem('bl_v1')).sets);
    const avant = await lire();
    await p.locator('.carte').first().click();
    await p.click('button.fiche__remise');
    await p.click('[role=alertdialog] .puce:text-is("Envie")');
    await p.click('[role=alertdialog] button:has-text("Remettre en wishlist")');
    await p.waitForSelector('.avis:has-text("remis en wishlist")');
    const apres = await lire();
    const bouge = apres.filter((x) => x.statut === 'souhaité' && avant.find((y) => y.id === x.id)?.statut === 'possédé');
    exiger(bouge.length === 1, 'un seul set doit passer de la collection à la wishlist');
    exiger(bouge[0].priorite === 'un-jour' && bouge[0].etat === null && bouge[0].dateAchat === null && bouge[0].emplacement === '', 'la priorité doit être posée et les champs de collection effacés');
    exiger(bouge[0].etiquettes.length === (avant.find((y) => y.id === bouge[0].id).etiquettes ?? []).length, 'les étiquettes doivent être gardées');
    await p.click('.avis button:has-text("Annuler")');
    const restaure = (await lire()).find((x) => x.id === bouge[0].id);
    const origine = avant.find((x) => x.id === bouge[0].id);
    exiger(restaure.statut === 'possédé' && restaure.etat === origine.etat && restaure.dateAchat === origine.dateAchat, 'l\'annulation doit rendre l\'état et la date d\'achat');
  },
  'sélection : remettre en wishlist (aperçu)': async (p) => {
    await p.click(SELECTIONNER);
    await p.locator('.carte').nth(0).click(); await p.locator('.carte').nth(1).click();
    await p.click('.nav__item:has-text("Wishlist")');
    await p.waitForSelector('dialog[open] [role=alert]:has-text("Perdus")');
  },
  'remettre en wishlist : sélection': async (p) => {
    const nbSouhaites = () => p.evaluate(() => JSON.parse(localStorage.getItem('bl_v1')).sets.filter((x) => x.statut === 'souhaité').length);
    const avant = await nbSouhaites();
    await p.click(SELECTIONNER);
    await p.locator('.carte').nth(0).click(); await p.locator('.carte').nth(1).click();
    await p.click('.nav__item:has-text("Wishlist")');
    await p.click('dialog[open] .puce:text-is("Prioritaire")');
    await p.click('dialog[open] button:has-text("Remettre 2 sets")');
    await p.waitForSelector('.avis:has-text("2 sets remis en wishlist")');
    exiger(await nbSouhaites() === avant + 2, 'deux sets doivent arriver en wishlist');
    await p.click('.avis button:has-text("Annuler")');
    exiger(await nbSouhaites() === avant, 'l\'annulation doit remettre les deux sets en collection');
  },
  // Dates de sortie : affichage, filtre, saisie à la main, puis mise à jour par le relais (simulé plus bas).
  'wishlist (dates de sortie)': async (p) => {
    await sortiesParPaliers(p);
    await p.click('.nav__item:has-text("Wishlist")');
    await p.waitForSelector('.carte:has-text("Sort ")');
    exiger(await p.locator('button:has-text("Récupérer dates et prix")').count() === 0, 'le bouton de mise à jour ne doit plus encombrer la wishlist (il est dans Réglages)');
    exiger(await p.locator('button[aria-label="Copier la liste"]').count() === 1, 'le bouton « Copier la liste » manque');
  },
  'wishlist grille (dates de sortie)': async (p) => {
    await sortiesParPaliers(p);
    await p.click(GRILLE);
    await p.click('.nav__item:has-text("Wishlist")');
    await p.waitForSelector('.carte--tuile .badge-sortie');
  },
  // Bandeau « Sort dans… » en bas de la photo (sets pas encore sortis), couleur selon le délai : loin (plus de 90 jours), mois (31 à 90), proche (30 et
  // moins). La date exacte reste sur la fiche ; le texte de la carte n'en parle plus ; un set qui a le bandeau de retrait n'a pas celui-ci.
  'wishlist (bandeau sortie)': async (p) => {
    await sortiesParPaliers(p);
    await p.click('.nav__item:has-text("Wishlist")');
    await p.waitForSelector('.carte .badge-sortie');
    const palier = (nom) => p.locator(`.carte:has-text("${nom}") .badge-sortie`).getAttribute('class');
    exiger(/--loin/.test(await palier('Souhait 0')) && /--mois/.test(await palier('Souhait 1')) && /--proche/.test(await palier('Souhait 2')), 'les paliers de couleur du bandeau (loin, mois, proche) sont faux');
    exiger(await p.locator('.carte:has-text("Souhait 2") .badge-sortie').innerText().then((t) => /Sort dans 10 j/i.test(t)), 'le délai doit être écrit sur le bandeau');
    exiger(await p.locator('.carte:has-text("Souhait 0") .carte__etat:has-text("Sort le")').count() === 0, 'le texte de la carte ne doit plus donner la date de sortie');
    exiger(await p.locator('.carte:has-text("Souhait 2") .carte__nom .visuellement-cache').innerText().then((t) => /sort dans 10 jours/.test(t)), 'le lecteur d\'écran doit entendre le délai');
    const bande = await p.locator('.carte:has-text("Souhait 2") .badge-sortie').boundingBox();
    const photo = await p.locator('.carte:has-text("Souhait 2") .carte__photo').boundingBox();
    exiger(bande && photo && bande.width > photo.width * 0.95 && Math.abs((bande.y + bande.height) - (photo.y + photo.height)) < 3, 'le bandeau doit être collé au bas de la photo');
  },

  'filtres (sortie)': async (p) => {
    await p.click('.nav__item:has-text("Wishlist")');
    await p.click(FILTRES);
    await p.click('dialog[open] .groupe__ligne:has-text("Sortie")');
    await p.waitForSelector('dialog[open] .puce:text-is("À venir")');
  },
  'dates de sortie : filtre et tri': async (p) => {
    await p.click('.nav__item:has-text("Wishlist")');
    const total = await p.locator('.carte').count();
    await p.click(FILTRES);
    await p.click('dialog[open] .groupe:has(.groupe__ligne:has-text("Sortie")) .groupe__ligne');
    await p.click('dialog[open] .groupe:has(.groupe__ligne:has-text("Sortie")) .puce:text-is("À venir")');
    await p.click('dialog[open] .bouton--plein');
    exiger(await p.locator('.carte').count() === 1 && total > 1, 'le filtre « À venir » doit garder exactement le set annoncé');
    await p.click(FILTRES);
    await p.click('dialog[open] .groupe:has(.groupe__ligne:has-text("Sortie")) .puce:text-is("Déjà sorti")');
    await p.click('dialog[open] .bouton--plein');
    exiger(await p.locator('.carte').count() === 1, 'le filtre « Déjà sorti » doit garder exactement le set sorti');
  },
  // Prix officiel (wishlist) : affichage avec total, saisie à la main, filtre et tri, puis pré-remplissage par le relais.
  // Données de départ : Souhait 0 à 249 € saisi, Souhait 1 sans prix, Souhait 2 à 59,99 € pré-rempli (DE).
  'wishlist (prix)': async (p) => {
    await p.click('.nav__item:has-text("Wishlist")');
    await p.waitForSelector('.total-prix');
    const total = await p.innerText('.total-prix');
    exiger(/Total\s*:\s*308,99\s€\s·\s1 sans prix/.test(total.replace(/\u202f|\u00a0/g, ' ')), `le total de la wishlist est faux : « ${total} »`);
    exiger(await p.locator('.carte:has-text("Souhait 0"):has-text("249")').count() === 1, 'le prix manque sur la carte');
    exiger(await p.locator('.pastille-source').count() === 0, 'les cartes ne portent plus de pastille DE');
    exiger(await p.locator('.carte:has-text("Souhait 2"):has-text("59,99")').count() === 1, 'le prix pré-rempli doit rester affiché sur la carte');
  },
  'wishlist grille (prix)': async (p) => {
    await p.click(GRILLE);
    await p.click('.nav__item:has-text("Wishlist")');
    await p.waitForSelector('.carte--tuile .carte__prix');
  },
  // Prix par pièce (wishlist) : pastille sur la carte, la tuile et la fiche (verte sous 8 ct, jaune au-dessus de 12 ct, neutre entre les
  // deux), tri « Meilleur prix par pièce ». Départ : Souhait 0 à 249 € / 1 500 pièces (17 ct, cher), Souhait 1 sans prix, Souhait 2 à 59,99 € / 4 500 pièces (1,3 ct, bon).
  'wishlist (prix par pièce)': async (p) => {
    await p.click('.nav__item:has-text("Wishlist")');
    await p.waitForSelector('.pastille-pp');
    exiger(await p.locator('.carte:has-text("Souhait 0") .pastille-pp--cher').innerText().then((t) => /17 ct\/pièce/.test(t)), 'Souhait 0 doit afficher 17 ct/pièce en jaune');
    exiger(await p.locator('.carte:has-text("Souhait 2") .pastille-pp--bon').innerText().then((t) => /1,3 ct\/pièce/.test(t)), 'Souhait 2 doit afficher 1,3 ct/pièce en vert');
    exiger(await p.locator('.carte:has-text("Souhait 1") .pastille-pp').count() === 0, 'un set sans prix n\'a pas de prix par pièce');
    exiger(await p.locator('.carte:has-text("Souhait 2") .pastille-pp .visuellement-cache').innerText().then((t) => /bon prix/.test(t)), 'le lecteur d\'écran doit entendre « bon prix »');
  },
  'wishlist grille (prix par pièce)': async (p) => {
    await p.click(GRILLE);
    await p.click('.nav__item:has-text("Wishlist")');
    await p.waitForSelector('.carte--tuile .pastille-pp');
  },
  'wishlist : tri par prix par pièce': async (p) => {
    await p.click('.nav__item:has-text("Wishlist")');
    await trier(p, 'Meilleur prix par pièce');
    const noms = await p.locator('.carte .carte__nom').allInnerTexts();
    exiger(JSON.stringify(noms.map((n) => n.replace(/\s+\(.*/, ''))) === JSON.stringify(['Souhait 2', 'Souhait 0', 'Souhait 1']), `ordre du tri par prix par pièce inattendu : ${noms.join(' | ')}`);
  },
  'fiche (prix par pièce)': async (p) => {
    await p.click('.nav__item:has-text("Wishlist")');
    await p.locator('.carte:has-text("Souhait 0")').click();
    await p.waitForSelector('.fiche__ligne:has(dt:text-is("Prix")) .pastille-pp--cher');
  },
  // Bloc « À venir » des Stats : sorties et retraits à venir de la wishlist, par mois, en frise ; un appui ouvre la fiche.
  // Départ : Souhait 0 (retrait dans 90 jours, sortie l'an prochain), Souhait 1 (retiré depuis 30 jours : absent), Souhait 2 (sans date).
  'stats (à venir)': async (p) => {
    await p.click('.nav__item:has-text("Stats")');
    await ongletStats(p, 'wishlist');
    await p.waitForSelector('.avenir');
    const evts = await p.locator('.avenir__evt').allInnerTexts();
    exiger(evts.length === 2 && evts.every((t) => /Souhait 0/.test(t)), `le bloc « À venir » doit montrer les deux événements de Souhait 0 : ${evts.join(' | ')}`);
    exiger(await p.locator('.avenir__chip--retrait').count() === 1 && await p.locator('.avenir__chip--sortie').count() === 1, 'un retrait et une sortie');
    exiger(await p.locator('.avenir:has-text("Souhait 1")').count() === 0, 'un set déjà retiré n\'a rien à faire dans « À venir »');
  },
  'stats : À venir ouvre la fiche': async (p) => {
    await p.click('.nav__item:has-text("Stats")');
    await ongletStats(p, 'wishlist');
    await p.waitForSelector('.avenir');
    await p.locator('.avenir__bloc').first().click();
    await p.waitForSelector('.heros__legende');
    exiger(await p.locator('.heros__titre h2').innerText().then((t) => /Souhait 0/.test(t)), 'la fiche de Souhait 0 doit s\'ouvrir');
  },
  // La fiche, elle, dit d'où vient un prix pré-rempli (« prix DE »), pas celle d'un prix saisi à la main.
  'fiche : origine du prix': async (p) => {
    await p.click('.nav__item:has-text("Wishlist")');
    await p.locator('.carte:has-text("Souhait 2")').click();
    await p.waitForSelector('.fiche__ligne--edit:has(dt:text-is("Prix")) .fiche__valeur');
    exiger(/prix DE/.test(await p.locator('.fiche__ligne--edit:has(dt:text-is("Prix")) .fiche__valeur').innerText()), 'la fiche doit dire « prix DE » pour un prix pré-rempli');
  },
  'fiche : prix saisi sans marque': async (p) => {
    await p.click('.nav__item:has-text("Wishlist")');
    await p.locator('.carte:has-text("Souhait 0")').click();
    await p.waitForSelector('.fiche__ligne--edit:has(dt:text-is("Prix")) .fiche__valeur');
    exiger(!/prix DE/.test(await p.locator('.fiche__ligne--edit:has(dt:text-is("Prix")) .fiche__valeur').innerText()), 'un prix saisi à la main ne doit pas être marqué « prix DE »');
  },
  // Une cellule ouverte de la fiche (prix, étiquettes, boîte, notice) garde son champ DANS la cellule et dans l'écran : ni deuxième colonne, ni largeur en trop.
  // Un champ rejeté hors de l'écran faisait défiler toute la fiche en largeur au premier appui dans le champ.
  'fiche : cellules ouvertes restent dans la largeur': async (p) => {
    const dansLaLargeur = async (libelle) => {
      await p.locator(`.fiche__ligne:has(dt:text-is("${libelle}")) .fiche__valeur`).click();
      await p.waitForSelector(`.fiche__ligne:has(dt:text-is("${libelle}")) .fiche__edition`);
      const m = await p.evaluate((l) => {
        const ligne = [...document.querySelectorAll('.fiche__ligne')].find((x) => x.querySelector('dt')?.textContent === l);
        const rl = ligne.getBoundingClientRect();
        const dehors = [...ligne.querySelectorAll('*')].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > rl.right + 1 || r.left < rl.left - 1); }).map((e) => `${e.tagName}.${String(e.className).slice(0, 24)}`);
        const colonnes = new Set([...ligne.children].map((c) => Math.round(c.getBoundingClientRect().left)));
        return { dehors, colonnes: colonnes.size, droite: Math.round(rl.right), largeur: innerWidth };
      }, libelle);
      exiger(m.dehors.length === 0 && m.colonnes === 1 && m.droite <= m.largeur, `la cellule « ${libelle} » ouverte déborde (${JSON.stringify(m)})`);
      await p.locator(`.fiche__ligne:has(dt:text-is("${libelle}")) .fiche__valeur`).click(); // la referme
    };
    await p.click('.nav__item:has-text("Wishlist")');
    await p.locator('.carte:has-text("Souhait 0")').click();
    await p.waitForSelector('.fiche__ligne:has(dt:text-is("Prix"))');
    await dansLaLargeur('Prix');
    await dansLaLargeur('Étiquettes');
    await p.keyboard.press('Escape');
    await p.click('.nav__item:has-text("Collection")');
    await p.locator('.carte').first().click();
    await p.waitForSelector('.fiche__ligne:has(dt:text-is("Boîte"))');
    await dansLaLargeur('Boîte');
    await dansLaLargeur('Notice');
  },
  'fiche (prix)': async (p) => {
    await p.click('.nav__item:has-text("Wishlist")');
    await p.locator('.carte:has-text("Souhait 2")').click();
    await p.click('.fiche__ligne--edit:has(dt:text-is("Prix")) .fiche__valeur');
    await p.waitForSelector('input[aria-label="Prix en euros"]');
  },
  'fiche : prix saisi à la main': async (p) => {
    await p.click('.nav__item:has-text("Wishlist")');
    await p.locator('.carte:has-text("Souhait 1")').click();
    await p.click('.fiche__ligne--edit:has(dt:text-is("Prix")) .fiche__valeur');
    await p.fill('input[aria-label="Prix en euros"]', 'beaucoup');
    await p.click('button:has-text("Enregistrer")');
    await p.waitForSelector(':text("Prix invalide")');
    await p.fill('input[aria-label="Prix en euros"]', '89,9');
    await p.click('button:has-text("Enregistrer")');
    await p.waitForSelector('.fiche__ligne--edit:has(dt:text-is("Prix")) .fiche__valeur:has-text("89,90")');
    const s = await p.evaluate(() => JSON.parse(localStorage.getItem('bl_v1')).sets.find((x) => x.nom === 'Souhait 1'));
    exiger(s.prix === 89.9 && s.prixSource === 'manuelle', 'le prix saisi n\'est pas enregistré comme manuel');
  },
  'prix : filtre et tri': async (p) => {
    await p.click('.nav__item:has-text("Wishlist")');
    await p.click(FILTRES);
    await p.waitForSelector('dialog[open] .puce:text-is("Prix croissant")');
    await p.click('dialog[open] .groupe:has(.groupe__ligne:has-text("Prix")) .groupe__ligne');
    await p.click('dialog[open] .groupe:has(.groupe__ligne:has-text("Prix")) .puce:text-is("200 € et plus")');
    await p.click('dialog[open] .bouton--plein');
    exiger(await p.locator('.carte').count() === 1 && await p.locator('.carte:has-text("Souhait 0")').count() === 1, 'le filtre « 200 € et plus » doit garder seulement Souhait 0');
    await p.click('.nav__item:has-text("Collection")');
    await p.click(FILTRES);
    exiger(await p.locator('dialog[open] .puce:text-is("Prix croissant")').count() === 0, 'le tri par prix ne concerne pas la collection');
  },
  'prix : tri croissant': async (p) => {
    await p.click('.nav__item:has-text("Wishlist")');
    await p.click(FILTRES);
    await p.click('dialog[open] .puce:text-is("Prix croissant")');
    await p.click('dialog[open] .bouton--plein');
    const noms = await p.locator('.carte .carte__nom').allInnerTexts();
    exiger(noms[0].includes('Souhait 2') && noms[1].includes('Souhait 0') && noms[2].includes('Souhait 1'), `tri par prix croissant faux : ${noms.join(' | ')}`);
  },
  'prix : pré-remplissage par le relais': async (p) => {
    await p.evaluate(() => localStorage.setItem('bl_relais', JSON.stringify({ url: 'https://relais.test', jeton: '' })));
    await p.reload(); await p.waitForSelector('.carte');
    await mettreAJourParLesReglages(p);
    await p.waitForSelector('dialog[open] .avis:has-text("prix")', { timeout: 40000 });
    await p.click('dialog[open] button[aria-label="Fermer"]');
    const sets = await p.evaluate(() => JSON.parse(localStorage.getItem('bl_v1')).sets);
    const prix = (nom) => { const s = sets.find((x) => x.nom === nom); return [s.prix, s.prixSource]; };
    exiger(JSON.stringify(prix('Souhait 0')) === '[249,"manuelle"]', 'un prix saisi à la main a été écrasé');
    exiger(JSON.stringify(prix('Souhait 1')) === '[129.99,"brickset-de"]', 'le prix manquant n\'a pas été pré-rempli');
    exiger(JSON.stringify(prix('Souhait 2')) === '[129.99,"brickset-de"]', 'le prix DE n\'a pas été rafraîchi');
  },
  'fiche : date de sortie saisie à la main': async (p) => {
    await p.click('.nav__item:has-text("Wishlist")');
    await p.locator('.carte:has-text("Souhait 2")').click();
    await p.click('.fiche__ligne--edit:has(dt:text-is("Sortie")) .fiche__valeur');
    const dans = new Date(); dans.setDate(dans.getDate() + 40);
    const iso = `${dans.getFullYear()}-${String(dans.getMonth() + 1).padStart(2, '0')}-${String(dans.getDate()).padStart(2, '0')}`;
    await p.fill('input[type=date][aria-label="Sortie"]', iso);
    await p.waitForSelector('.fiche__ligne--edit:has(dt:text-is("Sortie")):has-text("dans 40 jours")');
    const stocke = await p.evaluate(() => JSON.parse(localStorage.getItem('bl_v1')).sets.find((x) => x.nom === 'Souhait 2'));
    exiger(stocke.dateSortie === iso && stocke.sortieSource === 'manuelle', 'la date saisie n\'est pas enregistrée comme manuelle');
  },
  'dates de sortie : mise à jour par le relais': async (p) => {
    await p.evaluate(() => localStorage.setItem('bl_relais', JSON.stringify({ url: 'https://relais.test', jeton: '' })));
    await p.reload(); await p.waitForSelector('.carte');
    await mettreAJourParLesReglages(p);
    await p.waitForSelector('dialog[open] .avis:has-text("enregistrée")', { timeout: 40000 });
    await p.click('dialog[open] button[aria-label="Fermer"]');
    const sets = await p.evaluate(() => JSON.parse(localStorage.getItem('bl_v1')).sets);
    const brickset = sets.filter((x) => x.sortieSource === 'brickset');
    exiger(brickset.length > 1, 'aucune date n\'a été enregistrée depuis le relais');
    exiger(brickset.every((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.dateSortie)), 'une date du relais est mal formée');
    const manuel = sets.find((x) => x.nom === 'Souhait 0');
    exiger(manuel.sortieSource === 'manuelle' && manuel.dateSortie.endsWith('-03-01'), 'une date saisie à la main a été écrasée');
  },
  // Les boutons d'images (planche, chercher, garder, boîte, photo) sont repliés sous le chevron « Images et photos » : fermé au départ.
  'fiche (images repliées)': async (p) => {
    await p.locator('.carte:has-text("Set numéro 1 avec")').click();
    await p.waitForSelector('.photo-menu__bouton');
    exiger(await p.locator('.photo-menu__bouton').getAttribute('aria-expanded') === 'false', 'le chevron des images doit être fermé au départ');
    exiger(await p.locator('.photo-actions').count() === 0 && await p.locator('button:has-text("Toutes les images")').count() === 0, 'aucun bouton d\'images ne doit rester sous l\'image quand le chevron est fermé');
  },
  'fiche (images dépliées)': async (p) => {
    await p.locator('.carte:has-text("Set numéro 1 avec")').click();
    await p.click('.photo-menu__bouton');
    await p.waitForSelector('.photo-menu__corps button:has-text("Toutes les images")');
    exiger(await p.locator('.photo-menu__bouton').getAttribute('aria-expanded') === 'true', 'le chevron doit être ouvert après l\'appui');
  },
  // Carrousel de la fiche : boîte, rendu, photos personnelles (jusqu'à six), puis « ajouter ». Glisser ou flèches pour passer de l'une à l'autre,
  // un appui ouvre l'image en plein écran. La fiche s'ouvre sur l'image choisie pour la liste.
  'fiche (carrousel)': async (p) => {
    await p.locator('.carte:has-text("Set numéro 1 avec")').click();
    await p.waitForSelector('.heros__legende');
    await p.click('button[aria-label="Image suivante"]');
    await p.waitForSelector('.heros__fleche--gauche');
  },
  'plein écran (visionneuse)': async (p) => {
    await p.locator('.carte:has-text("Set numéro 1 avec")').click();
    await p.click('.heros__ouvrir');
    await p.waitForSelector('dialog.visionneuse[open] .visionneuse__image');
  },
  'plein écran : zoom, flèches, fermeture': async (p) => {
    await p.locator('.carte:has-text("Set numéro 1 avec")').click();
    await p.click('.heros__ouvrir');
    await p.waitForSelector('dialog.visionneuse[open]');
    const legende = () => p.locator('.visionneuse__legende').innerText();
    exiger(/Boîte · 1\/2/.test(await legende()), `légende inattendue : ${await legende()}`);
    await p.click('.visionneuse__image');
    await p.waitForSelector('.visionneuse__scene--zoom');
    await p.click('.visionneuse__image');
    await p.waitForFunction(() => !document.querySelector('.visionneuse__scene--zoom'));
    await p.keyboard.press('ArrowRight');
    await p.waitForFunction(() => /Rendu · 2\/2/.test(document.querySelector('.visionneuse__legende').textContent));
    exiger(await p.locator('button[aria-label="Image suivante"]:disabled').count() === 1, 'la dernière image n\'a pas de suivante');
    await p.keyboard.press('ArrowLeft');
    await p.waitForFunction(() => /Boîte · 1\/2/.test(document.querySelector('.visionneuse__legende').textContent));
    await p.click('button[aria-label="Fermer le plein écran"]');
    await p.waitForFunction(() => !document.querySelector('dialog.visionneuse'));
    exiger(await p.locator('.heros__legende').count() === 1, 'la fiche doit rester ouverte après le plein écran');
  },
  'plein écran : choisir l\'image de la liste': async (p) => {
    await p.locator('.carte:has-text("Set numéro 1 avec")').click();
    await p.click('.heros__ouvrir');
    await p.keyboard.press('ArrowRight');
    await p.click('dialog.visionneuse button:has-text("Pour la liste")');
    await p.waitForSelector('dialog.visionneuse button[aria-pressed=true]:has-text("Image de la liste")');
    exiger(await p.evaluate(() => JSON.parse(localStorage.getItem('bl_v1')).sets.filter((x) => x.imageListe === 'rendu').length) === 1, 'le rendu doit être l\'image de la liste');
  },
  'fiche : s\'ouvre sur l\'image choisie pour la liste': async (p) => {
    await p.locator('.carte:has-text("Set numéro 1 avec")').click();
    exiger(/^Boîte/.test(await p.locator('.heros__legende').innerText()), 'sans choix, la fiche s\'ouvre sur la boîte');
    await p.click('button[aria-label="Image suivante"]');
    await p.click('button[aria-label="Utiliser dans la liste"]');
    await p.waitForSelector('.heros__etoile[aria-pressed=true]');
    await p.reload(); await p.waitForSelector('.carte');
    await p.locator('.carte:has-text("Set numéro 1 avec")').click();
    await p.waitForSelector('.heros__legende:has-text("Rendu")');
    exiger(await p.locator('.heros__legende .puce__etoile').count() === 1, 'l\'image de la liste doit porter l\'étoile dans la légende');
  },
  'photos : plusieurs par set, choisir la deuxième pour la liste': async (p) => {
    const cartePhoto = () => p.evaluate(() => document.querySelectorAll('.carte img.vignette[data-origine="photo"]').length);
    await p.locator('.carte').first().click();
    for (let i = 0; i < 2; i += 1) {
      await allerA(p, 'Ajouter une photo');
      await choisirPhoto(p);
      await p.waitForSelector('dialog[open] .recadrage__image');
      await p.click('dialog[open] button:has-text("Enregistrer")');
      await p.waitForSelector('.heros__legende:has-text("Ma photo")');
    }
    await p.waitForSelector('.heros__legende:has-text("Ma photo 2")');
    exiger(await p.evaluate(() => new Promise((res) => { const o = indexedDB.open('bl_photos'); o.onsuccess = () => { const g = o.result.transaction('photos').objectStore('photos').getAllKeys(); g.onsuccess = () => res(g.result.length); }; })) === 2, 'deux photos doivent être gardées');
    exiger(await cartePhoto() === 0, 'une photo non choisie apparaît déjà dans la liste');
    await p.click('button[aria-label="Utiliser dans la liste"]');
    await p.waitForFunction(() => document.querySelectorAll('.carte img.vignette[data-origine="photo"]').length === 1);
    exiger(await p.evaluate(() => JSON.parse(localStorage.getItem('bl_v1')).sets.filter((x) => x.imageListe === 'photo-2').length) === 1, 'la deuxième photo doit être l\'image de la liste');
    // La fiche s'ouvre sur cette photo.
    await p.reload(); await p.waitForSelector('.carte');
    await p.locator('.carte').first().click();
    await p.waitForSelector('.heros__legende:has-text("Ma photo 2")');
    // Retirer la photo choisie remet le set en automatique.
    await ouvrirImages(p); await p.click('.photo-actions button:has-text("Retirer")');
    await p.click('[role=alertdialog] button:has-text("Retirer")');
    await p.waitForSelector('.heros__legende:has-text("Boîte")');
    exiger(await p.evaluate(() => JSON.parse(localStorage.getItem('bl_v1')).sets.filter((x) => x.imageListe).length) === 0, 'retirer l\'image de la liste doit remettre le set en automatique');
  },
  // Plein écran : « Partager » enregistre le fichier sur un navigateur qui ne partage pas (ici : téléchargement).
  'plein écran : enregistrer l\'image': async (p) => {
    await p.locator('.carte:has-text("Set numéro 1 avec")').click();
    await p.click('.heros__ouvrir');
    await p.waitForSelector('dialog.visionneuse[open] img.vignette--plein');
    const [telechargement] = await Promise.all([p.waitForEvent('download', { timeout: 8000 }), p.click('dialog.visionneuse .visionneuse__action:not([aria-pressed])')]);
    exiger(/^\d+-\d+-boite\.(png|jpg)$/.test(telechargement.suggestedFilename()), `nom de fichier inattendu : ${telechargement.suggestedFilename()}`);
  },
  // Une photo personnelle, comme toute image gardée sur l'appareil, s'affiche par une adresse blob: : la CSP doit laisser l'appli la relire.
  'plein écran : enregistrer une photo de l\'appareil': async (p) => {
    await p.locator('.carte:has-text("Set numéro 1 avec")').click();
    await allerA(p, 'Ajouter une photo');
    await choisirPhoto(p);
    await p.waitForSelector('dialog[open] .recadrage__image');
    await p.click('dialog[open] button:has-text("Enregistrer")');
    await p.waitForSelector('.heros__legende:has-text("Ma photo")');
    await p.click('.heros__ouvrir');
    await p.waitForSelector('dialog.visionneuse[open] img.vignette--plein');
    const source = await p.locator('dialog.visionneuse img.vignette--plein').evaluate((i) => i.currentSrc);
    exiger(source.startsWith('blob:'), `le parcours doit porter sur une image de l'appareil (${source})`);
    const [telechargement] = await Promise.all([p.waitForEvent('download', { timeout: 8000 }), p.click('dialog.visionneuse .visionneuse__action:not([aria-pressed])')]);
    exiger(/\.jpg$/.test(telechargement.suggestedFilename()), `nom de fichier inattendu : ${telechargement.suggestedFilename()}`);
  },
  // Images supplémentaires de Brickset (relais simulé : cinq images dont une « Box »). La liste se demande sur appui ; les images se voient en ligne ;
  // celles qu'on garde sont copiées sur l'appareil (et partent dans l'export) ; la planche les montre toutes en miniatures.
  'brickset : chercher les images (carrousel, planche)': async (p) => {
    await p.evaluate(() => localStorage.setItem('bl_relais', JSON.stringify({ url: 'https://relais.test', jeton: '' })));
    await p.reload(); await p.waitForSelector('.carte');
    let appels = 0;
    p.on('request', (r) => { if (r.url().includes('/galerie')) appels += 1; });
    await p.locator('.carte:has-text("Set numéro 1 avec")').click();
    await p.waitForSelector('.heros__legende');
    exiger(appels === 0, 'la liste Brickset ne doit pas être demandée avant l\'appui');
    await ouvrirImages(p); await p.click('button:has-text("Chercher les images Brickset")');
    await ouvrirImages(p); await p.waitForSelector('button:has-text("Toutes les images (7)")');
    exiger(appels === 1, `un seul appel attendu (${appels})`);
    exiger(await p.locator('button:has-text("Chercher les images Brickset")').count() === 0, 'le bouton de recherche disparaît une fois la liste reçue');
    await ouvrirImages(p); await p.click('button:has-text("Toutes les images (7)")');
    await p.waitForSelector('dialog[open] .planche__cellule');
    exiger(await p.locator('dialog[open] .planche__cellule').count() === 8, 'la planche doit montrer 7 images et la boîte probable en tête (8 cellules)');
    await p.locator('dialog[open] .planche__cellule').nth(3).click();
    await p.waitForSelector('.heros__legende:has-text("Brickset")');
    // La liste est gardée : rechargée, la fiche la montre sans nouvel appel.
    await p.reload(); await p.waitForSelector('.carte');
    await p.locator('.carte:has-text("Set numéro 1 avec")').click();
    await ouvrirImages(p); await p.waitForSelector('button:has-text("Toutes les images (7)")');
    exiger(appels === 1, 'la liste mémorisée ne doit pas être redemandée');
  },
  'planche (images Brickset)': async (p) => {
    await p.evaluate(() => localStorage.setItem('bl_relais', JSON.stringify({ url: 'https://relais.test', jeton: '' })));
    await p.reload(); await p.waitForSelector('.carte');
    await p.locator('.carte:has-text("Set numéro 1 avec")').click();
    await ouvrirImages(p); await p.click('button:has-text("Chercher les images Brickset")');
    await ouvrirImages(p); await p.click('button:has-text("Toutes les images (7)")');
    await p.waitForSelector('dialog[open] .planche__cellule');
  },
  'brickset : garder une image, la choisir pour la liste, l\'exporter': async (p) => {
    await p.evaluate(() => localStorage.setItem('bl_relais', JSON.stringify({ url: 'https://relais.test', jeton: '' })));
    await p.reload(); await p.waitForSelector('.carte');
    await p.locator('.carte:has-text("Set numéro 1 avec")').click();
    await ouvrirImages(p); await p.click('button:has-text("Chercher les images Brickset")');
    await ouvrirImages(p); await p.waitForSelector('button:has-text("Toutes les images (7)")');
    await allerA(p, 'Brickset');
    exiger(await nbBoitesStock(p, 'extras') === 0, 'rien ne doit être copié avant d\'avoir choisi de garder');
    await ouvrirImages(p); await p.click('button:has-text("Garder sur l\'appareil")');
    await p.waitForSelector('.heros__legende:has-text("gardée")');
    exiger(await nbBoitesStock(p, 'extras') === 1, 'l\'image gardée doit être dans le stockage');
    await p.waitForSelector('img[data-origine="extra"]');
    await p.click('button[aria-label="Utiliser dans la liste"]');
    await p.waitForFunction(() => document.querySelectorAll('.carte img.vignette[data-origine="extra"]').length === 1);
    exiger(await p.evaluate(() => JSON.parse(localStorage.getItem('bl_v1')).sets.filter((x) => x.imageListe === 'extra:a1.jpg').length) === 1, 'l\'image gardée doit être l\'image de la liste');
    // Retirée de l'appareil, elle ne peut plus représenter le set.
    await ouvrirImages(p); await p.click('button:has-text("Retirer de l\'appareil")');
    await p.waitForFunction(() => document.querySelectorAll('.carte img.vignette[data-origine="extra"]').length === 0);
    exiger(await nbBoitesStock(p, 'extras') === 0 && await p.evaluate(() => JSON.parse(localStorage.getItem('bl_v1')).sets.filter((x) => x.imageListe).length) === 0, 'retirer l\'image doit aussi retirer son choix pour la liste');
  },
  'brickset : choisir pour la liste garde l\'image (plein écran)': async (p) => {
    await p.evaluate(() => localStorage.setItem('bl_relais', JSON.stringify({ url: 'https://relais.test', jeton: '' })));
    await p.reload(); await p.waitForSelector('.carte');
    await p.locator('.carte:has-text("Set numéro 1 avec")').click();
    await ouvrirImages(p); await p.click('button:has-text("Chercher les images Brickset")');
    await ouvrirImages(p); await p.waitForSelector('button:has-text("Toutes les images (7)")');
    await allerA(p, 'Brickset');
    await p.click('.heros__ouvrir');
    await p.click('dialog.visionneuse button:has-text("Pour la liste")');
    await p.waitForSelector('dialog.visionneuse button[aria-pressed=true]:has-text("Image de la liste")');
    exiger(await nbBoitesStock(p, 'extras') === 1, 'choisir une image Brickset pour la liste doit la garder sur l\'appareil');
  },
  'brickset : une image « Box » devient la boîte': async (p) => {
    await p.evaluate(() => localStorage.setItem('bl_relais', JSON.stringify({ url: 'https://relais.test', jeton: '' })));
    await p.reload(); await p.waitForSelector('.carte');
    await p.locator('.carte:has-text("Set numéro 2 avec")').click(); // numéro pair : BrickLink n'a pas de boîte
    await ouvrirImages(p); await p.click('button:has-text("Chercher les images Brickset")');
    await ouvrirImages(p); await p.waitForSelector('button:has-text("Toutes les images")');
    await ouvrirImages(p); await p.click('button:has-text("Toutes les images")');
    await p.locator('dialog[open] .planche__cellule').first().click(); // la boîte probable est en tête
    await ouvrirImages(p); await p.click('button:has-text("Définir comme boîte")');
    for (let i = 0; i < 30 && await p.evaluate(() => new Promise((res) => { const o = indexedDB.open('bl_photos'); o.onsuccess = () => { const g = o.result.transaction('boites').objectStore('boites').getAllKeys(); g.onsuccess = () => res(g.result.includes('10002-1')); }; })) === false; i += 1) await p.waitForTimeout(150);
    exiger(await p.evaluate(() => new Promise((res) => { const o = indexedDB.open('bl_photos'); o.onsuccess = () => { const g = o.result.transaction('boites').objectStore('boites').getAllKeys(); g.onsuccess = () => res(g.result.includes('10002-1')); }; })), 'l\'image « Box » doit devenir la boîte du set');
    await p.waitForSelector('.heros__legende:has-text("Boîte")');
  },
  // Image de la liste : choisie sur la fiche (étoile), puis par la règle des Réglages. La carte montre
  // la photo (une image « blob: », lue dans IndexedDB) seulement dans ces cas.
  'photo : choisie pour la liste (fiche)': async (p) => {
    const cartePhoto = () => p.evaluate(() => document.querySelectorAll('.carte img.vignette[data-origine="photo"]').length);
    await p.locator('.carte').first().click();
    await allerA(p, 'Ajouter une photo');
    await choisirPhoto(p);
    await p.waitForSelector('dialog[open] .recadrage__image');
    await p.click('dialog[open] button:has-text("Enregistrer")');
    await p.waitForSelector('img.vignette--fiche[alt^="Ma photo"]');
    exiger(await cartePhoto() === 0, 'une photo non choisie apparaît déjà dans la liste');
    await p.click('button[aria-label="Utiliser dans la liste"]');
    await p.waitForSelector('.heros__etoile[aria-pressed=true]');
    await p.waitForFunction(() => document.querySelectorAll('.carte img.vignette[data-origine="photo"]').length === 1);
    exiger(await p.evaluate(() => JSON.parse(localStorage.getItem('bl_v1')).sets.filter((x) => x.imageListe === 'photo').length) === 1, 'le choix n\'est pas enregistré dans la fiche');
    await p.click('.heros__etoile[aria-pressed=true]');
    await p.waitForFunction(() => document.querySelectorAll('.carte img.vignette[data-origine="photo"]').length === 0);
  },
  'photo : règle des Réglages': async (p) => {
    await p.locator('.carte').first().click();
    await allerA(p, 'Ajouter une photo');
    await choisirPhoto(p);
    await p.waitForSelector('dialog[open] .recadrage__image');
    await p.click('dialog[open] button:has-text("Enregistrer")');
    await p.waitForSelector('img.vignette--fiche[alt^="Ma photo"]');
    const fermer = p.locator('dialog[open] button[aria-label="Fermer"]');
    if (await fermer.count()) await fermer.click();
    await p.click(REGLAGES);
    await p.click('dialog[open] [aria-label="Image des cartes"] .puce:has-text("Ma photo")'); // Apparence est ouverte d'emblée
    await p.click('dialog[open] button[aria-label="Fermer"]');
    await p.waitForFunction(() => document.querySelectorAll('.carte img.vignette[data-origine="photo"]').length === 1);
    await p.reload(); await p.waitForSelector('.carte');
    await p.waitForFunction(() => document.querySelectorAll('.carte img.vignette[data-origine="photo"]').length === 1);
  },
  'photo : enregistrée, relue, retirée': async (p) => {
    await p.locator('.carte').first().click();
    await allerA(p, 'Ajouter une photo');
    await choisirPhoto(p);
    await p.waitForSelector('dialog[open] .recadrage__image');
    await p.click('dialog[open] button:has-text("Enregistrer")');
    await p.waitForSelector('img.vignette--fiche[alt^="Ma photo"]');
    const octets = await tailleEnStock(p);
    exiger(octets > 0 && octets < 300 * 1024, `photo gardée de ${octets} octets (attendu : réduite, moins de 300 Ko)`);
    await p.reload(); await p.waitForSelector('.carte');
    await p.locator('.carte').first().click();
    await allerA(p, 'Ma photo');
    await p.waitForSelector('img.vignette--fiche[alt^="Ma photo"]');
    await ouvrirImages(p); await p.click('.photo-actions button:has-text("Retirer")');
    await p.click('[role=alertdialog] button:has-text("Retirer")');
    await p.waitForSelector('.heros__legende:has-text("Boîte")');
    exiger(await tailleEnStock(p) === 0, 'la photo retirée est encore en stock');
  },
  'liste par emplacement': async (p) => { await trier(p, 'Emplacement'); await p.waitForSelector('.rangee'); },
  'liste par emplacement (sélection)': async (p) => {
    await trier(p, 'Emplacement');
    await p.click(SELECTIONNER);
    await p.locator('.rangee button:has-text("Choisir ce groupe")').first().click();
  },
  'wishlist (tri par priorité)': async (p) => {
    await p.click('.nav__item:has-text("Wishlist")');
    await trier(p, 'Priorité');
  },
  'formulaire (dates)': async (p) => { await p.locator('.carte').first().click(); await p.locator('dialog[open] button:has-text("Plus d\'options"), aside.detail button:has-text("Plus d\'options")').first().click(); await p.locator('input[type=date]').first().scrollIntoViewIfNeeded(); },
  'filtres (étiquette)': async (p) => { await p.click(FILTRES); await p.click('.groupe__ligne:has-text("Étiquette")'); },
  'grille': async (p) => { await p.click(GRILLE); await p.waitForSelector('.liste--grille'); },
  'grille (sélection)': async (p) => {
    await p.click(GRILLE); await p.click(SELECTIONNER);
    await p.locator('.carte').nth(0).click(); await p.locator('.carte').nth(1).click();
  },
  'grille par emplacement': async (p) => { await p.click(GRILLE); await trier(p, 'Emplacement'); await p.waitForSelector('.rangee .liste--grille'); },
  // À 840 px et plus : le panneau de détail à droite (le deuxième set choisi) ; dessous, la feuille.
  'détail d\'un set': async (p) => { await p.locator('.carte').nth(1).click(); },
  // Le bouton de thème de l'en-tête : un appui (auto vers clair), l'écran doit rester conforme.
  'bouton de thème': async (p) => { await p.click('button[aria-label^="Thème"]'); await p.waitForTimeout(150); },
  // Une nouvelle version est prête : le bandeau propose « Plus tard » et « Recharger » à toutes les largeurs.
  'nouvelle version (bandeau)': async (p) => {
    await p.evaluate(() => navigator.serviceWorker.ready);
    await p.reload(); await p.waitForSelector('.carte');
    // Le bandeau n'apparaît que si le serveur annonce un autre fichier de code que celui de la page : on le simule.
    await p.evaluate(() => {
      const reel = window.fetch.bind(window);
      window.fetch = (u, o) => (String(u).endsWith('/Bricks_List/') ? Promise.resolve(new Response('<script src="/Bricks_List/assets/index-NOUVEAU.js"></script>')) : reel(u, o));
      navigator.serviceWorker.dispatchEvent(new Event('controllerchange'));
    });
    await p.waitForSelector('.maj');
  },
  // Notice officielle : un lien vers lego.com déduit du numéro (sans suffixe de version), ouvert dans un nouvel onglet, pour un
  // set possédé seulement ; il n'apparaît pas pour un set de la wishlist.
  'fiche (notice LEGO)': async (p) => {
    await p.locator('.carte').first().click();
    const lien = p.locator('a.fiche__lien');
    await lien.waitFor();
    const [href, cible, rel] = await Promise.all([lien.getAttribute('href'), lien.getAttribute('target'), lien.getAttribute('rel')]);
    exiger(/^https:\/\/www\.lego\.com\/fr-fr\/service\/building-instructions\/\d{3,7}$/.test(href), `adresse de notice inattendue : ${href}`);
    exiger(cible === '_blank' && /noopener/.test(rel) && /noreferrer/.test(rel), 'le lien doit s\'ouvrir dans un nouvel onglet, sans accès à l\'appli (noopener noreferrer)');
  },
  // Frise des dates : trois étapes pour un set possédé (la date manquante se propose, l'écart se lit entre deux dates connues),
  // deux pour un set de la wishlist (jamais d'étape « Acheté »).
  'fiche (frise des dates)': async (p) => {
    await p.locator('.carte:has-text("Set numéro 0 avec")').first().click();
    await p.locator('.frise .etape').first().waitFor();
    const etapes = await p.locator('.frise .etape').allInnerTexts();
    exiger(etapes.length === 3, `un set possédé doit avoir trois étapes de dates (${etapes.length})`);
    exiger(/sortie[\s\S]*inconnue/i.test(etapes[0]), `la sortie inconnue doit se proposer : ${etapes[0]}`);
    exiger(/acheté le[\s\S]*mars\s+2026/i.test(etapes[1]) && /monté le[\s\S]*mars\s+2026[\s\S]*\+ 2 semaines/i.test(etapes[2]), `dates ou écart faux : ${etapes.slice(1).join(' | ').replace(/\n/g, ' ')}`);
  },
  'fiche wishlist : pas de notice LEGO': async (p) => {
    await p.click('.nav__item:has-text("Wishlist")');
    await p.locator('.carte').first().click();
    await p.waitForSelector('dialog[open] .fiche, .fiche');
    exiger(await p.locator('a.fiche__lien').count() === 0, 'un set de la wishlist ne doit pas proposer la notice');
    const nbEtapes = await p.locator('.frise .etape').count();
    exiger((nbEtapes === 2 || nbEtapes === 3) && await p.locator('.frise dt:text-is("Acheté le")').count() === 0, 'un set de la wishlist a deux étapes (ajouté, sortie) ou trois avec le retrait, jamais « Acheté le »');
  },
  // Retrait prévu par LEGO (wishlist) : texte sur la carte (« Retiré », « Retrait dans … » dans les six mois, rien au-delà), filtre,
  // frise de la fiche. Départ : Souhait 0 retiré dans 90 jours, Souhait 1 retiré depuis 30 jours, Souhait 2 sans retrait.
  'wishlist (retrait)': async (p) => {
    await p.click('.nav__item:has-text("Wishlist")');
    await p.waitForSelector('.carte .badge-retrait--retire:has-text("Retiré")');
    exiger(await p.locator('.carte:has-text("Souhait 0") .badge-retrait--bientot').innerText().then((t) => /Retrait 3 mois/i.test(t)), 'un retrait dans trois mois doit s\'écrire sur la photo');
    exiger(await p.locator('.carte:has-text("Souhait 2") .badge-retrait').count() === 0, 'un set sans retrait ne doit rien afficher');
    exiger(await p.locator('.carte:has-text("Souhait 0") .badge-sortie').count() === 0, 'un set qui a le bandeau de retrait ne doit pas avoir aussi celui de sortie');
    // Le bandeau est décoratif et hors du texte de la carte : un lecteur d'écran lit la phrase cachée, le texte visible n'en parle plus.
    exiger(await p.locator('.carte:has-text("Souhait 1") .carte__etat:has-text("Retiré")').count() === 0, 'le texte de la carte ne doit plus parler du retrait');
    exiger(await p.locator('.carte:has-text("Souhait 1") .carte__nom .visuellement-cache').innerText().then((t) => /retiré/.test(t)), 'le lecteur d\'écran doit entendre « retiré »');
    const bande = await p.locator('.carte:has-text("Souhait 1") .badge-retrait').boundingBox();
    const photo = await p.locator('.carte:has-text("Souhait 1") .carte__photo').boundingBox();
    exiger(bande && photo && bande.width > photo.width * 0.9 && Math.abs((bande.y + bande.height / 2) - (photo.y + photo.height / 2)) < photo.height * 0.2, 'le bandeau doit passer en travers du milieu de la photo');
  },
  'wishlist grille (retrait)': async (p) => {
    await p.click(GRILLE);
    await p.click('.nav__item:has-text("Wishlist")');
    await p.waitForSelector('.carte--tuile .badge-retrait:has-text("Retiré")');
  },
  'filtres (retrait)': async (p) => {
    await p.click('.nav__item:has-text("Wishlist")');
    await p.click(FILTRES);
    await p.click('dialog[open] .groupe__ligne:has-text("Retrait")');
    await p.waitForSelector('dialog[open] .puce:has-text("Bientôt retirés")');
  },
  'retrait : filtre bientôt et déjà retirés': async (p) => {
    await p.click('.nav__item:has-text("Wishlist")');
    // Le groupe se déplie au premier passage ; il reste ouvert à la réouverture de la feuille.
    const choisir = async (libelle, deplier) => {
      await p.click(FILTRES);
      if (deplier) await p.click('dialog[open] .groupe:has(.groupe__ligne:has-text("Retrait")) .groupe__ligne');
      await p.click(`dialog[open] .groupe:has(.groupe__ligne:has-text("Retrait")) .puce:has-text("${libelle}")`);
      await p.click('dialog[open] .bouton--plein');
    };
    await choisir('Bientôt retirés', true);
    exiger(await p.locator('.carte').count() === 1 && await p.locator('.carte:has-text("Souhait 0")').count() === 1, 'le filtre « Bientôt retirés » doit garder seulement Souhait 0');
    await choisir('Déjà retirés');
    exiger(await p.locator('.carte').count() === 1 && await p.locator('.carte:has-text("Souhait 1")').count() === 1, 'le filtre « Déjà retirés » doit garder seulement Souhait 1');
  },
  'fiche (retrait dans la frise)': async (p) => {
    await p.click('.nav__item:has-text("Wishlist")');
    await p.locator('.carte:has-text("Souhait 0")').click();
    await p.locator('.frise .etape').first().waitFor();
    const etapes = await p.locator('.frise .etape').allInnerTexts();
    exiger(etapes.length === 3 && /retrait[\s\S]*dans/i.test(etapes[2]), `la frise doit finir par le retrait à venir : ${etapes.join(' | ').replace(/\n/g, ' ')}`);
    exiger(await p.locator('.frise .etape:has(dt:text-is("Retrait")) button').count() === 0, 'le retrait ne se modifie pas à la main');
  },
  // Sous-thème (Brickset) : affiché sur la fiche, filtre sur la collection. Départ : deux sets « Mario Kart », un « Technic Supercars ».
  'fiche (sous-thème)': async (p) => {
    await p.locator('.carte:has-text("Set numéro 1 avec")').click();
    await p.waitForSelector('.fiche__ligne:has(dt:text-is("Sous-thème")) dd:text-is("Mario Kart")');
  },
  'filtres (sous-thème)': async (p) => {
    await p.click(FILTRES);
    await p.click('dialog[open] .groupe__ligne:has-text("Sous-thème")');
    await p.waitForSelector('dialog[open] .puce:has-text("Mario Kart")');
  },
  'sous-thème : filtre': async (p) => {
    await p.click(FILTRES);
    await p.click('dialog[open] .groupe:has(.groupe__ligne:has-text("Sous-thème")) .groupe__ligne');
    await p.click('dialog[open] .groupe:has(.groupe__ligne:has-text("Sous-thème")) .puce:has-text("Mario Kart")');
    await p.click('dialog[open] .bouton--plein');
    exiger(await p.locator('.carte').count() === 2, 'le filtre « Mario Kart » doit garder exactement deux sets');
  },
  // Mise à jour par le relais : le sous-thème jamais demandé est rattrapé (vide si Brickset n'en a pas, jamais redemandé), le retrait
  // s'ajoute au set de la wishlist qui n'en avait pas, un sous-thème déjà connu n'est pas écrasé sans nouvelle réponse.
  'retrait et sous-thème : mise à jour par le relais': async (p) => {
    await p.evaluate(() => localStorage.setItem('bl_relais', JSON.stringify({ url: 'https://relais.test', jeton: '' })));
    await p.reload(); await p.waitForSelector('.carte');
    await mettreAJourParLesReglages(p);
    await p.waitForSelector('dialog[open] .avis:has-text("sous-thème")', { timeout: 40000 });
    await p.click('dialog[open] button[aria-label="Fermer"]');
    const sets = await p.evaluate(() => JSON.parse(localStorage.getItem('bl_v1')).sets);
    exiger(sets.every((x) => typeof x.sousTheme === 'string'), 'tous les sets doivent avoir un sous-thème (vide si Brickset n\'en a pas)');
    exiger(sets.filter((x) => x.sousTheme === 'Sous-thème test').length > 0, 'aucun sous-thème du relais n\'a été enregistré');
    exiger(sets.find((x) => x.nom === 'Souhait 2').dateRetrait?.endsWith('-01-15'), 'le retrait du relais n\'a pas été enregistré');
  },
  // Notices PDF : sur appui seulement, jamais à l'ouverture de la fiche ; sans relais la ligne n'existe pas.
  'fiche (notices PDF)': async (p) => {
    await p.evaluate(() => localStorage.setItem('bl_relais', JSON.stringify({ url: 'https://relais.test', jeton: '' })));
    await p.reload(); await p.waitForSelector('.carte');
    let appels = 0;
    p.on('request', (r) => { if (r.url().includes('/notices')) appels += 1; });
    await p.locator('.carte').first().click();
    await p.waitForSelector('.fiche__ligne:has(dt:text-is("Notices PDF"))');
    exiger(appels === 0, 'les notices ne doivent pas être demandées avant l\'appui');
    await p.click('.fiche__ligne:has(dt:text-is("Notices PDF")) button');
    await p.waitForSelector('.fiche__ligne:has(dt:text-is("Notices PDF")) a[href$="a.pdf"]');
    const liens = await p.locator('.fiche__ligne:has(dt:text-is("Notices PDF")) a').evaluateAll((l) => l.map((a) => [a.getAttribute('href'), a.getAttribute('target'), a.getAttribute('rel'), a.textContent]));
    exiger(liens.length === 2 && liens.every(([, cible, rel]) => cible === '_blank' && /noopener/.test(rel)), 'les notices doivent s\'ouvrir dans un nouvel onglet, sans accès à l\'appli');
    exiger(/Notice 1/.test(liens[0][3]) && /Notice 2/.test(liens[1][3]), 'sans description, la notice est numérotée');
    exiger(appels === 1, `un seul appel attendu (${appels})`);
  },
  'fiche (notices PDF, refusées)': async (p) => {
    await p.evaluate(() => localStorage.setItem('bl_relais', JSON.stringify({ url: 'https://relais.test', jeton: '' })));
    await p.route('https://relais.test/notices**', (r) => r.fulfill({ status: 429, headers: { 'access-control-allow-origin': '*', 'content-type': 'application/json' }, body: JSON.stringify({ erreur: 'limite' }) }));
    await p.reload(); await p.waitForSelector('.carte');
    await p.locator('.carte').first().click();
    await p.click('.fiche__ligne:has(dt:text-is("Notices PDF")) button');
    await p.waitForSelector('.fiche__ligne:has(dt:text-is("Notices PDF")) [role=alert]:has-text("Limite quotidienne")');
  },
  'fiche (sans relais : pas de notices PDF)': async (p) => {
    await p.evaluate(() => localStorage.removeItem('bl_relais'));
    await p.reload(); await p.waitForSelector('.carte');
    await p.locator('.carte').first().click();
    await p.waitForSelector('.fiche__ligne:has(dt:text-is("Notice LEGO"))');
    exiger(await p.locator('.fiche__ligne:has(dt:text-is("Notices PDF"))').count() === 0, 'sans relais, la ligne « Notices PDF » ne doit pas apparaître');
  },
  // Réglages en quatre groupes, une ligne d'état par section, UNE SEULE section ouverte à la fois (Apparence au départ).
  // Sauvegarde en ligne : le relais (R2) est simulé en mémoire. Envoi du même fichier que l'export, liste des copies, relecture d'une copie
  // dans l'aperçu de « Restaurer un fichier » (même confirmation avant de remplacer).
  'sauvegarde en ligne : envoyer, lister, relire': async (p) => {
    // Dit quelle attente a échoué (le message de Playwright ne cite pas toujours le sélecteur).
    const att = async (sel, timeout = 8000) => { try { await p.waitForSelector(sel, { timeout }); } catch { throw new Error(`attendu : ${sel} ; messages : ${(await p.locator('dialog[open] .avis').allInnerTexts()).join(' | ').replace(/\n+/g, ' ').slice(0, 300)}`); } };
    const CLE = 'sauvegardes/2026-11-14T143005Z.json';
    const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'X-Jeton, Content-Type', 'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS' };
    let recu = null; let jetonVu = '';
    await p.route('https://relais-ligne.example/**', (r) => {
      const req = r.request();
      const chemin = new globalThis.URL(req.url()).pathname;
      if (req.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS });
      jetonVu = req.headers()['x-jeton'] ?? '';
      if (req.method() === 'PUT' && chemin === '/sauvegarde') { recu = req.postData(); return r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ cle: CLE, octets: recu.length }) }); }
      if (chemin === '/sauvegardes') return r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: JSON.stringify({ versions: recu ? [{ cle: CLE, octets: recu.length, date: '2026-11-14T14:30:05.000Z' }] : [] }) });
      if (chemin === '/sauvegarde') return r.fulfill({ status: 200, contentType: 'application/json', headers: CORS, body: recu ?? '{}' });
      return r.fulfill({ status: 404, headers: CORS, body: '{}' });
    });
    await p.evaluate(() => localStorage.setItem('bl_relais', JSON.stringify({ url: 'https://relais-ligne.example', jeton: 'jeton-de-test-1234' })));
    await p.reload(); await att('.carte');
    const nbSets = await p.evaluate(() => JSON.parse(localStorage.getItem('bl_v1')).sets.length);
    await p.click(REGLAGES);
    await p.click('dialog[open] summary:has-text("Sauvegarde en ligne")');
    await p.click('dialog[open] button:has-text("Voir les copies")');
    await att('dialog[open] [role=status]:has-text("Aucune sauvegarde en ligne")');
    await p.click('dialog[open] button:has-text("Envoyer en ligne")');
    await att('dialog[open] [role=status]:has-text("en ligne.")', 40000);
    exiger(recu !== null && JSON.parse(recu).sets?.length === nbSets, `le relais doit recevoir l'export complet (${nbSets} sets)`);
    exiger(jetonVu === 'jeton-de-test-1234', 'le jeton doit accompagner chaque appel');
    exiger(/Envoyée aujourd'hui/.test(await p.locator('dialog[open] details.reglage[open] .reglage__etat').innerText()), 'le titre doit dire que la copie date d\'aujourd\'hui');
    await p.click('dialog[open] button:has-text("Voir les copies")');
    await att('dialog[open] ul[aria-label="Copies en ligne"] button');
    exiger(await p.locator('dialog[open] ul[aria-label="Copies en ligne"] li').count() === 1, 'une copie doit être listée');
    await p.click('dialog[open] ul[aria-label="Copies en ligne"] button');
    await att('dialog[open] details.reglage[open] .reglage__nom:text-is("Restaurer un fichier")');
    await att('dialog[open] details.reglage[open] .avis:has-text("lu")');
    exiger(await p.locator('dialog[open] button:has-text("Remplacer")').count() === 1 && await p.locator('dialog[open] button:has-text("Fusionner")').count() === 1, 'la copie relue doit passer par l\'aperçu : Remplacer et Fusionner');
  },
  'sauvegarde en ligne : sans jeton, rien ne part': async (p) => {
    let appels = 0;
    await p.route('https://relais-ligne.example/**', (r) => { appels += 1; return r.fulfill({ status: 500, body: '{}' }); });
    await p.evaluate(() => localStorage.setItem('bl_relais', JSON.stringify({ url: 'https://relais-ligne.example', jeton: '' })));
    await p.reload(); await p.waitForSelector('.carte');
    await p.click(REGLAGES);
    await p.click('dialog[open] summary:has-text("Sauvegarde en ligne")');
    exiger(await p.locator('dialog[open] button:has-text("Envoyer en ligne")').isDisabled() && await p.locator('dialog[open] button:has-text("Voir les copies")').isDisabled(), 'sans jeton, les deux boutons doivent être inactifs');
    exiger(/jeton/i.test(await p.locator('dialog[open] details.reglage[open] .reglage__aide').first().innerText()), 'le texte doit dire d\'ajouter le jeton');
    exiger(appels === 0, 'aucun appel ne doit partir sans jeton');
  },
  'réglages (groupes et états)': async (p) => {
    await p.click(REGLAGES);
    for (const g of ['Affichage', 'Connexions', 'Données', 'À propos']) {
      exiger(await p.locator(`dialog[open] .reglages__groupe:text-is("${g}")`).count() === 1, `le groupe « ${g} » manque`);
    }
    // Règle commune « Interface » : le logo AM.31, la mention exacte et une version remplie (commit et date du build).
    const texte = await p.locator('dialog[open] .signature__texte').allInnerTexts();
    const version = await p.locator('dialog[open] .signature__version').allInnerTexts();
    exiger(texte.length === 1 && texte[0] === 'Fait par AntoniMan31/Claude Code', `la mention d'À propos est fausse : ${texte.join(' | ') || 'absente'}`);
    exiger(version.length === 1 && /^version [0-9a-f]{7,} · \d{2}\/\d{2}\/\d{4}$/.test(version[0]), `la version d'À propos est fausse : ${version.join(' | ') || 'absente'}`);
    // Le logo est un vrai bouton de 48 px au moins ; un double clic alterne la couleur de l'appli et le bleu d'origine, sans rien mémoriser.
    const logo = p.locator('dialog[open] button.am31');
    exiger(await logo.count() === 1, 'le logo AM.31 manque');
    const boite = await logo.boundingBox();
    exiger(boite && boite.height >= 47.5 && boite.width >= 47.5, `le logo est trop petit pour le doigt : ${JSON.stringify(boite)}`);
    exiger(await logo.getAttribute('data-couleur') === 'app', 'le logo doit partir à la couleur de l\'appli');
    await logo.click();
    exiger(await logo.getAttribute('data-couleur') === 'app', 'un seul appui ne doit rien changer');
    await p.waitForTimeout(450);
    await logo.dblclick();
    exiger(await logo.getAttribute('data-couleur') === 'origine', 'un double clic doit passer au bleu d\'origine');
    await p.waitForTimeout(450);
    await logo.dblclick();
    exiger(await logo.getAttribute('data-couleur') === 'app', 'un second double clic doit revenir à la couleur de l\'appli');
    const ouvertes = () => p.locator('dialog[open] details.reglage[open]').count();
    exiger(await ouvertes() === 1 && await p.locator('dialog[open] details.reglage[open] .reglage__nom:text-is("Apparence")').count() === 1, 'Apparence doit être la seule section ouverte au départ');
    await p.click('dialog[open] summary:has-text("Exporter")');
    exiger(await ouvertes() === 1 && await p.locator('dialog[open] details.reglage[open] .reglage__nom:text-is("Exporter")').count() === 1, 'ouvrir une section doit refermer la précédente');
    await p.click('dialog[open] summary:has-text("Exporter")');
    exiger(await ouvertes() === 0, 'un second appui doit refermer la section');
    const etats = await p.locator('dialog[open] .reglage__etat').allInnerTexts();
    exiger(etats.some((t) => /^Dernière : .+ · /.test(t)) && etats.some((t) => /^Pas de clé$/.test(t)) && etats.some((t) => /^Non configuré$/.test(t)), `les lignes d'état sont fausses : ${etats.join(' | ')}`);
  },
  'réglages (sauvegarde ouverte)': async (p) => {
    await p.click(REGLAGES);
    await p.click('dialog[open] summary:has-text("Exporter")');
    await p.waitForSelector('dialog[open] button:has-text("Enregistrer le fichier")');
  },
  // Le bouton « Vérifier les mises à jour » des Réglages : le serveur de test sert le même build, donc « à jour ».
  'réglages (vérification de version)': async (p) => {
    await p.click(REGLAGES);
    // L'ancienne section « Version de l'appli » n'affiche plus de version (la signature la donne) : elle ne garde que l'outil de mise à jour.
    exiger(await p.locator('dialog[open] summary:has-text("Version de l\'appli")').count() === 0, 'l\'ancienne section « Version de l\'appli » doit avoir disparu');
    await p.click('dialog[open] summary:has-text("Mise à jour")');
    exiger(await p.locator('dialog[open] .reglage[open] .reglage__etat').count() === 0, 'la section Mise à jour ne doit plus montrer « Version … »');
    await p.click('dialog[open] button:has-text("Chercher une mise à jour")');
    await p.waitForSelector('dialog[open] [role=status]:has-text("dernière version")');
  },
  'stats': async (p) => { await p.click('.nav__item:has-text("Stats")'); await p.waitForSelector('.stats'); },
  // Budget de la wishlist (dessin A) : un chiffre-clé, et les montants par priorité sur UNE SEULE ligne (même hauteur à l'écran).
  // Données : Souhait 0 « Prioritaire » 249 € (saisi), Souhait 1 « Envie » sans prix, Souhait 2 « Un jour » 59,99 € (DE).
  'stats : budget de la wishlist': async (p) => {
    await p.click('.nav__item:has-text("Stats")');
    await ongletStats(p, 'wishlist');
    await p.waitForSelector('.wishlist__budget');
    const blanc = (t) => t.replace(/[\u202f\u00a0]/g, ' ');
    const tuile = blanc(await p.locator('.kpi:has(.kpi__libelle:text-is("budget"))').innerText());
    exiger(/309 €/.test(tuile), `le budget total doit valoir 309 € : ${tuile}`);
    const montants = (await p.locator('.budget__colonnes b').allInnerTexts()).map(blanc);
    exiger(montants.length === 2 && montants[0] === '249 €' && montants[1] === '59,99 €', `montants par priorité faux : ${montants.join(' | ')}`);
    const tops = await p.locator('.budget__colonnes b').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    exiger(new Set(tops).size === 1, `les montants doivent être sur une seule ligne (${tops.join(', ')})`);
    const note = blanc(await p.locator('.wishlist__budget ~ .stats__note').innerText());
    exiger(/1 set sans prix, non compté/.test(note) && /prix allemands/.test(note), `la note du budget est fausse : ${note}`);
  },
  // « Vérifier ma sauvegarde » : compare un fichier à la collection, SANS rien modifier (la collection reste identique à l'octet).
  'sauvegarde : vérifier un fichier': async (p) => {
    // Les images de l'appareil à cet instant (des boîtes s'enregistrent d'elles-mêmes à l'affichage) : le fichier « identique »
    // en porte une copie pour chaque clé, sinon il serait à juste titre jugé incomplet.
    const lireCles = () => p.evaluate(() => new Promise((res, rej) => {
      const o = indexedDB.open('bl_photos');
      o.onerror = () => rej(o.error);
      o.onsuccess = () => {
        const sortie = {}; let reste = 3;
        for (const m of ['photos', 'boites', 'rendus']) {
          const g = o.result.transaction(m).objectStore(m).getAllKeys();
          g.onsuccess = () => { sortie[m] = g.result; if (--reste === 0) res(sortie); };
          g.onerror = () => rej(g.error);
        }
      };
    }));
    // Réglages ouverts d'abord (l'ouverture peut faire charger d'autres images), puis on attend que les boîtes aient fini de
    // s'enregistrer : deux lectures identiques à 700 ms d'écart.
    await p.click(REGLAGES);
    await p.click('dialog[open] summary:has-text("Exporter")');
    let cles = await lireCles();
    for (let i = 0; i < 12; i += 1) {
      await p.waitForTimeout(700);
      const suivantes = await lireCles();
      const stable = JSON.stringify(suivantes) === JSON.stringify(cles);
      cles = suivantes;
      if (stable) break;
    }
    const JPEG = '/9j/4AAQSkZJRgABAQ=='; // le début d'un JPEG : la vérification ne décode pas les images
    const avant = await p.evaluate(() => localStorage.getItem('bl_v1'));
    const fichier = (donnees) => Buffer.from(JSON.stringify({ ...donnees, images: Object.fromEntries(['photos', 'boites', 'rendus'].map((g) => [g, Object.fromEntries(cles[g].map((k) => [k, JPEG]))])) }));
    const champ = 'dialog[open] label:has-text("Comparer un fichier") input[type=file]';
    await p.setInputFiles(champ, { name: 'sauvegarde.json', mimeType: 'application/json', buffer: fichier(JSON.parse(avant)) });
    await p.waitForSelector('dialog[open] .avis:has-text("Rien n\'a été modifié")');
    const premier = (await p.locator('dialog[open] .avis:has-text("Rien n\'a été modifié")').innerText()).replace(/\n+/g, ' / ');
    exiger(/correspond à ta collection/.test(premier), `un fichier identique doit correspondre : ${premier}`);
    // Un fichier qui diffère : un set modifié et un set retiré.
    const donnees = JSON.parse(avant);
    donnees.sets[0].nom = 'Nom changé dans le fichier';
    donnees.sets = donnees.sets.slice(0, -1);
    await p.setInputFiles(champ, { name: 'autre.json', mimeType: 'application/json', buffer: fichier(donnees) });
    await p.waitForSelector('dialog[open] [role=alert]:has-text("diffère de ta collection")');
    const dit = await p.locator('dialog[open] [role=alert]').first().innerText();
    exiger(/manque dans le fichier/.test(dit) && /diffère/.test(dit) && /Rien n'a été modifié/.test(dit), `le résultat doit dire ce qui diffère : ${dit}`);
    // Un fichier sans images, alors que l'appareil en a : signalé comme incomplet.
    if (cles.boites.length + cles.rendus.length + cles.photos.length > 0) {
      await p.setInputFiles(champ, { name: 'sans-images.json', mimeType: 'application/json', buffer: Buffer.from(avant) });
      await p.waitForSelector('dialog[open] [role=alert]:has-text("ne contient pas d\'images")');
    }
    // Un fichier illisible est refusé à voix haute.
    await p.setInputFiles(champ, { name: 'casse.json', mimeType: 'application/json', buffer: Buffer.from('{ pas du json') });
    await p.waitForSelector('dialog[open] [role=alert]:has-text("JSON")');
    exiger(await p.evaluate(() => localStorage.getItem('bl_v1')) === avant, 'vérifier un fichier ne doit rien modifier dans la collection');
  },
  // Espace utilisé : une phrase avec une unité, dans Réglages > Images gardées.
  'images : espace utilisé': async (p) => {
    await p.click(REGLAGES);
    await p.click('dialog[open] summary:has-text("Images gardées")');
    await p.waitForFunction(() => /\d[\d\s,]* (o|Ko|Mo|Go) (utilisés|d'images)/.test([...document.querySelectorAll('dialog[open] details[open] .reglage__aide')].map((e) => e.textContent).join(' ').replace(/[\u202f\u00a0]/g, ' ')));
  },
  // Stats en sous-onglets (puces) : Aperçu, Répartition, Suivi, Wishlist. Un seul s'affiche à la fois, l'onglet est retenu au rechargement, la barre
  // reste collée sous l'en-tête quand on défile. Les blocs d'avant sont rangés tels quels ; les nouveaux (médiane, données, sous-thèmes, plus gros et
  // plus petits, pile à monter, retraits proches, prix par pièce) y sont dans le même style.
  // Les libellés des graphiques suivent la taille de texte du système : agrandis, deux mois voisins ne doivent pas se recouvrir.
  'stats : libellés des graphiques à texte agrandi': async (p) => {
    await p.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
    await p.click('.nav__item:has-text("Stats")');
    for (const onglet of ['repartition', 'suivi']) {
      await ongletStats(p, onglet);
      const recouverts = await p.evaluate(() => [...document.querySelectorAll('svg')].flatMap((svg) => {
        const t = [...svg.querySelectorAll('.courbe__axe')].map((e) => ({ texte: e.textContent, b: e.getBoundingClientRect() })).sort((a, b) => a.b.left - b.b.left);
        return t.slice(1).filter((e, i) => e.b.left < t[i].b.right).map((e) => e.texte);
      }));
      exiger(recouverts.length === 0, `libellés recouverts (${onglet}) : ${recouverts.join(', ')}`);
    }
    await p.evaluate(() => { document.documentElement.style.fontSize = ''; });
  },
  'stats (sous-onglets)': async (p) => {
    await p.click('.nav__item:has-text("Stats")');
    await p.waitForSelector('.stats__onglets');
    const titres = () => p.locator('.stats__panneau .bloc__titre').allInnerTexts();
    exiger(await p.locator('#stats-onglet-apercu[aria-selected=true]').count() === 1, 'l\'écran doit s\'ouvrir sur Aperçu');
    exiger((await titres()).some((t) => /Records/.test(t)) && !(await titres()).some((t) => /Par thème/.test(t)), 'Aperçu montre les records, pas la répartition');
    await ongletStats(p, 'repartition');
    exiger((await titres()).some((t) => /Par thème/.test(t)) && !(await titres()).some((t) => /Records/.test(t)), 'Répartition montre les thèmes, pas les records');
    await ongletStats(p, 'suivi');
    exiger((await titres()).some((t) => /Avancement/.test(t)), 'Suivi montre l\'avancement');
    await ongletStats(p, 'wishlist');
    exiger((await titres()).some((t) => /^Wishlist$/.test(t)), 'Wishlist montre la wishlist');
    // L'onglet est retenu.
    await p.reload(); await p.waitForSelector('.nav__item');
    await p.click('.nav__item:has-text("Stats")');
    await p.waitForSelector('#stats-onglet-wishlist[aria-selected=true]');
    // La barre reste collée sous l'en-tête pendant le défilement.
    await ongletStats(p, 'repartition');
    await p.evaluate(() => window.scrollTo(0, 400));
    await p.waitForTimeout(150);
    const [haut, bas] = await p.evaluate(() => [document.querySelector('.stats__onglets').getBoundingClientRect().top, document.querySelector('.entete').getBoundingClientRect().bottom]);
    exiger(Math.abs(haut - bas) < 3, `la barre des sous-onglets doit rester collée sous l'en-tête (barre ${Math.round(haut)}, en-tête ${Math.round(bas)})`);
  },
  'stats : clavier (flèches)': async (p) => {
    await p.click('.nav__item:has-text("Stats")');
    await p.waitForSelector('.stats__onglets');
    await p.focus('#stats-onglet-apercu');
    await p.keyboard.press('ArrowRight');
    await p.waitForSelector('#stats-onglet-repartition[aria-selected=true]');
    await p.keyboard.press('ArrowLeft');
    await p.waitForSelector('#stats-onglet-apercu[aria-selected=true]');
    exiger(await p.evaluate(() => document.activeElement?.id) === 'stats-onglet-apercu', 'le focus doit suivre l\'onglet');
  },
  'stats : nouveaux blocs': async (p) => {
    await p.click('.nav__item:has-text("Stats")');
    await p.waitForSelector('.stats__onglets');
    const titres = () => p.locator('.stats__panneau .bloc__titre').allInnerTexts();
    exiger(await p.locator('.stats__panneau .stats__note:has-text("Médiane")').count() === 1, 'la médiane des pièces manque dans Aperçu');
    exiger((await titres()).some((t) => /Données/.test(t)), 'le bloc Données manque dans Aperçu');
    await p.waitForSelector('.stats__panneau:has-text("Aucune image gardée"), .stats__panneau:has-text("Place prise")');
    await ongletStats(p, 'repartition');
    exiger((await titres()).some((t) => /Par sous-thème/.test(t)) && (await titres()).some((t) => /plus gros et les plus petits/.test(t)), 'sous-thèmes ou plus gros et plus petits manquent dans Répartition');
    await ongletStats(p, 'suivi');
    exiger((await titres()).some((t) => /À monter depuis le plus longtemps/.test(t)), 'la pile la plus ancienne manque dans Suivi');
    await ongletStats(p, 'wishlist');
    exiger((await titres()).some((t) => /À acheter vite/.test(t)) && (await titres()).some((t) => /Prix par pièce/.test(t)), 'À acheter vite ou Prix par pièce manquent dans Wishlist');
    exiger(!(await titres()).some((t) => /Budget par thème/.test(t)), 'un seul thème : pas de budget par thème');
  },
  'stats : Aperçu': async (p) => { await p.click('.nav__item:has-text("Stats")'); await p.waitForSelector('.stats__onglets'); await p.waitForSelector('.stats__panneau .bloc'); },
  'stats : Répartition': async (p) => { await p.click('.nav__item:has-text("Stats")'); await ongletStats(p, 'repartition'); await p.waitForSelector('.stats__panneau .bloc'); },
  'stats : Suivi': async (p) => { await p.click('.nav__item:has-text("Stats")'); await ongletStats(p, 'suivi'); await p.waitForSelector('.stats__panneau .bloc'); },
  'stats : Wishlist': async (p) => { await p.click('.nav__item:has-text("Stats")'); await ongletStats(p, 'wishlist'); await p.waitForSelector('.stats__panneau .bloc'); },
  'stats (détails dépliés)': async (p) => {
    await p.click('.nav__item:has-text("Stats")'); await p.waitForSelector('.stats');
    await ongletStats(p, 'repartition');
    await p.click('.stats__detail:has-text("thèmes")');
    const annees = p.locator('.stats__detail:has-text("Voir par année")');
    if (await annees.count()) await annees.click();
  },
  'wishlist': async (p) => { await p.click('.nav__item:has-text("Wishlist")'); },
  'recherche (résultats de l\'autre onglet)': async (p) => { await p.fill('input[type=search]', 'Souhait'); await p.waitForSelector('.ailleurs'); await p.locator('input[type=search]').blur(); },
  // Clavier ouvert (champ actif) : sur téléphone la navigation se range, la recherche reste en bas de l'écran.
  'recherche (champ actif)': async (p) => { await p.locator('input[type=search]').focus(); await p.keyboard.type('Set'); },
  'filtres': async (p) => { await p.click(FILTRES); await p.click('.groupe__ligne:has-text("Emplacement")'); },
  'fiche': async (p) => { await p.locator('.carte').first().click(); },
  'fiche (ranger dans)': async (p) => {
    await p.locator('.carte').first().click();
    await p.click('.fiche__ligne--edit:has(dt:text-is("Emplacement")) .fiche__valeur');
    await p.waitForSelector('.rangement');
  },
  'fiche (état et étiquettes dépliés)': async (p) => {
    await p.locator('.carte').first().click();
    await p.click('.chiffres__cle');
    await p.click('.fiche__ligne--edit:has(dt:text-is("Étiquettes")) .fiche__valeur');
    await p.click('.fiche__ligne--edit:has(dt:text-is("Boîte")) .fiche__valeur');
    await p.click('.fiche__ligne--edit:has(dt:text-is("Acheté le")) .fiche__valeur');
    await p.waitForSelector('.fiche__edition');
  },
  'ajout rapide': async (p) => { await p.click(AJOUTER); await p.waitForSelector('#rapide-champ'); },
  'ajout rapide (numéro saisi)': async (p) => {
    await p.click(AJOUTER);
    await p.fill('#rapide-champ', '75192');
    await p.click('dialog[open] .resume');
    await p.click('dialog[open] .puce:has-text("Nouveau")');
    await p.waitForSelector('input[aria-label="Nom du nouvel emplacement"]');
  },
  'formulaire (erreur)': async (p) => { await FORMULAIRE(p); await p.click('dialog[open] button[type=submit]'); },
  'ajout rapide (recherche par nom)': async (p) => {
    await p.evaluate(() => localStorage.setItem('bl_rebrickable', 'cle-de-test-0123456789'));
    await p.reload(); await p.waitForSelector('.carte');
    await p.click(AJOUTER);
    await p.fill('#rapide-champ', 'millennium falcon'); await p.keyboard.press('Enter'); await p.waitForSelector('dialog[open] .resultat');
  },
  'formulaire (recherche par nom)': async (p) => {
    await p.evaluate(() => localStorage.setItem('bl_rebrickable', 'cle-de-test-0123456789'));
    await p.reload(); await p.waitForSelector('.carte');
    await FORMULAIRE(p);
    await p.fill('#champ-recherche-nom', 'millennium falcon'); await p.keyboard.press('Enter'); await p.waitForSelector('.resultat');
  },
  'sélection (cartes cochées)': async (p) => {
    await p.click(SELECTIONNER);
    await p.locator('.carte').nth(0).click(); await p.locator('.carte').nth(1).click();
    await p.waitForSelector('.carte[aria-checked=true]');
  },
  'modification en masse (aperçu)': async (p) => {
    await p.click(SELECTIONNER);
    await p.locator('.carte').nth(0).click(); await p.locator('.carte').nth(1).click(); await p.locator('.carte').nth(2).click();
    await p.click('.nav__item:has-text("Modifier")');
    await p.click('dialog[open] button.puce:has-text("Nouveau")');
    await p.fill('dialog[open] input[aria-label="Nom du nouvel emplacement"]', 'étagère 3');
    await p.locator('dialog[open] label:has-text("État") select').selectOption('monté');
    await p.click('dialog[open] [aria-label="Étiquettes à retirer"] .puce >> nth=0');
    await p.fill('dialog[open] input[aria-label="Nouvelles étiquettes"]', 'noël, à offrir');
    await p.click('dialog[open] button:has-text("Voir l\'aperçu")');
    await p.waitForSelector('.masse__ligne');
  },
  'modification en masse (étiquettes)': async (p) => {
    await p.click(SELECTIONNER);
    await p.locator('.carte').nth(0).click(); await p.locator('.carte').nth(1).click(); await p.locator('.carte').nth(2).click();
    await p.click('.nav__item:has-text("Modifier")');
    await p.click('dialog[open] [aria-label="Étiquettes à retirer"] .puce >> nth=0');
    await p.fill('dialog[open] input[aria-label="Nouvelles étiquettes"]', 'noël');
  },
  'suppression en masse': async (p) => {
    await p.click(SELECTIONNER);
    await p.locator('.carte').nth(0).click(); await p.locator('.carte').nth(1).click();
    await p.click('.nav__item:has-text("Supprimer")');
    await p.waitForSelector('.masse__ligne');
  },
  'réglages': async (p) => { await p.click(REGLAGES); },
  // Sections dépliées : le contenu le plus long, celui où un débordement se verrait.
  'réglages (tout déplié)': async (p) => {
    await p.click(REGLAGES);
    for (const s of await p.locator('dialog[open] summary').all()) await s.click();
  },
  'formulaire (abandon)': async (p) => {
    await p.click(AJOUTER);
    await p.fill('#rapide-champ', '75192');
    await p.click('dialog[open] button[aria-label="Fermer"]');
    await p.waitForSelector('.sheet__garde');
  },
  'lot (vérification)': async (p) => {
    await p.click(AJOUTER); await p.click('dialog[open] button:has-text("Plusieurs")');
    await p.fill('dialog[open] textarea', '10001\n10002\n99001'); await p.click('dialog[open] button:has-text("Continuer")'); await p.waitForSelector('.coche');
  },
};

const serveur = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore' });
let total = 0;
const echecs = [];
try {
  await attendreServeur();
  const navigateur = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
  for (const theme of THEMES) {
    for (const largeur of LARGEURS) {
      if (CONFIGS && !CONFIGS.has(`${theme}:${largeur}`)) continue;
      const ctx = await navigateur.newContext({ colorScheme: theme, viewport: { width: largeur, height: 900 } });
      await ctx.route('https://cdn.rebrickable.com/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
      await ctx.route('https://images.brickset.com/**', (r) => r.fulfill({ status: 200, contentType: 'image/png', body: PNG }));
      // Photos de boîte : une sur deux existe, l'autre répond 404 et doit retomber sur le rendu Rebrickable.
      await ctx.route('https://img.bricklink.com/**', (r) => (parseInt(r.request().url().split('/').pop(), 10) % 2
        ? r.fulfill({ status: 200, contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: PNG })
        : r.fulfill({ status: 404, contentType: 'text/html', body: '' })));
      // Un relais Brickset de test : les numéros divisibles par 3 n'ont pas de date, les autres sortent en juin ; tous ont un prix DE.
      await ctx.route('https://relais.test/**', (r) => {
        const entetes = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'X-Jeton', 'content-type': 'application/json' };
        if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: entetes });
        const adresse = new globalThis.URL(r.request().url());
        const numero = adresse.searchParams.get('numero');
        // Galerie Brickset : cinq images dont une « Box » ; /image sert les images à copier (avec CORS, comme le vrai relais).
        if (adresse.pathname === '/galerie') {
          const base = `https://images.brickset.com/sets/AdditionalImages/${numero}/`;
          const noms = ['a1.jpg', 'a2.jpg', 'a3.jpg', `${parseInt(numero, 10)}_Box1_V39.jpg`, 'a5.jpg'];
          return r.fulfill({ status: 200, headers: entetes, body: JSON.stringify({ numero, trouve: true, images: noms.map((n) => ({ url: `${base}${n}`, miniature: `${base}tn_${n}` })) }) });
        }
        if (adresse.pathname === '/image') return r.fulfill({ status: 200, headers: { ...entetes, 'content-type': 'image/png' }, body: PNG });
        if (adresse.pathname === '/notices') return r.fulfill({ status: 200, headers: entetes, body: JSON.stringify({ numero, trouve: true, notices: [{ url: 'https://www.lego.com/cdn/product-assets/a.pdf', description: 'Notice 1' }, { url: 'https://www.lego.com/cdn/product-assets/b.pdf', description: '' }] }) });
        const lancement = parseInt(numero, 10) % 3 === 0 ? null : `${new Date().getFullYear() + 1}-06-01`;
        return r.fulfill({ status: 200, headers: entetes, body: JSON.stringify({ numero, trouve: true, lancement, retrait: numero === '20002-1' ? `${new Date().getFullYear() + 1}-01-15` : null, disponibilite: null, prixDE: 129.99, sousTheme: parseInt(numero, 10) % 2 === 0 ? 'Sous-thème test' : '' }) });
      });
      // Un Rebrickable de test : une recherche par nom paginée, et un thème.
      await ctx.route('https://rebrickable.com/api/v3/lego/**', (r) => {
        const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, accept, content-type', 'access-control-allow-methods': 'GET, OPTIONS' };
        if (r.request().method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
        const u = new globalThis.URL(r.request().url());
        const json = (corps) => r.fulfill({ status: 200, headers: { ...cors, 'content-type': 'application/json' }, body: JSON.stringify(corps) });
        if (u.pathname.startsWith('/api/v3/lego/themes/')) return json({ id: 158, parent_id: null, name: 'Star Wars' });
        return json({ count: 25, next: 'https://rebrickable.com/api/v3/lego/sets/?page=2', previous: null, results: [75192, 10179, 7965].map((n, i) => ({ set_num: `${n}-1`, name: `Millennium Falcon version ${i + 1} avec un nom assez long pour passer à la ligne`, year: 2017 - i, theme_id: 158, num_parts: 7541 - i * 1000, set_img_url: 'https://cdn.rebrickable.com/media/sets/x.png' })) });
      });
      // VERIF_FILTRE=texte : ne rejoue que les parcours dont le nom contient ce texte (pour comprendre un échec). VERIF_TRACE=1 :
      // affiche ce que la page écrit dans sa console.
      for (const [rang, [nom, aller]] of Object.entries(ECRANS).entries()) {
        if (process.env.VERIF_FILTRE && !nom.includes(process.env.VERIF_FILTRE)) continue;
        if (PARTIE && rang % PARTIE.n !== PARTIE.i) continue;
        if (estComportement(aller) && !CONFIGS_COMPORTEMENT.has(`${theme}:${largeur}`)) continue;
        const page = await ctx.newPage();
        page.setDefaultTimeout(4000);
        const erreursPage = [];
        page.on('pageerror', (e) => erreursPage.push(String(e)));
        // Un script ou une requête refusés par la CSP (src/lib/csp.js) sont un écart : sur le site publié, ils casseraient
        // une fonction sans le moindre message à l'écran.
        page.on('console', (m) => { if (/Content Security Policy/i.test(m.text())) erreursPage.push(`refus de la CSP : ${m.text().slice(0, 200)}`); });
        if (process.env.VERIF_TRACE) page.on('console', (m) => console.log(`[${theme} ${largeur}px · ${nom}] console ${m.type()}: ${m.text().slice(0, 160)}`));
        await page.goto(URL);
        // Chaque écran part d'un état identique : les pages d'un même contexte partagent leur
        // stockage, et une clé laissée par un écran précédent changerait le suivant.
        await page.evaluate(() => new Promise((fini) => { const q = indexedDB.deleteDatabase('bl_photos'); q.onsuccess = q.onerror = q.onblocked = () => fini(); }));
        await page.evaluate((s) => { localStorage.clear(); localStorage.setItem('bl_v1', JSON.stringify({ version: 1, sets: s })); localStorage.setItem('bl_theme', 'auto'); }, SETS);
        await page.reload();
        await page.waitForSelector('.carte');
        // Un écran qu'on ne peut pas atteindre (un bouton masqué, un délai dépassé)
        // est un écart comme un autre : on le rapporte au lieu de planter.
        const ecarts = [];
        try {
          await aller(page);
          ecarts.push(...await verifier(page, largeur));
        } catch (e) {
          ecarts.push(`écran inaccessible : ${String(e.message).split('\n')[0]}`);
        }
        for (const e of erreursPage) ecarts.push(`erreur JavaScript : ${e}`);
        total += 1;
        for (const e of ecarts) echecs.push(`[${theme} ${largeur}px · ${nom}] ${e}`);
        await page.close();
      }
      await ctx.close();
    }
  }
  await navigateur.close();
} finally {
  serveur.kill();
}

console.log(`${total} écrans vérifiés (${Object.keys(ECRANS).length} parcours ; ceux qui vérifient un comportement en 360 et 1280 px seulement, les autres aux ${THEMES.length * LARGEURS.length} configurations).`);
if (echecs.length > 0) {
  console.error(`\n${echecs.length} écart(s) :`);
  for (const e of echecs) console.error(` - ${e}`);
  process.exit(1);
}
console.log('Aucun écart.');
