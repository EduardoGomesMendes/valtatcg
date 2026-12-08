import { api, apiRapida, avisar, el, limpar, dolar, dataSimples, prepararCabecalho, fecharAbertura } from './api.js';
import { carregarCambio, preco, formatarReais, notaDoCambio } from './moeda.js';
import { PERIODOS, periodoDaChave, periodoInicial, recortar, variacaoDoPeriodo, maisValiosas, dataBr, hojeLocal, criarGrafico } from './grafico-colecao.js';
import { rotuloDaVariante } from './opcoes-carta.js';
import { criarPasta } from './capa-fichario.js';

prepararCabecalho();

const $resumo = document.getElementById('resumo');
const $valiosas = document.getElementById('mais-valiosas');
const $listaValiosas = document.getElementById('lista-valiosas');
const $valorCusto = document.getElementById('valor-custo');
const $valorGanho = document.getElementById('valor-ganho');
const $pastas = document.getElementById('lista-pastas');
const $avisoLista = document.getElementById('aviso-lista');
const $avisoGrafico = document.getElementById('aviso-grafico');
const $legenda = document.getElementById('legenda-grafico');
const $notaCusto = document.getElementById('nota-custo');
const $canvas = document.getElementById('grafico');
const $notaCambio = document.getElementById('nota-cambio');
const $btnSair = document.getElementById('btn-sair');

$btnSair.addEventListener('click', async () => {
  await api('/sair', { method: 'POST' }).catch(() => {});
  window.location.href = '/entrar/';
});

const $graficoCaixa = document.getElementById('grafico-caixa');
const $graficoValor = document.getElementById('grafico-valor');
const $graficoDetalhe = document.getElementById('grafico-detalhe');
const $graficoPeriodos = document.getElementById('grafico-periodos');

/* Estado do gráfico: a série inteira chega uma vez; trocar de período só recorta e redesenha (sem nova ida ao servidor). */
let serieCompleta = [];
let resumoAtual = null;
let periodoAtual = periodoDaChave('1m');
let formatarValor = formatarReais;

function sinalDe(n) {
  return n > 0 ? '+' : n < 0 ? '−' : '';
}

/** Cabeçalho do gráfico: o valor de hoje e a variação do período; com o dedo no gráfico, o valor e a data daquele dia. */
function atualizarCabecalhoDoGrafico(ponto) {
  const hoje = hojeLocal();
  if (ponto) {
    $graficoValor.textContent = formatarValor(ponto.valor);
    $graficoDetalhe.className = 'text--sm text--muted';
    $graficoDetalhe.textContent = [dataBr(ponto.data), Number(ponto.custo) > 0 ? `Pago: ${formatarValor(ponto.custo)}` : null].filter(Boolean).join(' · ');
    return;
  }

  $graficoValor.textContent = formatarValor(resumoAtual.valorAtual);
  const v = variacaoDoPeriodo(recortar(serieCompleta, periodoAtual, hoje), periodoAtual, hoje, resumoAtual.valorAtual);
  if (!v) {
    $graficoDetalhe.className = 'text--sm text--muted';
    $graficoDetalhe.textContent = 'Poucos dias de histórico neste período.';
    return;
  }
  const pct = v.percentual === null ? '' : ` (${sinalDe(v.delta)}${Math.abs(v.percentual).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%)`;
  $graficoDetalhe.className = `text--sm weight--semibold ${v.delta > 0 ? 'text--success' : v.delta < 0 ? 'text--danger' : 'text--muted'}`;
  $graficoDetalhe.textContent = `${sinalDe(v.delta)}${formatarValor(Math.abs(v.delta))}${pct} ${v.rotulo}`;
}

const grafico = criarGrafico($canvas, { aoSelecionar: atualizarCabecalhoDoGrafico });

