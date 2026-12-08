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
const { fontes: fontesEspecies, nomeBonito, buscarEspecies } = await import('../src/fichario/especies.js');
const { ativar, cancelar } = await import('../src/assinaturas/assinaturas.repo.js');

let falhas = 0;
function ok(nome, condicao, detalhe = '') {
  console.log(`${condicao ? '  OK  ' : ' FALHA'} ${nome}${detalhe ? ` → ${detalhe}` : ''}`);
  if (!condicao) falhas += 1;
}

console.log('\n--- fichário personalizado: nomes dos Pokémon ---');

ok('nome da PokeAPI vira nome de gente: "charizard" → "Charizard"', nomeBonito('charizard') === 'Charizard');
ok('nomes com sinal próprio saem certos (Mr. Mime, Farfetch\'d, Nidoran ♀, Ho-Oh)',
  nomeBonito('mr-mime') === 'Mr. Mime' && nomeBonito('farfetchd') === "Farfetch'd" && nomeBonito('nidoran-f') === 'Nidoran ♀' && nomeBonito('ho-oh') === 'Ho-Oh');
ok('nome composto sem exceção ganha maiúscula em cada parte ("tapu-koko" → "Tapu Koko")', nomeBonito('tapu-koko') === 'Tapu Koko');

console.log('\n--- fichário personalizado: API ---');

// Nenhuma rede nos testes: PokeAPI e pokemontcg.io são trocadas por versões locais que contam as chamadas.
let chamadasEspecies = 0;
let chamadasCartas = 0;
let apiFora = false;
fontesEspecies.listarEspecies = async () => {
  chamadasEspecies += 1;
  return [
    { nome: 'bulbasaur', url: 'https://pokeapi.co/api/v2/pokemon-species/1/' },
    { nome: 'charizard', url: 'https://pokeapi.co/api/v2/pokemon-species/6/' },
    { nome: 'mr-mime', url: 'https://pokeapi.co/api/v2/pokemon-species/122/' },
    { nome: 'pikachu', url: 'https://pokeapi.co/api/v2/pokemon-species/25/' },
  ];
};
const carta = (n, setId, nomeSet, preco, nome = 'Charizard') => ({
  id: `${setId}-${n}`, name: nome, number: String(n), rarity: 'Rare',
  set: { id: setId, name: nomeSet, printedTotal: 100, total: 110 }, images: { small: `https://images.scrydex.com/${setId}-${n}.png` },
  tcgplayer: { updatedAt: '2026/11/06', prices: { normal: { market: preco } } },
});
fontes.cartasDoPokemon = async (pokedex) => {
  chamadasCartas += 1;
  if (apiFora) throw new Error('pokemontcg.io respondeu 500');
  if (pokedex !== 6) return [];
  return [carta(4, 'velho', 'Set Velho', 100), carta(10, 'novo', 'Set Novo', 5), carta(2, 'novo', 'Set Novo', 20)];
};
// As datas de lançamento decidem a ordem (do mais novo para o mais antigo).
db.prepare("INSERT INTO colecao_set (id, nome, total, total_impresso, lancamento) VALUES ('velho', 'Set Velho', 110, 100, '1999-01-09')").run();
db.prepare("INSERT INTO colecao_set (id, nome, total, total_impresso, lancamento) VALUES ('novo', 'Set Novo', 110, 100, '2026-05-01')").run();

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

const anonimo = new Cli();
ok('sem login, nada de fichário personalizado', (await anonimo.get('/fichario/pessoais')).s === 401 && (await anonimo.get('/fichario/pokemon?q=char')).s === 401);

const { c: ana, id: idAna } = await conta('Ana', 'ana@pessoal.teste', 'anapessoal');
const { c: bia, id: idBia } = await conta('Bia', 'bia@pessoal.teste', 'biapessoal');

// Plano grátis: vê a lista (só o fichário geral principal, que toda conta ganha sozinha) e a busca, mas não cria nada.
const vazia = await ana.get('/fichario/pessoais');
ok('plano grátis vê a lista e é avisada de que não pode criar', vazia.s === 200 && vazia.j.fichariosPessoais.length === 1 && vazia.j.fichariosPessoais[0].tipo === 'geral' && vazia.j.fichariosPessoais[0].principal === true && vazia.j.podeCriar === false);
const recusada = await ana.post('/fichario/pessoais', { pokedex: 6 });
ok('plano grátis não cria fichário personalizado (403, com o aviso de assinatura)', recusada.s === 403 && recusada.j.soAssinante === true, JSON.stringify(recusada.j));
ok('e nada foi gravado além do principal', db.prepare('SELECT COUNT(*) AS n FROM fichario_pessoal').get().n === 1);

ativar(idAna, { dias: 30 });
ativar(idBia, { dias: 30 });

