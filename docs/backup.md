# Резервная копия базы iSwim

Раз в неделю (понедельник, 06:00 Минск) GitHub Actions выгружает базу Supabase (схемы `public` и `auth`),
сжимает, шифрует паролем (AES-256) и кладёт файл в раздел Artifacts запуска «Weekly database backup». Хранится 90 дней.
Запустить вручную: GitHub → Actions → Weekly database backup → Run workflow.

## Секреты (Settings → Secrets and variables → Actions)
- `SUPABASE_DB_URL`: строка подключения Supabase (Connect → Session pooler, она работает по IPv4; пароль базы подставить вместо [YOUR-PASSWORD]).
- `BACKUP_PASSPHRASE`: придуманный вами пароль для шифрования файла. Без него файл не открыть, храните его отдельно (менеджер паролей).

## Расшифровать и открыть
    gpg --decrypt iswim-db-ГГГГ-ММ-ДД.sql.gz.gpg | gunzip > dump.sql

## Что входит в копию
Схемы `public` (данные CRM и функции), `private` (служебные функции и ключи) и `auth` (пользователи и входы).
Не входит и берётся отдельно: код edge-функций (папка `supabase/functions` в репозитории), расписание ночных задач (pg_cron), секреты Supabase, настройки Auth (Captcha выключена, Site URL и т.п.).

## Если с рабочим проектом что-то случилось: восстановление по шагам
1. Supabase → New project (регион Stockholm eu-north-1, как у рабочего). Дождитесь «Active». Запомните пароль базы.
2. В новом проекте: Connect → Session pooler → скопируйте строку, подставьте пароль базы.
3. GitHub → Settings → Secrets and variables → Actions: секрет `RESTORE_DB_URL` = эта строка. Секрет `BACKUP_PASSPHRASE` должен быть тем же, которым зашифрована копия.
4. GitHub → Actions → Restore database → Run workflow → в поле напишите `ВОССТАНОВИТЬ`. Берётся самая свежая успешная копия; через 2–3 минуты в конце журнала будет таблица с числом детей, оплат, пользователей и записей входа: сверьте с ожидаемым. Ошибки «permission denied for schema auth» в журнале нормальны (служебная схема Supabase), записи входа скрипт создаёт заново сам.
5. Ночные задачи (pg_cron) и edge-функции `tg`, `parent-bot`, `backup` разверните заново (код в `supabase/functions`, ключи в Edge Functions → Secrets), расписание задач см. ниже.
6. Поменяйте адрес проекта в приложении (переменные VITE_SUPABASE_URL и VITE_SUPABASE_ANON_KEY в настройках сборки) и пересоберите сайт. Войдите директором и проверьте «Сегодня», «Дети», «Оплаты».
Если RESTORE_DB_URL указывает на рабочий проект, восстановление отказывается запускаться.

## Расписание ночных задач (pg_cron), создать заново в новом проекте
- iswim-nightly: `5 21 * * *` → `select private.nightly()`
- iswim-tg-remind: `0 18 * * *` → `select private.tg_call('remind')`
- iswim-tg-morning: `0 6 * * *` → `select private.tg_call('morning')`
- iswim-backup: `30 22 * * *` → `select private.backup_call()`
- iswim-tg-admin-unmarked: `10 5-19 * * *` → `select private.tg_call('admin_unmarked')`
(актуальный список: `select jobname, schedule, command from cron.job` в рабочем проекте)

## Ручное восстановление без GitHub
Расшифруйте файл (см. выше) и выполните: `psql "<строка подключения>" -f dump.sql` в пустой проект.
