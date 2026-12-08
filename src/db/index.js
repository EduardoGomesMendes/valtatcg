import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';
import { criarLog } from '../logger.js';

const log = criarLog('db');
const aqui = path.dirname(fileURLToPath(import.meta.url));

fs.mkdirSync(config.pastaDados, { recursive: true });

const caminhoBanco = path.join(config.pastaDados, 'valtatcg.db');

export const db = new DatabaseSync(caminhoBanco);

db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

/**
 * Dobra o WAL de volta no arquivo principal a cada boot, para o .db sozinho
 * já ficar consistente — importante para backup por cópia de arquivo e para
 * não perder dados se o processo for encerrado à força no meio de uma escrita.
 */
try {
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
} catch (erro) {
  log.warn('não consegui consolidar o WAL:', erro.message);
}

db.exec(fs.readFileSync(path.join(aqui, 'schema.sql'), 'utf8'));

/*
  Migração pontual: colunas que nasceram depois do schema original já estar
  em produção, então CREATE TABLE IF NOT EXISTS não as adiciona sozinho. Uma
  checagem de coluna + ALTER TABLE resolve sem precisar de um framework de
  migração inteiro para meia dúzia de colunas.
*/
function adicionarColunaSeFaltando(tabela, coluna, definicao) {
  const colunas = db.prepare(`PRAGMA table_info(${tabela})`).all().map((c) => c.name);
  if (colunas.includes(coluna)) return;
  db.exec(`ALTER TABLE ${tabela} ADD COLUMN ${coluna} ${definicao}`);
  log.info(`coluna "${coluna}" adicionada em ${tabela}`);
}

// Custo pago em reais: o que a pessoa realmente pagou, sem variar com o dólar. Itens antigos seguem em preco_pago_usd.
adicionarColunaSeFaltando('colecao_item', 'preco_pago_brl', 'REAL');
// Média de 1 dia do Cardmarket (o período de 24 h do ranking de valorização).
adicionarColunaSeFaltando('mercado_carta', 'cm_media1_eur', 'REAL');
// Fichário geral: em qual fichário a pessoa guardou o item (nulo = só na coleção). Apagar o fichário não apaga o item.
adicionarColunaSeFaltando('colecao_item', 'fichario_id', 'INTEGER REFERENCES fichario_pessoal(id) ON DELETE SET NULL');
// Fichário de uma coleção (set) que a pessoa adicionou aos seus fichários.
adicionarColunaSeFaltando('fichario_pessoal', 'set_id', 'TEXT');
adicionarColunaSeFaltando('usuarios', 'admin', 'INTEGER NOT NULL DEFAULT 0');
adicionarColunaSeFaltando('usuarios', 'assinatura_status', "TEXT NOT NULL DEFAULT 'teste'");
adicionarColunaSeFaltando('usuarios', 'teste_termina_em', 'TEXT');
adicionarColunaSeFaltando('usuarios', 'assinatura_expira_em', 'TEXT');
adicionarColunaSeFaltando('usuarios', 'documento', 'TEXT');
adicionarColunaSeFaltando('usuarios', 'email_cobranca', 'TEXT');
adicionarColunaSeFaltando('usuarios', 'asaas_cliente_id', 'TEXT');
adicionarColunaSeFaltando('usuarios', 'asaas_assinatura_id', 'TEXT');
adicionarColunaSeFaltando('usuarios', 'usuario', 'TEXT');
adicionarColunaSeFaltando('usuarios', 'avatar_mime', 'TEXT');
adicionarColunaSeFaltando('usuarios', 'avatar_atualizado_em', 'TEXT');
adicionarColunaSeFaltando('usuarios', 'nascimento', 'TEXT');
adicionarColunaSeFaltando('usuarios', 'responsavel_nome', 'TEXT');
adicionarColunaSeFaltando('usuarios', 'responsavel_email', 'TEXT');
adicionarColunaSeFaltando('usuarios', 'responsavel_status', 'TEXT');
adicionarColunaSeFaltando('usuarios', 'responsavel_token_hash', 'TEXT');
adicionarColunaSeFaltando('usuarios', 'responsavel_token_expira_em', 'TEXT');
adicionarColunaSeFaltando('usuarios', 'responsavel_confirmado_em', 'TEXT');
adicionarColunaSeFaltando('usuarios', 'responsavel_envios', 'INTEGER NOT NULL DEFAULT 0');
adicionarColunaSeFaltando('usuarios', 'responsavel_envios_data', 'TEXT');
adicionarColunaSeFaltando('usuarios', 'aceite_termos_em', 'TEXT');
adicionarColunaSeFaltando('usuarios', 'suspenso', 'INTEGER NOT NULL DEFAULT 0');
adicionarColunaSeFaltando('usuarios', 'motivo_suspensao', 'TEXT');
adicionarColunaSeFaltando('pagamento_eventos', 'loja_id', 'INTEGER');
// Termo de aceite do fórum: quando a pessoa aceitou e qual versão das regras ela leu.
adicionarColunaSeFaltando('usuarios', 'aceite_forum_em', 'TEXT');
adicionarColunaSeFaltando('usuarios', 'aceite_forum_versao', 'TEXT');
// Preços de TODAS as variantes da carta (para avaliar a variante que a pessoa tem) e a data do preço na API.
adicionarColunaSeFaltando('carta_cache', 'precos_variantes', 'TEXT');
adicionarColunaSeFaltando('carta_cache', 'preco_data_api', 'TEXT');
// Estados de conservação: os nomes antigos viram os da escala padrão (Mint, Near Mint, Lightly Played, ...).
db.exec(`UPDATE colecao_item SET condicao = CASE condicao
    WHEN 'Lacrado' THEN 'Mint' WHEN 'Excelente' THEN 'Near Mint' WHEN 'Jogado' THEN 'Moderately Played' WHEN 'Danificado' THEN 'Damaged'
    ELSE condicao END
  WHERE condicao IN ('Lacrado', 'Excelente', 'Jogado', 'Danificado')`);
