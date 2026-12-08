import { api, avisar, frasePlanoGratis, el, limpar, dataSimples, prepararCabecalho } from './api.js';
import { carregarCambio, preco } from './moeda.js';
import { icone } from './icones.js';
import { interpretarBusca, ordenarPorNome, pontuarNome } from './leitura-carta.js';
import { carregarFicharios, FICHARIOS } from './opcoes-carta.js';
import { criarTile, esqueletosDeTile } from './tile.js';
import { mostrarToast } from './toast.js';

prepararCabecalho();

const $form = document.getElementById('form-busca');
const $resultados = document.getElementById('resultados');
const $aviso = document.getElementById('aviso');
const $btnSair = document.getElementById('btn-sair');
const $btnFoto = document.getElementById('btn-foto');
const $entradaFoto = document.getElementById('entrada-foto');

$btnSair.addEventListener('click', async () => {
  await api('/sair', { method: 'POST' }).catch(() => {});
  window.location.href = '/entrar/';
});

/** Quantas de cada carta a pessoa já tem (id da carta → quantidade), para mostrar "Qtd" nos resultados. */
let possuidas = new Map();

/** Cota do dia do plano grátis (null para quem está no teste ou assina). Atualizada na tela a cada carta cadastrada. */
let cotaDoDia = null;

async function carregarCota() {
  try {
    cotaDoDia = (await api('/assinatura')).cota;
  } catch {
    cotaDoDia = null; // sem a cota, o formulário funciona do mesmo jeito: quem barra de verdade é o servidor.
  }
}

async function carregarPossuidas() {
  try {
    const { itens } = await api('/colecao');
    possuidas = new Map();
    for (const item of itens) possuidas.set(item.carta_id, (possuidas.get(item.carta_id) ?? 0) + item.quantidade);
  } catch {
    possuidas = new Map(); // sem a lista, a busca funciona do mesmo jeito, só sem o "Qtd".
  }
}

/** Atualiza a linha do plano grátis (quantas cartas ainda cabem hoje); quem assina não vê nada. */
const $notaCota = document.getElementById('nota-cota');
function desenharCota() {
  if (!cotaDoDia) {
    $notaCota.classList.add('hidden');
    return;
  }
  limpar($notaCota);
  $notaCota.append(frasePlanoGratis(cotaDoDia));
  if (cotaDoDia.restantesHoje === 0) {
    const link = el('a', 'weight--semibold', ' Assinar sem limite');
    link.href = '/assinatura/';
    $notaCota.append(link);
  }
  $notaCota.classList.remove('hidden');
}

/**
 * O "+" da busca: um toque e a carta entra no fichário geral principal (ou soma mais uma, se já está lá). Versão, estado,
 * preço pago e data a pessoa informa depois, no fichário — aqui o que importa é registrar rápido.
 */
async function adicionarRapido(carta, tile, botao) {
  if (botao.disabled) return;
  botao.disabled = true;
  try {
    const { item } = await api('/colecao', { method: 'POST', body: JSON.stringify({ cartaId: carta.id, quantidade: 1, somar: true }) });
    possuidas.set(carta.id, (possuidas.get(carta.id) ?? 0) + 1);
    tile.definirSelo(`×${possuidas.get(carta.id)}`);
    if (cotaDoDia) {
      cotaDoDia.usadasHoje += 1;
      cotaDoDia.restantesHoje = Math.max(0, cotaDoDia.restantesHoje - 1);
      desenharCota();
    }
    botao.replaceChildren(icone('ok', 22));
    botao.classList.add('tile--acao--feito');
    const fichario = FICHARIOS.gerais.find((g) => g.id === item.fichario_id);
    mostrarToast(`${carta.name} foi para ${fichario ? `"${fichario.nome}"` : 'o seu fichário'}`, { rotulo: 'Abrir', href: `/fichario/?meu=${encodeURIComponent(item.fichario_id)}` });
    setTimeout(() => {
      botao.replaceChildren(icone('mais', 22));
      botao.classList.remove('tile--acao--feito');
      botao.disabled = false;
    }, 900);
  } catch (erro) {
    if (erro.status === 429 && erro.corpo?.cota) {
      cotaDoDia = erro.corpo.cota;
      desenharCota();
    }
    mostrarToast(erro.message, erro.status === 429 || erro.corpo?.soAssinante ? { rotulo: 'Assinar', href: '/assinatura/' } : null);
    botao.disabled = false;
  }
}

