# Резервная копия базы iSwim

Раз в неделю (понедельник, 06:00 Минск) GitHub Actions выгружает базу Supabase (схемы `public` и `auth`),
сжимает, шифрует паролем (AES-256) и кладёт файл в раздел Artifacts запуска «Weekly database backup». Хранится 90 дней.
Запустить вручную: GitHub → Actions → Weekly database backup → Run workflow.

## Секреты (Settings → Secrets and variables → Actions)
- `SUPABASE_DB_URL`: строка подключения Supabase (Connect → Session pooler, она работает по IPv4; пароль базы подставить вместо [YOUR-PASSWORD]).
- `BACKUP_PASSPHRASE`: придуманный вами пароль для шифрования файла. Без него файл не открыть, храните его отдельно (менеджер паролей).

## Расшифровать и открыть
    gpg --decrypt iswim-db-ГГГГ-ММ-ДД.sql.gz.gpg | gunzip > dump.sql

## Восстановить
Создайте новый проект Supabase (или любой Postgres 15+) и выполните: `psql "<строка подключения>" -f dump.sql`.
Затем снова разверните edge-функции из папки `supabase/functions` (если она есть) и вставьте ключи в настройки проекта.
