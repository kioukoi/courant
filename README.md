# COURANT, Les Lumières du Siècle

<!-- version -->**Dernière version : 1.3.0**, mercredi 30 décembre 2026 à 21:43 (heure de Paris). [Voir toutes les mises à jour](CHANGELOG.md)<!-- /version -->

Jeu de gestion d'un réseau électrique, de 1900 à 2025 : centrales, lignes HTA, postes sources, recherche, météo et crises historiques. Il se joue au doigt sur téléphone ou à la souris sur ordinateur.

## Jouer

- **Dans le navigateur :** quand GitHub Pages est activé, le jeu s'ouvre à l'adresse <https://kioukoi.github.io/courant/>.
- **Sur ordinateur, sans connexion :** télécharge [`docs/index.html`](docs/index.html) (bouton « Download raw file »), puis double-clique dessus.
- **Sur Android :** [`telechargements/courant-android.apk`](telechargements/courant-android.apk), version de test pas encore essayée sur un vrai appareil.

La partie est enregistrée dans le navigateur de chaque joueur.

## Régler l'équilibrage

Les fichiers de `data/` se modifient sans toucher au code : argent, difficulté et rythme (`balance.json`), centrales et postes (`plants.json`), recherche (`techs.json`), météo et histoire (`events.json`), époques (`eras.json`), missions et coups de pouce (`missions.json`). Pour essayer un réglage : Options, « Charger un équilibrage ».

## Construire

Node 22 ou plus.

```sh
npm install
npm test        # règles du jeu
npm run bots    # parties automatiques de 1900 à 2025
npm run build   # dist/courant.html
npm run release # date la version, met à jour CHANGELOG.md et le jeu en ligne (dossier docs/)
```

`src/sim/` contient les règles, `src/scene.ts`, `src/life.ts` et `src/troupe.ts` la carte et ses animations (liste dans `src/anims.ts`), `src/audio.ts` et `src/music.ts` les sons et la musique, `src/hud.ts` et `src/screens.ts` les écrans. `mobile/` contient l'application Android et iOS (Capacitor) : après `npm run build`, lance `npm install`, puis `npm run sync` dans ce dossier.

## Bibliothèques

Phaser 3 (licence MIT), polices Outfit, Rubik et IBM Plex Mono (licence SIL OFL).
