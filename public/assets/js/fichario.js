import { api, apiRapida, avisar, avisarComAssinatura, frasePlanoGratis, el, limpar, prepararCabecalho } from './api.js';
import { carregarCambio, preco } from './moeda.js';
import { carregarEstados, carregarFicharios, FICHARIOS, rotuloDaVariante } from './opcoes-carta.js';
import { criarTile } from './tile.js';
import { criarPasta } from './capa-fichario.js';
import { abrirFolhaDoItem } from './folha-carta.js';
import { bloquearCartao, bloquearPremium } from './premium.js';

/*
  Fichário: a aba das cartas da pessoa.
    Meus fichários  os gerais (onde as cartas ficam) em primeiro lugar, depois os de Pokémon e de coleção
    Coleções        todas as coleções do jogo, para ver e completar
    um fichário     ?meu=ID (geral, de Pokémon ou de coleção) ou ?colecao=ID (qualquer coleção)
  No fichário geral cada carta abre numa folha com as especificações (versão, estado, preço pago, data).
  Nos de coleção e de Pokémon, marcar "tenho" cadastra a carta (o mesmo caminho da busca, com o mesmo limite do plano grátis).
  Todo texto vem para a tela por textContent: nome de carta e de coleção nunca viram HTML.
*/

prepararCabecalho();

const $telaLista = document.getElementById('tela-lista');
const $telaColecao = document.getElementById('tela-colecao');
const $avisoLista = document.getElementById('aviso-lista');
const $avisoColecao = document.getElementById('aviso-colecao');
const $avisoCota = document.getElementById('aviso-cota');

const parametros = new URLSearchParams(window.location.search);
const idDaUrl = parametros.get('colecao');
// "?meu=3" abre um fichário personalizado (geral, de Pokémon ou de coleção); sem ele, "?colecao=..." abre uma coleção.
const meuId = /^\d{1,12}$/.test(parametros.get('meu') ?? '') ? parametros.get('meu') : null;
const caminhoDoFichario = () => (meuId ? `/fichario/pessoais/${meuId}` : `/fichario/colecoes/${encodeURIComponent(idDaUrl)}`);

