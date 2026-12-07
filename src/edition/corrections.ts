import {digest} from '../fingerprint.js';
import {claimKinds,type ClaimKind,type Desk,type Span,type Source} from '../model.js';
import {precise} from '../project.js';
import {day,distinct,fields,integer,label,ordered,pattern,present,ref,requireValue,selected,vector} from '../value.js';
import {publication} from './publish.js';
import {readRegister} from './register.js';

export const correctionKinds=['suspend','recite','rewrite'] as const;
export const natures=['asserted','reported','negated'] as const;
export const reviewReasons=['negation','disputed-report','unconfirmed'] as const;
export type CorrectionKind=typeof correctionKinds[number];
export type Nature=typeof natures[number];
export type ReviewReason=typeof reviewReasons[number];

export interface Fact {
  person:string;
  action:ClaimKind;
  year:number;
  nature:Nature;
  disputed:boolean;
}
export interface Evidence {
  document:string;
  edition:string;
  credit:string;
  span:Span;
}
interface PublishedClaim {
  id:string;
  fact:Fact;
  evidence:Evidence[];
}
interface PublishedCue {
  scene:string;
  cue:string;
  at:number;
  ends:number;
  text:string;
  hash:string;
  claims:PublishedClaim[];
}
interface NewClaim {
  key:string;
  fact:Fact;
  evidence:Evidence[];
}
interface NewCue {
  scene:string;
  cue:string;
  text:string;
  claims:NewClaim[];
}
interface ReciteClaim {
  claim:string;
  evidence:Evidence[];
}
interface Continuation {
  from:string;
  to:string[];
}
export interface ReviewItem {
  from:string|null;
  to:string|null;
  reason:ReviewReason;
  detail:string;
}
interface Coordinate {
  release:string;
  scene:string;
  cue:string;
}
export interface Correction {
  id:string;
  day:string;
  kind:CorrectionKind;
  effective:string;
  state:'draft'|'approved';
  reviewer:string|null;
  note:string;
  target:Coordinate;
  original:PublishedCue;
  claims?:ReciteClaim[];
  cues?:NewCue[];
  continues?:Continuation[];
  review:ReviewItem[];
}
interface Conflict {
  id:string;
  day:string;
  reason:'same-slot'|'coordinate-claimed';
  with:string;
  target:{scene:string;cue:string};
  effective:string;
  note:string;
}
export interface Ledger {
  schema:1;
  work:string;
  corrections:Correction[];
  conflicts:Conflict[];
  digest:string;
}

const hash=(raw:unknown)=>pattern(raw,/^[0-9a-f]{64}$/,'内容摘要');

function fact(raw:unknown,desk:Desk|null):Fact{
  const d=fields(raw,['person','action','year','nature'],['disputed']);
  const nature=selected(d.nature,natures,'陈述性质');
  const person=ref(d.person,'人物');
  if (desk) requireValue(desk.work.entities.some(row=>row.id===person&&row.kind==='person'),
    'correct-fact','人物须为作品中已登记的人物实体',404);
  const disputed=d.disputed===undefined?false:d.disputed;
  requireValue(typeof disputed==='boolean','correct-fact','争议标记须为真或假');
  requireValue(!disputed||nature==='reported','correct-fact','只有转述可以标注仍有争议');
  return {person,action:selected(d.action,claimKinds,'动作'),year:integer(d.year,1,9999,'年份'),nature,disputed};
}

function checkedEvidence(raw:unknown,sources:Map<string,Source>):Evidence{
  const d=fields(raw,['document','edition','credit','span']);
  const id=ref(d.document,'文献');
  const source=present(sources,id);
  const credit=label(d.credit,'出处',200);
  requireValue(source.edition===d.edition&&source.credit===credit,'correct-evidence','引证版本或出处与文献登记不符');
  return {document:id,edition:source.edition,credit,span:precise(d.span,source.text)};
}
function storedEvidence(raw:unknown):Evidence{
  const d=fields(raw,['document','edition','credit','span']);
  const range=fields(d.span,['start','end','quote']);
  const start=integer(range.start,0,1_000_000,'起点');
  const end=integer(range.end,start+1,1_000_001,'终点');
  requireValue(typeof range.quote==='string'&&range.quote.length>0,'quote','引文不能为空');
  return {document:ref(d.document,'文献'),edition:ref(d.edition,'版本'),credit:label(d.credit,'出处',200),
    span:{start,end,quote:range.quote}};
}

