import test from 'node:test';
import assert from 'node:assert/strict';
import {prepare} from '../src/review/desk.js';
import {publication} from '../src/edition/publish.js';
import {releaseRegister} from '../src/edition/register.js';
import {classifyLink,continuityReview,notice,recordCorrection,trace,type Fact} from '../src/edition/corrections.js';
import {Fault} from '../src/value.js';
import {errataDesk,errataTexts,errataWork} from './fixture.js';

const days={r1:'2026-03-01',r2:'2026-03-03',r3:'2026-03-08',r4:'2026-03-12'};
function setup(){
  const desk=errataDesk();
  let register=releaseRegister(desk,null,{id:'r1',title:'初版',day:days.r1});
  register=releaseRegister(desk,register,{id:'r2',title:'再版',day:days.r2});
  register=releaseRegister(desk,register,{id:'r3',title:'三版',day:days.r3});
  register=releaseRegister(desk,register,{id:'r4',title:'四版',day:days.r4});
  return {desk,register};
}
function claimId(cue:string){
  const cut=publication(errataDesk(),{release:'r1',mode:'companion'});
  return cut.chapters[0].cues.find(row=>row.cue===cue)!.claims[0].id;
}
function evidenceOf(document:string,quote:string){
  const source=errataWork().sources.find(row=>row.id===document)!;
  const at=source.text.indexOf(quote);
  assert.ok(at>=0);
  return {document,edition:source.edition,credit:source.credit,
    span:{start:at,end:at+quote.length,quote}};
}
const visitTarget={release:'r2',scene:'annotation',cue:'visit'};
function specs(){
  const visit=claimId('visit');
  return {
    visit,
    draft:{id:'c0',day:'2026-03-04',kind:'recite',target:visitTarget,effective:days.r2,state:'draft',
      note:'内部质疑：是否应改引《过渡札》',claims:[{claim:visit,evidence:[evidenceOf('memo','阮岑未抵榆渡')]}]},
    suspend:{id:'c1',day:'2026-03-04',kind:'suspend',target:visitTarget,effective:days.r2,state:'approved',
      reviewer:'editor-lin',note:'引证来源待核，整条暂扣'},
    recite:{id:'c2',day:'2026-03-07',kind:'recite',target:visitTarget,effective:days.r3,state:'approved',
      reviewer:'editor-lin',note:'沿用正文，改引《校历簿》',
      claims:[{claim:visit,evidence:[evidenceOf('journal','次年记其抵榆渡')]}]},
    rewrite:{id:'c3',day:'2026-03-11',kind:'rewrite',target:visitTarget,effective:days.r4,state:'approved',
      reviewer:'editor-lin',note:'到访说改为转述并登记反证',cues:[
        {scene:'annotation',cue:'visit-note',text:'青曦二年，传阮岑赴榆渡，说见《校历簿》。',claims:[
          {key:'arrive-report',evidence:[evidenceOf('journal','次年记其抵榆渡')],
            fact:{person:'ruan',action:'presence',year:821,nature:'reported',disputed:true}}]},
        {scene:'field-notes',cue:'visit-doubt',text:'青曦二年，阮岑未抵榆渡，舟阻南岸。',claims:[
          {key:'arrive-denial',evidence:[evidenceOf('memo','阮岑未抵榆渡')],
            fact:{person:'ruan',action:'presence',year:821,nature:'negated'}}]}
      ],continues:[{from:visit,to:['arrive-report','arrive-denial']}]},
    rod:{id:'c4',day:'2026-03-11',kind:'rewrite',target:{release:'r4',scene:'annotation',cue:'rod'},
      effective:days.r4,state:'approved',reviewer:'editor-lin',note:'器物说改写，接续范围待补',cues:[
        {scene:'annotation',cue:'rod-note',text:'青曦元年，阮岑以青纹筹造历。',claims:[
          {key:'rod-remake',evidence:[evidenceOf('journal','造历时出青纹筹')],
            fact:{person:'ruan',action:'use',year:820,nature:'asserted'}}]}
      ]},
    clash:{id:'c5',day:'2026-03-12',kind:'suspend',target:{release:'r4',scene:'annotation',cue:'rod'},
      effective:days.r4,state:'approved',reviewer:'editor-lin',note:'重复登记的暂扣'}
  };
}

