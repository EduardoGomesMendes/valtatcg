import { el } from './api.js';

/*
  Aviso curto no pé da tela, acima da barra de baixo (aparece mesmo com a página rolada). Um por vez: o novo troca o antigo.
  Todo texto entra por textContent.
*/

let atual = null;
let relogio = null;

/** @param {string} texto @param {{ rotulo: string, href: string }} [acao] link opcional ("Abrir") */
export function mostrarToast(texto, acao = null) {
  atual?.remove();
  clearTimeout(relogio);

  const toast = el('div', 'toast', '');
  toast.setAttribute('role', 'status');
  toast.append(el('span', 'toast--texto', texto));
  if (acao) {
    const link = el('a', 'toast--acao', acao.rotulo);
    link.href = acao.href;
    toast.append(link);
  }
  document.body.append(toast);
  atual = toast;

  relogio = setTimeout(() => {
    toast.classList.add('toast--saindo');
    setTimeout(() => { toast.remove(); if (atual === toast) atual = null; }, 220);
  }, 3200);
}