function mostrarPeriodo() {
  const pontos = recortar(serieCompleta, periodoAtual, hojeLocal());
  grafico.definir(pontos);
  for (const botao of $graficoPeriodos.children) {
    const ativo = botao.dataset.periodo === periodoAtual.chave;
    botao.classList.toggle('botao--primario', ativo);
    botao.classList.toggle('botao--secundario', !ativo);
    botao.setAttribute('aria-pressed', String(ativo));
  }
  if (pontos.length < 2) {
    avisar($avisoGrafico, 'Poucos dias de histórico neste período — escolha um período maior.', 'info');
  } else {
    avisar($avisoGrafico, null);
  }
  const partes = ['Linha cheia: o valor da sua coleção.'];
  if (grafico.custoNoGrafico) partes.push('Linha tracejada: o que você pagou nas cartas com preço informado.');
  else if (grafico.temCusto) partes.push('O quanto você pagou aparece ao tocar no gráfico.');
  partes.push('A variação do período inclui as cartas que você adicionou nele.');
  $legenda.textContent = partes.join(' ');
  $legenda.classList.remove('hidden');
}

function montarSeletorDePeriodo() {
  limpar($graficoPeriodos);
  for (const p of PERIODOS) {
    const botao = el('button', 'botao botao--secundario botao--pequeno', p.rotulo);
    botao.type = 'button';
    botao.dataset.periodo = p.chave;
    botao.addEventListener('click', () => {
      periodoAtual = p;
      mostrarPeriodo();
    });
    $graficoPeriodos.append(botao);
  }
}

function desenharGrafico(serie, resumo) {
  serieCompleta = serie;
  resumoAtual = resumo;
  formatarValor = resumo.moeda === 'BRL' ? formatarReais : dolar;
  $legenda.classList.add('hidden');

  // Sem 2 dias de histórico não há linha: o valor de hoje continua na tela, e o gráfico some em vez de ficar vazio.
  if (serie.length < 2) {
    $graficoCaixa.classList.add('hidden');
    $graficoPeriodos.classList.add('hidden');
    grafico.definir([]);
    $graficoValor.textContent = formatarValor(resumo.valorAtual);
    $graficoDetalhe.className = 'text--sm text--muted';
    $graficoDetalhe.textContent = resumo.totalItens
      ? 'A variação e o gráfico aparecem depois de alguns dias: o histórico é construído dia a dia.'
      : 'Adicione sua primeira carta para acompanhar o valor.';
    avisar($avisoGrafico, null);
    return;
  }

  // Na primeira vez (ou se o período escolhido ficou vazio) abre no menor período que já tem uma linha para mostrar.
  if (!$graficoPeriodos.children.length) {
    montarSeletorDePeriodo();
    periodoAtual = periodoDaChave(periodoInicial(serie, hojeLocal()));
  }
  $graficoCaixa.classList.remove('hidden');
  $graficoPeriodos.classList.remove('hidden');
  mostrarPeriodo();
}

