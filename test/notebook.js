const byId = (id) => document.getElementById(id);
const authButton = byId("auth");
const authNotice = byId("auth-notice");
const editor = byId("editor");
const title = byId("note-title");
const body = byId("note-body");
const deleteButton = byId("delete-note");
const list = byId("notes");
const status = byId("status");
const storageNotice = byId("storage-notice");
const storagePrefix = "dyatlov-test-notebook:v1:";
const dateFormat = new Intl.DateTimeFormat("ru", { dateStyle: "medium" });
const temporary = new Map();
const drafts = new Map();
const guest = makeScope(null);
let scope = guest;
let firebase;
let authReady = false;
let selected = null;
let original;

function makeScope(user) {
  const prefix = user ? `account:${user.uid}:` : "guest:";
  return { user, prefix: storagePrefix + prefix, syncing: false, resync: false };
}

function read(key, fallback = null) {
  if (temporary.has(key)) return temporary.get(key);
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    storageNotice.hidden = false;
    return fallback;
  }
}

function write(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
    temporary.delete(key);
  } catch {
    temporary.set(key, value);
    storageNotice.hidden = false;
  }
}

function changes(context) {
  const prefix = context.prefix + "note:";
  const keys = new Set(temporary.keys());
  try {
    for (let i = 0; i < localStorage.length; i++) keys.add(localStorage.key(i));
  } catch {
    storageNotice.hidden = false;
  }
  return [...keys].filter((key) => key?.startsWith(prefix)).map((key) => read(key)).filter(Boolean);
}

function noteKey(context, id) {
  return context.prefix + "note:" + id;
}

function visibleNotes() {
  const catalog = new Map(read(scope.prefix + "cache", []).map((note) => [note.id, note]));
  for (const note of changes(scope)) {
    if (note.deleted) catalog.delete(note.id);
    else catalog.set(note.id, note);
  }
  return [...catalog.values()].sort((a, b) => b.updatedAt - a.updatedAt);
}

function edit(note = null) {
  selected = note?.id ?? null;
  original = note ?? { title: "", body: "", revision: null };
  title.value = original.title;
  body.value = original.body;
  deleteButton.hidden = !selected;
}

function dirty() {
  return title.value !== original.title || body.value !== original.body;
}

function canDiscard() {
  return !dirty() || window.confirm("Закрыть заметку без сохранения изменений?");
}

function render() {
  const notes = visibleNotes();
  if (selected && !dirty()) edit(notes.find((note) => note.id === selected));
  byId("empty-list").hidden = notes.length > 0;
  list.replaceChildren(...notes.map((note) => {
    const item = document.createElement("li");
    const button = document.createElement("button");
    const date = document.createElement("small");
    button.type = "button";
    button.textContent = note.title || "Без названия";
    if (note.id === selected) button.setAttribute("aria-current", "true");
    date.textContent = dateFormat.format(note.updatedAt);
    button.append(date);
    button.addEventListener("click", () => {
      if (note.id === selected || !canDiscard()) return;
      edit(note);
      render();
      title.focus();
    });
    item.append(button);
    return item;
  }));
}

function notifyAuth(message = "") {
  authNotice.hidden = !message;
  authNotice.textContent = message;
}

function updateAccount(user) {
  if (scope.user?.uid !== user?.uid) {
    if (dirty()) drafts.set(scope.prefix, { original, selected, title: title.value, body: body.value });
    scope = user ? makeScope(user) : guest;
    const draft = drafts.get(scope.prefix);
    edit();
    if (draft) {
      original = draft.original;
      selected = draft.selected;
      title.value = draft.title;
      body.value = draft.body;
      deleteButton.hidden = !selected;
      drafts.delete(scope.prefix);
    }
  }
  byId("account").textContent = user ? user.email || "Аккаунт Google" : "На этом устройстве";
  authButton.textContent = user ? "Выйти" : "Войти через Google";
  authButton.disabled = false;
  render();
  if (user) void sync();
  else status.textContent = "Заметки сохраняются в этом браузере.";
}

