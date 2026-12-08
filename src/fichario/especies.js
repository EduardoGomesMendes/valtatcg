import * as repo from './pessoais.repo.js';
import { criarLog } from '../logger.js';

const log = criarLog('fichario');

/*
  A lista dos Pokémon (número da Pokédex nacional + nome), para a pessoa criar um fichário escolhendo o nome em vez de
  decorar o número. Vem da PokeAPI (uma chamada traz todos) e fica guardada no banco: a lista só cresce a cada geração,
  então vale por semanas, e se a PokeAPI cair depois disso a tela segue com a que já tem.
*/

const DIAS_DA_LISTA = 30;
const DIA_MS = 86_400_000;
const URL_LISTA = 'https://pokeapi.co/api/v2/pokemon-species?limit=2000';

/** De onde vem a lista. É um objeto para os testes trocarem pela versão sem rede. */
export const fontes = {
  async listarEspecies() {
    const resposta = await fetch(URL_LISTA, { signal: AbortSignal.timeout(15_000) });
    if (!resposta.ok) throw new Error(`pokeapi respondeu ${resposta.status}`);
    const dados = await resposta.json();
    return (dados.results ?? []).map((r) => ({ nome: r.name, url: r.url }));
  },
};

// Nomes que não saem certo só trocando "-" por espaço e pondo maiúscula (o "-" faz parte do nome, ou há sinal próprio).
const NOMES_ESPECIAIS = new Map([
  ['nidoran-f', 'Nidoran ♀'], ['nidoran-m', 'Nidoran ♂'], ['farfetchd', "Farfetch'd"], ['sirfetchd', "Sirfetch'd"],
  ['mr-mime', 'Mr. Mime'], ['mime-jr', 'Mime Jr.'], ['mr-rime', 'Mr. Rime'], ['type-null', 'Type: Null'],
  ['ho-oh', 'Ho-Oh'], ['porygon-z', 'Porygon-Z'], ['jangmo-o', 'Jangmo-o'], ['hakamo-o', 'Hakamo-o'], ['kommo-o', 'Kommo-o'],
  ['flabebe', 'Flabébé'],
]);

export function nomeBonito(slug) {
  if (NOMES_ESPECIAIS.has(slug)) return NOMES_ESPECIAIS.get(slug);
  return slug.split('-').map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(' ');
}

/** O número da Pokédex vem do fim do endereço da espécie: ".../pokemon-species/6/" → 6. */
function pokedexDaUrl(url) {
  const m = /\/pokemon-species\/(\d{1,5})\/?$/.exec(String(url ?? ''));
  return m ? Number(m[1]) : null;
}

/** "AAAA-MM-DD HH:MM:SS" (UTC, como o banco guarda) → milissegundos; ilegível conta como nunca. */
function momento(texto) {
  const t = Date.parse(`${String(texto ?? '').replace(' ', 'T')}Z`);
  return Number.isNaN(t) ? 0 : t;
}

let emAndamento = null;

/** Garante a lista no banco. Só falha se não houver NADA guardado e a PokeAPI não responder. */
export function garantirEspecies() {
  const { quantidade, syncEm } = repo.situacaoDasEspecies();
  if (quantidade > 0 && Date.now() - momento(syncEm) <= DIAS_DA_LISTA * DIA_MS) return Promise.resolve();
  if (!emAndamento) {
    emAndamento = (async () => {
      try {
        const lista = (await fontes.listarEspecies())
          .map((e) => ({ pokedex: pokedexDaUrl(e.url), nome: nomeBonito(String(e.nome ?? '')) }))
          .filter((e) => e.pokedex && e.nome);
        if (!lista.length) throw new Error('a lista veio vazia');
        repo.gravarEspecies(lista);
      } catch (erro) {
        if (quantidade === 0) throw erro;
        log.warn(`lista de Pokémon não atualizou, usando a guardada: ${erro.message}`);
      }
    })().finally(() => { emAndamento = null; });
  }
  return emAndamento;
}

/** Minúsculas, sem acento e só letras e números: "Mr. Mime", "mr mime" e "mrmime" viram a mesma coisa. */
export const normalizar = (t) => String(t ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Pokémon que combinam com o que a pessoa digitou: começa com o texto primeiro, depois só contém.
 * Um número ("6") acha pelo número da Pokédex.
 */
export function buscarEspecies(texto, limite = 20) {
  const t = normalizar(texto);
  if (!t) return [];
  const todas = repo.listarEspecies();
  if (/^\d+$/.test(t)) return todas.filter((e) => String(e.pokedex) === t.replace(/^0+(?=\d)/, '')).slice(0, limite);
  const comecam = [];
  const contem = [];
  for (const e of todas) {
    const n = normalizar(e.nome);
    if (n.startsWith(t)) comecam.push(e); else if (n.includes(t)) contem.push(e);
  }
  return [...comecam, ...contem].slice(0, limite);
}
