import { api, avisar, avisarComAssinatura, el, limpar, prepararCabecalho } from './api.js';
import { formatarReais } from './moeda.js';

/*
  Lacrados: o registro dos produtos fechados da pessoa (valores por unidade, em reais).
  Todo texto vem para a tela por textContent: nome e observação digitados nunca viram HTML.
  Quem decide quem pode cadastrar é o servidor; aqui só se esconde o que a pessoa não pode usar.
*/

prepararCabecalho();

const $aviso = document.getElementById('aviso-lacrados');
const $form = document.getElementById('form-lacrado');
const $avisoForm = document.getElementById('aviso-form');
const $lista = document.getElementById('lista-lacrados');

let dados = null; // { itens, resumo, podeEditar, tipos, idiomas }
let editandoId = null;

const quantas = (n, singular, plural) => `${n} ${n === 1 ? singular : plural}`;

function desenharResumo() {
  const { resumo } = dados;
  document.getElementById('res-itens').textContent = String(resumo.itens);
  document.getElementById('res-unidades').textContent = String(resumo.unidades);
  document.getElementById('res-investido').textContent = resumo.itens && resumo.investidoBrl > 0 ? formatarReais(resumo.investidoBrl) : '—';
  document.getElementById('res-valor').textContent = resumo.itens && resumo.valorAtualBrl > 0 ? formatarReais(resumo.valorAtualBrl) : '—';

  const $diferenca = document.getElementById('res-diferenca');
  const temComparavel = resumo.investidoComparavelBrl > 0 || resumo.valorComparavelBrl > 0;
  $diferenca.textContent = temComparavel ? `${resumo.diferencaBrl > 0 ? '+' : ''}${formatarReais(resumo.diferencaBrl)}` : '—';
  $diferenca.classList.toggle('text--success', temComparavel && resumo.diferencaBrl > 0);
  $diferenca.classList.toggle('text--danger', temComparavel && resumo.diferencaBrl < 0);

  // Quem não tem preço pago ou valor atual fica fora dessa conta, e a tela diz isso em vez de contar como zero.
  const notas = [];
  if (resumo.semPrecoPago) notas.push(`${quantas(resumo.semPrecoPago, 'produto sem preço pago', 'produtos sem preço pago')} não entra no investido`);
  if (resumo.semValorAtual) notas.push(`${quantas(resumo.semValorAtual, 'produto sem valor atual', 'produtos sem valor atual')} não entra no valor atual`);
  if (temComparavel && (resumo.semPrecoPago || resumo.semValorAtual)) notas.push('a diferença compara só os que têm os dois valores');
  document.getElementById('res-nota').textContent = notas.length ? `${notas.join('; ')}.` : '';
}

function textoDoItem(item) {
  const partes = [dados.tipos[item.tipo] ?? item.tipo];
  if (item.colecao) partes.push(item.colecao);
  partes.push(dados.idiomas[item.idioma] ?? item.idioma);
  return partes.join(' · ');
}

function cartaoDoItem(item) {
  const cartao = el('article', 'cartao p--4 flex flex--col gap--2', '');
  cartao.append(el('span', 'text--md weight--semibold', item.nome));
  cartao.append(el('span', 'text--sm text--muted', textoDoItem(item)));

  const numeros = el('div', 'flex flex--wrap gap--4', '');
  const campo = (rotulo, valor) => {
    const caixa = el('div', 'flex flex--col gap--1', '');
    caixa.append(el('span', 'rotulo', rotulo), el('span', 'text--sm weight--semibold', valor));
    numeros.append(caixa);
  };
  campo('Quantidade', String(item.quantidade));
  campo('Pago (cada)', item.precoPagoBrl === null ? '—' : formatarReais(item.precoPagoBrl));
  campo('Valor atual (cada)', item.valorAtualBrl === null ? '—' : formatarReais(item.valorAtualBrl));
  if (item.compradoEm) campo('Comprado em', item.compradoEm.split('-').reverse().join('/'));
  cartao.append(numeros);
  if (item.observacao) cartao.append(el('span', 'text--xs text--muted', item.observacao));

  if (dados.podeEditar) {
    const acoes = el('div', 'flex gap--2', '');
    const editar = el('button', 'botao botao--secundario botao--pequeno', 'Editar');
    editar.type = 'button';
    editar.addEventListener('click', () => abrirFormulario(item));
    const apagar = el('button', 'botao botao--secundario botao--pequeno', 'Apagar');
    apagar.type = 'button';
    apagar.addEventListener('click', () => apagarItem(item, apagar));
    acoes.append(editar, apagar);
    cartao.append(acoes);
  }
  return cartao;
}