/** Minúsculas e sem acento, para "pokemon" achar "Pokémon" na busca. */
const normalizar = (t) => String(t ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const quantas = (n, singular, plural) => `${n} ${n === 1 ? singular : plural}`;

/* ------------------------------------------------------------------ */
/* Lista: Meus fichários e Coleções                                     */
/* ------------------------------------------------------------------ */

let todasAsColecoes = [];
let colecoesLigadas = false;

function cartaoDaColecao(c) {
  const cartao = el('a', 'cartao fichario--colecao p--3 flex flex--col gap--2', '');
  cartao.href = `/fichario/?colecao=${encodeURIComponent(c.id)}`;

  const logo = el('div', 'fichario--logo-caixa flex items--center justify--content--center', '');
  if (c.logo) {
    const img = document.createElement('img');
    img.src = c.logo;
    img.alt = '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.className = 'fichario--logo';
    logo.append(img);
  }
  cartao.append(logo);
  cartao.append(el('span', 'text--sm weight--semibold carta--nome', c.nome));

  const completa = c.total > 0 && c.tenho >= c.total;
  cartao.append(el('span', `text--xs ${completa ? 'text--success weight--semibold' : 'text--muted'}`, completa ? `Completa · ${c.total} cartas` : `${c.tenho} de ${c.total} cartas`));

  const barra = document.createElement('progress');
  barra.className = 'progresso';
  barra.max = Math.max(1, c.total);
  barra.value = Math.min(c.tenho, barra.max);
  cartao.append(barra);

  // Dinheiro: o valor do que a pessoa tem sempre aparece; o custo só das coleções já abertas (nas outras a soma seria parcial).
  const dinheiro = [];
  if (c.valorQueTenhoUsd > 0) dinheiro.push(`Tenho ${preco(c.valorQueTenhoUsd)}`);
  if (c.custoTotalUsd !== null && c.custoTotalUsd > 0) dinheiro.push(`Coleção ${preco(c.custoTotalUsd)}`);
  if (dinheiro.length) cartao.append(el('span', 'text--xs text--muted', dinheiro.join(' · ')));
  return cartao;
}

function desenharColecoes() {
  const $lista = document.getElementById('lista-colecoes');
  const termo = normalizar(document.getElementById('busca-colecao').value.trim());
  const soComecadas = document.getElementById('so-comecadas').checked;

  const visiveis = todasAsColecoes.filter((c) => (
    (!soComecadas || c.tenho > 0)
    && (!termo || normalizar(`${c.nome} ${c.serie ?? ''} ${c.id}`).includes(termo))
  ));

  limpar($lista);
  if (!visiveis.length) {
    $lista.append(el('p', 'text--sm text--muted', soComecadas && !termo ? 'Você ainda não tem cartas em nenhuma coleção. Desmarque "Só as que comecei" para ver todas.' : 'Nenhuma coleção encontrada.'));
    return;
  }

  // Agrupa por série mantendo a ordem da lista (da mais nova para a mais antiga).
  const series = new Map();
  for (const c of visiveis) {
    const nome = c.serie ?? 'Outras';
    if (!series.has(nome)) series.set(nome, []);
    series.get(nome).push(c);
  }
  for (const [nome, colecoes] of series) {
    const bloco = el('div', 'flex flex--col gap--3', '');
    bloco.append(el('h2', 'text--md weight--semibold', nome));
    const grade = el('div', 'flex flex--wrap gap--3', '');
    colecoes.forEach((c) => grade.append(cartaoDaColecao(c)));
    bloco.append(grade);
    $lista.append(bloco);
  }
}

async function abrirColecoes() {
  if (!colecoesLigadas) {
    colecoesLigadas = true;
    document.getElementById('busca-colecao').addEventListener('input', desenharColecoes);
    document.getElementById('so-comecadas').addEventListener('change', desenharColecoes);
  }
  try {
    await carregarCambio();
    // O que a aba já viu aparece na hora; o servidor confirma em seguida.
    await apiRapida('/fichario/colecoes', (r) => {
      todasAsColecoes = r.colecoes;
      desenharColecoes();
    });
    avisar($avisoLista, null);
  } catch (erro) {
    avisar($avisoLista, erro.message);
  }
}

const $avisoMeus = document.getElementById('aviso-meus');
let criacaoLigada = false;

function desenharMeus(resposta) {
  const gerais = resposta.fichariosPessoais.filter((f) => f.tipo === 'geral');
  const outros = resposta.fichariosPessoais.filter((f) => f.tipo !== 'geral');
  const podeCriar = resposta.podeCriar;

  const $gerais = document.getElementById('lista-gerais');
  limpar($gerais);
  // O principal vem primeiro (a lista do servidor vem do mais novo para o mais antigo).
  [...gerais].sort((a, b) => (b.id === resposta.principalId) - (a.id === resposta.principalId) || a.id - b.id)
    .forEach((f) => $gerais.append(criarPasta(f)));
  // Quem está no plano grátis tem um geral só: o formulário de novos fica à vista, escuro e com o selo Premium, e o convite
  // logo abaixo leva à assinatura. (O servidor recusa de qualquer jeito.)
  document.getElementById('form-geral').classList.remove('hidden');
  document.getElementById('convite-geral').classList.toggle('hidden', podeCriar);

  // Pokémon e coleção: a seção sempre aparece (para o grátis, escura e com o selo Premium).
  document.getElementById('secao-outros').classList.remove('hidden');
  document.getElementById('convite-assinar').classList.toggle('hidden', podeCriar);
  document.getElementById('novo-fichario').classList.remove('hidden');
  if (!podeCriar) {
    bloquearCartao(document.getElementById('form-geral'));
    bloquearCartao(document.getElementById('novo-fichario'));
  }
  const $outros = document.getElementById('lista-outros');
  limpar($outros);
  outros.forEach((f) => $outros.append(criarPasta(f)));

  if (podeCriar && !criacaoLigada) {
    criacaoLigada = true;
    ligarCriacao();
    ligarCriacaoGeral();
  }
}

async function abrirMeus() {
  try {
    await carregarCambio();
    await apiRapida('/fichario/pessoais', desenharMeus);
    avisar($avisoMeus, null);
  } catch (erro) {
    avisar($avisoMeus, erro.message);
  }
}

function ligarAbas() {
  const botoes = [...document.querySelectorAll('#abas-fichario [data-aba]')];
  const mostrar = (aba, { gravar = true } = {}) => {
    botoes.forEach((b) => {
      const ativo = b.dataset.aba === aba;
      b.classList.toggle('botao--primario', ativo);
      b.classList.toggle('botao--secundario', !ativo);
    });
    document.getElementById('aba-colecoes').classList.toggle('hidden', aba !== 'colecoes');
    document.getElementById('aba-meus').classList.toggle('hidden', aba !== 'meus');
    // O endereço acompanha a aba (sem recarregar nem empilhar histórico): o "voltar" de dentro de um fichário cai na aba certa.
    if (gravar) window.history.replaceState(null, '', aba === 'colecoes' ? '/fichario/?aba=colecoes' : '/fichario/');
    if (aba === 'colecoes') abrirColecoes(); else abrirMeus();
  };
  botoes.forEach((b) => b.addEventListener('click', () => mostrar(b.dataset.aba)));
  // Os fichários da pessoa vêm primeiro; as coleções só abrem pedindo (ou em segundo plano, com o cache sendo preparado).
  mostrar(parametros.get('aba') === 'colecoes' ? 'colecoes' : 'meus', { gravar: false });
  if (parametros.get('aba') !== 'colecoes') {
    const quandoOcioso = window.requestIdleCallback ?? ((f) => setTimeout(f, 1500));
    quandoOcioso(() => { apiRapida('/fichario/colecoes', () => {}).catch(() => {}); });
  }
}

function abrirLista() {
  $telaLista.classList.remove('hidden');
  ligarAbas();
}

/* ------------------------------------------------------------------ */
/* Criar fichários                                                      */
/* ------------------------------------------------------------------ */

function ligarCriacaoGeral() {
  const $form = document.getElementById('form-geral');
  $form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const $nome = document.getElementById('nome-geral');
    const botao = $form.querySelector('button[type="submit"]');
    botao.disabled = true;
    avisar($avisoMeus, null);
    try {
      const { fichario } = await api('/fichario/pessoais', { method: 'POST', body: JSON.stringify({ tipo: 'geral', nome: $nome.value }) });
      window.location.href = `/fichario/?meu=${encodeURIComponent(fichario.id)}`;
    } catch (erro) {
      avisarComAssinatura($avisoMeus, erro);
      botao.disabled = false;
    }
  });
}

