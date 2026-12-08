import { db } from '../db/index.js';

/*
  Produtos lacrados: o registro de cada um e as contas (quanto investiu, quanto vale hoje).
  É o único lugar que fala com o banco nesse assunto. Todos os valores são por unidade e em reais: a pessoa compra e
  vende lacrado no Brasil, e não há fonte gratuita de preço de lacrado para o app consultar sozinho.
*/

export const TIPOS = {
  booster: 'Booster (pacote)',
  display: 'Display (caixa de boosters)',
  etb: 'Elite Trainer Box',
  bundle: 'Booster Bundle',
  lata: 'Lata (tin)',
  box: 'Box / coleção especial',
  deck: 'Deck pronto',
  outro: 'Outro',
};

export const IDIOMAS = { pt: 'Português', en: 'Inglês', jp: 'Japonês', es: 'Espanhol', outro: 'Outro' };

/** Freio contra abuso, bem acima do uso real. */
export const LIMITE_POR_USUARIO = 500;

export function contar(usuarioId) {
  return db.prepare('SELECT COUNT(*) AS n FROM lacrado WHERE usuario_id = ?').get(Number(usuarioId)).n;
}

const COLUNAS = 'id, nome, tipo, colecao, idioma, quantidade, preco_pago_brl AS precoPagoBrl, valor_atual_brl AS valorAtualBrl, comprado_em AS compradoEm, observacao, criado_em AS criadoEm';

export function listar(usuarioId) {
  return db.prepare(`SELECT ${COLUNAS} FROM lacrado WHERE usuario_id = ? ORDER BY id DESC`).all(Number(usuarioId));
}

/** Só devolve se o registro é da pessoa: o de outra conta é "não encontrado", como se não existisse. */
export function obter(id, usuarioId) {
  return db.prepare(`SELECT ${COLUNAS} FROM lacrado WHERE id = ? AND usuario_id = ?`).get(Number(id), Number(usuarioId)) ?? null;
}

export function criar(usuarioId, d) {
  const r = db.prepare(`
    INSERT INTO lacrado (usuario_id, nome, tipo, colecao, idioma, quantidade, preco_pago_brl, valor_atual_brl, comprado_em, observacao)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(Number(usuarioId), d.nome, d.tipo, d.colecao, d.idioma, d.quantidade, d.precoPagoBrl, d.valorAtualBrl, d.compradoEm, d.observacao);
  return obter(Number(r.lastInsertRowid), usuarioId);
}

/** Troca todos os campos pelos validados (a tela manda o registro inteiro). */
export function atualizar(id, usuarioId, d) {
  const r = db.prepare(`
    UPDATE lacrado SET nome = ?, tipo = ?, colecao = ?, idioma = ?, quantidade = ?, preco_pago_brl = ?, valor_atual_brl = ?, comprado_em = ?, observacao = ?
    WHERE id = ? AND usuario_id = ?
  `).run(d.nome, d.tipo, d.colecao, d.idioma, d.quantidade, d.precoPagoBrl, d.valorAtualBrl, d.compradoEm, d.observacao, Number(id), Number(usuarioId));
  return r.changes > 0 ? obter(id, usuarioId) : null;
}

export function apagar(id, usuarioId) {
  return db.prepare('DELETE FROM lacrado WHERE id = ? AND usuario_id = ?').run(Number(id), Number(usuarioId)).changes > 0;
}

/**
 * Os totais (em reais), sem banco: o investido soma preço pago × quantidade dos que têm preço pago; o valor atual soma
 * valor × quantidade dos que têm valor informado. Os que não têm um dos dois ficam de fora DAQUELA conta e são contados à
 * parte: somar zero escondido faria o resultado parecer prejuízo ou lucro que não existe.
 * A diferença só compara o que tem os dois números (maçã com maçã).
 */
export function resumir(itens) {
  const r = {
    itens: itens.length,
    unidades: 0,
    investidoBrl: 0,
    semPrecoPago: 0,
    valorAtualBrl: 0,
    semValorAtual: 0,
    // Só dos registros que têm os dois números: é a base da diferença.
    investidoComparavelBrl: 0,
    valorComparavelBrl: 0,
  };
  for (const i of itens) {
    r.unidades += i.quantidade;
    const pago = i.precoPagoBrl;
    const atual = i.valorAtualBrl;
    if (pago === null || pago === undefined) r.semPrecoPago += 1; else r.investidoBrl += pago * i.quantidade;
    if (atual === null || atual === undefined) r.semValorAtual += 1; else r.valorAtualBrl += atual * i.quantidade;
    if (pago !== null && pago !== undefined && atual !== null && atual !== undefined) {
      r.investidoComparavelBrl += pago * i.quantidade;
      r.valorComparavelBrl += atual * i.quantidade;
    }
  }
  r.diferencaBrl = r.valorComparavelBrl - r.investidoComparavelBrl;
  // Centavos: somar muitos decimais binários deixa sobras como 0,30000000000000004.
  for (const chave of ['investidoBrl', 'valorAtualBrl', 'investidoComparavelBrl', 'valorComparavelBrl', 'diferencaBrl']) r[chave] = Math.round(r[chave] * 100) / 100;
  return r;
}
