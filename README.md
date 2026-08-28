# Dashboards Staff Force

Servidor estático, protegido por senha, que hospeda os painéis gerenciais do financeiro
da Staff Force.

> **Este repositório não contém dados.** Os dashboards trazem faturamento e margem por
> cliente nominal embutidos no HTML, então eles ficam de fora daqui (ver `.gitignore`) e
> vão direto para o Railway. O que está versionado é só o servidor, a página inicial e o
> script de publicação.

## Como funciona

```
GitHub (público)                Railway (com senha)
  server.js                       server.js
  package.json                    package.json
  public/index.html               public/index.html
  publicar.ps1                    public/dashboard-receita.html       <- dados
                                  public/dashboard-faturamento.html   <- dados
```

O deploy não passa pelo GitHub. O `publicar.ps1` monta uma pasta de staging com o código
daqui mais os dashboards da pasta de trabalho, e chama `railway up` de lá.

## Segurança

O servidor usa autenticação básica e **falha fechado**: sem a variável `DASH_SENHA`
definida, ele responde 503 para tudo em vez de servir os arquivos. Um deploy mal
configurado não expõe os dados.

| Variável | Obrigatória | Padrão | Descrição |
|---|---|---|---|
| `DASH_SENHA` | sim | — | Senha de acesso. Sem ela o site fica fechado. |
| `DASH_USUARIO` | não | `staff` | Usuário do login. |
| `PORT` | não | `3000` | Definida automaticamente pelo Railway. |

Defina a senha no painel do Railway, em **Variables**, ou pelo terminal:

```powershell
railway variables --set "DASH_SENHA=sua-senha-aqui"
```

A rota `/healthz` fica aberta sem autenticação, porque o Railway a usa para verificar se
o serviço está de pé. Ela não devolve dado nenhum.

## Publicar uma atualização

```powershell
# 1. na pasta de trabalho, regravar os dados a partir das planilhas
python atualizar-dados.py
python atualizar-faturamento.py

# 2. neste repositório, enviar para o Railway
.\publicar.ps1
```

Para versionar mudanças no servidor ou na página inicial, é `git` normal — lembrando que
os `public/dashboard-*.html` são ignorados de propósito.

## Rodar local

```powershell
$env:DASH_SENHA = "teste"
npm start
# http://localhost:3000
```

Sem dependências: usa só a biblioteca padrão do Node (>= 20).
