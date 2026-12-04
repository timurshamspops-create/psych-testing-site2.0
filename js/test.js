(function () {
  var params = new URLSearchParams(window.location.search);
  var id = params.get("id");

  var titleEl = document.getElementById("test-title");
  var descEl = document.getElementById("test-description");
  var formEl = document.getElementById("test-form");
  var questionsEl = document.getElementById("questions");
  var progressEl = document.getElementById("progress");
  var submitBtn = document.getElementById("submit-btn");
  var resultEl = document.getElementById("test-result");

  var answers = {};
  var currentTest = null;

  if (!id) {
    titleEl.textContent = "Тест не выбран";
    descEl.textContent = "Вернитесь к списку и выберите один из тестов.";
    return;
  }

  fetchTests()
    .then(function (tests) {
      var test = tests.filter(function (t) { return t.id === id; })[0];
      if (!test) {
        titleEl.textContent = "Тест не найден";
        descEl.textContent = "Такого теста нет в списке — возможно, ссылка устарела.";
        return;
      }
      currentTest = test;
      renderTest(test);
    })
    .catch(function (err) {
      titleEl.textContent = "Ошибка загрузки";
      descEl.textContent = "Не получилось загрузить данные теста.";
      console.error(err);
    });

  function renderTest(test) {
    titleEl.textContent = test.title;
    descEl.textContent = test.description;
    questionsEl.innerHTML = test.questions.map(questionHTML).join("");
    formEl.style.display = "";
    updateProgress();

    questionsEl.addEventListener("click", function (e) {
      var btn = e.target.closest(".scale-btn");
      if (!btn) return;

      var qid = btn.dataset.qid;
      var value = Number(btn.dataset.value);
      answers[qid] = value;

      var group = questionsEl.querySelector('[data-group="' + qid + '"]');
      group.querySelectorAll(".scale-btn").forEach(function (b) {
        b.classList.toggle("selected", b === btn);
      });

      updateProgress();
    });

    submitBtn.addEventListener("click", handleSubmit);
  }

  function questionHTML(q) {
    return (
      '<div class="question-block">' +
      "<p class=\"question-text\">" + escapeHTML(q.text) + "</p>" +
      '<div class="scale-row" data-group="' + q.id + '">' +
      [1, 2, 3, 4, 5].map(function (v) {
        return '<button type="button" class="scale-btn" data-qid="' + q.id + '" data-value="' + v + '">' + v + "</button>";
      }).join("") +
      "</div></div>"
    );
  }

  function updateProgress() {
    var total = currentTest.questions.length;
    var answered = Object.keys(answers).length;
    progressEl.textContent = "Отвечено: " + answered + " из " + total;
    submitBtn.disabled = answered < total;
  }

  function handleSubmit() {
    var values = currentTest.questions.map(function (q) { return answers[q.id]; });
    var n = values.length;
    var sum = values.reduce(function (a, b) { return a + b; }, 0);
    var average = sum / n;

    addLocalResult(currentTest.id, average);
    saveLastScore(currentTest.id, sum);

    formEl.style.display = "none";
    resultEl.style.display = "";
    resultEl.innerHTML = '<p class="lede">Считаем…</p>';

    // сначала берём среднее по другим людям, и только потом отправляем свой результат
    fetchGroupStats(currentTest.id).then(function (g) {
      resultEl.innerHTML = resultHTML(sum, n, average, g);
      drawResultChart(sum, n, g);
      submitToAppsScript(currentTest.id, average);
    });
  }

  function fetchGroupStats(testId) {
    if (!APPS_SCRIPT_URL) return Promise.resolve(null);
    return fetch(APPS_SCRIPT_URL)
      .then(function (r) { if (!r.ok) throw new Error("bad"); return r.json(); })
      .then(function (rows) { return rows.filter(function (r) { return r.id === testId; })[0] || null; })
      .catch(function () { return null; }); // промис никогда не падает
  }

  function pickInterpretation(average) {
    var list = currentTest.interpretations || [];
    var found = null;
    list.forEach(function (it) { if (average >= it.from) found = it; });
    return found;
  }

  function compareHTML(sum, n, g) {
    if (!g || g.count < 5) {
      return '<p class="lede">Для сравнения с другими участниками пока мало данных.</p>';
    }
    var avgPts = g.avg * n;
    var diff = sum - avgPts;
    var verdict = Math.abs(diff) < 0.05 * n * 5 ? "на уровне среднего"
                : diff > 0 ? "выше среднего" : "ниже среднего";
    return "<p>Средний балл по этому тесту: <b>" + avgPts.toFixed(1) +
           "</b> (прошли: " + g.count + "). Ваш результат — <b>" + verdict + "</b>.</p>";
  }

  function resultHTML(sum, n, average, g) {
    var level = pickInterpretation(average);
    return (
      '<div class="result-score">' + sum + " / " + n * 5 + "</div>" +
      (level
        ? '<div class="result-level">' + escapeHTML(level.title) + "</div><p>" + escapeHTML(level.text) + "</p>"
        : "") +
      compareHTML(sum, n, g) +
      '<div class="chart-wrap"><canvas id="result-chart"></canvas></div>' +
      '<p class="lede">Это самооценочный показатель, а не медицинский диагноз.</p>' +
      '<a class="btn" href="results.html">Смотреть статистику</a> ' +
      '<a class="btn secondary" href="index.html">К списку тестов</a>'
    );
  }

  function drawResultChart(sum, n, g) {
    var canvas = document.getElementById("result-chart");
    if (!canvas || typeof Chart === "undefined") return;
    var labels = ["Ваш балл"], data = [sum], colors = ["#b97a2b"];
    if (g && g.count >= 5) {
      labels.push("Средний"); data.push(Math.round(g.avg * n * 10) / 10); colors.push("#4b7a72");
    }
    labels.push("Максимум"); data.push(n * 5); colors.push("#6b6e66");
    new Chart(canvas.getContext("2d"), {
      type: "bar",
      data: { labels: labels, datasets: [{ data: data, backgroundColor: colors, borderRadius: 4, maxBarThickness: 48 }] },
      options: { indexAxis: "y", plugins: { legend: { display: false } },
                 scales: { x: { beginAtZero: true, max: n * 5 } } }
    });
  }

  function saveLastScore(testId, sum) {
    try {
      var d = JSON.parse(localStorage.getItem("psych_last") || "{}");
      d[testId] = sum;
      localStorage.setItem("psych_last", JSON.stringify(d));
    } catch (e) {}
  }
  function submitToAppsScript(testId, average) {
    if (!APPS_SCRIPT_URL) return;
    // no-cors + text/plain намеренно: так запрос уходит без CORS preflight,
    // это стандартный приём для отправки данных в Apps Script со статичной
    // страницы. Ответ прочитать нельзя, но это и не нужно для fire-and-forget.
    fetch(APPS_SCRIPT_URL, {
      method: "POST",
      mode: "no-cors",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ testId: testId, average: average })
    }).catch(function (err) {
      console.error("Не удалось отправить результат в Apps Script:", err);
    });
  }

  function escapeHTML(str) {
    var div = document.createElement("div");
    div.textContent = str == null ? "" : str;
    return div.innerHTML;
  }
})();
