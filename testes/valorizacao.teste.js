import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const pastaTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'valtatcg-teste-'));
Object.assign(process.env, {
  DATA_DIR: pastaTemp, PORT: '0', EMAIL_MODO: 'memoria', CADASTRO_CHECAR_DOMINIO: 'nao',
  ASAAS_API_KEY: '$aact_chave_falsa_de_teste', ASAAS_AMBIENTE: 'sandbox', ASAAS_WEBHOOK_TOKEN: 'token-de-teste',
});

const { db } = await import('../src/db/index.js');
const { criarServidor } = await import('../src/api/servidor.js');
const { extrairPrecos } = await import('../src/mercado/tcgdex.js');
const { maisValorizadas, PERIODOS } = await import('../src/mercado/ranking.js');
const repo = await import('../src/mercado/mercado.repo.js');

let falhas = 0;
function ok(nome, condicao, detalhe = '') {
  console.log(`${condicao ? '  OK  ' : ' FALHA'} ${nome}${detalhe ? ` → ${detalhe}` : ''}`);
  if (!condicao) falhas += 1;
}

console.log('\n--- valorização: leitura da média de 1 dia ---');

const cm = (extra) => ({ pricing: { cardmarket: { updated: '2026-12-07T10:00:00.000Z', ...extra } } });
ok('lê a média de 1 dia do MESMO par das de 7 e 30', (() => {
  const p = extrairPrecos(cm({ avg1: 12, avg7: 10, avg30: 9 }));
  return p.media1 === 12 && p.media7 === 10 && p.media30 === 9;
})());
ok('carta só holo usa o avg1 da holo (não mistura com o da comum)', (() => {
  const p = extrairPrecos(cm({ avg1: 99, avg7: null, avg30: null, 'avg1-holo': 14, 'avg7-holo': 12, 'avg30-holo': 10 }));
  return p.media1 === 14 && p.media7 === 12 && p.media30 === 10;
})());
ok('sem venda no dia a média de 1 dia vem nula (e as outras seguem)', (() => {
  const p = extrairPrecos(cm({ avg1: null, avg7: 10, avg30: 9 }));
  return p.media1 === null && p.media7 === 10;
})());

console.log('\n--- valorização: regras por período ---');

const agora = Date.parse('2026-12-07T12:00:00Z');
const iso = (diasAtras) => new Date(agora - diasAtras * 86_400_000).toISOString();
const dia = (diasAtras) => iso(diasAtras).slice(0, 10);
const linha = (id, extra) => ({
  id, nome: id, colecao: 'C', numero: '1', raridade: 'R', imagem: 'https://assets.tcgdex.net/x', preco_usd: 100,
  tcg_atualizado_em: iso(0), cm_media1_eur: null, cm_media7_eur: null, cm_media30_eur: null, cm_atualizado_em: iso(0), ...extra,
});
const ids = (r) => r.map((x) => x.linha.id).join(',');

const linhas = [
  linha('a', { cm_media1_eur: 30, cm_media7_eur: 20, cm_media30_eur: 15 }), // 1d +50%, 7d +33%
  linha('b', { cm_media1_eur: 24, cm_media7_eur: 20, cm_media30_eur: 10 }), // 1d +20%, 7d +100%
  linha('barata', { cm_media1_eur: 6, cm_media7_eur: 4, cm_media30_eur: 3.5 }), // 1d +50% mas média de 7 abaixo de € 10
  linha('sem-dia', { cm_media1_eur: null, cm_media7_eur: 50, cm_media30_eur: 10 }), // 7d sim, 1d não
  linha('velha', { cm_media1_eur: 90, cm_media7_eur: 20, cm_media30_eur: 10, cm_atualizado_em: iso(10) }), // fonte parada
  linha('desce', { cm_media1_eur: 10, cm_media7_eur: 20, cm_media30_eur: 30 }),
];
ok('24 horas: média de hoje contra a de 7 dias, só quem passa do piso de € 10, do maior para o menor',
  ids(maisValorizadas(linhas, '1d', { agora })) === 'a,b', ids(maisValorizadas(linhas, '1d', { agora })));
ok('7 dias: média de 7 contra a de 30 (piso de € 3), do maior para o menor', ids(maisValorizadas(linhas, '7d', { agora })) === 'sem-dia,b,a,barata', ids(maisValorizadas(linhas, '7d', { agora })));
ok('dado de fonte parada há dias fica de fora de qualquer período', !ids(maisValorizadas(linhas, '1d', { agora })).includes('velha') && !ids(maisValorizadas(linhas, '7d', { agora })).includes('velha'));
ok('quem caiu não aparece (é ranking de valorização)', !ids(maisValorizadas(linhas, '7d', { agora })).includes('desce'));
ok('o limite de itens vale', maisValorizadas(linhas, '7d', { agora, limite: 2 }).length === 2);
ok('a variação sai como fração (0,5 = +50%)', Math.abs(maisValorizadas(linhas, '1d', { agora })[0].variacao - 0.5) < 1e-9);
ok('período inventado é recusado', (() => { try { maisValorizadas(linhas, '99d', { agora }); return false; } catch { return true; } })());

