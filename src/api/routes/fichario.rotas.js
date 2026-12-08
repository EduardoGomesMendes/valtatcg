import { Router } from 'express';
import * as repo from '../../fichario/colecoes.repo.js';
import { garantirColecoes, garantirCartas, garantirCartasDoPokemon } from '../../fichario/sincronia.js';
import { montarFichario, precoPadraoDaCarta, compararNumeros } from '../../fichario/fichario.js';
import * as pessoais from '../../fichario/pessoais.repo.js';
import { garantirEspecies, buscarEspecies } from '../../fichario/especies.js';
import { podeCriarPessoais, RECUSA_SO_ASSINANTE } from '../../fichario/acesso.js';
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

/** O valor (US$) de cada carta SÓ do que está num fichário geral (a mesma carta em outro fichário não entra na conta). */
function valoresDoFichario(usuarioId, ficharioId) {
  const valores = {};
  for (const item of colecaoRepo.listar(usuarioId)) {
    if (item.fichario_id !== ficharioId) continue;
    const unitario = item.preco_estimado_usd ?? item.preco_mercado_usd;
    if (unitario !== null && unitario !== undefined) valores[item.carta_id] = (valores[item.carta_id] ?? 0) + unitario * item.quantidade;
  }
  return valores;
}

const idNumerico = (valor) => /^\d{1,12}$/.test(String(valor));

/** Nome do fichário: texto de 1 a 60 caracteres, ou null se não veio, ou false se veio mas não serve. */
function nomeValido(valor) {
  if (valor === undefined || valor === null || valor === '') return null;
  const nome = String(valor).replace(/\s+/g, ' ').trim();
  return nome.length >= 1 && nome.length <= 60 ? nome : false;
}

function fichaDaColecao(usuarioId, id) {
  const colecao = repo.obterColecao(id);
  const itens = repo.itensDoUsuarioNaColecao(usuarioId, id);
  return montarFichario({ colecao, cartas: repo.cartasDaColecao(id), itens, valores: valoresDoQueTem(usuarioId, itens) });
}

