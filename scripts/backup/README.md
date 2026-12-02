# Backup automático do Supabase

O plano free do Supabase não tem backup. Este backup roda **todo dia às 03:00 (Brasília)**
no GitHub Actions (`.github/workflows/backup.yml`) e guarda um arquivo criptografado
como *artifact* do workflow por **30 dias**.

O que vai no backup:

| Arquivo | Conteúdo |
|---|---|
| `01_public.dump` | schema `public` inteiro (tabelas, dados, funções, RLS) — formato `pg_restore` |
| `02_public.sql` | o mesmo em SQL legível |
| `03_auth_storage_data.sql` | dados de `auth.users`, `auth.identities` (logins) e metadados do storage |
| `04_storage_schema_policies.sql` | policies dos buckets (referência) |
| `storage/<bucket>/...` | **os arquivos** (fotos de visita etc.) |
| `contagens.tsv` | linhas por tabela, para conferir |

## Configuração (uma vez)

No GitHub: repositório → **Settings → Secrets and variables → Actions → New repository secret**:

| Secret | Onde pegar |
|---|---|
| `SUPABASE_DB_URL` | Supabase → **Connect** → *Session pooler* (porta **5432**). Ex.: `postgresql://postgres.xybiaqoyvfqecqijvcbw:SENHA@aws-1-us-west-2.pooler.supabase.com:5432/postgres`. Não usar o host direto `db.…` (só IPv6, o GitHub não alcança) nem o Transaction pooler (6543). |
| `SUPABASE_URL` | `https://xybiaqoyvfqecqijvcbw.supabase.co` |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase → Settings → API Keys → `service_role` (secreta) |
| `BACKUP_PASSPHRASE` | Uma senha forte inventada por você. **Guarde num gerenciador de senhas — sem ela o backup não abre.** |

Depois: aba **Actions → Backup Supabase → Run workflow** para testar na hora.
Se falhar, o GitHub manda e-mail.

## Baixar e abrir um backup

Actions → Backup Supabase → clique numa execução → *Artifacts* → baixar o zip.

```bash
unzip backup-N.zip
gpg --decrypt aderi-backup-AAAA-MM-DD_HHMM.tar.gz.gpg > backup.tar.gz   # pede a BACKUP_PASSPHRASE
tar -xzf backup.tar.gz
```

(No Windows, `gpg` e `tar` já vêm no Git Bash.)

## Restaurar (num projeto Supabase novo ou no mesmo)

Use a URI do Session pooler do projeto **de destino** em `$DB`. Precisa de `pg_restore`/`psql`
da mesma versão do servidor (17); sem instalar nada: `docker run --rm -it -v "$PWD:/b" -w /b postgres:17 bash`.

```bash
# 1. schema public + dados (num projeto novo, vazio)
pg_restore -d "$DB" --no-owner --no-privileges 01_public.dump

# 2. usuários/logins e metadados do storage
psql "$DB" -f 03_auth_storage_data.sql

# 3. recriar os buckets e as policies de storage.objects
#    (copiar os CREATE POLICY de 04_storage_schema_policies.sql para o SQL editor)

# 4. subir os arquivos: pasta storage/<bucket>/ → mesmo caminho no bucket
#    (pelo painel, ou supabase CLI: `supabase storage cp -r storage/visita-fotos ss:///visita-fotos --experimental`)
```

Se o passo 2 já criou as linhas em `storage.objects`, o upload do passo 4 com os mesmos
caminhos só sobrescreve; os registros e os arquivos voltam a bater.

Para restaurar **por cima** de um banco existente, restaure antes num projeto de teste e
copie só o que precisa — `pg_restore --clean` apaga as tabelas atuais.

## Rodar manualmente no seu PC

Com `pg_dump` 17 instalado (ou dentro do container `postgres:17` com Node):

```bash
export DATABASE_URL=... SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... BACKUP_PASSPHRASE=...
bash scripts/backup/backup.sh   # salva em ./backups (já no .gitignore)
```

## Limites

- Artifacts do GitHub somem após 30 dias (ajustável em `retention-days`, máx. 90) e contam
  na cota de armazenamento da conta/organização (500 MB no plano Free). Se as fotos
  crescerem muito, baixe uma cópia mensal para fora ou diminua a retenção.
- O GitHub desativa workflows agendados de repositórios sem nenhum commit em 60 dias —
  ele avisa por e-mail; é só reativar na aba Actions.
