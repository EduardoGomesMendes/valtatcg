import { Router } from 'express';
import * as repo from '../../fichario/colecoes.repo.js';
import { garantirColecoes, garantirCartas, garantirCartasDoPokemon } from '../../fichario/sincronia.js';
import { montarFichario, precoPadraoDaCarta, compararNumeros } from '../../fichario/fichario.js';
import * as pessoais from '../../fichario/pessoais.repo.js';
import { garantirEspecies, buscarEspecies } from '../../fichario/especies.js';
import { estadoDoUsuario } from '../../assinaturas/assinaturas.repo.js';
import * as colecaoRepo from '../../portfolio/colecao.repo.js';
import { criarLog } from '../../logger.js';

const log = criarLog('fichario');

const MENSAGEM_INSTAVEL = 'A lista de coleções está instável agora. Tente de novo em instantes.';
const MENSAGEM_POKEMON = 'A lista de Pokémon está instável agora. Tente de novo em instantes.';

/*
  Fichário: o "o que me falta" de cada coleção. Só leitura: marcar uma carta como "tenho" é cadastrá-la na coleção
  (POST /colecao), então o limite do plano grátis e todas as validações continuam num lugar só.
*/

/**
 * Cada coleção com os números em dinheiro. O valor do que a pessoa tem sai sempre; o custo da coleção e o que falta
 * só saem das coleções já baixadas (nas outras seria uma soma parcial), e vão como null até a pessoa abri-las.
 */
function comTotais(usuarioId) {
  const lista = repo.listarComProgresso(usuarioId);
  const custoPorColecao = new Map();
  for (const carta of repo.cartasDasColecoesBaixadas()) {
    const total = custoPorColecao.get(carta.set_id) ?? { custo: 0, semPreco: 0 };
    const preco = precoPadraoDaCarta(carta);
    if (preco === null) total.semPreco += 1; else total.custo += preco;
    custoPorColecao.set(carta.set_id, total);
  }
  const valorPorColecao = new Map();
  for (const item of colecaoRepo.listar(usuarioId)) {
    const unitario = item.preco_estimado_usd ?? item.preco_mercado_usd;
    if (unitario === null || unitario === undefined) continue;
    valorPorColecao.set(item.set_id, (valorPorColecao.get(item.set_id) ?? 0) + unitario * item.quantidade);
  }
  return lista.map((c) => {
    const baixada = custoPorColecao.get(c.id);
    const valorQueTenhoUsd = valorPorColecao.get(c.id) ?? 0;
    return {
      ...c,
      valorQueTenhoUsd,
      custoTotalUsd: baixada ? baixada.custo : null,
      semPrecoTotal: baixada ? baixada.semPreco : null,
    };
  });
}

/** O valor (US$) do que a pessoa tem de cada carta dos itens dados: a variante e o estado que ela informou (a conta da tela Coleção). */
function valoresDoQueTem(usuarioId, itens) {
  const donas = new Set(itens.map((i) => i.carta_id));
  const valores = {};
  if (!donas.size) return valores;
  for (const item of colecaoRepo.listar(usuarioId)) {
    if (!donas.has(item.carta_id)) continue;
    const unitario = item.preco_estimado_usd ?? item.preco_mercado_usd;
    if (unitario !== null && unitario !== undefined) valores[item.carta_id] = (valores[item.carta_id] ?? 0) + unitario * item.quantidade;
  }
  return valores;
}

/** Criar, renomear e apagar fichários personalizados é de assinante (o administrador também pode). Ver o que já criou, não. */
const podeCriarPessoais = (req) => req.usuario.admin || !estadoDoUsuario(req.usuario.id).gratis;
const RECUSA_SO_ASSINANTE = { erro: 'Fichários personalizados são para assinantes.', soAssinante: true };

const idNumerico = (valor) => /^\d{1,12}$/.test(String(valor));