function newClaim(raw:unknown,desk:Desk|null):NewClaim{
  const d=fields(raw,['key','fact','evidence']);
  const sources=desk?new Map(desk.work.sources.map(source=>[source.id,source])):null;
  return {key:ref(d.key,'新事实编号'),fact:fact(d.fact,desk),
    evidence:vector(d.evidence,1,20,row=>sources?checkedEvidence(row,sources):storedEvidence(row))};
}

function newCue(raw:unknown,desk:Desk|null):NewCue{
  const d=fields(raw,['scene','cue','text','claims']);
  return {scene:ref(d.scene,'场景'),cue:ref(d.cue,'字幕'),text:label(d.text,'字幕正文',4000),
    claims:vector(d.claims,1,20,row=>newClaim(row,desk))};
}

function coordinate(raw:unknown):Coordinate{
  const d=fields(raw,['release','scene','cue']);
  return {release:ref(d.release,'版本'),scene:ref(d.scene,'场景'),cue:ref(d.cue,'字幕')};
}

function continuation(raw:unknown):Continuation{
  const d=fields(raw,['from','to']);
  return {from:ref(d.from,'旧事实'),to:distinct(vector(d.to,1,20,v=>ref(v,'新事实')),v=>v)};
}

function reviewItem(raw:unknown):ReviewItem{
  const d=fields(raw,['from','to','reason','detail']);
  return {from:d.from===null?null:ref(d.from,'旧事实'),to:d.to===null?null:ref(d.to,'新事实'),
    reason:selected(d.reason,reviewReasons,'复核原因'),detail:label(d.detail,'复核说明',200)};
}

function storedClaim(raw:unknown):PublishedClaim{
  const d=fields(raw,['id','fact','evidence']);
  return {id:ref(d.id,'断言'),fact:fact(d.fact,null),evidence:vector(d.evidence,1,20,storedEvidence)};
}
function storedOriginal(raw:unknown):PublishedCue{
  const d=fields(raw,['scene','cue','at','ends','text','hash','claims']);
  return {scene:ref(d.scene,'场景'),cue:ref(d.cue,'字幕'),at:integer(d.at,0,86_400_000,'字幕开始时刻'),
    ends:integer(d.ends,0,86_400_000,'字幕结束时刻'),text:label(d.text,'字幕正文',4000),hash:hash(d.hash),
    claims:vector(d.claims,0,40,storedClaim)};
}
function reciteClaim(raw:unknown,desk:Desk|null):ReciteClaim{
  const d=fields(raw,['claim','evidence']);
  const sources=desk?new Map(desk.work.sources.map(source=>[source.id,source])):null;
  return {claim:ref(d.claim,'断言'),evidence:vector(d.evidence,1,20,row=>sources?checkedEvidence(row,sources):storedEvidence(row))};
}

function storedCorrection(raw:unknown):Correction{
  const d=fields(raw,['id','day','kind','effective','state','reviewer','note','target','original','review'],
    ['claims','cues','continues']);
  const kind=selected(d.kind,correctionKinds,'更正方式');
  const base={
    id:ref(d.id,'更正'),day:day(d.day),kind,effective:day(d.effective),
    state:selected(d.state,['draft','approved'],'更正状态'),
    reviewer:d.reviewer===null?null:ref(d.reviewer,'批准人'),
    note:label(d.note,'更正说明',700),target:coordinate(d.target),original:storedOriginal(d.original),
    review:vector(d.review,0,200,reviewItem)
  };
  if (kind==='recite'){
    requireValue(d.claims!==undefined&&d.cues===undefined&&d.continues===undefined,'correct-shape','改引证更正只携带引证明细');
    return {...base,claims:vector(d.claims,1,20,row=>reciteClaim(row,null))};
  }
  if (kind==='rewrite'){
    requireValue(d.cues!==undefined&&d.claims===undefined,'correct-shape','替换更正只携带新字幕与接续范围');
    return {...base,cues:vector(d.cues,1,12,row=>newCue(row,null)),
      ...(d.continues===undefined?{}:{continues:vector(d.continues,1,40,continuation)})};
  }
  requireValue(d.claims===undefined&&d.cues===undefined&&d.continues===undefined,'correct-shape','暂扣更正不携带替换内容');
  return base;
}

