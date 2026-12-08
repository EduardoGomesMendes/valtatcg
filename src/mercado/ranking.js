/*
  As regras do painel do mercado, sem banco e sem rede (por isso testáveis).
  Cada função recebe as linhas de mercado_carta e devolve a lista já ordenada.
*/

/** Abaixo disto (euro, média de 30 dias) a carta "sobe 50%" porque foi de 4 para 6 centavos: é ruído, não mercado. */
export const PRECO_MINIMO_EUR = 3;
/** Variação menor que isto não é movimento: é a oscilação normal de um dia para o outro. */
export const VARIACAO_MINIMA = 0.03;
/** Dado que a própria fonte não atualiza há mais que isto não entra: melhor um painel menor do que um "em alta" velho. */
export const DIAS_DE_VALIDADE = 4;

const DIA_MS = 86_400_000;

/** "2026-11-10T23:49:36.534Z" (da fonte) → ainda vale? Ilegível conta como vencido. */
export function estaFresco(texto, agora = Date.now()) {
  const t = Date.parse(texto ?? '');
  return Number.isFinite(t) && agora - t <= DIAS_DE_VALIDADE * DIA_MS;
}

/** Variação da média de 7 dias frente à de 30 (0,12 = subiu 12%); null se a carta não tem os dois números. */
export function variacaoDe(linha) {
  if (!(linha?.cm_media7_eur > 0) || !(linha?.cm_media30_eur > 0)) return null;
  return linha.cm_media7_eur / linha.cm_media30_eur - 1;
}

function comVariacao(linhas, agora) {
  return linhas
    .filter((l) => l.cm_media30_eur >= PRECO_MINIMO_EUR && estaFresco(l.cm_atualizado_em, agora))
    .map((l) => ({ linha: l, variacao: variacaoDe(l) }))
    .filter((x) => x.variacao !== null);
}

/** As que mais subiram (média de 7 dias contra a de 30). */
export function emAlta(linhas, { limite = 6, agora = Date.now() } = {}) {
  return comVariacao(linhas, agora)
    .filter((x) => x.variacao >= VARIACAO_MINIMA)
    .sort((a, b) => b.variacao - a.variacao)
    .slice(0, limite);
}

/** As que mais caíram. */
export function emQueda(linhas, { limite = 6, agora = Date.now() } = {}) {
  return comVariacao(linhas, agora)
    .filter((x) => x.variacao <= -VARIACAO_MINIMA)
    .sort((a, b) => a.variacao - b.variacao)
    .slice(0, limite);
}

/** As de maior preço de mercado hoje, entre as que o sistema acompanha. */
export function maisValiosas(linhas, { limite = 8, agora = Date.now() } = {}) {
  return linhas
    .filter((l) => l.preco_usd > 0 && estaFresco(l.tcg_atualizado_em, agora))
    .sort((a, b) => b.preco_usd - a.preco_usd)
    .slice(0, limite)
    .map((linha) => ({ linha, variacao: variacaoDe(linha) }));
}

/*
  Ranking de VALORIZAÇÃO por período, para a tela Coleção ("o que mais subiu no mercado", não só nas cartas da pessoa).
  Cada período compara uma média recente com uma base mais antiga, e cada um diz o que mede:
    1d  média de hoje contra a média dos últimos 7 dias (Cardmarket, euro)
    7d  média dos últimos 7 dias contra a dos últimos 30 (Cardmarket, euro): é a mesma conta do "Em alta" da home
    30d preço de hoje contra o preço de 30 dias atrás (TCGplayer, dólar), pelo histórico que o job guarda todo dia;
        só existe para a carta que já tem esse histórico (por isso o período pode estar "ainda juntando dados")
  O piso de preço evita que "de 4 para 6 centavos" vire +50%; no de 1 dia ele é maior, porque a média de um dia só é
  feita de poucas vendas e oscila mais.
*/
export const PERIODOS = {
  '1d': {
    rotulo: '24 horas',
    base: 'Média de hoje contra a média dos últimos 7 dias, no Cardmarket (mercado europeu). Só cartas com média acima de € 10: a média de um dia vem de poucas vendas.',
    minimoEur: 10,
  },
  '7d': {
    rotulo: '7 dias',
    base: 'Média dos últimos 7 dias contra a dos últimos 30, no Cardmarket (mercado europeu). Só cartas com média acima de € 3.',
    minimoEur: PRECO_MINIMO_EUR,
  },
  '30d': {
    rotulo: '30 dias',
    base: 'Preço de hoje contra o de 30 dias atrás, no TCGplayer (mercado americano), pelo histórico que o ValtaTCG guarda todo dia. Só cartas que valiam mais de US$ 3 naquela data.',
    minimoUsd: 3,
  },
};

/** Quantos dias além dos 30 ainda aceitamos como "30 dias atrás" (o job pode ter pulado um dia). */
const FOLGA_DO_HISTORICO_DIAS = 4;

/** A variação de uma linha num período, ou null se ela não tem os números para isso. */
function variacaoNoPeriodo(linha, periodo, historico, agora) {
  const def = PERIODOS[periodo];
  if (periodo === '30d') {
    if (!(linha.preco_usd > 0)) return null;
    // O registro mais recente que tenha pelo menos 30 dias (e no máximo 30 + folga): a base da comparação.
    const alvoMax = new Date(agora - 30 * DIA_MS).toISOString().slice(0, 10);
    const alvoMin = new Date(agora - (30 + FOLGA_DO_HISTORICO_DIAS) * DIA_MS).toISOString().slice(0, 10);
    const base = (historico?.get(linha.id) ?? []).filter((h) => h.data <= alvoMax && h.data >= alvoMin).at(-1);
    if (!base || !(base.preco_usd >= def.minimoUsd)) return null;
    return linha.preco_usd / base.preco_usd - 1;
  }
  if (periodo === '7d') {
    if (!(linha.cm_media30_eur >= def.minimoEur)) return null;
    return variacaoDe(linha);
  }
  // 1d
  if (!(linha.cm_media1_eur > 0) || !(linha.cm_media7_eur >= def.minimoEur)) return null;
  return linha.cm_media1_eur / linha.cm_media7_eur - 1;
}

/**
 * As cartas que mais subiram no período. O dado precisa estar fresco (a fonte atualizou há até 4 dias): melhor lista
 * menor do que "valorizou" velho. `historico` só é usado no período de 30 dias (Map id → [{ data, preco_usd }] em ordem).
 */
export function maisValorizadas(linhas, periodo, { limite = 10, agora = Date.now(), historico = null } = {}) {
  if (!Object.hasOwn(PERIODOS, periodo)) throw new Error('período inválido');
  const fresco = (l) => estaFresco(periodo === '30d' ? l.tcg_atualizado_em : l.cm_atualizado_em, agora);
  return linhas
    .filter(fresco)
    .map((linha) => ({ linha, variacao: variacaoNoPeriodo(linha, periodo, historico, agora) }))
    .filter((x) => x.variacao !== null && x.variacao >= VARIACAO_MINIMA)
    .sort((a, b) => b.variacao - a.variacao)
    .slice(0, limite);
}
