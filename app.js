"use strict";

const ui = Object.fromEntries(
  [
    "app-status", "login-view", "login-form", "email", "password",
    "login-submit", "logout", "teacher-view", "teacher-name",
    "new-lesson", "lesson-list", "lessons-empty", "lesson-editor",
    "editor-title", "lesson-form", "group", "subject", "lesson-date",
    "lesson-type", "save-lesson", "cancel-lesson", "attendance-view",
    "attendance-lesson", "attendance-list", "student-view", "student-name",
    "absences-empty", "absence-list",
  ].map((id) => [id, document.getElementById(id)]),
);

const state = {
  profile: null,
  groups: [],
  subjects: [],
  lessons: [],
  editingId: null,
  attendanceId: null,
  busy: false,
};

const lessonTypes = { lecture: "Лекция", practice: "Практика" };
const attendanceLabels = { present: "Присутствовал", absent: "Отсутствовал" };
const dateFormat = new Intl.DateTimeFormat("ru-RU", { dateStyle: "long" });

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function api(path, { method = "GET", data } = {}) {
  let response;
  try {
    response = await window.attendanceDemoFetch(path, {
      method,
      credentials: "same-origin",
      headers: data === undefined ? undefined : { "Content-Type": "application/json" },
      body: data === undefined ? undefined : JSON.stringify(data),
    });
  } catch {
    throw new Error("Сервер недоступен. Проверьте подключение и повторите запрос.");
  }

  if (response.status === 204) return null;
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    let message = "Ошибка запроса (HTTP " + response.status + ").";
    if (typeof result?.detail === "string") message = result.detail;
    if (response.status === 422) message = "Проверьте значения в полях формы.";
    throw new ApiError(response.status, message);
  }
  if (result === null) throw new Error("Сервер вернул ответ в неожиданном формате.");
  return result;
}

function setStatus(message, kind = "info") {
  const box = ui["app-status"];
  box.hidden = !message;
  box.dataset.kind = kind;
  box.textContent = message;
}

async function run(button, loading, task) {
  if (state.busy) return;
  state.busy = true;
  if (button) button.disabled = true;
  setStatus(loading);
  try {
    const message = await task();
    setStatus(message || "");
  } catch (error) {
    if (error.status === 401 && state.profile) {
      showLogin();
      ui.email.focus();
      setStatus("Сеанс завершён. Войдите снова.", "error");
    } else {
      setStatus(error.message, "error");
    }
  } finally {
    if (button) button.disabled = false;
    state.busy = false;
  }
}

function showLogin() {
  state.profile = null;
  state.groups = [];
  state.subjects = [];
  state.lessons = [];
  closeEditor();
  closeAttendance();
  ui["lesson-list"].replaceChildren();
  ui["absence-list"].replaceChildren();
  ui["teacher-view"].hidden = true;
  ui["student-view"].hidden = true;
  ui.logout.hidden = true;
  ui["login-form"].reset();
  ui["login-view"].hidden = false;
}

function setOptions(select, items) {
  const placeholder = new Option("Выберите значение", "");
  select.replaceChildren(placeholder);
  for (const item of items) {
    select.add(new Option(item.name, String(item.id)));
  }
}

function studentAbsences(absences) {
  const entries = absences.map((absence) => {
    const item = document.createElement("li");
    const subject = document.createElement("strong");
    subject.textContent = absence.subject;
    const date = document.createElement("p");
    date.textContent = formatDate(absence.lesson_date);
    item.append(subject, date);
    return item;
  });
  ui["absence-list"].replaceChildren(...entries);
  ui["absences-empty"].hidden = entries.length !== 0;
}

