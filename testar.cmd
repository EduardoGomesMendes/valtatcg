@echo off
chcp 65001 >nul
cd /d "%~dp0"
title valtatcg - testes
echo.
echo  Rodando os testes do valtatcg...
echo.
echo  --- acesso ---
node testes/acesso.teste.js
echo.
echo  --- colecao ---
node testes/colecao.teste.js
echo.
echo  --- precos ---
node testes/precos.teste.js
echo.
echo  --- admin ---
node testes/admin.teste.js
echo.
echo  --- assinaturas ---
node testes/assinaturas.teste.js
echo.
echo  --- avatar ---
node testes/avatar.teste.js
echo.
echo  --- seguranca ---
node testes/seguranca.teste.js
echo.
echo  --- lojas ---
node testes/lojas.teste.js
echo.
echo  --- forum ---
node testes/forum.teste.js
echo.
echo  --- eventos ---
node testes/eventos.teste.js
echo.
echo  --- cadastro ---
node testes/cadastro.teste.js
echo.
echo  --- moderacao ---
node testes/moderacao.teste.js
echo.
echo  --- paginas ---
node testes/paginas.teste.js
echo.
echo  --- cambio ---
node testes/cambio.teste.js
echo.
echo  --- foto ---
node testes/foto.teste.js
echo.
echo  --- lojas-marca ---
node testes/lojas-marca.teste.js
echo.
echo  --- confirmacao-email ---
node testes/confirmacao-email.teste.js
echo.
echo  --- redefinir-senha ---
node testes/redefinir-senha.teste.js
echo.
echo  --- webhook-asaas ---
node testes/webhook-asaas.teste.js
echo.
echo  --- revisao-geral ---
node testes/revisao-geral.teste.js
echo.
echo  --- termos ---
node testes/termos.teste.js
echo.
echo  --- aceite-forum ---
node testes/aceite-forum.teste.js
echo.
echo  --- backup ---
node testes/backup.teste.js
echo.
echo  --- plano-gratis ---
node testes/plano-gratis.teste.js
echo.
echo  --- estados-precos ---
node testes/estados-precos.teste.js
echo.
echo  --- fichario ---
node testes/fichario.teste.js
echo.
echo  --- fichario personalizado ---
node testes/fichario-pessoal.teste.js
echo.
echo  --- fichario geral e de colecao ---
node testes/fichario-geral.teste.js
echo.
echo  --- premium ---
node testes/premium.teste.js
echo.
echo  --- lacrados ---
node testes/lacrados.teste.js
echo.
echo  --- mercado ---
node testes/mercado.teste.js
echo.
echo  --- valorizacao ---
node testes/valorizacao.teste.js
echo.
echo  --- grafico da colecao ---
node testes/grafico-colecao.teste.js
echo.
echo  --- app instalavel ---
node testes/app.teste.js
echo.
echo  --- velocidade ---
node testes/velocidade.teste.js
echo.
echo  --- sessao ---
node testes/sessao.teste.js
echo.
pause
