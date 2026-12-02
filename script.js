const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const roles = ["beautiful websites.", "useful web apps.", "clean user interfaces.", "digital experiences."];
let roleIndex = 0, charIndex = 0, deleting = false;
const typed =  $("#typedText");

function typeLoop() {
  const word = roles[roleIndex];
  typed.textContent = deleting ? word.slice(0, --charIndex) : word.slice(0, ++charIndex);
  let delay = deleting ? 45 : 80;
  if (!deleting && charIndex === word.length) { deleting = true; delay = 1500; }
  else if (deleting && charIndex === 0) { deleting = false; roleIndex = (roleIndex + 1) % roles.length; delay = 350; }
  setTimeout(typeLoop, delay);
}
typeLoop();

const themeToggle = $("#themeToggle");
const savedTheme = localStorage.getItem("portfolio-theme");
if (savedTheme) document.documentElement.dataset.theme = savedTheme;
themeToggle.textContent = document.documentElement.dataset.theme === "light" ? "☀" : "☾";

themeToggle.addEventListener("click", () => {
  const light = document.documentElement.dataset.theme === "light";
  if (light) delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = "light";
  localStorage.setItem("portfolio-theme", light ? "dark" : "light");
  themeToggle.textContent = light ? "☾" : "☀";
});

const menuToggle = $("#menuToggle"), navLinks = $("#navLinks");
menuToggle.addEventListener("click", () => {
  const open = navLinks.classList.toggle("open");
  menuToggle.setAttribute("aria-expanded", open);
});
$$(".nav-links a").forEach(a => a.addEventListener("click", () => navLinks.classList.remove("open")));

$$(".filter").forEach(button => {
  button.addEventListener("click", () => {
    $$(".filter").forEach(b => b.classList.remove("active"));
    button.classList.add("active");
    const filter = button.dataset.filter;
    $$(".project-card").forEach(card => {
      card.classList.toggle("hidden", filter !== "all" && card.dataset.category !== filter);
    });
  });
});

const observer = new IntersectionObserver(entries => {
  entries.forEach(entry => { if (entry.isIntersecting) entry.target.classList.add("visible"); });
}, { threshold: .12 });
$$(".reveal").forEach(el => observer.observe(el));

window.addEventListener("scroll", () => {
  const scrollTop = window.scrollY;
  const height = document.documentElement.scrollHeight - innerHeight;
  $("#progress").style.width = `${height ? (scrollTop / height) * 100 : 0}%`;
});

$("#year").textContent = new Date().getFullYear();

$("#contactForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  const status = $("#formStatus");
  const submitButton = form.querySelector('button[type="submit"]');
  const name = form.elements.name.value.trim();
  status.textContent = "Sending your message...";
  submitButton.disabled = true;

  try {
    const response = await fetch("/api/contact", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        email: form.elements.email.value.trim(),
        message: form.elements.message.value.trim(),
        website: form.elements.website.value
      })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Message could not be sent.");
    status.textContent = `Thanks, ${name || "there"}! Your message has been sent.`;
    form.reset();
  } catch (error) {
    status.textContent = error.message || "Unable to send your message. Please try again.";
  } finally {
    submitButton.disabled = false;
  }
});
