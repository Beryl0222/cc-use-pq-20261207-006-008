import {Fault,requireValue} from './value.js';
import {inputs,publishJson} from './io/files.js';
import {table,isAction} from './workspace.js';

function usage(){
  return {
    usage:'node dist/src/cli.js <命令> <输入文件...> [--out 输出文件]',
    commands:Object.keys(table),
    parameters:Object.fromEntries(Object.entries(table).map(([key,row])=>[key,row.args]))
  };
}
async function main(raw:string[]){
  if (!raw.length||(raw.length===1&&['--help','help','-h'].includes(raw[0]))){
    console.log(JSON.stringify(usage()));
    return;
  }
  const [name,...args]=raw;
  requireValue(isAction(name),'cli-command','未知命令。请查看 --help');
  const flag=args.indexOf('--out');
  let output:string|undefined;
  if (flag>=0){
    requireValue(flag===args.length-2,'cli-path','请在所有输入后给出一个输出路径');
    output=args.pop();
    args.pop();
  }
  requireValue(args.length===table[name].args.length&&args.every(a=>a&&!a.startsWith('-'))&&
    (output===undefined||Boolean(output)&&!output.startsWith('-')),
    'cli-arguments','参数为：'+table[name].args.join('、'));
  const data=await inputs(args);
  const value=table[name].use(data);
  if (output!==undefined){
    let state:unknown=value;
    let extra:Record<string,unknown>={};
    if (name==='receive'){
      const bundle=value as ReturnType<typeof table.receive.use>;
      state=bundle.desk;
      extra={reviewed:bundle.receipt};
    } else if (name==='correct'){
      const bundle=value as ReturnType<typeof table.correct.use>;
      state=bundle.ledger;
      extra={report:bundle.report};
    }
    const receipt=await publishJson(output,state);
    console.log(JSON.stringify({...receipt,...extra}));
  } else {
    console.log(JSON.stringify(value,null,2));
  }
}
main(process.argv.slice(2)).catch((e:unknown)=>{
  process.stderr.write(JSON.stringify({error:e instanceof Fault?e.code:'runtime',
    message:e instanceof Error?e.message:String(e)})+'\n');
  process.exitCode=e instanceof Fault?2:1;
});
