CREATE TABLE IF NOT EXISTS usuarios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nome TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  -- Sem NOT NULL: contas de antes deste campo existir ficam com usuario NULL
  -- (múltiplos NULL não conflitam com UNIQUE no SQLite) e continuam
  -- entrando só pelo e-mail, até decidirem cadastrar um.
  usuario TEXT,
  senha_hash TEXT NOT NULL,
  senha_salt TEXT NOT NULL,
  admin INTEGER NOT NULL DEFAULT 0,
  -- teste | ativa | vencida | cancelada (ver src/assinaturas/assinaturas.repo.js)
  assinatura_status TEXT NOT NULL DEFAULT 'teste',
  teste_termina_em TEXT,
  assinatura_expira_em TEXT,
  documento TEXT,
  email_cobranca TEXT,
  asaas_cliente_id TEXT,
  asaas_assinatura_id TEXT,
  -- O arquivo em si fica em data/avatares/<id> (fora do banco, fora do Git);
  -- estas colunas só dizem se existe e com qual Content-Type servi-lo.
  avatar_mime TEXT,
  avatar_atualizado_em TEXT,
  -- Idade e responsável (fase 0). nascimento NULL = conta de antes do campo existir.
  nascimento TEXT,
  responsavel_nome TEXT,
  responsavel_email TEXT,
  responsavel_status TEXT,            -- NULL (não se aplica) | pendente | confirmado
  responsavel_token_hash TEXT,
  responsavel_token_expira_em TEXT,
  responsavel_confirmado_em TEXT,
  responsavel_envios INTEGER NOT NULL DEFAULT 0,
  responsavel_envios_data TEXT,
  aceite_termos_em TEXT,
  suspenso INTEGER NOT NULL DEFAULT 0,
  motivo_suspensao TEXT,
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessoes (
  token_hash TEXT PRIMARY KEY,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  criado_em TEXT NOT NULL DEFAULT (datetime('now')),
  ultimo_uso TEXT,
  expira_em TEXT NOT NULL,
  persistente INTEGER NOT NULL DEFAULT 0
);

