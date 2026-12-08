import { estadoDoUsuario } from '../assinaturas/assinaturas.repo.js';

/*
  Quem pode criar fichários personalizados (geral, de Pokémon, de coleção) e guardar cartas neles: assinante ou
  administrador. Ver o que já criou antes de cancelar a assinatura continua liberado. Fica aqui, e não numa rota,
  porque a coleção (guardar a carta num fichário) e o fichário usam a mesma regra.
*/
export const podeCriarPessoais = (req) => req.usuario.admin || !estadoDoUsuario(req.usuario.id).gratis;

export const RECUSA_SO_ASSINANTE = { erro: 'Fichários personalizados são para assinantes.', soAssinante: true };
