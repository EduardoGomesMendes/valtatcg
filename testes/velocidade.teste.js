import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const pastaTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'valtatcg-teste-'));
process.env.DATA_DIR = pastaTemp;
process.env.PORT = '0';

const { db } = await import('../src/db/index.js');
const { criarServidor } = await import('../src/api/servidor.js');
const { versaoDosArquivos, reescreverEnderecos } = await import('../src/api/arquivos-versionados.js');

let falhas = 0;
function ok(nome, condicao, detalhe = '') {
  console.log(`${condicao ? '  OK  ' : ' FALHA'} ${nome}${detalhe ? ` → ${detalhe}` : ''}`);
  if (!condicao) falhas += 1;
}

console.log('\n--- versão dos arquivos ---');
const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'valtatcg-assets-'));
fs.mkdirSync(path.join(pasta, 'js'));
fs.writeFileSync(path.join(pasta, 'js', 'a.js'), 'export const a = 1;');
const v1 = versaoDosArquivos(pasta);
ok('a mesma pasta dá a mesma versão', v1 === versaoDosArquivos(pasta) && /^[a-f0-9]{10}$/.test(v1), v1);
fs.writeFileSync(path.join(pasta, 'js', 'a.js'), 'export const a = 22;');
const v2 = versaoDosArquivos(pasta);
ok('mudou um arquivo, muda a versão', v2 !== v1);
fs.writeFileSync(path.join(pasta, 'novo.css'), 'body{}');
ok('arquivo novo também muda a versão', versaoDosArquivos(pasta) !== v2);
fs.rmSync(pasta, { recursive: true, force: true });

console.log('\n--- endereços nas páginas ---');
const r = (t) => reescreverEnderecos(t, 'abc');
ok('relativo ("../assets/") vira endereço com versão', r('<link href="../assets/css/x.css">') === '<link href="/assets/v-abc/css/x.css">');
ok('absoluto, "assets/" solto e dois níveis acima também', r('<script src="/assets/js/a.js"></script><img src="assets/i.png"><img src="../../assets/i.png">') === '<script src="/assets/v-abc/js/a.js"></script><img src="/assets/v-abc/img/x.png">'.replace('<img src="/assets/v-abc/img/x.png">', '<img src="/assets/v-abc/i.png"><img src="/assets/v-abc/i.png">'));
ok('link de outro site ou do manifesto não muda', r('<link href="https://x.com/assets/a.css"><link href="/manifest.webmanifest">') === '<link href="https://x.com/assets/a.css"><link href="/manifest.webmanifest">');

const servidor = criarServidor().listen(0);
await new Promise((res) => servidor.once('listening', res));
const base = `http://127.0.0.1:${servidor.address().port}`;