let temporizador = null;
let buscaAtual = 0;

function ligarCriacao() {
  const $campo = document.getElementById('busca-pokemon');
  const $resultado = document.getElementById('resultado-pokemon');
  $campo.addEventListener('input', () => {
    clearTimeout(temporizador);
    const texto = $campo.value.trim();
    if (!texto) {
      limpar($resultado);
      return;
    }
    temporizador = setTimeout(async () => {
      const minha = ++buscaAtual;
      try {
        const { pokemon } = await api(`/fichario/pokemon?q=${encodeURIComponent(texto)}`);
        if (minha !== buscaAtual) return; // chegou uma busca mais nova: esta resposta já está velha
        limpar($resultado);
        if (!pokemon.length) $resultado.append(el('span', 'text--sm text--muted', 'Nenhum Pokémon com esse nome.'));
        for (const p of pokemon) {
          const botao = el('button', 'botao botao--secundario botao--pequeno self--start', `${p.nome} · #${p.pokedex}`);
          botao.type = 'button';
          botao.addEventListener('click', () => criarFichario(p, botao));
          $resultado.append(botao);
        }
      } catch (erro) {
        if (minha === buscaAtual) avisar($avisoMeus, erro.message);
      }
    }, 250);
  });
}

async function criarFichario(pokemon, botao) {
  botao.disabled = true;
  avisar($avisoMeus, null);
  try {
    const { fichario } = await api('/fichario/pessoais', { method: 'POST', body: JSON.stringify({ tipo: 'pokemon', pokedex: pokemon.pokedex }) });
    window.location.href = `/fichario/?meu=${encodeURIComponent(fichario.id)}`;
  } catch (erro) {
    avisarComAssinatura($avisoMeus, erro);
    botao.disabled = false;
  }
}

