import { el } from './api.js';
import { icone } from './icones.js';
import { preco } from './moeda.js';

/*
  A "pasta" de um fichário: capa com até três cartas, nome e o que importa de cada tipo (geral: cartas e valor;
  Pokémon e coleção: quanto já tem de quanto existe). Usada na tela Coleção e no Fichário, para os dois mostrarem igual.
  Todo texto entra por textContent. A moeda precisa estar carregada (carregarCambio) antes de chamar.
*/

const quantas = (n, singular, plural) => `${n} ${n === 1 ? singular : plural}`;
const ROTULO_DO_TIPO = { geral: 'Geral', pokemon: 'Pokémon', set: 'Coleção' };

/** @param {object} f item de GET /fichario/pessoais */
export function criarPasta(f) {
  const pasta = el('a', 'cartao pasta', '');
  pasta.href = `/fichario/?meu=${encodeURIComponent(f.id)}`;

  const capas = el('div', 'pasta--capas', '');
  const imagens = Array.isArray(f.capas) ? f.capas : [];
  if (imagens.length) {
    // Da menor para a maior carta de valor: a de maior valor fica por cima, no meio do leque.
    [...imagens].reverse().forEach((src) => {
      const img = document.createElement('img');
      img.className = 'pasta--capa';
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.src = src;
      capas.append(img);
    });
    if (imagens.length === 1) capas.classList.add('pasta--capas--uma');
  } else {
    capas.append(icone('fichario', 44));
  }
  pasta.append(capas);

  pasta.append(el('span', 'text--sm weight--semibold tile--nome', f.nome));
  pasta.append(el('span', 'pasta--selo', ROTULO_DO_TIPO[f.tipo] ?? 'Fichário'));

  if (f.tipo === 'geral') {
    const partes = [quantas(f.tenho, 'carta', 'cartas')];
    if (f.valorUsd > 0) partes.push(preco(f.valorUsd));
    pasta.append(el('span', 'text--xs text--muted', partes.join(' · ')));
    return pasta;
  }
  if (!f.baixado) {
    pasta.append(el('span', 'text--xs text--muted', 'Toque para carregar as cartas'));
    return pasta;
  }
  const completo = f.total > 0 && f.tenho >= f.total;
  pasta.append(el('span', `text--xs ${completo ? 'text--success weight--semibold' : 'text--muted'}`, completo ? `Completo · ${f.total} cartas` : `${f.tenho} de ${f.total} cartas`));
  const barra = document.createElement('progress');
  barra.className = 'progresso';
  barra.max = Math.max(1, f.total);
  barra.value = Math.min(f.tenho, barra.max);
  pasta.append(barra);
  return pasta;
}
