import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';

const pastaTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'valtatcg-teste-'));
process.env.DATA_DIR = pastaTemp;
process.env.PORT = '0';

const { db } = await import('../src/db/index.js');
const { criarServidor } = await import('../src/api/servidor.js');
const usuarios = await import('../src/auth/usuarios.repo.js');
const { noAppDoCelular } = await import('../public/assets/js/app-instalavel.js');

let falhas = 0;
function ok(nome, condicao, detalhe = '') {
  console.log(`${condicao ? '  OK  ' : ' FALHA'} ${nome}${detalhe ? ` → ${detalhe}` : ''}`);
  if (!condicao) falhas += 1;
}

console.log('\n--- sessão: o que conta como app do celular ---');
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9)';
const PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';
ok('app instalado no iPhone conta', noAppDoCelular({ instalado: true, userAgent: IPHONE }));
ok('app instalado no Android conta', noAppDoCelular({ instalado: true, userAgent: ANDROID }));
ok('app instalado no iPad (que se diz Mac) conta', noAppDoCelular({ instalado: true, userAgent: 'Mozilla/5.0 (Macintosh)', plataforma: 'MacIntel', toques: 5 }));
ok('o site no navegador do celular NÃO conta', !noAppDoCelular({ instalado: false, userAgent: IPHONE }) && !noAppDoCelular({ instalado: false, userAgent: ANDROID }));
ok('app instalado no computador NÃO conta', !noAppDoCelular({ instalado: true, userAgent: PC }));

const servidor = criarServidor().listen(0);
await new Promise((r) => servidor.once('listening', r));
const base = `http://127.0.0.1:${servidor.address().port}`;

const criar = (nome) => usuarios.criar({ nome, email: `${nome}@teste.local`, usuario: nome, senha: 'Senha1234', nascimento: '1990-01-01', aceiteTermos: true });
const ana = criar('ana');
const chefe = criar('chefe');
db.prepare('UPDATE usuarios SET admin = 1 WHERE id = ?').run(chefe.id);

async function entrar(quem, extra = {}) {
  const r = await fetch(`${base}/api/entrar`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ identificador: quem, senha: 'Senha1234', ...extra }),
  });
  const setCookie = r.headers.get('set-cookie') ?? '';
  const token = decodeURIComponent(/valtatcg_sessao=([^;]+)/.exec(setCookie)?.[1] ?? '');
  return { r, setCookie, token, corpo: await r.json() };
}
/** Faz de conta que a sessão está parada há `quanto` (ex.: '-31 minutes'). */
const parada = (token, quanto) => {
  db.prepare("UPDATE sessoes SET ultimo_uso = datetime('now', ?) WHERE token_hash = ?").run(quanto, createHash('sha256').update(token).digest('hex'));
};
const vale = (token) => usuarios.usuarioDaSessao(token) !== null;

console.log('\n--- sessão: no site continua como antes ---');
const web = await entrar('ana');
ok('no site o cookie morre ao fechar o navegador (sem Max-Age)', web.r.status === 200 && !/max-age|expires/i.test(web.setCookie), web.setCookie.replace(web.token, '…'));
ok('e a resposta diz que não continua conectado', web.corpo.continuaConectado === false);
parada(web.token, '-31 minutes');
ok('no site, 31 minutos sem uso derrubam a sessão', !vale(web.token));
for (const valor of ['true', 'on', 1]) {
  const r = await entrar('ana', { appDoCelular: valor });
  ok(`só o booleano true liga a sessão longa (${JSON.stringify(valor)} não liga)`, r.corpo.continuaConectado === false && !/max-age/i.test(r.setCookie));
}