/* ------------------------------------------------------------------ */
/* Um fichário aberto                                                   */
/* ------------------------------------------------------------------ */

let dados = null; // { colecao, cartas, resumo, pessoal? } do servidor
let itensDoGeral = []; // no fichário geral: as linhas da coleção que estão nele
let filtro = 'todas';
let soPrincipal = false;
let cota = null;
const fichas = new Map(); // id da carta → { raiz }, para trocar uma carta sem redesenhar a grade

const $grade = document.getElementById('grade-cartas');

/** Fichário geral: livre, sem lista do que falta (só mostra o que a pessoa guardou nele). */
const ehGeral = () => dados?.pessoal?.tipo === 'geral';

/** Cartão de uma carta de coleção ou de Pokémon: apagado se falta (com o "+" para marcar), vivo se tem (com "Tirar"). */
function desenharFicha(carta) {
  let rodape = null;
  if (carta.tenho) {
    rodape = el('button', 'botao botao--secundario botao--pequeno w--full', 'Tirar da coleção');
    rodape.type = 'button';
    rodape.addEventListener('click', () => tirarCarta(carta, rodape));
  }
  const mostrarColecao = meuId && dados?.pessoal?.tipo !== 'set';
  return criarTile({
    imagem: carta.imagem,
    nome: carta.nome,
    meta: [`#${carta.numero ?? '?'}`, mostrarColecao ? carta.colecao : null].filter(Boolean).join(' · '),
    preco: carta.precoUsd === null ? 'sem preço' : preco(carta.precoUsd),
    selo: carta.tenho ? (carta.quantidade > 1 ? `✓ ×${carta.quantidade}` : '✓') : null,
    seloOk: carta.tenho,
    esmaecida: !carta.tenho,
    href: `/carta/?id=${encodeURIComponent(carta.id)}`,
    acao: carta.tenho ? null : { rotulo: `Marcar ${carta.nome} como tenho`, aoClicar: (botao) => marcarCarta(carta, botao) },
    rodape,
  });
}

/** Cartão de uma carta que a pessoa tem no fichário geral: o toque abre a folha com as especificações. */
function desenharItemDoGeral(item) {
  const detalhe = item.variante ? rotuloDaVariante(item.variante) : null;
  return criarTile({
    imagem: item.imagem_pequena,
    nome: item.nome,
    meta: [item.set_nome, item.numero ? `#${item.numero}` : null].filter(Boolean).join(' · '),
    detalhe,
    estado: item.condicao || null,
    preco: preco(item.preco_estimado_usd ?? item.preco_mercado_usd),
    variacao: item.variacao ? { percentual: item.variacao.percentual, desde: item.variacao.desde } : null,
    selo: item.quantidade > 1 ? `×${item.quantidade}` : null,
    aoAbrir: () => abrirFolhaDoItem(item, { aoMudar: atualizar }),
  });
}

