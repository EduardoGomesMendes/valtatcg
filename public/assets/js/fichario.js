import { api, avisar, avisarComAssinatura, frasePlanoGratis, el, limpar, prepararCabecalho } from './api.js';
import { carregarCambio, preco } from './moeda.js';

/*
  Fichário: escolhe uma coleção e mostra, carta a carta, o que a pessoa tem e o que falta.
  "Marcar" cadastra a carta na coleção (o mesmo caminho da busca, com o mesmo limite do plano grátis).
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

/* ------------------------------------------------------------------ */
/* Lista de coleções                                                    */
/* ------------------------------------------------------------------ */

let todasAsColecoes = [];

function cartaoDaColecao(c) {
  const cartao = el('a', 'cartao fichario--colecao p--3 flex flex--col gap--2', '');
  cartao.href = `/fichario/?colecao=${encodeURIComponent(c.id)}`;

  const logo = el('div', 'fichario--logo-caixa flex items--center justify--content--center', '');
  if (c.logo) {
    const img = document.createElement('img');
    img.src = c.logo;
    img.alt = '';
    img.loading = 'lazy';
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

function desenharLista() {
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

async function abrirLista() {
  $telaLista.classList.remove('hidden');
  try {
    // O câmbio vem junto: os cartões mostram valores em dinheiro.
    const [resposta] = await Promise.all([api('/fichario/colecoes'), carregarCambio()]);
    todasAsColecoes = resposta.colecoes;
    avisar($avisoLista, null);
  } catch (erro) {
    avisar($avisoLista, erro.message);
    return;
  }
  desenharLista();
  document.getElementById('busca-colecao').addEventListener('input', desenharLista);
  document.getElementById('so-comecadas').addEventListener('change', desenharLista);
  ligarAbas();
}

/* ------------------------------------------------------------------ */
/* Meus fichários (por Pokémon)                                         */
/* ------------------------------------------------------------------ */

const $avisoMeus = document.getElementById('aviso-meus');
let meusCarregados = false;

function ligarAbas() {
  const botoes = [...document.querySelectorAll('#abas-fichario [data-aba]')];
  const mostrar = (aba) => {
    botoes.forEach((b) => {
      const ativo = b.dataset.aba === aba;
      b.classList.toggle('botao--primario', ativo);
      b.classList.toggle('botao--secundario', !ativo);
    });
    document.getElementById('aba-colecoes').classList.toggle('hidden', aba !== 'colecoes');
    document.getElementById('aba-meus').classList.toggle('hidden', aba !== 'meus');
    if (aba === 'meus') abrirMeus();
  };
  botoes.forEach((b) => b.addEventListener('click', () => mostrar(b.dataset.aba)));
  if (parametros.get('aba') === 'meus') mostrar('meus');
}

function cartaoDoMeu(f) {
  const cartao = el('a', 'cartao fichario--colecao p--3 flex flex--col gap--2', '');
  cartao.href = `/fichario/?meu=${encodeURIComponent(f.id)}`;
  cartao.append(el('span', 'text--sm weight--semibold carta--nome', f.nome));
  if (f.tipo === 'geral') {
    // Livre: sem total nem "falta", só quantas cartas diferentes estão guardadas.
    cartao.append(el('span', 'text--xs text--muted', `Geral · ${quantas(f.tenho, 'carta', 'cartas')}`));
    return cartao;
  }
  if (!f.baixado) {
    cartao.append(el('span', 'text--xs text--muted', 'Toque para carregar as cartas'));
    return cartao;
  }
  const completo = f.total > 0 && f.tenho >= f.total;
  cartao.append(el('span', `text--xs ${completo ? 'text--success weight--semibold' : 'text--muted'}`, completo ? `Completo · ${f.total} cartas` : `${f.tenho} de ${f.total} cartas`));
  const barra = document.createElement('progress');
  barra.className = 'progresso';
  barra.max = Math.max(1, f.total);
  barra.value = Math.min(f.tenho, barra.max);
  cartao.append(barra);
  return cartao;
}

async function abrirMeus() {
  if (meusCarregados) return;
  let resposta;
  try {
    resposta = await api('/fichario/pessoais');
  } catch (erro) {
    avisar($avisoMeus, erro.message);
    return;
  }
  meusCarregados = true;
  avisar($avisoMeus, null);
  // Quem não assina vê o convite no lugar do formulário; o que já criou antes de cancelar continua na lista, só para olhar.
  document.getElementById('novo-fichario').classList.toggle('hidden', !resposta.podeCriar);
  document.getElementById('convite-assinar').classList.toggle('hidden', resposta.podeCriar);
  const $lista = document.getElementById('lista-meus');
  limpar($lista);
  resposta.fichariosPessoais.forEach((f) => $lista.append(cartaoDoMeu(f)));
  if (resposta.podeCriar) {
    ligarCriacao();
    ligarCriacaoGeral();
  }
}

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
    const { fichario } = await api('/fichario/pessoais', { method: 'POST', body: JSON.stringify({ pokedex: pokemon.pokedex }) });
    window.location.href = `/fichario/?meu=${encodeURIComponent(fichario.id)}`;
  } catch (erro) {
    avisarComAssinatura($avisoMeus, erro);
    botao.disabled = false;
  }
}

/* ------------------------------------------------------------------ */
/* Uma coleção                                                          */
/* ------------------------------------------------------------------ */

let dados = null; // { colecao, cartas, resumo } do servidor
let filtro = 'todas';
let soPrincipal = false;
let cota = null;
const fichas = new Map(); // id da carta → elemento, para atualizar uma carta sem redesenhar a grade

/** Fichário geral: livre, sem lista do que falta (só mostra o que a pessoa guardou nele). */
const ehGeral = () => dados?.pessoal?.tipo === 'geral';

const $grade = document.getElementById('grade-cartas');

function textoDoEstado(carta) {
  return carta.quantidade > 1 ? `✓ Tenho · ${carta.quantidade}` : '✓ Tenho';
}

/** O que muda numa ficha quando a carta é marcada ou tirada: a cor, o texto e os botões. */
function pintarFicha(ficha, carta) {
  ficha.classList.toggle('ficha--tenho', carta.tenho);
  ficha.classList.toggle('ficha--falta', !carta.tenho);
  const area = ficha.querySelector('.ficha--estado');
  limpar(area);

  if (ehGeral()) {
    // No fichário geral toda carta está guardada: o botão a tira DAQUI (ela continua na coleção).
    area.append(el('span', 'text--xs weight--semibold text--success', carta.quantidade > 1 ? `Qtd: ${carta.quantidade}` : 'Qtd: 1'));
    const tirar = el('button', 'botao botao--secundario botao--pequeno ficha--acao', 'Tirar do fichário');
    tirar.type = 'button';
    tirar.addEventListener('click', () => tirarDoFichario(carta, tirar));
    area.append(tirar);
  } else if (carta.tenho) {
    area.append(el('span', 'text--xs weight--semibold text--success', textoDoEstado(carta)));
    const tirar = el('button', 'botao botao--secundario botao--pequeno ficha--acao', 'Tirar');
    tirar.type = 'button';
    tirar.addEventListener('click', () => tirarCarta(carta, tirar));
    area.append(tirar);
  } else {
    const marcar = el('button', 'botao botao--primario botao--pequeno ficha--acao', 'Tenho');
    marcar.type = 'button';
    marcar.title = 'Adicionar esta carta à sua coleção';
    marcar.addEventListener('click', () => marcarCarta(carta, marcar));
    area.append(marcar);
  }
}

function criarFicha(carta) {
  const ficha = el('article', 'ficha flex flex--col gap--1', '');
  const link = el('a', 'ficha--imagem', '');
  link.href = `/carta/?id=${encodeURIComponent(carta.id)}`;
  const img = document.createElement('img');
  img.className = 'imagem--carta';
  img.loading = 'lazy';
  img.alt = carta.nome;
  if (carta.imagem) img.src = carta.imagem;
  link.append(img);
  ficha.append(link);
  ficha.append(el('span', 'text--xs weight--semibold ficha--nome', `#${carta.numero ?? '?'} ${carta.nome}`));
  if (meuId && carta.colecao && dados?.pessoal?.tipo !== 'set') ficha.append(el('span', 'text--xs text--muted', carta.colecao));
  ficha.append(el('span', 'text--xs text--muted', carta.precoUsd === null ? 'sem preço' : preco(carta.precoUsd)));
  ficha.append(el('div', 'ficha--estado flex flex--col gap--1', ''));
  pintarFicha(ficha, carta);
  return ficha;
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
  const visiveis = dados.cartas.filter(cartaVisivel);
  if (!visiveis.length) {
    if (ehGeral()) {
      $grade.append(el('p', 'text--sm text--muted', 'Nenhuma carta aqui ainda. Ao adicionar uma carta pela Busca, ou ao editá-la na Coleção, escolha "Guardar no fichário".'));
      return;
    }
    $grade.append(el('p', 'text--sm text--muted', filtro === 'faltam' ? 'Nenhuma carta falta: a coleção está completa.' : filtro === 'tenho' ? 'Você ainda não marcou nenhuma carta desta coleção.' : 'Nenhuma carta.'));
    return;
  }
  for (const carta of visiveis) {
    const ficha = criarFicha(carta);
    fichas.set(carta.id, ficha);
    $grade.append(ficha);
  }
}

const quantas = (n, singular, plural) => `${n} ${n === 1 ? singular : plural}`;

function desenharResumoGeral() {
  const { colecao, resumo } = dados;
  document.getElementById('colecao-nome').textContent = colecao.nome;
  document.getElementById('colecao-serie').textContent = 'Fichário geral · livre, sem lista do que falta';
  const unidades = dados.cartas.reduce((total, c) => total + c.quantidade, 0);
  document.getElementById('colecao-progresso').textContent = resumo.total
    ? `${quantas(resumo.total, 'carta diferente', 'cartas diferentes')} · ${quantas(unidades, 'unidade', 'unidades')}`
    : 'Nenhuma carta guardada ainda';
  document.getElementById('colecao-barra').classList.add('hidden');
  for (const id of ['stat-custo-total', 'stat-faltam', 'stat-custo', 'stat-repetidas', 'filtros', 'rotulo-principal', 'nota-precos']) {
    document.getElementById(id).classList.add('hidden');
  }
  document.getElementById('colecao-valor').textContent = resumo.valorQueTenhoUsd > 0 ? preco(resumo.valorQueTenhoUsd) : '—';
  document.getElementById('colecao-nota').textContent = 'O valor usa a versão e o estado que você informou em cada carta (uma estimativa). Tirar uma carta daqui não a apaga da sua coleção.';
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

/** Busca os números de novo e atualiza só o que mudou: cabeçalho e as fichas que trocaram de estado (a grade não pisca). */
async function atualizar() {
  const novo = await api(caminhoDoFichario());
  const antes = new Map(dados.cartas.map((c) => [c.id, c]));
  dados = novo;
  desenharResumo();
  if (ehGeral()) {
    desenharGrade(); // quem sai do fichário some da lista; no geral não há marcar/tirar em massa, então redesenhar não incomoda
    return;
  }
  for (const carta of dados.cartas) {
    const ficha = fichas.get(carta.id);
    const velha = antes.get(carta.id);
    if (ficha && (velha?.tenho !== carta.tenho || velha?.quantidade !== carta.quantidade)) pintarFicha(ficha, carta);
  }
  await carregarCota();
}

async function marcarCarta(carta, botao) {
  botao.disabled = true;
  avisar($avisoColecao, null);
  try {
    await api('/colecao', { method: 'POST', body: JSON.stringify({ cartaId: carta.id, quantidade: 1 }) });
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

async function tirarDoFichario(carta, botao) {
  if (!window.confirm(`Tirar "${carta.nome}" deste fichário? Ela continua na sua coleção.`)) return;
  botao.disabled = true;
  avisar($avisoColecao, null);
  try {
    for (const item of carta.itens) await api(`/colecao/${item.id}`, { method: 'PATCH', body: JSON.stringify({ ficharioId: null }) });
    await atualizar();
  } catch (erro) {
    avisar($avisoColecao, erro.message);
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

/** Renomear e apagar o fichário personalizado (o servidor só deixa assinante; o botão some para quem não pode). */
async function ligarAcoesDoPessoal() {
  const voltar = document.getElementById('voltar-lista');
  voltar.href = '/fichario/?aba=meus';
  voltar.textContent = '← Meus fichários';
  let podeMudar = false;
  try {
    podeMudar = (await api('/fichario/pessoais')).podeCriar;
  } catch {
    podeMudar = false;
  }
  document.getElementById('acoes-pessoal').classList.toggle('hidden', !podeMudar);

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
    if (!window.confirm(`Apagar o fichário "${dados.colecao.nome}"? As cartas que você marcou continuam na sua coleção.`)) return;
    try {
      await api(`/fichario/pessoais/${meuId}`, { method: 'DELETE' });
      window.location.href = '/fichario/?aba=meus';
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
  if (!lista.podeCriar) return;
  $botao.classList.remove('hidden');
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
  avisar($avisoColecao, 'Carregando as cartas da coleção…', 'info');
  try {
    // Na primeira vez que uma coleção é aberta o servidor busca as cartas na fonte, o que pode levar alguns segundos.
    const [resposta] = await Promise.all([api(caminhoDoFichario()), carregarCambio(), carregarCota()]);
    dados = resposta;
  } catch (erro) {
    avisar($avisoColecao, erro.status === 404 ? (meuId ? 'Fichário não encontrado. Volte para a lista.' : 'Coleção não encontrada. Volte e escolha uma da lista.') : erro.message);
    return;
  }
  avisar($avisoColecao, null);
  if (meuId) ligarAcoesDoPessoal(); else ligarAdicionarAosMeus();
  document.title = `${dados.colecao.nome} · Fichário · ValtaTCG`;
  ligarControles();
  desenharResumo();
  desenharGrade();
}

document.getElementById('btn-sair')?.addEventListener('click', async () => {
  await api('/sair', { method: 'POST' }).catch(() => {});
  window.location.href = '/entrar/';
});

if (idDaUrl || meuId) abrirColecao(); else abrirLista();
