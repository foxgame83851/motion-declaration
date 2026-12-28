import {createClient} from "https://esm.sh/@supabase/supabase-js@2";
const c=window.MOTION_SUPABASE_CONFIG;const s=createClient(c.url,c.publishableKey);
const form=document.querySelector("#login-form");const message=document.querySelector("#auth-message");
function show(text,type="info"){message.textContent=text;message.className="form-message is-visible "+type;}
const {data:sessionData}=await s.auth.getSession();if(sessionData.session)window.location.replace("admin.html");
form.addEventListener("submit",async e=>{e.preventDefault();const button=form.querySelector("button");button.disabled=true;button.textContent="Входим…";
const email=form.elements.email.value.trim();const password=form.elements.password.value;
const {data,error}=await s.auth.signInWithPassword({email,password});
if(error){show("Не удалось войти. Проверьте логин и пароль.","error");button.disabled=false;button.textContent="Войти";return;}
const {data:profile}=await s.from("profiles").select("role").eq("id",data.user.id).single();
if(profile?.role!=="admin"){await s.auth.signOut();show("У этой учётной записи нет прав администратора.","error");button.disabled=false;button.textContent="Войти";return;}
window.location.replace("admin.html");
});