console.log('\n--- servidor: o que o celular guarda ---');
const pagina = await fetch(`${base}/entrar/`);
const html = await pagina.text();
const versao = /\/assets\/v-([a-f0-9]{10})\//.exec(html)?.[1];
ok('a página sai com os estilos e o script com versão', Boolean(versao) && html.includes(`/assets/v-${versao}/css/project/project.css`) && html.includes(`/assets/v-${versao}/js/entrar.js`));
ok('não sobra endereço sem versão para /assets', !/(href|src)="(\.\.\/|\/)*assets\/(?!v-)/.test(html));
ok('a página em si é sempre conferida com o servidor', pagina.headers.get('cache-control') === 'no-cache', pagina.headers.get('cache-control'));
// Pelo http puro: o fetch do Node acrescenta "no-cache" quando se manda If-None-Match à mão, e o navegador não.
const repetida = await new Promise((res) => {
  http.get(`${base}/entrar/`, { headers: { 'if-none-match': pagina.headers.get('etag') } }, (resposta) => {
    resposta.resume();
    res(resposta.statusCode);
  });
});
ok('página que não mudou responde 304 (sem baixar de novo)', repetida === 304, String(repetida));

const arquivo = await fetch(`${base}/assets/v-${versao}/js/api.js`);
ok('o arquivo na versão atual é guardado por um ano', arquivo.status === 200 && arquivo.headers.get('cache-control') === 'public, max-age=31536000, immutable', arquivo.headers.get('cache-control'));
ok('e continua sendo JavaScript', (arquivo.headers.get('content-type') ?? '').includes('javascript'));
const velha = await fetch(`${base}/assets/v-0000000000/js/api.js`);
ok('versão antiga (página aberta antes de publicar) ainda recebe o arquivo, sem mandar guardar', velha.status === 200 && !(velha.headers.get('cache-control') ?? '').includes('immutable'), velha.headers.get('cache-control'));
const semVersao = await fetch(`${base}/assets/js/api.js`);
ok('endereço sem versão segue sendo conferido sempre', semVersao.status === 200 && !(semVersao.headers.get('cache-control') ?? '').includes('immutable'));
const offline = await (await fetch(`${base}/offline.html`)).text();
ok('a tela sem internet fica nos endereços sem versão (os que o app guarda)', offline.includes('href="/assets/css/project/project.css"'));
const css = await (await fetch(`${base}/assets/v-${versao}/css/project/project.css`)).text();
ok('troca de página sem tela preta (transição entre páginas ligada)', /@view-transition\s*{\s*navigation:\s*auto/.test(css));

/** Manda o caminho exatamente como escrito (o fetch normalizaria "//" e ".."). */
const cru = (caminho) => new Promise((res) => {
  http.get({ host: '127.0.0.1', port: servidor.address().port, path: caminho }, (resposta) => {
    let corpo = '';
    resposta.on('data', (d) => (corpo += d));
    resposta.on('end', () => res({ status: resposta.statusCode, corpo }));
  });
});

console.log('\n--- servidor: endereços disfarçados ---');
for (const c of ['/%66orum/', '/%66orum/index.html', '//forum/', '//forum/index.html', '/lojas/..%2fforum/index.html', '/./forum/', '/forum%2findex.html', '/%5cforum/index.html', '/forum/topico/index.html']) {
  const resposta = await cru(c);
  ok(`visitante em ${c} não recebe a página do fórum`, resposta.status === 302 && !resposta.corpo.includes('Regras do fórum'), String(resposta.status));
}
for (const c of ['/..%2f..%2fpackage.json/', '/%2e%2e/%2e%2e/src/index.html', '/..%2fsrc/index.html', '/%00/index.html']) {
  const resposta = await cru(c);
  ok(`${c} não sai da pasta pública`, resposta.status !== 200 && !resposta.corpo.includes('"dependencies"'), String(resposta.status));
}
ok('endereço mal escrito é recusado sem derrubar nada', (await cru('/%E0%A4%A/')).status === 400);

console.log('\n--- abertura do app (logo no lugar da tela escura) ---');
const projectCss = fs.readFileSync(new URL('../public/assets/css/project/project.css', import.meta.url), 'utf8');
const aberturaJs = fs.readFileSync(new URL('../public/assets/js/abertura.js', import.meta.url), 'utf8');
const colecaoPagina = await (await fetch(`${base}/colecao/`)).text();
const regraLogo = /html\.abertura::after\s*{[^}]*data:image[^}]*}/.exec(projectCss)?.[0] ?? '';
const regraFundo = /html\.abertura::before\s*{[^}]*}/.exec(projectCss)?.[0] ?? '';
ok('a abertura mostra a logo (embutida no CSS) sobre um fundo com as cores do tema', regraLogo.includes('data:image/svg+xml') && regraFundo.includes('var(--color-bg)') && regraFundo.includes('var(--color-surface-alt)'));
ok('a logo surge com fade e a tela se dissolve ao sair (sem sumir de uma vez)', regraLogo.includes('animation: abertura-logo') && /abertura--saindo::before[\s\S]*opacity: 0/.test(projectCss) && /html\.abertura::before,\s*html\.abertura::after\s*{[^}]*transition: opacity/.test(projectCss));
ok('a página da coleção carrega o script da abertura, com o endereço versionado', /<script src="\/assets\/v-[a-f0-9]+\/js\/abertura\.js"><\/script>/.test(colecaoPagina));
ok('a abertura só liga no app instalado e na primeira página aberta', aberturaJs.includes('display-mode: standalone') && aberturaJs.includes('sessionStorage'));
ok('o script tem prazo para apagar sozinho (a logo nunca fica presa)', /setTimeout\(function \(\) \{[^}]*classList\.remove\('abertura'/.test(aberturaJs));
ok('o script anota a hora da abertura, para a logo não piscar', aberturaJs.includes('data-abertura-desde'));

console.log('\n--- abertura: esqueleto, entrada suave e imagens do iPhone ---');
const apiJs = fs.readFileSync(new URL('../public/assets/js/api.js', import.meta.url), 'utf8');
const colecaoJs = fs.readFileSync(new URL('../public/assets/js/colecao.js', import.meta.url), 'utf8');
ok('a logo fica um tempo mínimo e depois se dissolve (fecharAbertura)', /ABERTURA_MINIMA_MS = \d+/.test(apiJs) && apiJs.includes("'abertura--saindo'"));
ok('a abertura fecha assim que o login é conferido, mesmo com os dados ainda a caminho', /Login conferido[^\n]*\n\s*fecharAbertura\(\);/.test(apiJs));
ok('a coleção nasce "carregando", com blocos no lugar do valor, do gráfico e das listas', /<main class="[^"]*\bcarregando\b/.test(colecaoPagina) && (colecaoPagina.match(/esqueleto--linha/g) || []).length >= 4 && colecaoPagina.includes('esqueleto--carta'));
ok('chegados os dados, o esqueleto sai e o conteúdo entra suave (só na coleção)', colecaoJs.includes("replace('carregando', 'surgindo')") && /\.surgindo > \*\s*{[^}]*animation: entrada-suave/.test(projectCss) && !/\.conteudo[^{]*> \*\s*{[^}]*entrada-suave/.test(projectCss));
ok('quem prefere menos movimento não recebe animação', /prefers-reduced-motion: reduce\)\s*{[^}]*html\.abertura::before[^}]*animation: none/.test(projectCss));