function cartaVisivel(carta) {
  if (soPrincipal && !carta.principal) return false;
  if (filtro === 'faltam') return !carta.tenho;
  if (filtro === 'tenho') return carta.tenho;
  return true;
}

function desenharGrade() {
  limpar($grade);
  fichas.clear();

  if (ehGeral()) {
    if (!itensDoGeral.length) {
      const vazio = el('div', 'flex flex--col gap--2 items--start', '');
      vazio.append(el('p', 'text--sm text--muted', 'Nenhuma carta aqui ainda. Na Busca, toque no "+" de uma carta para guardá-la.'));
      const buscar = el('a', 'botao botao--primario botao--pequeno', 'Buscar cartas');
      buscar.href = '/buscar/';
      vazio.append(buscar);
      $grade.append(vazio);
      return;
    }
    itensDoGeral.forEach((item) => $grade.append(desenharItemDoGeral(item).raiz));
    return;
  }

  const visiveis = dados.cartas.filter(cartaVisivel);
  if (!visiveis.length) {
    $grade.append(el('p', 'text--sm text--muted', filtro === 'faltam' ? 'Nenhuma carta falta: a coleção está completa.' : filtro === 'tenho' ? 'Você ainda não marcou nenhuma carta desta coleção.' : 'Nenhuma carta.'));
    return;
  }
  for (const carta of visiveis) {
    const tile = desenharFicha(carta);
    fichas.set(carta.id, tile);
    $grade.append(tile.raiz);
  }
}

function desenharResumoGeral() {
  const { colecao, resumo } = dados;
  document.getElementById('colecao-nome').textContent = colecao.nome;
  document.getElementById('colecao-serie').textContent = 'Fichário geral · livre, sem lista do que falta';
  const unidades = itensDoGeral.reduce((total, i) => total + i.quantidade, 0);
  const cartasDiferentes = new Set(itensDoGeral.map((i) => i.carta_id)).size;
  document.getElementById('colecao-progresso').textContent = cartasDiferentes
    ? `${quantas(cartasDiferentes, 'carta diferente', 'cartas diferentes')} · ${quantas(unidades, 'unidade', 'unidades')}`
    : 'Nenhuma carta guardada ainda';
  document.getElementById('colecao-barra').classList.add('hidden');
  for (const id of ['stat-custo-total', 'stat-faltam', 'stat-custo', 'stat-repetidas', 'filtros', 'rotulo-principal', 'nota-precos']) {
    document.getElementById(id).classList.add('hidden');
  }
  document.getElementById('colecao-valor').textContent = resumo.valorQueTenhoUsd > 0 ? preco(resumo.valorQueTenhoUsd) : '—';
  document.getElementById('colecao-nota').textContent = 'O valor usa a versão e o estado que você informou em cada carta (uma estimativa). Toque numa carta para informar versão, estado, preço pago e data.';
}

