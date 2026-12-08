import { el, limpar } from './api.js';

/*
  "Cartas que mais valorizaram" (fim da tela Coleção): o mercado todo, não só as cartas da pessoa.
  O servidor calcula e diz o que cada período mede; aqui só se escolhe o período e se desenha.
  Tudo entra por textContent: nome de carta nunca vira HTML.
*/

const CHAVE_DO_PERIODO = 'valtatcg-valorizacao-periodo';
const PERIODOS_VALIDOS = ['1d', '7d', '30d'];

const $botoes = [...document.querySelectorAll('#valorizacao-periodos [data-periodo]')];
const $lista = document.getElementById('valorizacao-lista');
const $base = document.getElementById('valorizacao-base');
const $nota = document.getElementById('valorizacao-nota');

let periodo = (() => {
  try {
    const guardado = localStorage.getItem(CHAVE_DO_PERIODO);
    return PERIODOS_VALIDOS.includes(guardado) ? guardado : '7d';
  } catch {
    return '7d';
  }
})();
let pedido = 0; // só a resposta do último clique vale: trocar de período rápido não mistura listas

function dinheiro(valor, moeda) {
  if (typeof valor !== 'number') return 'sem preço';
  return valor.toLocaleString(moeda === 'BRL' ? 'pt-BR' : 'en-US', { style: 'currency', currency: moeda });
}

function cartaoDaCarta(carta, moeda) {
  const cartao = el('article', 'cartao painel--carta flex flex--col', '');
  if (carta.imagem) {
    const img = document.createElement('img');
    img.src = carta.imagem;
    img.alt = carta.nome;
    img.loading = 'lazy';
    img.className = 'imagem--carta';
    cartao.append(img);
  }
  const pct = carta.variacaoPct.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  cartao.append(el('span', 'text--md painel--variacao text--success', `+${pct}%`));
  cartao.append(el('span', 'text--sm weight--semibold carta--nome', carta.nome));
  cartao.append(el('span', 'text--xs text--muted carta--meta', [carta.colecao, carta.numero ? `#${carta.numero}` : null].filter(Boolean).join(' · ')));
  cartao.append(el('span', 'text--sm', dinheiro(carta.preco, moeda)));
  return cartao;
}

function marcarBotao(escolhido) {
  $botoes.forEach((b) => {
    const ativo = b.dataset.periodo === escolhido;
    b.classList.toggle('botao--primario', ativo);
    b.classList.toggle('botao--secundario', !ativo);
    b.setAttribute('aria-pressed', String(ativo));
  });
}

async function carregar() {
  const meu = ++pedido;
  marcarBotao(periodo);
  limpar($lista);
  $nota.textContent = '';
  $lista.append(el('p', 'text--sm text--muted', 'Carregando…'));
  try {
    const resposta = await fetch(`/api/mercado/valorizacao?periodo=${encodeURIComponent(periodo)}`, { credentials: 'same-origin' });
    if (!resposta.ok) throw new Error(`erro ${resposta.status}`);
    const dados = await resposta.json();
    if (meu !== pedido) return;

    limpar($lista);
    $base.textContent = dados.periodos.find((p) => p.id === periodo)?.base ?? '';
    if (dados.juntandoDados) {
      $lista.append(el('p', 'text--sm text--muted', `O histórico de 30 dias ainda está sendo montado (${dados.diasDeHistorico} de 30 dias guardados). Enquanto isso, veja 24 horas ou 7 dias.`));
    } else if (!dados.cartas.length) {
      $lista.append(el('p', 'text--sm text--muted', 'Nenhuma carta passou dos critérios neste período agora.'));
    } else {
      dados.cartas.forEach((c) => $lista.append(cartaoDaCarta(c, dados.moeda)));
    }
    const data = dados.atualizadoEm ? dados.atualizadoEm.slice(0, 10).split('-').reverse().join('/') : null;
    $nota.textContent = `Preços do Cardmarket e do TCGplayer, via TCGdex, consultados todo dia${data ? ` (última consulta: ${data})` : ''}. Cartas raras das coleções modernas que acompanhamos. São movimentos de mercado, não recomendação de compra ou venda.`;
  } catch {
    if (meu !== pedido) return;
    limpar($lista);
    $lista.append(el('p', 'text--sm text--muted', 'Não consegui carregar agora. Tente de novo em instantes.'));
  }
}

$botoes.forEach((b) => b.addEventListener('click', () => {
  if (b.dataset.periodo === periodo) return;
  periodo = b.dataset.periodo;
  try {
    localStorage.setItem(CHAVE_DO_PERIODO, periodo);
  } catch {
    // sem armazenamento (modo privado): a escolha vale só até recarregar.
  }
  carregar();
}));

carregar();
