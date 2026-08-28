'use strict';

/**
 * Servidor dos dashboards da Staff Force.
 *
 * Serve os HTMLs de public/ atras de autenticacao basica e guarda os dados
 * enviados pelo botao "Salvar no servidor" de cada dashboard.
 *
 * IMPORTANTE: se DASH_SENHA nao estiver definida, nada e servido -- falha
 * fechado de proposito, para que um deploy mal configurado nunca exponha os
 * dados.
 *
 * Variaveis de ambiente:
 *   DASH_SENHA    (obrigatoria) senha de acesso
 *   DASH_USUARIO  (opcional) usuario; padrao "staff"
 *   DADOS_DIR     (opcional) onde guardar os dados salvos; padrao ./dados
 *                 No Railway aponta para o volume, para sobreviver a deploys.
 *   PORT          definida automaticamente pelo Railway
 */

const http = require('http');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const crypto = require('crypto');

const PORTA = process.env.PORT || 3000;
const USUARIO = process.env.DASH_USUARIO || 'staff';
const SENHA = process.env.DASH_SENHA || '';
const RAIZ = path.join(__dirname, 'public');
const DADOS_DIR = process.env.DADOS_DIR || path.join(__dirname, 'dados');

const PAINEIS = new Set(['receita', 'faturamento']);
const LIMITE_CORPO = 8 * 1024 * 1024; // 8 MB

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

/* ---------- autenticacao ---------- */

/** Compara sem vazar tamanho nem conteudo pelo tempo de resposta. */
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
  if (!SENHA) return false;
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
  return igualSeguro(texto.slice(0, corte), USUARIO) && igualSeguro(texto.slice(corte + 1), SENHA);
}

/* ---------- respostas ---------- */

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

const json = (res, status, obj) =>
  responder(res, status, 'application/json; charset=utf-8', JSON.stringify(obj));

const PAGINA_SEM_SENHA = `<!doctype html><meta charset="utf-8">
<title>Configuração pendente</title>
<style>body{font-family:system-ui,sans-serif;max-width:34rem;margin:15vh auto;padding:0 1.5rem;
line-height:1.6;color:#101418}code{background:#eef2f7;padding:.1rem .4rem;border-radius:4px}</style>
<h1>Configuração pendente</h1>
<p>A variável de ambiente <code>DASH_SENHA</code> ainda não foi definida, então o site
está fechado para todo mundo.</p>
<p>Defina a senha no painel do Railway (aba <strong>Variables</strong>) ou pelo terminal:</p>
<p><code>railway variables --set "DASH_SENHA=sua-senha-aqui"</code></p>`;

/* ---------- dados salvos ---------- */

const arquivoDoPainel = (painel) => path.join(DADOS_DIR, `${painel}.json`);

function lerCorpo(req) {
  return new Promise((resolve, reject) => {
    const pedacos = [];
    let total = 0;
    req.on('data', (p) => {
      total += p.length;
      if (total > LIMITE_CORPO) {
        reject(Object.assign(new Error('corpo grande demais'), { codigo: 413 }));
        req.destroy();
        return;
      }
      pedacos.push(p);
    });
    req.on('end', () => resolve(Buffer.concat(pedacos).toString('utf8')));
    req.on('error', reject);
  });
}

/** Aceita apenas o formato que os dashboards produzem. */
function validar(dados) {
  if (!dados || typeof dados !== 'object' || Array.isArray(dados)) return 'payload não é um objeto';
  if (!Array.isArray(dados.fatos) || !dados.fatos.length) return 'sem a lista de fatos';
  if (!Array.isArray(dados.meses) || !dados.meses.length) return 'sem a lista de meses';
  if (!Array.isArray(dados.clientes) || !dados.clientes.length) return 'sem a lista de clientes';
  if (!dados.fatos.every((f) => Array.isArray(f) && f.every((v) => v === null || typeof v === 'number')))
    return 'os fatos precisam ser listas de números';
  return null;
}

/** Guarda so o que vai ser exibido, e limpa para nao virar vetor de injecao. */
function textoLimpo(v, max) {
  if (typeof v !== 'string') return '';
  // remove caracteres de controle sem escreve-los no codigo-fonte
  const visivel = [...v].filter((c) => {
    const cod = c.codePointAt(0);
    return cod >= 32 && cod !== 127;
  });
  return visivel.join('').trim().slice(0, max);
}

async function gravar(painel, conteudo) {
  await fsp.mkdir(DADOS_DIR, { recursive: true });
  const destino = arquivoDoPainel(painel);
  const temporario = `${destino}.${process.pid}.tmp`;
  await fsp.writeFile(temporario, JSON.stringify(conteudo), 'utf8');
  await fsp.rename(temporario, destino); // troca atomica: ninguem le pela metade
}

async function tratarApi(req, res, painel) {
  if (!PAINEIS.has(painel)) return json(res, 404, { erro: 'painel desconhecido' });

  if (req.method === 'GET') {
    try {
      const bruto = await fsp.readFile(arquivoDoPainel(painel), 'utf8');
      return responder(res, 200, 'application/json; charset=utf-8', bruto);
    } catch {
      return json(res, 404, { erro: 'nenhum dado salvo' });
    }
  }

  if (req.method === 'POST') {
    let corpo;
    try {
      corpo = await lerCorpo(req);
    } catch (e) {
      return json(res, e.codigo === 413 ? 413 : 400, { erro: 'não consegui ler o envio' });
    }
    let recebido;
    try {
      recebido = JSON.parse(corpo);
    } catch {
      return json(res, 400, { erro: 'JSON inválido' });
    }
    const problema = validar(recebido && recebido.dados);
    if (problema) return json(res, 422, { erro: `formato inesperado: ${problema}` });

    const registro = {
      dados: recebido.dados,
      meta: {
        arquivo: textoLimpo(recebido.arquivo, 160) || 'planilha',
        usuario: USUARIO,
        quando: new Date().toISOString(),
      },
    };
    try {
      await gravar(painel, registro);
    } catch (e) {
      console.error('[dashboards] falha ao gravar', painel, e);
      return json(res, 500, { erro: 'não consegui gravar no servidor' });
    }
    console.log(`[dashboards] ${painel} atualizado a partir de ${registro.meta.arquivo}`);
    return json(res, 200, { ok: true, meta: registro.meta });
  }

  if (req.method === 'DELETE') {
    try {
      await fsp.unlink(arquivoDoPainel(painel));
    } catch {
      /* ja nao existia */
    }
    return json(res, 200, { ok: true });
  }

  res.writeHead(405, { Allow: 'GET, POST, DELETE' });
  return res.end();
}

/* ---------- servidor ---------- */

const servidor = http.createServer((req, res) => {
  if (req.url === '/healthz') {
    return responder(res, 200, 'text/plain; charset=utf-8', SENHA ? 'ok' : 'sem senha');
  }

  if (!SENHA) return responder(res, 503, 'text/html; charset=utf-8', PAGINA_SEM_SENHA);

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

  const api = /^\/api\/dados\/([a-z]+)$/.exec(caminho);
  if (api) return tratarApi(req, res, api[1]);

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    return res.end();
  }

  if (caminho.endsWith('/')) caminho += 'index.html';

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
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(alvo).pipe(res);
  });
});

servidor.listen(PORTA, () => {
  console.log(`[dashboards] ouvindo na porta ${PORTA}`);
  console.log(`[dashboards] dados salvos em ${DADOS_DIR}`);
  if (!SENHA) console.warn('[dashboards] DASH_SENHA nao definida - servindo apenas a pagina de aviso.');
});
