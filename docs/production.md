# Produção

Runbook do ambiente de produção do fluxi: o que roda onde, como mudança chega lá e o que fazer quando dá errado.

## Topologia

| Peça                   | Onde                                                                    |
| ---------------------- | ----------------------------------------------------------------------- |
| App (Next.js)          | Vercel, Root Directory na raiz do repo, domínio `fluxi-cbrl.vercel.app` |
| Postgres, Auth         | Supabase, região `sa-east-1` (São Paulo)                                |
| Funções (SSR, actions) | Vercel `gru1` (São Paulo), fixado em `vercel.json`                      |
| Login                  | Só Google (provider Google do Supabase Auth)                            |
| Migrations             | GitHub Actions, job `migrate-production` do `main.yml`                  |
| Sync bancário (Pluggy) | Supabase Edge Function `pluggy-sync`, de hora em hora (`pg_cron`)       |
| Deploy da função       | GitHub Actions, job `deploy-edge-functions` do `main.yml`               |

**Ninguém acessa o banco de produção da própria máquina.** Dev local roda inteiro no stack Supabase em Docker (`pnpm db:start`). O app não tem credencial de banco: usa só a URL e a chave publicável (Data API sob RLS, como o usuário da sessão), e o CI migra com um access token com escopo, sem senha ([ADR 0001](adr/0001-native-data-api.md)). Nenhuma senha de papel existe: o sync bancário usa a chave secreta que o runtime das Edge Functions injeta.

## Fluxo de uma mudança

1. PR → `pull-request.yml`: roda `checks.yml` (format, lint, typecheck, unit; contra o stack local: migrations do zero, higiene de migrations e tipos gerados, pgTAP das policies e RPCs, suíte do Data API, suíte Postgres do sync, build e E2E) e o dependency review. O ruleset da `main` exige o check `CI passed` com a branch atualizada.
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

## Configuração (uma vez)

### GitHub

- Ruleset `protect-main`: toda mudança via PR, com o check `CI passed` obrigatório e a branch atualizada (é o que permite ao `provenance` não re-rodar os checks na `main`).
- Environment `production`, restrito à branch `main`.
- Variável `SUPABASE_PROJECT_REF` (o ref do projeto) e secret do environment `SUPABASE_ACCESS_TOKEN`: token do Supabase com escopo só neste projeto, usado pelo `migrate-production` e pelo `deploy-edge-functions`: **Database** (leitura e escrita); **Project settings**, **Database config** e **Connection pooling** (só leitura; sem esta o CLI não acha a rota IPv4 e o migrate falha); **Edge Functions** (leitura e escrita, pro deploy da função). Validade de até um ano. Sem senha de banco: o CLI cria uma role de login temporária a cada run.

### Vercel

- Envs que o app lê: `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` (injetadas pela integração Supabase ↔ Vercel). As connection strings que a integração também injeta (`POSTGRES_*`) não são lidas pelo app.
- **Nunca** `ENABLE_TEST_AUTH` em Production/Preview.
- Deploy pelo GitHub Actions: environments `production` (só `main`) e `preview`, cada um com o secret `VERCEL_TOKEN` (token da conta com escopo no time; rotação em todos os apps de uma vez com `scripts/set-vercel-token.sh` do toolkit); variáveis do repo `VERCEL_ORG_ID` e `VERCEL_PROJECT_ID`.
- Deploy manual de emergência (mesmo fluxo do CI, de uma máquina logada): `vercel pull --environment=production && vercel build --prod && vercel deploy --prebuilt --prod`. Ou rode o workflow `Main` manualmente.
- Deployment Protection (Vercel Authentication) só em Preview; o domínio de produção é público.

### Supabase Auth