function storedConflict(raw:unknown):Conflict{
  const d=fields(raw,['id','day','reason','with','target','effective','note']);
  const target=fields(d.target,['scene','cue']);
  return {id:ref(d.id,'更正'),day:day(d.day),reason:selected(d.reason,['same-slot','coordinate-claimed'],'冲突原因'),
    with:ref(d.with,'已有更正'),target:{scene:ref(target.scene,'场景'),cue:ref(target.cue,'字幕')},
    effective:day(d.effective),note:label(d.note,'冲突说明',200)};
}

export function readLedger(raw:unknown):Ledger|null{
  if (raw===null) return null;
  const d=fields(raw,['schema','work','corrections','conflicts','digest']);
  requireValue(d.schema===1,'correct-schema','不支持的更正台账格式');
  const corrections=distinct(vector(d.corrections,0,500,storedCorrection),row=>row.id);
  const conflicts=distinct(vector(d.conflicts,0,500,storedConflict),row=>row.id+'/'+row.with);
  const work=ref(d.work,'作品');
  requireValue(digest({schema:1,work,corrections,conflicts})===d.digest,'correct-integrity','更正台账内容与校验摘要不一致');
  return {schema:1,work,corrections,conflicts,digest:d.digest};
}
function shelf(work:string,corrections:Correction[],conflicts:Conflict[]):Ledger{
  const body={schema:1 as const,work,
    corrections:[...corrections].sort((a,b)=>ordered(a.day,b.day)||ordered(a.id,b.id)),
    conflicts:[...conflicts].sort((a,b)=>ordered(a.day,b.day)||ordered(a.id,b.id))};
  return {...body,digest:digest(body)};
}

/** 按人物、动作、年份和陈述性质判断一条新旧事实对应是否成立。 */
export function classifyLink(oldFact:Fact,newFact:Fact):'continuous'|'softened'|ReviewReason{
  const same=oldFact.person===newFact.person&&oldFact.action===newFact.action&&oldFact.year===newFact.year;
  if (newFact.nature==='negated'&&same&&oldFact.nature!=='negated') return 'negation';
  if (!same) return 'unconfirmed';
  if (newFact.nature==='reported'){
    if (newFact.disputed) return 'disputed-report';
    if (oldFact.nature==='asserted') return 'softened';
    return oldFact.nature==='reported'?'continuous':'unconfirmed';
  }
  if (newFact.nature==='asserted') return oldFact.nature==='asserted'?'continuous':'unconfirmed';
  return oldFact.nature==='negated'?'continuous':'unconfirmed';
}

/** 计算一条替换更正需要人工复核的对应，按原因分开。 */
export function continuityReview(original:PublishedClaim[],fresh:NewClaim[],links:Continuation[]):ReviewItem[]{
  const oldById=new Map(original.map(row=>[row.id,row]));
  const newByKey=new Map(fresh.map(row=>[row.key,row]));
  const items:ReviewItem[]=[];
  const linkedFrom=new Set(links.map(row=>row.from));
  const linkedTo=new Set(links.flatMap(row=>row.to));
  for (const link of links){
    const oldFact=oldById.get(link.from)!.fact;
    const targets=link.to.map(key=>({key,cls:classifyLink(oldFact,newByKey.get(key)!.fact)}));
    const passable=targets.filter(row=>row.cls==='continuous'||row.cls==='softened');
    const ambiguous=passable.length>1;
    for (const row of targets){
      const cls=ambiguous&&(row.cls==='continuous'||row.cls==='softened')?'unconfirmed':row.cls;
      if (cls==='continuous'||cls==='softened') continue;
      const detail=cls==='negation'?'新字幕明示否定原陈述':
        cls==='disputed-report'?'确定陈述改为仍有争议的转述':
        ambiguous?'一条旧事实对应多条新事实，无法唯一确认':'人物、动作或年份不一致，无法唯一确认对应';
      items.push({from:link.from,to:row.key,reason:cls,detail});
    }
  }
  for (const row of original){
    if (!linkedFrom.has(row.id)) items.push({from:row.id,to:null,reason:'unconfirmed',detail:'旧事实未写明接续去向'});
  }
  for (const row of fresh){
    if (!linkedTo.has(row.key)) items.push({from:null,to:row.key,reason:'unconfirmed',detail:'新事实未写明来源对应'});
  }
  return items;
}

function natureOf(view:string):Nature{
  return view==='asserted'?'asserted':view==='negated'?'negated':'reported';
}

