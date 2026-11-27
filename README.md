# Блокнот test

Страница находится в [`test/`](test/index.html). Сборка и сервер приложений не нужны.

## GitHub Pages

В настройках репозитория откройте **Settings → Pages**. В качестве источника выберите **Deploy from a branch**, ветку **main** и папку **/ (root)**. После публикации откройте [блокнот](https://josehp-sans.github.io/Dyatlov.github.io/test/).

## Firebase

1. Откройте [проект `dyatlovkirill-fb26f`](https://console.firebase.google.com/project/dyatlovkirill-fb26f/overview).
2. В **Authentication → Sign-in method** включите **Google** и выберите адрес для поддержки проекта.
3. В **Authentication → Settings → Authorized domains** добавьте `josehp-sans.github.io`. Для локальной проверки при необходимости добавьте `localhost`.
4. В **Firestore Database** создайте базу **Standard** с идентификатором **(default)** в режиме **Production**, если её ещё нет. Во вкладке **Rules** опубликуйте [правила блокнота](test/firestore.rules). Если база уже обслуживает другие приложения, добавьте только блок `match /testNotebooks/{uid}/notes/{noteId}` к действующим правилам внутри `match /databases/{database}/documents`. Проверьте, что этот путь не попадает под более широкое разрешающее правило.

Заметки в Firestore хранятся в `testNotebooks/{uid}/notes/{noteId}`. Доступ разрешён владельцу аккаунта, вошедшему через Google. Для проверки войдите в двух браузерных профилях с разными аккаунтами и убедитесь, что каждый видит только свои заметки.

Без входа заметки хранятся в текущем браузере. После входа браузер ведёт отдельную локальную копию и повторяет облачное сохранение после восстановления связи. Гостевые заметки остаются в гостевом блокноте. На общем устройстве учитывайте, что выход из Google сохраняет резервные копии в браузере.
