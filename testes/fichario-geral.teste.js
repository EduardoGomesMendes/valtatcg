import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const pastaTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'valtatcg-teste-'));
Object.assign(process.env, {
  DATA_DIR: pastaTemp, PORT: '0', EMAIL_MODO: 'memoria', CADASTRO_CHECAR_DOMINIO: 'nao', CADASTRO_PEDIDOS_POR_IP_HORA: '1000',
  ASAAS_API_KEY: '$aact_chave_falsa_de_teste', ASAAS_AMBIENTE: 'sandbox', ASAAS_WEBHOOK_TOKEN: 'token-de-teste',
});

const { db } = await import('../src/db/index.js');
const { criarServidor } = await import('../src/api/servidor.js');
const { caixaDeSaida } = await import('../src/email/enviador.js');
const { fontes } = await import('../src/fichario/sincronia.js');
const { ativar, cancelar } = await import('../src/assinaturas/assinaturas.repo.js');

let falhas = 0;
function ok(nome, condicao, detalhe = '') {
  console.log(`${condicao ? '  OK  ' : ' FALHA'} ${nome}${detalhe ? ` → ${detalhe}` : ''}`);
  if (!condicao) falhas += 1;
}

console.log('\n--- fichário geral e de coleção: API ---');

// Nenhuma rede nos testes.
fontes.listarColecoes = async () => [
  { id: 'setA', name: 'Set A', series: 'Série', total: 3, printedTotal: 3, releaseDate: '2026/05/01', images: {} },
];
fontes.cartasDaColecao = async () => [1, 2, 3].map((n) => ({
  id: `setA-${n}`, name: `Carta ${n}`, number: String(n), rarity: 'Common',
  set: { id: 'setA', name: 'Set A', printedTotal: 3, total: 3 }, images: { small: `https://images.scrydex.com/setA-${n}.png` },
  tcgplayer: { updatedAt: '2026/11/06', prices: { normal: { market: n * 10 } } },
}));
// A carta que a pessoa já tem no cache (a que o POST /colecao aceita sem ir à API externa).
function guardarCarta(id, setId, setNome, numero, preco) {
  db.prepare("INSERT OR REPLACE INTO carta_cache (id, nome, set_id, set_nome, numero, preco_mercado_usd) VALUES (?, ?, ?, ?, ?, ?)")
    .run(id, `Carta ${id}`, setId, setNome, numero, preco);
}
guardarCarta('setA-1', 'setA', 'Set A', '1', 10);
guardarCarta('setB-7', 'setB', 'Set B', '7', 50);

const servidor = criarServidor().listen(0);
await new Promise((r) => servidor.once('listening', r));
const base = `http://127.0.0.1:${servidor.address().port}/api`;