/** O preço padrão vem calculado do servidor (a versão comum): é o mesmo do fichário. */
function precoDeExibicao(carta) {
  return carta.valtatcg?.padrao ?? null;
}

function cartaoResultado(carta, variacao) {
  const quantidade = possuidas.get(carta.id) ?? 0;
  const tile = criarTile({
    imagem: carta.images?.small ?? '',
    nome: carta.name,
    meta: [carta.set?.name, `#${carta.number ?? '?'}`].filter(Boolean).join(' · '),
    preco: preco(precoDeExibicao(carta)),
    variacao: variacao ? { percentual: variacao.percentual, desde: dataSimples(variacao.desde) } : null,
    selo: quantidade ? `×${quantidade}` : null,
    href: `/carta/?id=${encodeURIComponent(carta.id)}`,
    acao: { rotulo: `Adicionar ${carta.name} ao fichário`, aoClicar: (botao) => adicionarRapido(carta, tile, botao) },
  });
  tile.raiz.classList.add('tile--entra');
  return tile.raiz;
}

// No celular o foco automático abre o teclado e esconde os resultados: só foca onde há mouse.
if (window.matchMedia('(hover: hover)').matches) $form.nome.focus();

const prontos = Promise.all([carregarCambio(), carregarPossuidas(), carregarCota().then(desenharCota), carregarFicharios()]);

/** Consulta a busca do servidor (por nome, ou por número impresso quando vem da foto). Repetir a mesma busca (apagar uma letra e digitar de novo) não vai ao servidor. */
const respostasDaBusca = new Map();
async function consultar(parametros, sinal) {
  if (respostasDaBusca.has(parametros)) return respostasDaBusca.get(parametros);
  const [{ cartas, variacoes, total, pagina }] = await Promise.all([api(`/cartas/buscar?${parametros}`, { signal: sinal }), prontos]);
  const resposta = { cartas, variacoes, total, pagina };
  if (respostasDaBusca.size > 40) respostasDaBusca.delete(respostasDaBusca.keys().next().value);
  respostasDaBusca.set(parametros, resposta);
  return resposta;
}

/** A busca por nome em andamento, para o "Ver mais" pedir a próxima página dela. */
let buscaPorNome = null;
const $maisResultados = document.getElementById('mais-resultados');
const $btnMais = document.getElementById('btn-mais');
const $contagem = document.getElementById('contagem');

function atualizarVerMais() {
  const mostradas = $resultados.children.length;
  const tem = Boolean(buscaPorNome) && mostradas < buscaPorNome.total;
  $maisResultados.classList.toggle('hidden', !buscaPorNome || buscaPorNome.total <= 0);
  $btnMais.classList.toggle('hidden', !tem);
  if (buscaPorNome) $contagem.textContent = `Mostrando ${mostradas} de ${buscaPorNome.total.toLocaleString('pt-BR')} cartas`;
}

function mostrarCartas({ cartas, variacoes }, { anexar = false } = {}) {
  if (!anexar) limpar($resultados);
  cartas.forEach((carta) => $resultados.append(cartaoResultado(carta, variacoes?.[carta.id] ?? null)));
}

$btnMais.addEventListener('click', async () => {
  if (!buscaPorNome) return;
  $btnMais.disabled = true;
  $btnMais.textContent = 'Carregando…';
  try {
    const proxima = await consultar(`nome=${encodeURIComponent(buscaPorNome.texto)}&pagina=${buscaPorNome.pagina + 1}`);
    buscaPorNome.pagina = proxima.pagina;
    mostrarCartas(proxima, { anexar: true });
  } catch (erro) {
    avisar($aviso, erro.message);
  } finally {
    $btnMais.disabled = false;
    $btnMais.textContent = 'Ver mais cartas';
    atualizarVerMais();
  }
});