/** Carrega a lista e as cartas de uma coleção (a primeira abertura busca na fonte); devolve a mensagem de erro, ou null se deu certo. */
async function prepararColecao(id) {
  try {
    await garantirColecoes();
  } catch (erro) {
    log.warn(`lista de coleções indisponível: ${erro.message}`);
    return { status: 502, erro: MENSAGEM_INSTAVEL };
  }
  if (!repo.obterColecao(id)) return { status: 404, erro: 'coleção não encontrada' };
  try {
    await garantirCartas(id);
  } catch (erro) {
    log.warn(`cartas da coleção ${id} indisponíveis: ${erro.message}`);
    return { status: 502, erro: 'Não consegui carregar as cartas desta coleção agora. Tente de novo em instantes.' };
  }
  return null;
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

    // Só coleções que existem na lista oficial: ninguém dispara busca na API externa com um id inventado.
    const problema = await prepararColecao(id);
    if (problema) return res.status(problema.status).json({ erro: problema.erro });

    res.json(fichaDaColecao(req.usuario.id, id));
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

  /**
   * Os fichários da pessoa, e se ela pode criar novos (assinante ou administrador). Os gerais vêm com o valor, as unidades e
   * as capas (até 3 cartas de maior valor), para a tela desenhá-los como pastas sem uma segunda ida ao servidor.
   */
  rotas.get('/fichario/pessoais', (req, res) => {
    const principal = pessoais.garantirPrincipal(req.usuario.id);
    const resumos = new Map();
    for (const item of colecaoRepo.listar(req.usuario.id)) {
      const r = resumos.get(item.fichario_id) ?? { valorUsd: 0, unidades: 0, cartas: [] };
      const unitario = item.preco_estimado_usd ?? item.preco_mercado_usd ?? 0;
      r.valorUsd += unitario * item.quantidade;
      r.unidades += item.quantidade;
      r.cartas.push({ imagem: item.imagem_pequena, valor: unitario });
      resumos.set(item.fichario_id, r);
    }
    const lista = pessoais.listarComProgresso(req.usuario.id).map((f) => {
      if (f.tipo !== 'geral') return f;
      const r = resumos.get(f.id);
      return {
        ...f,
        principal: f.id === principal.id,
        valorUsd: r?.valorUsd ?? 0,
        unidades: r?.unidades ?? 0,
        capas: (r?.cartas ?? []).filter((c) => c.imagem).sort((a, b) => b.valor - a.valor).slice(0, 3).map((c) => c.imagem),
      };
    });
    res.json({ fichariosPessoais: lista, podeCriar: podeCriarPessoais(req), principalId: principal.id });
  });

  /**
   * Cria um fichário. O tipo vem em "tipo":
   *   geral    { nome }     livre: a pessoa guarda as cartas que quiser, sem lista do que falta
   *   pokemon  { pokedex }  todas as cartas de um Pokémon; o nome é opcional (o padrão é o do Pokémon)
   *   set      { setId }    uma coleção oficial entre os fichários dela, para completá-la; o nome é o da coleção
   * Sem "tipo", vale pokemon (como era antes).
   */
  rotas.post('/fichario/pessoais', async (req, res) => {
    const tipo = req.body?.tipo ?? 'pokemon';
    if (!podeCriarPessoais(req)) {
      // Plano grátis: um fichário geral (o principal, que toda conta já tem) e nenhum de Pokémon ou de coleção.
      return res.status(403).json(tipo === 'geral'
        ? { erro: 'O plano grátis tem um fichário geral. Assine para criar quantos quiser.', soAssinante: true }
        : RECUSA_SO_ASSINANTE);
    }
    if (!['geral', 'pokemon', 'set'].includes(tipo)) return res.status(400).json({ erro: 'tipo de fichário inválido' });
    const nomeInformado = nomeValido(req.body?.nome);
    if (nomeInformado === false) return res.status(400).json({ erro: 'o nome pode ter até 60 letras' });
    if (pessoais.contar(req.usuario.id) >= pessoais.LIMITE_POR_USUARIO) {
      return res.status(400).json({ erro: `você chegou ao limite de ${pessoais.LIMITE_POR_USUARIO} fichários` });
    }

    if (tipo === 'geral') {
      if (!nomeInformado) return res.status(400).json({ erro: 'dê um nome ao fichário (até 60 letras)' });
      return res.status(201).json({ fichario: pessoais.criarGeral(req.usuario.id, { nome: nomeInformado }) });
    }

    if (tipo === 'set') {
      const setId = String(req.body?.setId ?? '');
      if (!/^[A-Za-z0-9.-]{1,40}$/.test(setId)) return res.status(400).json({ erro: 'coleção inválida' });
      try {
        await garantirColecoes();
      } catch (erro) {
        log.warn(`lista de coleções indisponível: ${erro.message}`);
        return res.status(502).json({ erro: MENSAGEM_INSTAVEL });
      }
      const colecao = repo.obterColecao(setId);
      if (!colecao) return res.status(404).json({ erro: 'coleção não encontrada' });
      // Cada coleção entra uma vez só: pedir de novo devolve a que já existe.
      const existente = pessoais.obterDeSet(req.usuario.id, setId);
      if (existente) return res.json({ fichario: existente, jaExistia: true });
      return res.status(201).json({ fichario: pessoais.criarDeSet(req.usuario.id, { nome: nomeInformado ?? colecao.nome, setId }) });
    }

    const pokedex = Number(req.body?.pokedex);
    if (!Number.isInteger(pokedex) || pokedex < 1 || pokedex > 5000) return res.status(400).json({ erro: 'escolha um Pokémon da lista' });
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

    if (f.tipo === 'geral') {
      pessoais.garantirPrincipal(req.usuario.id); // as cartas soltas de antes passam para o principal antes de somar
      // Livre: só as cartas que a pessoa guardou aqui, todas "tenho"; o app não calcula o que falta.
      const itens = pessoais.itensDoFichario(req.usuario.id, f.id);
      const cartas = pessoais.cartasDoFichario(req.usuario.id, f.id)
        .sort((a, b) => String(a.set_nome).localeCompare(String(b.set_nome)) || compararNumeros(a.numero, b.numero));
      const colecao = { id: String(f.id), nome: f.nome, serie: 'Fichário geral', total_impresso: 0, lancamento: null, logo: null, simbolo: null };
      return res.json({
        ...montarFichario({ colecao, cartas, itens, valores: valoresDoFichario(req.usuario.id, f.id), ordenar: false }),
        pessoal: { id: f.id, tipo: f.tipo },
      });
    }

    if (f.tipo === 'set') {
      const problema = await prepararColecao(f.set_id);
      if (problema) return res.status(problema.status).json({ erro: problema.erro });
      const ficha = fichaDaColecao(req.usuario.id, f.set_id);
      ficha.colecao.nome = f.nome;
      return res.json({ ...ficha, pessoal: { id: f.id, tipo: f.tipo, setId: f.set_id } });
    }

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
    // Renomear o principal é de todo mundo (é o único fichário de quem está no plano grátis); os outros, de assinante.
    const ehPrincipal = idNumerico(req.params.id) && pessoais.obterPrincipal(req.usuario.id)?.id === Number(req.params.id);
    if (!ehPrincipal && !podeCriarPessoais(req)) return res.status(403).json(RECUSA_SO_ASSINANTE);
    const nome = nomeValido(req.body?.nome);
    if (!nome) return res.status(400).json({ erro: 'dê um nome de até 60 letras' });
    if (!idNumerico(req.params.id) || !pessoais.renomear(req.params.id, req.usuario.id, nome)) {
      return res.status(404).json({ erro: 'fichário não encontrado' });
    }
    res.json({ ok: true });
  });

  /** Apagar o fichário não apaga nenhuma carta: as que estavam num geral voltam para o principal. */
  rotas.delete('/fichario/pessoais/:id', (req, res) => {
    if (!podeCriarPessoais(req)) return res.status(403).json(RECUSA_SO_ASSINANTE);
    if (idNumerico(req.params.id) && pessoais.obterPrincipal(req.usuario.id)?.id === Number(req.params.id)) {
      return res.status(400).json({ erro: 'O fichário principal não pode ser apagado: é para onde vão as suas cartas. Você pode renomeá-lo.' });
    }
    if (!idNumerico(req.params.id) || !pessoais.apagar(req.params.id, req.usuario.id)) {
      return res.status(404).json({ erro: 'fichário não encontrado' });
    }
    res.json({ ok: true });
  });

  return rotas;
}
