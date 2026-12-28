import {createClient} from "https://esm.sh/@supabase/supabase-js@2";
const c=window.MOTION_SUPABASE_CONFIG;const s=createClient(c.url,c.publishableKey);
const list=document.querySelector("#declarations-list");const msg=document.querySelector("#admin-message");const filter=document.querySelector("#status-filter");
function notice(t,type="info"){msg.textContent=t;msg.className="form-message is-visible "+type;}
const {data:sd}=await s.auth.getSession();if(!sd.session)window.location.replace("login.html");
const {data:profile,error:profileError}=await s.from("profiles").select("role").eq("id",sd.session.user.id).single();
if(profileError||profile?.role!=="admin"){await s.auth.signOut();window.location.replace("login.html");}
function pretty(value){return JSON.stringify(value,null,2);}
async function load(){list.textContent="Загружаем…";let q=s.from("declarations").select("*").order("submitted_at",{ascending:false});if(filter.value!=="all")q=q.eq("status",filter.value);const {data,error}=await q;
if(error){list.textContent="Не удалось загрузить декларации.";console.error(error);return;}list.replaceChildren();
if(!data?.length){list.textContent="Деклараций с выбранным статусом пока нет.";return;}
for(const d of data){const card=document.createElement("article");card.className="declaration-detail";
const title=document.createElement("h2");title.textContent=d.declarant_name;
const meta=document.createElement("p");meta.textContent=[d.position_title,d.authority_name,d.municipality,"Год: "+d.reporting_year,"Статус: "+d.status].filter(Boolean).join(" · ");
const dataTitle=document.createElement("strong");dataTitle.textContent="Содержание декларации";
const pre=document.createElement("pre");pre.textContent=pretty(d.content);
const comment=document.createElement("textarea");comment.className="review-comment";comment.placeholder="Комментарий администатора (если требуется)";comment.value=d.review_comment||"";comment.rows=2;comment.style.width="100%";comment.maxLength=4000;
const actions=document.createElement("div");actions.className="declaration-actions";
for(const [status,label,secondary] of [["under_review","Взять на проверку",true],["needs_correction","Вернуть на исправление",true],["accepted","Принять декларацию",false]]){const b=document.createElement("button");b.textContent=label;if(secondary)b.className="secondary";b.addEventListener("click",async()=>{b.disabled=true;const {error:updateError}=await s.from("declarations").update({status,review_comment:comment.value,reviewed_at:new Date().toISOString()}).eq("id",d.id);if(updateError){notice("Не удалось обновить статус.","error");b.disabled=false;}else{notice("Статус декларации обновлён.","success");await load();}});actions.append(b);}
card.append(title,meta,dataTitle,pre,comment,actions);list.append(card);}
}
document.querySelector("#refresh").addEventListener("click",load);filter.addEventListener("change",load);
document.querySelector("#sign-out").addEventListener("click",async()=>{await s.auth.signOut();window.location.replace("login.html");});
await load();