async function showProfile(profile) {
  state.profile = profile;
  ui["login-view"].hidden = true;
  ui.logout.hidden = false;
  if (profile.role === "teacher") {
    ui["teacher-view"].hidden = false;
    ui["teacher-name"].textContent = profile.full_name;
    const [groups, subjects, lessons] = await Promise.all([
      api("/groups"),
      api("/subjects"),
      api("/lessons"),
    ]);
    Object.assign(state, { groups, subjects, lessons });
    setOptions(ui.group, groups);
    setOptions(ui.subject, subjects);
    ui["new-lesson"].disabled = !groups.length || !subjects.length;
    renderLessons();
    if (ui["new-lesson"].disabled) return "Для создания занятия нужны группа и предмет.";
  } else if (profile.role === "student") {
    ui["student-view"].hidden = false;
    ui["student-name"].textContent = profile.full_name;
    studentAbsences(await api("/attendance/me/absences"));
  } else {
    return "Для этой роли экран журнала недоступен.";
  }
}

function formatDate(value) {
  return dateFormat.format(new Date(value + "T12:00:00"));
}

function describeLesson(lesson) {
  const subject = state.subjects.find((item) => item.id === lesson.subject_id);
  const group = state.groups.find((item) => item.id === lesson.group_id);
  return {
    subject: subject?.name || "Предмет № " + lesson.subject_id,
    details: [
      formatDate(lesson.lesson_date), lessonTypes[lesson.lesson_type],
      group?.name || "Группа № " + lesson.group_id,
    ].join(" · "),
  };
}

function action(label, handler, secondary = false) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = label;
  if (secondary) button.classList.add("secondary");
  button.addEventListener("click", () => handler(button));
  return button;
}

function renderLessons() {
  const ordered = [...state.lessons].sort((first, second) =>
    first.lesson_date.localeCompare(second.lesson_date) || first.id - second.id,
  );
  const items = ordered.map((lesson) => {
    const row = document.createElement("li");
    const title = document.createElement("strong");
    const details = document.createElement("p");
    const buttons = document.createElement("div");
    buttons.className = "actions";

    const description = describeLesson(lesson);
    title.textContent = description.subject;
    details.textContent = description.details;
    const view = action("Посещаемость", (button) => openAttendance(lesson, button));
    const edit = action("Изменить", () => {
      if (!state.busy) openEditor(lesson);
    }, true);
    const remove = action("Удалить", (button) => removeLesson(lesson, button), true);
    buttons.append(view, edit, remove);
    row.append(title, details, buttons);
    return row;
  });
  ui["lesson-list"].replaceChildren(...items);
  ui["lessons-empty"].hidden = items.length !== 0;
}

function openEditor(lesson = null) {
  state.editingId = lesson?.id ?? null;
  ui["lesson-form"].reset();
  ui["editor-title"].textContent = lesson ? "Изменить занятие" : "Новое занятие";
  ui.group.disabled = Boolean(lesson);
  if (lesson) {
    ui.group.value = String(lesson.group_id);
    ui.subject.value = String(lesson.subject_id);
    ui["lesson-date"].value = lesson.lesson_date;
    ui["lesson-type"].value = lesson.lesson_type;
  }
  ui["lesson-editor"].hidden = false;
  (lesson ? ui.subject : ui.group).focus();
}

function closeEditor() {
  state.editingId = null;
  ui["lesson-editor"].hidden = true;
}

function closeAttendance() {
  state.attendanceId = null;
  ui["attendance-view"].hidden = true;
  ui["attendance-list"].replaceChildren();
}

function setAttendanceTitle(lesson) {
  const description = describeLesson(lesson);
  ui["attendance-lesson"].textContent = description.subject + " · " + description.details;
}

