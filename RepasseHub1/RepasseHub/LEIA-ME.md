# RepasseHub — painel + bot de repasses

O sistema lê os carros dos grupos de repasse do WhatsApp, calcula a comissão e mostra
tudo num painel no navegador. Lá vocês decidem: **Anunciar**, **Não compro** ou, depois, **Vendido**.

---

## Ligar
Dê dois cliques em **`LIGAR.bat`**.
- Uma janela preta abre (é o sistema; **deixe aberta**).
- Alguns segundos depois o navegador abre em **http://localhost:3000**.

Para desligar: feche a janela preta (ou Ctrl + C e depois **S**).

**Só para ver como funciona, sem mexer no WhatsApp:** dois cliques em **`DEMONSTRACAO.bat`**.
Abre o painel com 260 carros de exemplo (ficam na pasta `dados-demo`, separados dos reais).

## Primeira vez nesta pasta
1. Copie as pastas **`auth`** (seu login do WhatsApp) e **`node_modules`** da versão antiga para cá.
   - Sem a `auth`: vai aparecer um QR Code — escaneie em WhatsApp › Aparelhos conectados.
     O QR aparece também no painel (clique em "WhatsApp" no canto de baixo).
   - Sem a `node_modules`: abra o `cmd` nesta pasta e rode `npm install`.
2. Ligue com o `LIGAR.bat`.
3. Vá em **Grupos** e ligue os grupos de repasse que o sistema deve ler.
4. Confira **Configurações** (comissão, grupo de aprovação, grupo de publicação).

## Abrir no celular
Com o PC ligado e o celular **no mesmo Wi-Fi**, a janela preta mostra um endereço tipo
`http://192.168.0.15:3000`. Abra esse endereço no navegador do celular.
Na primeira vez o Windows pode perguntar se libera o acesso na rede: clique em **Permitir**.

---

## As telas
| Tela | Para que serve |
|---|---|
| **Início** | Resumo: carros que chegaram, anunciados, vendidos, ganho, comissão a receber, carros parados |
| **Para decidir** | Carros que chegaram dos grupos. Botões **Anunciar** e **Não anunciar**. Dá para marcar vários de uma vez |
| **Anunciados** | Carros no seu grupo. Marque **Negociando**, **Reservado** (com o nome de quem reservou) ou **Vendido**. A aba **⏰ Parados** mostra carros anunciados há muitos dias — dá para **anunciar de novo** com um botão |
| **Vendidos** | Vendas registradas. Clique no carro para anotar gastos e ver o lucro |
| **Não anunciados** | Carros que vocês preferiram não anunciar (dá para voltar atrás) |
| **Todos os carros** | Histórico completo em tabela, com filtros |
| **Clientes** | Cadastre o que cada cliente procura ("João: Creta até 90 mil, 2018+"). Quando chegar um carro que combina, o sistema avisa no painel e no grupo adm, e tem botão **Mandar pro cliente** |
| **Dinheiro** | Por mês: total das vendas, quanto foi pago nos repasses, gastos e **lucro de verdade** |
| **Perguntar** | Perguntas prontas ("Quanto ganhamos este mês?") ou escreva do seu jeito: "onix até 50 mil" |
| **Grupos** | Liga/desliga a leitura de cada grupo e mostra quantos carros cada um mandou e quantos vocês aproveitaram |
| **Configurações** | Senhas de quem usa, comissão, assinatura, grupos, dias para "parado" etc. |

Clique em qualquer carro para ver: todas as fotos, **de qual grupo veio**, **quem postou** (com botão para chamar o lojista),
clientes que procuram esse carro, gastos e lucro, preço x FIPE, o anúncio original e quem decidiu cada coisa.

## Senha (recomendado antes de usar no celular)
Em **Configurações > Quem usa o sistema**, cadastre cada pessoa (ex.: Pai e Mãe) com uma senha.
A partir daí o painel pede senha para entrar e mostra quem anunciou/vendeu cada carro.
Esqueceu a senha? Quem estiver logado pode trocar a senha dos outros em Configurações.

## Comandos no grupo adm (continuam funcionando)
| Mande | O que faz |
|---|---|
| `ok 12` | publica o carro 12 |
| `nao 12` | marca como não anunciado |
| `preco 12 52000` | muda o preço anunciado |
| `vendido 12` ou `vendido 12 51000` | marca como vendido |
| `info 12` | mostra de qual grupo e de quem é o carro |
| `lista` | carros esperando decisão |

Com muitos grupos, o adm pode ficar cheio. Em Configurações dá para desligar
"Mandar prévia no grupo de aprovação" e decidir só pelo painel.

## Cuidados
- O sistema só funciona com o PC ligado e a janela preta aberta.
- Não diminua muito o intervalo entre publicações (risco de bloqueio do número).
- A pasta **`auth`** é o login do WhatsApp: não mande para ninguém.
- Os dados ficam em **`dados`** (banco `repasses.db` + fotos). Para fazer backup, copie essa pasta.
- Fotos de carros descartados são apagadas sozinhas depois de alguns dias (fica só a primeira, como miniatura).

## Problemas comuns
- **"No such built-in module: node:sqlite"** → o Node está velho. Instale a versão LTS em nodejs.org.
- **"A porta 3000 já está em uso"** → o sistema já está aberto em outra janela.
- **Carro não aparece** → confira em Grupos se o grupo está ligado e se o anúncio tem preço e foto.
- **Testar o leitor de preço:** cole anúncios em `exemplos.txt` (separados por `---`) e rode `npm run teste`.