// 30 dias: pelo histórico guardado (TCGplayer, dólar).
const historico = new Map([
  ['sobe', [{ data: dia(31), preco_usd: 50 }, { data: dia(10), preco_usd: 80 }]], // base: 31 dias atrás
  ['sem-base', [{ data: dia(10), preco_usd: 20 }]], // só tem registro recente: não dá para falar de 30 dias
  ['barata', [{ data: dia(30), preco_usd: 1 }]], // valia US$ 1 naquela data: abaixo do piso de US$ 3
  ['velha-demais', [{ data: dia(60), preco_usd: 10 }]], // o registro mais próximo tem 60 dias: não é "30 dias atrás"
  ['desce', [{ data: dia(30), preco_usd: 200 }]],
]);
const mercado30 = [
  linha('sobe', { preco_usd: 100 }), // 50 → 100: +100%
  linha('sem-base', { preco_usd: 100 }),
  linha('barata', { preco_usd: 100 }),
  linha('velha-demais', { preco_usd: 100 }),
  linha('desce', { preco_usd: 100 }),
  linha('sem-historico', { preco_usd: 100 }),
];
ok('30 dias: só entra carta com registro de uns 30 dias atrás, acima do piso, e que subiu',
  ids(maisValorizadas(mercado30, '30d', { agora, historico })) === 'sobe', ids(maisValorizadas(mercado30, '30d', { agora, historico })));
ok('30 dias: a variação é o preço de hoje contra o do registro (50 → 100 = +100%)', Math.abs(maisValorizadas(mercado30, '30d', { agora, historico })[0].variacao - 1) < 1e-9);
ok('30 dias sem histórico nenhum devolve vazio, sem inventar', maisValorizadas(mercado30, '30d', { agora, historico: new Map() }).length === 0);
ok('30 dias olha o preço do TCGplayer: se ele não atualizou há dias, a carta sai', maisValorizadas([linha('sobe', { preco_usd: 100, tcg_atualizado_em: iso(9) })], '30d', { agora, historico }).length === 0);
ok('todo período tem rótulo e explicação do que mede', Object.values(PERIODOS).every((p) => p.rotulo && p.base.length > 30));

console.log('\n--- valorização: histórico diário no banco ---');

const base = { nome: 'Carta', colecao: 'C', numero: '1', raridade: 'R', imagem: 'https://assets.tcgdex.net/x', tcgAtualizadoEm: new Date().toISOString(), cmAtualizadoEm: new Date().toISOString() };
repo.salvar({ id: 'h-1', ...base, precoUsd: 10, media1: 12, media7: 10, media30: 9 });
repo.salvar({ id: 'h-1', ...base, precoUsd: 11, media1: 12, media7: 10, media30: 9 }); // de novo no mesmo dia: troca, não duplica
ok('guarda um preço por carta por dia (de novo no mesmo dia troca o valor)', db.prepare("SELECT COUNT(*) AS n, MAX(preco_usd) AS p FROM mercado_historico WHERE id = 'h-1'").get().p === 11
  && db.prepare("SELECT COUNT(*) AS n FROM mercado_historico WHERE id = 'h-1'").get().n === 1);
ok('guarda a média de 1 dia na carta', db.prepare("SELECT cm_media1_eur AS m FROM mercado_carta WHERE id = 'h-1'").get().m === 12);
repo.salvar({ id: 'h-2', ...base, precoUsd: null, media1: null, media7: null, media30: null });
ok('carta sem preço não gera histórico', db.prepare("SELECT COUNT(*) AS n FROM mercado_historico WHERE id = 'h-2'").get().n === 0);
ok('com só o registro de hoje o histórico tem 0 dia', repo.diasDeHistorico() === 0);
db.prepare("INSERT INTO mercado_historico (id, data, preco_usd) VALUES ('h-1', date('now', '-35 days'), 5)").run();
db.prepare("INSERT INTO mercado_historico (id, data, preco_usd) VALUES ('h-1', date('now', '-200 days'), 4)").run();
ok('o histórico agrupa por carta, em ordem de data, só do período pedido', (() => {
  const lista = repo.historicoPorCarta(45).get('h-1');
  return lista.length === 2 && lista[0].preco_usd === 5 && lista[1].preco_usd === 11;
})());
ok('quantos dias de histórico existem (do primeiro registro até hoje)', repo.diasDeHistorico() === 200);
repo.limparHistorico(120);
ok('a limpeza apaga o que passou do prazo e deixa o resto', db.prepare("SELECT COUNT(*) AS n FROM mercado_historico WHERE id = 'h-1'").get().n === 2);

