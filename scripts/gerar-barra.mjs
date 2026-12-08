// Escreve a barra inferior do celular direto no HTML de cada página logada.
//
// Por quê: montada pelo JavaScript, a barra só existe depois que o script roda, então a cada troca de aba ela sumia
// por um instante. Estática, ela já está no primeiro desenho da página e a transição entre páginas (view transition,
// ver project.css) consegue mantê-la no lugar. O api.js continua montando a barra nas páginas que não a têm no HTML
// (lojas e eventos, que também abrem para visitante).
//
// Idempotente: roda de novo depois de mexer em public/assets/js/atalhos.js. Uso: node scripts/gerar-barra.mjs
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const raiz = path.resolve(import.meta.dirname, '..');
const { ATALHOS } = await import(pathToFileURL(path.join(raiz, 'public/assets/js/atalhos.js')).href);
const { CAMINHOS } = await import(pathToFileURL(path.join(raiz, 'public/assets/js/icones.js')).href);

const INICIO = '<!-- barra-inferior:inicio (gerado por scripts/gerar-barra.mjs) -->';
const FIM = '<!-- barra-inferior:fim -->';

const escapar = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

function svg(nome) {
  const caminhos = (CAMINHOS[nome] ?? []).map((d) => `<path d="${escapar(d)}"></path>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${caminhos}</svg>`;
}

function barra(caminhoDaPagina) {
  const itens = ATALHOS.map((a) => {
    const ativo = a.rotas.some((r) => caminhoDaPagina.startsWith(r));
    return `    <a class="barra--item${ativo ? ' barra--item--ativo' : ''}" href="${a.href}"${ativo ? ' aria-current="page"' : ''}>${svg(a.icone)}<span>${escapar(a.rotulo)}</span></a>`;
  }).join('\n');
  return `  ${INICIO}\n  <nav class="barra--inferior" id="barra-inferior" aria-label="Atalhos">\n${itens}\n  </nav>\n  ${FIM}\n`;
}

let alteradas = 0;
for (const pasta of fs.readdirSync(path.join(raiz, 'public'))) {
  const arquivo = path.join(raiz, 'public', pasta, 'index.html');
  if (!fs.existsSync(arquivo)) continue;
  const original = fs.readFileSync(arquivo, 'utf8');
  // Só as páginas logadas (as que têm o menu do avatar no HTML): a barra não é para visitante.
  if (!original.includes('id="menu-perfil"')) continue;

  let html = original.replace(new RegExp(`[ \\t]*${INICIO.replace(/[()]/g, '\\$&')}[\\s\\S]*?${FIM}\\r?\\n`), '');
  const marca = html.lastIndexOf('<script type="module"');
  if (marca < 0) throw new Error(`${pasta}: não achei o script da página`);
  // O script fica no fim do body: a barra entra logo antes dele (a mesma posição de document.body.append, para o CSS).
  html = `${html.slice(0, marca).replace(/[ \t]*$/, '')}${barra(`/${pasta}/`)}  ${html.slice(marca)}`;
  if (!/<body class="[^"]*\bcom-barra-inferior\b/.test(html)) {
    html = html.replace(/<body class="([^"]*)"/, (m, classes) => `<body class="${classes} com-barra-inferior"`);
  }
  if (html !== original) {
    fs.writeFileSync(arquivo, html);
    alteradas += 1;
  }
}
console.log(`barra inferior escrita em ${alteradas} página(s)`);
