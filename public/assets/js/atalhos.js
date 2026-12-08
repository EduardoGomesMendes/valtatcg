/*
  Os atalhos da barra inferior do celular, só como dado (sem DOM), para duas coisas lerem o mesmo texto:
  a barra montada pelo navegador (api.js) e o gerador da barra estática de cada página (scripts/gerar-barra.mjs).
*/
export const ATALHOS = [
  { href: '/colecao/', rotulo: 'Coleção', icone: 'colecao', rotas: ['/colecao/', '/carta/'] },
  { href: '/fichario/', rotulo: 'Fichário', icone: 'fichario', rotas: ['/fichario/'] },
  { href: '/buscar/', rotulo: 'Buscar', icone: 'buscar', rotas: ['/buscar/'] },
  { href: '/lojas/', rotulo: 'Lojas', icone: 'lojas', rotas: ['/lojas/', '/minha-loja/'] },
  { href: '/eventos/', rotulo: 'Eventos', icone: 'eventos', rotas: ['/eventos/', '/meus-eventos/'] },
  { href: '/forum/', rotulo: 'Fórum', icone: 'forum', rotas: ['/forum/'] },
];

/** Para quem não assina, esta aba toma o lugar do Fórum: leva à página do plano (benefícios e botão de assinar). */
export const ATALHO_PREMIUM = { href: '/assinatura/', rotulo: 'Premium', icone: 'premium', rotas: ['/assinatura/'] };
