# Produção

Como uma mudança chega à produção e o que fazer quando dá errado. Configuração e operação do ambiente ficam fora deste repo.

O app (Next.js) roda na Vercel; Postgres, Auth e Edge Functions, no Supabase. **Ninguém acessa o banco de produção da própria máquina**: o app usa só a URL e a chave publicável (Data API sob RLS, como o usuário da sessão), e as migrations saem do CI ([ADR 0001](adr/0001-native-data-api.md)).

## Fluxo de uma mudança

1. PR → `pull-request.yml`: roda `checks.yml` (format, lint, typecheck, unit; contra o stack local: migrations do zero, higiene de migrations e tipos gerados, pgTAP das policies e RPCs, suíte do Data API, build e E2E) e o dependency review. O ruleset da `main` exige o check `CI passed` com a branch atualizada.
2. Merge na `main` → `main.yml`: o job `provenance` confirma pela API que a árvore do commit é idêntica à do head de um PR com `CI passed` verde. Confirmado, não re-roda nada; não confirmado (push direto via bypass, PR desatualizado), roda o pipeline completo antes. Então `migrate-production` (`supabase-migrate.yml` do toolkit: `supabase db push --remote`) aplica as migrations pendentes em prod (no-op quando não há). Commit não provado → `migrate-production` **falha** em vez de ser pulado (um job pulado deixaria o deploy seguir).
3. `deploy-production` (só depois do `migrate-production`): `vercel build` no runner do GitHub e `vercel deploy --prebuilt --prod`, que sobe o artefato pronto e move o domínio (workflow `vercel-deploy.yml` do toolkit). A integração Git da Vercel está desligada (`vercel.json` → `git.deploymentEnabled: false`), então esse é o único caminho pra produção: o código novo nunca entra no ar antes do schema que ele usa.
4. **Preview** é sob demanda: `preview.yml` só deploya PR com a label `preview` (cada push depois disso redeploya; tirar a label para). Dependabot e forks nunca. A URL vem num comentário do PR. O motivo é o limite diário de deployments do plano Hobby, que os previews automáticos estouravam.

## Regras de migration

- **SQL versionado em `supabase/migrations/`**: `pnpm exec supabase migration new <nome>`, ou altere o banco local e gere o diff com `pnpm exec supabase db diff -f <nome>`. Depois `pnpm db:types` e commite `src/db/database.types.ts` (o CI barra tipo desatualizado).
- **Toda tabela nova**: RLS ligado (`FORCE`), policy em `auth.uid()`, grants explícitos por coluna para `authenticated` (nada é exposto automaticamente: `auto_expose_new_tables = false` e `ALTER DEFAULT PRIVILEGES`) e casos novos em `supabase/tests/database/`. Escrita de várias linhas atômica = função SQL (`SECURITY INVOKER`, `search_path` vazio, `EXECUTE` só pro `authenticated`) chamada por `rpc()`, provada no pgTAP.
- **Imutáveis depois do merge.** Errou? Nova migration corrigindo (fix forward). O CI bloqueia edição/rename/remoção.
- **Expand → contract.** Durante o deploy, a versão anterior do app roda contra o schema novo. Toda migration precisa ser compatível com o código que está no ar:
  - adicionar coluna: nullable ou com default;
  - renomear/remover coluna ou tabela: (1) PR que adiciona o novo e para de usar o antigo, (2) PR seguinte remove o antigo;
  - `NOT NULL` em coluna existente: backfill numa migration, constraint em outra.
- **Nunca `supabase db push` da própria máquina** em prod.

## Rollback

- **App**: Vercel → Deployments → deploy anterior → _Instant Rollback_. Seguro por causa do expand → contract.
- **Schema**: não há down migration. Corrige com migration nova via PR. Em incidente com perda de dado: Supabase → Database → Backups (point-in-time depende do plano).
- **Migration falhou no CI**: o `db push` aplica cada migration pendente na sua própria transação e registra em `supabase_migrations.schema_migrations`; as anteriores à que falhou ficam aplicadas, a que falhou não deixa nada pela metade. O `deploy-production` não roda, o app anterior segue no ar. Corrigir com PR e mergear.
