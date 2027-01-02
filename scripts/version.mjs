// Sella la versión (fecha del último cambio) y, con --paquete, arma el .zip que descargan los celulares para actualizarse.
// Lo ejecutan el sitio (Cloudflare Pages o Netlify) y el APK en cada despliegue: no hay que subir la versión a mano.
import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const corre = (c, o) => execSync(c, { encoding: 'utf8', ...o });
let v = process.env.VERSION_FORZADA; if (!v) try { v = corre('git log -1 --format=%ct').trim(); } catch { v = String(Math.floor(Date.now() / 1000)); }
const sw = readFileSync('web/sw.js', 'utf8'), n = sw.replace(/const VERSION = 'v\d+'/, `const VERSION = 'v${v}'`);
if (!n.includes(`'v${v}'`)) throw new Error('No se pudo sellar la versión en web/sw.js');
writeFileSync('web/sw.js', n);
rmSync('web/app', { recursive: true, force: true });
if (process.argv.includes('--paquete')) {
  mkdirSync('web/app'); const z = `app/transcargo-${v}.zip`;
  const py = `import zipfile,os\nz=zipfile.ZipFile('${z}','w',zipfile.ZIP_DEFLATED)\nfor r,d,f in os.walk('.'):\n  if r=='.' and 'app' in d: d.remove('app')\n  for x in sorted(f): p=os.path.relpath(os.path.join(r,x),'.'); z.write(p,p)\nz.close()`;
  corre('python3 -', { cwd: 'web', input: py });
  const sha = createHash('sha256').update(readFileSync('web/' + z)).digest('hex');
  writeFileSync('web/app/version.json', JSON.stringify({ version: +v, archivo: z.slice(4), sha256: sha }));
}
console.log('versión', v);