/** As cartas de maior valor, como na abertura: nome, estado/versão, preço da unidade e a variação desde o último registro. */
function mostrarMaisValiosas(itens) {
  limpar($listaValiosas);
  const primeiras = maisValiosas(itens);
  $valiosas.classList.toggle('hidden', primeiras.length === 0);
  for (const item of primeiras) {
    const linha = el('a', 'valiosa flex items--center justify--content--between gap--3', '');
    linha.href = `/carta/?id=${encodeURIComponent(item.carta_id)}`;

    const nome = el('span', 'flex flex--col valiosa--nome', '');
    const detalhes = [item.condicao, item.variante ? rotuloDaVariante(item.variante) : null].filter(Boolean).join(' • ');
    nome.append(el('span', 'text--sm weight--semibold valiosa--titulo', item.nome), el('span', 'text--xs text--muted', detalhes || item.set_nome || ''));

    const valor = el('span', 'flex flex--col items--end nao--encolhe', '');
    valor.append(el('span', 'text--sm weight--semibold', preco(item.preco_estimado_usd ?? item.preco_mercado_usd)));
    const pct = item.variacao?.percentual;
    if (Number.isFinite(pct)) {
      const texto = `${sinalDe(pct)}${Math.abs(pct).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
      const marca = el('span', `text--xs ${pct > 0 ? 'text--success' : pct < 0 ? 'text--danger' : 'text--muted'}`, texto);
      marca.title = `Variação desde ${dataSimples(item.variacao.desde)}`;
      valor.append(marca);
    }

    linha.append(nome, valor);
    $listaValiosas.append(linha);
  }
}

/** Desenha a tela com os dados (do guardado nesta aba ou do servidor). Pode rodar duas vezes: cada parte se refaz inteira. */
function desenhar({ resumo, colecao, ficharios }) {
  const formatar = resumo.moeda === 'BRL' ? formatarReais : dolar;
  $valorCusto.textContent = formatar(resumo.custo);
  $valorGanho.textContent = formatar(resumo.ganho);
  $notaCambio.textContent = notaDoCambio();
  $valorGanho.classList.toggle('text--success', resumo.ganho >= 0);
  $valorGanho.classList.toggle('text--danger', resumo.ganho < 0);

  // Sem nenhum preço pago, "Custo R$ 0,00" e "Ganho R$ 0,00" só ocupam espaço: fica apenas o convite para informar.
  $resumo.classList.toggle('hidden', resumo.itensSemCusto >= resumo.totalItens);

  // Carta sem preço pago fica fora do custo e do ganho (senão o valor inteiro viraria lucro): a tela diz isso e pede o preço.
  if (resumo.itensSemCusto > 0) {
    const n = resumo.itensSemCusto;
    $notaCusto.textContent = `${n} ${n === 1 ? 'carta está' : 'cartas estão'} sem preço pago e ${n === 1 ? 'ficou' : 'ficaram'} fora do custo e do ganho. Abra a carta no seu fichário e informe o preço para o resultado ficar completo.`;
    $notaCusto.classList.remove('hidden');
  } else {
    $notaCusto.classList.add('hidden');
  }

  desenharGrafico(resumo.serie, resumo);
  mostrarMaisValiosas(colecao.itens);

  // As cartas moram nos fichários: aqui só as pastas dos gerais, como atalho.
  limpar($pastas);
  ficharios.filter((f) => f.tipo === 'geral').forEach((f) => $pastas.append(criarPasta(f)));
  if (!colecao.itens.length) avisar($avisoLista, 'Você ainda não adicionou nenhuma carta. Toque em "+ Adicionar carta" e busque a sua primeira.', 'info');
  else avisar($avisoLista, null);
}

async function carregar() {
  try {
    // A cotação precisa estar carregada antes de desenhar (o preço de cada carta é convertido na tela).
    await carregarCambio();
    const dados = {};
    const juntar = (chave) => (valor) => {
      dados[chave] = valor;
      if (dados.resumo && dados.colecao && dados.ficharios) desenhar(dados);
    };
    // Cada resposta usa o que a aba já viu na última vez (a tela aparece pronta) e se corrige quando o servidor confirma.
    await Promise.all([
      apiRapida('/colecao/resumo', juntar('resumo')),
      apiRapida('/colecao', juntar('colecao')),
      apiRapida('/fichario/pessoais', (r) => juntar('ficharios')(r.fichariosPessoais)),
    ]);
  } catch (erro) {
    avisar($avisoLista, erro.message);
  } finally {
    // Sem cartas (ou com erro) a caixa de "Mais valiosas" não fica vazia na tela.
    if (!$listaValiosas.children.length) $valiosas.classList.add('hidden');
    // Dados na tela: o esqueleto sai e o conteúdo entra com um fade curto. Só na primeira vez.
    const $conteudo = document.getElementById('conteudo');
    if ($conteudo.classList.contains('carregando')) $conteudo.classList.replace('carregando', 'surgindo');
    fecharAbertura();
  }
}

carregar();