const tamanhos = [...colecaoPagina.matchAll(/apple-touch-startup-image" href="\/assets\/(?:v-[a-f0-9]+\/)?img\/abertura\/(\d+x\d+)\.png"/g)].map((m) => m[1]);
ok('a página aponta imagens de abertura para os tamanhos de iPhone', tamanhos.length >= 10 && tamanhos.includes('1170x2532'), String(tamanhos.length));
let imagensOk = true;
for (const tamanho of tamanhos) {
  const arq = new URL(`../public/assets/img/abertura/${tamanho}.png`, import.meta.url);
  if (!fs.existsSync(arq)) {
    imagensOk = false;
    continue;
  }
  const cab = fs.readFileSync(arq);
  imagensOk &&= `${cab.readUInt32BE(16)}x${cab.readUInt32BE(20)}` === tamanho;
}
ok('cada imagem existe e tem exatamente o tamanho do nome', imagensOk);
const semImagem = [];
for (const pasta of fs.readdirSync(new URL('../public/', import.meta.url), { withFileTypes: true })) {
  if (!pasta.isDirectory()) continue;
  const arq = new URL(`../public/${pasta.name}/index.html`, import.meta.url);
  if (!fs.existsSync(arq)) continue;
  const html = fs.readFileSync(arq, 'utf8');
  if (html.includes('apple-mobile-web-app-title') && !html.includes('apple-touch-startup-image')) semImagem.push(pasta.name);
}
ok('toda página instalável tem as imagens de abertura (dá para instalar de qualquer uma)', semImagem.length === 0, semImagem.join(', '));

console.log('\n--- troca de página: barra fixa e transição ---');

ok('as páginas se trocam com transição (@view-transition, declarada uma vez só) e quem pede menos movimento fica sem animação',
  /@view-transition\s*\{\s*navigation:\s*auto;\s*\}/.test(projectCss) && (projectCss.match(/@view-transition\s*\{/g) ?? []).length === 1
  && /prefers-reduced-motion:\s*reduce\)\s*\{\s*::view-transition-group\(\*\)/.test(projectCss));
ok('topo e barra de baixo têm nome de transição próprio (ficam no lugar enquanto o miolo se dissolve)',
  /\.topo\s*\{\s*view-transition-name:\s*topo;/.test(projectCss) && /\.barra--inferior\s*\{\s*view-transition-name:\s*barra-inferior;/.test(projectCss));
const { ATALHOS } = await import('../public/assets/js/atalhos.js');
const semBarra = [];
const barraErrada = [];
for (const pasta of fs.readdirSync(new URL('../public/', import.meta.url), { withFileTypes: true })) {
  if (!pasta.isDirectory()) continue;
  const arq = new URL(`../public/${pasta.name}/index.html`, import.meta.url);
  if (!fs.existsSync(arq)) continue;
  const html = fs.readFileSync(arq, 'utf8');
  if (!html.includes('id="menu-perfil"')) continue; // página que também abre para visitante: a barra vem do JavaScript
  if (!html.includes('id="barra-inferior"') || !/<body class="[^"]*\bcom-barra-inferior\b/.test(html)) semBarra.push(pasta.name);
  else if (!ATALHOS.every((a) => html.includes(`href="${a.href}"`)) || (html.match(/class="barra--item/g) ?? []).length !== ATALHOS.length) barraErrada.push(pasta.name);
}
ok('toda página logada traz a barra de baixo no próprio HTML (não nasce só depois do JavaScript)', semBarra.length === 0, semBarra.join(', '));
ok('a barra de cada página tem exatamente os atalhos de atalhos.js (rode scripts/gerar-barra.mjs se mudar)', barraErrada.length === 0, barraErrada.join(', '));
ok('a página mostra como ativa a aba em que está', /href="\/fichario\/" aria-current="page"/.test(fs.readFileSync(new URL('../public/fichario/index.html', import.meta.url), 'utf8')));
ok('o api.js lê os atalhos de atalhos.js (uma lista só)', /from '\.\/atalhos\.js'/.test(apiJs) && !/const ATALHOS = \[/.test(apiJs));

console.log('\n--- fluidez e cartas em grade ---');

const lerPublic = (p) => fs.readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8');
const buscarJs = lerPublic('assets/js/buscar.js');
const ficharioJs = lerPublic('assets/js/fichario.js');
const colecaoHtml = lerPublic('colecao/index.html');
const buscarHtml = lerPublic('buscar/index.html');
const ficharioHtml = lerPublic('fichario/index.html');

ok('a Coleção não lista mais as cartas: só as pastas dos fichários gerais', !colecaoHtml.includes('id="lista-itens"') && colecaoHtml.includes('id="lista-pastas"') && !/Minhas cartas/.test(colecaoHtml));
ok('a busca guarda a carta com um toque ("+" soma no fichário principal), sem formulário', /somar: *true/.test(buscarJs) && !/formularioAdicionar/.test(buscarJs));
ok('a busca cancela a resposta velha (AbortController) e mostra esqueletos enquanto carrega', /new AbortController/.test(buscarJs) && /esqueletosDeTile/.test(buscarJs));
ok('a busca acompanha a digitação (com espera e mínimo de letras) e lembra buscas repetidas', /setTimeout\(\(\) => buscar\(texto\), [0-9]+\)/.test(buscarJs) && /respostasDaBusca/.test(buscarJs));
ok('resultados e fichário usam o mesmo cartão (tile.js) em grade', /grade--tiles/.test(buscarHtml) && /grade--tiles/.test(ficharioHtml) && /criarTile/.test(buscarJs) && /criarTile/.test(ficharioJs));
ok('Coleção e Fichário mostram na hora o que a aba já viu e se corrigem depois (apiRapida)', /apiRapida/.test(colecaoJs) && /apiRapida/.test(ficharioJs) && /export async function apiRapida/.test(apiJs));
ok('as respostas guardadas na aba somem ao sair da conta e quando a sessão expira', apiJs.includes("caminho === '/sair') limparRespostasGuardadas") && /status === 401[\s\S]{0,160}limparRespostasGuardadas/.test(apiJs));
ok('o fichário abre em "Meus fichários", com os gerais antes dos de Pokémon e coleção', ficharioHtml.indexOf('id="lista-gerais"') > 0 && ficharioHtml.indexOf('id="lista-gerais"') < ficharioHtml.indexOf('id="lista-outros"') && /data-aba="meus">Meus fichários/.test(ficharioHtml) && ficharioHtml.indexOf('data-aba="meus"') < ficharioHtml.indexOf('data-aba="colecoes"'));
const novos = ['tile.js', 'capa-fichario.js', 'folha-carta.js', 'formulario-item.js', 'toast.js'].map((n) => [n, lerPublic(`assets/js/${n}`)]);
ok('os módulos novos de cartas só escrevem texto com textContent (nada de innerHTML)', novos.every(([, js]) => !/innerHTML|insertAdjacentHTML|outerHTML/.test(js)), novos.filter(([, js]) => /innerHTML|insertAdjacentHTML/.test(js)).map(([n]) => n).join(', '));
ok('o CSS respeita "reduzir movimento" nas animações novas (cartas, folha, aviso)', /prefers-reduced-motion: reduce\) \{\s*\.tile--imagem/.test(projectCss) && projectCss.includes('.toast, .toast--saindo { animation: none'));
ok('toque sem atraso e sem clarão no celular', /touch-action: manipulation/.test(projectCss) && /-webkit-tap-highlight-color: transparent/.test(projectCss));
ok('cartas fora da tela não custam layout (content-visibility)', /\.tile \{[^}]*content-visibility: auto/.test(projectCss));

servidor.close();
db.close();
try {
  fs.rmSync(pastaTemp, { recursive: true, force: true });
} catch {
  // pasta fica para trás em %TEMP% — sem impacto no resultado do teste.
}

console.log(falhas ? `\n${falhas} falha(s)\n` : '\nOK — tudo passou\n');
process.exit(falhas > 0 ? 1 : 0);
