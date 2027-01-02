// Assemble un seul fichier HTML : Phaser, polices, JSON et jeu inclus.  node build.mjs
import { build } from 'esbuild'; import { readFileSync as rd, writeFileSync, mkdirSync, copyFileSync } from 'fs';
const js = (await build({ entryPoints: ['src/main.ts'], bundle: true, format: 'iife', target: 'es2020', write: false, charset: 'utf8', loader: { '.jpg': 'dataurl', '.webp': 'dataurl' } })).outputFiles[0].text;
const font = (fam, pkg, w) => `@font-face{font-family:"${fam}";font-weight:${w};font-display:swap;src:url(data:font/woff2;base64,${rd(`node_modules/@fontsource/${pkg}/files/${pkg}-latin-${w}-normal.woff2`).toString('base64')}) format("woff2")}`;
const fonts = [['Outfit', 'outfit', 500], ['Outfit', 'outfit', 600], ['Outfit', 'outfit', 700], ['Rubik', 'rubik', 400], ['Rubik', 'rubik', 500], ['IBM Plex Mono', 'ibm-plex-mono', 400]].map(a => font(...a)).join('\n');
const FILES = ['balance.json', 'plants.json', 'techs.json', 'events.json', 'eras.json', 'missions.json', 'modes.json', 'projects.json', 'achievements.json', 'shop.json'];
const safe = s => s.replace(/<\/script/gi, '<\\/script');
const html = `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8"><title>Energy Tycoon</title>
<meta name="claude:search" content="Jeu mobile vertical de gestion électrique, de 1900 à 2025. On pose des centrales, on tire des lignes, on fait de la recherche, on affronte sécheresses, tempêtes, voleurs et blackouts. City-builder isométrique low-poly, proche de SimCity et Plague Inc.">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,viewport-fit=cover"><meta name="theme-color" content="#3E2C23">
<link rel="apple-touch-icon" href="data:image/png;base64,${rd('assets/icon-180.png').toString('base64')}"><link rel="icon" href="data:image/png;base64,${rd('assets/icon-180.png').toString('base64')}"><link rel="manifest" href="manifest.webmanifest"><meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Energy Tycoon">
<style>${fonts}\n${rd('src/style.css', 'utf8')}</style></head>
<body><main id="app"><div id="map"></div></main>
<!-- ÉQUILIBRAGE : copies intégrées des fichiers JSON, modifiables ici aussi -->
${FILES.map(f => `<script type="application/json" id="${f}">\n${safe(rd('data/' + f, 'utf8'))}</script>`).join('\n')}
<script>/* Phaser 3.90.0, licence MIT, phaser.io */
${safe(rd('node_modules/phaser/dist/phaser.min.js', 'utf8'))}</script>
<script>
${safe(js)}</script></body></html>`;
mkdirSync('dist/data', { recursive: true }); writeFileSync('dist/courant.html', html); for (const f of FILES) copyFileSync('data/' + f, 'dist/data/' + f); console.log('dist/courant.html', (html.length / 1e6).toFixed(2), 'Mo');
