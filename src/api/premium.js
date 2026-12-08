import { estadoDoUsuario } from '../assinaturas/assinaturas.repo.js';

/*
  O que é PREMIUM (exclusivo de assinante): fórum, fichários personalizados e lacrados. Administrador conta como
  premium (ele é quem cobra, não quem é cobrado). Quem está no plano grátis vê tudo isso na tela, só que escuro e sem
  clique; quem decide de verdade é o servidor, por aqui.
*/
export const ehPremium = (usuario) => Boolean(usuario) && (Boolean(usuario.admin) || !estadoDoUsuario(usuario.id).gratis);

export const RECUSA_FORUM_PREMIUM = { erro: 'O fórum é exclusivo para assinantes Premium.', soAssinante: true };

/** Middleware: só premium passa; o resto recebe 403 `soAssinante` (a tela leva a pessoa para a assinatura). */
export function exigirPremium(req, res, next) {
  if (ehPremium(req.usuario)) return next();
  return res.status(403).json(RECUSA_FORUM_PREMIUM);
}
