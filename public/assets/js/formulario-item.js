import { api, avisarComAssinatura, el } from './api.js';
import { cambioAtual, formatarReais } from './moeda.js';
import { VARIANTES, campoFichario, campoSelect, campoEstado, campoComRotulo, campoPreco, campoData } from './opcoes-carta.js';

/*
  O formulário de uma carta que a pessoa tem (quantidade, versão, estado, fichário, preço pago e data) e as contas de ganho.
  Mora aqui para o fichário (onde as cartas ficam) e qualquer outra tela usarem o mesmo, sem divergir.
*/

/** Preço pago por unidade, em reais: o que foi informado em reais, ou o antigo em dólar pela cotação de hoje. */
export function pagoPorCartaBrl(item) {
  if (item.preco_pago_brl !== null && item.preco_pago_brl !== undefined) return item.preco_pago_brl;
  const cotacao = cambioAtual();
  if (item.preco_pago_usd !== null && item.preco_pago_usd !== undefined && cotacao) return item.preco_pago_usd * cotacao.usdBrl;
  return null;
}

/** "+R$ 12,00 (+25,00%)" em verde ou vermelho: quanto a carta rendeu (ou perdeu) frente ao que foi pago. */
export function linhaDoGanho(item) {
  const cotacao = cambioAtual();
  const pago = pagoPorCartaBrl(item);
  const unitario = item.preco_estimado_usd ?? item.preco_mercado_usd;
  if (pago === null || !cotacao || unitario === null || unitario === undefined) return null;
  const custo = pago * item.quantidade;
  const valor = unitario * cotacao.usdBrl * item.quantidade;
  const delta = valor - custo;
  const sinal = delta > 0 ? '+' : delta < 0 ? '−' : '';
  const pct = custo > 0 ? ` (${sinal}${Math.abs((delta / custo) * 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%)` : '';
  const linha = el('span', `text--xs weight--semibold ${delta > 0 ? 'text--success' : delta < 0 ? 'text--danger' : 'text--muted'}`, `${sinal}${formatarReais(Math.abs(delta))}${pct}`);
  linha.title = `Valor atual ${formatarReais(valor)} contra ${formatarReais(custo)} pagos`;
  return linha;
}

export function formularioEdicao(item, aoSalvar) {
  const form = el('form', 'flex flex--col gap--2', '');

  const qtd = document.createElement('input');
  qtd.className = 'campo';
  qtd.type = 'number';
  qtd.name = 'quantidade';
  qtd.min = '1';
  qtd.max = '100000';
  qtd.required = true;
  qtd.value = String(item.quantidade);
  form.append(campoComRotulo('Quantidade', qtd));

  const variante = campoSelect('variante', VARIANTES, false);
  variante.value = item.variante ?? '';
  form.append(campoComRotulo('Variante', variante, 'A versão que você tem muda o preço da carta.'));

  form.append(campoEstado(item.condicao ?? ''));

  const campoGuardar = campoFichario(item.fichario_id);
  if (campoGuardar) form.append(campoGuardar);

  const pago = pagoPorCartaBrl(item);
  form.append(campoComRotulo('Preço pago por carta (R$)', campoPreco(pago === null ? null : Number(pago.toFixed(2))), 'Com ele calculamos o seu ganho ou perda.'));
  form.append(campoComRotulo('Data da compra', campoData(/^\d{4}-\d{2}-\d{2}$/.test(item.adquirido_em ?? '') ? item.adquirido_em : null)));

  const aviso = el('p', 'hidden text--xs', '');
  form.append(aviso);

  const acoes = el('div', 'flex gap--2', '');
  const salvar = el('button', 'botao botao--primario botao--pequeno flex--1', 'Salvar');
  salvar.type = 'submit';
  const cancelar = el('button', 'botao botao--secundario botao--pequeno', 'Cancelar');
  cancelar.type = 'button';
  cancelar.addEventListener('click', () => aoSalvar(false));
  acoes.append(salvar, cancelar);
  form.append(acoes);

  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    salvar.disabled = true;
    const dados = Object.fromEntries(new FormData(form).entries());
    try {
      await api(`/colecao/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          quantidade: Number(dados.quantidade),
          variante: dados.variante || null,
          condicao: dados.condicao || null,
          // O preço novo vale em reais; o antigo em dólar sai, para não haver dois custos para a mesma carta.
          precoPagoBrl: dados.precoPagoBrl === '' ? null : Number(dados.precoPagoBrl),
          precoPagoUsd: null,
          adquiridoEm: dados.adquiridoEm || null,
          // Só vai quando o campo existe (assinante com fichário): vazio tira a carta do fichário; ausente não mexe.
          ...(dados.ficharioId !== undefined ? { ficharioId: dados.ficharioId ? Number(dados.ficharioId) : null } : {}),
        }),
      });
      aoSalvar(true);
    } catch (erro) {
      avisarComAssinatura(aviso, erro);
      salvar.disabled = false;
    }
  });

  return form;
}

