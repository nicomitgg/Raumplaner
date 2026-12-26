// Ende-zu-Ende-Test auf iPhone- und Desktop-Größe. Aufruf: npm run build && npm run e2e
// Benötigt Playwright mit Chromium (global oder im Projekt installiert).
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { Document, NodeIO } from '@gltf-transform/core';

const { chromium, devices } = createRequire(import.meta.url)('playwright');
const PORT = 8799, URL_ = `http://localhost:${PORT}/`;
const OUT = process.env.E2E_OUT ?? join(tmpdir(), 'raumplaner-e2e');
mkdirSync(OUT, { recursive: true });

async function boxes(list) {
  const doc = new Document(), buf = doc.createBuffer(), scene = doc.createScene();
  for (const { name, size: [w, h, d], at, color } of list) {
    const P = [], N = [], I = [];
    for (const [ax, s] of [[0, 1], [0, -1], [1, 1], [1, -1], [2, 1], [2, -1]]) {
      const o = P.length / 3, u = (ax + 1) % 3, v = (ax + 2) % 3;
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const p = [0, 0, 0], n = [0, 0, 0];
        p[ax] = s; p[u] = a; p[v] = b; n[ax] = s;
        P.push(p[0] * w / 2, p[1] * h / 2, p[2] * d / 2); N.push(...n);
      }
      I.push(...(s > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map((i) => i + o));
    }
    const acc = (t, a) => doc.createAccessor().setType(t).setArray(a).setBuffer(buf);
    const prim = doc.createPrimitive().setAttribute('POSITION', acc('VEC3', new Float32Array(P)))
      .setAttribute('NORMAL', acc('VEC3', new Float32Array(N))).setIndices(acc('SCALAR', new Uint16Array(I)))
      .setMaterial(doc.createMaterial().setBaseColorFactor([...color, 1]));
    scene.addChild(doc.createNode(name).setMesh(doc.createMesh().addPrimitive(prim)).setTranslation(at));
  }
  return Buffer.from(await new NodeIO().writeBinary(doc));
}
const grey = [0.8, 0.8, 0.8];
const walls = (n) => [
  { name: n('Wall0'), size: [5, 2.5, 0.1], at: [2.5, 1.25, 0], color: grey }, { name: n('Wall1'), size: [5, 2.5, 0.1], at: [2.5, 1.25, 4], color: grey },
  { name: n('Wall2'), size: [0.1, 2.5, 4], at: [0, 1.25, 2], color: grey }, { name: n('Wall3'), size: [0.1, 2.5, 4], at: [5, 1.25, 2], color: grey },
];
const files = {
  chair: await boxes([
    { name: 'sitz', size: [50, 8, 50], at: [0, 45, 0], color: [0.8, 0.3, 0.15] }, { name: 'lehne', size: [50, 50, 6], at: [0, 70, -22], color: [0.6, 0.2, 0.1] },
  ]),
  named: await boxes([...walls((n) => n), { name: 'Door0', size: [0.9, 2, 0.12], at: [1, 1, 0], color: [0.5, 0.3, 0.1] }, { name: 'Window0', size: [1.2, 1.2, 0.12], at: [3, 1.5, 4], color: [0.3, 0.6, 0.9] }]),
  mesh: await boxes([...walls(() => 'geometry'), { name: 'geometry', size: [5, 0.05, 4], at: [2.5, 0, 2], color: [0.6, 0.45, 0.3] }]),
};
const upload = (name, buffer) => ({ name, buffer, mimeType: 'application/octet-stream' });

const server = spawn('npx', ['wrangler', 'pages', 'dev', 'dist', '--port', String(PORT), '--persist-to', join(OUT, 'kv')], { stdio: ['ignore', 'pipe', 'pipe'], detached: true, env: { ...process.env, CI: '1', WRANGLER_SEND_METRICS: 'false' } });
let log = '';
server.stdout.on('data', (d) => { log += d; }); server.stderr.on('data', (d) => { log += d; });
for (let i = 0; ; i++) {
  try { if ((await fetch(URL_)).ok) break; } catch { /* startet noch */ }
  if (i > 60) { console.error(log); process.kill(-server.pid); process.exit(1); }
  await new Promise((r) => setTimeout(r, 500));
}

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });

