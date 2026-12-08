"use strict";

const HabitTasks=(()=>{
 const deadlinePattern=/^(?:[01]\d|2[0-3]):[0-5]\d$/;
 const names=["完成作业","上床睡觉"];
 const defaultDeadline="21:30";
 const nameOf=(value,fallback="")=>typeof value==="string"?value.trim().slice(0,40)||fallback:fallback;
 const timeOf=value=>typeof value==="string"&&deadlinePattern.test(value)?value:"";
 const isPoints=value=>Number.isSafeInteger(value)&&value>=0;
 const pointsOf=value=>isPoints(value)?value:1;

 function defaults(raw={}){
  if(Array.isArray(raw.taskSettings)){
   return raw.taskSettings.filter(t=>t&&nameOf(t.name)).map(t=>({
    name:nameOf(t.name),points:pointsOf(t.points),cutoff:timeOf(t.cutoff)
   }));
  }
  return names.map((name,index)=>({
   name:nameOf(raw.tasks?.[index],name),points:1,cutoff:index===1?timeOf(raw.cutoff)||defaultDeadline:""
  }));
 }

 const blank=()=>({name:"",points:1,cutoff:"",done:false,earned:null,time:"",archived:false});
 const forDay=tasks=>tasks.map(task=>({...blank(),...task}));

 function restoreRecord(raw, legacy){
  if(Array.isArray(raw.entries)){
   return raw.entries.filter(t=>t&&nameOf(t.name)).map(t=>{
    const done=t.done===true,points=pointsOf(t.points);
    return {name:nameOf(t.name),points,cutoff:timeOf(t.cutoff),done,
     earned:done?(isPoints(t.earned)?t.earned:points):null,
     time:done?timeOf(t.time):"",archived:done&&t.archived===true};
   });
  }
  return forDay(legacy).map((task,index)=>{
   const done=raw.done?.[index]===true;
   return {...task,name:nameOf(raw.names?.[index],task.name),done,earned:done?1:null,
    cutoff:index===1?(timeOf(raw.cutoff)||task.cutoff):"",
    time:index===1&&done?timeOf(raw.bedtime):""};
  });
 }

 function applyEdit(previous, template, done){
  return {...template,done,
   earned:done?(previous.done?previous.earned:template.points):null,
   time:done?previous.time:"",archived:false};
 }

 function backfill(entries,name,points,cutoff=""){
  const taskName=nameOf(name);
  if(!taskName||!isPoints(points))return {error:"invalid"};
  const matches=entries.filter(task=>task.name===taskName);
  if(matches.length>1)return {error:"ambiguous"};
  const [previous]=matches;
  if(previous?.done)return {error:"completed"};
  const completed=applyEdit(previous||blank(),{name:taskName,points,cutoff:previous?.cutoff||timeOf(cutoff)},true);
  return {entries:previous?entries.map(task=>task===previous?completed:task):[...entries,completed]};
 }

 function mergeInitialRecords(legacy,initial){
  // The older starter task used “上床睡觉” for this same bedtime check.
  const bedtimeNames=new Set(["上床睡觉","关灯睡觉"]);
  const records={...legacy};
  for(const [day,initialTasks] of Object.entries(initial)){
   let entries=records[day]||[];
   for(const task of initialTasks){
    if(!task.done)continue;
    const aliases=bedtimeNames.has(task.name)?entries.filter(item=>bedtimeNames.has(item.name)):[];
    if(aliases.length>1)continue;
    const result=backfill(entries,aliases[0]?.name||task.name,task.earned,task.cutoff);
    if(result.entries)entries=result.entries;
   }
   records[day]=entries;
  }
  return records;
 }

 function total(records, through){
  let energy=0;
  for(const [day,entries] of Object.entries(records)){
   if(day>through)continue;
   for(const task of entries){
    if(task.done)energy=Math.min(Number.MAX_SAFE_INTEGER,energy+task.earned);
   }
  }
  return energy;
 }

 function exportState(state){
  const records=Object.fromEntries(Object.entries(state.records).map(([day,entries])=>{
   const active=entries.filter(task=>!task.archived);
   const second=active[1];
   return [day,{names:active.map(task=>task.name),done:active.map(task=>task.done),
    bedtime:second?.time||"",cutoff:second?.cutoff||defaultDeadline,entries}];
  }));
  return {...state,tasks:state.tasks.map(task=>task.name),cutoff:state.tasks[1]?.cutoff||defaultDeadline,
   taskSettings:state.tasks,records};
 }

 return {defaults,blank,forDay,restoreRecord,applyEdit,backfill,mergeInitialRecords,total,exportState,isPoints};
})();
