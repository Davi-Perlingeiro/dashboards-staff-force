'use strict';

/**
 * Servidor estático para os dashboards da Staff Force.
 *
 * Protegido por autenticação básica. IMPORTANTE: se DASH_SENHA não estiver
 * definida, o servidor não serve nada — falha fechado de propósito, para que
 * um deploy sem a variável configurada nunca exponha os dados.
 *
 * Variáveis de ambiente:
 *   DASH_SENHA    (obrigatória) senha de acesso
 *   DASH_USUARIO  (opcional) usuário; padrão "staff"
 *   PORT          definida automaticamente pelo Railway
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORTA = process.env.PORT || 3000;
const USUARIO = process.env.DASH_USUARIO || 'staff';
const SENHA = process.env.DASH_SENHA || '';
const RAIZ = path.join(__dirname, 'public');

const TIPOS = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

/** Compara sem vazar o tamanho nem o conteúdo pelo tempo de resposta. */
function igualSeguro(a, b) {
  const ba = Buffer.from(String(a), 'utf8');
  const bb = Buffer.from(String(b), 'utf8');
  const tam = Math.max(ba.length, bb.length, 1);
  const pa = Buffer.alloc(tam);
  const pb = Buffer.alloc(tam);
  ba.copy(pa);
  bb.copy(pb);
  return crypto.timingSafeEqual(pa, pb) && ba.length === bb.length;
}

function autorizado(req) {
  if (!SENHA) return false; // sem senha configurada, ninguém entra
  const cabecalho = req.headers.authorization || '';
  const [esquema, credencial] = cabecalho.split(' ');
  if (esquema !== 'Basic' || !credencial) return false;
  let texto;
  try {
    texto = Buffer.from(credencial, 'base64').toString('utf8');
  } catch {
    return false;
  }
  const corte = texto.indexOf(':');
  if (corte < 0) return false;
  const usuarioOk = igualSeguro(texto.slice(0, corte), USUARIO);
  const senhaOk = igualSeguro(texto.slice(corte + 1), SENHA);
  return usuarioOk && senhaOk;
}

function responder(res, status, tipo, corpo) {
  res.writeHead(status, {
    'Content-Type': tipo,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store',
  });
  res.end(corpo);
}

const PAGINA_SEM_SENHA = `<!doctype html><meta charset="utf-8">
<title>Configuração pendente</title>
<style>body{font-family:system-ui,sans-serif;max-width:34rem;margin:15vh auto;padding:0 1.5rem;
line-height:1.6;color:#101418}code{background:#eef2f7;padding:.1rem .4rem;border-radius:4px}</style>
<h1>Configuração pendente</h1>
<p>A variável de ambiente <code>DASH_SENHA</code> ainda não foi definida, então o site
está fechado para todo mundo.</p>
<p>Defina a senha no painel do Railway (aba <strong>Variables</strong>) ou pelo terminal:</p>
<p><code>railway variables --set "DASH_SENHA=sua-senha-aqui"</code></p>`;

const servidor = http.createServer((req, res) => {
  // healthcheck fica aberto para o Railway conseguir verificar o serviço
  if (req.url === '/healthz') {
    return responder(res, 200, 'text/plain; charset=utf-8', SENHA ? 'ok' : 'sem senha');
  }

  if (!SENHA) {
    return responder(res, 503, 'text/html; charset=utf-8', PAGINA_SEM_SENHA);
  }

  if (!autorizado(req)) {
    res.writeHead(401, {
      'WWW-Authenticate': 'Basic realm="Dashboards Staff Force", charset="UTF-8"',
      'Content-Type': 'text/plain; charset=utf-8',
    });
    return res.end('Acesso restrito.');
  }

  let caminho;
  try {
    caminho = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch {
    return responder(res, 400, 'text/plain; charset=utf-8', 'Endereço inválido.');
  }
  if (caminho.endsWith('/')) caminho += 'index.html';

  // normalize + prefixo garantem que ninguém saia da pasta public
  const alvo = path.normalize(path.join(RAIZ, caminho));
  if (alvo !== RAIZ && !alvo.startsWith(RAIZ + path.sep)) {
    return responder(res, 403, 'text/plain; charset=utf-8', 'Acesso negado.');
  }

  fs.stat(alvo, (erro, info) => {
    if (erro || !info.isFile()) {
      return responder(res, 404, 'text/plain; charset=utf-8', 'Página não encontrada.');
    }
    const tipo = TIPOS[path.extname(alvo).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': tipo,
      'Content-Length': info.size,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    });
    fs.createReadStream(alvo).pipe(res);
  });
});

servidor.listen(PORTA, () => {
  console.log(`[dashboards] ouvindo na porta ${PORTA}`);
  if (!SENHA) console.warn('[dashboards] DASH_SENHA nao definida - servindo apenas a pagina de aviso.');
});
