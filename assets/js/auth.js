import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const config = window.MOTION_SUPABASE_CONFIG;
const supabase = createClient(config.url, config.publishableKey);

const loginForm = document.querySelector("#login-form");
const registerForm = document.querySelector("#register-form");
const message = document.querySelector("#auth-message");
const loginPanel = document.querySelector("#login-panel");
const registerPanel = document.querySelector("#register-panel");

function showMessage(text, type = "info") {
  message.textContent = text;
  message.className = "form-message is-visible " + type;
}

function clearMessage() {
  message.textContent = "";
  message.className = "form-message";
}

function showPanel(panel) {
  clearMessage();
  const isRegister = panel === "register";
  loginPanel.hidden = isRegister;
  registerPanel.hidden = !isRegister;
  document.querySelectorAll("[data-auth-panel]").forEach((button) => {
    button.classList.toggle("is-active", button.dataset.authPanel === panel);
  });
}

document.querySelectorAll("[data-auth-panel]").forEach((button) => {
  button.addEventListener("click", () => showPanel(button.dataset.authPanel));
});

supabase.auth.getSession().then(({ data }) => {
  if (data.session) window.location.replace("cabinet.html");
});

loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  clearMessage();
  const submit = loginForm.querySelector("button[type=submit]");
  submit.disabled = true;
  submit.textContent = "Входим…";

  const email = loginForm.elements.email.value.trim();
  const password = loginForm.elements.password.value;
  const { error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    showMessage("Не удалось войти. Проверьте почту и пароль.", "error");
    submit.disabled = false;
    submit.textContent = "Войти";
    return;
  }
  window.location.replace("cabinet.html");
});

registerForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  clearMessage();
  const submit = registerForm.querySelector("button[type=submit]");
  submit.disabled = true;
  submit.textContent = "Проверяем приглашение…";

  const code = registerForm.elements.invite_code.value.trim();
  const email = registerForm.elements.email.value.trim();
  const password = registerForm.elements.password.value;
  const confirmation = registerForm.elements.password_confirmation.value;

  if (password !== confirmation) {
    showMessage("Пароли не совпадают.", "error");
    submit.disabled = false;
    submit.textContent = "Создать аккаунт";
    return;
  }

  try {
    const response = await fetch(config.url + "/functions/v1/register-with-invite", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "apikey": config.publishableKey
      },
      body: JSON.stringify({ code, email, password })
    });
    const result = await response.json();

    if (!response.ok) {
      showMessage(result.error || "Не удалось зарегистрироваться.", "error");
      submit.disabled = false;
      submit.textContent = "Создать аккаунт";
      return;
    }

    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
    if (signInError) {
      showMessage("Аккаунт создан. Теперь войдите, используя свою почту и пароль.", "success");
      showPanel("login");
      loginForm.elements.email.value = email;
      submit.disabled = false;
      submit.textContent = "Создать аккаунт";
      return;
    }
    window.location.replace("cabinet.html");
  } catch {
    showMessage("Нет связи с сервером. Попробуйте ещё раз.", "error");
    submit.disabled = false;
    submit.textContent = "Создать аккаунт";
  }
});
