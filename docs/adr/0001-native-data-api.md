# ADR 0001 — Acesso a dados pelo Data API do Supabase

- **Status**: accepted (contract concluído na migration `20261201180000_drop_legacy_runtime_role`)
- **Date**: 2026-12-01
- **Deciders**: kaycabral
- **Supersedes**: a decisão do papel de runtime `fluxi_app` (migration `0034_app_role`, issue #65), que não tinha ADR próprio

## Context

Com a `0034` o app conectava no Postgres como `fluxi_app`, por uma connection string com senha de longa duração (`FLUXI_DATABASE_URL`, pooler de transação), via Drizzle + `pg` (`@cbrl/pg`). As policies do `fluxi_app` eram permissivas (`USING (true)`): o escopo (usuário + espaço) vivia só no código (`inScope`), e as escritas de várias linhas eram transações do Drizzle com `FOR UPDATE`. Na prática isso reimplementava, à mão, o que o Data API (PostgREST) já faz: trocar de role por request e entregar a identidade do JWT ao RLS. As migrations rodavam pelo migrator do Drizzle com a senha do `postgres` no CI. O mesmo caminho já foi feito no imovil (ADR 0002 de lá).

## Decision

| Caminho                                     | Como                                                                                        | Credencial                               |
| ------------------------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------- |
| App (server components, actions)            | `supabase-js` tipado (`src/db/database.types.ts`, gerado) via `viewerDb` (`@/lib/db`)       | URL + chave publicável; identidade = JWT |
| Escritas de várias linhas                   | Funções SQL `SECURITY INVOKER` chamadas por `rpc()` (uma transação cada)                    | as do usuário da sessão                  |
| Migrations                                  | SQL em `supabase/migrations/`, `supabase db push` no CI (`supabase-migrate.yml` do toolkit) | access token com escopo, role temporária |
| Seeds locais, fixtures de E2E e da suíte    | `supabase-js` com a chave secreta do stack **local** (recusa host não-local)                | só existe no Docker                      |
| Sync bancário (Edge Function `pluggy-sync`) | `supabase-js` + as quatro funções `bank_sync_*` (definer, `EXECUTE` só pro `service_role`)  | chave secreta injetada pelo runtime      |

1. **Tudo como `authenticated`.** Toda leitura e escrita do app usa o client da sessão; `viewerDb(userId)` recusa quando o usuário pedido (o do `Scope`) não é o da sessão. O `anon` só executa `health_check()` (o `/api/health`).
2. **RLS em `auth.uid()`.** Toda tabela tem `user_id`; a FK composta `(space_id, user_id) → spaces` já garante que o espaço é do mesmo usuário, então `user_id = auth.uid()` (USING + WITH CHECK) é a regra inteira. As queries continuam filtrando pelo `space_id` do escopo. `FORCE ROW LEVEL SECURITY` segue ligado.
3. **Grants explícitos e mínimos.** Os grants padrão de `anon`/`authenticated` são revogados; o `authenticated` recebe as colunas que o app usa (id, dono, espaço e timestamps nunca são atualizáveis); `auto_expose_new_tables = false` + `ALTER DEFAULT PRIVILEGES`. `updated_at` é do banco (trigger).
4. **Transações viram RPCs.** `apply_entry_changes` (o app calcula a mudança no core e a função aplica atômica, com o "Desfazer" e uma checagem otimista do `updated_at` das entries lidas: mudou no meio → `stale`), `undo_last_action`, `categorize_entries`, `remove_budget_group`, `save_budget_version`, `delete_budget_version`, `create_space`, `assign_feed_item`, `map_feed_account`. As funções definer antigas que recebem um user id (`ensure_personal_space`, `seed_space_defaults`, `materialize_bank_feed`) ficam fora do alcance da API; pontes `private.*_own_*` passam só o `auth.uid()`. Exclusão de conta: `delete_own_account()`.
5. **Leituras derivadas** em views `security_invoker`: `entry_bank_info` (lançamento do banco + estabelecimento) e `feed_account_stats`. Listas paginadas (`selectAll`) por causa do `max_rows` (1000).
6. **Provas**: `supabase/tests/database/*.test.sql` (pgTAP: matriz de acesso por role e cada RPC), `src/**/*.db.test.ts` (adapters reais pelo Data API, logado como usuários de teste) inclusive o sync bancário pelas mesmas `bank_sync_*` que a função chama; o que o Data API não expõe (helpers `private.*` comparados com o core TS) passa pelo endpoint SQL do stack local (`src/db/local-sql.ts`).
7. **Sem Drizzle, `pg`, `@cbrl/pg` nem `postgres`.**
8. **Sync bancário** (migration `20261202120000_bank_sync_rpc`, adendo de 2026-12-02): a Edge Function deixou de conectar no Postgres como `fluxi_sync` (senha nos secrets, `postgres.js` pelo pooler) e passou a chamar `bank_sync_record_item`, `bank_sync_route_item`, `bank_sync_feed_account` (uma conta do feed numa transação) e `bank_sync_materialize` com a chave secreta que o runtime injeta. Trade-off aceito: a chave secreta é `BYPASSRLS` e mais ampla que o `fluxi_sync`, mas não sai do Supabase, não é gerida por nós (nada pra rotacionar ou vazar fora do projeto), a função só usa as quatro RPCs e continua fechada pelo token `x-fluxi-sync-token`; some a única senha de papel do projeto e a conexão direta. Expand → contract: o papel `fluxi_sync`, as policies `*_sync` e os grants dele saíram na migration `20261202130000_drop_sync_role`, e o secret `FLUXI_SYNC_DB_URL` foi removido da função.

## Consequences

- **Positivo**: nenhuma credencial de banco no app nem no CI; o escopo por usuário deixa de depender só do código (o RLS o impõe); uma camada a menos (pool, SSL pinado, papel de runtime).
- **Custo**: as escritas leem fora da transação e aplicam numa RPC; a concorrência no mesmo lançamento é otimista (`stale`, a UI pede pra atualizar) em vez de `FOR UPDATE` do início ao fim. O Data API limita joins às FKs declaradas e respeita `max_rows`. A limpeza de undo expirado só alcança os registros do próprio usuário.
- **Deploy**: expand → contract. Esta mudança só adiciona; a migration seguinte remove `fluxi_app`, suas policies, `private.delete_account(uuid)` e o schema `drizzle` depois que o app novo estiver no ar.
