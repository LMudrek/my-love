# Central do Casal — MVP 1: Vamos fazer juntos

App de casal para Leonardo e Júlia. Filmes e séries + rolês. Cada um marca
com a sua cor; quando os dois marcam, vai para a lista de fazer juntos.

## O que tem
- **Filmes e séries**: busca de séries via TVMaze (grátis, sem chave),
  cadastro manual de filme ou série, onde assistir (campo manual),
  status quero ver / assistindo / já vimos, nota de 1 a 5 estrelas de cada um.
- **Rolês**: tipo (jantar, cinema, em casa, ao ar livre, viagem curta),
  lugar, custo em R$ e data (opcionais), status ideia / fazendo / já fomos.
- **Listas derivadas**: só Leo, só Júlia, juntos, em andamento, já feito.
  A regra "os dois marcaram → juntos" vive em `src/app/core/logic.ts`,
  nunca é guardada à mão.
- **Sem conta, sem senha, sem pagamento.** Dados só no navegador
  (`localStorage`, chave `central-do-casal-mvp1-v1`). Exportar e apagar
  no rodapé.
- **Design**: mood board do `to-my-love` — creme `#F6F1E4`, azul-marinho
  `#1B3A5C` (Leo), dourado `#A9852F` (Júlia), Cormorant Garamond nos
  títulos e EB Garamond no corpo, coluna única, cartões com cantos dourados.
  Estados vazio / carregando / erro cobertos.

## Rodar localmente
```bash
cd app
npm install
npm start        # ng serve → http://localhost:4200
npm run build    # build de produção em dist/central-do-casal/browser
```

## Testes
- Lógica pura em `src/app/core/logic.spec.ts` (Jasmine/Karma).
  Verificada também fora do Karma com `tsc` + Node (não há Chrome nesta
  VM para rodar o `ng test` — ver `tasks.md`).
- `npm run build` precisa passar antes de qualquer publicação.

## Fonte externa — como ligar o TMDB depois
1. Leonardo cria a conta gratuita em themoviedb.org e copia a chave.
2. Preencher `tmdbApiKey` em `src/environments/environment.ts`.
3. Registrar o `TmdbProvider` no `TitleSearchService` (o código já
   explica o passo a passo em `src/app/core/providers/tmdb.provider.ts`).
4. Filmes passam a aparecer na busca externa, não só no cadastro manual.

Nada de chave inventada: sem chave, o TMDB fica desativado e o app usa
TVMaze + cadastro manual.

## Persistência compartilhada (Cloudflare — novo)
Sem `workerUrl`, o app é o MVP 1 puro (só localStorage). Para sincronizar
entre Leonardo e Júlia:
1. Seguir `worker/README.md`: criar conta grátis na Cloudflare, D1
   `central-do-casal`, publicar o Worker e anotar a URL.
2. Colar a URL em `workerUrl` em `src/environments/environment.ts`.
3. Abrir o app, criar a central ("Nossa central") e compartilhar o
   código de 6 caracteres com o outro. O outro entra com o código.
4. Opcional: ligar o Pages (ver `worker/README.md`, seção CI/CD) para
   deploy automático a cada push na `main` + preview por PR.

Como funciona: o Worker é o único que fala com o D1; cada membro tem
um token guardado no navegador dele (no D1, só o SHA-256); toda query
filtra por `couple_id`. Offline, o cache local + fila seguram as
mudanças e sincronizam na reconexão. Polling de 15 s com a aba visível.

## Publicar no GitHub Pages (só no final, com o Leonardo)
1. Criar um **repo novo** no GitHub do Leonardo (não usar o `to-my-love`).
2. Subir este projeto para lá.
3. Build com base correta e publicar a pasta de saída:
   ```bash
   ng build --base-href /<nome-do-repo>/
   ```
   Publicar `dist/central-do-casal/browser` no GitHub Pages
   (ou usar `angular-cli-ghpages`).
4. Compartilhar o link com a Júlia.

## Estrutura
```
src/app/
  app.ts / app.config.ts        # shell, abas, exportar/apagar
  core/
    models.ts                   # tipos, cores, toggleWanted
    logic.ts / logic.spec.ts    # derivação das listas + testes
    providers/
      title-provider.ts         # contrato (nada fixado num provedor)
      tvmaze.provider.ts        # TVMaze, sem chave — ativo
      tmdb.provider.ts          # TMDB — desativado até haver chave
    services/
      title-search.service.ts   # orquestra os provedores
      store.service.ts          # estado + localStorage
  features/
    titles/titles.component.ts  # Filmes e Séries
    roles/roles.component.ts    # Rolês
  shared/
    title-card/ role-card/      # cartões
    star-rating/                # nota 1–5
```
