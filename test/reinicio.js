'use strict';
/**
 * Reiniciar desde la sesión y volver a entrar solo, sin reiniciar este equipo de verdad.
 * El equipo controlado es un núcleo que se comporta como el del servicio (RD_TEST_SERVICE) con su interfaz; el
 * "reinicio" cierra el núcleo (RD_FAKE_POWER) y la prueba lo vuelve a lanzar con los mismos datos.
 * Se comprueba que el visor vuelve a entrar con el pase y recupera la imagen sin que nadie acepte.
 */
const { _electron } = require('playwright-core');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');

const root = path.join(__dirname, '..'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rd-reinicio-'));
const step = (s) => console.log('ok  ' + s);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, ms = 40000) {
  const end = Date.now() + ms;
  for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timeout: ' + what); await wait(150); }
}
const rpcFile = path.join(tmp, 'rpc.json');
const hostEnv = { ...process.env, RD_PORT: '47910', RD_UDP: '47911', RD_RPC_FILE: rpcFile, RD_TEST_SERVICE: '1', RD_FAKE_POWER: '1' };
const startCore = () => _electron.launch({ executablePath: require('electron'), args: [root, '--core'], cwd: root, env: { ...hostEnv, RD_PROFILE: path.join(tmp, 'nucleo') } });
async function app(name, env) {
  const a = await _electron.launch({ executablePath: require('electron'), args: [root], cwd: root, env: { ...env, RD_PROFILE: path.join(tmp, name) } });
  const home = await until(() => a.windows().find((w) => w.url().endsWith('home.html')), name);
  await home.waitForFunction(() => document.getElementById('myid').textContent.length > 8, null, { timeout: 40000 });
  return { a, home };
}

(async () => {
  let core = await startCore();
  const H = await app('interfaz', hostEnv); // la interfaz del equipo controlado, conectada al núcleo
  const V = await app('visor', { ...process.env, RD_PORT: '47912', RD_UDP: '47913' });
  try {
    await V.home.fill('#target', '127.0.0.1:47910');
    await V.home.click('#cform .primary');
    const viewer = await until(() => V.a.windows().find((w) => w.url().endsWith('viewer.html')), 'visor');
    await H.home.waitForSelector('#accept', { timeout: 20000 });
    await H.home.click('#accept');
    await viewer.waitForSelector('#bar:not([hidden])');
    await until(() => viewer.evaluate(() => document.getElementById('screen').width > 100), 'vídeo');
    const menu = await viewer.evaluate(() => [...document.getElementById('power').options].filter((o) => o.value && !o.hidden).map((o) => o.value));
    if (!menu.includes('restart') || !menu.includes('safemode')) throw new Error('falta reiniciar en el menú: ' + menu);
    step('sesión aceptada, menú Equipo: ' + menu.join(', '));

    // Reiniciar (sin el cuadro de confirmación, que no se puede pulsar desde aquí).
    await viewer.evaluate(() => msg({ t: 'power', a: 'restart' }));
    await until(() => viewer.evaluate(() => /reiniciando/.test(document.getElementById('status').textContent)), 'aviso de reinicio', 15000);
    step('el visor avisa: ' + (await viewer.textContent('#status')).slice(0, 70));
    await until(async () => { try { await core.evaluate(() => 1); return false; } catch { return true; } }, 'cierre del núcleo', 10000);
    step('el núcleo se ha cerrado ("reinicio")');
    await wait(4000);
    core = await startCore();
    step('el núcleo vuelve a arrancar');

    const t = Date.now();
    await viewer.waitForSelector('#bar:not([hidden])', { timeout: 60000 });
    await until(() => viewer.evaluate(() => document.getElementById('screen').width > 100), 'vídeo tras el reinicio');
    if (await H.home.$('#accept')) throw new Error('pidió aceptar: el pase no sirvió');
    step(`ha vuelto a entrar solo en ${Math.round((Date.now() - t) / 1000)} s, sin que nadie acepte, y se ve la imagen`);

    // El pase no se puede volver a usar.
    const audit = fs.readFileSync(path.join(tmp, 'nucleo', 'audit.jsonl'), 'utf8');
    if (!/"method":"resume"/.test(audit)) throw new Error('el registro no muestra la entrada con pase');
    step('el registro lo apunta como entrada con pase');
    console.log('REINICIO COMPLETO');
  } finally {
    for (const x of [V.a, H.a, core]) await x?.evaluate(({ app: e }) => e.exit(0)).catch(() => {});
    await wait(800);
    try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); } catch { /* que no tape el fallo */ }
  }
})().catch((e) => { console.error('FALLO', e.message); process.exit(1); });