- Site URL: `https://fluxi-cbrl.vercel.app`.
- Redirect URLs: `https://fluxi-cbrl.vercel.app/**` e o padrão dos previews da Vercel.
- Providers: Google ligado; Email desligado.
- Google Cloud: projeto próprio `fluxi`, OAuth client _Web_ `fluxi-supabase-production` (origin `https://fluxi-cbrl.vercel.app`; redirect URI `https://<ref>.supabase.co/auth/v1/callback`).
- O app OAuth está **em produção** (publicado sem verificação: só escopos básicos, sem logotipo, menos de 10 domínios). Branding com página inicial `https://fluxi-cbrl.vercel.app`, política `/privacidade` e termos `/termos`. Adicionar logotipo ou escopos sensíveis passa a exigir a verificação do Google.

## Sync bancário (Pluggy → `bank_feed_*`)

A sincronização roda **dentro do Supabase**, na Edge Function `pluggy-sync` (`supabase/functions/pluggy-sync`, lógica em `src/features/bank-feed/adapters/sync.ts`). Decisão de segurança: os dados ficam no processador que já os guarda (LGPD), o segredo da Pluggy vive num componente com superfície mínima, o banco é acessado pelo Data API com a chave secreta que o runtime das Edge Functions injeta (`SUPABASE_URL` + `SUPABASE_SECRET_KEYS`, ou `SUPABASE_SERVICE_ROLE_KEY`), **só** pelas quatro funções `bank_sync_*` (migration `20261202120000_bank_sync_rpc`: registrar item, rotear item, gravar uma conta do feed numa transação, materializar o espaço; `SECURITY DEFINER`, `search_path` vazio, `EXECUTE` só pro `service_role`). Não existe senha de banco em lugar nenhum nem conexão direta ao Postgres no projeto (o antigo papel `fluxi_sync` saiu na migration `20261202130000_drop_sync_role`) e não há superfície pública nova: a função tem `verify_jwt = false` mas responde 401 a qualquer chamada sem o header `x-fluxi-sync-token` (comparação em tempo constante).

- **Espaços**: cada item configurado em `PLUGGY_ITEM_IDS` é registrado em `bank_feed_items` e só é sincronizado depois que o usuário escolhe o espaço dele em Configurações → Conexões (menu da conta no painel) (item novo sai como `unassigned` no resumo, sem gravar nada). Os itens que já tinham dados antes da migration `0016_spaces` foram atribuídos ao espaço Pessoal. O módulo da função mudou junto com o schema: depois do merge de `0016`–`0018`, a função **precisa** ser reimplantada (o job `deploy-edge-functions` faz isso; sem o PAT, deploy manual), senão o sync antigo tenta gravar sem `space_id` e falha.
- **Agenda** (migration `20261223120000_bank_refresh_runs`): job `pluggy-sync-hourly` do `pg_cron`, `0 0-2,4-23 * * *` UTC (03:00 UTC fica de fora: é meia-noite em São Paulo e ainda a véspera em Manaus), e `pluggy-sync-weekly`, domingos às 09:30 UTC, com `{"full": true}` (janela inteira). Os dois leem a URL e o token do Vault (`pluggy_sync_url`, `pluggy_sync_token`) e chamam a função com `net.http_post` (timeout 150 s, o limite de inatividade da função).
- **Botão "Buscar novidades dos bancos"**: mesma chamada, com o `run_id` de `private.bank_refresh_runs`. Só lê o que a Pluggy já tem: o Meu Pluggy atualiza cada banco a cada 24h e recusa atualização pela API. Últimas execuções: `select started_at, finished_at, ok, created from private.bank_refresh_runs order by started_at desc limit 5;`.
- **Saída**: JSON só com agregados (por conta: transações, pendentes, removidas, intervalo de datas; itens pulados com o status). Logs idem: nunca credenciais, descrições ou valores.
- **Deploy**: job `deploy-edge-functions`, depois do `migrate-production`, com o CLI fixado do `package.json` (`supabase functions deploy pluggy-sync --use-api`) e o PAT `SUPABASE_ACCESS_TOKEN` (passo 2) do environment `production`. Só reimplanta quando o push mudou uma entrada da função: `scripts/edge-function-changed.ts` lê o grafo de módulos pelo `deno info` (o mesmo que o deploy empacota, incluindo os módulos compartilhados de `src/features/bank-feed`) mais `deno.json`/`deno.lock` da função e `supabase/config.toml`; push só de UI, doc ou migration não reimplanta. Sem base pra comparar (`workflow_dispatch`, primeiro push) ele sempre reimplanta: pra forçar um redeploy, rode o workflow `Main` manualmente. Se precisa reimplantar e falta o token ou o `SUPABASE_PROJECT_REF`, o job **falha** (nada passa em silêncio). Deploy manual de emergência, de uma máquina logada no projeto: `pnpm exec supabase functions deploy pluggy-sync --workdir . --project-ref <ref> --use-api`.

