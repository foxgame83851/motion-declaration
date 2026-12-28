import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const config=window.MOTION_SUPABASE_CONFIG;
const supabase=createClient(config.url,config.publishableKey);
const form=document.querySelector("#declaration-form");
const message=document.querySelector("#submit-message");
const authority=document.querySelector("#authority-id");
function show(text,type="info"){message.textContent=text;message.className="form-message is-visible "+type;}
const {data:authorities}=await supabase.from("authorities").select("id,name,municipality").eq("is_active",true).order("sort_order").order("name");
for(const item of authorities||[]){const option=document.createElement("option");option.value=item.id;option.textContent=item.municipality?item.name+" — "+item.municipality:item.name;authority.append(option);}
form.addEventListener("submit",async event=>{
 event.preventDefault();const button=form.querySelector("button[type=submit]");button.disabled=true;button.textContent="Отправляем…";
 const val=id=>document.getElementById(id).value;
 const number=id=>Number(val(id)||0);
 const body={declarant_name:val("declarant-name"),position_title:val("position-title"),authority_id:authority.value||null,municipality:val("municipality"),reporting_year:Number(val("reporting-year")),website:form.elements.website.value,
 content:{income:{declarant:number("income-self"),spouse:number("income-spouse"),minor_children:number("income-children")},real_estate:val("real-estate"),vehicles:val("vehicles"),bank_accounts:val("accounts"),other_property_and_obligations:val("other-property")}};
 try{
  const response=await fetch(config.url+"/functions/v1/submit-declaration",{method:"POST",headers:{"Content-Type":"application/json","apikey":config.publishableKey},body:JSON.stringify(body)});
  const result=await response.json();if(!response.ok)throw new Error(result.error||"Ошибка отправки");
  form.reset();document.getElementById("reporting-year").value=new Date().getFullYear()-1;show("Декларация отправлена администратору на проверку.","success");
 }catch(error){show(error.message||"Не удалось отправить декларацию.","error");}
 finally{button.disabled=false;button.textContent="Отправить декларацию";}
});