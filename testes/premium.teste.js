import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const pastaTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'valtatcg-teste-'));
Object.assign(process.env, { DATA_DIR: pastaTemp, PORT: '0', EMAIL_MODO: 'memoria' });

const { db } = await import('../src/db/index.js');
const { criarServidor } = await import('../src/api/servidor.js');
const usuarios = await import('../src/auth/usuarios.repo.js');
const { ativar, cancelar } = await import('../src/assinaturas/assinaturas.repo.js');

let falhas = 0;
function ok(nome, condicao, detalhe = '') {
  console.log(`${condicao ? '  OK  ' : ' FALHA'} ${nome}${condicao || !detalhe ? '' : ` → ${detalhe}`}`);
  if (!condicao) falhas += 1;
}

console.log('\n--- premium: o fórum é só de assinante, o resto aparece escuro para quem não assina ---');

const servidor = criarServidor().listen(0);
await new Promise((r) => servidor.once('listening', r));
const base = `http://127.0.0.1:${servidor.address().port}`;
const pedir = (caminho, cookie) => fetch(`${base}${caminho}`, { redirect: 'manual', headers: cookie ? { cookie } : {} });
const sessao = (id) => `valtatcg_sessao=${encodeURIComponent(usuarios.abrirSessao(id))}`;
const criar = (usuario) => usuarios.criar({ nome: usuario, email: `${usuario}@teste.local`, usuario, senha: 'Senha1234', nascimento: '1990-01-01', aceiteTermos: true });

const gratis = criar('conta_gratis');
const premium = criar('conta_premium');
const admin = criar('conta_admin');
ativar(premium.id, { dias: 30 });
db.prepare('UPDATE usuarios SET admin = 1 WHERE id = ?').run(admin.id);
const [cGratis, cPremium, cAdmin] = [gratis, premium, admin].map((u) => sessao(u.id));

/* ---------- servidor ---------- */
const estado = async (cookie) => (await (await pedir('/api/estado', cookie)).json()).usuario;
ok('/estado diz premium=false no plano grátis', (await estado(cGratis)).premium === false);
const ePre = await estado(cPremium), eAdm = await estado(cAdmin);
ok('/estado diz premium=true para quem assina e para o admin', ePre.premium === true && eAdm.premium === true, JSON.stringify([ePre.premium, eAdm.premium, eAdm.admin]));

const paginaGratis = await pedir('/forum/', cGratis);
ok('plano grátis na página do fórum vai para a assinatura', paginaGratis.status === 302 && paginaGratis.headers.get('location') === '/assinatura/', `${paginaGratis.status} ${paginaGratis.headers.get('location')}`);
ok('...inclusive num tópico', (await pedir('/forum/topico/?id=1', cGratis)).headers.get('location') === '/assinatura/');
for (const caminho of ['/api/forum/categorias', '/api/forum/topicos']) {
  const r = await pedir(caminho, cGratis);
  const corpo = await r.json();
  ok(`plano grátis: ${caminho} responde 403 soAssinante (ler também é Premium)`, r.status === 403 && corpo.soAssinante === true, `${r.status}`);
}
const escrita = await fetch(`${base}/api/forum/topicos`, { method: 'POST', redirect: 'manual', headers: { cookie: cGratis, 'content-type': 'application/json' }, body: '{}' });
ok('plano grátis não escreve no fórum (403)', escrita.status === 403, `${escrita.status}`);
ok('assinante abre a página e a API do fórum', (await pedir('/forum/', cPremium)).status === 200 && (await pedir('/api/forum/categorias', cPremium)).status === 200);
ok('administrador abre o fórum sem assinar', (await pedir('/forum/', cAdmin)).status === 200 && (await pedir('/api/forum/topicos', cAdmin)).status === 200);

