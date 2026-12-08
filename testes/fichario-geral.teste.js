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

// Plano grátis: nada de fichário personalizado, e nenhuma carta pode ser guardada num.
const recusado = await ana.post('/fichario/pessoais', { tipo: 'geral', nome: 'Trocas' });
ok('plano grátis não cria fichário geral (403 com o aviso de assinatura)', recusado.s === 403 && recusado.j.soAssinante === true);
ok('plano grátis não adiciona coleção aos fichários', (await ana.post('/fichario/pessoais', { tipo: 'set', setId: 'setA' })).s === 403);

ativar(idAna, { dias: 30 });
ativar(idBia, { dias: 30 });

// Criar fichários gerais.
ok('geral exige nome', (await ana.post('/fichario/pessoais', { tipo: 'geral' })).s === 400 && (await ana.post('/fichario/pessoais', { tipo: 'geral', nome: '   ' })).s === 400);
ok('nome grande demais é recusado', (await ana.post('/fichario/pessoais', { tipo: 'geral', nome: 'x'.repeat(61) })).s === 400);
ok('tipo desconhecido é recusado', (await ana.post('/fichario/pessoais', { tipo: 'maluco', nome: 'X' })).s === 400);
const trocas = await ana.post('/fichario/pessoais', { tipo: 'geral', nome: '  Cartas   para troca ' });
ok('cria um fichário geral (nome aparado)', trocas.s === 201 && trocas.j.fichario.tipo === 'geral' && trocas.j.fichario.nome === 'Cartas para troca', JSON.stringify(trocas.j));
const ouro = await ana.post('/fichario/pessoais', { tipo: 'geral', nome: 'Cartas de ouro' });
ok('pode criar mais de um, com o nome que quiser', ouro.s === 201 && ouro.j.fichario.id !== trocas.j.fichario.id);
const deBia = await bia.post('/fichario/pessoais', { tipo: 'geral', nome: 'Da Bia' });

// Guardar cartas.
const lista = await ana.get('/fichario/pessoais');
ok('a lista traz os fichários gerais, sem total (o app não sabe o que "falta")',
  lista.j.fichariosPessoais.length === 2 && lista.j.fichariosPessoais.every((f) => f.tipo === 'geral' && f.total === null && f.tenho === 0));

const idTrocas = trocas.j.fichario.id;
const idOuro = ouro.j.fichario.id;
const sem = await ana.post('/colecao', { cartaId: 'setA-1', quantidade: 2 });
ok('sem escolher fichário, a carta fica só na coleção', sem.s === 201 && sem.j.item.fichario_id === null);
const com = await ana.post('/colecao', { cartaId: 'setB-7', quantidade: 1, ficharioId: idTrocas });
ok('ao adicionar, escolhe o fichário onde a carta fica', com.s === 201 && com.j.item.fichario_id === idTrocas, JSON.stringify(com.j));
ok('fichário de outra pessoa é recusado (e a carta não é gravada)', (await ana.post('/colecao', { cartaId: 'setA-1', quantidade: 1, ficharioId: deBia.j.fichario.id })).s === 400
  && db.prepare('SELECT COUNT(*) AS n FROM colecao_item WHERE usuario_id = ?').get(idAna).n === 2);
ok('fichário que não existe ou com lixo é recusado', (await ana.post('/colecao', { cartaId: 'setA-1', ficharioId: 99999 })).s === 400 && (await ana.post('/colecao', { cartaId: 'setA-1', ficharioId: '1 OR 1=1' })).s === 400);

// Ver o fichário geral.
const aberto = await ana.get(`/fichario/pessoais/${idTrocas}`);
ok('abre o geral só com o que foi guardado nele, tudo como "tenho"', aberto.s === 200 && aberto.j.cartas.length === 1 && aberto.j.cartas[0].id === 'setB-7' && aberto.j.cartas[0].tenho === true && aberto.j.pessoal.tipo === 'geral');
ok('o valor do que está nele sai (a carta de US$ 50)', aberto.j.resumo.valorQueTenhoUsd === 50, String(aberto.j.resumo.valorQueTenhoUsd));
ok('outro fichário geral começa vazio', (await ana.get(`/fichario/pessoais/${idOuro}`)).j.cartas.length === 0);
ok('fichário de outra pessoa não abre', (await ana.get(`/fichario/pessoais/${deBia.j.fichario.id}`)).s === 404);

