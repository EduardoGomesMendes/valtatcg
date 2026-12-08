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
const { ativar, cancelar } = await import('../src/assinaturas/assinaturas.repo.js');
const repo = await import('../src/lacrados/lacrados.repo.js');

let falhas = 0;
function ok(nome, condicao, detalhe = '') {
  console.log(`${condicao ? '  OK  ' : ' FALHA'} ${nome}${detalhe ? ` → ${detalhe}` : ''}`);
  if (!condicao) falhas += 1;
}

console.log('\n--- lacrados: contas ---');

const itens = [
  { quantidade: 2, precoPagoBrl: 100, valorAtualBrl: 150 }, // investiu 200, vale 300
  { quantidade: 1, precoPagoBrl: 50, valorAtualBrl: null }, // sem valor atual: fica fora do valor e da diferença
  { quantidade: 3, precoPagoBrl: null, valorAtualBrl: 10 }, // sem preço pago: fica fora do investido e da diferença
];
const r = repo.resumir(itens);
ok('conta itens e unidades', r.itens === 3 && r.unidades === 6);
ok('investido soma preço pago × quantidade só de quem tem preço pago (200+50)', r.investidoBrl === 250 && r.semPrecoPago === 1);
ok('valor atual soma valor × quantidade só de quem tem valor (300+30)', r.valorAtualBrl === 330 && r.semValorAtual === 1);
ok('a diferença compara só o que tem os dois números (300 − 200 = 100), sem fingir lucro nem prejuízo', r.diferencaBrl === 100 && r.investidoComparavelBrl === 200);
ok('sem nenhum item, tudo zero', repo.resumir([]).investidoBrl === 0 && repo.resumir([]).diferencaBrl === 0);
ok('centavos não viram sobra de ponto flutuante', repo.resumir([{ quantidade: 3, precoPagoBrl: 0.1, valorAtualBrl: 0.2 }]).investidoBrl === 0.3);

console.log('\n--- lacrados: API ---');

const servidor = criarServidor().listen(0);
await new Promise((res) => servidor.once('listening', res));
const base = `http://127.0.0.1:${servidor.address().port}/api`;