function readSpec(raw:unknown){
  const d=fields(raw,['id','day','kind','target','effective','state','note'],['reviewer','claims','cues','continues']);
  const kind=selected(d.kind,correctionKinds,'更正方式');
  const state=selected(d.state,['draft','approved'],'更正状态');
  if (state==='approved'){
    requireValue(typeof d.reviewer==='string','correct-state','已批准的更正须登记批准人');
  } else {
    requireValue(d.reviewer===undefined||d.reviewer===null,'correct-state','内部质疑草稿不登记批准人');
  }
  if (kind==='suspend') requireValue(d.claims===undefined&&d.cues===undefined&&d.continues===undefined,
    'correct-shape','整条暂扣不携带引证、新字幕或接续范围');
  if (kind==='recite') requireValue(d.claims!==undefined&&d.cues===undefined&&d.continues===undefined,
    'correct-shape','沿用正文改引证只携带新的引证明细');
  if (kind==='rewrite') requireValue(d.cues!==undefined&&d.claims===undefined,
    'correct-shape','替换更正须携带新字幕，引证明细不适用');
  return {id:ref(d.id,'更正'),day:day(d.day),kind,state,target:coordinate(d.target),
    effective:day(d.effective),note:label(d.note,'更正说明',700),
    reviewer:state==='approved'?ref(d.reviewer,'批准人'):null,
    claims:d.claims===undefined?undefined:vector(d.claims,1,20,row=>row),
    cues:d.cues===undefined?undefined:vector(d.cues,1,12,row=>row),
    continues:d.continues===undefined?undefined:vector(d.continues,1,40,continuation)};
}

function groupReview(items:ReviewItem[]){
  return {
    negation:items.filter(row=>row.reason==='negation'),
    disputedReport:items.filter(row=>row.reason==='disputed-report'),
    unconfirmed:items.filter(row=>row.reason==='unconfirmed')
  };
}

