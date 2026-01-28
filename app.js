const STORAGE_KEY = "node-monitoring-data";
const form = document.getElementById("node-form");
const tableBody = document.getElementById("node-table");
const rowTemplate = document.getElementById("row-template");
const searchInput = document.getElementById("search");
const filterMonitoring = document.getElementById("filter-monitoring");
const filterStatus = document.getElementById("filter-status");
const forecastWindowInput = document.getElementById("forecast-window");
const exportButton = document.getElementById("export-json");
const importInput = document.getElementById("import-json");
const seedButton = document.getElementById("seed-data");

const metrics = {
  total: document.getElementById("total-nodes"),
  over4h: document.getElementById("over-4h"),
  due: document.getElementById("due-checks"),
  forecast: document.getElementById("forecast-risk"),
};

const priorityList = document.getElementById("priority-list");

let nodes = loadNodes();
let editingId = null;

function loadNodes() {
  const raw = localStorage.getItem(STORAGE_KEY);
  if (!raw) {
    return [];
  }
  try {
    return JSON.parse(raw);
  } catch (error) {
    console.error("Не вдалося прочитати дані", error);
    return [];
  }
}

function saveNodes() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(nodes));
}

function formatDateTime(value) {
  if (!value) {
    return "—";
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }
  return new Intl.DateTimeFormat("uk-UA", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(date);
}

function hoursSince(dateValue) {
  if (!dateValue) {
    return null;
  }
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  const diffMs = Date.now() - date.getTime();
  return diffMs / 36e5;
}

function getStatus(node) {
  const outage = Number(node.outageHours || 0);
  const hoursFromLast = hoursSince(node.lastCheck);
  const requiresCheck = hoursFromLast !== null && hoursFromLast >= 4;
  const critical = outage >= 8 || (hoursFromLast !== null && hoursFromLast >= 8);

  if (critical) {
    return {
      key: "critical",
      label: "Критично",
      note: "Понад 8 год або прострочена перевірка",
    };
  }

  if (outage >= 4 || requiresCheck) {
    return {
      key: "warning",
      label: "Потрібна увага",
      note: "Без світла ≥4 год або час перевірки",
    };
  }

  return {
    key: "ok",
    label: "Ок",
    note: "Стан у нормі",
  };
}

function renderTable() {
  const query = searchInput.value.trim().toLowerCase();
  const monitoringFilter = filterMonitoring.value;
  const statusFilter = filterStatus.value;

  tableBody.innerHTML = "";

  const filtered = nodes.filter((node) => {
    const searchText = `${node.name} ${node.ip} ${node.group}`.toLowerCase();
    const matchesQuery = !query || searchText.includes(query);
    const matchesMonitoring =
      monitoringFilter === "all" || node.monitoring === monitoringFilter;
    const statusKey = getStatus(node).key;
    const matchesStatus = statusFilter === "all" || statusKey === statusFilter;
    return matchesQuery && matchesMonitoring && matchesStatus;
  });

  filtered.forEach((node) => {
    const row = rowTemplate.content.cloneNode(true);
    row.querySelector(".name").textContent = node.name;
    row.querySelector(".ip").textContent = node.ip || "—";
    row.querySelector(".group").textContent = node.group || "—";
    row.querySelector(".monitoring").textContent =
      node.monitoring === "manual" ? "Ручний" : "Zabbix";
    row.querySelector(".outage").textContent =
      node.outageHours !== "" && node.outageHours !== null
        ? `${node.outageHours} год`
        : "—";
    row.querySelector(".last-check").textContent = formatDateTime(
      node.lastCheck
    );

    const status = getStatus(node);
    const pill = row.querySelector(".pill");
    pill.textContent = status.label;
    pill.classList.add(status.key);

    const statusCell = row.querySelector(".status");
    const note = document.createElement("div");
    note.className = "status-note";
    note.textContent = status.note;
    statusCell.appendChild(note);

    row.querySelector(".edit").addEventListener("click", () => editNode(node));
    row.querySelector(".remove").addEventListener("click", () => removeNode(node.id));

    tableBody.appendChild(row);
  });

  renderAnalytics();
}

function renderAnalytics() {
  metrics.total.textContent = nodes.length;

  const over4hCount = nodes.filter((node) => Number(node.outageHours || 0) >= 4)
    .length;
  metrics.over4h.textContent = over4hCount;

  const dueChecksCount = nodes.filter((node) => {
    const hoursFromLast = hoursSince(node.lastCheck);
    return hoursFromLast !== null && hoursFromLast >= 4;
  }).length;
  metrics.due.textContent = dueChecksCount;

  const windowHours = Number(forecastWindowInput.value || 4);
  const forecastRisk = nodes.filter((node) => {
    const outage = Number(node.outageHours || 0);
    return outage >= Math.max(1, 8 - windowHours);
  }).length;
  metrics.forecast.textContent = forecastRisk;

  priorityList.innerHTML = "";
  const priorityNodes = nodes
    .map((node) => ({
      node,
      status: getStatus(node),
      hoursFromLast: hoursSince(node.lastCheck),
    }))
    .filter(({ status }) => status.key !== "ok")
    .sort((a, b) => {
      const outageDiff = Number(b.node.outageHours || 0) - Number(a.node.outageHours || 0);
      if (outageDiff !== 0) {
        return outageDiff;
      }
      return (b.hoursFromLast || 0) - (a.hoursFromLast || 0);
    })
    .slice(0, 5);

  if (priorityNodes.length === 0) {
    const empty = document.createElement("li");
    empty.textContent = "Наразі критичних вузлів немає.";
    priorityList.appendChild(empty);
    return;
  }

  priorityNodes.forEach(({ node, status }) => {
    const item = document.createElement("li");
    const left = document.createElement("div");
    left.innerHTML = `<strong>${node.name}</strong><div class="status-note">${node.group || ""}</div>`;

    const right = document.createElement("div");
    right.innerHTML = `${status.label} · ${node.outageHours || 0} год`;

    item.append(left, right);
    priorityList.appendChild(item);
  });
}

function resetForm() {
  form.reset();
  editingId = null;
  form.querySelector("button[type='submit']").textContent = "Зберегти перевірку";
}

function editNode(node) {
  editingId = node.id;
  form.name.value = node.name;
  form.ip.value = node.ip;
  form.group.value = node.group;
  form.monitoring.value = node.monitoring;
  form.outageHours.value = node.outageHours;
  form.lastCheck.value = node.lastCheck;
  form.notes.value = node.notes;
  form.querySelector("button[type='submit']").textContent = "Оновити";
  form.scrollIntoView({ behavior: "smooth", block: "start" });
}

function removeNode(id) {
  nodes = nodes.filter((node) => node.id !== id);
  saveNodes();
  renderTable();
}

function handleFormSubmit(event) {
  event.preventDefault();
  const data = new FormData(form);
  const node = {
    id: editingId || crypto.randomUUID(),
    name: data.get("name").trim(),
    ip: data.get("ip").trim(),
    group: data.get("group").trim(),
    monitoring: data.get("monitoring"),
    outageHours: data.get("outageHours") ? Number(data.get("outageHours")) : 0,
    lastCheck: data.get("lastCheck"),
    notes: data.get("notes").trim(),
  };

  if (editingId) {
    nodes = nodes.map((item) => (item.id === editingId ? node : item));
  } else {
    nodes.push(node);
  }

  saveNodes();
  resetForm();
  renderTable();
}

function handleExport() {
  const blob = new Blob([JSON.stringify(nodes, null, 2)], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "node-monitoring.json";
  link.click();
  URL.revokeObjectURL(url);
}

function handleImport(event) {
  const file = event.target.files[0];
  if (!file) {
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const parsed = JSON.parse(reader.result);
      if (!Array.isArray(parsed)) {
        throw new Error("Невірний формат");
      }
      nodes = parsed.map((node) => ({
        id: node.id || crypto.randomUUID(),
        name: node.name || "",
        ip: node.ip || "",
        group: node.group || "",
        monitoring: node.monitoring || "zabbix",
        outageHours: Number(node.outageHours || 0),
        lastCheck: node.lastCheck || "",
        notes: node.notes || "",
      }));
      saveNodes();
      renderTable();
    } catch (error) {
      alert("Не вдалося імпортувати JSON. Перевірте файл.");
      console.error(error);
    }
  };
  reader.readAsText(file);
  event.target.value = "";
}

function seedData() {
  nodes = [
    {
      id: crypto.randomUUID(),
      name: "Шумського 1",
      ip: "",
      group: "Київ",
      monitoring: "zabbix",
      outageHours: 0,
      lastCheck: new Date().toISOString().slice(0, 16),
      notes: "Генератор, стабільний зв'язок",
    },
    {
      id: crypto.randomUUID(),
      name: "ЖК Рів'єра",
      ip: "10.245.120.113",
      group: "Київ",
      monitoring: "manual",
      outageHours: 6,
      lastCheck: new Date(Date.now() - 5 * 36e5).toISOString().slice(0, 16),
      notes: "Без ping, перевірити живлення",
    },
    {
      id: crypto.randomUUID(),
      name: "Бориспільська 3/1",
      ip: "10.246.7.5",
      group: "Бориспіль",
      monitoring: "zabbix",
      outageHours: 3.5,
      lastCheck: new Date(Date.now() - 2 * 36e5).toISOString().slice(0, 16),
      notes: "Поки стабільно",
    },
  ];
  saveNodes();
  renderTable();
}

form.addEventListener("submit", handleFormSubmit);
form.addEventListener("reset", resetForm);
searchInput.addEventListener("input", renderTable);
filterMonitoring.addEventListener("change", renderTable);
filterStatus.addEventListener("change", renderTable);
forecastWindowInput.addEventListener("input", renderTable);
exportButton.addEventListener("click", handleExport);
importInput.addEventListener("change", handleImport);
seedButton.addEventListener("click", seedData);

renderTable();
