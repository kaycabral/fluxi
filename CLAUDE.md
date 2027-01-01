# fluxi

Planejador de fluxo de caixa pessoal: um app Next.js na raiz do repo, com Supabase (Postgres e Auth). Multiusuário (qualquer conta Google entra), com **espaços** por usuário (o Pessoal + espaços com nome livre; ver "Espaços"). Sem turbo.

## Layout

| Caminho                                   | Papel                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app`, `src/components`, `src/hooks`… | App Next.js (App Router): `/` (landing + login), telas logadas como rotas próprias no grupo `(signed-in)` (layout com o gate de auth e o `LedgerShell`): `/painel` (dashboard), `/transacoes` (o calendário e a busca), `/assinaturas`, `/orcamento`, `/objetivos`, configurações em modal; telas legadas no grupo `(legacy)`. Os endereços antigos `/painel/<tela>` (e `/painel/lancamentos`, `/calendario`) redirecionam (308), `/privacidade` e `/termos` (públicas, estáticas) |
| `src/db`                                  | Client tipado do Data API (`client.ts`, `database.types.ts` gerado), queries, dados de demo e harness de testes (`@/db`)                                                                                                                                                                                                                                                                                                                                                           |
| `src/features/<slice>/core`               | Domínio puro da fatia (`ledger`): sem I/O, testado por unit                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `src/features/<slice>/adapters`           | Server-only: leituras/escritas no banco e `actions/` (server actions)                                                                                                                                                                                                                                                                                                                                                                                                              |
| `src/features/<slice>/ui`                 | Client components da fatia (as páginas em `src/app` só compõem)                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `supabase/migrations/`                    | Migrations versionadas (SQL, `supabase db push` no CI)                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `scripts/`                                | `local-env.ts`, `seed.ts`, `build-mcp.ts`                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `e2e/`, `src/**/_e2e/`, `_smoke/`         | Playwright (fixtures, specs E2E, smoke pós-deploy)                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `supabase/`                               | Config do stack local (Docker); `functions/mcp` (Edge Function)                                                                                                                                                                                                                                                                                                                                                                                                                    |

Rotas em português, cada tela na raiz (`/painel`, `/transacoes`, `/orcamento`…); código em inglês.

## Regras invioláveis

1. **Next.js: leia a doc local antes de codar.** `node_modules/next/dist/docs/` é a fonte de verdade; o conhecimento de treino está defasado.
2. **pnpm apenas.** Nunca `npm`/`yarn`/`bun`.
3. **Aliases.** `@/...` pra tudo em `src/` (`@/db`, `@/lib/...`), `@e2e/*` pra `e2e/`. Nunca `../../`.
4. **Codebase em inglês.** Identificadores, comentários, mensagens de erro, logs, nomes de eventos. UI em pt-BR.
5. **ESLint: nunca desabilitar.** Sem `eslint-disable*`. Dívida antiga vive no `eslint-suppressions.json` (catraca: violação nova falha).
6. **Tipagem sem escape hatches.** Sem `any`, `as any`, `as unknown as X`, `@ts-ignore`.
7. **Primitivos UI vêm do `@cbrl/design`** (shadcn sobre Radix). Não copiar componente pro app; variante que falta vai pro `@cbrl/design` no toolkit. Exceção: `src/components/ui/form.tsx` (binding do `react-hook-form`, não é primitivo visual).
8. **Sem merge sem evidência de execução real** (spec E2E, log de `pnpm test` cobrindo o caminho, ou smoke manual descrito no PR).
9. **Produção se opera pelos MCPs `fluxi` (dados do dono) e `fluxi-admin` (sistema).** Pergunta, bug ou tarefa sobre dados e sistema em produção começa pelas ferramentas deles, nunca por SQL, CLI ou painel do Supabase. Faltou ferramenta: dizer e propor criá-la no servidor (`src/features/agents`), não contornar. MCP fora do ar: dizer, não trocar de caminho. Código e schema seguem por PR e CI.

## Gates

```bash
pnpm format:check
pnpm lint        # next typegen + eslint
pnpm typecheck
pnpm test        # vitest (unit, com catraca de cobertura)
pnpm build
```

Ambiente local (stack Supabase via Docker): `pnpm db:start` (sobe o stack e aplica `supabase/migrations/`; `pnpm db:reset` recria do zero, **apaga os dados locais**) → `pnpm db:env` (grava `.env.local`) → `pnpm db:seed` → `pnpm dev` (porta 3004). O login Google não roda local; use o login de teste indicado pelo `db:seed`. Studio em http://127.0.0.1:54423. pgTAP: `pnpm test:db`; Data API (inclui o sync bancário): `pnpm test:integration`; E2E: `pnpm test:e2e`. Node 26 (`engines`); com Node 22 o `readLocalSupabase` quebra.

**Portas locais** deslocadas +100 em relação ao imovil (que usa 3003 e 54320–54329), pra os dois stacks rodarem lado a lado: API 54421, DB 54422, Studio 54423, inbucket 54424, analytics 54427, pooler 54429, shadow 54420.

## Backend (Supabase)

- **Banco (Postgres)** pelo Data API, só no servidor ([ADR 0001](docs/adr/0001-native-data-api.md)). No app, importe via `@/lib/db` (`server-only`: `viewerDb(userId)` devolve o client da sessão e recusa se o usuário pedido não for o da sessão); `@/db` (client tipado, `rows`/`selectAll`/`refusalOf`) direto só em adapters, scripts, `e2e/` e testes. RLS em `auth.uid()` em toda tabela (`user_id = auth.uid()`; `FORCE`), grants explícitos por coluna pro `authenticated`, nada pro `anon` além de `health_check()`; o browser nunca lê/escreve o banco: toda escrita passa por server action (`src/features/<slice>/adapters/actions/*`, `'use server'`; ficam na fatia porque o lint de camadas proíbe `features` → `app`). Invariantes viram constraints nativas (`check`, `unique`, FK). Todo dado financeiro pertence a um usuário **e a um espaço** dele: o RLS impõe o usuário e toda query filtra pelo `space_id` do `Scope`. Escrita de várias linhas = RPC (`SECURITY INVOKER`, `search_path` vazio; `apply_entry_changes`, `undo_last_action`, `categorize_entries`, `remove_budget_group`, `save_budget_version`, `delete_budget_version`, `create_space`, `assign_feed_item`, `map_feed_account`); recusa de domínio sai como SQLSTATE `P0001` com o motivo na mensagem (`refusalOf`). Listas sempre paginadas (`selectAll`: o Data API corta em `max_rows` = 1000).
- **Conexão**: o app não tem credencial de banco: só `NEXT_PUBLIC_SUPABASE_URL` + chave publicável, e a identidade vem do JWT da sessão. O antigo papel de runtime `fluxi_app` (conexão direta) foi removido na migration `*_drop_legacy_runtime_role`; não existe conexão direta ao Postgres no projeto (o sync bancário usa o Data API com a chave secreta injetada nas Edge Functions). Chave secreta só no stack local (seed, fixtures de E2E e da suíte do Data API).
- **Migrations**: SQL em `supabase/migrations/` (`pnpm exec supabase migration new <nome>` ou `supabase db diff -f <nome>`), depois `pnpm db:types` (o CI barra `database.types.ts` desatualizado). Toda tabela nova: RLS + policy em `auth.uid()` + grants por coluna + casos no pgTAP (`supabase/tests/database/`). Nunca `supabase db push` da própria máquina em produção.
- **Tipos ↔ schema**: `camelCase` no TS, `snake_case` no Postgres; mudar uma tabela exige, no mesmo PR, migration nova + `pnpm db:types` + o mapeamento em `src/db/queries/*` ou no `adapters/` da fatia. Dinheiro em centavos (inteiro), nunca float.
- **Auth** com `@cbrl/supabase` (sobre `@supabase/ssr`, sessão em cookie; clients `null` quando `NEXT_PUBLIC_SUPABASE_*` falta — o app degrada): `/client` no browser (só Auth), `/server` no servidor; `src/proxy.ts` refresca a sessão (`updateSession`); `getServerUser()` (`@/lib/auth/server.ts`) usa `getClaims()` dentro de `readBackend`. **Nunca** confiar em `getSession()` no servidor.
- **Login (Google, redirect)**: `/` mostra "Entrar com Google" (`useGoogleSignIn`, `@/hooks`) → Google → `/auth/callback` (`authCallbackRoute`) → `next` (same-origin, padrão `/painel`). `/painel` sem sessão redireciona pra `/?login=1&next=…` e o `AutoSignIn` dispara o login. O perfil (`profiles`) nasce do trigger `on_auth_user_created`. Login de teste do E2E: `/api/e2e-signin`.
- **Degradação**: leitura de backend no servidor passa por `readBackend` (`@cbrl/next/server`, timeout + fallback; `readBackend(read, { label })`); backend fora → estado "Tentar de novo".

**Proibições:** `@/lib/db`, `@/db`, `@/lib/auth/server`, `@cbrl/supabase/server`, `@cbrl/log` em client components; acessar o banco pelo client do Supabase no browser; chave secreta do Supabase no app (só existe no stack local, pra E2E/seed/testes); conexão direta ao Postgres (nem driver: SQL cru de teste/fixture local passa por `@/db/local-sql`).

## Pacotes do toolkit (não recriar no app)

Design system, ferramental e infra comum (`@cbrl/{design,env,supabase,next,log,br,tsconfig,eslint-config,prettier-config,commitlint-config,testing}`) vêm do npm (fonte: repo `kaycabral/toolkit`); mudança neles é feita lá e entra aqui por bump.

- **Logs**: `logger` do `@cbrl/log` (JSON, redação de PII), só Node. `no-console` é erro em `src/` (testes fora).
- **Next**: `next.config.ts` usa `@cbrl/next/config` (headers, CSP `report-only` → `/api/csp-report`); `/api/health` é `healthRoute`; `safeNext` do `@cbrl/next`.
- **BR**: `@cbrl/br/money` (centavos ↔ R$) e afins.
- **UI**: `ThemeProvider`, `Toaster`, `initials`, `cn` do `@cbrl/design`.
- **Testes**: `installJsdomPolyfills` (`vitest.setup.ts`), `defineE2EConfig`/`defineSmokeConfig` (Playwright), `readLocalSupabase`/`writeEnvLocal` (`@cbrl/supabase/local`).

## Não-óbvio

- **Regras de produto, sincronização bancária e operação** ficam fora deste repo (na máquina do dono, importadas abaixo). A função `pluggy-sync` não está aqui: só as tabelas e as funções SQL `bank_sync_*` que ela chama (`supabase/migrations/`), o que o app e ela compartilham (`src/features/bank-feed`) e os testes desse SQL.
- **Deploy** só pelo GitHub Actions: migrations primeiro, depois o app e a função `mcp` ([`docs/production.md`](docs/production.md)). Toda migration é expand → contract e imutável depois do merge.
- **Aviso de nova versão**: `NewVersionNotice` (`@cbrl/design`) no layout logado compara o commit do bundle (`NEXT_PUBLIC_COMMIT_SHA`) com `GET /api/version` (`versionRoute` do `@cbrl/next`, fora do matcher do proxy) ao voltar o foco e a cada 5 min, e oferece "Atualizar".
- **Analytics**: `@vercel/analytics` só em produção, com URL redigida (`@/lib/web-analytics`): query e fragment nunca saem do browser; rota nova com id privado entra em `REDACTED_ROUTES`.
- **Testes**: `vitest.config.ts` (unit, jsdom; `src/db/*.test.ts` declaram `@vitest-environment node`; `src/db` e `src/features/*/adapters` fora da cobertura); `supabase/tests/database/*.test.sql` (pgTAP, `pnpm test:db`: matriz de acesso por role e cada RPC); `vitest.db.config.ts` (`src/**/*.db.test.ts`, adapters reais pelo Data API, logados como usuários de teste criados por `signUp` de `src/db/test-clients.ts`, `viewerDb` trocado em `vitest.db.files.ts`); o SQL do feed bancário é provado aí também, pelas `bank_sync_*` (chave secreta local), com usuários criados por `seedAuthUser` (`@/db/local-sql`, SQL pelo endpoint `/pg/query` do stack local, só pro que o Data API não expõe). E2E: um usuário por worker (`e2e/fixtures.ts`, `test.use({ authAsUser: true })`), fixtures pela chave secreta local (`e2e/seed.ts`).
- **Isolamento do banco de dev (dados reais)**: o banco `postgres` do stack local guarda dados financeiros reais do usuário; nenhum teste pode apagá-lo.
  - **Suíte do Data API** e **pgTAP** rodam no banco de dev, mas só criam e apagam os próprios usuários (e-mails únicos por run, `@test.local`); o pgTAP roda em transação desfeita no fim. Nunca truncam.
  - **E2E** precisa do Supabase Auth, então usa o banco de dev, mas só cria/apaga os próprios usuários (`e2e+w<N>@fluxi.local`; `recreateE2eUser` recusa outro e-mail). Nunca trunca tabela nem apaga outro usuário.
  - **`db:seed`** é idempotente e não destrutivo: cria o `dev@fluxi.local` só se faltar e semeia o ledger de exemplo só enquanto ele não tem bancos; nunca apaga nada.
- **Logo do banco (`BankLogo`, `public/banks/`)**: o ícone do app da instituição, quadrado cheio com o fundo da marca, mostrado em círculo; origem e retoques no README da pasta, nomes em `bank-feed/core/logo.ts`. "BTG Investimentos" é uma conta do BTG, não um banco: sem logo nem banco próprio. A imagem aparece no primeiro quadro (sem o `AvatarImage` do Radix, que piscava a cada abertura de um seletor).
- **Opções com marca (`Marked`, `ui/selects.tsx`)**: emoji da categoria principal, cor do grupo e logo do banco ficam antes do nome, no valor e na lista. Toda categoria principal tem emoji (`default_category_emoji`).
- **Ordem das categorias**: `sortCategories` (`core/category-order.ts`), aplicada na leitura (`listCategories`): grupos e categorias em ordem alfabética, "Outros…"/"Outras…" por último no grupo. Nenhuma tela reordena.
- **Tags (`core/tags.ts`)**: acento, maiúscula e espaço não fazem outra tag (`tagKey`): "salário" vira a "salario" que já existe, e gravar deixa cada uma uma vez só (`uniqueTags`).
- **Maiúsculas e minúsculas**: frase começa com maiúscula e segue em minúscula; nada em caixa-alta. Mês e dia da semana só têm maiúscula quando começam o rótulo ("Dez/26", `monthTitle`; no meio da frase, `monthLabel`). O nome que o banco manda todo em maiúsculas é arrumado **só na tela** (`displayName`/`displayParty`, `core/text-case.ts`); o texto gravado, a busca e o campo de edição não mudam.
- **Skeleton do calendário**: abre no modo certo (e no formato do mês, no celular) porque um script lê a URL e o cookie antes da primeira pintura e grava em `<html data-cal-*>` (`calendar/skeleton-state.ts`); modo ou formato novo entra ali e no skeleton. A busca é o modo `search`. As seções de Configurações que leem dado têm o seu (`SettingsSkeleton`); lá não há puxar para atualizar.

@~/Projects/fluxi-core/docs/fluxi.md