console.log('\n--- valorização: rota aberta ---');

db.prepare('DELETE FROM mercado_historico').run();
db.prepare('DELETE FROM mercado_carta').run();
const agoraIso = new Date().toISOString();
const planta = (id, m1, m7, m30, preco) => repo.salvar({ id, nome: `Carta ${id}`, colecao: 'Coleção', numero: '5', raridade: 'Rara', imagem: 'https://assets.tcgdex.net/en/x/y', precoUsd: preco, tcgAtualizadoEm: agoraIso, media1: m1, media7: m7, media30: m30, cmAtualizadoEm: agoraIso });
planta('r-1', 30, 20, 15, 100);
planta('r-2', 24, 20, 10, 50);
planta('r-3', 10, 20, 30, 40);

const servidor = criarServidor().listen(0);
await new Promise((r) => servidor.once('listening', r));
const url = `http://127.0.0.1:${servidor.address().port}/api`;
const pegar = async (q) => { const r = await fetch(`${url}/mercado/valorizacao${q}`); return { s: r.status, j: await r.json(), cache: r.headers.get('cache-control') }; };

const sete = await pegar('');
ok('abre SEM login e o padrão é 7 dias', sete.s === 200 && sete.j.periodo === '7d');
ok('pode ficar em cache por alguns minutos', /public, max-age=\d+/.test(sete.cache ?? ''));
ok('7 dias: a carta que mais subiu primeiro, com imagem, preço e % (50 → 100%: média 7 contra 30)', sete.j.cartas[0]?.id === 'r-2' && sete.j.cartas[0].variacaoPct === 100 && sete.j.cartas[0].imagem.endsWith('/low.webp'), JSON.stringify(sete.j.cartas[0]));
ok('7 dias: a que caiu não aparece', !sete.j.cartas.some((c) => c.id === 'r-3'));
ok('a resposta lista os períodos com o que cada um mede', sete.j.periodos.map((p) => p.id).join(',') === '1d,7d,30d' && sete.j.periodos.every((p) => p.base.length > 30));
const um = await pegar('?periodo=1d');
ok('24 horas: média de hoje contra a de 7 dias', um.s === 200 && um.j.cartas[0]?.id === 'r-1' && um.j.cartas[0].variacaoPct === 50, JSON.stringify(um.j.cartas));
ok('período inventado: 400', (await pegar('?periodo=abc')).s === 400 && (await pegar('?periodo=1d%27')).s === 400);
const trinta = await pegar('?periodo=30d');
ok('30 dias ainda sem histórico: avisa que está juntando dados, não inventa uma lista', trinta.j.juntandoDados === true && trinta.j.cartas.length === 0 && trinta.j.diasDeHistorico < 30, JSON.stringify([trinta.j.juntandoDados, trinta.j.diasDeHistorico]));
// Com histórico de 31 dias, o período de 30 dias passa a funcionar.
db.prepare("INSERT INTO mercado_historico (id, data, preco_usd) VALUES ('r-1', date('now', '-31 days'), 50)").run();
const trintaDepois = await pegar('?periodo=30d');
ok('30 dias com histórico: lista quem subiu desde então (50 → 100 = +100%)', trintaDepois.j.juntandoDados === false && trintaDepois.j.cartas[0]?.id === 'r-1' && trintaDepois.j.cartas[0].variacaoPct === 100, JSON.stringify(trintaDepois.j));
ok('nada de dado de pessoa na resposta', !/email|usuario/i.test(JSON.stringify(sete.j)));

console.log('\n--- valorização: tela Coleção ---');

const paginaColecao = fs.readFileSync(new URL('../public/colecao/index.html', import.meta.url), 'utf8');
ok('a tela Coleção tem a seção no fim, com um botão por período do servidor (24 horas, 7 dias, 30 dias)',
  paginaColecao.includes('id="valorizacao"') && Object.keys(PERIODOS).every((p) => paginaColecao.includes(`data-periodo="${p}"`)));
ok('a seção vem depois de "Minhas cartas"', paginaColecao.indexOf('id="valorizacao"') > paginaColecao.indexOf('id="lista-itens"'));
ok('a tela carrega o script da seção', paginaColecao.includes('../assets/js/valorizacao.js'));
const scriptValorizacao = fs.readFileSync(new URL('../public/assets/js/valorizacao.js', import.meta.url), 'utf8');
ok('o script desenha só com textContent (nome de carta nunca vira HTML)', !/innerHTML|insertAdjacentHTML/.test(scriptValorizacao));

servidor.close();
db.close();
try {
  fs.rmSync(pastaTemp, { recursive: true, force: true });
} catch {
  // pasta fica para trás em %TEMP% — sem impacto no resultado do teste.
}

console.log(falhas ? `\n${falhas} falha(s)\n` : '\nOK — tudo passou\n');
process.exit(falhas > 0 ? 1 : 0);