test('接续判定按人物、动作、年份和陈述性质分开',()=>{
  const base:Fact={person:'ruan',action:'presence',year:821,nature:'asserted',disputed:false};
  assert.equal(classifyLink(base,{...base}),'continuous');
  assert.equal(classifyLink(base,{...base,nature:'reported'}),'softened');
  assert.equal(classifyLink(base,{...base,nature:'reported',disputed:true}),'disputed-report');
  assert.equal(classifyLink(base,{...base,nature:'negated'}),'negation');
  assert.equal(classifyLink({...base,nature:'reported'},{...base,nature:'reported'}),'continuous');
  assert.equal(classifyLink(base,{...base,year:822}),'unconfirmed');
  assert.equal(classifyLink(base,{...base,person:'qiao'}),'unconfirmed');
  assert.equal(classifyLink(base,{...base,action:'use'}),'unconfirmed');
});

test('无法唯一确认的对应与未覆盖的旧事实一起列入复核',()=>{
  const fact:Fact={person:'ruan',action:'use',year:820,nature:'asserted',disputed:false};
  const original=[{id:'o1',fact,evidence:[]}];
  const fresh=[{key:'n1',fact,evidence:[]},{key:'n2',fact,evidence:[]},{key:'n3',fact,evidence:[]}];
  const items=continuityReview(original,fresh,[{from:'o1',to:['n1','n2']}]);
  assert.equal(items.length,3);
  assert.ok(items.every(row=>row.reason==='unconfirmed'));
  assert.deepEqual(items.find(row=>row.to==='n3')?.detail,'新事实未写明来源对应');
  const open=continuityReview(original,fresh,[]);
  assert.deepEqual(open.map(row=>row.detail),['旧事实未写明接续去向','新事实未写明来源对应','新事实未写明来源对应','新事实未写明来源对应'].slice(0,4));
  const flagged=continuityReview(original,[{key:'n1',fact:{...fact,nature:'negated'},evidence:[]}],[{from:'o1',to:['n1']}]);
  assert.deepEqual(flagged.map(row=>row.reason),['negation']);
});

test('旧日期回查可见当年原句与引证，暂扣不影响同篇其他字幕，草稿不公开',()=>{
  const {desk,register}=setup();
  const spec=specs();
  let step=recordCorrection(desk,register,null,spec.draft);
  step=recordCorrection(desk,register,step.ledger,spec.suspend);
  const page=notice(register,step.ledger,{day:days.r1,scene:'annotation',cue:'visit'});
  assert.equal(page.release.id,'r1');
  if (!page.published.snapshot) assert.fail('应留存当年发布的快照');
  assert.equal(page.published.text,errataTexts.visit);
  assert.equal(page.published.claims[0].evidence[0].document,'gazette');
  assert.equal(page.published.claims[0].fact.nature,'asserted');
  assert.deepEqual(page.handling.map(row=>row.id),['c1']);
  assert.deepEqual(page.current,{status:'suspended',since:days.r2,correction:'c1'});
  assert.ok(!JSON.stringify(page).includes('c0'));
  assert.ok(!JSON.stringify(page).includes('内部质疑'));
  const office=notice(register,step.ledger,{day:days.r1,scene:'annotation',cue:'office'});
  assert.deepEqual(office.current,{status:'current'});
  assert.deepEqual(office.handling,[]);
  const later=notice(register,step.ledger,{day:'2026-03-05',scene:'annotation',cue:'visit'});
  assert.equal(later.release.id,'r2');
  assert.throws(()=>notice(register,step.ledger,{day:'2026-02-28',scene:'annotation',cue:'visit'}),
    (e:Fault)=>e.code==='notice-release');
});