function desenharResumo() {
  if (ehGeral()) {
    desenharResumoGeral();
    return;
  }
  const { colecao, resumo } = dados;
  // "Só as numeradas" troca os números do cabeçalho pelos da coleção principal (o "165" de "025/165").
  const alvo = soPrincipal ? resumo.principal : resumo;
  const faltam = alvo.total - alvo.tenho;
  const custo = alvo.custoParaCompletarUsd;
  const semPreco = alvo.faltamSemPreco;
  // Arredonda para baixo (99,6% não pode aparecer como 100%), mas quem já tem alguma carta nunca vê "0%".
  const percentual = alvo.total ? Math.max(alvo.tenho > 0 ? 1 : 0, Math.floor((alvo.tenho / alvo.total) * 100)) : 0;

  document.getElementById('colecao-nome').textContent = colecao.nome;
  document.getElementById('colecao-serie').textContent = [colecao.serie, colecao.lancamento ? `lançada em ${colecao.lancamento.split('-').reverse().join('/')}` : null].filter(Boolean).join(' · ');
  const $logo = document.getElementById('colecao-logo');
  if (colecao.logo) {
    $logo.src = colecao.logo;
    $logo.classList.remove('hidden');
  }

  document.getElementById('colecao-progresso').textContent = faltam === 0 && alvo.total > 0
    ? `Completa! ${alvo.tenho} de ${alvo.total} cartas`
    : `${alvo.tenho} de ${alvo.total} cartas (${percentual}%)`;
  const $barra = document.getElementById('colecao-barra');
  $barra.max = Math.max(1, alvo.total);
  $barra.value = alvo.tenho;

  const custoTotal = alvo.custoTotalUsd;
  const semPrecoTotal = soPrincipal ? null : resumo.semPrecoTotal;
  document.getElementById('colecao-custo-total').textContent = custoTotal > 0 ? `${preco(custoTotal)}${semPrecoTotal ? ` + ${quantas(semPrecoTotal, 'carta sem preço', 'cartas sem preço')}` : ''}` : '—';
  document.getElementById('colecao-faltam').textContent = String(faltam);
  document.getElementById('colecao-custo').textContent = faltam === 0 ? '—' : `${preco(custo)}${semPreco ? ` + ${quantas(semPreco, 'carta sem preço', 'cartas sem preço')}` : ''}`;
  document.getElementById('colecao-valor').textContent = resumo.valorQueTenhoUsd > 0 ? preco(resumo.valorQueTenhoUsd) : '—';
  document.getElementById('colecao-repetidas').textContent = String(resumo.repetidas);

  // O que a pessoa marcou fora da lista principal (secretas) não some do total: só mostramos qual contagem vale agora.
  const temSecretas = resumo.principal.total < resumo.total;
  document.getElementById('rotulo-principal').classList.toggle('hidden', !temSecretas);
  document.getElementById('texto-principal').textContent = `Só as numeradas (${resumo.principal.total} de ${resumo.total})`;
  document.getElementById('colecao-nota').textContent = temSecretas
    ? `Esta coleção tem ${resumo.total - resumo.principal.total} cartas além das numeradas (secretas e especiais), que costumam custar bem mais. Marque "Só as numeradas" para ver a conta sem elas.`
    : '';
}

/**
 * O faixa do topo da página já diz quanto resta da cota ao abrir a tela; aqui só entra o aviso de que ela acabou
 * (que o faixa, carregado uma vez, não acompanha), com o caminho para assinar.
 */
function desenharCota() {
  if (!cota || cota.restantesHoje > 0) {
    avisar($avisoCota, null);
    return;
  }
  avisar($avisoCota, frasePlanoGratis(cota), 'info');
  const link = el('a', 'weight--semibold', ' Assinar sem limite');
  link.href = '/assinatura/';
  $avisoCota.append(link);
}

async function carregarCota() {
  try {
    cota = (await api('/assinatura')).cota;
  } catch {
    cota = null; // sem a cota a tela funciona igual: quem barra de verdade é o servidor.
  }
  desenharCota();
}

/** Busca os números de novo e atualiza só o que mudou: cabeçalho e as cartas que trocaram de estado (a grade não pisca). */
async function atualizar() {
  if (ehGeral()) {
    // No geral, o que muda é a lista inteira (valor, versão, quantidade, fichário): refaz com o que o servidor tem agora.
    const [novo, colecao] = await Promise.all([api(caminhoDoFichario()), api('/colecao')]);
    dados = novo;
    itensDoGeral = colecao.itens.filter((i) => i.fichario_id === Number(meuId));
    desenharResumo();
    desenharGrade();
    return;
  }
  const novo = await api(caminhoDoFichario());
  const antes = new Map(dados.cartas.map((c) => [c.id, c]));
  dados = novo;
  desenharResumo();
  for (const carta of dados.cartas) {
    const ficha = fichas.get(carta.id);
    const velha = antes.get(carta.id);
    if (ficha && (velha?.tenho !== carta.tenho || velha?.quantidade !== carta.quantidade)) {
      const nova = desenharFicha(carta);
      ficha.raiz.replaceWith(nova.raiz);
      fichas.set(carta.id, nova);
    }
  }
  await carregarCota();
}

