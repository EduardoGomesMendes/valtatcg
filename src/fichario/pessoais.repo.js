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

/** Só devolve se o fichário é da pessoa: um id de outra conta é "não encontrado", como se não existisse. */
export function obter(id, usuarioId) {
  return db.prepare('SELECT * FROM fichario_pessoal WHERE id = ? AND usuario_id = ?').get(Number(id), Number(usuarioId)) ?? null;
}

export function apagar(id, usuarioId) {
  return db.prepare('DELETE FROM fichario_pessoal WHERE id = ? AND usuario_id = ?').run(Number(id), Number(usuarioId)).changes > 0;
}

export function renomear(id, usuarioId, nome) {
  return db.prepare('UPDATE fichario_pessoal SET nome = ? WHERE id = ? AND usuario_id = ?').run(nome, Number(id), Number(usuarioId)).changes > 0;
}

/** Os fichários da pessoa, do mais novo para o mais antigo, cada um com quantas cartas diferentes ela tem e quantas existem. */
export function listarComProgresso(usuarioId) {
  return db.prepare(`
    SELECT fp.id, fp.nome, fp.tipo, fp.pokedex, fp.criado_em AS criadoEm,
           (SELECT COUNT(*) FROM pokemon_carta pc WHERE pc.pokedex = fp.pokedex) AS total,
           (SELECT COUNT(DISTINCT ci.carta_id) FROM colecao_item ci
              JOIN pokemon_carta pc ON pc.carta_id = ci.carta_id AND pc.pokedex = fp.pokedex
              WHERE ci.usuario_id = fp.usuario_id) AS tenho,
           EXISTS (SELECT 1 FROM pokemon_cartas_sync s WHERE s.pokedex = fp.pokedex) AS baixado
    FROM fichario_pessoal fp
    WHERE fp.usuario_id = ?
    ORDER BY fp.id DESC
  `).all(Number(usuarioId));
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