async function sync() {
  const context = scope;
  if (!context.user) return;
  if (context.syncing) {
    context.resync = true;
    return;
  }
  if (!navigator.onLine) {
    status.textContent = "Нет связи. Доступна локальная копия.";
    return;
  }

  context.syncing = true;
  status.textContent = "Синхронизация…";
  try {
    const completed = [];
    for (const change of changes(context)) {
      if (scope !== context) return;
      const result = await firebase.commitNote(context.user.uid, change);
      completed.push({ change, result });
    }
    if (scope !== context) return;
    const notes = await firebase.loadNotes(context.user.uid);
    if (scope !== context) return;
    write(context.prefix + "cache", notes);

    for (const { change } of completed) {
      const key = noteKey(context, change.id);
      if (read(key)?.revision === change.revision) write(key, null);
    }
    render();
    if (completed.some(({ result }) => result === "copy")) {
      status.textContent = "Заметка изменилась на другом устройстве. Ваш вариант сохранён отдельной заметкой.";
    } else if (completed.some(({ result }) => result === "delete-conflict")) {
      status.textContent = "Заметка изменилась на другом устройстве и осталась в блокноте.";
    } else {
      status.textContent = "Синхронизировано с Firebase.";
    }
  } catch (error) {
    if (scope !== context) return;
    status.textContent = error.code === "permission-denied"
      ? "Firebase отклонил доступ. Проверьте правила Firestore. Доступна локальная копия."
      : "Firebase недоступен. Доступна локальная копия.";
  } finally {
    context.syncing = false;
    if (scope === context && context.resync) {
      context.resync = false;
      void sync();
    }
  }
}

function makeChange(fields) {
  let id = selected ?? crypto.randomUUID();
  const previous = read(noteKey(scope, id));
  let bases = [original.revision];
  if (previous && previous.revision !== original.revision) {
    if (fields.deleted) {
      edit();
      render();
      status.textContent = "Заметка изменилась в другой вкладке. Откройте её снова перед удалением.";
      return null;
    }
    id = crypto.randomUUID();
    bases = [null];
    fields.title = (fields.title || "Без названия").slice(0, 112) + " (копия)";
  } else if (scope.user && previous) {
    bases = [...previous.bases, previous.revision];
  }
  return { id, bases, revision: crypto.randomUUID(), updatedAt: Date.now(), ...fields };
}

function saveChange(change) {
  if (!change) return;
  const key = noteKey(scope, change.id);
  write(key, change.deleted && !scope.user ? null : change);
  edit(change.deleted ? null : change);
  render();
  if (scope.user) {
    status.textContent = temporary.has(key) ? "Ожидание синхронизации." : "Изменения сохранены в браузере.";
    void sync();
  } else {
    status.textContent = temporary.has(key) ? "Изменения в памяти страницы." : "Изменения сохранены в браузере.";
  }
}

byId("new-note").addEventListener("click", () => {
  if (!canDiscard()) return;
  edit();
  render();
  title.focus();
});

editor.addEventListener("submit", (event) => {
  event.preventDefault();
  const fields = { title: title.value.trim(), body: body.value };
  if (!fields.title && !fields.body.trim()) {
    status.textContent = "Введите заголовок или текст заметки.";
    body.focus();
    return;
  }
  if (selected && !dirty()) return;
  saveChange(makeChange(fields));
});

deleteButton.addEventListener("click", () => {
  if (!selected || !window.confirm("Удалить эту заметку?")) return;
  saveChange(makeChange({ deleted: true }));
});

authButton.addEventListener("click", async () => {
  if (dirty()) {
    notifyAuth("Сохраните заметку перед сменой аккаунта.");
    return;
  }
  authButton.disabled = true;
  notifyAuth();
  try {
    if (scope.user) await firebase.leave();
    else await firebase.enter();
  } catch (error) {
    const messages = {
      "auth/unauthorized-domain": "Разрешите этот домен в Firebase Authentication.",
      "auth/operation-not-allowed": "Включите вход через Google в Firebase Authentication.",
      "auth/popup-blocked": "Разрешите всплывающие окна для входа через Google.",
      "auth/popup-closed-by-user": "Окно входа закрыто.",
    };
    notifyAuth(messages[error.code] ?? "Не удалось выполнить вход или выход. Повторите попытку.");
  } finally {
    authButton.disabled = !authReady;
  }
});

window.addEventListener("beforeunload", (event) => {
  if (dirty() || [...drafts.values()].some((draft) =>
    draft.title !== draft.original.title || draft.body !== draft.original.body)) {
    event.preventDefault();
    event.returnValue = true;
  }
});
window.addEventListener("online", sync);
window.addEventListener("focus", sync);
window.addEventListener("offline", () => {
  if (scope.user) status.textContent = "Нет связи. Доступна локальная копия.";
});
window.addEventListener("storage", (event) => {
  if (event.key?.startsWith(scope.prefix) || event.key === null) render();
});
setInterval(() => {
  if (scope.user && !scope.syncing && changes(scope).length) void sync();
}, 30000);

edit();
render();
import("./firebase.js").then((module) => {
  firebase = module;
  firebase.watchAccount((user) => {
    authReady = true;
    updateAccount(user);
  }, () => notifyAuth("Firebase Authentication недоступен. Можно пользоваться локальным блокнотом."));
}).catch(() => notifyAuth("Firebase недоступен. Можно пользоваться локальным блокнотом."));
