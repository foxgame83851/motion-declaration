import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const config = window.MOTION_SUPABASE_CONFIG;
const supabase = createClient(config.url, config.publishableKey);
const nameNode = document.querySelector("#profile-name");
const positionNode = document.querySelector("#profile-position");
const authorityNode = document.querySelector("#profile-authority");
const roleNode = document.querySelector("#profile-role");
const messageNode = document.querySelector("#cabinet-message");

const { data: sessionData } = await supabase.auth.getSession();
if (!sessionData.session) {
  window.location.replace("login.html");
} else {
  const { data: profile, error } = await supabase
    .from("profiles")
    .select("full_name, position_title, municipality, role, authorities(name)")
    .eq("id", sessionData.session.user.id)
    .single();

  if (error || !profile) {
    messageNode.textContent = "Не удалось загрузить профиль. Обратитесь к администратору.";
  } else {
    nameNode.textContent = profile.full_name || sessionData.session.user.email;
    positionNode.textContent = profile.position_title || "Должность пока не указана";
    authorityNode.textContent = profile.authorities?.name || profile.municipality || "Орган власти не указан";
    roleNode.textContent = profile.role === "admin" ? "Администратор" : "Декларант";
  }
}

document.querySelector("#sign-out").addEventListener("click", async () => {
  await supabase.auth.signOut();
  window.location.replace("login.html");
});
