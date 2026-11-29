/*
  Endereço com versão para os arquivos de estilo, script e imagem (`/assets/v-<versão>/...`).

  Por quê: sem isso o celular perguntava ao servidor por TODOS os arquivos a cada troca de página (~230 ms de ida e
  volta), e a tela ficava preta. Com a versão no endereço, o navegador guarda o arquivo por um ano e não pergunta mais;
  quando algum arquivo muda, a versão muda, o endereço muda e ele baixa de novo. Os scripts se importam por caminho
  relativo ('./api.js'), então herdam a versão sozinhos. Nada de dado de conta é guardado: só o que já é público.

  Não há passo de build: as páginas têm o endereço reescrito na hora de servir.
*/
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import express from 'express';

function listar(pasta, base = pasta) {
  return fs.readdirSync(pasta, { withFileTypes: true }).flatMap((item) => {
    const caminho = path.join(pasta, item.name);
    if (item.isDirectory()) return listar(caminho, base);
    const info = fs.statSync(caminho);
    return [`${path.relative(base, caminho)}:${info.size}:${info.mtimeMs}`];
  });
}

/**
 * Muda sempre que qualquer arquivo de /assets muda. Calculada a cada página servida (são poucas dezenas de arquivos),
 * e não só na subida: se um arquivo mudar sem o servidor reiniciar, ninguém fica preso na cópia velha por um ano.
 */
export function versaoDosArquivos(pasta) {
  return createHash('sha1').update(listar(pasta).sort().join('\n')).digest('hex').slice(0, 10);
}

/** Troca, na página, os endereços de /assets (absolutos ou relativos) pelo endereço com versão. */
export function reescreverEnderecos(html, versao) {
  return html.replace(/\b(href|src)="(?:\.\.\/|\.\/|\/)*assets\//g, `$1="/assets/v-${versao}/`);
}

/** Serve /assets: com a versão certa no endereço, guarda por um ano; sem versão (ou versão velha), confere sempre. */
export function arquivosVersionados(pastaPublica) {
  const pasta = path.join(pastaPublica, 'assets');
  const estatico = express.static(pasta, {
    setHeaders: (res) => {
      if (res.locals.versaoAtual) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    },
  });
  return (req, res, next) => {
    const achado = /^\/v-([a-f0-9]+)(\/.*)$/.exec(req.url);
    if (achado) {
      // Página aberta antes de uma publicação ainda pede a versão velha: entrega o arquivo atual, sem mandar guardar.
      res.locals.versaoAtual = achado[1] === versaoDosArquivos(pasta);
      req.url = achado[2];
    }
    estatico(req, res, next);
  };
}

/**
 * Serve as páginas (`index.html`) com os endereços versionados. A página em si é sempre conferida com o servidor.
 * Fica de fora o `offline.html`: o service worker o guarda junto com os estilos nos endereços sem versão.
 */
export function paginasVersionadas(pastaPublica) {
  const raiz = path.resolve(pastaPublica);
  return (req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const ehPasta = req.path.endsWith('/');
    if (!ehPasta && !req.path.endsWith('/index.html')) return next();

    let relativo;
    try {
      relativo = decodeURIComponent(ehPasta ? `${req.path}index.html` : req.path);
    } catch {
      return next();
    }
    const arquivo = path.join(raiz, relativo);
    if (!arquivo.startsWith(raiz + path.sep) || relativo.includes('\0')) return next();

    let html;
    try {
      html = fs.readFileSync(arquivo, 'utf8');
    } catch {
      return next();
    }
    if (!res.getHeader('Cache-Control')) res.setHeader('Cache-Control', 'no-cache');
    return res.type('html').send(reescreverEnderecos(html, versaoDosArquivos(path.join(raiz, 'assets'))));
  };
}
