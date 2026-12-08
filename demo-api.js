"use strict";

(() => {
  const roleKey = "attendance-mvp-demo-role";
  const dataKey = "attendance-mvp-demo-data";
  const profiles = {
    teacher: { id: 1, full_name: "Анна Орлова", role: "teacher" },
    student: { id: 2, full_name: "Иван Соколов", role: "student" },
  };

  function json(body, status = 200) {
    return Response.json(body, { status });
  }

  function empty() {
    return new Response(null, { status: 204 });
  }

  async function demoData() {
    const saved = sessionStorage.getItem(dataKey);
    if (saved) return JSON.parse(saved);

    const response = await fetch("./demo-data.json");
    if (!response.ok) throw new Error("Не удалось загрузить демонстрационные данные.");
    const data = await response.json();
    data.nextLessonId = Math.max(...data.lessons.map((lesson) => lesson.id), 0) + 1;
    return data;
  }

  function save(data) {
    sessionStorage.setItem(dataKey, JSON.stringify(data));
  }

  window.attendanceDemoFetch = async function (path, { method = "GET", body } = {}) {
    const input = body ? JSON.parse(body) : {};
    const role = sessionStorage.getItem(roleKey);
    const profile = profiles[role];

    if (path === "/auth/login" && method === "POST") {
      const match = Object.keys(profiles).find((key) => input.email === key + "@example.test");
      if (!match || input.password !== "demo") {
        return json({ detail: "Для входа выберите демонстрационную роль ниже." }, 401);
      }
      sessionStorage.setItem(roleKey, match);
      return json(profiles[match]);
    }
    if (path === "/auth/logout" && method === "POST") {
      sessionStorage.removeItem(roleKey);
      return empty();
    }
    if (!profile) return json({ detail: "Выполните вход." }, 401);
    if (path === "/auth/me") return json(profile);

    const data = await demoData();
    if (path === "/attendance/me/absences" && role === "student") {
      const absences = data.lessons
        .filter((lesson) => data.marks[lesson.id + ":" + profile.id] === "absent")
        .map((lesson) => ({
          lesson_id: lesson.id,
          lesson_date: lesson.lesson_date,
          subject: data.subjects.find((subject) => subject.id === lesson.subject_id).name,
        }))
        .sort((first, second) => second.lesson_date.localeCompare(first.lesson_date));
      return json(absences);
    }
    if (role !== "teacher") return json({ detail: "Операция доступна преподавателю." }, 403);

    if (path === "/groups") return json(data.groups);
    if (path === "/subjects") return json(data.subjects);
    if (path === "/lessons" && method === "GET") return json(data.lessons);
    if (path === "/lessons" && method === "POST") {
      const lesson = { ...input, id: data.nextLessonId++ };
      data.lessons.push(lesson);
      save(data);
      return json(lesson, 201);
    }

    const match = path.match(/^\/lessons\/(\d+)(\/attendance(?:\/(\d+))?)?$/);
    const lesson = match && data.lessons.find((item) => item.id === Number(match[1]));
    if (!lesson) return json({ detail: "Занятие не найдено." }, 404);

    if (!match[2] && method === "PUT") {
      Object.assign(lesson, input);
      save(data);
      return json(lesson);
    }
    if (!match[2] && method === "DELETE") {
      data.lessons = data.lessons.filter((item) => item.id !== lesson.id);
      for (const student of data.roster) delete data.marks[lesson.id + ":" + student.student_id];
      save(data);
      return empty();
    }
    if (match[2] === "/attendance" && method === "GET") {
      const roster = data.roster.map((student) => {
        const status = data.marks[lesson.id + ":" + student.student_id];
        return { ...student, saved: Boolean(status), status: status || "present" };
      });
      return json(roster);
    }
    if (match[3] && method === "PUT") {
      const studentId = Number(match[3]);
      if (!data.roster.some((student) => student.student_id === studentId)) {
        return json({ detail: "Студент не найден." }, 404);
      }
      data.marks[lesson.id + ":" + studentId] = input.status;
      save(data);
      return json({ lesson_id: lesson.id, student_id: studentId, status: input.status });
    }
    return json({ detail: "Маршрут не найден." }, 404);
  };

  for (const role of Object.keys(profiles)) {
    document.getElementById("demo-" + role).addEventListener("click", () => {
      document.getElementById("email").value = role + "@example.test";
      document.getElementById("password").value = "demo";
      document.getElementById("login-form").requestSubmit();
    });
  }
})();
