import { db, agora, emTransacao } from '../db/index.js';

/*
  Fichários personalizados: o cadastro de cada um (de quem é, nome, regra) e as contas de "quantas eu tenho".
  Como colecoes.repo.js, este é o único lugar que fala com o banco nesse assunto.
*/

/** Quantos fichários personalizados uma pessoa pode ter: freio contra abuso, bem acima do uso real. */
export const LIMITE_POR_USUARIO = 100;

export function contar(usuarioId) {
  return db.prepare('SELECT COUNT(*) AS n FROM fichario_pessoal WHERE usuario_id = ?').get(Number(usuarioId)).n;
}

export function criarDePokemon(usuarioId, { nome, pokedex }) {
  const r = db.prepare("INSERT INTO fichario_pessoal (usuario_id, nome, tipo, pokedex) VALUES (?, ?, 'pokemon', ?)")
    .run(Number(usuarioId), nome, Number(pokedex));
  return obter(Number(r.lastInsertRowid), usuarioId);
}

/** Nome do fichário geral que toda conta ganha sozinha: é para onde vai toda carta que a pessoa não separa em outro. */
export const NOME_DO_PRINCIPAL = 'Minha coleção';

/** O fichário geral principal: o mais antigo dos gerais da pessoa. Não pode ser apagado; é o destino padrão das cartas. */
export function obterPrincipal(usuarioId) {
  return db.prepare("SELECT * FROM fichario_pessoal WHERE usuario_id = ? AND tipo = 'geral' ORDER BY id LIMIT 1").get(Number(usuarioId)) ?? null;
}

/**
 * Garante que a conta tem o fichário principal e que toda carta dela está em algum fichário geral (as de antes desta regra
 * ficavam soltas, com fichario_id nulo, e passam para o principal). Barato e seguro de chamar a cada pedido: só escreve
 * quando falta algo, e tudo é síncrono (nenhum outro pedido entra no meio, então não nascem dois principais).
 */
export function garantirPrincipal(usuarioId) {
  let principal = obterPrincipal(usuarioId);
  if (!principal) principal = criarGeral(usuarioId, { nome: NOME_DO_PRINCIPAL });
  db.prepare('UPDATE colecao_item SET fichario_id = ? WHERE usuario_id = ? AND fichario_id IS NULL').run(principal.id, Number(usuarioId));
  return principal;
}

export function criarGeral(usuarioId, { nome }) {
  const r = db.prepare("INSERT INTO fichario_pessoal (usuario_id, nome, tipo) VALUES (?, ?, 'geral')").run(Number(usuarioId), nome);
  return obter(Number(r.lastInsertRowid), usuarioId);
}

export function criarDeSet(usuarioId, { nome, setId }) {
  const r = db.prepare("INSERT INTO fichario_pessoal (usuario_id, nome, tipo, set_id) VALUES (?, ?, 'set', ?)").run(Number(usuarioId), nome, setId);
  return obter(Number(r.lastInsertRowid), usuarioId);
}

/** O fichário que a pessoa já tem para esta coleção (cada coleção entra uma vez só). */
export function obterDeSet(usuarioId, setId) {
  return db.prepare("SELECT * FROM fichario_pessoal WHERE usuario_id = ? AND tipo = 'set' AND set_id = ?").get(Number(usuarioId), setId) ?? null;
}

/** Só devolve se o fichário é da pessoa: um id de outra conta é "não encontrado", como se não existisse. */
export function obter(id, usuarioId) {
  return db.prepare('SELECT * FROM fichario_pessoal WHERE id = ? AND usuario_id = ?').get(Number(id), Number(usuarioId)) ?? null;
}

export function apagar(id, usuarioId) {
  // As cartas que estavam nele voltam para o principal (nunca ficam sem fichário). Quem chama não apaga o próprio principal.
  return emTransacao(() => {
    const principal = obterPrincipal(usuarioId);
    db.prepare('UPDATE colecao_item SET fichario_id = ? WHERE fichario_id = ? AND usuario_id = ?').run(principal?.id ?? null, Number(id), Number(usuarioId));
    return db.prepare('DELETE FROM fichario_pessoal WHERE id = ? AND usuario_id = ?').run(Number(id), Number(usuarioId)).changes > 0;
  });
}

export function renomear(id, usuarioId, nome) {
  return db.prepare('UPDATE fichario_pessoal SET nome = ? WHERE id = ? AND usuario_id = ?').run(nome, Number(id), Number(usuarioId)).changes > 0;
}

/**
 * Os fichários da pessoa, do mais novo para o mais antigo. Cada um com quantas cartas diferentes ela tem:
 *  pokemon  de quantas existem do Pokémon
 *  set      de quantas a coleção tem (total oficial)
 *  geral    sem total: é livre, o app não sabe o que "falta" (total nulo)
 */
export function listarComProgresso(usuarioId) {
  return db.prepare(`
    SELECT fp.id, fp.nome, fp.tipo, fp.pokedex, fp.set_id AS setId, fp.criado_em AS criadoEm,
           CASE fp.tipo
             WHEN 'pokemon' THEN (SELECT COUNT(*) FROM pokemon_carta pc WHERE pc.pokedex = fp.pokedex)
             WHEN 'set' THEN (SELECT cs.total FROM colecao_set cs WHERE cs.id = fp.set_id)
             ELSE NULL END AS total,
           CASE fp.tipo
             WHEN 'pokemon' THEN (SELECT COUNT(DISTINCT ci.carta_id) FROM colecao_item ci
                JOIN pokemon_carta pc ON pc.carta_id = ci.carta_id AND pc.pokedex = fp.pokedex
                WHERE ci.usuario_id = fp.usuario_id)
             WHEN 'set' THEN (SELECT COUNT(DISTINCT ci.carta_id) FROM colecao_item ci
                JOIN carta_cache cc ON cc.id = ci.carta_id AND cc.set_id = fp.set_id
                WHERE ci.usuario_id = fp.usuario_id)
             ELSE (SELECT COUNT(DISTINCT ci.carta_id) FROM colecao_item ci WHERE ci.fichario_id = fp.id)
           END AS tenho,
           CASE fp.tipo
             WHEN 'pokemon' THEN EXISTS (SELECT 1 FROM pokemon_cartas_sync s WHERE s.pokedex = fp.pokedex)
             ELSE 1 END AS baixado
    FROM fichario_pessoal fp
    WHERE fp.usuario_id = ?
    ORDER BY fp.id DESC
  `).all(Number(usuarioId));
}

