import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {assignments,prepare} from '../src/review/desk.js';
import {decisions,errataTexts,errataWork,fixture,texts} from './fixture.js';

function exercise(directory:string){
  const file=(name:string)=>join(directory,name+'.json');
  const write=(name:string,body:unknown)=>writeFileSync(file(name),JSON.stringify(body),'utf8');
  const read=(name:string)=>JSON.parse(readFileSync(file(name),'utf8'));
  const run=(command:string,args:string[],output:string)=>{
    const receipt=execFileSync(process.execPath,['dist/src/cli.js',command,...args.map(file),'--out',file(output)],
      {encoding:'utf8'});
    assert.equal(JSON.parse(receipt).created,true);
    return read(output);
  };

  write('work',fixture());
  const beginning=run('import',['work'],'desk');
  write('research-plan',{kind:'researcher',ticket:'stage-one',scene:'annotation'});
  const firstForm=run('dispatch',['desk','research-plan'],'research-form');
  assert.equal(firstForm.rows.length,1);
  const first=firstForm.rows[0];
  assert.equal(first.caption,texts.office);
  const reply={ticket:firstForm.ticket,fingerprint:firstForm.fingerprint,reviewer:'clerk',
    answers:[{assertion:first.assertion,disposition:'approve',note:'逐字核对原档甲页'}]};
  write('research-answer',reply);
  const next=run('receive',['desk','research-form','research-answer'],'research-reviewed');
  assert.equal(next.reviews.length,1);
  assert.equal(next.fingerprint,beginning.fingerprint);

  write('advisor-plan',{kind:'advisor',ticket:'stage-two',scene:'annotation'});
  const advisor=run('dispatch',['research-reviewed','advisor-plan'],'advisor-form');
  assert.equal(advisor.rows[0].evidence,first.evidence);
  write('advisor-answer',{...reply,ticket:advisor.ticket,fingerprint:advisor.fingerprint,reviewer:'historian'});
  const final=run('receive',['research-reviewed','advisor-form','advisor-answer'],'signed-desk');
  assert.equal(final.reviews.length,2);
  assert.equal(final.reviews[1].fingerprint,first.evidence);

  write('publish-args',{release:'pilot',mode:'companion',scene:'annotation'});
  const publication=run('publish',['signed-desk','publish-args'],'edition');
  assert.deepEqual(publication.chapters[0].cues.map((row:{cue:string})=>row.cue),['office','plain']);
  assert.deepEqual(publication.rejected.map((row:{cue:string})=>row.cue),['visit','held']);
  const actual=publication.chapters[0].cues[0].claims[0].evidence[0].span;
  assert.equal(actual.quote,'阮岑列校历使');
  const original=fixture().sources.find(row=>row.id==='journal')!.text;
  assert.equal(original.slice(actual.start,actual.end),actual.quote);

  write('selected-clips',{release:'pilot',captions:[{scene:'annotation',cue:'office'},{scene:'annotation',cue:'visit'}]});
  const reader=run('reader',['signed-desk','selected-clips'],'reading-sheet');
  assert.equal(reader.captions[0].text,texts.office);
  assert.deepEqual(reader.withheld,[{scene:'annotation',cue:'visit'}]);
  assert.ok(!JSON.stringify(reader).includes(texts.visit));
  console.log(JSON.stringify({ok:true,published:publication.chapters[0].cues.length,
    withheld:publication.rejected.length,exactEvidence:actual.quote}));
}
/** 更正台账验收：用旧版、临时撤下、修正复发三个阶段，含两个旧链接、字幕迁移、日期回查与冲突登记。 */
function exerciseCorrections(directory:string){
  const file=(name:string)=>join(directory,name+'.json');
  const write=(name:string,body:unknown)=>writeFileSync(file(name),JSON.stringify(body),'utf8');
  const read=(name:string)=>JSON.parse(readFileSync(file(name),'utf8'));
  const run=(command:string,args:string[],output:string)=>{
    const receipt=execFileSync(process.execPath,['dist/src/cli.js',command,...args.map(file),'--out',file(output)],
      {encoding:'utf8'});
    assert.equal(JSON.parse(receipt).created,true);
    return read(output);
  };
  const correct=(spec:string,ledger:string,output:string)=>{
    const receipt=execFileSync(process.execPath,
      ['dist/src/cli.js','correct',file('e-desk'),file('e-reg-4'),file(ledger),file(spec),'--out',file(output)],
      {encoding:'utf8'});
    return {ledger:read(output),report:JSON.parse(receipt).report};
  };
  const query=(command:string,ledger:string,conditions:string)=>
    JSON.parse(execFileSync(process.execPath,
      ['dist/src/cli.js',command,file('e-reg-4'),file(ledger),file(conditions)],{encoding:'utf8'}));
  const fail=(command:string,args:string[])=>{
    const result=spawnSync(process.execPath,['dist/src/cli.js',command,...args.map(file)],{encoding:'utf8'});
    assert.equal(result.status,2);
    return JSON.parse(result.stderr);
  };
  const evidenceOf=(document:string,quote:string)=>{
    const source=errataWork().sources.find(row=>row.id===document)!;
    const at=source.text.indexOf(quote);
    assert.ok(at>=0);
    return {document,edition:source.edition,credit:source.credit,
      span:{start:at,end:at+quote.length,quote}};
  };

  write('e-work',errataWork());
  run('import',['e-work'],'e-desk-raw');
  write('e-decisions',assignments(prepare(errataWork())).flatMap(row=>decisions(row)));
  run('review',['e-desk-raw','e-decisions'],'e-desk');
  write('e-publish',{release:'r1',mode:'companion'});
  const edition=run('publish',['e-desk','e-publish'],'e-edition');
  assert.deepEqual(edition.chapters[0].cues.map((row:{cue:string})=>row.cue),['office','visit','rod']);
  const visit=edition.chapters[0].cues.find((row:{cue:string})=>row.cue==='visit');
  assert.equal(visit.claims[0].evidence[0].document,'gazette');

  write('e-reg-null',null);
  const releases=[['r1','初版','2026-03-01'],['r2','再版','2026-03-03'],['r3','三版','2026-03-08'],['r4','四版','2026-03-12']];
  let previous='e-reg-null';
  releases.forEach(([id,title,day],index)=>{
    write('e-reg-'+id,{id,title,day});
    run('register',['e-desk',previous,'e-reg-'+id],'e-reg-'+(index+1));
    previous='e-reg-'+(index+1);
  });

  const target={release:'r2',scene:'annotation',cue:'visit'};
  write('e-c0',{id:'c0',day:'2026-03-04',kind:'recite',target,effective:'2026-03-03',state:'draft',
    note:'内部质疑：是否应改引《过渡札》',claims:[{claim:visit.claims[0].id,evidence:[evidenceOf('memo','阮岑未抵榆渡')]}]});
  write('e-c1',{id:'c1',day:'2026-03-04',kind:'suspend',target,effective:'2026-03-03',state:'approved',
    reviewer:'editor-lin',note:'引证来源待核，整条暂扣'});
  write('e-c2',{id:'c2',day:'2026-03-07',kind:'recite',target,effective:'2026-03-08',state:'approved',
    reviewer:'editor-lin',note:'沿用正文，改引《校历簿》',
    claims:[{claim:visit.claims[0].id,evidence:[evidenceOf('journal','次年记其抵榆渡')]}]});
  write('e-c3',{id:'c3',day:'2026-03-11',kind:'rewrite',target,effective:'2026-03-12',state:'approved',
    reviewer:'editor-lin',note:'到访说改为转述并登记反证',cues:[
      {scene:'annotation',cue:'visit-note',text:'青曦二年，传阮岑赴榆渡，说见《校历簿》。',claims:[
        {key:'arrive-report',evidence:[evidenceOf('journal','次年记其抵榆渡')],
          fact:{person:'ruan',action:'presence',year:821,nature:'reported',disputed:true}}]},
      {scene:'field-notes',cue:'visit-doubt',text:'青曦二年，阮岑未抵榆渡，舟阻南岸。',claims:[
        {key:'arrive-denial',evidence:[evidenceOf('memo','阮岑未抵榆渡')],
          fact:{person:'ruan',action:'presence',year:821,nature:'negated'}}]}
    ],continues:[{from:visit.claims[0].id,to:['arrive-report','arrive-denial']}]});
  write('e-c4',{id:'c4',day:'2026-03-11',kind:'rewrite',target:{release:'r4',scene:'annotation',cue:'rod'},
    effective:'2026-03-12',state:'approved',reviewer:'editor-lin',note:'器物说改写，接续范围待补',cues:[
      {scene:'annotation',cue:'rod-note',text:'青曦元年，阮岑以青纹筹造历。',claims:[
        {key:'rod-remake',evidence:[evidenceOf('journal','造历时出青纹筹')],
          fact:{person:'ruan',action:'use',year:820,nature:'asserted'}}]}
    ]});
  write('e-c5',{id:'c5',day:'2026-03-12',kind:'suspend',target:{release:'r4',scene:'annotation',cue:'rod'},
    effective:'2026-03-12',state:'approved',reviewer:'editor-lin',note:'重复登记的暂扣'});

  write('e-q-visit-old',{day:'2026-03-01',scene:'annotation',cue:'visit'});
  write('e-q-visit-again',{day:'2026-03-03',scene:'annotation',cue:'visit'});
  write('e-q-visit-between',{day:'2026-03-05',scene:'annotation',cue:'visit'});
  write('e-q-visit-early',{day:'2026-02-28',scene:'annotation',cue:'visit'});
  write('e-q-office',{day:'2026-03-01',scene:'annotation',cue:'office'});
  write('e-q-rod',{day:'2026-03-12',scene:'annotation',cue:'rod'});
  write('e-ledger-null',null);

  // 基线：尚无更正时，旧链接只回当前展示状态
  const baseline=query('notice','e-ledger-null','e-q-visit-old');
  assert.equal(baseline.current.status,'current');
  assert.equal(baseline.published.snapshot,false);

  // 临时撤下：内部质疑草稿不入读者页，同篇其他字幕不受影响
  let step=correct('e-c0','e-ledger-null','e-ledger-1');
  assert.equal(step.report.applied,true);
  step=correct('e-c1','e-ledger-1','e-ledger-2');
  const suspended=query('notice','e-ledger-2','e-q-visit-old');
  assert.equal(suspended.current.status,'suspended');
  assert.equal(suspended.current.since,'2026-03-03');
  assert.equal(suspended.published.text,errataTexts.visit);
  assert.equal(suspended.published.claims[0].evidence[0].document,'gazette');
  assert.ok(!JSON.stringify(suspended).includes('c0'));
  assert.ok(!JSON.stringify(suspended).includes('内部质疑'));
  const office=query('notice','e-ledger-2','e-q-office');
  assert.equal(office.current.status,'current');

  // 用旧版：两个旧链接指向同篇说明，看到的当年内容一致
  step=correct('e-c2','e-ledger-2','e-ledger-3');
  step=correct('e-c3','e-ledger-3','e-ledger-4');
  assert.equal(step.report.review.negation.length,1);
  assert.equal(step.report.review.disputedReport.length,1);
  const firstLink=query('notice','e-ledger-4','e-q-visit-old');
  const secondLink=query('notice','e-ledger-4','e-q-visit-again');
  assert.equal(firstLink.release.id,'r1');
  assert.equal(secondLink.release.id,'r2');
  assert.deepEqual(secondLink.published,firstLink.published);
  assert.deepEqual(firstLink.handling.map((row:{id:string})=>row.id),['c1','c2','c3']);

  // 修正复发：目前版本为拆分后的两条新字幕，其中一条迁到新场景
  assert.equal(firstLink.current.status,'corrected');
  assert.deepEqual(firstLink.current.cues.map((row:{scene:string;cue:string})=>row.scene+'/'+row.cue),
    ['annotation/visit-note','field-notes/visit-doubt']);
  assert.equal(firstLink.current.cues[1].claims[0].evidence[0].document,'memo');
  const lastStep=firstLink.path[firstLink.path.length-1];
  assert.deepEqual(lastStep.coordinates,[{scene:'annotation',cue:'visit-note'},{scene:'field-notes',cue:'visit-doubt'}]);
  assert.ok(!JSON.stringify(firstLink).includes('disputed-report'));
  const editorial=query('trace','e-ledger-4','e-q-visit-old');
  assert.deepEqual(editorial.review.map((row:{reason:string})=>row.reason),['disputed-report','negation']);
  assert.deepEqual(editorial.drafts.map((row:{id:string})=>row.id),['c0']);

  // 指定日期回查：介于两个发布日之间按在先版本处理，早于首个版本报错
  const between=query('notice','e-ledger-4','e-q-visit-between');
  assert.equal(between.release.id,'r2');
  assert.equal(fail('notice',['e-reg-4','e-ledger-4','e-q-visit-early']).error,'notice-release');

  // 漏写接续范围：显示待编辑补齐，不擅自跳到无关段落
  step=correct('e-c4','e-ledger-4','e-ledger-5');
  assert.equal(step.report.incomplete,true);
  const incomplete=query('notice','e-ledger-5','e-q-rod');
  assert.equal(incomplete.current.status,'incomplete');
  assert.match(incomplete.current.note,/待编辑补齐/);
  assert.ok(!('coordinates' in incomplete.path[incomplete.path.length-1]));
  const rodTrace=query('trace','e-ledger-5','e-q-rod');
  assert.deepEqual(rodTrace.incomplete,['c4']);

  // 冲突登记：同一字幕在同一发布日期已有更正时登记冲突而不套用，相同内容可幂等重放
  const clash=correct('e-c5','e-ledger-5','e-ledger-6');
  assert.equal(clash.report.applied,false);
  assert.equal(clash.report.conflict.reason,'same-slot');
  assert.equal(clash.report.conflict.with,'c4');
  assert.equal(clash.ledger.corrections.length,5);
  assert.equal(clash.ledger.conflicts.length,1);
  const conflicts=query('trace','e-ledger-6','e-q-rod');
  assert.deepEqual(conflicts.conflicts.map((row:{id:string})=>row.id),['c5']);
  const replay=correct('e-c4','e-ledger-6','e-ledger-7');
  assert.equal(replay.report.replay,true);
  assert.equal(replay.ledger.digest,clash.ledger.digest);

  console.log(JSON.stringify({ok:true,scenario:'corrections',releases:releases.length,
    corrections:replay.ledger.corrections.length,conflicts:replay.ledger.conflicts.length,
    migrated:lastStep.coordinates[1].scene}));
}

const directory=mkdtempSync(join(tmpdir(),'period-desk-'));
try {
  exercise(directory);
  exerciseCorrections(directory);
} finally {
  rmSync(directory,{recursive:true,force:true});
}
