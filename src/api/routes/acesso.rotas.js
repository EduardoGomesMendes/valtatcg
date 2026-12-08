import { Router } from 'express';
import { config } from '../../config.js';
import { resumoParaModerador } from '../../comunidade/moderacao.js';
import * as usuarios from '../../auth/usuarios.repo.js';
import { resumoDeRevisoes } from '../../lojas/lojas.repo.js';
import { faixaEtaria } from '../../seguranca/idade.js';
import { ehPremium } from '../premium.js';
import {
  gravarCookieSessao, apagarCookieSessao,
  registrarFalhaDeLogin, loginBloqueado, limparFalhas,
} from '../autenticacao.js';

export function rotasAcesso() {
  const rotas = Router();

  rotas.get('/estado', (req, res) => {
    res.json({
      autenticado: Boolean(req.usuario),
      exigeResponsavel: config.responsavel.obrigatorio,
      usuario: req.usuario ? {
        ...req.usuario,
        faixa: faixaEtaria(req.usuario.nascimento),
        // Premium = assinante (ou admin): as telas mostram o resto escuro, mas quem barra de verdade é o servidor.
        premium: ehPremium(req.usuario),
        // Só para o moderador: o aviso fixo no topo das páginas (denúncias abertas, urgentes, tentativas graves).
        ...(req.usuario.admin ? { moderacao: { ...resumoParaModerador(), ...resumoDeRevisoes() } } : {}),
      } : null,
    });
  });

  rotas.post('/entrar', (req, res) => {
    const { identificador, senha } = req.body ?? {};
    const chave = `${req.ip}:${String(identificador ?? '').toLowerCase()}`;

    if (loginBloqueado(chave)) {
      return res.status(429).json({ erro: 'muitas tentativas — aguarde alguns minutos e tente de novo' });
    }

    const usuario = usuarios.autenticar(identificador, senha);
    if (!usuario) {
      registrarFalhaDeLogin(chave);
      return res.status(401).json({ erro: 'usuário/e-mail ou senha incorretos' });
    }

    if (usuario.suspenso) {
      return res.status(403).json({ erro: 'esta conta está suspensa — fale com o suporte' });
    }

    limparFalhas(chave);
    // Sessão longa só quando a tela diz que é o app instalado no celular (booleano `true`), e nunca para
    // administrador. É um aviso do próprio aparelho: forjá-lo só muda quanto dura a sessão de quem já tem a senha.
    const continuaConectado = req.body?.appDoCelular === true && !usuario.admin;
    const token = usuarios.abrirSessao(usuario.id, { lembrar: continuaConectado });
    gravarCookieSessao(res, token, { dias: continuaConectado ? config.sessao.lembrarMaximoDias : 0 });
    res.json({ usuario, continuaConectado });
  });

  rotas.post('/sair', (req, res) => {
    if (req.token) usuarios.encerrarSessao(req.token);
    apagarCookieSessao(res);
    res.status(204).end();
  });

  return rotas;
}