export function recordCorrection(desk:Desk,registerRaw:unknown,ledgerRaw:unknown,specRaw:unknown){
  const entries=readRegister(registerRaw);
  const prior=readLedger(ledgerRaw);
  const spec=readSpec(specRaw);
  const entry=present(new Map(entries.map(row=>[row.id,row])),spec.target.release);
  requireValue(desk.fingerprint===entry.desk,'correct-desk','台账与目标发布记录不是同一次核对结果');
  const cut=publication(desk,{release:entry.id,mode:'companion'});
  requireValue(cut.digest===entry.cut,'correct-cut','台账无法复现该版本的发布内容');
  const row=cut.chapters.find(chapter=>chapter.scene===spec.target.scene)
    ?.cues.find(cue=>cue.cue===spec.target.cue);
  requireValue(row,'correct-coordinate','发布记录中没有该字幕坐标',404);
  requireValue(entries.some(item=>item.day===spec.effective&&item.work===entry.work),
    'correct-effective','生效日期须为已登记的发布日期');
  requireValue(spec.effective>=entry.day,'correct-effective','生效日期不能早于目标版本的发布日期');
  const assertions=new Map(desk.checks.map(check=>[check.assertion.id,check.assertion]));
  const original:PublishedCue={
    scene:spec.target.scene,cue:spec.target.cue,at:row.at,ends:row.ends,text:row.text,hash:digest(row),
    claims:row.claims.map(claim=>{
      const assertion=present(assertions,claim.id);
      return {id:claim.id,evidence:claim.evidence,
        fact:{person:assertion.subject,action:assertion.kind,year:assertion.year,nature:natureOf(assertion.view),disputed:false}};
    })
  };
  const ledger=prior??shelf(desk.work.id,[],[]);
  requireValue(ledger.work===desk.work.id,'correct-work','更正台账属于另一部作品');

  let claims:ReciteClaim[]|undefined;
  let cues:NewCue[]|undefined;
  let continues:Continuation[]|undefined;
  let review:ReviewItem[]=[];
  if (spec.kind==='recite'){
    claims=distinct(vector(spec.claims!,1,20,item=>reciteClaim(item,desk)),item=>item.claim);
    for (const item of claims) requireValue(original.claims.some(claim=>claim.id===item.claim),
      'correct-link','改引证只能针对当年发布的事实',404);
  }
  if (spec.kind==='rewrite'){
    cues=distinct(vector(spec.cues!,1,12,item=>newCue(item,desk)),item=>item.scene+'/'+item.cue);
    const fresh=cues.flatMap(cue=>cue.claims);
    distinct(fresh,item=>item.key);
    const published=new Set(entries.flatMap(item=>item.cues.map(cue=>cue.scene+'/'+cue.cue)));
    for (const cue of cues){
      requireValue(!published.has(cue.scene+'/'+cue.cue),'correct-coordinate','新字幕坐标与已发布字幕冲突',409);
    }
    if (spec.continues!==undefined){
      continues=distinct(spec.continues,item=>item.from);
      const keys=new Set(fresh.map(item=>item.key));
      for (const link of continues){
        requireValue(original.claims.some(claim=>claim.id===link.from),'correct-link','接续范围指向未发布的旧事实',404);
        for (const key of link.to) requireValue(keys.has(key),'correct-link','接续范围指向不存在的新事实',404);
      }
      review=continuityReview(original.claims,fresh,continues);
    }
  }
  const correction:Correction={
    id:spec.id,day:spec.day,kind:spec.kind,effective:spec.effective,state:spec.state,reviewer:spec.reviewer,
    note:spec.note,target:spec.target,original,review,
    ...(claims===undefined?{}:{claims}),...(cues===undefined?{}:{cues}),...(continues===undefined?{}:{continues})
  };
  const sameId=ledger.corrections.find(row=>row.id===correction.id);
  if (sameId){
    requireValue(digest(sameId)===digest(correction),'correct-conflict','同一更正编号对应了不同的内容',409);
    return {ledger,report:{applied:false,replay:true,id:correction.id}};
  }
  const slot=ledger.corrections.find(row=>row.state==='approved'&&
    row.target.scene===correction.target.scene&&row.target.cue===correction.target.cue&&
    row.effective===correction.effective);
  const holder=correction.kind==='rewrite'?ledger.corrections.find(row=>row.state==='approved'&&
    row.cues?.some(cue=>cues!.some(fresh=>fresh.scene===cue.scene&&fresh.cue===cue.cue))):undefined;
  if (slot||holder){
    const conflict:Conflict=slot?
      {id:correction.id,day:correction.day,reason:'same-slot',with:slot.id,effective:correction.effective,
        target:{scene:slot.target.scene,cue:slot.target.cue},
        note:'同一字幕在同一发布日期已有另一条更正'}:
      {id:correction.id,day:correction.day,reason:'coordinate-claimed',with:holder!.id,effective:correction.effective,
        target:{scene:correction.target.scene,cue:correction.target.cue},note:'新字幕坐标已被其他更正占用'};
    return {ledger:shelf(ledger.work,ledger.corrections,[...ledger.conflicts,conflict]),
      report:{applied:false,replay:false,id:correction.id,conflict}};
  }
  const next=shelf(ledger.work,[...ledger.corrections,correction],ledger.conflicts);
  return {ledger:next,report:{applied:true,replay:false,id:correction.id,kind:correction.kind,
    effective:correction.effective,incomplete:correction.kind==='rewrite'&&correction.continues===undefined,
    review:groupReview(review),corrections:next.corrections.length}};
}

function approvedChain(ledger:Ledger,scene:string,cue:string){
  return ledger.corrections
    .filter(row=>row.state==='approved'&&row.target.scene===scene&&row.target.cue===cue)
    .sort((a,b)=>ordered(a.effective,b.effective)||ordered(a.day,b.day)||ordered(a.id,b.id));
}

export type Current=
  {status:'current'}|
  {status:'suspended';since:string;correction:string}|
  {status:'corrected';way:'recite';correction:string;text:string;claims:PublishedClaim[]}|
  {status:'corrected';way:'rewrite';correction:string;cues:NewCue[];continues:Continuation[]}|
  {status:'incomplete';correction:string;note:string};

function currentOf(chain:Correction[]):Current{
  if (!chain.length) return {status:'current'};
  const last=chain[chain.length-1];
  if (last.kind==='suspend') return {status:'suspended',since:last.effective,correction:last.id};
  if (last.kind==='recite'){
    return {status:'corrected',way:'recite',correction:last.id,text:last.original.text,
      claims:last.original.claims.map(claim=>{
        const swap=last.claims!.find(item=>item.claim===claim.id);
        return swap?{id:claim.id,fact:claim.fact,evidence:swap.evidence}:claim;
      })};
  }
  if (!last.continues) return {status:'incomplete',correction:last.id,
    note:'后续更正未写明接续范围，待编辑补齐'};
  return {status:'corrected',way:'rewrite',correction:last.id,cues:last.cues!,continues:last.continues};
}

