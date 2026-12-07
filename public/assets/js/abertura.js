/*
  Tela de abertura do app: logo da Valta enquanto a página confere o login e busca a coleção
  (sem isso, o celular mostra a tela escura vazia por alguns instantes).

  Script comum (não módulo) e sem dependências, para rodar antes da primeira pintura. Só liga no app instalado,
  e só na primeira página aberta: ao trocar de página dentro do app ela não volta. Quem apaga é `fecharAbertura()`
  (api.js); o prazo abaixo é só uma rede de segurança para a logo nunca ficar presa na frente da tela.
*/
(function () {
  try {
    var app = (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
    if (!app || sessionStorage.getItem('valtatcg-aberto')) return;
    sessionStorage.setItem('valtatcg-aberto', '1');
  } catch (e) {
    return; // sem armazenamento (janela privada etc.): abre sem tela de abertura
  }
  var raiz = document.documentElement;
  raiz.classList.add('abertura');
  raiz.setAttribute('data-abertura-desde', String(Date.now())); // fecharAbertura() usa para a logo não piscar
  setTimeout(function () { raiz.classList.remove('abertura', 'abertura--saindo'); }, 8000);
})();
