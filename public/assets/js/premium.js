import { icone } from './icones.js';
import { ATALHO_PREMIUM } from './atalhos.js';

/*
  O que é PREMIUM (fórum, fichários personalizados, lacrados) aparece para todo mundo, mas para quem está no plano
  grátis fica ESCURO, sem clique e com o selo "Premium" dourado ao lado. Aqui mora só a aparência: quem barra de
  verdade é o servidor (src/api/premium.js). Texto entra sempre por textContent.
*/

/** O plano fica guardado na aba (junto das respostas rápidas: some ao sair da conta) para a barra já nascer certa. */
const CHAVE_PLANO = 'rapido:plano';

export function planoGuardado() {
  try { return sessionStorage.getItem(CHAVE_PLANO); } catch { return null; }
}

function guardarPlano(premium) {
  try { sessionStorage.setItem(CHAVE_PLANO, premium ? 'premium' : 'gratis'); } catch { /* sem armazenamento: só perde o atalho. */ }
}

/** O selo dourado "Premium". */
export function criarSelo() {
  const selo = document.createElement('span');
  selo.className = 'selo--premium';
  selo.textContent = 'Premium';
  return selo;
}

/**
 * Deixa um elemento visível e sem uso, com o selo ao lado. Link vira texto (sem endereço); botão fica desativado.
 * Pode ser chamado de novo sem efeito. Devolve o elemento que ficou na tela.
 */
export function bloquearPremium(alvo) {
  if (!alvo || alvo.dataset.premiumBloqueado) return alvo;
  alvo.dataset.premiumBloqueado = '1';
  alvo.setAttribute('aria-disabled', 'true');
  alvo.title = 'Exclusivo para assinantes Premium';

  if (alvo.tagName !== 'A') {
    alvo.classList.add('premium--bloqueado');
    if ('disabled' in alvo) alvo.disabled = true;
    alvo.after(criarSelo());
    return alvo;
  }

  // Link: vira um bloco do mesmo tipo (mesmas classes de layout), sem endereço; só o texto escurece, o selo não.
  const bloco = document.createElement('span');
  bloco.className = alvo.className;
  bloco.dataset.premiumBloqueado = '1';
  bloco.setAttribute('aria-disabled', 'true');
  bloco.title = alvo.title;
  const texto = document.createElement('span');
  texto.className = 'premium--bloqueado';
  texto.append(...alvo.childNodes);
  bloco.append(texto, criarSelo());
  bloco.classList.add('premium--par');
  alvo.replaceWith(bloco);
  return bloco;
}

/**
 * Um cartão inteiro (formulário, bloco) que é Premium: fica à vista, escuro e com os campos desativados, e o selo dourado
 * vai no canto, FORA do que escurece. Sem efeito se já foi bloqueado.
 */
export function bloquearCartao(alvo) {
  if (!alvo || alvo.dataset.premiumBloqueado) return alvo;
  alvo.dataset.premiumBloqueado = '1';
  alvo.setAttribute('aria-disabled', 'true');
  alvo.classList.add('premium--bloqueado');
  alvo.querySelectorAll('input, button, select, textarea').forEach((campo) => { campo.disabled = true; });
  const envoltorio = document.createElement('div');
  envoltorio.className = 'premium--envoltorio';
  const selo = criarSelo();
  selo.classList.add('selo--canto');
  alvo.replaceWith(envoltorio);
  envoltorio.append(alvo, selo);
  return alvo;
}

/** Na barra de baixo, o Fórum dá lugar à aba "Premium": letra dourada, leva à página que mostra o plano e o botão de assinar. */
function trocarAbaDoForum() {
  const aba = document.querySelector('#barra-inferior a[href="/forum/"]');
  if (!aba) return;
  const ativa = ATALHO_PREMIUM.rotas.some((r) => window.location.pathname.startsWith(r));
  aba.href = ATALHO_PREMIUM.href;
  aba.dataset.premiumTrocado = '1';
  aba.className = `barra--item barra--item--premium${ativa ? ' barra--item--ativo' : ''}`;
  if (ativa) aba.setAttribute('aria-current', 'page');
  else aba.removeAttribute('aria-current');
  const rotulo = document.createElement('span');
  rotulo.textContent = ATALHO_PREMIUM.rotulo;
  aba.replaceChildren(icone(ATALHO_PREMIUM.icone, 22), rotulo);
}

/** Os atalhos premium que ficam fora da barra de baixo: o link do fórum no topo e o dos lacrados (menu e telas). */
function escurecerAtalhosPremium() {
  document.querySelectorAll('a[href="/forum/"]:not(.barra--item), a[href="/lacrados/"]:not(.barra--item), a[data-premium]')
    .forEach((a) => bloquearPremium(a));
}

/**
 * Aplica o plano à página. Para quem não assina: aba Premium no lugar do Fórum e o resto escurecido. Se a página tinha
 * sido ajustada pelo plano guardado e o servidor diz que a pessoa é Premium (acabou de assinar), recarrega uma vez.
 */
export function aplicarPlano(premium) {
  guardarPlano(premium);
  if (premium) {
    if (document.querySelector('[data-premium-trocado], [data-premium-bloqueado]')) window.location.reload();
    return;
  }
  trocarAbaDoForum();
  escurecerAtalhosPremium();
}

/** Antes de o servidor responder: se a aba já sabe que o plano é grátis, a barra nasce certa (sem piscar o Fórum). */
export function aplicarPlanoGuardado() {
  if (planoGuardado() === 'gratis') aplicarPlano(false);
}