test('改引证保留正文并替换文献位置，改写可拆分并迁到新场景',()=>{
  const {desk,register}=setup();
  const spec=specs();
  let step=recordCorrection(desk,register,null,spec.suspend);
  step=recordCorrection(desk,register,step.ledger,spec.recite);
  let page=notice(register,step.ledger,{day:days.r1,scene:'annotation',cue:'visit'});
  if (page.current.status!=='corrected'||page.current.way!=='recite') assert.fail('应为改引证后的状态');
  assert.equal(page.current.text,errataTexts.visit);
  assert.equal(page.current.claims[0].evidence[0].document,'journal');
  assert.equal(page.current.claims[0].evidence[0].span.quote,'次年记其抵榆渡');
  step=recordCorrection(desk,register,step.ledger,spec.rewrite);
  assert.deepEqual(step.report.review?.negation.length,1);
  assert.deepEqual(step.report.review?.disputedReport.length,1);
  page=notice(register,step.ledger,{day:days.r1,scene:'annotation',cue:'visit'});
  assert.equal(page.current.status,'corrected');
  const last=page.path.at(-1);
  assert.deepEqual(last?.coordinates,[{scene:'annotation',cue:'visit-note'},{scene:'field-notes',cue:'visit-doubt'}]);
  assert.ok(!JSON.stringify(page).includes('disputed-report'));
  const editorial=trace(register,step.ledger,{day:days.r1,scene:'annotation',cue:'visit'});
  assert.deepEqual(editorial.review.map(row=>row.reason),['disputed-report','negation']);
  assert.deepEqual(editorial.drafts,[]);
});

test('漏写接续范围显示待编辑补齐，不擅自跳到无关段落',()=>{
  const {desk,register}=setup();
  const spec=specs();
  const step=recordCorrection(desk,register,null,spec.rod);
  assert.equal(step.report.incomplete,true);
  const page=notice(register,step.ledger,{day:days.r4,scene:'annotation',cue:'rod'});
  assert.equal(page.current.status,'incomplete');
  assert.match('note' in page.current?page.current.note:'',/待编辑补齐/);
  const last=page.path.at(-1);
  assert.equal(last?.status,'incomplete');
  assert.ok(!('coordinates' in last!));
  const editorial=trace(register,step.ledger,{day:days.r4,scene:'annotation',cue:'rod'});
  assert.deepEqual(editorial.incomplete,['c4']);
});

test('同一发布日期的更正冲突被登记且不套用，相同内容可幂等重放',()=>{
  const {desk,register}=setup();
  const spec=specs();
  let step=recordCorrection(desk,register,null,spec.rod);
  const clash=recordCorrection(desk,register,step.ledger,spec.clash);
  assert.equal(clash.report.applied,false);
  assert.equal(clash.report.conflict?.reason,'same-slot');
  assert.equal(clash.report.conflict?.with,'c4');
  assert.equal(clash.ledger.corrections.length,1);
  assert.equal(clash.ledger.conflicts.length,1);
  const editorial=trace(register,clash.ledger,{day:days.r4,scene:'annotation',cue:'rod'});
  assert.deepEqual(editorial.conflicts.map(row=>row.id),['c5']);
  const replay=recordCorrection(desk,register,clash.ledger,spec.rod);
  assert.equal(replay.report.replay,true);
  assert.equal(replay.ledger.digest,clash.ledger.digest);
  assert.throws(()=>recordCorrection(desk,register,clash.ledger,{...spec.rod,note:'另一内容'}),
    (e:Fault)=>e.code==='correct-conflict'&&e.status===409);
  const copycat={id:'c6',day:'2026-03-13',kind:'rewrite',target:{release:'r4',scene:'annotation',cue:'office'},
    effective:days.r4,state:'approved',reviewer:'editor-lin',note:'占用其他更正的新坐标',cues:[
      {scene:'annotation',cue:'rod-note',text:'占位',claims:[
        {key:'k1',fact:{person:'ruan',action:'use',year:820,nature:'asserted'},
          evidence:[evidenceOf('journal','造历时出青纹筹')]}]}
    ],continues:[{from:claimId('office'),to:['k1']}]};
  const occupied=recordCorrection(desk,register,clash.ledger,copycat);
  assert.equal(occupied.report.applied,false);
  assert.equal(occupied.report.conflict?.reason,'coordinate-claimed');
  assert.equal(occupied.report.conflict?.with,'c4');
});