function renderRoster(lessonId, roster) {
  const items = roster.map((student) => {
    const item = document.createElement("li");
    const title = document.createElement("strong");
    title.textContent = student.full_name;
    const current = document.createElement("p");
    current.textContent = student.saved
      ? attendanceLabels[student.status] + " · сохранено"
      : "Присутствие по умолчанию · отметка ещё не сохранена";

    const buttons = document.createElement("div");
    buttons.className = "actions";
    for (const value of ["present", "absent"]) {
      const button = action(attendanceLabels[value], (control) => {
        run(control, "Сохраняем отметку…", async () => {
          const saved = await api(
            "/lessons/" + lessonId + "/attendance/" + student.student_id,
            { method: "PUT", data: { status: value } },
          );
          current.textContent = attendanceLabels[saved.status] + " · сохранено";
          for (const mark of buttons.querySelectorAll("button")) {
            mark.setAttribute("aria-pressed", String(mark.dataset.value === saved.status));
          }
          return "Отметка сохранена.";
        });
      }, true);
      button.dataset.value = value;
      button.setAttribute("aria-pressed", String(student.saved && student.status === value));
      buttons.append(button);
    }

    item.append(title, current, buttons);
    return item;
  });
  if (!items.length) {
    const empty = document.createElement("li");
    empty.textContent = "В группе пока нет студентов.";
    items.push(empty);
  }
  ui["attendance-list"].replaceChildren(...items);
}

function openAttendance(lesson, button) {
  run(button, "Загружаем список студентов…", async () => {
    const roster = await api("/lessons/" + lesson.id + "/attendance");
    state.attendanceId = lesson.id;
    setAttendanceTitle(lesson);
    renderRoster(lesson.id, roster);
    ui["attendance-view"].hidden = false;
    const title = document.getElementById("attendance-title");
    title.tabIndex = -1;
    title.focus();
  });
}

function removeLesson(lesson, button) {
  if (state.busy) return;
  const description = describeLesson(lesson);
  if (!confirm("Удалить занятие «" + description.subject + "»? Его отметки тоже будут удалены.")) {
    return;
  }

  run(button, "Удаляем занятие…", async () => {
    await api("/lessons/" + lesson.id, { method: "DELETE" });
    state.lessons = state.lessons.filter((item) => item.id !== lesson.id);
    if (state.attendanceId === lesson.id) closeAttendance();
    if (state.editingId === lesson.id) closeEditor();
    renderLessons();
    ui["new-lesson"].focus();
    return "Занятие удалено.";
  });
}

ui["login-form"].addEventListener("submit", (event) => {
  event.preventDefault();
  run(ui["login-submit"], "Выполняем вход…", async () => {
    const profile = await api("/auth/login", {
      method: "POST",
      data: { email: ui.email.value.trim(), password: ui.password.value },
    });
    ui.password.value = "";
    return showProfile(profile);
  });
});

ui.logout.addEventListener("click", () => {
  run(ui.logout, "Завершаем сеанс…", async () => {
    await api("/auth/logout", { method: "POST" });
    showLogin();
    ui.email.focus();
  });
});

ui["new-lesson"].addEventListener("click", () => {
  if (!state.busy) openEditor();
});

ui["cancel-lesson"].addEventListener("click", () => {
  if (state.busy) return;
  closeEditor();
  ui["new-lesson"].focus();
});

ui["lesson-form"].addEventListener("submit", (event) => {
  event.preventDefault();
  run(ui["save-lesson"], "Сохраняем занятие…", async () => {
    const editingId = state.editingId;
    const data = {
      subject_id: Number(ui.subject.value),
      lesson_date: ui["lesson-date"].value,
      lesson_type: ui["lesson-type"].value,
    };
    if (editingId === null) data.group_id = Number(ui.group.value);
    const saved = await api(editingId === null ? "/lessons" : "/lessons/" + editingId, {
      method: editingId === null ? "POST" : "PUT",
      data,
    });
    state.lessons = state.lessons.filter((item) => item.id !== saved.id);
    state.lessons.push(saved);
    closeEditor();
    renderLessons();
    if (state.attendanceId === saved.id) setAttendanceTitle(saved);
    ui["new-lesson"].focus();
    return editingId === null ? "Занятие создано." : "Занятие изменено.";
  });
});

async function start() {
  await run(ui["login-submit"], "Проверяем вход…", async () => {
    let profile;
    try {
      profile = await api("/auth/me");
    } catch (error) {
      if (error.status === 401) return;
      throw error;
    }
    return showProfile(profile);
  });
}

start();
