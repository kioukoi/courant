// Date la version en tête de data/versions.json (heure de Paris), puis écrit CHANGELOG.md et la ligne de version du README.
import { readFileSync as rd, writeFileSync as wr, existsSync } from 'fs';
const f = 'data/versions.json', L = JSON.parse(rd(f, 'utf8')); if (!L[0].date || process.argv.includes('--redate')) { L[0].date = new Date().toISOString().slice(0, 16) + ':00Z'; wr(f, '[\n' + L.map(x => '  ' + JSON.stringify(x, null, 2).replace(/\n/g, '\n  ')).join(',\n') + '\n]\n'); }
const o = { timeZone: 'Europe/Paris' }, when = d => { const x = new Date(d.length > 10 ? d : d + 'T12:00:00+01:00'); return x.toLocaleDateString('fr-FR', { ...o, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) + (d.length > 10 ? ' à ' + x.toLocaleTimeString('fr-FR', { ...o, hour: '2-digit', minute: '2-digit' }) : ''); };
wr('CHANGELOG.md', '# Mises à jour d\'Energy Tycoon\n\n' + L.map(x => `## Version ${x.v}\n\n*${when(x.date)}, heure de Paris*\n\n${x.notes.map(n => '- ' + n).join('\n')}\n`).join('\n'));
if (existsSync('README.md')) wr('README.md', rd('README.md', 'utf8').replace(/<!-- version -->[\s\S]*?<!-- \/version -->/, `<!-- version -->**Dernière version : ${L[0].v}**, ${when(L[0].date)} (heure de Paris). [Voir toutes les mises à jour](CHANGELOG.md)<!-- /version -->`));
console.log(L[0].v, when(L[0].date));
