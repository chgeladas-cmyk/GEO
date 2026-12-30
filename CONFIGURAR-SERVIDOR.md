# Ligar o login no servidor

## 1. Regras
Console do Firebase > Firestore Database > Regras: cole o conteúdo de `firestore.rules` e publique.

## 2. Primeiro administrador
1. Authentication > Users > Adicionar usuário (seu e-mail e uma senha forte). Copie o **UID**.
2. Firestore > Iniciar coleção `usuarios` > ID do documento = o UID. Campos:
   - `nome` (string)
   - `email` (string)
   - `perfil` (string): `ADMIN`
   - `ativo` (boolean): `true`

## 3. Testar em um aparelho só
Abra `login.html?servidor=1` no endereço do app (saia antes, se estiver logado).
Para voltar ao login local: `login.html?servidor=0`.

Confira: entrar; cadastrar um técnico em Usuários; definir a senha pelo e-mail recebido; entrar como técnico;
bloquear o técnico e abrir o app dele com internet (deve sair); abrir sem internet (deve continuar).

## 4. Ligar para a equipe
Só depois de todos cadastrados: em `firebase-config.js`, `SERVIDOR_ATIVO = true`; em `sw.js`,
suba o número de `CACHE_VERSION`. Publique. Cada pessoa precisa de internet no primeiro acesso.