console.log('\n--- sessão: no app do celular continua conectado ---');
const app = await entrar('ana', { appDoCelular: true });
ok('no app o cookie sobrevive ao fechar (90 dias)', /Max-Age=7776000(;|$)/.test(app.setCookie) && app.corpo.continuaConectado === true, app.setCookie.replace(app.token, '…'));
ok('o cookie continua protegido (HttpOnly e SameSite=Strict)', /HttpOnly/.test(app.setCookie) && /SameSite=Strict/.test(app.setCookie));
parada(app.token, '-31 minutes');
ok('31 minutos sem uso não derrubam', vale(app.token));
parada(app.token, '-29 days');
ok('29 dias sem abrir o app: continua conectado', vale(app.token));
parada(app.token, '-31 days');
ok('31 dias sem abrir: pede a senha de novo', !vale(app.token));

const teto = await entrar('ana', { appDoCelular: true });
db.prepare("UPDATE sessoes SET expira_em = datetime('now', '-1 minute') WHERE persistente = 1").run();
ok('passado o teto de 90 dias, pede a senha mesmo usando todo dia', !vale(teto.token));

console.log('\n--- sessão: administrador fica de fora ---');
const adm = await entrar('chefe', { appDoCelular: true });
ok('administrador não ganha sessão longa nem no app', adm.corpo.continuaConectado === false && !/max-age/i.test(adm.setCookie));
parada(adm.token, '-31 minutes');
ok('a sessão do administrador continua caindo com 30 minutos', !vale(adm.token));
const futuroAdm = await entrar('ana', { appDoCelular: true });
db.prepare('UPDATE usuarios SET admin = 1 WHERE id = ?').run(ana.id);
ok('quem vira administrador perde a sessão longa que tinha', !vale(futuroAdm.token));
db.prepare('UPDATE usuarios SET admin = 0 WHERE id = ?').run(ana.id);

console.log('\n--- sessão: o que encerra antes do prazo ---');
const um = await entrar('ana', { appDoCelular: true });
await fetch(`${base}/api/sair`, { method: 'POST', headers: { cookie: `valtatcg_sessao=${um.token}` } });
ok('"Sair" encerra a sessão do app', !vale(um.token));
const dois = await entrar('ana', { appDoCelular: true });
usuarios.encerrarSessoesDoUsuario(ana.id);
ok('trocar ou redefinir a senha (que derruba as sessões) alcança o app', !vale(dois.token));
const tres = await entrar('ana', { appDoCelular: true });
usuarios.suspender(ana.id, 'teste');
ok('conta suspensa não entra nem com sessão longa', !vale(tres.token));
db.prepare('UPDATE usuarios SET suspenso = 0 WHERE id = ?').run(ana.id);

console.log('\n--- sessão: faxina ---');
db.prepare('DELETE FROM sessoes').run();
const viva = usuarios.abrirSessao(ana.id, { lembrar: true });
const velha = usuarios.abrirSessao(ana.id, { lembrar: true });
parada(velha, '-40 days');
usuarios.abrirSessao(ana.id);
db.prepare("UPDATE sessoes SET expira_em = datetime('now', '-1 hour') WHERE persistente = 0").run();
ok('a faxina apaga as vencidas e as abandonadas, e só elas', usuarios.limparSessoesVencidas() === 2 && vale(viva));

console.log('\n--- sessão: o que a tela e a política dizem ---');
const entrarHtml = await (await fetch(`${base}/entrar/`)).text();
ok('a tela de entrar não pergunta nada; a nota do app começa escondida', !entrarHtml.includes('type="checkbox" name="manter') && /class="[^"]*hidden[^"]*" id="nota-app"/.test(entrarHtml));
const politica = await (await fetch(`${base}/privacidade/`)).text();
ok('a Política conta a diferença entre o navegador e o app, com os prazos', politica.includes('30 minutos sem uso') && politica.includes('aplicativo instalado no celular') && politica.includes('30 dias sem uso') && politica.includes('90 dias'));

servidor.close();
db.close();
try {
  fs.rmSync(pastaTemp, { recursive: true, force: true });
} catch {
  // pasta fica para trás em %TEMP% — sem impacto no resultado do teste.
}

console.log(falhas ? `\n${falhas} falha(s)\n` : '\nOK — tudo passou\n');
process.exit(falhas > 0 ? 1 : 0);