// A busca por nome.
const busca = await ana.get('/fichario/pokemon?q=char');
ok('busca "char" acha o Charizard', busca.s === 200 && busca.j.pokemon.length === 1 && busca.j.pokemon[0].pokedex === 6 && busca.j.pokemon[0].nome === 'Charizard', JSON.stringify(busca.j));
ok('a lista de Pokémon foi buscada na fonte uma vez só', chamadasEspecies === 1);
ok('busca por "mrmime" e "mr. mime" acha o Mr. Mime (sem ponto, sem espaço, sem maiúscula)',
  buscarEspecies('mrmime')[0]?.pokedex === 122 && buscarEspecies('Mr. Mime')[0]?.pokedex === 122);
ok('busca pelo número da Pokédex', buscarEspecies('25')[0]?.nome === 'Pikachu');
ok('busca vazia não devolve a lista inteira', (await ana.get('/fichario/pokemon?q=')).j.pokemon.length === 0);

// Criar.
const semNumero = await ana.post('/fichario/pessoais', {});
ok('sem escolher um Pokémon: 400', semNumero.s === 400);
const inventado = await ana.post('/fichario/pessoais', { pokedex: 999 });
ok('número que não está na lista oficial: 400, sem consultar a fonte das cartas', inventado.s === 400 && chamadasCartas === 0);
ok('número com lixo é recusado (nada de injeção na consulta)', (await ana.post('/fichario/pessoais', { pokedex: '6 OR 1=1' })).s === 400 && (await ana.post('/fichario/pessoais', { pokedex: 6.5 })).s === 400);
ok('nome grande demais é recusado', (await ana.post('/fichario/pessoais', { pokedex: 6, nome: 'x'.repeat(61) })).s === 400);

const criada = await ana.post('/fichario/pessoais', { pokedex: 6 });
ok('assinante cria o fichário do Charizard, com o nome do Pokémon por padrão', criada.s === 201 && criada.j.fichario.nome === 'Charizard' && criada.j.fichario.pokedex === 6, JSON.stringify(criada.j));
const idFichario = criada.j.fichario.id;
const comNome = await ana.post('/fichario/pessoais', { pokedex: 25, nome: '  Meu   Pikachu ' });
ok('nome informado é aparado e usado', comNome.s === 201 && comNome.j.fichario.nome === 'Meu Pikachu');

// Abrir.
const aberto = await ana.get(`/fichario/pessoais/${idFichario}`);
ok('abre o fichário com as cartas do Pokémon de todas as coleções', aberto.s === 200 && aberto.j.cartas.length === 3 && aberto.j.colecao.nome === 'Charizard', JSON.stringify(aberto.j).slice(0, 150));
ok('da coleção mais nova para a mais antiga, e pelo número dentro de cada uma', aberto.j.cartas.map((c) => c.id).join(',') === 'novo-2,novo-10,velho-4');
ok('cada carta diz de que coleção é', aberto.j.cartas[0].colecao === 'Set Novo' && aberto.j.cartas[2].colecao === 'Set Velho');
ok('o custo da coleção soma tudo (100+5+20) e o que falta é o mesmo, sem nada marcado', aberto.j.resumo.custoTotalUsd === 125 && aberto.j.resumo.custoParaCompletarUsd === 125 && aberto.j.resumo.tenho === 0);
ok('numeração própria de cada coleção não vira "secreta": tudo conta como principal', aberto.j.resumo.principal.total === 3);
ok('as cartas foram buscadas uma vez', chamadasCartas === 1);

// Marcar "tenho" é o caminho da coleção: o limite do grátis continua valendo lá, e aqui o assinante marca sem limite.
const m1 = await ana.post('/colecao', { cartaId: 'novo-10' });
const m2 = await ana.post('/colecao', { cartaId: 'velho-4' });
ok('marcar "tenho" é cadastrar na coleção (POST /colecao)', m1.s === 201 && m2.s === 201);
const depois = await ana.get(`/fichario/pessoais/${idFichario}`);
ok('o fichário passa a mostrar o que a pessoa tem, o que falta e quanto falta pagar',
  depois.j.resumo.tenho === 2 && depois.j.resumo.faltam === 1 && depois.j.resumo.custoParaCompletarUsd === 20 && depois.j.resumo.valorQueTenhoUsd === 105, JSON.stringify(depois.j.resumo));

// A mesma carta em dois fichários: o de coleção e o de Pokémon enxergam a mesma marcação.
const lista = await ana.get('/fichario/pessoais');
const linha = lista.j.fichariosPessoais.find((f) => f.id === idFichario);
ok('a lista mostra o progresso (2 de 3) e que as cartas já foram baixadas', linha.tenho === 2 && linha.total === 3 && linha.baixado === 1, JSON.stringify(linha));