### Configuração (uma vez, nesta ordem)

Tudo pelo Dashboard ou pelo CLI com o login do operador; nada de conexão ao banco de prod da máquina. Nenhum valor abaixo entra no git, em issue ou em chat.

1. **Pluggy**: no dashboard da Pluggy, **regenere o client secret** da aplicação de produção (o antigo deixa de valer; não guarde cópia). Anote client id, secret novo e os item ids (separados por vírgula). A aplicação DEMO (`~/.config/fluxi/pluggy.env`) é só do ambiente local.
2. **PAT do CI**: em Account → Access Tokens, crie um token **com escopo** (scoped) restrito ao projeto fluxi (no formulário atual: **Edge Functions = Read-write**, **Database = Read-write**, **Project Settings = Read**, **Database config = Read** e **Connection pooling = Read**; nada além; os de banco são do `migrate-production`) e validade de no máximo 1 ano (o atual, `fluxi-ci-deploy`, expira em 25/11/2027: gere outro antes e troque o secret). GitHub → environment `production`: secret `SUPABASE_ACCESS_TOKEN` = o token; variable `SUPABASE_PROJECT_REF` = o ref do projeto.
3. **Secrets da função** (shell do operador, `pnpm exec supabase login` antes):

   ```bash
   umask 077; f=$(mktemp)
   TOKEN=$(openssl rand -hex 32); HOLDER=$(openssl rand -hex 32)
   cat > "$f" <<EOF
   PLUGGY_CLIENT_ID=<client id>
   PLUGGY_CLIENT_SECRET=<secret regenerado no passo 1>
   PLUGGY_ITEM_IDS=<item id>,<item id>
   FLUXI_SYNC_USER_ID=<UID do usuário em Authentication → Users>
   FLUXI_SYNC_TOKEN=$TOKEN
   FLUXI_HOLDER_KEY_SECRET=$HOLDER
   EOF
   pnpm exec supabase secrets set --remote=<ref> --env-file "$f"
   printf %s "$TOKEN"   # copie pro Vault (passo 4)
   shred -u "$f"; unset TOKEN HOLDER
   ```

   `FLUXI_HOLDER_KEY_SECRET` é a chave do HMAC que guarda o `holder_key` das contas de empresa (CNPJ nunca é gravado; só o tipo do titular e esse hash). Sem ele o sync funciona, mas loga um aviso e não reconhece "mesma empresa" entre conexões. **Não rotacione** sem necessidade: chave nova = hashes novos (as conexões já atribuídas não mudam, mas o roteamento automático de uma nova conexão da mesma empresa só volta a funcionar depois que as antigas sincronizarem de novo com a chave nova). Pra adicionar num ambiente existente: `pnpm exec supabase secrets set --remote=<ref> FLUXI_HOLDER_KEY_SECRET=$(openssl rand -hex 32)` (por arquivo, como acima, pra não ficar no histórico do shell) e redeploy da função.

   `SUPABASE_URL` e a chave secreta não entram aqui: o runtime das Edge Functions já os injeta.