function desenharLista() {
  limpar($lista);
  if (!dados.itens.length) {
    $lista.append(el('p', 'text--sm text--muted', dados.podeEditar
      ? 'Você ainda não registrou nenhum produto. Toque em "Adicionar produto".'
      : 'Nenhum produto registrado.'));
    return;
  }
  dados.itens.forEach((item) => $lista.append(cartaoDoItem(item)));
}

function preencherOpcoes(select, opcoes) {
  limpar(select);
  for (const [valor, rotulo] of Object.entries(opcoes)) {
    const opcao = document.createElement('option');
    opcao.value = valor;
    opcao.textContent = rotulo;
    select.append(opcao);
  }
}

/** Abre o formulário vazio (novo) ou preenchido com o produto (editar). */
function abrirFormulario(item = null) {
  editandoId = item?.id ?? null;
  document.getElementById('titulo-form').textContent = item ? 'Editar produto' : 'Novo produto';
  const f = $form.elements;
  f.nome.value = item?.nome ?? '';
  f.tipo.value = item?.tipo ?? Object.keys(dados.tipos)[0];
  f.idioma.value = item?.idioma ?? 'pt';
  f.colecao.value = item?.colecao ?? '';
  f.quantidade.value = String(item?.quantidade ?? 1);
  f.precoPagoBrl.value = item?.precoPagoBrl === null || item?.precoPagoBrl === undefined ? '' : String(item.precoPagoBrl).replace('.', ',');
  f.valorAtualBrl.value = item?.valorAtualBrl === null || item?.valorAtualBrl === undefined ? '' : String(item.valorAtualBrl).replace('.', ',');
  f.compradoEm.value = item?.compradoEm ?? '';
  f.observacao.value = item?.observacao ?? '';
  avisar($avisoForm, null);
  $form.classList.remove('hidden');
  f.nome.focus();
}

function fecharFormulario() {
  $form.classList.add('hidden');
  editandoId = null;
}

function corpoDoFormulario() {
  const f = $form.elements;
  return {
    nome: f.nome.value,
    tipo: f.tipo.value,
    idioma: f.idioma.value,
    colecao: f.colecao.value,
    quantidade: Number(f.quantidade.value),
    precoPagoBrl: f.precoPagoBrl.value.trim(),
    valorAtualBrl: f.valorAtualBrl.value.trim(),
    compradoEm: f.compradoEm.value,
    observacao: f.observacao.value,
  };
}

async function recarregar() {
  dados = await api('/lacrados');
  desenharResumo();
  desenharLista();
}

async function salvar(evento) {
  evento.preventDefault();
  const botao = document.getElementById('btn-salvar');
  botao.disabled = true;
  avisar($avisoForm, null);
  try {
    const corpo = JSON.stringify(corpoDoFormulario());
    if (editandoId) await api(`/lacrados/${editandoId}`, { method: 'PATCH', body: corpo });
    else await api('/lacrados', { method: 'POST', body: corpo });
    fecharFormulario();
    await recarregar();
  } catch (erro) {
    avisarComAssinatura($avisoForm, erro);
  } finally {
    botao.disabled = false;
  }
}

async function apagarItem(item, botao) {
  if (!window.confirm(`Apagar "${item.nome}" do seu registro de lacrados?`)) return;
  botao.disabled = true;
  avisar($aviso, null);
  try {
    await api(`/lacrados/${item.id}`, { method: 'DELETE' });
    await recarregar();
  } catch (erro) {
    avisarComAssinatura($aviso, erro);
    botao.disabled = false;
  }
}

async function abrir() {
  try {
    dados = await api('/lacrados');
  } catch (erro) {
    avisar($aviso, erro.message);
    return;
  }
  preencherOpcoes($form.elements.tipo, dados.tipos);
  preencherOpcoes($form.elements.idioma, dados.idiomas);
  // Quem não assina vê o convite; o que registrou antes de cancelar continua na lista, só para olhar.
  document.getElementById('convite-assinar').classList.toggle('hidden', dados.podeEditar);
  document.getElementById('barra-adicionar').classList.toggle('hidden', !dados.podeEditar);
  desenharResumo();
  desenharLista();
}

document.getElementById('btn-adicionar').addEventListener('click', () => abrirFormulario());
document.getElementById('btn-cancelar').addEventListener('click', fecharFormulario);
$form.addEventListener('submit', salvar);

document.getElementById('btn-sair')?.addEventListener('click', async () => {
  await api('/sair', { method: 'POST' }).catch(() => {});
  window.location.href = '/entrar/';
});

abrir();