/** A busca em andamento: uma nova cancela a anterior (a resposta velha nunca sobrescreve a nova). */
let controle = null;
let buscaAtual = 0;

function cancelarBuscaEmAndamento() {
  controle?.abort();
  controle = null;
  buscaAtual += 1;
  $resultados.classList.remove('resultados--carregando');
}

async function buscar(texto) {
  controle?.abort();
  controle = new AbortController();
  const sinal = controle.signal;
  const minha = ++buscaAtual;
  avisar($aviso, null);

  // Com resultados na tela, eles só esmaecem enquanto a nova busca responde (nada pisca); sem eles, entram os esqueletos.
  const temResultados = $resultados.children.length > 0 && !$resultados.querySelector('.tile--esqueleto');
  if (temResultados) {
    $resultados.classList.add('resultados--carregando');
  } else {
    limpar($resultados);
    esqueletosDeTile(6).forEach((e) => $resultados.append(e));
  }
  buscaPorNome = null;
  atualizarVerMais();

  try {
    // O campo aceita nome, número ("25", "025/165", "SWSH123") ou os dois ("pikachu 25").
    const { nome, numero, total } = interpretarBusca(texto);
    let achadas = numero
      ? await consultar(`numero=${encodeURIComponent(numero)}&total=${encodeURIComponent(total)}&nome=${encodeURIComponent(nome)}`, sinal)
      : await consultar(`nome=${encodeURIComponent(texto)}`, sinal);
    // Texto que parecia número mas era nome (ex.: "Pokémon 151"): tenta de novo como nome.
    if (numero && !achadas.cartas.length) achadas = await consultar(`nome=${encodeURIComponent(texto)}`, sinal);
    if (minha !== buscaAtual) return;
    if (!achadas.cartas.length) {
      limpar($resultados);
      avisar($aviso, 'Carta não encontrada. Os nomes das cartas estão em inglês (ex.: "Charizard"); você também pode buscar pelo número, como "25/165".', 'info');
      return;
    }
    mostrarCartas(achadas);
    // Só a busca por nome tem páginas; a por número (da foto ou "25/165") já traz tudo que cabe.
    if (!numero || !achadas.cartas.length) buscaPorNome = { texto, pagina: achadas.pagina ?? 1, total: achadas.total ?? achadas.cartas.length };
    atualizarVerMais();
    if (numero && !total && !nome) {
      avisar($aviso, `Cartas de número ${numero} de várias coleções. Acrescente o nome (ex.: "pikachu ${numero}") ou o total ("${numero}/165") para filtrar.`, 'info');
    }
  } catch (erro) {
    if (erro.name === 'AbortError' || minha !== buscaAtual) return; // trocada por uma busca mais nova
    limpar($resultados);
    avisar($aviso, erro.message);
  } finally {
    if (minha === buscaAtual) $resultados.classList.remove('resultados--carregando');
  }
}

$form.addEventListener('submit', (ev) => {
  ev.preventDefault();
  clearTimeout(temporizadorDigitando);
  const texto = String(new FormData($form).get('nome') ?? '').trim();
  if (texto) buscar(texto);
});

// Busca enquanto a pessoa digita: espera ela parar um instante (e ter ao menos 3 letras) para não gastar a fonte a cada tecla.
let temporizadorDigitando = null;
$form.nome.addEventListener('input', () => {
  clearTimeout(temporizadorDigitando);
  const texto = $form.nome.value.trim();
  if (texto.length < 3) return;
  temporizadorDigitando = setTimeout(() => buscar(texto), 600);
});

/* ------------------------------------------------------------------ */
/* Busca pela foto da carta                                            */
/* ------------------------------------------------------------------ */

$btnFoto.append(icone('camera', 20));

