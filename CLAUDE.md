# CLAUDE.md — valtatcg

Projeto **pessoal e independente**. Sem relação com `C:\omva\omvazap` nem com as regras daquele repositório.

## Visão geral

Rastreador de portfólio de cartas colecionáveis (TCG), inspirado no [getcollectr.com](https://getcollectr.com).
O usuário cataloga as cartas que possui e acompanha o valor de mercado da coleção ao longo do tempo,
como um portfólio de investimentos.

**v1 cobre só Pokémon**, via a API pública [pokemontcg.io](https://docs.pokemontcg.io). Escopo desta
versão: catálogo + portfólio (o "Track" do Collectr). Fora do escopo por enquanto: trade analyzer,
feed social, app mobile nativo, outros jogos de cartas.

## Lojas: mensalidade, prazo de 48 h, logo e site

- **R$ 49,77/mês** (`PRECO_LOJA_MENSAL`, padrão 49.77): cadastro atualizado no diretório + marca em destaque.
- **Prazo de 48 h** (`LOJA_PRAZO_REVISAO_HORAS`): `lojas.prazo_revisao_em` nasce com o cadastro (e recomeça quando uma
  loja no ar altera nome, contatos, site ou logo e volta para "pendente"). O administrador é avisado por **faixa
  fixa no topo** (`/estado` → `moderacao.lojasPendentes/lojasVencidas`), pela fila ordenada pelo prazo em
  `/admin-lojas/` e por **e-mail** (`src/lojas/avisos.js`, só se houver SMTP; nunca bloqueia o cadastro).
  O dono recebe e-mail quando a loja é aprovada ou recusada.
- **Logo**: arquivo em `data/logos/<id>` (PNG/JPEG/WEBP, nunca SVG; 2 MB; a tela reduz para 600 px). Pública só
  de loja no ar (aprovada + mensalidade em dia); o dono e o administrador veem a dela antes da aprovação.
  No diretório a logo vira link para o `site` da loja (`target=_blank`, `rel=noopener noreferrer nofollow`).
- Mudar a logo de loja no ar a devolve para revisão, como mudar o nome.

## Cadastro: e-mail primeiro, senha depois

Igual ao omvazap e ao omvalic. O formulário de cadastro **não pede senha**: `POST /api/cadastro` valida os dados
e grava um pedido em `cadastros_pendentes` (só o **hash** do token; sem conta ainda). O e-mail leva a
`/confirmar/?t=...`, onde a pessoa escolhe a senha; só então `POST /api/cadastro/concluir` cria o usuário
(`usuarios.criar`), coloca a conta no plano grátis e abre a sessão. Regras que não podem se perder:
- A consulta do link (`GET /cadastro/confirmar`) **só lê**: leitores de e-mail abrem links sozinhos e não podem gastá-lo.
  O link vale `CADASTRO_VALIDADE_HORAS` (24 h) e uma vez; reenviar troca o link (o anterior morre).
- A resposta do pedido é a mesma haja ou não conta para o e-mail (não entrega quem é usuário); quem já tem conta
  recebe um aviso por e-mail. Já o **nome de usuário em uso** é dito na tela (ele é público no fórum).
- Limites por e-mail (3/dia) e por IP (8/hora) ficam no banco (`cadastros_envios`), não na memória.
- Sem e-mail configurado o cadastro fecha (`/cadastro/estado` → `aberto: false`). Em desenvolvimento use
  `EMAIL_MODO=console`: o link aparece no log. `/registrar` (conta com senha direto) **não existe mais**.
- Pedido não confirmado é apagado 7 dias após vencer (guarda data de nascimento); ao criar a conta o pedido
  esquece nascimento e responsável (passam a viver só em `usuarios`).
- Contas antigas não mudam.

## Plano grátis e assinatura (o gancho do site)

**Não existe período de teste** (`DIAS_DE_TESTE=0`, decisão de 2026-11): toda conta nasce no **plano grátis** (`assinatura_status =
'gratis'`) e, "para ter mais funcionalidades, assina". Quem não assina (nunca assinou, venceu ou cancelou sem dias pagos)
**não é bloqueado**: usa o site com limite. `DIAS_DE_TESTE=N` (>0) volta a dar N dias liberados às contas NOVAS; quem já estava em
teste termina o seu. Só o **cadastro de cartas novas** é limitado: `LIMITE_DIARIO_GRATIS` (1) por dia de **Brasília** (UTC−3);
assinante, administrador e quem ainda está em teste (só contas antigas) não têm limite. Isso alimenta a base de usuários (e uma futura
prospecção ativa) e faz do limite o motivo para assinar. Regras que não podem se perder:
- `req.gratis` vem do `exigirAssinatura` (que não devolve mais 402); quem aplica o limite são as rotas da coleção
  (`cota.repo.js`, tabela `colecao_cota`, um contador por usuário/dia). Estourou: **429** com `limiteDiario: true`.
- **Gastam cota:** cadastrar carta (a quantidade conta: 3 de uma vez = 3) e **aumentar a quantidade** de carta que já existe
  (senão bastava editar). **São livres:** ver tudo, corrigir preço/condição/data, diminuir quantidade, remover.
- Remover no mesmo dia uma carta cadastrada hoje **devolve** a cota (engano); remover carta de dias anteriores não devolve.
  Pedido barrado nunca devolve cota (houve um bug assim, preso em `plano-gratis.teste.js`).
- `/assinatura` devolve `gratis` e `cota` (`null` para quem não tem limite); as telas (Buscar, Coleção, Assinatura, banner do
  topo) mostram "cadastre mais N hoje" e o caminho para assinar. **Mudou o limite? Mude os Termos (seção 5) e a página inicial**
  (`termos.teste.js` confere o "1 carta por dia").

## Preço pago e evolução da coleção

O preço pago por carta (em reais, `preco_pago_brl`) e a data da compra (`adquirido_em`) são o que torna o ganho/perda e o
gráfico reais. Regras que não podem se perder:
- **Carta sem preço pago fica FORA do custo e do ganho** (`calcularResumo`): custo zero faria o valor inteiro virar lucro.
  O resumo devolve `itensSemCusto` e a tela pede o preço ("Informar preço").
- O gráfico tem duas linhas: valor (dólar × cotação do dia) e **custo** (o que já tinha sido pago em cada dia, em reais fixos).
- A carta conta no gráfico **desde a data da compra** (se válida, AAAA-MM-DD), senão desde o dia em que entrou na coleção
  (`serieDoPortfolio` e `inicioDoItem` usam a mesma regra). Preço anterior ao que temos gravado não existe: a API não tem histórico.
- Dá para informar/corrigir o preço **depois** (Coleção → Editar): `PATCH /colecao/:id`. O formulário de adicionar (Buscar) e o de
  editar usam os mesmos campos (`opcoes-carta.js`), com rótulo visível: só com placeholder o campo some quando se digita.

## Backup (guia completo em `docs/backup-e-restauracao.md`)

`scripts/backup.mjs` faz, todo dia às 03:30, cópia **consistente** do banco (`VACUUM INTO`, com o site no ar) + logos,
fotos de perfil e vínculos, em `/opt/valtatcg/backups/`, conferindo o `integrity_check` antes de guardar; 14 diários +
domingos por 8 semanas. `scripts/instalar-backup.sh` (root, uma vez) instala o timer do systemd e roda um backup na hora.
`baixar-backup.cmd` traz uma cópia para o PC (fora da VPS). Se criar pasta nova de arquivos em `data/`, **inclua-a em
`PASTAS_DE_ARQUIVOS`** no script: o que não está no banco e não está lá não tem backup. `testes/backup.teste.js` restaura
um backup de verdade e confere a retenção.

## Termos de Uso e Política de Privacidade (próprios do ValtaTCG)

`public/termos/` e `public/privacidade/` são **independentes** dos documentos de omva.com.br (que falam de omvazap,
omvalic e omvalot, só para maiores de 18). O cadastro e o rodapé de todas as páginas apontam para estes. São a fonte
das regras do fórum (seção 8 dos Termos; a caixa "Regras do fórum" do `/forum/` é o resumo e aponta para lá).
- **Quando mudar uma regra no código, mude o texto** (e a data "Última atualização"): preço do plano e da loja, dias de
  teste, prazo de 48 h, idade mínima, retenções (7 dias de cadastro/IP, 90 dias de mensagens barradas, 60 dias de
  histórico de preço), sessão. `testes/termos.teste.js` confere esses números contra `config.js` e quebra se divergirem.
- As páginas públicas (`/`, `/entrar/`, `/lojas/`, `/eventos/`) **não podem mencionar o fórum** (decisão de produto,
  testada em `paginas.teste.js`); o fórum só aparece nos Termos e na Política, que são texto legal.
- **Termo de aceite do fórum**: ninguém (exceto admin) escreve tópico ou resposta sem ter aceitado a versão em vigor
  (`usuarios.aceite_forum_em` + `aceite_forum_versao`; sem aceite, as rotas respondem **403** com `precisaAceitarRegras`).
  Ler continua livre. Menor também declara que o responsável sabe que ele usa o fórum. **Mudou uma regra de verdade?**
  Mude o texto nos Termos (seção 8) e na caixa do `/forum/` **e suba `VERSAO_REGRAS` em `forum.repo.js`** — é isso que
  faz todo mundo aceitar de novo. O filtro também barra Pix/dados bancários (classe `financeiro`, não conta como grave).
  Fica de fora de propósito: mensagens privadas, anúncios de troca/venda e tags de jogo (o ValtaTCG é só Pokémon).
- Texto jurídico escrito como rascunho: **precisa de revisão de advogado** antes de ser tratado como definitivo.

## Assinatura do cliente: regras que a revisão de 28/10/2026 fixou

- **Cancelar não corta o que já foi pago**: `cancelada` com `assinatura_expira_em` no futuro segue liberada até a data
  (igual à loja); voltar a assinar soma os dias que sobraram. **Estorno/chargeback corta na hora**
  (`cancelar(..., { imediato: true })`).
- **Assinar com assinatura já ativa é 409** (usuário e loja): sem isso o clique duplo cancelava a recorrência em vigor e
  abria outra cobrança no mesmo dia.
- **Trocar a senha no perfil derruba as outras sessões**; **trocar o e-mail exige a senha atual** (o e-mail é o canal do
  "esqueci minha senha", então sessão roubada + e-mail novo = conta tomada).
- Coleção: quantidade até 100 mil, variante/condição até 40 caracteres, data AAAA-MM-DD existente e não futura, preço até
  1 milhão; tudo validado **antes** de chamar a pokemontcg.io. Falha da API externa vira 404/502 com mensagem própria.
- `GET /perfil/avatar` responde 204 (não 404) quando não há foto: o 404 virava erro vermelho no console de toda página.

## Cobrança: Asaas da Omva (conta compartilhada)

Passo a passo e conferências em `docs/cobranca-asaas.md`; o servidor é ligado com `scripts/configurar-asaas.sh`
(lê a chave sem mostrar, confere que é a conta do CNPJ da Omva e cadastra o webhook pela API). A conta é a
mesma do omvazap e do omvalic, e o Asaas manda **todo evento para todos os webhooks**: o webhook do valtatcg
ignora, **sem gravar**, o que não tem `usuario:ID`/`loja:ID` nem assinatura nossa (o corpo traz cliente de outro
produto). Chave de API própria do valtatcg, nunca a de outro produto; token do webhook nunca é a chave.

## Esqueci minha senha

`/esqueci-senha/` → `POST /api/senha/esqueci` → e-mail com `/redefinir-senha/?t=...` → `POST /api/senha/redefinir`.
Mesmo desenho do cadastro, com estas regras:
- A resposta é **idêntica** com ou sem conta (e conta suspensa conta como "sem conta"); o e-mail sai em segundo plano
  para o tempo de resposta também não denunciar quem é usuário. Pedido sem conta entra em `redefinicoes_senha` sem
  token, só para os limites (5/dia por e-mail, 10/hora por IP) valerem para todos.
- Link de **60 minutos**, uma vez só; pedir de novo cancela o anterior; abrir o link só lê.
- Trocar a senha **derruba todas as sessões** da conta e manda e-mail de "senha alterada". Não loga sozinho:
  volta ao login (`/entrar/?senha=trocada`).
- Sem e-mail configurado a tela avisa (`/senha/estado`). Em desenvolvimento, `EMAIL_MODO=console` imprime o link no log.

## Fichário (o que falta em cada coleção)

Tela `/fichario/`: lista as coleções (sets) do jogo e, aberta uma, mostra cada carta como "tenho" ou "falta",
quantas faltam, o custo para completar e o valor do que a pessoa tem.

- **Marcar "tenho" é cadastrar na coleção** (`POST /colecao`), e "Tirar" é `DELETE /colecao/:id`. O fichário é uma
  VISÃO da coleção, não uma segunda lista: assim o limite do plano grátis (1 carta por dia, o gancho do site) vale
  igual e nada de preço pago ou estado se perde. Nunca criar uma marcação própria que escape da cota.
- Só leitura no servidor: `GET /fichario/colecoes` e `GET /fichario/colecoes/:id` (`src/api/routes/fichario.rotas.js`).
- As contas ficam em `src/fichario/fichario.js` (puras, sem banco e sem rede); o banco em `colecoes.repo.js`; a busca
  na pokemontcg.io em `sincronia.js`. A tabela `colecao_set` guarda o cadastro das coleções; as cartas ficam em `carta_cache`.
- A lista de coleções vale 7 dias e as cartas de cada coleção 3 dias. Com a API fora, a tela segue com o que já está
  guardado; coleção nunca baixada dá erro amigável (502 sem texto técnico). Poucas cartas no cache (de uma busca)
  NÃO contam como coleção baixada: só `cartas_sync_em` preenchido vale.
- O id da coleção só entra na consulta externa se existir em `colecao_set` (id inventado dá 404 sem chamar a API).
- Baixar uma coleção NÃO marca as cartas como "vistas": senão o job diário acompanharia o preço de centenas de cartas
  por coleção.
- "Principal" = cartas numeradas (1 até o total impresso, o "165" de "025/165"); secretas e numeração própria
  (TG01, GG05) ficam de fora, e a tela deixa ver a conta com e sem elas.
- Custo para completar = preço da versão comum (mesma regra da busca) de cada carta que falta, em estado quase perfeito:
  é uma estimativa, e a tela diz isso. Carta sem preço é contada à parte, não vira zero escondido.
- Nomes de coleções e cartas vêm em inglês (a fonte só entrega assim).
### Aba própria e fichários por Pokémon (2026-12-07)

- O fichário é a 2ª aba da barra inferior (`/fichario/`); "Ver fichário" nas cartas mais valiosas leva a ele.
- A lista de coleções mostra, por coleção, o valor do que a pessoa tem e o custo da coleção. O custo só aparece nas
  coleções já baixadas (`cartas_sync_em`): nas outras a soma seria parcial, e o servidor devolve `null` em vez de inventar.
- **Fichário personalizado (só assinante cria, renomeia e apaga):** `/fichario/?meu=ID`, rotas `GET/POST /fichario/pessoais`,
  `GET/PATCH/DELETE /fichario/pessoais/:id` e `GET /fichario/pokemon?q=` (busca por nome ou número da Pokédex).
  O fichário é uma REGRA (tabela `fichario_pessoal`: tipo + filtro), não uma lista de cartas; hoje só `tipo = 'pokemon'`
  (número da Pokédex nacional). Novos tipos entram como novas linhas/filtros, sem tabela nova.
- As cartas de cada Pokémon são compartilhadas por todos (`pokemon_carta`, `pokemon_cartas_sync`), buscadas na
  pokemontcg.io (`nationalPokedexNumbers:N`) e guardadas por 3 dias. A lista de Pokémon (nome + Pokédex) vem da PokeAPI,
  uma chamada, guardada 30 dias (`pokemon_especie`). O número da Pokédex só vai à consulta externa se estiver nessa lista.
- Quem cancela a assinatura continua VENDO e abrindo o que criou; só não cria, renomeia nem apaga (403 com `soAssinante`).
  Marcar "tenho" segue sendo `POST /colecao`, com a cota do plano grátis. Apagar o fichário não apaga cartas da coleção.
- Cada fichário é de uma conta: o de outra pessoa dá 404.

### Tipos de fichário e "Guardar no fichário" (2026-12-07)

`fichario_pessoal.tipo` tem três valores; `POST /fichario/pessoais` recebe `tipo` (sem ele vale `pokemon`):
- **`pokemon`** — regra: todas as cartas de um Pokémon, com "tenho/falta".
- **`set`** — uma coleção oficial entre os "Meus fichários" (`set_id`; `{ tipo:'set', setId }`, nome = o da coleção). Botão
  "Adicionar aos meus fichários" na tela da coleção. Uma por coleção: pedir de novo devolve a existente (`jaExistia`).
  Mostra o mesmo "tenho/falta" da coleção. A aba "Coleções" continua com TODAS as coleções, para qualquer um.
- **`geral`** — LIVRE: o app não calcula o que falta e não tem total (`total: null` na lista). Só guarda o que a pessoa
  colocou nele. Ver "Fichário principal" abaixo (regra que substituiu a antiga de `fichario_id` nulo).
- **Guardar uma carta num geral:** `colecao_item.fichario_id`. O item continua sendo da coleção, com cota e valor de sempre;
  o fichário só separa. `POST /colecao` e `PATCH /colecao/:id` aceitam `ficharioId` e só aceitam fichário GERAL da própria
  conta (400 senão). Os de Pokémon/coleção não recebem cartas à mão: eles se montam sozinhos.
- A regra de quem pode vive em `src/fichario/acesso.js` (`podeCriarPessoais`), compartilhada pela coleção e pelo fichário.
- Tipos novos (que o usuário prometeu para depois) entram como novo valor de `tipo` + a conta em `listarComProgresso` e na
  rota `GET /fichario/pessoais/:id`; a tela já ramifica por `dados.pessoal.tipo`.

### Fichário principal, plano grátis e "+" rápido (2026-12-07)

- **Toda carta mora num fichário geral.** A página inicial (Coleção) NÃO lista mais cartas: mostra só as pastas dos gerais
  (`#lista-pastas`). `garantirPrincipal(usuarioId)` (`pessoais.repo.js`) cria sob demanda o **principal** (= o geral mais
  antigo, nome "Minha coleção") e leva para ele os itens com `fichario_id` nulo. É chamado em `GET /fichario/pessoais`,
  `POST/PATCH /colecao` e na tela do geral. Sem `ficharioId`, a carta vai para o principal; `ficharioId: null` no PATCH
  também. Apagar um fichário passa as cartas dele para o principal; o principal não se apaga (400), mas qualquer um renomeia.
- **Plano grátis = um fichário geral (o principal) e nenhum de coleção/Pokémon.** Criar outro geral, de coleção ou de
  Pokémon dá 403 `soAssinante` (`podeCriarPessoais`). O grátis continua navegando pela aba "Coleções" (todas) e marcando
  "Tenho", com a cota de 1 carta por dia. O campo "Fichário" só aparece para assinante com 2 ou mais gerais.
- **"+" na busca** (`buscar.js`): um toque guarda a carta no principal (`POST /colecao` com `somar: true`: se já está lá,
  soma 1 na quantidade). Sem formulário; as especificações (estado, idioma, preço) a pessoa edita depois no fichário
  (`folha-carta.js` + `formulario-item.js`).
- **A aba Fichário abre em "Meus fichários"** (gerais primeiro, depois os de Pokémon/coleção em `#secao-outros`); a de
  "Coleções" vem depois.
- **Fluidez:** `apiRapida` (`api.js`) mostra na hora a última resposta guardada em `sessionStorage` (prefixo `rapido:`) e
  corrige com a da rede; é limpa em `/sair` e em 401 (`limparRespostasGuardadas`). `ligarPrecarga` busca a página no
  `pointerdown`/`mouseover` do link. A busca digita-e-acha (espera + AbortController + esqueletos + cache de buscas).
- **Cartão único** `tile.js` (`criarTile`), usado na busca e no fichário em `grade--tiles`; `capa-fichario.js` (pasta),
  `folha-carta.js` (`<dialog>`), `toast.js`. Só `textContent`, nunca innerHTML. CSS respeita `prefers-reduced-motion`.
- **O ranking "Cartas que mais valorizaram" está FORA da Coleção** a pedido do dono (rota, `valorizacao.js` e a tarefa
  diária do histórico continuam). Para voltar: recolocar `<section id="valorizacao">` + o script (commit `3eae222`).


### Premium: fórum e atalhos exclusivos (2026-12-08)

- **Premium = assinante ou admin** (`ehPremium` / `exigirPremium` em `src/api/premium.js`; `GET /estado` devolve `usuario.premium`).
  É premium: **fórum** (página e API, leitura inclusive: 403 `soAssinante`; a página redireciona para `/assinatura/`),
  **fichários além do principal** (geral extra, de Pokémon e de coleção) e **lacrados**. Quem cancela perde o fórum.
- **O grátis vê tudo isso, só que escuro, sem clique e com o selo dourado "Premium" ao lado** (`public/assets/js/premium.js`:
  `criarSelo`, `bloquearPremium` para link/botão, `bloquearCartao` para formulário/bloco, `aplicarPlano`). `prepararCabecalho`
  aplica o plano em toda página logada; o plano fica em `sessionStorage` (`rapido:plano`) para a barra já nascer certa.
  **Atalho premium novo?** Basta o link ser `a[href="/forum/"]`/`/lacrados/` ou ter `data-premium`; senão chame `bloquearPremium`.
  O visual é só aparência: quem barra de verdade é o servidor.
- **Barra de baixo (celular):** para o grátis a aba **Fórum** vira **Premium** (`ATALHO_PREMIUM` em `atalhos.js`; letra e ícone
  dourados, `--color-premium`), que leva a `/assinatura/` (benefícios + "Quero ser Premium" + formulário de assinar). No topo
  do desktop o Fórum fica escuro com o selo. O HTML estático da barra (`gerar-barra.mjs`) continua com o Fórum: o JavaScript troca.
- **Estado da carta no fichário:** `tile.js` mostra `o.estado` como selo pequeno (10 px) colorido pelo dano:
  Mint/Near Mint verde → Lightly lima → Moderately âmbar → Heavily laranja → Damaged vermelho (`--color-estado-0..4`).
- Testes: `testes/premium.teste.js`. **Atenção aos Termos (seção 5/8) e à página inicial se descreverem o fórum como livre
  para quem tem conta** — o texto legal não foi alterado.

## Lacrados (registro de produtos fechados)

Página `/lacrados/` (entrada pelo menu da conta e por um botão na tela do Fichário). Registro MANUAL: nome, tipo
(booster, display, ETB, bundle, lata, box, deck, outro), coleção em texto livre, idioma, quantidade, preço pago e valor
atual, os dois POR UNIDADE e em reais, data da compra e observação.

- **Só assinante cadastra, edita e apaga** (403 com `soAssinante`; o administrador também pode). Quem cancela continua
  VENDO o que registrou. A regra mora no servidor (`src/api/routes/lacrados.rotas.js`); a tela só esconde o botão.
- Rotas: `GET/POST /lacrados`, `PATCH/DELETE /lacrados/:id`. Tabela `lacrado` (`ON DELETE CASCADE`: apagar a conta apaga
  o registro). O de outra conta dá 404. Limite de 500 por pessoa. Tudo é validado no servidor (tipo e idioma só da lista,
  quantidade inteira de 1 a 9999, dinheiro de 0 a 10 milhões arredondado em centavos, data real e não futura).
- Os totais saem do servidor (`resumir` em `src/lacrados/lacrados.repo.js`): investido = preço pago × quantidade; valor
  atual = valor × quantidade; a diferença compara SÓ os produtos que têm os dois números. Produto sem um deles é contado
  à parte e a tela avisa: nunca vira zero escondido (parece lucro ou prejuízo que não existe).
- NÃO entra no valor total da coleção de cartas, de propósito (a tela diz isso). Não há preço automático: não existe fonte
  gratuita de preço de lacrado (o catálogo da Jornada Games, quando for retomado, é o caminho provável).

## Painel do mercado (página inicial, aberto a visitantes)

Seção "O mercado hoje" na home, com quatro abas: **Em alta**, **Em queda**, **Mais valiosas** e **Mais adicionadas**.

- **Não existe "mais negociadas".** Nenhuma fonte gratuita traz volume de vendas por carta, e o painel não promete o que
  não sabe. Se um dia houver fonte paga de vendas (PokemonPriceTracker/Scrydex), aí sim; até lá, não usar esse nome.
- Fonte dos preços: **TCGdex** (`src/mercado/tcgdex.js`), que atualiza todo dia. A pokemontcg.io (fonte da coleção)
  tem preços com semanas ou meses de atraso e NÃO serve para "em alta". São bancos independentes: o id da TCGdex
  ("sv03.5-199") não é o da pokemontcg.io ("sv3pt5-199"); tabela própria `mercado_carta`.
- A TCGdex só dá preço carta a carta, então o conjunto é limitado (raridades de caça modernas, ~1,7 mil cartas, em
  `RARIDADES`) e o job (`mercado.job.js`) é "considerado": 3 consultas simultâneas com pausa, só o que está velho
  (mais de 20 h), retomável depois de reiniciar, desiste da rodada após 25 falhas seguidas. A TCGdex não publica
  limite nem termos comerciais: **antes de crescer o uso, perguntar a eles** (Discord/GitHub); sem garantia de disponibilidade.
- Variação = média de 7 dias contra a de 30 do Cardmarket (euro), sempre do MESMO par normal ou holo. Só entra carta com
  média de 30 dias acima de € 3 (senão "4 para 6 centavos" vira +50%) e movimento de pelo menos 3%. Dado que a fonte não
  atualiza há mais de 4 dias sai do painel: melhor painel menor que "em alta" velho.
- "Mais adicionadas" é dado NOSSO e só agregado: pessoas diferentes nos últimos 7 dias, e só entra carta com 2 ou mais
  pessoas (com 1 mostraria o que uma pessoa faz). Nunca expor quem.
- A rota `GET /api/mercado/painel` é pública (antes do `exigirLogin`), com `Cache-Control: public, max-age=300`. As imagens vêm de
  `assets.tcgdex.net` (liberado no CSP). A home some com o painel inteiro se a API falhar ou não houver nada.
- O painel diz de onde vêm os dados e que são movimentos de mercado, não recomendação de compra ou venda.
- **Ranking "Cartas que mais valorizaram" (2026-12-07) — TIRADO DA TELA COLEÇÃO por pedido do dono (por enquanto):** a rota, o
  `valorizacao.js` e o histórico diário continuam prontos (o histórico segue juntando dados); para voltar, é recolocar a
  `<section id="valorizacao">` e o script no `public/colecao/index.html` (está no commit `3eae222`). `GET /api/mercado/valorizacao?periodo=1d|7d|30d`
  (pública, cache 5 min; `public/assets/js/valorizacao.js`). É o mercado todo (as cartas acompanhadas em `mercado_carta`),
  não só as da pessoa. Cada período diz o que mede (`PERIODOS` em `src/mercado/ranking.js`, que o servidor devolve):
  **24 h** = média de 1 dia contra a de 7 (Cardmarket, piso € 10, porque a média de um dia vem de poucas vendas);
  **7 dias** = média de 7 contra a de 30 (a mesma conta do "Em alta"); **30 dias** = preço de hoje contra o de 30 dias
  atrás no TCGplayer, pelo histórico DIÁRIO que o job guarda em `mercado_historico` (a fonte só dá médias de até 30 dias).
  Enquanto o histórico não cobre 30 dias a resposta diz `juntandoDados: true` (e quantos dias já tem) em vez de listar uma
  conta que não é de 30 dias. Só entra carta com dado fresco (até 4 dias), que subiu pelo menos 3% e acima do piso.

## Gráfico interativo da coleção

Em `/colecao/`, "Evolução do portfólio": períodos **7D, 1M, 3M, 6M e Tudo** (liberados a todos, inclusive no plano grátis),
cursor que segue o mouse, o dedo ou as setas do teclado, e o cabeçalho troca para o valor e a data do dia tocado.
- Conta pura em `public/assets/js/grafico-colecao.js` (períodos, variação, ponto mais próximo; testada em
  `testes/grafico-colecao.teste.js`); só `criarGrafico` desenha. O servidor entrega a série inteira (`DIAS_DA_SERIE`
  em `colecao.rotas.js`) e trocar de período só recorta no navegador.
- **Não existe "1D"**: guardamos um preço por carta por dia.
- O rótulo da variação diz o que foi medido: "nos últimos 30 dias" só quando o histórico cobre o período; senão
  "desde DD/MM". A variação inclui cartas adicionadas no período (a tela avisa); não é só valorização.
- A escala segue o valor; a linha tracejada do custo só entra se não achatar a variação (senão o custo aparece
  só no cabeçalho, ao tocar). `touch-action: pan-y` no canvas: arrastar na horizontal move o cursor, na vertical rola a página.
- O gráfico da página de uma carta (`carta.js`) continua o antigo, estático.

## Abertura da coleção e troca de página

`/colecao/` é a tela de abertura do app: valor, variação do período, gráfico de borda a borda, períodos e **Mais
valiosas** (4 cartas, preço da unidade e variação desde o último registro) antes de qualquer outra coisa; custo e
ganho (escondidos se nenhuma carta tem preço pago), cartas e avisos vêm depois.

O servidor fica longe (~230 ms de ida e volta), então cada pedido a mais é tela preta:
- `/assets` sai com versão no endereço (`src/api/arquivos-versionados.js`): o celular guarda por um ano e só baixa de
  novo quando um arquivo muda. Sem passo de build: o servidor reescreve os endereços nas páginas. Por isso
  **importar sempre por caminho relativo** (`./api.js`, nunca `/assets/js/api.js`) e, em imagem criada por script,
  `new URL('../img/x', import.meta.url)`. `offline.html` fica de fora de propósito.
- `@view-transition { navigation: auto }` mantém a página atual até a próxima estar pronta (sem piscar preto).
- O menu de baixo é desenhado antes de qualquer chamada ao servidor; o service worker usa navigation preload.
- O bloqueio do fórum confere o caminho **decodificado e normalizado**: `//forum/` ou `/%66orum/` passavam antes.

**Abertura do app (fluida, no modelo do Collectr).** Sequência: imagem de abertura do iPhone → logo da Valta → tela se
dissolve → esqueleto → conteúdo entra com fade. Nada fica vazio nem pisca.
- `js/abertura.js` (script comum, no `<head>` só de `/colecao/`) liga a classe `abertura` no `<html>` **só no app
  instalado e só na 1ª página** (`sessionStorage`). O CSS (`html.abertura::before/::after`) desenha fundo + logo, com a
  logo **embutida no CSS** (data URI: aparece junto com o fundo, sem outro pedido). Se mudar a logo, atualize a cópia.
- `fecharAbertura()` (`api.js`) roda assim que o login é conferido: espera o mínimo de 700 ms (a logo termina de
  surgir), dissolve em 400 ms e tira as classes. Rede de segurança: 8 s no próprio `abertura.js`.
- `/colecao/` nasce com `<main class="carregando">`: valor, detalhe, gráfico e listas viram blocos que pulsam
  (`.esqueleto--*`). Quando os dados chegam, `colecao.js` troca para `surgindo` e o conteúdo entra em sequência.
  A entrada suave é só nesta tela (`.surgindo > *`), nunca em `.conteudo` geral, senão toda página atrasa.
- `public/assets/img/abertura/<L>x<A>.png`: imagens `apple-touch-startup-image` (12 tamanhos de iPhone), com o
  **mesmo fundo e logo** do CSS, para não haver salto. Geradas por script a partir do CSS; se mudar o fundo ou a logo,
  gerar de novo. O iOS só lê essas imagens **na hora de adicionar à Tela de Início**: quem já instalou precisa remover
  o app e adicionar de novo para ver a mudança.

## Quanto dura o login

- **No navegador (site):** 30 min sem uso, no máximo 12 h, cookie apagado ao fechar (como sempre).
- **No app instalado no celular:** continua conectado, 30 dias sem uso, no máximo 90 (`SESSAO_LEMBRAR_DIAS`,
  `SESSAO_LEMBRAR_MAXIMO_DIAS`). A tela de entrar manda `appDoCelular: true`; o dono pediu que fosse só no app.
- **Administrador nunca** ganha sessão longa (enxerga dados de menores); quem vira admin perde a que tinha.
- "Sair", troca/redefinição de senha e suspensão encerram antes do prazo. Mudar prazos = atualizar a Política de
  Privacidade (seções de retenção e cookies) no mesmo commit.

## App instalável no celular (PWA)

Não é app de loja: é o próprio site instalado (`manifest.webmanifest`, ícones `app-*.png` e `apple-touch-icon.png`,
`sw.js`, `offline.html`, `assets/js/app-instalavel.js`). Loja (Google Play/App Store) é decisão futura do dono.
- "Instalar o app" aparece na home e no menu do avatar só onde dá para instalar; no iPhone abre o passo a passo.
  Qualquer elemento com `data-instalar-app` vira botão. No iPhone o app tem sessão própria (entra de novo).
- **O service worker não guarda páginas, scripts nem respostas da API** — só a tela "sem internet". Motivo: preço
  velho parecer atual, conta de uma pessoa legível em celular compartilhado e arquivos velhos misturados com novos
  depois de publicar. Não acrescentar cache de dados sem decidir isso com o dono. Mudou a tela sem internet ou os
  arquivos dela? Suba a `VERSAO` em `sw.js`.
- **Toda página nova** precisa das quatro linhas do cabeçalho (manifest, theme-color, apple-touch-icon e título do
  app); `testes/app.teste.js` cobra.
- Os ícones foram desenhados a partir de `logo-simbolo.svg`; mudou o logo, gerar de novo (192, 512, 512 com
  margem para recorte e 180).

## Busca pela foto da carta

O botão de câmera em Buscar lê a carta **no aparelho** (OCR Tesseract.js, sem IA paga e sem enviar a
foto a ninguém). A câmera abre um quadro no formato da carta; a foto da galeria também serve.
- O leitor (~11 MB) fica **versionado** em `public/vendor/tesseract/` e é servido por nós: a CSP continua
  `script-src 'self'` (só ganhou `'wasm-unsafe-eval'`, que libera compilar WebAssembly e não eval de JS).
  Não trocar por CDN. É carregado sob demanda (import dinâmico), então só quem usa a câmera baixa.
- Lê duas faixas: o **número impresso** no rodapé (`025/165`) e o **nome** no topo. O número é a pista firme:
  `GET /cartas/buscar?numero=25&total=165` consulta `number:25 set.printedTotal:165`. O nome só ordena e é
  plano B. A tela sempre mostra o que foi lido para a pessoa corrigir.
- O campo de busca também aceita **número digitado**: `025/165`, `25`, `pikachu 25`, `SWSH123`
  (`interpretarBusca`). Texto que parecia número mas não achou nada é tentado de novo como nome.
- As regras de texto (`leitura-carta.js`) são funções puras, testadas em `testes/foto.teste.js`.
- Limite conhecido: o OCR erra com brilho forte e carta inclinada; sem número nem nome legíveis a tela pede
  outra foto ou o nome digitado.

## Comandos

Mesmo ambiente do dono do omvazap: **Windows PowerShell 5.1**, onde `&&` não existe e `npm.ps1` é
bloqueado pela política de execução. Por isso os atalhos `.cmd` na raiz:

| Atalho | Equivalente |
|---|---|
| `iniciar.cmd` | `node src/index.js` |
| `testar.cmd` | roda os três testes: acesso, coleção, preços |
| `limpar.cmd` | apaga `data/valtatcg.db*` (pede confirmação) |

Scripts do `package.json`: `start`, `dev`, `test`, `db:seed`, `db:reset`.

## Stack

- **Node.js puro (ESM)**, sem TypeScript e sem bundler.
- **SQLite via `node:sqlite`** (embutido no Node 22.5+) — sem dependência nativa, sem servidor de banco.
- **Express** na API. Cliente da pokemontcg.io feito com `fetch` puro, sem SDK.
- Frontend em **HTML + CSS + JavaScript puro**, sem framework e sem build.

Regra prática: só adicionar dependência quando a alternativa nativa custar mais do que ela. Hash de
senha e sessão são feitos com recursos nativos (`node:crypto`), de propósito.

## Preço das cartas

A pokemontcg.io devolve preço só em dólar (via tcgplayer) e por variante (normal, holofoil,
reverseHolofoil, 1stEditionHolofoil, 1stEditionNormal). O cardmarket (euro) é ignorado de propósito —
misturar moedas no valor do portfólio criaria um número sem sentido. `cartas.repo.js` guarda **um**
preço representativo por carta (não por variante possuída) — ver `extrairPrecoMercado()` para a ordem
de preferência. Isso é uma simplificação de v1; refinar por variante fica para depois, se importar.

A API não tem endpoint de histórico. O gráfico de evolução é construído por nós: um job
(`portfolio/precos.job.js`) roda no boot e a cada 24h, e grava uma linha por dia em `preco_historico`
só para as cartas que alguém realmente possui — não para o cache inteiro.

A variação mostrada na busca ("sem histórico" quando não há) compara com o último dia anterior em que NÓS vimos
o preço da carta. Por isso o job diário também renova, em lotes de 25 (`obterCartasPorIds`), as cartas que
**só apareceram em buscas** nas últimas 2 semanas (`carta_cache.visto_em`, marcado por busca/página da carta;
o job não o renova, então carta que ninguém volta a procurar sai do acompanhamento). Carta nunca vista antes
continua "sem histórico" até o dia seguinte à primeira busca: a pokemontcg.io não tem preço retroativo.

A busca da pokemontcg.io não aceita `*` dentro de aspas (`name:"pika*"` derruba a busca) — só
wildcard sem aspas funciona. Por isso `pokemontcg/cliente.js` usa prefixo sem aspas para busca de uma
palavra e frase exata entre aspas (sem wildcard) para nomes com espaço. A API também devolve 500/502
esporádicos mesmo em consultas válidas (mais comum sem `X-Api-Key`) — o cliente já repete a chamada
algumas vezes antes de desistir.

## Convenções de código

- **Nomes em português** (arquivos, funções, variáveis, colunas do banco) — o dono do projeto lê o código.
- Comentários explicam **por quê**, não o quê.
- Repositórios (`src/**/*.repo.js`) são a única camada que fala com o banco.

## Convenções de CSS

- **Layout só com Flexbox** (sem CSS Grid), classes utilitárias pequenas e combináveis.
- **Separador `--` entre palavras** no nome da classe: `.flex--row`, `.gap--4`.
- **Nenhuma cor literal fora do `:root`** — tudo via token (`--color-primary`, `--color-danger`).
- `public/assets/css/global/global.css` = utilitários agnósticos (copiado do omvazap sem alteração —
  serve para qualquer projeto).
- `public/assets/css/project/project.css` = tokens e componentes deste projeto (tema escuro + verde-água).
- Uma página = um arquivo HTML, cada página em sua própria pasta.

## Segurança (não negociável)

- Nunca montar HTML com dado do usuário via `innerHTML` — só `textContent`.
- Segredos só em `.env` (fora do Git). Nada de chave no código ou no frontend.
- Senha sempre com hash + salt (`scrypt`), nunca em texto puro nem reversível.
- Comparação de senha em tempo constante (`timingSafeEqual`), nunca `===`.