-- Cache local das cartas consultadas na pokemontcg.io. `id` é o id da carta
-- na API (ex.: "swsh4-25") — não é um id local nosso, de propósito: assim
-- não precisamos de uma tabela de mapeamento para referenciar a carta em
-- colecao_item e preco_historico.
CREATE TABLE IF NOT EXISTS carta_cache (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  set_id TEXT,
  set_nome TEXT,
  numero TEXT,
  raridade TEXT,
  imagem_pequena TEXT,
  imagem_grande TEXT,
  preco_mercado_usd REAL,
  preco_atualizado_em TEXT,
  dados_json TEXT,
  visto_em TEXT,
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS colecao_item (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  carta_id TEXT NOT NULL REFERENCES carta_cache(id),
  quantidade INTEGER NOT NULL DEFAULT 1,
  variante TEXT,
  condicao TEXT,
  preco_pago_usd REAL,
  adquirido_em TEXT,
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Uma linha por carta por dia: é a série usada no gráfico de evolução.
-- A pokemontcg.io não tem endpoint de histórico — este histórico é
-- construído por nós a partir do dia em que a carta entra em alguma coleção.
CREATE TABLE IF NOT EXISTS preco_historico (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  carta_id TEXT NOT NULL REFERENCES carta_cache(id),
  data TEXT NOT NULL,
  preco_mercado_usd REAL,
  criado_em TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(carta_id, data)
);

-- Plano grátis: quantas cartas a pessoa já cadastrou em cada dia (dia de Brasília). É um contador, e não uma contagem das
-- linhas de colecao_item, porque aumentar a quantidade de uma carta antiga também gasta a cota do dia.
CREATE TABLE IF NOT EXISTS colecao_cota (
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  dia TEXT NOT NULL,
  usadas INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (usuario_id, dia)
);

CREATE INDEX IF NOT EXISTS idx_colecao_item_usuario ON colecao_item(usuario_id);
CREATE INDEX IF NOT EXISTS idx_preco_historico_carta ON preco_historico(carta_id, data);

-- O índice único de usuarios.usuario é criado em src/db/index.js, depois da
-- migração que adiciona a coluna — criá-lo aqui quebraria um banco já em
-- produção, onde CREATE TABLE IF NOT EXISTS não adiciona coluna nenhuma e a
-- coluna "usuario" ainda não existiria na hora deste arquivo rodar.

-- Histórico legível da assinatura de cada usuário (início de teste, ativação,
-- cancelamento) — é o que a tela de admin mostra para explicar o estado atual.
CREATE TABLE IF NOT EXISTS assinatura_eventos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL,   -- teste | ativacao | cancelamento | cobranca
  descricao TEXT NOT NULL,
  valor REAL,
  ator TEXT NOT NULL DEFAULT 'sistema',
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_assinatura_eventos_usuario ON assinatura_eventos(usuario_id, id DESC);

-- Notificações cruas do gateway de pagamento, para auditoria e para o
-- webhook nunca aplicar o mesmo evento duas vezes (INSERT OR IGNORE + UNIQUE).
CREATE TABLE IF NOT EXISTS pagamento_eventos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  provedor TEXT NOT NULL DEFAULT 'asaas',
  evento TEXT NOT NULL,          -- PAYMENT_RECEIVED, PAYMENT_OVERDUE, ...
  acao TEXT NOT NULL,            -- pagou | atrasou | estornou
  referencia TEXT NOT NULL,      -- id da cobrança no gateway
  -- Sem FOREIGN KEY de propósito: é registro financeiro. O evento pode não
  -- casar com usuário nenhum, e apagar um usuário não pode apagar a prova
  -- de que ele pagou.
  usuario_id INTEGER,
  valor REAL,
  corpo TEXT NOT NULL,           -- JSON cru, para auditoria e reprocessamento
  recebido_em TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (provedor, acao, referencia)
);

-- Denúncias de usuários contra lojas (e, nas próximas fases, contra anúncios e pessoas).
CREATE TABLE IF NOT EXISTS denuncias (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  autor_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  alvo_tipo TEXT NOT NULL,            -- loja | usuario
  alvo_id INTEGER NOT NULL,
  motivo TEXT NOT NULL,
  detalhe TEXT,
  status TEXT NOT NULL DEFAULT 'aberta',   -- aberta | resolvida | descartada
  nota_admin TEXT,
  resolvida_por INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  resolvida_em TEXT,
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_denuncias_status ON denuncias(status, id DESC);

-- Lojas que se anunciam no diretório. Uma por dono (por enquanto).
CREATE TABLE IF NOT EXISTS lojas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  dono_id INTEGER NOT NULL UNIQUE REFERENCES usuarios(id) ON DELETE CASCADE,
  nome TEXT NOT NULL,
  cnpj TEXT NOT NULL UNIQUE,
  descricao TEXT,
  uf TEXT NOT NULL,
  cidade TEXT NOT NULL,
  cidade_busca TEXT NOT NULL,         -- minúscula e sem acento, para a busca por região
  whatsapp TEXT,
  instagram TEXT,
  site TEXT,
  status TEXT NOT NULL DEFAULT 'pendente',        -- pendente | ativa | recusada | suspensa
  motivo_status TEXT,
  assinatura_status TEXT NOT NULL DEFAULT 'inativa',   -- inativa | ativa | cancelada
  assinatura_expira_em TEXT,
  asaas_cliente_id TEXT,
  asaas_assinatura_id TEXT,
  logo_mime TEXT,                     -- a imagem fica em data/logos/<id>; só PNG, JPEG ou WEBP
  logo_atualizado_em TEXT,
  prazo_revisao_em TEXT,              -- até quando o administrador deve decidir (só enquanto pendente)
  criado_em TEXT NOT NULL DEFAULT (datetime('now')),
  atualizado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_lojas_busca ON lojas(status, uf, cidade_busca);

-- Fórum: só texto. As categorias são fixas no código (src/comunidade/forum.repo.js).
-- Apagar a conta apaga os tópicos e respostas da pessoa (cascata): dado pessoal não fica sem dono.
CREATE TABLE IF NOT EXISTS forum_topicos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  categoria TEXT NOT NULL,
  autor_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  titulo TEXT NOT NULL,
  corpo TEXT NOT NULL,
  fixado INTEGER NOT NULL DEFAULT 0,
  fechado INTEGER NOT NULL DEFAULT 0,
  oculto INTEGER NOT NULL DEFAULT 0,
  respostas INTEGER NOT NULL DEFAULT 0,
  criado_em TEXT NOT NULL DEFAULT (datetime('now')),
  atividade_em TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_forum_topicos ON forum_topicos(categoria, oculto, fixado DESC, atividade_em DESC);

CREATE TABLE IF NOT EXISTS forum_respostas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  topico_id INTEGER NOT NULL REFERENCES forum_topicos(id) ON DELETE CASCADE,
  autor_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  corpo TEXT NOT NULL,
  oculto INTEGER NOT NULL DEFAULT 0,
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_forum_respostas ON forum_respostas(topico_id, id);

-- Eventos do Brasil inteiro. A data é só o dia (sem fuso): evento passado é apagado pela limpeza diária.
CREATE TABLE IF NOT EXISTS eventos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  criado_por INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  loja_id INTEGER REFERENCES lojas(id) ON DELETE SET NULL,
  titulo TEXT NOT NULL,
  tipo TEXT NOT NULL,                  -- torneio | encontro | lancamento | feira | outro
  uf TEXT NOT NULL,
  cidade TEXT NOT NULL,
  cidade_busca TEXT NOT NULL,
  local TEXT,
  descricao TEXT,
  data_inicio TEXT NOT NULL,           -- AAAA-MM-DD
  data_fim TEXT NOT NULL,              -- AAAA-MM-DD (igual ao início quando é de um dia só)
  hora TEXT,                           -- HH:MM, opcional
  link TEXT,
  status TEXT NOT NULL DEFAULT 'pendente',   -- pendente | aprovado | recusado
  motivo_status TEXT,
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_eventos_busca ON eventos(status, data_fim, uf);

-- Mensagens que o filtro barrou antes de publicar. É sinal para o moderador: quem insiste em pedir telefone
-- ou encontro a menores aparece aqui. O trecho é curto e apagado depois de 90 dias.
CREATE TABLE IF NOT EXISTS bloqueios_conteudo (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  classe TEXT NOT NULL,
  grave INTEGER NOT NULL DEFAULT 0,
  origem TEXT NOT NULL,                -- topico | resposta | evento
  trecho TEXT NOT NULL,
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_bloqueios_usuario ON bloqueios_conteudo(usuario_id, grave, criado_em);

-- Cotação dólar→real, uma por dia. Reserva quando as fontes caem e base para converter o gráfico dia a dia.
CREATE TABLE IF NOT EXISTS cambio_diario (
  data TEXT PRIMARY KEY,
  usd_brl REAL NOT NULL,
  fonte TEXT,
  buscado_em TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Cadastro público: o pedido fica aqui até a pessoa abrir o link do e-mail e escolher a senha.
-- Só então nasce a conta em `usuarios`. Guarda o HASH do token (quem lesse o banco não teria como
-- concluir o cadastro de ninguém) e NÃO guarda senha: ela só existe depois da confirmação.
CREATE TABLE IF NOT EXISTS cadastros_pendentes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash TEXT NOT NULL UNIQUE,
  nome TEXT NOT NULL,
  usuario TEXT NOT NULL,
  email TEXT NOT NULL,
  nascimento TEXT,                     -- apagado quando a conta é criada (passa a viver em usuarios)
  responsavel_nome TEXT,
  responsavel_email TEXT,
  ip TEXT,
  aceite_termos_em TEXT NOT NULL,
  criado_em TEXT NOT NULL DEFAULT (datetime('now')),
  expira_em TEXT NOT NULL,
  confirmado_em TEXT,
  usuario_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_cadastros_pendentes_email ON cadastros_pendentes(email, id DESC);

-- Cada e-mail mandado (ou tentativa), para limitar abuso por endereço e por IP. No banco, e não na
-- memória, porque o serviço reinicia a cada atualização.
CREATE TABLE IF NOT EXISTS cadastros_envios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL,
  ip TEXT,
  tipo TEXT NOT NULL,                  -- confirmacao | reenvio | ja_cadastrado
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_cadastros_envios_email ON cadastros_envios(email, criado_em);
CREATE INDEX IF NOT EXISTS idx_cadastros_envios_ip ON cadastros_envios(ip, criado_em);

-- "Esqueci minha senha": cada pedido de redefinição. Guarda só o HASH do token (quem lesse o banco não
-- teria como trocar a senha de ninguém). Pedido de e-mail sem conta também vira linha, sem token e sem
-- usuário: assim os limites por e-mail e por IP valem igual para todos e não revelam quem tem conta.
CREATE TABLE IF NOT EXISTS redefinicoes_senha (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER REFERENCES usuarios(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE,              -- NULL quando o e-mail não tem conta
  email TEXT NOT NULL,
  ip TEXT,
  criado_em TEXT NOT NULL DEFAULT (datetime('now')),
  expira_em TEXT NOT NULL,
  usado_em TEXT
);
CREATE INDEX IF NOT EXISTS idx_redefinicoes_email ON redefinicoes_senha(email, criado_em);
CREATE INDEX IF NOT EXISTS idx_redefinicoes_ip ON redefinicoes_senha(ip, criado_em);
CREATE INDEX IF NOT EXISTS idx_redefinicoes_usuario ON redefinicoes_senha(usuario_id);

-- Fichário: as coleções (sets) do jogo, com a lista de cartas de cada uma vindas da pokemontcg.io. As cartas em si ficam
-- em carta_cache (carta_cache.set_id); aqui só o cadastro das coleções e quando as cartas de cada uma foram buscadas.
CREATE TABLE IF NOT EXISTS colecao_set (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  serie TEXT,
  total INTEGER NOT NULL DEFAULT 0,            -- cartas da coleção, contando as secretas
  total_impresso INTEGER NOT NULL DEFAULT 0,   -- as numeradas (o "165" de "025/165")
  lancamento TEXT,                             -- AAAA-MM-DD
  logo TEXT,
  simbolo TEXT,
  cartas_sync_em TEXT,                         -- última vez que as cartas desta coleção foram buscadas
  atualizado_em TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_carta_cache_set ON carta_cache(set_id);

-- Fichários personalizados (só assinantes criam). Cada um é uma regra, não uma lista de cartas: hoje 'pokemon' (todas as
-- cartas de um Pokémon, pelo número da Pokédex nacional); novos tipos entram como novas linhas de tipo/filtro, sem tabela nova.
CREATE TABLE IF NOT EXISTS fichario_pessoal (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  nome TEXT NOT NULL,
  tipo TEXT NOT NULL,                          -- 'pokemon' | 'geral' | 'set'
  pokedex INTEGER,                             -- filtro do tipo 'pokemon'
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_fichario_pessoal_usuario ON fichario_pessoal(usuario_id);

-- As cartas de cada Pokémon, compartilhadas por todos os usuários: busca-se na pokemontcg.io uma vez e vale para todos.
CREATE TABLE IF NOT EXISTS pokemon_cartas_sync (
  pokedex INTEGER PRIMARY KEY,
  sync_em TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS pokemon_carta (
  pokedex INTEGER NOT NULL,
  carta_id TEXT NOT NULL REFERENCES carta_cache(id),
  PRIMARY KEY (pokedex, carta_id)
);

-- Lista dos Pokémon (número da Pokédex e nome), para a pessoa escolher pelo nome. Vem da PokeAPI uma vez e dura semanas.
CREATE TABLE IF NOT EXISTS pokemon_especie (
  pokedex INTEGER PRIMARY KEY,
  nome TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS pokemon_especie_sync (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  sync_em TEXT NOT NULL
);

-- Produtos lacrados da pessoa (booster, display, ETB...). Registro manual: nome, tipo, coleção, idioma, quantidade e valores
-- por unidade em reais. Só assinantes cadastram e mudam; quem deixou de assinar continua vendo o que registrou.
CREATE TABLE IF NOT EXISTS lacrado (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  nome TEXT NOT NULL,
  tipo TEXT NOT NULL,                          -- um de TIPOS em src/lacrados/lacrados.repo.js
  colecao TEXT,                                -- texto livre ("Obsidian Flames"): não depende da lista de coleções estar carregada
  idioma TEXT NOT NULL DEFAULT 'pt',
  quantidade INTEGER NOT NULL DEFAULT 1,
  preco_pago_brl REAL,                         -- por unidade
  valor_atual_brl REAL,                        -- por unidade, informado pela pessoa
  comprado_em TEXT,                            -- AAAA-MM-DD
  observacao TEXT,
  criado_em TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_lacrado_usuario ON lacrado(usuario_id);

-- Painel do mercado (página inicial): preços atuais de cartas raras vindos da TCGdex, que atualiza todo dia
-- (a pokemontcg.io, nossa fonte da coleção, tem preços com semanas ou meses de atraso e não serve para "em alta").
-- O id é o da TCGdex ("sv03.5-199"), que NÃO é o da pokemontcg.io ("sv3pt5-199"): são tabelas independentes.
CREATE TABLE IF NOT EXISTS mercado_carta (
  id TEXT PRIMARY KEY,
  nome TEXT NOT NULL,
  colecao TEXT,
  numero TEXT,
  raridade TEXT,
  imagem TEXT,                       -- endereço-base da imagem na TCGdex (sem qualidade nem extensão)
  preco_usd REAL,                    -- TCGplayer, preço de mercado
  tcg_atualizado_em TEXT,            -- quando a fonte diz ter atualizado o preço do TCGplayer
  cm_media7_eur REAL,                -- Cardmarket: média dos últimos 7 dias
  cm_media30_eur REAL,               -- Cardmarket: média dos últimos 30 dias
  cm_atualizado_em TEXT,             -- quando a fonte diz ter atualizado o Cardmarket
  consultado_em TEXT NOT NULL        -- quando NÓS fomos buscar
);
CREATE INDEX IF NOT EXISTS idx_mercado_carta_consulta ON mercado_carta(consultado_em);

-- Um preço (TCGplayer, US$) por carta por dia, guardado pelo job do mercado. A fonte só entrega médias de até 30 dias,
-- então "quanto valorizou em 30 dias" só existe comparando com o que NÓS guardamos há 30 dias.
CREATE TABLE IF NOT EXISTS mercado_historico (
  id TEXT NOT NULL,
  data TEXT NOT NULL,                -- AAAA-MM-DD (UTC)
  preco_usd REAL NOT NULL,
  PRIMARY KEY (id, data)
);
