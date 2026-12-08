import { db, agora } from '../db/index.js';

/** O repositório do painel do mercado: a única parte que fala com o banco. */

export function salvar({ id, nome, colecao, numero, raridade, imagem, precoUsd, tcgAtualizadoEm, media1, media7, media30, cmAtualizadoEm }) {
  db.prepare(`
    INSERT INTO mercado_carta (id, nome, colecao, numero, raridade, imagem, preco_usd, tcg_atualizado_em,
                               cm_media1_eur, cm_media7_eur, cm_media30_eur, cm_atualizado_em, consultado_em)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      nome = excluded.nome, colecao = excluded.colecao, numero = excluded.numero, raridade = excluded.raridade,
      imagem = excluded.imagem, preco_usd = excluded.preco_usd, tcg_atualizado_em = excluded.tcg_atualizado_em,
      cm_media1_eur = excluded.cm_media1_eur, cm_media7_eur = excluded.cm_media7_eur, cm_media30_eur = excluded.cm_media30_eur,
      cm_atualizado_em = excluded.cm_atualizado_em, consultado_em = excluded.consultado_em
  `).run(
    id, nome, colecao ?? null, numero ?? null, raridade ?? null, imagem ?? null, precoUsd ?? null,
    tcgAtualizadoEm ?? null, media1 ?? null, media7 ?? null, media30 ?? null, cmAtualizadoEm ?? null, agora(),
  );
  // Um preço por carta por dia: é o que permite comparar "hoje" com "30 dias atrás" (a fonte só entrega médias de até 30 dias).
  if (typeof precoUsd === 'number' && precoUsd > 0) {
    db.prepare("INSERT INTO mercado_historico (id, data, preco_usd) VALUES (?, date('now'), ?) ON CONFLICT(id, data) DO UPDATE SET preco_usd = excluded.preco_usd")
      .run(id, precoUsd);
  }
}

/** O histórico diário das cartas acompanhadas (dos últimos `dias` dias), agrupado por carta: Map id → [{ data, preco_usd }] em ordem. */
export function historicoPorCarta(dias = 45) {
  const mapa = new Map();
  const linhas = db.prepare("SELECT id, data, preco_usd FROM mercado_historico WHERE data >= date('now', ?) ORDER BY id, data")
    .all(`-${Number(dias)} days`);
  for (const l of linhas) {
    if (!mapa.has(l.id)) mapa.set(l.id, []);
    mapa.get(l.id).push({ data: l.data, preco_usd: l.preco_usd });
  }
  return mapa;
}

/** Quantos dias de histórico o painel já tem (do primeiro registro até hoje): é o que diz se o período de 30 dias já é confiável. */
export function diasDeHistorico() {
  const r = db.prepare("SELECT CAST(julianday('now') - julianday(MIN(data)) AS INTEGER) AS dias FROM mercado_historico").get();
  return r.dias ?? 0;
}

/** Apaga o histórico mais velho que o necessário (a tabela cresce um registro por carta por dia). */
export function limparHistorico(dias = 120) {
  db.prepare("DELETE FROM mercado_historico WHERE data < date('now', ?)").run(`-${Number(dias)} days`);
}

/**
 * Dos ids que queremos acompanhar, os que precisam de uma consulta nova: os que nunca foram buscados primeiro, depois
 * os mais antigos, e só os consultados há mais de `horas`. É isso que torna o job retomável (reiniciar o servidor no
 * meio não refaz o que já foi feito).
 */
export function idsParaAtualizar(ids, { horas = 20, limite = 2500 } = {}) {
  const consultados = new Map(
    db.prepare('SELECT id, consultado_em FROM mercado_carta').all().map((l) => [l.id, l.consultado_em]),
  );
  const corte = new Date(Date.now() - horas * 3_600_000).toISOString().replace('T', ' ').slice(0, 19);
  return ids
    .filter((id) => !consultados.has(id) || consultados.get(id) < corte)
    .sort((a, b) => (consultados.get(a) ?? '').localeCompare(consultados.get(b) ?? ''))
    .slice(0, limite);
}

export function todas() {
  return db.prepare('SELECT * FROM mercado_carta').all();
}

/** Última vez que alguma carta foi consultada (para o painel dizer "atualizado em"). */
export function ultimaConsulta() {
  return db.prepare('SELECT MAX(consultado_em) AS t FROM mercado_carta').get().t ?? null;
}

/** Tira do painel as cartas que saíram da lista de acompanhadas (ex.: a raridade foi corrigida na fonte). */
export function removerForaDaLista(ids) {
  const manter = new Set(ids);
  const apagar = db.prepare('SELECT id FROM mercado_carta').all().map((l) => l.id).filter((id) => !manter.has(id));
  const del = db.prepare('DELETE FROM mercado_carta WHERE id = ?');
  for (const id of apagar) del.run(id);
  return apagar.length;
}

/**
 * As cartas que mais gente do ValtaTCG cadastrou nos últimos dias. É um dado NOSSO e só aparece agregado: conta de
 * pessoas diferentes, e só entra a carta com `minimoDePessoas` ou mais (uma carta com 1 pessoa mostraria o que ela faz).
 */
export function maisAdicionadas({ dias = 7, minimoDePessoas = 2, limite = 6 } = {}) {
  return db.prepare(`
    SELECT cc.id, cc.nome, cc.set_nome AS colecao, cc.numero, cc.raridade, cc.imagem_pequena AS imagem,
           cc.preco_mercado_usd AS preco_usd, COUNT(DISTINCT ci.usuario_id) AS pessoas
    FROM colecao_item ci
    JOIN carta_cache cc ON cc.id = ci.carta_id
    WHERE ci.criado_em >= datetime('now', ?)
    GROUP BY ci.carta_id
    HAVING COUNT(DISTINCT ci.usuario_id) >= ?
    ORDER BY pessoas DESC, cc.nome
    LIMIT ?
  `).all(`-${Number(dias)} days`, Number(minimoDePessoas), Number(limite));
}