4. **Vault** (Integrations → Vault → Add secret, pela UI, não por SQL): `pluggy_sync_url` = `https://<ref>.supabase.co/functions/v1/pluggy-sync`; `pluggy_sync_token` = o token do passo 3.
5. **Primeira execução manual** (SQL Editor), depois do deploy da função pelo CI:

   ```sql
   do $$ begin execute (select command from cron.job where jobname = 'pluggy-sync-hourly'); end $$;
   -- alguns segundos depois:
   select status_code, timed_out, error_msg, left(content, 500)
   from net._http_response order by id desc limit 1;
   ```

   `200` com `"ok": true` = sincronizou; `401` = token do Vault ≠ `FLUXI_SYNC_TOKEN`; `500` = veja os logs em Edge Functions → `pluggy-sync` → Logs (só agregados e o motivo). Execuções agendadas: `select * from cron.job_run_details order by start_time desc limit 5;`.

**Depois do contract** (`20261202130000_drop_sync_role`): `pnpm exec supabase secrets unset --remote=<ref> FLUXI_SYNC_DB_URL` (o secret não é mais lido).

**Rotação**: token → gere outro, `supabase secrets set FLUXI_SYNC_TOKEN=...` (vale sem redeploy) e atualize o Vault; Pluggy → regenere e `supabase secrets set PLUGGY_CLIENT_SECRET=...`. **Ressalva conhecida**: enquanto a requisição do `pg_net` está na fila, o token aparece decifrado em `net.http_request_queue`; por isso ele só serve pra disparar o sync (não é uma chave do Supabase).

**Sinal de vida das conexões** (migration `0030_connection_status`): a cada execução o sync grava em `bank_feed_items`, pra **toda** conexão configurada (inclusive as puladas por não estarem `UPDATED` e as sem espaço), o status do item na Pluggy: `item_status`, `execution_status`, `error_code` (só o código, nunca a mensagem), `last_updated_at`, `next_sync_at`, `consent_expires_at`, `institution_health` e `checked_at`. (Hoje gravado por `bank_sync_record_item`.) Pra ativar em produção: (1) merge → `migrate-production` aplica a `0030` (expand: colunas novas nulas); (2) **reimplantar a função** `pluggy-sync` (job `deploy-edge-functions`), senão a versão antiga não grava as colunas novas; (3) o próximo sync (agendado ou disparado pelo job) preenche os status. Até lá, o app mostra as conexões com o ponto cinza ("Ainda não verificada pela sincronização").

## Integração do feed bancário ao ledger

O sync (`pluggy-sync`) chama `private.materialize_bank_feed(user, space, today)` (via `bank_sync_materialize`) depois de gravar o feed de cada espaço, e o app chama a mesma função ao mapear uma conta em Configurações → Conexões: cada transação de uma conta do feed **mapeada** (`bank_feed_accounts.account_id`) vira um lançamento avulso pago, ligado pela `bank_entry_links` (transferências entre contas mapeadas viram uma transferência só), e o saldo inicial das contas mapeadas é ancorado no saldo do banco. Nas contas conectadas, o planejado até hoje deixa de contar (o passado é o do banco). Nenhum dado existente é apagado. A função roda como `SECURITY DEFINER` num schema não exposto (`private`); executa só o dono (`postgres`; o sync chega nela por `bank_sync_materialize`, só `service_role`); o app chega nela por `private.materialize_own_space` (definer que só aceita espaço do usuário do JWT), chamada dentro das RPCs `map_feed_account`/`assign_feed_item`.

O código não usa mais `count_from_month`: o saldo de cada conta começa no `opening_balance_cents` e soma todos os lançamentos. A coluna `user_settings.count_from_month` foi removida na migration `0031` (contract), depois de o código sem ela estar no ar.

Ordem em produção:

