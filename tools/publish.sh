#!/bin/bash
# Обновить сайт: зашифровать js/data.js → js/data.enc.js, закоммитить и отправить.
# Запуск из папки проекта: bash tools/publish.sh   (пароль спросит или возьмёт из MLND_PASS)
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -z "${MLND_PASS:-}" ]; then read -rsp "Пароль: " MLND_PASS; echo; export MLND_PASS; fi
node tools/encrypt.mjs js/data.js js/data.enc.js
# открытые данные не должны попасть в публичный репозиторий
if git ls-files --error-unmatch js/data.js >/dev/null 2>&1; then echo "Стоп: js/data.js в git"; exit 1; fi
if git grep -qE '"items" *: *\[' -- . ':!tools' ; then echo "Стоп: открытые данные в файлах репозитория"; exit 1; fi
git add -A
git commit -qm "${MLND_MSG:-Обновление $(date '+%Y-%m-%d %H:%M')}" || echo "Нет изменений"
git push -q -u origin main
echo "Готово: https://gbwfgkrcgq-dotcom.github.io/mlnd-lenta/"
