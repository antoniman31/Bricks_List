# À faire : reprise de session (état au 13 novembre 2026)

Ce fichier dit **où on s'est arrêtés** et **quoi faire ensuite**, dans l'ordre. Il complète `JOURNAL.md` (état
complet du projet, décisions, limites) et `CLAUDE.md` (règles de travail). Lire les trois avant de commencer.

Dernière PR fusionnée : **#88** (bandeau « Sort dans… ») ; en cours : sous-onglets des Stats (puces, 4 onglets : Aperçu, Répartition, Suivi, Wishlist, plus les blocs ajoutés). Branche de travail unique :
`ccr-bf63eeba-887je4`. Qualité : lint OK, 492 tests, `verif:ui` 554 écrans (3 largeurs ; comportements en 360 et 1280 px).

Depuis la PR #66 : transfert collection ↔ wishlist (#67), boîtes BrickLink gardées sur l'appareil (#68), rendus
Rebrickable gardés via la route `/image` du relais (#69), sauvegarde complète avec toutes les images (#70), prix officiel
de la wishlist (#71), correctif de la copie des rendus (#72).

## À faire par Antoni (liste du 21/12/2026)

L'essentiel d'abord ; le détail et les points plus anciens restent dans les sections suivantes. Dis à Claude ce qui est vu : la ligne part.

- [ ] **Clé Rebrickable** apparue dans une capture : la régénérer, si ce n'est pas déjà fait (section 6).
- [ ] **S26, Réglages › Images gardées** : relancer « Garder toutes les images », coller le message à Claude, puis faire un export
      complet (section 1, point 2).
- [ ] **PC, restauration réelle** depuis la copie en ligne (section 1, point 1 bis).
- [ ] **S26, appli installée** : elle tourne en paysage ; Stats › Suivi reste lisible avec la taille de texte agrandie.
- [ ] **S26, copie en ligne** : l'heure de la dernière copie est celle de Paris.
- [ ] **S26, mode avion** : l'appli s'ouvre (section 5).
- [ ] **Donner ou non l'« ok »** au correctif `blob:` de la CSP (section 1, point 0).

## 1. Tout de suite

0. **CSP : `blob:` absent de `connect-src`** (trouvé le 21/11/2026, un écart de `verif:ui` en sombre 1280 px, non reproduit en rejouant le parcours seul). `Visionneuse.jsx` lit
   l'image affichée par `fetch(img.currentSrc)` ; une fois la boîte gardée sur l'appareil, `currentSrc` est une adresse `blob:` et la CSP (`connect-src 'self' https:`, `src/lib/csp.js`)
   la refuse : « Partager » / « Enregistrer » échouerait avec un message trompeur (« garde-la d'abord »). Correctif probable : ajouter `blob:` à `connect-src`, avec un test de `csp.js`
   et un parcours qui force l'image en `blob:`. **À proposer à Antoni avant de coder.** À vérifier sur le S26 : plein écran sur une boîte gardée, « Partager ».
0 bis. **Règle Design, couleurs en jetons : faite** (voir `JOURNAL.md`). **À vérifier sur le S26 ou le PC** : la fiche d'un set (voiles sur la photo, étoile, flèches, fermeture), le plein écran, la planche
   et le bandeau « Retiré » ont le même aspect qu'avant, en thème clair et sombre.
0 ter. **Messages d'erreur (24/11/2026)** : forme « constat : action » partout où un message s'arrêtait au constat. **À vérifier sur le S26** : saisir une
   date avant 1949 dans une fiche, chercher un numéro inexistant, chercher un set en mode avion.
1. ~~Réorganiser les Réglages~~ : fait (quatre groupes, états en une ligne, une section ouverte à la fois ; voir `JOURNAL.md`). La wishlist
   n'a plus que le total et un bouton-icône « Copier la liste » (la mise à jour dates et prix est dans Réglages > Brickset).
1 bis. ~~Sauvegarde en ligne~~ : faite et vérifiée par Antoni le 14 novembre 2026 sur son S26 (PR #93). Premier envoi : 54 sets et 129 images, **17,4 Mo**, un seul morceau dans KV ; « Voir les copies » et
   la relecture dans l'aperçu (54 sets, 18 photos, 52 boîtes, 54 rendus, 5 images Brickset) fonctionnent. Le secret `JETON` est sur le relais (bloc Exécution, pas le bloc Build) et saisi dans l'appli. Le
   découpage en morceaux de 20 Mo n'a été éprouvé qu'avec un faux KV (le vrai fichier est en dessous). **Reste** : essayer la restauration réelle sur un autre appareil (PC Windows), en saisissant l'adresse du relais et le jeton.
2. **Antoni, sur son S26** : relancer Réglages > Images gardées > « Garder toutes les images » (avant #72, la
   copie des rendus s'était arrêtée après 8 images sur un « image trop grosse » ; on ne sait pas quel set) et coller le
   message, qui nomme maintenant les sets refusés. Puis faire un **export complet** (Réglages > Sauvegarde) : il contient
   photos, boîtes, rendus et prix, et pèse des dizaines de Mo.
3. **BrickLink est hors ligne** (« activité inhabituelle », déclaration du 11 novembre 2026, aucune date de retour). 51 boîtes
   sont déjà gardées sur l'appareil ; à son retour, relancer « Garder toutes les images » pour les autres.

**Images Brickset (PR suivante)** : faites (liste sur appui, planche, garder, image de la liste, boîte). **À vérifier par Antoni** : sur la fiche d'un set, « Chercher les images Brickset » (2 appels sur les 100 du jour), puis « Toutes les images », « Garder sur l'appareil » et
l'étoile ; sur un set sans boîte BrickLink (Mario Kart 72054-1, 75467-1), une image « Box » → « Définir comme boîte » ; vérifier que l'export complet reste raisonnable. Le Chrome Beta de son téléphone
affiche `ERR_ECH_FALLBACK_CERTIFICATE_INVALID` sur le relais (Encrypted Client Hello) : utiliser Chrome stable.

## 2. Le relais Cloudflare : en service depuis le 13 novembre

Worker `bricks-relais` (code dans `relais/`), adresse `https://bricks-relais.antoniman31.workers.dev`, saisie dans Réglages >
Connexions > Relais. **Vérifié avec une vraie réponse de Brickset** pour le Faucon (75192-1) : `lancement` 2017-10-01, `retrait`
2026-12-31, `disponibilite` « LEGO exclusive », `prixDE` 849.99. Donc `LEGOCom.DE.retailPrice` est le bon champ. Antoni a lancé
« Récupérer dates et prix » : 53 dates et 33 prix DE enregistrés (wishlist de 34 sets, un seul sans prix).

- Les deux routes : `GET /sortie?numero=` (dates et prix DE), `GET /image?url=` (rendus Rebrickable, seulement `cdn.rebrickable.com/media/sets/…`,
  6 Mo au plus). CORS limité à `https://antoniman31.github.io`.
- Déploiement : Workers Builds relié au dépôt, nom `bricks-relais` (doit correspondre à `wrangler.toml`), **répertoire racine
  `/relais`**, commande de build **vide**, déploiement `npx wrangler deploy`, aperçus activés (`npx wrangler preview`). Chaque
  fusion sur `main` redéploie.
- **La clé** : secret `BRICKSET_KEY` dans Paramètres de `bricks-relais`, **première section « Variables d'exécution et secrets »**,
  type Secret. Pièges rencontrés : la section « Variables et secrets » de **Builds** n'est pas lue par le relais (réponse
  `{"erreur":"configuration"}`) ; une entrée saisie sous le nom `ORIGINE` (au lieu de `BRICKSET_KEY`) masque la vraie origine
  autorisée. **Jamais la clé dans une conversation, un fichier ou le dépôt.**
- **Limite Brickset : 100 appels `getSets` par jour et par clé.** « Récupérer dates et prix » fait un appel par set
  (dates manquantes ou à venir, prix vides ou pré-remplis) : une première mise à jour en consomme environ 55, ne pas la relancer
  le même jour. Le prix et la limite exacts de la clé restent à confirmer sur la page de Brickset, puis à consigner dans `JOURNAL.md`.
- Les prix sont des **prix allemands** (la France n'a pas de prix chez Brickset), marqués « DE » ; un prix saisi à la main n'est
  jamais écrasé. À vérifier par Antoni sur quelques sets (LEGO.fr).
- Le check GitHub « Workers Builds: bricks-relais » a échoué une fois sur la PR #72 (« This Worker does not exist on your
  account », juste après la recréation du Worker) puis réussi à la tentative suivante : passager. L'ancien check
  « Workers Builds: bricks-list » a été retiré.
- Connecteurs Cloudflare dans claude.ai : l'ancien « Cloudflare Developer Platform » lit les Workers mais pas les secrets ni
  les réglages de build ; ne jamais manipuler la valeur d'une clé. Pour guider Antoni dans le tableau de bord, lui faire
  envoyer une capture à chaque écran.

## 3. Pistes ouvertes

- **Vraies boîtes sans BrickLink** : l'appel `getAdditionalImages` de l'API Brickset (images supplémentaires d'un set, souvent
  des photos de boîte, **non vérifié**), maintenant faisable puisque la clé marche : tester d'abord sur un set avec une vraie
  réponse (une route d'essai du relais), puis décider. Les images principales de Brickset (`images.brickset.com`) sont des
  rendus, comme Rebrickable ; LEGO.com écarté (adresses non déductibles, pas d'API publique).
- **Libellés de la wishlist** : faits (novembre 2026) : « Prioritaire », « Envie », « Un jour » (les clés stockées `forte`, `un-jour`, `pas-presse`
  n'ont pas changé).
- **Prix** : seulement le prix officiel de la wishlist (exception au cadrage). Pas de prix du marché ni de prix payé.
- **Fichier d'export lourd** : si le partage vers Drive ou Messages traîne, ajouter un bouton « sans les images ».

## 4. Idées retenues, pas commencées (ordre à choisir par Antoni)

Faites (PR #79 et suivante) : notice LEGO, budget de la wishlist par priorité, vérifier une sauvegarde, espace utilisé, retrait, sous-thème, notices PDF.
**À vérifier par Antoni après déploiement** : (a) le lien « Notice LEGO » ouvre la bonne page ; (b) « Récupérer dates et prix » : la première fois il
rattrape le sous-thème de tous les sets (près de 100 appels Brickset, limite du jour : relancer le lendemain si le message dit « limite ») ; (c) « Notices
PDF » sur la fiche d'un set possédé : si « Aucune notice chez Brickset » alors que LEGO en a une, ouvrir `<relais>/notices?numero=75192-1` dans le navigateur
et coller le JSON (les noms de champs de `getInstructions2` n'ont jamais été vus) ; (d) la date de retrait des sets de la wishlist (Faucon : 2026-12-31).
Refusées pour l'instant : dimensions de la boîte, variantes Rebrickable (MOC).


- **« Quoi monter ? »** : tirage au sort parmi les scellés, neufs et en cours, avec filtre de taille.
- **Export CSV** de la collection (séparateur point-virgule, BOM UTF-8 pour l'Excel français ; lecture seule).
- **Transfert téléphone ↔ PC** : le fichier d'export complet suffit pour l'instant (Partager > Partage rapide, puis Réglages >
  Restaurer un fichier ; l'import accepte `.txt`). Si le geste pèse : lien (données compressées après le `#`) et QR allégé ;
  détails dans `JOURNAL.md`. Les images, elles, ne tiennent ni dans un lien ni dans un QR.
- **Choix de l'image en sélection multiple** (idée D de la page de maquettes) : seulement si Antoni doit changer des dizaines de
  sets d'un coup. **Plusieurs photos par set** (idée E) : seulement s'il le demande.
- Écartés pour l'instant : synchronisation Drive/serveur, Brickognize (conditions d'utilisation à risque), images principales
  de Brickset, LEGO.fr.

## 5. À tester par Antoni sur son S26

- [ ] **Signature AM.31 (25/11/2026)** : Réglages › À propos, en bas : le logo AM.31 (jaune de l'appli), « Fait par AntoniMan31/Claude
      Code » et « version … · jj/mm/aaaa » (commit et jour de la mise en ligne). Double appui sur le logo : bleu d'origine, puis retour.
- [ ] **Hors ligne et mise à jour (21/11/2026)** : vite-plugin-pwa est passé de 1 à 2 (#100). Ouvrir le site connecté,
      puis en mode avion : il s'affiche ; après une nouvelle version, la bannière de mise à jour apparaît.

- La restauration complète sur un appareil vidé, un jour (l'export complet, lui, est validé).
- Déjà validé : photos (appareil photo, recadrage), choix de l'image de la liste, filtres par onglet, relais joignable ;
  le 16/11/2026, après la mise en ligne de la #98 : CSP (images, photos, recherche Rebrickable, relais), dates de sortie
  et prix sur la wishlist, sauvegarde des images et export complet.
- Les photos de boîte viennent de BrickLink (adresses déduites du numéro, non officielles) : si des sets restent sur leur
  numéro, le noter.

## 6. Façon de travailler (rappel, détail dans `CLAUDE.md`)

- Antoni : français, tutoiement, réponses courtes, franchise. **Proposer puis attendre un « ok » explicite** avant de
  toucher au code ; « Pose des questions » signifie utiliser AskUserQuestion ; pour des visuels, publier une maquette
  en Artifact (privé).
- Fusion **seulement sur le « go » d'Antoni** (règle commune du 16/11/2026, voir `CLAUDE.md`) ; si une donnée peut être
  perdue, rappeler d'exporter d'abord. Compter les tests et les écrans de `verif:ui` dans `JOURNAL.md` à chaque PR.
- Git : repartir de `origin/main`, sur la branche que la session impose ; PR en brouillon, abonnement à la PR, fusion avec
  `expectedHeadSha` **complet (40 caractères)**. Ne pas enchaîner `npm test` et `git push` avec des `;` : un test en échec ne
  doit pas partir. Un contrôle qui casse le code exprès ne doit jamais être commité (restaurer avant tout commit).
- Un contrôle « de non-vacuité » (casser exprès le code et vérifier que le test échoue) a été fait pour les parcours
  `verif:ui` sensibles ; continuer à le faire pour les protections de données.
- **Aucune clé dans une conversation, un fichier ou le dépôt** (Brickset, Rebrickable, Cloudflare). La clé Rebrickable se
  saisit dans les Réglages de l'appli ; celle de Brickset dans les secrets du Worker ; jamais d'export de collection ni de
  `.env` dans le dépôt. Une clé Rebrickable est apparue dans une capture d'écran : Antoni devait la régénérer.