// Cada um vê só o seu.
ok('a Bia não vê o fichário da Ana (404)', (await bia.get(`/fichario/pessoais/${idFichario}`)).s === 404);
ok('a Bia não consegue apagar nem renomear o da Ana', (await bia.del(`/fichario/pessoais/${idFichario}`)).s === 404 && (await bia.patch(`/fichario/pessoais/${idFichario}`, { nome: 'meu' })).s === 404);
ok('a lista da Bia não tem o da Ana (só o principal dela)', (await bia.get('/fichario/pessoais')).j.fichariosPessoais.length === 1);
const daBia = await bia.post('/fichario/pessoais', { pokedex: 6 });
const abertoBia = await bia.get(`/fichario/pessoais/${daBia.j.fichario.id}`);
ok('a Bia abre o Charizard dela sem nada marcado (a marcação é de cada conta) e sem nova busca na fonte', abertoBia.j.resumo.tenho === 0 && chamadasCartas === 1);
ok('id estranho é 404', (await ana.get('/fichario/pessoais/abc')).s === 404 && (await ana.get('/fichario/pessoais/99999')).s === 404);

// Renomear e apagar.
ok('renomear', (await ana.patch(`/fichario/pessoais/${idFichario}`, { nome: 'Dragão' })).s === 200 && (await ana.get(`/fichario/pessoais/${idFichario}`)).j.colecao.nome === 'Dragão');
ok('renomear sem nome é 400', (await ana.patch(`/fichario/pessoais/${idFichario}`, { nome: '   ' })).s === 400);

// Quem cancela não perde o que criou: continua vendo, só não muda.
cancelar(idAna, 'teste', 'humano', { imediato: true });
const cancelada = await ana.get('/fichario/pessoais');
ok('quem deixou de assinar continua vendo os fichários que criou', cancelada.s === 200 && cancelada.j.fichariosPessoais.length === 3 && cancelada.j.podeCriar === false);
ok('e continua abrindo cada um', (await ana.get(`/fichario/pessoais/${idFichario}`)).s === 200);
ok('mas não cria, não renomeia e não apaga (403)',
  (await ana.post('/fichario/pessoais', { pokedex: 6 })).s === 403
  && (await ana.patch(`/fichario/pessoais/${idFichario}`, { nome: 'Outro' })).s === 403
  && (await ana.del(`/fichario/pessoais/${idFichario}`)).s === 403);
ok('nada foi apagado nem renomeado', (await ana.get(`/fichario/pessoais/${idFichario}`)).j.colecao.nome === 'Dragão');
ativar(idAna, { dias: 30 });

// Apagar o fichário não apaga as cartas da coleção.
ok('apagar o fichário', (await ana.del(`/fichario/pessoais/${idFichario}`)).s === 200 && (await ana.get(`/fichario/pessoais/${idFichario}`)).s === 404);
ok('as cartas continuam na coleção da pessoa', (await ana.get('/colecao')).j.itens?.length === 2 || db.prepare('SELECT COUNT(*) AS n FROM colecao_item WHERE usuario_id = ?').get(idAna).n === 2);

// Limite por pessoa.
const { LIMITE_POR_USUARIO } = await import('../src/fichario/pessoais.repo.js');
const repoPessoais = await import('../src/fichario/pessoais.repo.js');
for (let i = repoPessoais.contar(idAna); i < LIMITE_POR_USUARIO; i += 1) repoPessoais.criarDePokemon(idAna, { nome: `n${i}`, pokedex: 1 });
ok('no limite de fichários por pessoa, o próximo é recusado', (await ana.post('/fichario/pessoais', { pokedex: 6 })).s === 400);

// API fora: o que já foi baixado segue; o que nunca foi baixado avisa sem texto técnico.
const pikachu = db.prepare("SELECT id FROM fichario_pessoal WHERE usuario_id = ? AND pokedex = 25").get(idAna);
apiFora = true;
const semBase = await ana.get(`/fichario/pessoais/${pikachu.id}`);
ok('Pokémon nunca baixado com a API fora: erro amigável', semBase.s === 502 && !/pokemontcg|500/i.test(semBase.j.erro), semBase.j.erro);
db.prepare("UPDATE pokemon_cartas_sync SET sync_em = datetime('now', '-10 days')").run();
const velhoBia = await bia.get(`/fichario/pessoais/${daBia.j.fichario.id}`);
ok('o da Bia (já baixado, agora velho) abre com o guardado', velhoBia.s === 200 && velhoBia.j.cartas.length === 3);
apiFora = false;

// A fonte das cartas de um Pokémon sem cartas: erro em vez de fichário vazio que parece completo.
const semCartas = repoPessoais.criarDePokemon(idBia, { nome: 'Sem cartas', pokedex: 25 });
const vazioApi = await bia.get(`/fichario/pessoais/${semCartas.id}`);
ok('Pokémon sem nenhuma carta na fonte: erro amigável, e não um fichário vazio "completo"', vazioApi.s === 502);

servidor.close();
db.close();
try {
  fs.rmSync(pastaTemp, { recursive: true, force: true });
} catch {
  // pasta fica para trás em %TEMP% — sem impacto no resultado do teste.
}

console.log(falhas ? `\n${falhas} falha(s)\n` : '\nOK — tudo passou\n');
process.exit(falhas > 0 ? 1 : 0);