/** Nome do fichário: texto de 1 a 60 caracteres, ou null se não veio, ou false se veio mas não serve. */
function nomeValido(valor) {
  if (valor === undefined || valor === null || valor === '') return null;
  const nome = String(valor).replace(/\s+/g, ' ').trim();
  return nome.length >= 1 && nome.length <= 60 ? nome : false;
}

export function rotasFichario() {
  const rotas = Router();

  /** Todas as coleções, cada uma com quantas cartas diferentes a pessoa tem dela. */
  rotas.get('/fichario/colecoes', async (req, res) => {
    try {
      await garantirColecoes();
    } catch (erro) {
      log.warn(`lista de coleções indisponível: ${erro.message}`);
      return res.status(502).json({ erro: MENSAGEM_INSTAVEL });
    }
    res.json({ colecoes: comTotais(req.usuario.id) });
  });

  /** Uma coleção: cada carta dela com "tenho / falta", e os totais (quantas faltam, quanto custa completar). */
  rotas.get('/fichario/colecoes/:id', async (req, res) => {
    const id = String(req.params.id);
    // O id entra numa consulta da API externa: só o formato dos ids da pokemontcg.io passa.
    if (!/^[A-Za-z0-9.-]{1,40}$/.test(id)) return res.status(400).json({ erro: 'coleção inválida' });

    try {
      await garantirColecoes();
    } catch (erro) {
      log.warn(`lista de coleções indisponível: ${erro.message}`);
      return res.status(502).json({ erro: MENSAGEM_INSTAVEL });
    }
    // Só coleções que existem na lista oficial: ninguém dispara busca na API externa com um id inventado.
    if (!repo.obterColecao(id)) return res.status(404).json({ erro: 'coleção não encontrada' });

    try {
      await garantirCartas(id);
    } catch (erro) {
      log.warn(`cartas da coleção ${id} indisponíveis: ${erro.message}`);
      return res.status(502).json({ erro: 'Não consegui carregar as cartas desta coleção agora. Tente de novo em instantes.' });
    }

    const colecao = repo.obterColecao(id);
    const itens = repo.itensDoUsuarioNaColecao(req.usuario.id, id);
    res.json(montarFichario({ colecao, cartas: repo.cartasDaColecao(id), itens, valores: valoresDoQueTem(req.usuario.id, itens) }));
  });

  /* ---- Fichários personalizados (criar, renomear e apagar: só assinantes; ver o que já tem: todos) ---- */

  /** Procura Pokémon pelo nome (ou número da Pokédex) para a pessoa escolher ao criar um fichário. */
  rotas.get('/fichario/pokemon', async (req, res) => {
    const texto = String(req.query.q ?? '').slice(0, 40);
    try {
      await garantirEspecies();
    } catch (erro) {
      log.warn(`lista de Pokémon indisponível: ${erro.message}`);
      return res.status(502).json({ erro: MENSAGEM_POKEMON });
    }
    res.json({ pokemon: buscarEspecies(texto) });
  });

  /** Os fichários da pessoa, e se ela pode criar novos (assinante ou administrador). */
  rotas.get('/fichario/pessoais', (req, res) => {
    res.json({ fichariosPessoais: pessoais.listarComProgresso(req.usuario.id), podeCriar: podeCriarPessoais(req) });
  });

  /** Cria o fichário de um Pokémon: { pokedex } escolhido na lista; o nome é opcional (o padrão é o do Pokémon). */
  rotas.post('/fichario/pessoais', async (req, res) => {
    if (!podeCriarPessoais(req)) return res.status(403).json(RECUSA_SO_ASSINANTE);
    const pokedex = Number(req.body?.pokedex);
    if (!Number.isInteger(pokedex) || pokedex < 1 || pokedex > 5000) return res.status(400).json({ erro: 'escolha um Pokémon da lista' });
    const nomeInformado = nomeValido(req.body?.nome);
    if (nomeInformado === false) return res.status(400).json({ erro: 'o nome pode ter até 60 letras' });
    if (pessoais.contar(req.usuario.id) >= pessoais.LIMITE_POR_USUARIO) {
      return res.status(400).json({ erro: `você chegou ao limite de ${pessoais.LIMITE_POR_USUARIO} fichários` });
    }

    try {
      await garantirEspecies();
    } catch (erro) {
      log.warn(`lista de Pokémon indisponível: ${erro.message}`);
      return res.status(502).json({ erro: MENSAGEM_POKEMON });
    }
    // Só Pokémon da lista oficial: o número vai para uma consulta externa, e ninguém dispara busca com um número inventado.
    const especie = pessoais.obterEspecie(pokedex);
    if (!especie) return res.status(400).json({ erro: 'escolha um Pokémon da lista' });

    const fichario = pessoais.criarDePokemon(req.usuario.id, { nome: nomeInformado ?? especie.nome, pokedex });
    res.status(201).json({ fichario });
  });

  /** Um fichário personalizado: as cartas do Pokémon, com "tenho / falta" e os totais, no mesmo formato das coleções. */
  rotas.get('/fichario/pessoais/:id', async (req, res) => {
    const f = idNumerico(req.params.id) ? pessoais.obter(req.params.id, req.usuario.id) : null;
    if (!f) return res.status(404).json({ erro: 'fichário não encontrado' });

    try {
      await garantirCartasDoPokemon(f.pokedex);
    } catch (erro) {
      log.warn(`cartas do Pokémon ${f.pokedex} indisponíveis: ${erro.message}`);
      return res.status(502).json({ erro: 'Não consegui carregar as cartas deste Pokémon agora. Tente de novo em instantes.' });
    }

    // A data de lançamento de cada coleção vem da lista de coleções; se ela não puder ser atualizada agora, a ordem
    // cai para o id da coleção em vez de impedir a tela de abrir.
    await garantirColecoes().catch((erro) => log.warn(`lista de coleções indisponível para ordenar: ${erro.message}`));

    // Da coleção mais nova para a mais antiga; dentro de cada uma, pelo número.
    const cartas = pessoais.cartasDoPokemon(f.pokedex).sort((a, b) => (
      String(b.lancamento ?? '').localeCompare(String(a.lancamento ?? ''))
      || String(a.set_id).localeCompare(String(b.set_id))
      || compararNumeros(a.numero, b.numero)
    ));
    const itens = pessoais.itensDoUsuarioNoPokemon(req.usuario.id, f.pokedex);
    const colecao = { id: String(f.id), nome: f.nome, serie: 'Fichário personalizado', total_impresso: 0, lancamento: null, logo: null, simbolo: null };
    res.json({
      ...montarFichario({ colecao, cartas, itens, valores: valoresDoQueTem(req.usuario.id, itens), ordenar: false }),
      pessoal: { id: f.id, tipo: f.tipo, pokedex: f.pokedex },
    });
  });

  rotas.patch('/fichario/pessoais/:id', (req, res) => {
    if (!podeCriarPessoais(req)) return res.status(403).json(RECUSA_SO_ASSINANTE);
    const nome = nomeValido(req.body?.nome);
    if (!nome) return res.status(400).json({ erro: 'dê um nome de até 60 letras' });
    if (!idNumerico(req.params.id) || !pessoais.renomear(req.params.id, req.usuario.id, nome)) {
      return res.status(404).json({ erro: 'fichário não encontrado' });
    }
    res.json({ ok: true });
  });

  /** Apagar o fichário não apaga nenhuma carta da coleção: ele é só um jeito de olhar para elas. */
  rotas.delete('/fichario/pessoais/:id', (req, res) => {
    if (!podeCriarPessoais(req)) return res.status(403).json(RECUSA_SO_ASSINANTE);
    if (!idNumerico(req.params.id) || !pessoais.apagar(req.params.id, req.usuario.id)) {
      return res.status(404).json({ erro: 'fichário não encontrado' });
    }
    res.json({ ok: true });
  });

  return rotas;
}
