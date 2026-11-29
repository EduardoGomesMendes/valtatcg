import { config } from './config.js';
import { criarLog } from './logger.js';
import { criarServidor } from './api/servidor.js';
import './db/index.js'; // cria/abre o banco antes de qualquer coisa
import { iniciarJobDePrecos } from './portfolio/precos.job.js';
import { iniciarJobDoMercado } from './mercado/mercado.job.js';
import { pagamento } from './pagamento/index.js';
import { apagarPassados } from './comunidade/eventos.repo.js';
import { limparSessoesVencidas } from './auth/usuarios.repo.js';
import { apagarBloqueiosAntigos } from './comunidade/moderacao.js';
import { apagarHistoricoDeCartasNaoPossuidas } from './portfolio/precos.repo.js';
import { limparAntigos as limparPedidosDeCadastro } from './auth/cadastros.repo.js';
import { limparAntigos as limparPedidosDeSenha } from './auth/redefinicoes.repo.js';
import { limparAntigas as limparCotasAntigas } from './portfolio/cota.repo.js';
import { migrarPrecosDoCache } from './portfolio/cartas.repo.js';

const log = criarLog('sistema');

/** Descobre se quem já está na porta é outra cópia do próprio valtatcg. */
async function jaEhOValtatcg(porta) {
  try {
    const resposta = await fetch(`http://localhost:${porta}/api/estado`, {
      signal: AbortSignal.timeout(2000),
    });
    const corpo = await resposta.json();
    return typeof corpo?.autenticado === 'boolean';
  } catch {
    return false;
  }
}

/**
 * Sobe o servidor HTTP traduzindo as falhas de porta para português.
 * Sem isso, o Node derruba o processo com um stack trace de 15 linhas.
 */
async function abrirPorta(app) {
  const porta = config.servidor.porta;

  return new Promise((resolve) => {
    const servidor = app.listen(porta);

    servidor.once('listening', () => {
      log.info(`painel em http://localhost:${porta}`);
      resolve(servidor);
    });

    servidor.once('error', async (erro) => {
      console.log('');
      if (erro.code === 'EADDRINUSE') {
        if (await jaEhOValtatcg(porta)) {
          log.warn(`o valtatcg JÁ ESTÁ RODANDO em http://localhost:${porta}`);
          log.warn('esta é uma segunda cópia e não precisa ficar aberta.');
        } else {
          log.error(`a porta ${porta} está ocupada por outro programa.`);
          log.warn(`solução: abra o arquivo .env e troque PORT=${porta} por outra porta (ex.: PORT=3301).`);
        }
      } else if (erro.code === 'EACCES') {
        log.error(`sem permissão para usar a porta ${porta}.`);
        log.warn('portas abaixo de 1024 exigem administrador. Use uma porta acima de 1024 no .env.');
      } else {
        log.error(`não consegui abrir a porta ${porta}: ${erro.message}`);
      }
      console.log('');
      resolve(null);
    });
  });
}

async function iniciar() {
  console.log('');
  log.info('valtatcg iniciando...');

  /*
    Decide o gateway agora, no boot, e não na primeira cobrança: quem acabou
    de mexer na chave precisa ver o resultado no log imediatamente, não
    descobrir num evento de webhook.
  */
  pagamento();

  // Cartas que já estavam em cache ganham os preços por variante e o preço padrão novo (versão comum, não a mais cara).
  try {
    const m = migrarPrecosDoCache();
    if (m.conferidas) log.info(`preços do cache atualizados: ${m.conferidas} carta(s), ${m.padraoMudou} com preço padrão diferente (histórico dessas reiniciado)`);
  } catch (erro) {
    log.error(`falha ao atualizar os preços do cache: ${erro.message}`);
  }

  const app = criarServidor();
  const servidor = await abrirPorta(app);
  if (!servidor) return; // a porta não subiu; a mensagem já foi explicada

  const pararJobDePrecos = iniciarJobDePrecos();
  const pararJobDoMercado = iniciarJobDoMercado();

  // Evento que já aconteceu é apagado: no boot e a cada 6 horas.
  const limparEventos = () => {
    try {
      const n = apagarPassados();
      if (n) log.info(`eventos passados apagados: ${n}`);
      const h = apagarHistoricoDeCartasNaoPossuidas();
      if (h) log.info(`histórico de preço de cartas sem dono apagado: ${h} registro(s)`);
      // Prazos prometidos na Política de Privacidade: não podem depender de alguém fazer um novo pedido.
      limparPedidosDeCadastro();
      limparPedidosDeSenha();
      limparCotasAntigas();
      limparSessoesVencidas();
      const b = apagarBloqueiosAntigos();
      if (b) log.info(`registros antigos de mensagens bloqueadas apagados: ${b}`);
    } catch (erro) {
      log.error(`falha ao apagar eventos passados: ${erro.message}`);
    }
  };
  limparEventos();
  setInterval(limparEventos, 6 * 60 * 60 * 1000).unref();

  const encerrar = (sinal) => {
    log.info(`recebido ${sinal}, encerrando...`);
    pararJobDePrecos();
    pararJobDoMercado();
    servidor.close();
    process.exit(0);
  };
  process.on('SIGINT', () => encerrar('SIGINT'));
  process.on('SIGTERM', () => encerrar('SIGTERM'));
}

process.on('unhandledRejection', (erro) => {
  log.error('promessa rejeitada sem tratamento:', erro?.message ?? erro);
});

iniciar().catch((erro) => {
  log.error('falha fatal na inicialização:', erro);
  process.exit(1);
});