class Cli {
  cookie = '';
  async req(metodo, caminho, corpo) {
    const resp = await fetch(`${base}${caminho}`, {
      method: metodo,
      headers: { 'content-type': 'application/json', ...(this.cookie ? { cookie: this.cookie } : {}) },
      body: corpo === undefined ? undefined : JSON.stringify(corpo),
    });
    const sc = resp.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    const t = await resp.text();
    let j = {};
    try { j = t ? JSON.parse(t) : {}; } catch { j = {}; }
    return { s: resp.status, j };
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

ok('sem login, nada de lacrados', (await new Cli().get('/lacrados')).s === 401);

const { c: ana, id: idAna } = await conta('Ana', 'ana@lacrado.teste', 'analacrado');
const { c: bia, id: idBia } = await conta('Bia', 'bia@lacrado.teste', 'bialacrado');

const vazio = await ana.get('/lacrados');
ok('plano grátis vê a lista (vazia) e é avisada de que não pode cadastrar', vazio.s === 200 && vazio.j.itens.length === 0 && vazio.j.podeEditar === false);
ok('a resposta traz as opções de tipo e de idioma para o formulário', vazio.j.tipos.etb === 'Elite Trainer Box' && vazio.j.idiomas.pt === 'Português');
const recusado = await ana.post('/lacrados', { nome: 'ETB', tipo: 'etb' });
ok('plano grátis não cadastra lacrado (403, com o aviso de assinatura)', recusado.s === 403 && recusado.j.soAssinante === true);
ok('e nada foi gravado', db.prepare('SELECT COUNT(*) AS n FROM lacrado').get().n === 0);

ativar(idAna, { dias: 30 });
ativar(idBia, { dias: 30 });

const criado = await ana.post('/lacrados', {
  nome: '  Elite Trainer Box   Obsidian ', tipo: 'etb', colecao: 'Obsidian Flames', idioma: 'pt', quantidade: 2,
  precoPagoBrl: '399,90', valorAtualBrl: 450, compradoEm: '2026-05-10', observacao: 'Comprada na pré-venda',
});
ok('assinante cadastra, com nome aparado e preço com vírgula', criado.s === 201 && criado.j.item.nome === 'Elite Trainer Box Obsidian' && criado.j.item.precoPagoBrl === 399.9, JSON.stringify(criado.j));
const id = criado.j.item.id;
const minimo = await ana.post('/lacrados', { nome: 'Booster solto', tipo: 'booster' });
ok('só nome e tipo bastam: quantidade 1, idioma português, valores vazios', minimo.s === 201 && minimo.j.item.quantidade === 1 && minimo.j.item.idioma === 'pt' && minimo.j.item.precoPagoBrl === null && minimo.j.item.valorAtualBrl === null);

// Validação: tudo é conferido no servidor.
const invalido = async (corpo) => (await ana.post('/lacrados', { nome: 'X', tipo: 'etb', ...corpo })).s === 400;
ok('sem nome: 400', await invalido({ nome: '   ' }));
ok('nome grande demais: 400', await invalido({ nome: 'x'.repeat(81) }));
ok('tipo inventado: 400', await invalido({ tipo: 'foguete' }));
ok('idioma inventado: 400', await invalido({ idioma: 'klingon' }));
ok('quantidade zero, negativa, quebrada ou enorme: 400', await invalido({ quantidade: 0 }) && await invalido({ quantidade: -1 }) && await invalido({ quantidade: 1.5 }) && await invalido({ quantidade: 10000 }));
ok('preço negativo, texto ou absurdo: 400', await invalido({ precoPagoBrl: -1 }) && await invalido({ precoPagoBrl: 'abc' }) && await invalido({ valorAtualBrl: 1e9 }));
ok('data inválida, inexistente ou no futuro: 400', await invalido({ compradoEm: '10/05/2026' }) && await invalido({ compradoEm: '2026-02-31' }) && await invalido({ compradoEm: '2999-01-01' }));
ok('coleção e observação grandes demais: 400', await invalido({ colecao: 'x'.repeat(81) }) && await invalido({ observacao: 'x'.repeat(301) }));
ok('os 400 não gravaram nada', db.prepare('SELECT COUNT(*) AS n FROM lacrado WHERE usuario_id = ?').get(idAna).n === 2);

// Lista e totais.
const lista = await ana.get('/lacrados');
ok('a lista traz os dois, do mais novo para o mais antigo', lista.j.itens.length === 2 && lista.j.itens[0].nome === 'Booster solto');
ok('os totais saem do servidor: investido 2 × 399,90 = 799,80; valor 2 × 450 = 900; diferença 100,20',
  lista.j.resumo.investidoBrl === 799.8 && lista.j.resumo.valorAtualBrl === 900 && lista.j.resumo.diferencaBrl === 100.2, JSON.stringify(lista.j.resumo));
ok('o booster sem valores é contado à parte, não vira zero escondido', lista.j.resumo.semPrecoPago === 1 && lista.j.resumo.semValorAtual === 1);

// Cada um vê só o seu.
ok('a Bia não vê os lacrados da Ana', (await bia.get('/lacrados')).j.itens.length === 0);
ok('a Bia não consegue mudar nem apagar o da Ana (404)', (await bia.patch(`/lacrados/${id}`, { nome: 'meu', tipo: 'etb' })).s === 404 && (await bia.del(`/lacrados/${id}`)).s === 404);
ok('id estranho é 404', (await ana.patch('/lacrados/abc', { nome: 'x', tipo: 'etb' })).s === 404 && (await ana.del('/lacrados/99999')).s === 404);

// Editar e apagar.
const editado = await ana.patch(`/lacrados/${id}`, { nome: 'ETB Obsidian', tipo: 'etb', quantidade: 3, precoPagoBrl: 399.9, valorAtualBrl: 480 });
ok('editar troca os campos (e os que não vieram ficam vazios: a tela manda o registro inteiro)', editado.s === 200 && editado.j.item.quantidade === 3 && editado.j.item.valorAtualBrl === 480 && editado.j.item.colecao === null);
ok('editar com dado inválido não muda nada (400)', (await ana.patch(`/lacrados/${id}`, { nome: 'ETB', tipo: 'etb', quantidade: 0 })).s === 400 && (await ana.get('/lacrados')).j.itens.find((i) => i.id === id).quantidade === 3);

// Quem cancela não perde: vê, mas não muda.
cancelar(idAna, 'teste', 'humano', { imediato: true });
const cancelada = await ana.get('/lacrados');
ok('quem deixou de assinar continua vendo o que registrou', cancelada.s === 200 && cancelada.j.itens.length === 2 && cancelada.j.podeEditar === false);
ok('mas não cadastra, não edita e não apaga (403)',
  (await ana.post('/lacrados', { nome: 'Novo', tipo: 'etb' })).s === 403
  && (await ana.patch(`/lacrados/${id}`, { nome: 'Outro', tipo: 'etb' })).s === 403
  && (await ana.del(`/lacrados/${id}`)).s === 403);
ok('nada mudou nesse meio tempo', (await ana.get('/lacrados')).j.itens.length === 2);
ativar(idAna, { dias: 30 });

ok('apagar', (await ana.del(`/lacrados/${id}`)).s === 200 && (await ana.get('/lacrados')).j.itens.length === 1);

// Limite por pessoa.
for (let i = repo.contar(idAna); i < repo.LIMITE_POR_USUARIO; i += 1) {
  repo.criar(idAna, { nome: `n${i}`, tipo: 'booster', colecao: null, idioma: 'pt', quantidade: 1, precoPagoBrl: null, valorAtualBrl: null, compradoEm: null, observacao: null });
}
ok('no limite de produtos por pessoa, o próximo é recusado', (await ana.post('/lacrados', { nome: 'Mais um', tipo: 'etb' })).s === 400);

// Conta apagada leva os lacrados junto (LGPD).
db.prepare('DELETE FROM usuarios WHERE id = ?').run(idBia);
ok('apagar a conta apaga também os lacrados dela', db.prepare('SELECT COUNT(*) AS n FROM lacrado WHERE usuario_id = ?').get(idBia).n === 0);

servidor.close();
db.close();
try {
  fs.rmSync(pastaTemp, { recursive: true, force: true });
} catch {
  // pasta fica para trás em %TEMP% — sem impacto no resultado do teste.
}

console.log(falhas ? `\n${falhas} falha(s)\n` : '\nOK — tudo passou\n');
process.exit(falhas > 0 ? 1 : 0);
