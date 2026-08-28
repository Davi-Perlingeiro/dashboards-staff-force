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
| `DADOS_DIR` | não | `./dados` | Onde gravar os dados salvos. No Railway aponta para o volume `/dados`. |

Defina a senha no painel do Railway, em **Variables**, ou pelo terminal:

```powershell
railway variables --set "DASH_SENHA=sua-senha-aqui"
```

A rota `/healthz` fica aberta sem autenticação, porque o Railway a usa para verificar se
o serviço está de pé. Ela não devolve dado nenhum.

## Atualizar os dados pelo navegador

Cada dashboard tem um botão **Carregar planilha**. Depois de carregar, aparece
**Salvar no servidor**: a página envia os dados já processados para cá, o servidor grava
em disco, e todo mundo que abrir passa a ver essa versão.

A planilha em si nunca sobe — quem lê o `.xlsx`/`.xlsm` é o navegador de quem carregou.
O que trafega é só o JSON com os números que os gráficos usam.

| Rota | O que faz |
|---|---|
| `GET /api/dados/:painel` | Devolve os dados salvos, ou 404 se ainda não houver |
| `POST /api/dados/:painel` | Grava (valida o formato antes; grava de forma atômica) |
| `DELETE /api/dados/:painel` | Apaga, voltando aos dados embutidos no HTML |

`:painel` é `receita` ou `faturamento`. Tudo exige o mesmo login do site.

Os dados salvos ficam no volume montado em `/dados` (variável `DADOS_DIR`), então
sobrevivem a novos deploys. Rodando local sem essa variável, vão para `./dados`.

Na faixa do topo dá para voltar aos dados embutidos a qualquer momento, com
**usar os dados embutidos** — útil quando alguém salvou algo errado, ou quando você
regravou os dados pelo `atualizar-*.py` e quer que o HTML volte a mandar.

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
