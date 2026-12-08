import { Router } from 'express';
import * as repo from '../../lacrados/lacrados.repo.js';
import { estadoDoUsuario } from '../../assinaturas/assinaturas.repo.js';

/*
  Produtos lacrados. Qualquer pessoa vê o que registrou; cadastrar, mudar e apagar é de assinante (e do administrador).
  Quem cancela a assinatura não perde o registro: continua vendo, só não muda até assinar de novo.
*/

const podeEditar = (req) => req.usuario.admin || !estadoDoUsuario(req.usuario.id).gratis;
const RECUSA_SO_ASSINANTE = { erro: 'O registro de lacrados é para assinantes.', soAssinante: true };
const idNumerico = (valor) => /^\d{1,12}$/.test(String(valor));

const MAX_DINHEIRO = 10_000_000;

/** Texto opcional: aparado, sem quebra de linha, até `max` caracteres. Vazio vira null; grande demais vira false. */
function texto(valor, max) {
  if (valor === undefined || valor === null || valor === '') return null;
  const t = String(valor).replace(/\s+/g, ' ').trim();
  if (!t) return null;
  return t.length <= max ? t : false;
}

/** Dinheiro opcional, em reais: vazio vira null; negativo, enorme ou que não é número vira false. Arredonda para centavos. */
function dinheiro(valor) {
  if (valor === undefined || valor === null || valor === '') return null;
  const n = typeof valor === 'number' ? valor : Number(String(valor).replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || n > MAX_DINHEIRO) return false;
  return Math.round(n * 100) / 100;
}

function dataValida(valor) {
  if (valor === undefined || valor === null || valor === '') return null;
  const t = String(valor);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(t)) return false;
  const d = new Date(`${t}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== t) return false;
  // Uma compra no futuro (mais de um dia a frente, por causa do fuso) é erro de digitação.
  return d.getTime() <= Date.now() + 86_400_000 ? t : false;
}

/** Valida o corpo inteiro; devolve { dados } ou { erro } com a mensagem para a pessoa. */
function validar(corpo = {}) {
  const nome = texto(corpo.nome, 80);
  if (!nome) return { erro: nome === false ? 'o nome pode ter até 80 letras' : 'dê um nome ao produto' };
  if (!Object.hasOwn(repo.TIPOS, corpo.tipo)) return { erro: 'escolha o tipo do produto' };
  const idioma = corpo.idioma ?? 'pt';
  if (!Object.hasOwn(repo.IDIOMAS, idioma)) return { erro: 'escolha o idioma' };
  const quantidade = corpo.quantidade === undefined ? 1 : Number(corpo.quantidade);
  if (!Number.isInteger(quantidade) || quantidade < 1 || quantidade > 9999) return { erro: 'a quantidade é um número inteiro de 1 a 9999' };
  const colecao = texto(corpo.colecao, 80);
  if (colecao === false) return { erro: 'o nome da coleção pode ter até 80 letras' };
  const observacao = texto(corpo.observacao, 300);
  if (observacao === false) return { erro: 'a observação pode ter até 300 letras' };
  const precoPagoBrl = dinheiro(corpo.precoPagoBrl);
  if (precoPagoBrl === false) return { erro: 'o preço pago deve ser um valor em reais, de 0 a 10 milhões' };
  const valorAtualBrl = dinheiro(corpo.valorAtualBrl);
  if (valorAtualBrl === false) return { erro: 'o valor atual deve ser um valor em reais, de 0 a 10 milhões' };
  const compradoEm = dataValida(corpo.compradoEm);
  if (compradoEm === false) return { erro: 'a data da compra é inválida (e não pode ser no futuro)' };
  return { dados: { nome, tipo: corpo.tipo, colecao, idioma, quantidade, precoPagoBrl, valorAtualBrl, compradoEm, observacao } };
}

export function rotasLacrados() {
  const rotas = Router();

  /** Tudo o que a pessoa registrou, os totais em reais e as opções para o formulário. */
  rotas.get('/lacrados', (req, res) => {
    const itens = repo.listar(req.usuario.id);
    res.json({ itens, resumo: repo.resumir(itens), podeEditar: podeEditar(req), tipos: repo.TIPOS, idiomas: repo.IDIOMAS });
  });

  rotas.post('/lacrados', (req, res) => {
    if (!podeEditar(req)) return res.status(403).json(RECUSA_SO_ASSINANTE);
    const { dados, erro } = validar(req.body);
    if (erro) return res.status(400).json({ erro });
    if (repo.contar(req.usuario.id) >= repo.LIMITE_POR_USUARIO) {
      return res.status(400).json({ erro: `você chegou ao limite de ${repo.LIMITE_POR_USUARIO} produtos registrados` });
    }
    res.status(201).json({ item: repo.criar(req.usuario.id, dados) });
  });

  rotas.patch('/lacrados/:id', (req, res) => {
    if (!podeEditar(req)) return res.status(403).json(RECUSA_SO_ASSINANTE);
    const { dados, erro } = validar(req.body);
    if (erro) return res.status(400).json({ erro });
    const item = idNumerico(req.params.id) ? repo.atualizar(req.params.id, req.usuario.id, dados) : null;
    if (!item) return res.status(404).json({ erro: 'produto não encontrado' });
    res.json({ item });
  });

  rotas.delete('/lacrados/:id', (req, res) => {
    if (!podeEditar(req)) return res.status(403).json(RECUSA_SO_ASSINANTE);
    if (!idNumerico(req.params.id) || !repo.apagar(req.params.id, req.usuario.id)) return res.status(404).json({ erro: 'produto não encontrado' });
    res.json({ ok: true });
  });

  return rotas;
}
