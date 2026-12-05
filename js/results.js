// Источник данных, по приоритету:
// 1. Apps Script (APPS_SCRIPT_URL в js/config.js) — реальная статистика по всем пользователям.
// 2. localStorage этого браузера — если вы уже проходили тесты локально.
// 3. Демонстрационные числа — если ничего из вышеперечисленного не доступно.
var DEMO_STATS = {
  stress: { count: 21, sum: 21 * 3.4 },
  social: { count: 18, sum: 18 * 3.7 },
  emotion: { count: 15, sum: 15 * 3.2 },
  selfesteem: { count: 19, sum: 19 * 3.5 },
  anxiety: { count: 24, sum: 24 * 2.9 }
};

var PALETTE = ["#b97a2b", "#4b7a72", "#6b6e66", "#2f5750", "#d9a463"];

Promise.all([fetchTests(), fetchStats()]).then(function (results) {
  var tests = results[0];
  var stats = results[1].data;
  var source = results[1].source;

  var notice = document.getElementById("data-notice");
  if (source !== "server") {
    notice.style.display = "";
    notice.textContent = source === "local"
      ? "Показана статистика по тестам, пройденным в этом браузере. Подключите Apps Script (js/config.js), чтобы собирать данные со всех посетителей."
      : "Показаны демонстрационные данные. Пройдите тест или подключите Apps Script (js/config.js), чтобы увидеть реальную статистику.";
  }

  var labels = tests.map(function (t) { return t.title; });
  var averages = tests.map(function (t) {
    var s = stats[t.id];
    return s && s.count ? s.sum / s.count : 0;
  });
  var totalCompletions = tests.reduce(function (sum, t) {
    var s = stats[t.id];
    return sum + (s ? s.count : 0);
  }, 0);
  var last = {};
  try { last = JSON.parse(localStorage.getItem("psych_last") || "{}"); } catch (e) {}
  var doneCount = tests.filter(function (t) { return last[t.id] != null; }).length;

  var popular = "—";
  var best = 0;
  tests.forEach(function (t) {
    var s = stats[t.id];
    if (s && s.count > best) { best = s.count; popular = t.title; }
  });

  renderStatCards(totalCompletions, doneCount + " из " + tests.length, popular);
  renderChart(labels, averages);
  renderTable(tests, stats, source);
});

function fetchStats() {
  if (APPS_SCRIPT_URL) {
    return fetch(APPS_SCRIPT_URL)
      .then(function (res) {
        if (!res.ok) throw new Error("Apps Script вернул ошибку");
        return res.json();
      })
      .then(function (rows) {
        var byId = {};
        rows.forEach(function (r) { byId[r.id] = { count: r.count, sum: r.count * r.avg }; });
        return { data: byId, source: "server" };
      })
      .catch(function (err) {
        console.error("Apps Script недоступен, пробуем локальные данные:", err);
        return localOrDemo();
      });
  }
  return Promise.resolve(localOrDemo());
}

function localOrDemo() {
  var local = readLocalStats();
  var hasLocal = Object.keys(local).length > 0;
  return hasLocal ? { data: local, source: "local" } : { data: DEMO_STATS, source: "demo" };
}

function renderStatCards(totalCompletions, doneText, popular) {
  var row = document.getElementById("stat-row");
  row.innerHTML =
    statCard(totalCompletions, "Всего прохождений") +
    statCard(doneText, "Вы прошли тестов") +
    statCard(popular, "Самый популярный тест");
}

function statCard(num, label) {
  return (
    '<div class="stat-card"><div class="num">' + num + "</div>" +
    '<div class="label">' + label + "</div></div>"
  );
}

function wrapLabel(text, maxChars) {
  var words = text.split(" ");
  var lines = [];
  var line = "";
  words.forEach(function (w) {
    if (line.length > 0 && (line + " " + w).length > maxChars) {
      lines.push(line);
      line = w;
    } else {
      line = line.length > 0 ? line + " " + w : w;
    }
  });
  if (line.length > 0) lines.push(line);
  return lines;
}

function renderChart(labels, averages) {
  var ctx = document.getElementById("results-chart").getContext("2d");
  var isNarrow = window.innerWidth < 600;
  var maxChars = isNarrow ? 14 : 16;

  var categoryAxis = {
    ticks: {
      autoSkip: false,
      maxRotation: 0,
      minRotation: 0,
      color: "#1f2421",
      font: { size: isNarrow ? 13 : 14, weight: "600" }
    },
    grid: { display: false }
  };
  var valueAxis = {
    beginAtZero: true,
    max: 5,
    ticks: { stepSize: 1, color: "#1f2421", font: { size: 13 } }
  };

  new Chart(ctx, {
    type: "bar",
    data: {
      labels: labels.map(function (l) { return wrapLabel(l, maxChars); }),
      datasets: [{
        label: "Средний балл",
        data: averages.map(function (v) { return Math.round(v * 100) / 100; }),
        backgroundColor: labels.map(function (_, i) { return PALETTE[i % PALETTE.length]; }),
        borderRadius: 4,
        maxBarThickness: 48
      }]
    },
    options: {
      indexAxis: isNarrow ? "y" : "x",
      responsive: true,
      aspectRatio: isNarrow ? 1.1 : 2,
      plugins: { legend: { display: false } },
      scales: isNarrow ? { x: valueAxis, y: categoryAxis } : { x: categoryAxis, y: valueAxis }
    }
  });
}
function renderTable(tests, stats, source) {
  var last = {};
  try { last = JSON.parse(localStorage.getItem("psych_last") || "{}"); } catch (e) {}
  document.getElementById("results-table-body").innerHTML = tests.map(function (t) {
    var n = t.questions.length, s = stats[t.id];
    var avg = s && s.count ? (s.sum / s.count) * n : null;
    var mine = last[t.id];
    var cmp = "—";
    if (source === "server" && avg !== null && mine != null) {
      var diff = mine - avg;
      cmp = Math.abs(diff) < 0.05 * n * 5 ? "≈ на уровне" : diff > 0 ? "↑ выше среднего" : "↓ ниже среднего";
    }
    return "<tr>" +
      '<td data-label="Тест">' + t.title + "</td>" +
      '<td data-label="Средний балл">' + (avg === null ? "—" : avg.toFixed(1)) + "</td>" +
      '<td data-label="Максимум">' + n * 5 + "</td>" +
      '<td data-label="Ваш балл">' + (mine == null ? "не проходили" : mine) + "</td>" +
      '<td data-label="Сравнение">' + cmp + "</td>" +
      "</tr>";
  }).join("");
}