async function marcarCarta(carta, botao) {
  botao.disabled = true;
  avisar($avisoColecao, null);
  try {
    // Marcar "tenho" guarda a carta no fichário geral principal (e soma, se já houver).
    await api('/colecao', { method: 'POST', body: JSON.stringify({ cartaId: carta.id, quantidade: 1, somar: true }) });
    await atualizar();
  } catch (erro) {
    avisarComAssinatura($avisoColecao, erro);
    if (erro.status === 429 && erro.corpo?.cota) {
      cota = erro.corpo.cota;
      desenharCota();
    }
    botao.disabled = false;
  }
}

async function tirarCarta(carta, botao) {
  const comPreco = carta.itens.some((i) => i.comPrecoPago);
  const aviso = `Tirar "${carta.nome}" da sua coleção?${comPreco ? ' O preço pago que você informou também será apagado.' : ''}`;
  if (!window.confirm(aviso)) return;
  botao.disabled = true;
  avisar($avisoColecao, null);
  try {
    for (const item of carta.itens) await api(`/colecao/${item.id}`, { method: 'DELETE' });
    await atualizar();
  } catch (erro) {
    avisar($avisoColecao, erro.message);
    botao.disabled = false;
  }
}

function ligarControles() {
  const botoes = [...document.querySelectorAll('#filtros [data-filtro]')];
  botoes.forEach((b) => b.addEventListener('click', () => {
    filtro = b.dataset.filtro;
    botoes.forEach((outro) => {
      const ativo = outro === b;
      outro.classList.toggle('botao--primario', ativo);
      outro.classList.toggle('botao--secundario', !ativo);
    });
    desenharGrade();
  }));
  document.getElementById('so-principal').addEventListener('change', (ev) => {
    soPrincipal = ev.target.checked;
    desenharResumo();
    desenharGrade();
  });
}

/**
 * Renomear e apagar o fichário personalizado. Renomear o principal é de todos (é o único de quem está no plano grátis);
 * o resto, e apagar, é de assinante; o principal não se apaga. O servidor é quem decide: o botão só some de quem não pode.
 */
function ligarAcoesDoPessoal() {
  const voltar = document.getElementById('voltar-lista');
  voltar.href = '/fichario/';
  voltar.textContent = '← Meus fichários';
  const ehPrincipal = FICHARIOS.principalId === Number(meuId);
  const podeMudar = FICHARIOS.podeCriar || ehPrincipal;
  document.getElementById('acoes-pessoal').classList.toggle('hidden', !podeMudar);
  document.getElementById('btn-apagar-fichario').classList.toggle('hidden', ehPrincipal || !FICHARIOS.podeCriar);

  document.getElementById('btn-renomear').addEventListener('click', async () => {
    const novo = window.prompt('Novo nome do fichário:', dados.colecao.nome)?.trim();
    if (!novo || novo === dados.colecao.nome) return;
    try {
      await api(`/fichario/pessoais/${meuId}`, { method: 'PATCH', body: JSON.stringify({ nome: novo }) });
      dados.colecao.nome = novo;
      document.title = `${novo} · Fichário · ValtaTCG`;
      desenharResumo();
    } catch (erro) {
      avisarComAssinatura($avisoColecao, erro);
    }
  });
  document.getElementById('btn-apagar-fichario').addEventListener('click', async () => {
    const complemento = ehGeral() ? 'As cartas que estão nele voltam para o seu fichário principal.' : 'As cartas que você marcou continuam na sua coleção.';
    if (!window.confirm(`Apagar o fichário "${dados.colecao.nome}"? ${complemento}`)) return;
    try {
      await api(`/fichario/pessoais/${meuId}`, { method: 'DELETE' });
      window.location.href = '/fichario/';
    } catch (erro) {
      avisarComAssinatura($avisoColecao, erro);
    }
  });
}

