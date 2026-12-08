'use strict';
// Vor jedem Push: alle JS-Dateien auf Syntax prüfen und die Preislogik gegenrechnen.
//   node tools/pruefen.cjs
// Als Git-Hook einmalig einrichten:  node tools/pruefen.cjs --hook
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const root = path.join(__dirname, '..');
if (process.argv.includes('--hook')) {
    const hook = path.join(root, '.git', 'hooks', 'pre-push');
    fs.writeFileSync(hook, '#!/bin/sh\nnode tools/pruefen.cjs || exit 1\n', { mode: 0o755 });
    console.log('Git-Hook eingerichtet: vor jedem "git push" wird geprüft.');
    process.exit(0);
}
let fehler = 0;
for (const f of fs.readdirSync(path.join(root, 'js')).filter(f => f.endsWith('.js'))) {
    try { new vm.Script(fs.readFileSync(path.join(root, 'js', f), 'utf8'), { filename: f }); }
    catch (e) { fehler++; console.error('SYNTAXFEHLER ' + f + ': ' + e.message); }
}
try { execFileSync(process.execPath, [path.join(__dirname, 'test-preise.cjs')], { stdio: 'inherit' }); }
catch { fehler++; console.error('PREISLOGIK-TEST FEHLGESCHLAGEN'); }
if (fehler) { console.error(`\n${fehler} Problem(e) – Push abgebrochen.`); process.exit(1); }
console.log('Prüfung bestanden.');