function handlingOf(chain:Correction[]){
  return chain.map(row=>({
    id:row.id,day:row.day,kind:row.kind,effective:row.effective,note:row.note,
    ...(row.kind==='recite'?{claims:row.claims}:{}),
    ...(row.kind==='rewrite'?{cues:row.cues,continues:row.continues??null}:{})
  }));
}

function pathOf(entry:{id:string;day:string},scene:string,cue:string,chain:Correction[],
  current:Current){
  const path:Array<Record<string,unknown>>=[{step:'release',release:entry.id,day:entry.day,scene,cue}];
  for (const row of chain) path.push({step:'correction',id:row.id,kind:row.kind,effective:row.effective});
  if (current.status==='corrected'&&current.way==='rewrite'){
    path.push({step:'status',status:'corrected',
      coordinates:current.cues.map(row=>({scene:row.scene,cue:row.cue}))});
  } else if (current.status==='corrected'){
    path.push({step:'status',status:'corrected',coordinates:[{scene,cue}]});
  } else if (current.status==='suspended'){
    path.push({step:'status',status:'suspended',since:current.since});
  } else if (current.status==='incomplete'){
    path.push({step:'status',status:'incomplete',note:current.note});
  } else {
    path.push({step:'status',status:'current'});
  }
  return path;
}

function resolve(registerRaw:unknown,ledgerRaw:unknown,queryRaw:unknown){
  const entries=readRegister(registerRaw);
  const ledger=readLedger(ledgerRaw)??shelf('pending',[],[]);
  const q=fields(queryRaw,['day','scene','cue']);
  const at=day(q.day);
  const scene=ref(q.scene,'场景');
  const cue=ref(q.cue,'字幕');
  const entry=[...entries].filter(row=>row.day<=at)
    .sort((a,b)=>ordered(b.day,a.day)||ordered(b.id,a.id))
    .find(row=>row.cues.some(cueRow=>cueRow.scene===scene&&cueRow.cue===cue));
  requireValue(entry,'notice-release','该日期没有此字幕的发布记录',404);
  return {ledger,entry,scene,cue,at};
}

/** 读者回查：按旧日期和字幕位置给出当时读到的、后来的处理和目前版本。只含已批准内容。 */
export function notice(registerRaw:unknown,ledgerRaw:unknown,queryRaw:unknown){
  const {ledger,entry,scene,cue,at}=resolve(registerRaw,ledgerRaw,queryRaw);
  const chain=approvedChain(ledger,scene,cue);
  const current=currentOf(chain);
  const first=chain[0];
  const cueRow=entry.cues.find(row=>row.scene===scene&&row.cue===cue)!;
  const published:{snapshot:true;text:string;claims:PublishedClaim[];hash:string}|{snapshot:false;hash:string}=
    first&&first.original.hash===cueRow.hash?
    {snapshot:true,text:first.original.text,claims:first.original.claims,hash:first.original.hash}:
    {snapshot:false,hash:cueRow.hash};
  return {
    work:entry.work,query:{day:at,scene,cue},release:{id:entry.id,day:entry.day},
    published,handling:handlingOf(chain),current,path:pathOf(entry,scene,cue,chain,current)
  };
}

/** 编辑追踪：在读者视图之外列出草稿、待复核对应、待补齐和冲突登记。 */
export function trace(registerRaw:unknown,ledgerRaw:unknown,queryRaw:unknown){
  const base=notice(registerRaw,ledgerRaw,queryRaw);
  const {ledger}=resolve(registerRaw,ledgerRaw,queryRaw);
  const all=ledger.corrections.filter(row=>row.target.scene===base.query.scene&&row.target.cue===base.query.cue);
  const drafts=all.filter(row=>row.state==='draft')
    .map(row=>({id:row.id,day:row.day,kind:row.kind,effective:row.effective,note:row.note}));
  const review=all.filter(row=>row.state==='approved').flatMap(row=>
    row.review.map(item=>({correction:row.id,...item})));
  const incomplete=all.filter(row=>row.state==='approved'&&row.kind==='rewrite'&&row.continues===undefined)
    .map(row=>row.id);
  const conflicts=ledger.conflicts
    .filter(row=>row.target.scene===base.query.scene&&row.target.cue===base.query.cue)
    .map(row=>({id:row.id,day:row.day,reason:row.reason,with:row.with,effective:row.effective}));
  return {...base,drafts,review,incomplete,conflicts};
}