test('生效日期、台账指纹、引文原文和坐标都必须通过校验',()=>{
  const {desk,register}=setup();
  const spec=specs();
  assert.throws(()=>recordCorrection(desk,register,null,{...spec.suspend,effective:'2026-03-02'}),
    (e:Fault)=>e.code==='correct-effective');
  assert.throws(()=>recordCorrection(desk,register,null,{...spec.suspend,effective:days.r1}),
    (e:Fault)=>e.code==='correct-effective');
  assert.throws(()=>recordCorrection(desk,register,null,{...spec.suspend,target:{...visitTarget,release:'rx'}}),
    (e:Fault)=>e.code==='not-found');
  assert.throws(()=>recordCorrection(prepare({...errataWork(),id:'green-watch-errata-two'}),register,null,spec.suspend),
    (e:Fault)=>e.code==='correct-desk');
  assert.throws(()=>recordCorrection(prepare(errataWork()),register,null,spec.suspend),
    (e:Fault)=>e.code==='correct-cut');
  const shifted=evidenceOf('journal','次年记其抵榆渡');
  shifted.span={...shifted.span,start:shifted.span.start+1};
  assert.throws(()=>recordCorrection(desk,register,null,
    {...spec.recite,claims:[{claim:spec.visit,evidence:[shifted]}]}),
    (e:Fault)=>e.code==='quote');
  assert.throws(()=>recordCorrection(desk,register,null,
    {...spec.recite,claims:[{claim:spec.visit,evidence:[{...evidenceOf('journal','次年记其抵榆渡'),edition:'copy-nine'}]}]}),
    (e:Fault)=>e.code==='correct-evidence');
  assert.throws(()=>recordCorrection(desk,register,null,
    {...spec.recite,claims:[{claim:spec.visit,evidence:[{...evidenceOf('journal','次年记其抵榆渡'),document:'missing'}]}]}),
    (e:Fault)=>e.code==='not-found');
  assert.throws(()=>recordCorrection(desk,register,null,
    {...spec.recite,claims:[{claim:'missing',evidence:[evidenceOf('journal','次年记其抵榆渡')]}]}),
    (e:Fault)=>e.code==='correct-link');
  assert.throws(()=>recordCorrection(desk,register,null,{...spec.suspend,reviewer:undefined}),
    (e:Fault)=>e.code==='correct-state');
  assert.throws(()=>recordCorrection(desk,register,null,{...spec.draft,reviewer:'editor-lin'}),
    (e:Fault)=>e.code==='correct-state');
  assert.throws(()=>recordCorrection(desk,register,null,{...spec.suspend,cues:spec.rod.cues}),
    (e:Fault)=>e.code==='correct-shape');
  const collide={...spec.rod,id:'c9',cues:[{scene:'annotation',cue:'office',text:'占位',
    claims:[{key:'k1',fact:{person:'ruan',action:'appointment',year:820,nature:'asserted'},
      evidence:[evidenceOf('journal','阮岑列校历使')]}]}]};
  assert.throws(()=>recordCorrection(desk,register,null,collide),
    (e:Fault)=>e.code==='correct-coordinate'&&e.status===409);
});

test('更正台账被篡改后拒绝读取',()=>{
  const {desk,register}=setup();
  const spec=specs();
  const step=recordCorrection(desk,register,null,spec.suspend);
  const tampered=structuredClone(step.ledger);
  tampered.corrections[0].note='被改动';
  assert.throws(()=>notice(register,tampered,{day:days.r1,scene:'annotation',cue:'visit'}),
    (e:Fault)=>e.code==='correct-integrity');
});
