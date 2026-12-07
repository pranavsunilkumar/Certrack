import { useState } from "react";
import { api, errorText } from "./data";
import type { RuleSet } from "./passport";
import { Modal } from "./workflow";

type CategoryDraft = { id?:string; name:string; group_name:string; minimum:number; cap:number; min_hours:number; required_evidence:string; levels:string };
const blankCategory=():CategoryDraft=>({name:"",group_name:"",minimum:0,cap:20,min_hours:0,required_evidence:"",levels:""});
function parseLevels(text:string) {
  const entries=text.trim().split("\n").map(row=>{
    const i=row.lastIndexOf("=");
    const key=row.slice(0,i).trim(), amount=row.slice(i+1).trim();
    if(i<1 || !key || !/^\d+$/.test(amount) || Number(amount)>10000)throw Error("Enter one level per line, such as College = 8.");
    return [key,Number(amount)] as const;
  });
  if(new Set(entries.map(e=>e[0])).size!==entries.length)throw Error("Each level needs a different name.");
  return Object.fromEntries(entries);
}
export function RuleEditor({rule,close,saved}:{rule?:RuleSet;close:()=>void;saved:()=>void}) {
  const [fields,set]=useState({name:rule?.name||"",institution:rule?.institution||"",admission_batch:rule?.admission_batch||"All",student_type:rule?.student_type||"Regular",total_required:rule?.total_required||100});
  const [cats,setCats]=useState<CategoryDraft[]>(()=>rule?.categories?.map(c=>({...c,minimum:rule.group_minimums[c.group_name]||0,levels:Object.entries(c.points_by_level).map(([k,v])=>k+" = "+v).join("\n")}))||[blankCategory()]);
  const [preview,show]=useState(false),[busy,wait]=useState(false),[error,report]=useState("");
  const changeCat=(i:number,patch:Partial<CategoryDraft>)=>setCats(items=>items.map((c,j)=>i===j?{...c,...patch}:c));
  async function submit(e:React.FormEvent) {
    e.preventDefault();report("");
    try{
      const group_minimums:Record<string,number>={};
      const categories=cats.map(c=>{
        if(c.group_name in group_minimums && group_minimums[c.group_name]!==c.minimum)throw Error("Use the same minimum for each category in a group.");
        group_minimums[c.group_name]=c.minimum;
        return {id:c.id,name:c.name.trim(),group_name:c.group_name.trim(),cap:c.cap,min_hours:c.min_hours,required_evidence:c.required_evidence.trim(),points_by_level:parseLevels(c.levels)};
      });
      if(!preview){show(true);return;}
      wait(true);
      await api("/admin/rules/publish","POST",{definition:JSON.stringify({...fields,id:rule?.id,version:rule?.version||(rule?1:0),group_minimums,categories})});
      saved();close();
    } catch(e){report(errorText(e));}finally{wait(false);}
  }
  return <Modal title={preview?"Preview rules":"Edit activity rules"} close={close}><form className="stack" onSubmit={submit}>
    {preview?<><h3>{fields.name}</h3><p>{fields.institution} · {fields.admission_batch} · {fields.student_type} · {fields.total_required} points</p>
      {cats.map((c,i)=><section key={i}><strong>{c.name}</strong><p>{c.group_name} · Group minimum {c.minimum} · Cap {c.cap} · {c.min_hours} hours</p><p>{c.levels} · {c.required_evidence}</p></section>)}
      <p>Publishing creates version {(rule?.version||(rule?1:0))+1}. Previously awarded points stay on the ledger.</p>
      <button type="button" onClick={()=>show(false)}>Back to editing</button></>:<>
      {(["name","institution","admission_batch"] as const).map((k,i)=><label key={k}>{["Rule set name","Institution","Admission batch"][i]}<input required value={fields[k]} onChange={e=>set({...fields,[k]:e.target.value})}/></label>)}
      <label>Student type<select value={fields.student_type} onChange={e=>set({...fields,student_type:e.target.value as RuleSet["student_type"]})}><option>Regular</option><option>Lateral Entry</option></select></label>
      <label>Required points<input required type="number" min="1" max="10000" value={fields.total_required} onChange={e=>set({...fields,total_required:Number(e.target.value)})}/></label>
      {cats.map((c,i)=><fieldset key={i} className="stack"><legend>Category {i+1}</legend>
        {(["name","group_name","required_evidence"] as const).map((k,j)=><label key={k}>{["Category name","Group","Required evidence"][j]}<input required value={c[k]} onChange={e=>changeCat(i,{[k]:e.target.value})}/></label>)}
        {(["cap","minimum","min_hours"] as const).map((k,j)=><label key={k}>{["Category cap","Group minimum points","Minimum hours"][j]}<input type="number" required min="0" max="10000" value={c[k]} onChange={e=>changeCat(i,{[k]:Number(e.target.value)})}/></label>)}
        <label>Level points (one per line, e.g. College = 8)<textarea required value={c.levels} onChange={e=>changeCat(i,{levels:e.target.value})}/></label>
      </fieldset>)}
      <button type="button" onClick={()=>setCats([...cats,blankCategory()])}>Add category</button>
    </>}
    {error && <p role="alert">{error}</p>}<button type="submit" disabled={busy}>{preview?"Publish this version":"Preview changes"}</button>
  </form></Modal>;
}