/** Os itens guardados num fichário geral, com a carta de cada um. */
export function itensDoFichario(usuarioId, ficharioId) {
  return db.prepare(`
    SELECT ci.id, ci.carta_id, ci.quantidade, ci.preco_pago_brl, ci.preco_pago_usd
    FROM colecao_item ci
    WHERE ci.usuario_id = ? AND ci.fichario_id = ?
  `).all(Number(usuarioId), Number(ficharioId));
}

export function cartasDoFichario(usuarioId, ficharioId) {
  return db.prepare(`
    SELECT DISTINCT cc.id, cc.nome, cc.numero, cc.raridade, cc.imagem_pequena, cc.preco_mercado_usd, cc.precos_variantes,
           cc.set_id, cc.set_nome
    FROM colecao_item ci
    JOIN carta_cache cc ON cc.id = ci.carta_id
    WHERE ci.usuario_id = ? AND ci.fichario_id = ?
  `).all(Number(usuarioId), Number(ficharioId));
}

/** Os fichários gerais da pessoa (os que aceitam cartas guardadas à mão), para o campo "Guardar em". */
export function listarGerais(usuarioId) {
  return db.prepare("SELECT id, nome FROM fichario_pessoal WHERE usuario_id = ? AND tipo = 'geral' ORDER BY nome COLLATE NOCASE").all(Number(usuarioId));
}

/** As cartas de um Pokémon já no cache, com a data da coleção de cada uma (para ordenar da mais nova para a mais antiga). */
export function cartasDoPokemon(pokedex) {
  return db.prepare(`
    SELECT cc.id, cc.nome, cc.numero, cc.raridade, cc.imagem_pequena, cc.preco_mercado_usd, cc.precos_variantes,
           cc.set_id, cc.set_nome, cs.lancamento
    FROM pokemon_carta pc
    JOIN carta_cache cc ON cc.id = pc.carta_id
    LEFT JOIN colecao_set cs ON cs.id = cc.set_id
    WHERE pc.pokedex = ?
  `).all(Number(pokedex));
}

/** Os itens da pessoa que são cartas deste Pokémon. */
export function itensDoUsuarioNoPokemon(usuarioId, pokedex) {
  return db.prepare(`
    SELECT ci.id, ci.carta_id, ci.quantidade, ci.preco_pago_brl, ci.preco_pago_usd
    FROM colecao_item ci
    JOIN pokemon_carta pc ON pc.carta_id = ci.carta_id
    WHERE ci.usuario_id = ? AND pc.pokedex = ?
  `).all(Number(usuarioId), Number(pokedex));
}

export function situacaoDasCartas(pokedex) {
  return db.prepare('SELECT sync_em AS syncEm FROM pokemon_cartas_sync WHERE pokedex = ?').get(Number(pokedex)) ?? null;
}

/** Grava o vínculo Pokémon → cartas e marca o momento. Quem chama abre a transação (junto com a gravação das cartas no cache). */
export function gravarCartasDoPokemon(pokedex, idsDasCartas) {
  for (const id of idsDasCartas) {
    db.prepare('INSERT OR IGNORE INTO pokemon_carta (pokedex, carta_id) VALUES (?, ?)').run(Number(pokedex), id);
  }
  db.prepare('INSERT INTO pokemon_cartas_sync (pokedex, sync_em) VALUES (?, ?) ON CONFLICT(pokedex) DO UPDATE SET sync_em = excluded.sync_em').run(Number(pokedex), agora());
}

/* ---- A lista de Pokémon (para escolher pelo nome) ---- */

export function situacaoDasEspecies() {
  const l = db.prepare('SELECT COUNT(*) AS n FROM pokemon_especie').get();
  const sync = db.prepare('SELECT sync_em AS syncEm FROM pokemon_especie_sync WHERE id = 1').get();
  return { quantidade: l.n, syncEm: sync?.syncEm ?? null };
}

export function gravarEspecies(especies) {
  emTransacao(() => {
    for (const e of especies) {
      db.prepare(`
        INSERT INTO pokemon_especie (pokedex, nome) VALUES (?, ?)
        ON CONFLICT(pokedex) DO UPDATE SET nome = excluded.nome
      `).run(e.pokedex, e.nome);
    }
    db.prepare(`
      INSERT INTO pokemon_especie_sync (id, sync_em) VALUES (1, ?)
      ON CONFLICT(id) DO UPDATE SET sync_em = excluded.sync_em
    `).run(agora());
  });
}

export function obterEspecie(pokedex) {
  return db.prepare('SELECT pokedex, nome FROM pokemon_especie WHERE pokedex = ?').get(Number(pokedex)) ?? null;
}

/** Todas as espécies, na ordem da Pokédex; o filtro por nome (sem acento) é feito em JS por quem chama. */
export function listarEspecies() {
  return db.prepare('SELECT pokedex, nome FROM pokemon_especie ORDER BY pokedex').all();
}