class Cli {
  cookie = '';
  async req(metodo, caminho, corpo) {
    const r = await fetch(`${base}${caminho}`, {
      method: metodo,
      headers: { 'content-type': 'application/json', ...(this.cookie ? { cookie: this.cookie } : {}) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const sc = r.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    const texto = await r.text();
    let j = {};
    try { j = texto ? JSON.parse(texto) : {}; } catch { j = {}; }
    return { s: r.status, j };
  }
  get(p) { return this.req('GET', p); }
  post(p, b = {}) { return this.req('POST', p, b); }
  patch(p, b = {}) { return this.req('PATCH', p, b); }
  del(p) { return this.req('DELETE', p); }
}
async function conta(nome, email, usuario) {
  const c = new Cli();
  await c.post('/cadastro', { nome, email, usuario, nascimento: '1990-03-15', aceiteTermos: true });
  const token = /confirmar\/\?t=([\w-]+)/.exec(caixaDeSaida.at(-1).texto)[1];
  const fim = await c.post('/cadastro/concluir', { token, senha: 'Senha1234' });
  return { c, id: fim.j.usuario.id };
}

const { c: ana, id: idAna } = await conta('Ana', 'ana@geral.teste', 'anageral');
const { c: bia, id: idBia } = await conta('Bia', 'bia@geral.teste', 'biageral');

// Uma carta antiga, de antes dos fichários gerais: sem fichário nenhum.
db.prepare("INSERT INTO colecao_item (usuario_id, carta_id, quantidade) VALUES (?, 'setA-1', 1)").run(idAna);

// Plano grátis: um fichário geral (o principal, que a conta ganha sozinha) e nada de Pokémon ou de coleção.
const lista0 = await ana.get('/fichario/pessoais');
const principalAna = lista0.j.fichariosPessoais[0];
ok('toda conta ganha o fichário geral principal, chamado "Minha coleção"', lista0.s === 200 && lista0.j.fichariosPessoais.length === 1 && principalAna.tipo === 'geral' && principalAna.nome === 'Minha coleção' && principalAna.principal === true && lista0.j.principalId === principalAna.id);
ok('as cartas de antes (sem fichário) passam para o principal', db.prepare('SELECT fichario_id FROM colecao_item WHERE usuario_id = ?').get(idAna).fichario_id === principalAna.id && principalAna.tenho === 1);
const recusado = await ana.post('/fichario/pessoais', { tipo: 'geral', nome: 'Trocas' });
ok('plano grátis tem UM fichário geral: criar outro dá 403 com o aviso de assinatura', recusado.s === 403 && recusado.j.soAssinante === true && /plano grátis/i.test(recusado.j.erro), JSON.stringify(recusado.j));
ok('plano grátis não cria fichário de coleção nem de Pokémon', (await ana.post('/fichario/pessoais', { tipo: 'set', setId: 'setA' })).s === 403 && (await ana.post('/fichario/pessoais', { tipo: 'pokemon', pokedex: 6 })).s === 403);
ok('o grátis pode renomear o principal, mas não apagá-lo', (await ana.patch(`/fichario/pessoais/${principalAna.id}`, { nome: 'Meu fichário' })).s === 200 && (await ana.del(`/fichario/pessoais/${principalAna.id}`)).s === 403);

// Cadastro sem escolher fichário: vai para o principal (e o "+" rápido soma em vez de criar outra linha).
const sem = await ana.post('/colecao', { cartaId: 'setB-7', quantidade: 1 });
ok('sem escolher fichário, a carta vai para o principal', sem.s === 201 && sem.j.item.fichario_id === principalAna.id, JSON.stringify(sem.j));
// Assinante: vários fichários gerais (e sem a cota diária do grátis, que atrapalharia as somas abaixo).
ativar(idAna, { dias: 30 });
ativar(idBia, { dias: 30 });
const soma = await ana.post('/colecao', { cartaId: 'setB-7', quantidade: 1, somar: true });
ok('com "somar" (o + da busca), a carta que já está lá ganha mais uma unidade', soma.s === 200 && soma.j.somou === true && soma.j.item.id === sem.j.item.id && soma.j.item.quantidade === 2, JSON.stringify(soma.j));
const primeiraSoma = await ana.post('/colecao', { cartaId: 'setA-1', quantidade: 1, somar: true });
ok('com "somar" e carta que já existia solta de antes, soma na mesma linha', primeiraSoma.s === 200 && primeiraSoma.j.item.quantidade === 2);
ok('sem "somar", abre outra linha (quem quer outro estado/versão)', (await ana.post('/colecao', { cartaId: 'setB-7', quantidade: 1 })).s === 201);
const linhasB = db.prepare("SELECT COUNT(*) AS n FROM colecao_item WHERE usuario_id = ? AND carta_id = 'setB-7'").get(idAna).n;
ok('duas linhas de setB-7 (a somada e a nova)', linhasB === 2);
ok('escolher o principal explicitamente também vale', (await ana.post('/colecao', { cartaId: 'setA-1', ficharioId: principalAna.id })).s === 201);

ok('geral exige nome', (await ana.post('/fichario/pessoais', { tipo: 'geral' })).s === 400 && (await ana.post('/fichario/pessoais', { tipo: 'geral', nome: '   ' })).s === 400);
ok('nome grande demais é recusado', (await ana.post('/fichario/pessoais', { tipo: 'geral', nome: 'x'.repeat(61) })).s === 400);
ok('tipo desconhecido é recusado', (await ana.post('/fichario/pessoais', { tipo: 'maluco', nome: 'X' })).s === 400);
const trocas = await ana.post('/fichario/pessoais', { tipo: 'geral', nome: '  Cartas   para troca ' });
ok('assinante cria outro fichário geral (nome aparado)', trocas.s === 201 && trocas.j.fichario.tipo === 'geral' && trocas.j.fichario.nome === 'Cartas para troca', JSON.stringify(trocas.j));
const ouro = await ana.post('/fichario/pessoais', { tipo: 'geral', nome: 'Cartas de ouro' });
ok('pode criar mais de um, com o nome que quiser', ouro.s === 201 && ouro.j.fichario.id !== trocas.j.fichario.id);
const deBia = await bia.post('/fichario/pessoais', { tipo: 'geral', nome: 'Da Bia' });
ok('o principal continua sendo o mais antigo', (await ana.get('/fichario/pessoais')).j.principalId === principalAna.id);

const lista = await ana.get('/fichario/pessoais');
const linhaPrincipal = lista.j.fichariosPessoais.find((f) => f.id === principalAna.id);
ok('a lista dos gerais traz cartas, unidades, valor e capas, sem total (o app não sabe o que "falta")',
  linhaPrincipal.total === null && linhaPrincipal.tenho === 2 && linhaPrincipal.unidades === 6 && linhaPrincipal.valorUsd === 3 * 10 + 3 * 50 && linhaPrincipal.capas.length === 0 && lista.j.fichariosPessoais.length === 3,
  JSON.stringify(linhaPrincipal));

const idTrocas = trocas.j.fichario.id;
const idOuro = ouro.j.fichario.id;
const idItem = sem.j.item.id;
const com = await ana.post('/colecao', { cartaId: 'setB-7', quantidade: 1, ficharioId: idTrocas });
ok('ao adicionar, escolhe o fichário onde a carta fica', com.s === 201 && com.j.item.fichario_id === idTrocas, JSON.stringify(com.j));
ok('fichário de outra pessoa é recusado (e a carta não é gravada)', (await ana.post('/colecao', { cartaId: 'setA-1', quantidade: 1, ficharioId: deBia.j.fichario.id })).s === 400
  && db.prepare("SELECT COUNT(*) AS n FROM colecao_item WHERE usuario_id = ? AND fichario_id = ?").get(idAna, deBia.j.fichario.id).n === 0);
ok('fichário que não existe ou com lixo é recusado', (await ana.post('/colecao', { cartaId: 'setA-1', ficharioId: 99999 })).s === 400 && (await ana.post('/colecao', { cartaId: 'setA-1', ficharioId: '1 OR 1=1' })).s === 400);

// Ver o fichário geral.
const aberto = await ana.get(`/fichario/pessoais/${idTrocas}`);
ok('abre o geral só com o que foi guardado nele, tudo como "tenho"', aberto.s === 200 && aberto.j.cartas.length === 1 && aberto.j.cartas[0].id === 'setB-7' && aberto.j.cartas[0].tenho === true && aberto.j.pessoal.tipo === 'geral');
ok('o valor do que está nele sai (a carta de US$ 50)', aberto.j.resumo.valorQueTenhoUsd === 50, String(aberto.j.resumo.valorQueTenhoUsd));
ok('outro fichário geral começa vazio', (await ana.get(`/fichario/pessoais/${idOuro}`)).j.cartas.length === 0);
ok('fichário de outra pessoa não abre', (await ana.get(`/fichario/pessoais/${deBia.j.fichario.id}`)).s === 404);

// Mover.
const movido = await ana.patch(`/colecao/${com.j.item.id}`, { ficharioId: idOuro });
ok('muda a carta de fichário (PATCH)', movido.s === 200 && movido.j.item.fichario_id === idOuro);
ok('o novo fichário passa a ter a carta e o antigo não', (await ana.get(`/fichario/pessoais/${idOuro}`)).j.cartas.length === 1 && (await ana.get(`/fichario/pessoais/${idTrocas}`)).j.cartas.length === 0);
ok('PATCH sem o campo não mexe no fichário', (await ana.patch(`/colecao/${com.j.item.id}`, { quantidade: 3 })).j.item.fichario_id === idOuro);
ok('PATCH com fichário de outra pessoa é recusado', (await ana.patch(`/colecao/${com.j.item.id}`, { ficharioId: deBia.j.fichario.id })).s === 400);
const devolvido = await ana.patch(`/colecao/${com.j.item.id}`, { ficharioId: null });
ok('ficharioId null devolve a carta ao principal (nunca fica sem fichário)', devolvido.s === 200 && devolvido.j.item.fichario_id === principalAna.id && (await ana.get('/colecao')).j.itens.length === db.prepare('SELECT COUNT(*) AS n FROM colecao_item WHERE usuario_id = ?').get(idAna).n);

// Cancelou a assinatura: vê o que já tem, mas não escolhe fichário novo.
await ana.patch(`/colecao/${com.j.item.id}`, { ficharioId: idTrocas });
cancelar(idAna, 'teste', 'humano', { imediato: true });
const gratisDeNovo = await ana.get('/fichario/pessoais');
ok('quem cancelou continua vendo os fichários, mas não cria', gratisDeNovo.s === 200 && gratisDeNovo.j.fichariosPessoais.length === 3 && gratisDeNovo.j.podeCriar === false);
ok('quem cancelou não escolhe um fichário novo para uma carta', (await ana.patch(`/colecao/${idItem}`, { ficharioId: idTrocas })).s === 403);
ok('mas editar a carta que já estava no fichário (sem trocá-lo) continua livre', (await ana.patch(`/colecao/${com.j.item.id}`, { quantidade: 2, ficharioId: idTrocas })).s === 200);
ok('e mandá-la de volta ao principal também', (await ana.patch(`/colecao/${com.j.item.id}`, { ficharioId: principalAna.id })).s === 200);
ativar(idAna, { dias: 30 });

// Fichário de coleção (set).
const adicionado = await ana.post('/fichario/pessoais', { tipo: 'set', setId: 'setA' });
ok('adiciona uma coleção aos fichários (nome = o da coleção)', adicionado.s === 201 && adicionado.j.fichario.tipo === 'set' && adicionado.j.fichario.nome === 'Set A', JSON.stringify(adicionado.j));
const repetido = await ana.post('/fichario/pessoais', { tipo: 'set', setId: 'setA' });
ok('a mesma coleção entra uma vez só', repetido.s === 200 && repetido.j.jaExistia === true && repetido.j.fichario.id === adicionado.j.fichario.id
  && db.prepare("SELECT COUNT(*) AS n FROM fichario_pessoal WHERE tipo = 'set'").get().n === 1);
ok('coleção que não existe: 404', (await ana.post('/fichario/pessoais', { tipo: 'set', setId: 'nao-existe' })).s === 404);
ok('id de coleção com lixo: 400', (await ana.post('/fichario/pessoais', { tipo: 'set', setId: 'a/../b' })).s === 400);
ok('cartas marcadas por um fichário de coleção vão para o principal', (await ana.post('/colecao', { cartaId: 'setA-1', quantidade: 1 })).j.item.fichario_id === principalAna.id);

const doSet = await ana.get(`/fichario/pessoais/${adicionado.j.fichario.id}`);
ok('abre o fichário da coleção como as coleções: o que tenho e o que falta', doSet.s === 200 && doSet.j.cartas.length === 3 && doSet.j.resumo.tenho === 1 && doSet.j.resumo.faltam === 2 && doSet.j.pessoal.tipo === 'set', JSON.stringify(doSet.j.resumo));
const naLista = (await ana.get('/fichario/pessoais')).j.fichariosPessoais.find((f) => f.tipo === 'set');
ok('na lista, o da coleção mostra quantas tenho de quantas existem', naLista.tenho === 1 && naLista.total === 3 && naLista.setId === 'setA', JSON.stringify(naLista));

// Renomear e apagar: as cartas voltam para o principal.
ok('renomeia o geral', (await ana.patch(`/fichario/pessoais/${idOuro}`, { nome: 'Ouro' })).s === 200 && db.prepare('SELECT nome FROM fichario_pessoal WHERE id = ?').get(idOuro).nome === 'Ouro');
await ana.patch(`/colecao/${com.j.item.id}`, { ficharioId: idOuro });
ok('apagar o fichário geral', (await ana.del(`/fichario/pessoais/${idOuro}`)).s === 200);
const depois = db.prepare('SELECT fichario_id FROM colecao_item WHERE id = ?').get(com.j.item.id);
ok('a carta que estava nele volta para o principal', depois && depois.fichario_id === principalAna.id);
ok('o principal não se apaga nem para assinante', (await ana.del(`/fichario/pessoais/${principalAna.id}`)).s === 400);
ok('não dá para apagar o fichário de outra pessoa', (await ana.del(`/fichario/pessoais/${deBia.j.fichario.id}`)).s === 404);
ok('nenhuma carta ficou sem fichário', db.prepare('SELECT COUNT(*) AS n FROM colecao_item WHERE fichario_id IS NULL').get().n === 0);

// Apagar a conta leva os fichários junto (o ON DELETE CASCADE de sempre).
db.prepare('DELETE FROM usuarios WHERE id = ?').run(idBia);
ok('apagar a conta apaga os fichários dela', db.prepare('SELECT COUNT(*) AS n FROM fichario_pessoal WHERE usuario_id = ?').get(idBia).n === 0);

servidor.close();
db.close();
try {
  fs.rmSync(pastaTemp, { recursive: true, force: true });
} catch {
  // pasta fica para trás em %TEMP% — sem impacto no resultado do teste.
}

console.log(falhas ? `\n${falhas} falha(s)\n` : '\nOK — tudo passou\n');
process.exit(falhas > 0 ? 1 : 0);