// Com câmera disponível abre o quadro-guia; sem ela (ou sem permissão) cai no seletor de arquivo do aparelho.
$btnFoto.addEventListener('click', async () => {
  if (!navigator.mediaDevices?.getUserMedia) {
    $entradaFoto.click();
    return;
  }
  try {
    const { abrirCamera } = await import('./camera-carta.js');
    const resultado = await abrirCamera();
    if (resultado === 'galeria') $entradaFoto.click();
    else if (resultado) await lerEBuscar(resultado);
  } catch {
    avisar($aviso, 'Não consegui abrir a câmera. Escolha uma foto da carta.', 'info');
    $entradaFoto.click();
  }
});

/**
 * O número impresso ("025/165") é a pista mais firme; o nome lido pelo OCR é só reforço. Sem número,
 * busca pelo começo do nome — e, se nada vier, por um pedaço menor, que sobrevive a uma letra errada.
 */
async function buscarPelaLeitura(lida) {
  if (lida.numero) {
    try {
      const achadas = await consultar(`numero=${encodeURIComponent(lida.numero)}&total=${encodeURIComponent(lida.total)}`);
      if (achadas.cartas.length) return { ...achadas, cartas: ordenarPorNome(achadas.cartas, lida.chave) };
    } catch {
      // Sem resposta por número, ainda dá para tentar pelo nome.
    }
  }
  const prefixos = lida.chave ? [lida.chave, lida.chave.length > 5 ? lida.chave.slice(0, 4) : null] : [];
  for (const prefixo of prefixos.filter(Boolean)) {
    const achadas = await consultar(`nome=${encodeURIComponent(prefixo)}`);
    if (achadas.cartas.length) return { ...achadas, cartas: ordenarPorNome(achadas.cartas, lida.chave) };
  }
  return null;
}

$entradaFoto.addEventListener('change', async () => {
  const arquivo = $entradaFoto.files[0];
  $entradaFoto.value = ''; // permite escolher a mesma foto de novo depois de um erro
  if (arquivo) await lerEBuscar(arquivo);
});

/** @param {File | HTMLCanvasElement} origem foto escolhida na galeria ou carta recortada pela câmera */
async function lerEBuscar(origem) {
  cancelarBuscaEmAndamento();
  clearTimeout(temporizadorDigitando);
  limpar($resultados);
  buscaPorNome = null;
  atualizarVerMais();
  $btnFoto.disabled = true;
  try {
    // Import dinâmico: o leitor de texto é pesado e só quem usa a câmera paga por ele.
    const { lerCartaDaFoto } = await import('./foto-carta.js');
    const lida = await lerCartaDaFoto(origem, (texto) => avisar($aviso, texto, 'info'));

    if (!lida.numero && !lida.chave) {
      avisar($aviso, 'Não consegui ler a carta. Tente com mais luz, a carta reta e sem reflexo — ou digite o nome.');
      return;
    }

    const achadas = await buscarPelaLeitura(lida);
    const pista = [lida.chave, lida.numero ? `${lida.numero}${lida.total ? `/${lida.total}` : ''}` : ''].filter(Boolean).join(' · ');
    if (!achadas) {
      if (lida.chave) $form.nome.value = lida.chave;
      avisar($aviso, `Li "${pista}", mas não achei essa carta. Corrija o nome e toque em Buscar.`, 'info');
      return;
    }
    mostrarCartas(achadas);
    // Nome lido que não bate com a primeira carta é lixo do OCR (nome em letra decorada, por exemplo):
    // não vale preencher o campo com ele; o número já trouxe as candidatas.
    if (!lida.numero || pontuarNome(achadas.cartas[0].name, lida.chave) >= 0.5) {
      $form.nome.value = achadas.cartas[0].name;
      avisar($aviso, `Li "${pista}". Não é essa? Corrija o nome e toque em Buscar.`, 'info');
    } else {
      avisar($aviso, `Li o número ${pista.split(' · ').pop()}. Confira abaixo qual é a sua carta.`, 'info');
    }
  } catch (erro) {
    avisar($aviso, `Não consegui ler a foto: ${erro.message}`);
  } finally {
    $btnFoto.disabled = false;
  }
}
