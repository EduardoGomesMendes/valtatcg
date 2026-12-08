import { api, avisar, el } from './api.js';
import { preco } from './moeda.js';
import { icone } from './icones.js';
import { rotuloDaVariante } from './opcoes-carta.js';
import { formularioEdicao, linhaDoGanho } from './formulario-item.js';

/*
  A "folha" de uma carta que a pessoa tem: sobe de baixo (celular) ou abre ao centro (computador) com a imagem, o valor e o
  formulário para informar versão, estado, preço pago e data — o lugar das especificações, já que o "+" da busca só guarda a carta.
  Usa <dialog>: o navegador cuida do foco, do Esc e do fundo escurecido.
*/

/** @param {object} item linha da coleção (GET /colecao) @param {{ aoMudar: () => void }} o chamado depois de salvar ou remover */
export function abrirFolhaDoItem(item, { aoMudar }) {
  const dialogo = document.createElement('dialog');
  dialogo.className = 'folha';
  dialogo.setAttribute('aria-label', item.nome ?? 'Carta');

  const corpo = el('div', 'folha--corpo', '');

  const cabeca = el('div', 'folha--cabeca', '');
  const img = document.createElement('img');
  img.className = 'folha--imagem';
  img.alt = item.nome ?? 'carta';
  if (item.imagem_pequena) img.src = item.imagem_pequena;
  cabeca.append(img);

  const texto = el('div', 'flex flex--col gap--1 flex--1', '');
  texto.append(el('h2', 'text--md weight--semibold', item.nome));
  texto.append(el('span', 'text--xs text--muted', [item.set_nome, item.numero ? `#${item.numero}` : null].filter(Boolean).join(' · ')));
  texto.append(el('span', 'text--lg weight--bold', preco(item.preco_estimado_usd ?? item.preco_mercado_usd)));
  const detalhes = [`Qtd: ${item.quantidade}`];
  if (item.variante) detalhes.push(rotuloDaVariante(item.variante));
  if (item.condicao) detalhes.push(item.condicao);
  texto.append(el('span', 'text--xs text--muted', detalhes.join(' · ')));
  const ganho = linhaDoGanho(item);
  if (ganho) texto.append(ganho);
  const ver = el('a', 'text--xs weight--semibold', 'Ver a carta e o histórico de preço');
  ver.href = `/carta/?id=${encodeURIComponent(item.carta_id)}`;
  texto.append(ver);
  cabeca.append(texto);

  const fechar = el('button', 'botao botao--secundario botao--pequeno folha--fechar', '');
  fechar.type = 'button';
  fechar.setAttribute('aria-label', 'Fechar');
  fechar.append(icone('fechar', 18));
  fechar.addEventListener('click', () => dialogo.close());
  cabeca.append(fechar);
  corpo.append(cabeca);

  const form = formularioEdicao(item, (salvou) => {
    dialogo.close();
    if (salvou) aoMudar();
  });
  corpo.append(form);

  const aviso = el('p', 'hidden text--xs', '');
  const remover = el('button', 'botao botao--perigo botao--pequeno self--start', 'Remover da coleção');
  remover.type = 'button';
  remover.addEventListener('click', async () => {
    if (!window.confirm(`Remover "${item.nome}" da sua coleção?`)) return;
    remover.disabled = true;
    try {
      await api(`/colecao/${item.id}`, { method: 'DELETE' });
      dialogo.close();
      aoMudar();
    } catch (erro) {
      avisar(aviso, erro.message);
      remover.disabled = false;
    }
  });
  corpo.append(aviso, remover);

  dialogo.append(corpo);
  // Toque no fundo escurecido fecha (o alvo é o próprio <dialog>, que não tem margem interna).
  dialogo.addEventListener('click', (ev) => { if (ev.target === dialogo) dialogo.close(); });
  dialogo.addEventListener('close', () => dialogo.remove());
  document.body.append(dialogo);
  dialogo.showModal();
}