// Mover e tirar.
const idItem = com.j.item.id;
const movido = await ana.patch(`/colecao/${idItem}`, { ficharioId: idOuro });
ok('muda a carta de fichário (PATCH)', movido.s === 200 && movido.j.item.fichario_id === idOuro);
ok('o novo fichário passa a ter a carta e o antigo não', (await ana.get(`/fichario/pessoais/${idOuro}`)).j.cartas.length === 1 && (await ana.get(`/fichario/pessoais/${idTrocas}`)).j.cartas.length === 0);
ok('PATCH sem o campo não mexe no fichário', (await ana.patch(`/colecao/${idItem}`, { quantidade: 3 })).j.item.fichario_id === idOuro);
ok('PATCH com fichário de outra pessoa é recusado', (await ana.patch(`/colecao/${idItem}`, { ficharioId: deBia.j.fichario.id })).s === 400);
const tirado = await ana.patch(`/colecao/${idItem}`, { ficharioId: null });
ok('tirar do fichário (null) mantém a carta na coleção', tirado.s === 200 && tirado.j.item.fichario_id === null && (await ana.get('/colecao')).j.itens.length === 2);

// Cancelou a assinatura: vê o que já tem, mas não guarda mais nada em fichário.
await ana.patch(`/colecao/${idItem}`, { ficharioId: idTrocas });
cancelar(idAna, 'teste', 'humano', { imediato: true });
const gratisDeNovo = await ana.get('/fichario/pessoais');
ok('quem cancelou continua vendo os fichários, mas não cria', gratisDeNovo.s === 200 && gratisDeNovo.j.fichariosPessoais.length === 2 && gratisDeNovo.j.podeCriar === false);
ok('quem cancelou não escolhe um fichário novo para uma carta', (await ana.patch(`/colecao/${sem.j.item.id}`, { ficharioId: idTrocas })).s === 403);
ok('mas editar a carta que já estava no fichário (sem trocá-lo) continua livre', (await ana.patch(`/colecao/${idItem}`, { quantidade: 2, ficharioId: idTrocas })).s === 200);
ok('e tirar a carta do fichário também', (await ana.patch(`/colecao/${idItem}`, { ficharioId: null })).s === 200);
ativar(idAna, { dias: 30 });

// Fichário de coleção (set).
const adicionado = await ana.post('/fichario/pessoais', { tipo: 'set', setId: 'setA' });
ok('adiciona uma coleção aos fichários (nome = o da coleção)', adicionado.s === 201 && adicionado.j.fichario.tipo === 'set' && adicionado.j.fichario.nome === 'Set A', JSON.stringify(adicionado.j));
const repetido = await ana.post('/fichario/pessoais', { tipo: 'set', setId: 'setA' });
ok('a mesma coleção entra uma vez só', repetido.s === 200 && repetido.j.jaExistia === true && repetido.j.fichario.id === adicionado.j.fichario.id
  && db.prepare("SELECT COUNT(*) AS n FROM fichario_pessoal WHERE tipo = 'set'").get().n === 1);
ok('coleção que não existe: 404', (await ana.post('/fichario/pessoais', { tipo: 'set', setId: 'nao-existe' })).s === 404);
ok('id de coleção com lixo: 400', (await ana.post('/fichario/pessoais', { tipo: 'set', setId: 'a/../b' })).s === 400);

const doSet = await ana.get(`/fichario/pessoais/${adicionado.j.fichario.id}`);
ok('abre o fichário da coleção como as coleções: o que tenho e o que falta', doSet.s === 200 && doSet.j.cartas.length === 3 && doSet.j.resumo.tenho === 1 && doSet.j.resumo.faltam === 2 && doSet.j.pessoal.tipo === 'set', JSON.stringify(doSet.j.resumo));
const naLista = (await ana.get('/fichario/pessoais')).j.fichariosPessoais.find((f) => f.tipo === 'set');
ok('na lista, o da coleção mostra quantas tenho de quantas existem', naLista.tenho === 1 && naLista.total === 3 && naLista.setId === 'setA', JSON.stringify(naLista));

// Renomear, e apagar solta as cartas (não as apaga).
ok('renomeia o geral', (await ana.patch(`/fichario/pessoais/${idOuro}`, { nome: 'Ouro' })).s === 200 && db.prepare('SELECT nome FROM fichario_pessoal WHERE id = ?').get(idOuro).nome === 'Ouro');
await ana.patch(`/colecao/${idItem}`, { ficharioId: idOuro });
ok('apagar o fichário geral', (await ana.del(`/fichario/pessoais/${idOuro}`)).s === 200);
const depois = db.prepare('SELECT fichario_id FROM colecao_item WHERE id = ?').get(idItem);
ok('a carta que estava nele continua na coleção, sem fichário', depois && depois.fichario_id === null);
ok('não dá para apagar o fichário de outra pessoa', (await ana.del(`/fichario/pessoais/${deBia.j.fichario.id}`)).s === 404);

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
