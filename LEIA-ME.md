# Testador de Listas (versão web)

Mostra suas listas M3U, testa os canais e calcula a internet mínima de cada um. Instala no celular.

## 1. Colocar no GitHub Pages

1. No GitHub, crie um repositório **público**. No plano gratuito, o Pages só funciona em repositório público.
2. Descompacte o arquivo e envie **o conteúdo** da pasta (o `index.html` precisa ficar na raiz) em **Add file > Upload files**. Envie também as pastas `icones` e `auxiliar`.
3. Em **Settings > Pages**, escolha **Deploy from a branch**, a branch `main` e a pasta `/ (root)`. Salve.
4. Espere alguns minutos e abra `https://SEU-USUARIO.github.io/NOME-DO-REPOSITORIO/`.
5. No celular, abra esse endereço e toque em **Instalar**.

Nunca coloque suas listas no repositório: ele é público, e os links podem conter usuário e senha.

## 2. Servidor auxiliar (necessário para links http://)

O GitHub Pages usa https, e o navegador bloqueia links http:// nessas páginas. Muitos servidores https também não aceitam testes vindos de uma página. O auxiliar resolve os dois casos com um Worker do Cloudflare, no plano gratuito.

1. Crie uma conta em https://dash.cloudflare.com
2. Em **Workers & Pages**, crie um **Worker** e publique o exemplo.
3. Clique em **Edit code**, apague tudo, cole o conteúdo de `auxiliar/worker.js` e publique (**Deploy**).
4. Em **Settings > Variables and Secrets**, crie um segredo (**Secret**) chamado `CHAVE`, com uma senha longa inventada por você.
5. No aplicativo, abra **Ajustes** e informe o endereço do Worker (`https://...workers.dev`) e a chave.

Os nomes dos menus podem mudar. O link da lista, com usuário e senha, passa pelo seu Worker. Ele não grava nada e não repassa vídeo.

Limites do auxiliar:

- Não acessa servidores por número de IP, só por nome.
- Alguns provedores bloqueiam acessos vindos do Cloudflare. O canal aparece como "A conferir" ou "Fora do ar", mesmo funcionando em casa.
- Ele testa a partir da internet do Cloudflare, não da rede do cliente.

## 3. Como ler os resultados

- **Mínimo X Mbps**: consumo medido do vídeo mais 50% de folga, para uma tela. Nos canais ao vivo, a medida é de um trecho curto e pode variar.
- **Funcionando**: o canal enviou vídeo naquele momento. Não avalia a imagem.
- As listas ficam só no aparelho. Limpar os dados do navegador apaga tudo.