1. **Merge e deploy**: `migrate-production` (migrations `0019`–`0021`) e a Vercel promove o app.
2. **Reimplantar a função** `pluggy-sync` (job `deploy-edge-functions`): o módulo novo chama o materializador.
3. **Mapear as contas pelo app**: Configurações → Conexões, em cada conta do banco escolher "Conta no Fluxi" (uma existente do mesmo tipo ou "Criar conta"). Mapear já materializa e ancora o espaço. Contas antigas que não serão mais usadas: Configurações → Contas → Arquivar.
4. **Sync**: o de hora em hora faz o resto; pra rodar na hora, dispare o job (`do $$ begin execute (select command from cron.job where jobname = 'pluggy-sync-hourly'); end $$;`) e confira `ledger` no resumo.

Regras: o banco é dono de valor, data, conta, tipo, repetição e "Pago" (re-sincronizados; o app recusa mudar ou excluir esses lançamentos); o usuário, de descrição, categoria, grupo e tags. Transação que o banco removeu (janela de 360 dias) apaga o lançamento. Desmapear ou trocar a conta apaga o que aquela conta do feed materializou e deixa de ancorar a conta antiga (o saldo inicial dela fica como está). Cartão: uma conta de cartão da Pluggy agrega todos os cartões (físicos e virtuais) que dividem o mesmo limite, então todas as transações caem na mesma conta do feed e mapeiam pra UMA conta de crédito do Fluxi; o feed reporta a fatura como positiva (devida) e o ledger guarda dívida negativa, então a âncora é `-balance_cents`.

## Migração para o Data API (dez/2026, concluída)

Registro histórico. O app saiu do Drizzle + papel `fluxi_app` para o Data API ([ADR 0001](adr/0001-native-data-api.md)), em expand → contract:

1. **Antes do merge (uma vez)**: (a) o `SUPABASE_ACCESS_TOKEN` com os escopos de banco acima; (b) alinhar o histórico do CLI com as 36 migrations que o Drizzle já aplicou, senão o `db push` tentaria recriá-las:

   ```bash
   pnpm exec supabase login
   pnpm exec supabase link --project-ref <ref>
   pnpm exec supabase migration repair --status applied \
     20261124142738 20261124142739 20261124143525 20261124143549 20261124153901 \
     20261124155558 20261124185009 20261124220050 20261125005246 20261125164528 \
     20261125191323 20261125220447 20261125224440 20261125232359 20261126002840 \
     20261126002841 20261126011508 20261126011617 20261126011618 20261126033056 \
     20261126033850 20261126033952 20261126130131 20261126142347 20261126142409 \
     20261126155406 20261126161534 20261126164904 20261126170007 20261126184303 \
     20261126192938 20261126230915 20261127042610 20261127184511 20261128140207 \
     20261130235147
   ```

   As versões vêm do `when` do journal do Drizzle; a `0015_sync_schedule` tinha o mesmo segundo da `0014` e ficou com `20261126002841`.

2. **Merge**: `migrate-production` aplica só a `20261201120000_data_api` (expand: grants, policies em `auth.uid()`, triggers de `updated_at`, views e RPCs); o app antigo segue funcionando até o novo entrar no ar.
3. **Contract** (migration `20261201180000_drop_legacy_runtime_role`): remove o `fluxi_app` (papel, policies `*_app`, grants), `private.delete_account(uuid)` (substituída por `public.delete_own_account()`) e o schema `drizzle`. O `fluxi_sync` e o que o sync usa ficam. Depois do merge: apagar `FLUXI_DATABASE_URL` (Vercel) e `POSTGRES_URL_NON_POOLING` (GitHub), se ainda existirem.

   Escopos que o CI de fato usa no `SUPABASE_ACCESS_TOKEN`: **Database** (leitura e escrita); **Project settings**, **Database config** e **Connection pooling** (leitura); **Edge Functions** (leitura e escrita).

   Stack local com um banco `fluxi_test` (da antiga suíte Postgres do sync): não é mais usado; pode apagar (`drop database fluxi_test`).
