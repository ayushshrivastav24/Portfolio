const loginPanel = document.querySelector("#loginPanel");
const inboxPanel = document.querySelector("#inboxPanel");
const loginForm = document.querySelector("#loginForm");
const loginStatus = document.querySelector("#loginStatus");
const inboxStatus = document.querySelector("#inboxStatus");
const submissionsElement = document.querySelector("#submissions");
const messageCount = document.querySelector("#messageCount");
const logoutButton = document.querySelector("#logoutButton");
let submissions = [];
let activeFilter = "all";

async function request(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...options.headers }
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Request failed.");
  return result;
}

function showLogin(message = "") {
  loginPanel.hidden = false;
  inboxPanel.hidden = true;
  logoutButton.hidden = true;
  loginStatus.textContent = message;
}

function renderSubmissions() {
  const unreadCount = submissions.filter(item => !item.isRead).length;
  messageCount.textContent = unreadCount ? String(unreadCount) : String(submissions.length);
  const visible = submissions.filter(item => activeFilter === "all" ||
    (activeFilter === "read" ? item.isRead : !item.isRead));
  submissionsElement.replaceChildren();

  if (!visible.length) {
    const empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = activeFilter === "all" ? "No messages yet." : `No ${activeFilter} messages.`;
    submissionsElement.append(empty);
    return;
  }

  visible.forEach(item => {
    const article = document.createElement("article");
    article.className = `submission${item.isRead ? " is-read" : ""}`;

    const top = document.createElement("div");
    top.className = "submission-top";
    const identity = document.createElement("div");
    const name = document.createElement("h2");
    name.textContent = item.name;
    const email = document.createElement("a");
    email.href = `mailto:${item.email}`;
    email.textContent = item.email;
    identity.append(name, email);
    const date = document.createElement("time");
    date.dateTime = item.submittedAt;
    date.textContent = new Date(item.submittedAt).toLocaleString();
    top.append(identity, date);

    const message = document.createElement("p");
    message.className = "message-body";
    message.textContent = item.message;

    const actions = document.createElement("div");
    actions.className = "submission-actions";
    const readButton = document.createElement("button");
    readButton.type = "button";
    readButton.textContent = item.isRead ? "Mark unread" : "Mark read";
    readButton.addEventListener("click", () => updateReadStatus(item));
    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.className = "delete-button";
    deleteButton.textContent = "Delete";
    deleteButton.addEventListener("click", () => deleteSubmission(item));
    actions.append(readButton, deleteButton);

    article.append(top, message, actions);
    submissionsElement.append(article);
  });
}

async function loadSubmissions() {
  inboxStatus.textContent = "Loading messages...";
  try {
    const result = await request("/api/admin/submissions");
    submissions = result.submissions;
    renderSubmissions();
    inboxStatus.textContent = "";
  } catch (error) {
    if (error.message.includes("sign in")) return showLogin();
    inboxStatus.textContent = error.message;
  }
}

async function updateReadStatus(item) {
  try {
    await request(`/api/admin/submissions/${item.id}`, {
      method: "PATCH",
      body: JSON.stringify({ isRead: !item.isRead })
    });
    item.isRead = !item.isRead;
    renderSubmissions();
  } catch (error) {
    inboxStatus.textContent = error.message;
  }
}

async function deleteSubmission(item) {
  if (!window.confirm(`Delete the message from ${item.name}? This cannot be undone.`)) return;
  try {
    await request(`/api/admin/submissions/${item.id}`, { method: "DELETE" });
    submissions = submissions.filter(entry => entry.id !== item.id);
    renderSubmissions();
  } catch (error) {
    inboxStatus.textContent = error.message;
  }
}

loginForm.addEventListener("submit", async event => {
  event.preventDefault();
  const submitButton = loginForm.querySelector("button[type=submit]");
  submitButton.disabled = true;
  loginStatus.textContent = "Signing in...";
  try {
    await request("/api/admin/login", {
      method: "POST",
      body: JSON.stringify({ password: loginForm.elements.password.value })
    });
    loginForm.reset();
    loginPanel.hidden = true;
    inboxPanel.hidden = false;
    logoutButton.hidden = false;
    await loadSubmissions();
  } catch (error) {
    loginStatus.textContent = error.message;
  } finally {
    submitButton.disabled = false;
  }
});

logoutButton.addEventListener("click", async () => {
  try {
    await request("/api/admin/logout", { method: "POST" });
    showLogin("You have signed out.");
  } catch (error) {
    inboxStatus.textContent = error.message;
  }
});

document.querySelector("#refreshButton").addEventListener("click", loadSubmissions);
document.querySelectorAll(".filter").forEach(button => button.addEventListener("click", () => {
  activeFilter = button.dataset.filter;
  document.querySelectorAll(".filter").forEach(filter => filter.classList.toggle("active", filter === button));
  renderSubmissions();
}));

request("/api/admin/session").then(result => {
  if (result.authenticated) {
    loginPanel.hidden = true;
    inboxPanel.hidden = false;
    logoutButton.hidden = false;
    loadSubmissions();
  } else {
    showLogin();
  }
}).catch(error => showLogin(error.message));