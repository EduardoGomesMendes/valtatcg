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
const regraAbertura = /html\.abertura::after\s*{[^}]*}/.exec(projectCss)?.[0] ?? '';
ok('a abertura mostra a logo por cima da página, com a cor de fundo do tema', regraAbertura.includes('data:image/svg+xml') && regraAbertura.includes('var(--color-bg)'));
ok('a página da coleção carrega o script da abertura, com o endereço versionado', /<script src="\/assets\/v-[a-f0-9]+\/js\/abertura\.js"><\/script>/.test(colecaoPagina));
ok('a abertura só liga no app instalado e na primeira página aberta', aberturaJs.includes('display-mode: standalone') && aberturaJs.includes('sessionStorage'));
ok('o script tem prazo para apagar sozinho (a logo nunca fica presa)', /setTimeout\(function \(\) \{[^}]*classList\.remove\('abertura'\)/.test(aberturaJs));

servidor.close();
db.close();
try {
  fs.rmSync(pastaTemp, { recursive: true, force: true });
} catch {
  // pasta fica para trás em %TEMP% — sem impacto no resultado do teste.
}

console.log(falhas ? `\n${falhas} falha(s)\n` : '\nOK — tudo passou\n');
process.exit(falhas > 0 ? 1 : 0);
