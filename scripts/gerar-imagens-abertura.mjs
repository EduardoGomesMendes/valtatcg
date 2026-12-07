// Gera as imagens de abertura do iPhone (mesmo fundo e logo da abertura do CSS) e liga todas as páginas a elas.
// Uso: node scripts/gerar-imagens-abertura.mjs   (precisa do Microsoft Edge instalado)
// Rode de novo se mudar o fundo ou a logo da abertura (project.css). As páginas já ligadas não são alteradas.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const RAIZ = fileURLToPath(new URL('../', import.meta.url)).replaceAll('\\', '/');
const SAIDA = RAIZ + 'public/assets/img/abertura/';
fs.mkdirSync(SAIDA, { recursive: true });

// largura x altura em pixels CSS, e a densidade da tela. (iPhone X até 16 Pro Max, mais o SE.)
const APARELHOS = [
  [320, 568, 2], [375, 667, 2], [414, 736, 3], [375, 812, 3], [414, 896, 2], [414, 896, 3],
  [390, 844, 3], [428, 926, 3], [393, 852, 3], [430, 932, 3], [402, 874, 3], [440, 956, 3],
];

const css = fs.readFileSync(RAIZ + 'public/assets/css/project/project.css', 'utf8');
const token = (nome) => new RegExp(`--${nome}:\\s*(#[0-9a-fA-F]{3,8})`).exec(css)?.[1];
const bg = token('color-bg');
const alt = token('color-surface-alt');
const logo = fs.readFileSync(RAIZ + 'public/assets/img/logo-simbolo.svg', 'utf8');

const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'valtatcg-abertura-'));
const edge = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', ['--headless=new', '--remote-debugging-port=9334', '--user-data-dir=' + path.join(pasta, 'perfil'), 'about:blank'], { stdio: 'ignore' });
await new Promise((r) => setTimeout(r, 3000));
const alvos = await (await fetch('http://127.0.0.1:9334/json')).json();
const ws = new WebSocket(alvos.find((a) => a.type === 'page').webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const esp = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && esp.has(d.id)) { esp.get(d.id)(d.result); esp.delete(d.id); } };
const cdp = (method, params = {}) => new Promise((r) => { const i = ++id; esp.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });

const linhas = [];
for (const [w, h, dpr] of APARELHOS) {
  const pxW = w * dpr;
  const pxH = h * dpr;
  // Página do tamanho exato da imagem, em densidade 1: a logo tem 96 px de CSS x densidade, igual à do CSS no aparelho.
  const html = `<!doctype html><html><body style="margin:0;width:${pxW}px;height:${pxH}px;background:radial-gradient(circle at 50% 50%, ${alt} 0, ${bg} 62%);display:flex;align-items:center;justify-content:center"><div style="width:${96 * dpr}px;height:${96 * dpr}px">${logo.replace('<svg ', '<svg width="100%" height="100%" ')}</div></body></html>`;
  await cdp('Emulation.setDeviceMetricsOverride', { width: pxW, height: pxH, deviceScaleFactor: 1, mobile: false });
  await cdp('Page.navigate', { url: 'data:text/html;charset=utf-8,' + encodeURIComponent(html) });
  await new Promise((r) => setTimeout(r, 500));
  const foto = await cdp('Page.captureScreenshot', { format: 'png' });
  const arquivo = `${pxW}x${pxH}.png`;
  fs.writeFileSync(SAIDA + arquivo, Buffer.from(foto.data, 'base64'));
  linhas.push({ w, h, dpr, arquivo });
  console.log('gerada', arquivo);
}
edge.kill();

// Uma linha por tamanho de tela (dois aparelhos com o mesmo tamanho e densidade usam a mesma imagem).
const vistos = new Set();
const tags = linhas
  .filter((l) => (vistos.has(l.arquivo) ? false : vistos.add(l.arquivo)))
  .map((l) => `  <link rel="apple-touch-startup-image" href="/assets/img/abertura/${l.arquivo}" media="(device-width: ${l.w}px) and (device-height: ${l.h}px) and (-webkit-device-pixel-ratio: ${l.dpr}) and (orientation: portrait)">`);
fs.writeFileSync(path.join(pasta, 'tags.txt'), tags.join('\n'));

const ancora = '  <meta name="apple-mobile-web-app-title" content="ValtaTCG">';
const paginas = [];
(function varrer(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (!['assets', 'vendor'].includes(e.name)) varrer(p); } else if (e.name === 'index.html') paginas.push(p);
  }
})(RAIZ + 'public');
let n = 0;
for (const p of paginas) {
  const bruto = fs.readFileSync(p, 'utf8');
  const nl = bruto.includes('\r\n') ? '\r\n' : '\n';
  let s = bruto.replace(/\r\n/g, '\n');
  if (!s.includes(ancora) || s.includes('apple-touch-startup-image')) continue;
  s = s.replace(ancora, () => ancora + '\n' + tags.join('\n'));
  fs.writeFileSync(p, s.replace(/\n/g, nl));
  n += 1;
}
console.log(`${tags.length} tamanhos, ${n} páginas ligadas`);
process.exit(0);
