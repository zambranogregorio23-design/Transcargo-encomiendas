// Prueba en emulador: el APK antiguo se actualiza solo desde internet, conserva los datos y abre sin señal.
import { execSync } from 'node:child_process';
const sh = c => { try { return execSync('adb ' + c, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); } catch (e) { return ''; } }, zz = ms => new Promise(r => setTimeout(r, ms)), P = 'ec.transcargo.encomiendas';
async function js(expr) {
  const pid = sh(`shell pidof ${P}`); if (!pid) throw new Error('la app no está abierta'); sh('forward --remove-all'); sh(`forward tcp:9222 localabstract:webview_devtools_remote_${pid.split(' ')[0]}`);
  const l = await (await fetch('http://127.0.0.1:9222/json')).json(), ws = new WebSocket(l.find(x => x.type === 'page').webSocketDebuggerUrl);
  return new Promise((ok, no) => { const t = setTimeout(() => { ws.close(); no(new Error('sin respuesta')); }, 15000); ws.onerror = () => no(new Error('ws')); ws.onopen = () => ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } })); ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id !== 1) return; clearTimeout(t); ws.close(); d.result.exceptionDetails ? no(new Error(JSON.stringify(d.result.exceptionDetails).slice(0, 400))) : ok(d.result.result.value); }; });
}
const insiste = async (e, n = 30) => { let u; for (let i = 0; i < n; i++) { try { return await js(e); } catch (x) { u = x; await zz(1500); } } throw u; };
const VER = `fetch('sw.js').then(r=>r.text()).then(t=>+t.match(/VERSION = 'v(\\d+)'/)[1])`, abre = () => sh(`shell monkey -p ${P} -c android.intent.category.LAUNCHER 1`);
const falla = m => { console.log('FALLA:', m); console.log(sh('logcat -d -t 400').split('\n').filter(l => /Capgo|Updater|Capacitor|chromium/i.test(l)).slice(-60).join('\n')); process.exit(1); };
const meta = (await (await fetch('https://transcargo-encomiendas.netlify.app/app/version.json')).json()).version; console.log('publicada', meta);
sh('shell svc wifi disable'); sh('shell svc data disable'); await zz(4000);
abre(); const v0 = await insiste(VER); console.log('1. sin internet, instalada', v0, 'título', await insiste('document.title')); if (v0 !== 1000) falla('no arrancó con la versión del APK');
await insiste(`import('./js/offline.js').then(m=>m.kv.set('cola:prueba:1',{dato:'sin enviar'})).then(()=>1)`);
sh('shell svc wifi enable'); sh('shell svc data enable');
let v = 0; for (let i = 0; i < 60 && v !== meta; i++) { await zz(3000); v = await js(VER).catch(() => 0); } console.log('2. con internet pasó a', v); if (v !== meta) falla('no se actualizó');
await zz(25000);                                               // más que appReadyTimeout: confirma que no se revierte
console.log('3. sigue en', await insiste(VER), 'dato', JSON.stringify(await insiste(`import('./js/offline.js').then(m=>m.kv.get('cola:prueba:1'))`)), 'plugins', await insiste('Object.keys(Capacitor.Plugins).join()'));
if ((await insiste(`import('./js/offline.js').then(m=>m.kv.get('cola:prueba:1'))`))?.dato !== 'sin enviar') falla('perdió los registros');
sh('shell svc wifi disable'); sh('shell svc data disable'); sh(`shell am force-stop ${P}`); await zz(4000); abre();
v = await insiste(VER); const h = await insiste(`new Promise(r=>setTimeout(()=>r(document.querySelector('main')?.innerText.slice(0,80)),2500))`); console.log('4. reabierta sin internet', v, JSON.stringify(h)); if (v !== meta || !h) falla('no abre sin señal');
sh('shell screencap -p /sdcard/p.png'); sh('pull /sdcard/p.png pantalla.png'); console.log('TODO BIEN');
