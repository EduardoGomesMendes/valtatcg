import { el } from './api.js';
import { icone } from './icones.js';

/*
  O cartão de carta em grade (estilo dos apps de coleção): imagem grande com cantos redondos, nome, conjunto e número,
  preço em destaque e variação. A busca, o fichário geral e os fichários de coleção/Pokémon desenham a carta por aqui,
  para as telas nunca divergirem. Todo texto entra por textContent: nome de carta nunca vira HTML.
*/

const formatarPct = (p) => `${p > 0 ? '+' : p < 0 ? '−' : ''}${Math.abs(p).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

/** A imagem entra com fade quando termina de carregar (e já aparece se estava no cache do navegador). */
function imagemDaCarta(src, alt) {
  const img = document.createElement('img');
  img.alt = alt;
  img.loading = 'lazy';
  img.decoding = 'async';
  const mostrar = () => img.classList.add('carregada');
  img.addEventListener('load', mostrar, { once: true });
  if (src) img.src = src;
  if (img.complete && img.naturalWidth > 0) mostrar();
  return img;
}

/** Quanto o estado de conservação pesa: 0 = perfeita (verde) ... 4 = danificada (vermelho). Define a cor do selo do cartão. */
const NIVEL_DO_ESTADO = { Mint: 0, 'Near Mint': 0, 'Lightly Played': 1, 'Moderately Played': 2, 'Heavily Played': 3, Damaged: 4 };

/** "+3,2%" em verde ou vermelho; sem histórico, nada (o espaço fica para o preço). */
export function chipDeVariacao(variacao) {
  const pct = variacao?.percentual;
  if (!Number.isFinite(pct)) return null;
  const chip = el('span', `tile--variacao ${pct > 0 ? 'text--success' : pct < 0 ? 'text--danger' : 'text--muted'}`, formatarPct(pct));
  if (variacao.desde) chip.title = `Variação desde ${variacao.desde}`;
  return chip;
}

/**
 * @param {object} o
 * @param {string} o.imagem        endereço da imagem pequena
 * @param {string} o.nome
 * @param {string} [o.meta]        "Conjunto · #25"
 * @param {string} [o.preco]       preço já formatado
 * @param {object} [o.variacao]    { percentual, desde }
 * @param {string} [o.detalhe]     segunda linha pequena (a versão)
 * @param {string} [o.estado]      estado de conservação ("Near Mint"): selo pequeno, de verde a vermelho conforme o dano
 * @param {string} [o.selo]        selo no canto da imagem ("×2")
 * @param {boolean} [o.seloOk]     selo em verde ("✓ tenho")
 * @param {boolean} [o.esmaecida]  carta que a pessoa não tem (fichário de coleção)
 * @param {string} [o.href]        a imagem vira link (sem aoAbrir)
 * @param {() => void} [o.aoAbrir] a imagem vira botão que abre a carta
 * @param {{ rotulo: string, icone?: string, aoClicar: (botao: HTMLButtonElement) => void }} [o.acao] botão redondo sobre a imagem
 * @param {Node} [o.rodape]        algo abaixo do texto (botão de texto, aviso)
 */
export function criarTile(o) {
  const raiz = el('article', `tile${o.esmaecida ? ' tile--esmaecida' : ''}`, '');

  const moldura = o.aoAbrir ? el('button', 'tile--imagem', '') : el('a', 'tile--imagem', '');
  if (o.aoAbrir) {
    moldura.type = 'button';
    moldura.setAttribute('aria-label', `Abrir ${o.nome}`);
    moldura.addEventListener('click', o.aoAbrir);
  } else if (o.href) {
    moldura.href = o.href;
    moldura.setAttribute('aria-label', `Ver ${o.nome}`);
  }
  moldura.append(imagemDaCarta(o.imagem, o.nome));

  const selo = el('span', `tile--selo${o.seloOk ? ' tile--selo--ok' : ''}`, o.selo ?? '');
  selo.classList.toggle('hidden', !o.selo);
  moldura.append(selo);

  let botao = null;
  if (o.acao) {
    // O botão fica FORA do link/botão da imagem (um dentro do outro não é HTML válido): a raiz é quem posiciona os dois.
    botao = el('button', 'tile--acao', '');
    botao.type = 'button';
    botao.setAttribute('aria-label', o.acao.rotulo);
    botao.append(icone(o.acao.icone ?? 'mais', 22));
    botao.addEventListener('click', () => o.acao.aoClicar(botao));
  }

  // Posição relativa na raiz da imagem + o botão ao lado dela, sobrepostos pelo CSS (.tile--moldura).
  const caixa = el('div', 'tile--moldura', '');
  caixa.append(moldura);
  if (botao) caixa.append(botao);
  raiz.append(caixa);

  const corpo = el('div', 'tile--corpo', '');
  corpo.append(el('span', 'tile--nome', o.nome));
  if (o.meta) corpo.append(el('span', 'tile--meta', o.meta));
  if (o.detalhe) corpo.append(el('span', 'tile--meta', o.detalhe));
  if (o.estado) {
    const nivel = NIVEL_DO_ESTADO[o.estado];
    const chipEstado = el('span', `tile--estado${nivel === undefined ? '' : ` tile--estado--${nivel}`}`, o.estado);
    chipEstado.title = `Estado de conservação: ${o.estado}`;
    corpo.append(chipEstado);
  }
  const linha = el('div', 'tile--linha', '');
  if (o.preco) linha.append(el('span', 'tile--preco', o.preco));
  const chip = chipDeVariacao(o.variacao);
  if (chip) linha.append(chip);
  if (linha.children.length) corpo.append(linha);
  raiz.append(corpo);

  if (o.rodape) {
    const rodape = el('div', 'tile--rodape', '');
    rodape.append(o.rodape);
    raiz.append(rodape);
  }

  return {
    raiz,
    botao,
    /** Troca o selo da imagem (ex.: "×3" depois de somar); vazio esconde. */
    definirSelo(texto) {
      selo.textContent = texto ?? '';
      selo.classList.toggle('hidden', !texto);
    },
  };
}

/** N cartões pulsando no lugar dos resultados, enquanto a busca responde. */
export function esqueletosDeTile(quantidade = 6) {
  const lista = [];
  for (let i = 0; i < quantidade; i += 1) {
    const raiz = el('article', 'tile tile--esqueleto', '');
    raiz.setAttribute('aria-hidden', 'true');
    raiz.append(el('div', 'tile--imagem', ''));
    const corpo = el('div', 'tile--corpo', '');
    corpo.append(el('span', 'tile--bloco', ''), el('span', 'tile--bloco tile--bloco--curto', ''));
    raiz.append(corpo);
    lista.push(raiz);
  }
  return lista;
}