async function flow(name, options) {
  const errors = [];
  const ctx = await browser.newContext({ ...options, locale: 'de-DE' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(20_000);
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const btn = (n, exact = true) => page.getByRole('button', { name: n, exact });
  const tab = (n) => page.getByRole('tab', { name: n }).click();
  const shot = (n) => page.screenshot({ path: join(OUT, `${name}-${n}.png`) });
  const plan = page.getByTestId('plan');
  const choose = async (button, file) => {
    const [c] = await Promise.all([page.waitForEvent('filechooser'), btn(button).click()]);
    await c.setFiles(file);
  };
  /** Tippt im Grundriss auf eine Stelle, angegeben als Anteil der Bildvorlage. */
  const onImage = async (fx, fy) => {
    const b = await plan.locator('image').boundingBox();
    await page.mouse.click(b.x + b.width * fx, b.y + b.height * fy);
  };
  const step = async (n, fn) => { try { await fn(); } catch (e) { await shot('fehler'); throw new Error(`[${name}] ${n}: ${e.message}\n${errors.join('\n')}`); } };

  await step('Projekt anlegen', async () => {
    await page.goto(URL_);
    await shot('0-start');
    await btn('Projekt anlegen').click();
    await page.locator('canvas').waitFor();
  });
  await step('Foto nachzeichnen', async () => {
    const p2 = await browser.newPage({ viewport: { width: 800, height: 600 } });
    await p2.setContent('<body style="margin:0;background:#fff"><div style="position:absolute;left:100px;top:100px;width:600px;height:400px;box-sizing:border-box;border:8px solid #222">Wohnzimmer</div>');
    const image = await p2.screenshot();
    await p2.close();
    await choose('Foto als Vorlage', { name: 'plan.png', mimeType: 'image/png', buffer: image });
    await plan.locator('image').waitFor();
    await onImage(1 / 8, 1 / 6); await onImage(7 / 8, 1 / 6);
    await page.getByLabel('Echter Abstand (cm)').fill('600');
    await btn('Weiter').click();
    await btn('Fertig').waitFor();
    await page.waitForTimeout(200);
    for (const [x, y] of [[1 / 8, 1 / 6], [7 / 8, 1 / 6], [7 / 8, 5 / 6], [1 / 8, 5 / 6]]) await onImage(x, y);
    await shot('1-zeichnen');
    await btn('Fertig').click();
    const names = await page.getByRole('button', { name: /^Wand \d: / }).allTextContents();
    const len = names.map((t) => Number(/: (\d+)/.exec(t)[1]));
    assert.equal(len.length, 4);
    for (const [i, want] of [600, 400, 600, 400].entries()) assert.ok(Math.abs(len[i] - want) < 12, `Wandlängen ${len}`);
  });
  await step('Tür und Fenster', async () => {
    await page.getByRole('button', { name: /^Wand 1: / }).click();
    await btn('+ Tür').click();
    await page.getByLabel('Abstand Ecke (cm)').fill('40'); await page.keyboard.press('Enter');
    await page.getByRole('button', { name: /^Wand 3: / }).click();
    await btn('+ Fenster').click();
    assert.equal(await plan.locator('[data-kind=opening]').count(), 2);
  });
  await step('Möbel', async () => {
    await tab('Möbel');
    await choose('3D-Modell importieren', upload('Stuhl.glb', files.chair));
    const dlg = page.getByRole('dialog');
    await dlg.waitFor();
    assert.equal(await dlg.getByLabel('Höhe (cm)').inputValue(), '54'); // Zentimeter-Datei erkannt
    await dlg.getByLabel('Art').selectOption('chair');
    await dlg.getByLabel('Höhe (cm)').fill('90');
    await page.waitForTimeout(300);
    await shot('2-moebel');
    await btn('In den Raum stellen').click();
    await btn('Stuhl hinstellen').click();
    for (const type of ['sofa', 'tv', 'table', 'shelf']) {
      await btn('Platzhalter anlegen').click();
      await dlg.getByLabel('Art').selectOption(type);
      await btn('In den Raum stellen').click();
    }
    assert.equal(await plan.locator('[data-kind=placed]').count(), 6);
    assert.ok(await page.getByText(/überschneidet ein anderes Möbel/).isVisible());
  });
  await step('Ziehen und Rückgängig', async () => {
    const reg = plan.locator('[data-kind=placed]').filter({ hasText: 'Regal' });
    const t0 = await reg.locator('text').getAttribute('x');
    const b = await reg.boundingBox();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2 + 40, b.y + b.height / 2 + 10, { steps: 6 }); await page.mouse.up();
    assert.notEqual(await reg.locator('text').getAttribute('x'), t0);
    await btn('Rückgängig').click();
    assert.equal(await reg.locator('text').getAttribute('x'), t0);
  });
  await step('Streichen', async () => {
    await tab('Farben');
    await btn('Farbe #6f8a78').first().click();
    await btn('Nussbaum').click();
  });
  await step('Vorschläge', async () => {
    await btn('3D').click();
    await tab('Vorschläge');
    const t = Date.now();
    await btn('Raum neu anordnen').click();
    await page.getByRole('button', { name: /^Vorschlag 1/ }).waitFor({ timeout: 40_000 });
    console.log(`[${name}] Vorschläge nach ${Date.now() - t} ms`);
    assert.ok(await page.getByRole('button', { name: /^Vorschlag \d/ }).count() >= 2);
    await page.waitForTimeout(800);
    await shot('3-vorschlaege');
    await btn('Übernehmen').click();
    await btn('2D').click();
    await tab('Grundriss');
    await page.waitForTimeout(200);
    await shot('4-plan');
    assert.equal(await plan.locator('path[stroke="var(--warn)"]').count(), 0);
    await btn('3D').click();
    await page.waitForTimeout(800);
    await shot('5-raum');
  });
  let link;
  await step('Teilen', async () => {
    await btn('Teilen').click();
    await btn('Link erstellen').click();
    link = await page.getByLabel('Link', { exact: true }).inputValue();
    await shot('6-teilen');
    await btn('Schließen').click();
  });
  await step('Link in frischem Browser', async () => {
    const other = await (await browser.newContext(options)).newPage();
    await other.goto(link);
    await other.getByRole('button', { name: 'Kopie speichern' }).click({ timeout: 20_000 });
    await other.getByRole('button', { name: '2D', exact: true }).click();
    await other.getByTestId('plan').locator('[data-kind=placed]').first().waitFor();
    assert.equal(await other.getByTestId('plan').locator('[data-kind=placed]').count(), 6);
    assert.equal(await other.getByTestId('plan').locator('image').count(), 0); // Foto ist standardmäßig nicht dabei
    await other.context().close();
  });
  await step('Link löschen', async () => {
    const id = /#\/s\/([^/]+)/.exec(link)[1];
    assert.equal((await fetch(`${URL_}api/share/${id}`, { method: 'DELETE', headers: { 'X-Delete-Token': 'falsch' } })).status, 403);
    await btn('Teilen').click();
    await btn('Link löschen').click();
    await page.getByLabel('Link', { exact: true }).waitFor({ state: 'detached' });
    assert.equal((await fetch(`${URL_}api/share/${id}`)).status, 404);
    await btn('Schließen').click();
  });
  await step('Scan mit benannten Wänden', async () => {
    await tab('Grundriss');
    await choose('Scan importieren', upload('Schlafzimmer.glb', files.named));
    await page.getByText(/Raum erkannt, mit 2 Öffnungen/).waitFor();
    await btn('2D').click();
    assert.equal(await plan.locator('[data-kind=opening]').count(), 2);
  });
  await step('Ziehen in 3D', async () => {
    const x = async () => Number(await plan.locator('[data-kind=placed] text').getAttribute('x'));
    await tab('Möbel');
    await btn('Regal hinstellen').click();
    const before = await x();
    await btn('3D').click();
    await page.waitForTimeout(800);
    const c = await page.locator('main canvas').boundingBox(), cx = c.x + c.width / 2, cy = c.y + c.height / 2;
    await page.mouse.move(cx, cy); await page.mouse.down();
    await page.mouse.move(cx + 60, cy, { steps: 6 }); await page.mouse.up();
    await btn('2D').click();
    assert.ok(await x() - before > 0.3, 'Regal wurde nicht verschoben');
    await tab('Grundriss');
  });
  await step('Mesh-Scan als Vorlage', async () => {
    await choose('Scan importieren', upload('Polycam.glb', files.mesh));
    await btn('Fertig').waitFor();
    await plan.locator('image').waitFor();
    await page.waitForTimeout(300);
    await shot('7-scan');
    await btn('Abbrechen').click();
  });
  await step('Neu laden', async () => {
    await btn('Zur Übersicht').click();
    await page.reload();
    await page.getByRole('button', { name: 'Meine Wohnung öffnen' }).click();
    await page.getByLabel('Raum wählen').waitFor();
    assert.equal(await page.getByLabel('Raum wählen').locator('option').count(), 3);
  });
  assert.deepEqual(errors, [], `[${name}] Fehler in der Konsole`);
  await ctx.close();
  console.log(`[${name}] alles bestanden`);
}

let code = 0;
try {
  const iphone = devices['iPhone 15 Pro'];
  const runs = await Promise.allSettled([flow('iphone', { ...iphone, defaultBrowserType: undefined }), flow('desktop', { viewport: { width: 1280, height: 800 } })]);
  for (const r of runs) if (r.status === 'rejected') { code = 1; console.error(r.reason.message); }
} finally {
  await browser.close();
  process.kill(-server.pid);
}
console.log(`Bilder: ${OUT}`);
process.exit(code);