// Última vez que a carta apareceu numa busca/tela: o job diário só acompanha o preço de quem foi visto há pouco.
adicionarColunaSeFaltando('carta_cache', 'visto_em', 'TEXT');
db.exec("UPDATE carta_cache SET visto_em = COALESCE(preco_atualizado_em, criado_em) WHERE visto_em IS NULL");
// Logo da loja (arquivo em data/logos) e prazo de 48 h para o administrador revisar o cadastro.
adicionarColunaSeFaltando('sessoes', 'persistente', 'INTEGER NOT NULL DEFAULT 0');
adicionarColunaSeFaltando('lojas', 'logo_mime', 'TEXT');
adicionarColunaSeFaltando('lojas', 'logo_atualizado_em', 'TEXT');
adicionarColunaSeFaltando('lojas', 'prazo_revisao_em', 'TEXT');
// Lojas que já estavam em análise antes do prazo existir: contam as 48 h a partir de agora, não do cadastro.
db.exec("UPDATE lojas SET prazo_revisao_em = datetime('now', '+48 hours') WHERE status = 'pendente' AND prazo_revisao_em IS NULL");

/*
  Índice único depois da coluna existir — não pode ir no schema.sql porque,
  num banco já em produção, CREATE TABLE IF NOT EXISTS não adiciona coluna
  nenhuma, e criar o índice antes da migração acima quebraria o boot.
  Sem diferenciar maiúsculas/minúsculas: "Hugo" e "hugo" seriam o mesmo login,
  confuso senão. COLLATE NOCASE no índice, e não na coluna, para não mudar
  como o nome é guardado/exibido — só como é comparado.
*/
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_usuarios_usuario_nocase ON usuarios(usuario COLLATE NOCASE)');

/*
  Contas que já existiam antes desta coluna nascem com assinatura_status =
  'teste' (o DEFAULT), mas sem teste_termina_em — sem isto, o cálculo de dias
  restantes trataria como teste já vencido e bloquearia todo mundo que já
  estava cadastrado, do nada, no dia em que este código subiu.
*/
// Só vale com período de teste: sem teste, 'teste' sem data é conta no plano grátis (que nunca foi bloqueada).
if (config.assinatura.diasDeTeste > 0) {
  db.prepare(
    `UPDATE usuarios SET teste_termina_em = datetime('now', ?)
      WHERE assinatura_status = 'teste' AND teste_termina_em IS NULL`,
  ).run(`+${config.assinatura.diasDeTeste} days`);
}

log.info(`banco pronto em ${caminhoBanco}`);

/** Roda várias escritas como uma transação única. */
export function emTransacao(fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (erro) {
    db.exec('ROLLBACK');
    throw erro;
  }
}

export function agora() {
  return new Date().toISOString().replace('T', ' ').slice(0, 19);
}