cancelar(premium.id);
db.prepare(`UPDATE usuarios SET assinatura_expira_em = datetime('now', '-1 day') WHERE id = ?`).run(premium.id);
ok('quem deixa de assinar perde o fórum', (await pedir('/forum/', cPremium)).status === 302 && (await pedir('/api/forum/categorias', cPremium)).status === 403);

/* ---------- telas ---------- */
const ler = (p) => fs.readFileSync(new URL(`../public/${p}`, import.meta.url), 'utf8');
const premiumJs = ler('assets/js/premium.js');
const apiJs = ler('assets/js/api.js');
const atalhos = ler('assets/js/atalhos.js');
const css = ler('assets/css/project/project.css');
const ficharioJs = ler('assets/js/fichario.js');
const tileJs = ler('assets/js/tile.js');

ok('a aba Premium toma o lugar do Fórum na barra de baixo (e leva à assinatura)', /ATALHO_PREMIUM = \{ href: '\/assinatura\/', rotulo: 'Premium'/.test(atalhos) && /trocarAbaDoForum/.test(premiumJs));
ok('o api.js aplica o plano em toda página logada, com o plano guardado na aba para a barra nascer certa', /aplicarPlanoGuardado\(\)/.test(apiJs) && /aplicarPlano\(estado\.usuario\.premium === true\)/.test(apiJs));
ok('o fórum e os lacrados ficam escuros e sem clique (selo Premium ao lado) para o plano grátis', /a\[href="\/forum\/"\]:not\(\.barra--item\)/.test(premiumJs) && /a\[href="\/lacrados\/"\]/.test(premiumJs));
ok('o fichário mostra escuros, com selo, o formulário de novos gerais e o de Pokémon/coleção', /bloquearCartao\(document\.getElementById\('form-geral'\)\)/.test(ficharioJs) && /bloquearCartao\(document\.getElementById\('novo-fichario'\)\)/.test(ficharioJs));
ok('o botão "Adicionar aos meus fichários" aparece escuro para o plano grátis', /bloquearPremium\(\$botao\)/.test(ficharioJs));
ok('a letra da aba e o selo usam a cor chamativa do token (--color-premium)', /--color-premium: #/.test(css) && /\.barra--item--premium[^{]*\{[^}]*var\(--color-premium\)/.test(css) && /\.selo--premium \{[^}]*var\(--color-premium\)/.test(css));
ok('premium.js escreve só com textContent (nada de innerHTML)', !/innerHTML|insertAdjacentHTML|outerHTML/.test(premiumJs));
ok('a página da assinatura mostra os benefícios (fórum, lacrados, fichários) e o botão de assinar', ['Fórum', 'Lacrados', 'por Pokémon', 'id="btn-assinar"', 'id="link-assinar-premium"'].every((t) => ler('assinatura/index.html').includes(t)));

/* ---------- estado da carta no fichário ---------- */
ok('o cartão mostra o estado em letra pequena, de verde (perfeita) a vermelho (danificada)', /NIVEL_DO_ESTADO = \{ Mint: 0, 'Near Mint': 0, 'Lightly Played': 1, 'Moderately Played': 2, 'Heavily Played': 3, Damaged: 4 \}/.test(tileJs) && /estado: item\.condicao/.test(ficharioJs) && /corpo\.append\(chipEstado\)/.test(tileJs));
ok('as cinco cores do estado são tokens no :root, e a letra é pequena', [0, 1, 2, 3, 4].every((n) => new RegExp(`--color-estado-${n}: #`).test(css) && new RegExp(`\\.tile--estado--${n} \\{ color: var\\(--color-estado-${n}\\)`).test(css)) && /\.tile--estado \{[^}]*font-size: 10px/.test(css));

servidor.close();
db.close();
try {
  fs.rmSync(pastaTemp, { recursive: true, force: true });
} catch {
  // pasta fica para trás em %TEMP% — sem impacto no resultado do teste.
}

console.log(falhas ? `\n${falhas} falha(s)\n` : '\nOK — tudo passou\n');
process.exit(falhas > 0 ? 1 : 0);