/** Na tela de uma coleção: o botão que a põe entre os "Meus fichários" (para assinantes; quem já a tem vê o caminho até ela). */
async function ligarAdicionarAosMeus() {
  let lista;
  try {
    lista = await api('/fichario/pessoais');
  } catch {
    return; // sem a lista não há botão: a tela da coleção funciona do mesmo jeito.
  }
  const $botao = document.getElementById('btn-adicionar-set');
  const jaTem = lista.fichariosPessoais.find((f) => f.tipo === 'set' && f.setId === idDaUrl);
  if (jaTem) {
    $botao.textContent = 'Nos meus fichários';
    $botao.classList.remove('hidden', 'botao--primario');
    $botao.classList.add('botao--secundario');
    $botao.addEventListener('click', () => { window.location.href = `/fichario/?meu=${encodeURIComponent(jaTem.id)}`; });
    return;
  }
  $botao.classList.remove('hidden');
  if (!lista.podeCriar) {
    bloquearPremium($botao);
    return;
  }
  $botao.addEventListener('click', async () => {
    $botao.disabled = true;
    avisar($avisoColecao, null);
    try {
      const { fichario } = await api('/fichario/pessoais', { method: 'POST', body: JSON.stringify({ tipo: 'set', setId: idDaUrl }) });
      window.location.href = `/fichario/?meu=${encodeURIComponent(fichario.id)}`;
    } catch (erro) {
      avisarComAssinatura($avisoColecao, erro);
      $botao.disabled = false;
    }
  });
}

async function abrirColecao() {
  $telaLista.classList.add('hidden');
  $telaColecao.classList.remove('hidden');
  if (!meuId && !/^[A-Za-z0-9.-]{1,40}$/.test(idDaUrl)) {
    avisar($avisoColecao, 'Coleção inválida. Volte e escolha uma da lista.');
    return;
  }
  avisar($avisoColecao, 'Carregando as cartas…', 'info');
  try {
    // Na primeira vez que uma coleção é aberta o servidor busca as cartas na fonte, o que pode levar alguns segundos.
    await Promise.all([carregarCambio(), carregarEstados(), carregarFicharios(), carregarCota()]);
    const eDeCartasGuardadas = meuId && FICHARIOS.gerais.some((g) => String(g.id) === meuId);
    if (eDeCartasGuardadas) {
      // O geral usa a lista da coleção (cada linha com versão, estado e preço pago): mostra na hora o que a aba já viu.
      const partes = {};
      const juntar = (chave) => (valor) => {
        partes[chave] = valor;
        if (!partes.ficha || !partes.itens) return;
        dados = partes.ficha;
        itensDoGeral = partes.itens.itens.filter((i) => i.fichario_id === Number(meuId));
        desenharResumo();
        desenharGrade();
      };
      await Promise.all([apiRapida(caminhoDoFichario(), juntar('ficha')), apiRapida('/colecao', juntar('itens'))]);
    } else {
      dados = await api(caminhoDoFichario());
    }
  } catch (erro) {
    avisar($avisoColecao, erro.status === 404 ? (meuId ? 'Fichário não encontrado. Volte para a lista.' : 'Coleção não encontrada. Volte e escolha uma da lista.') : erro.message);
    return;
  }
  avisar($avisoColecao, null);
  if (meuId) ligarAcoesDoPessoal(); else ligarAdicionarAosMeus();
  document.title = `${dados.colecao.nome} · Fichário · ValtaTCG`;
  ligarControles();
  if (!ehGeral()) {
    desenharResumo();
    desenharGrade();
  }
}

document.getElementById('btn-sair')?.addEventListener('click', async () => {
  await api('/sair', { method: 'POST' }).catch(() => {});
  window.location.href = '/entrar/';
});

if (idDaUrl || meuId) abrirColecao(); else abrirLista();
