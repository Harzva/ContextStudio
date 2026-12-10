import {Studio} from 'contextstudio';
export function createPlugin({apiVersion='1.0.0'}={}){
  if(!/^1\.\d+\.\d+(?:[-+].+)?$/.test(apiVersion))throw Error('Unsupported host API');
  const studio=new Studio();let closed=false;
  return {
    async invoke(method,input={},context={}){
      if(closed)throw Error('Plugin closed');context.signal?.throwIfAborted();
      let value;
      if(method==='report')value=await studio.report();
      else if(method==='search')value=await studio.query(input.query,{includeText:false});
      else if(method==='pack')value=await studio.pack(input.query,{includeText:false,maxBytes:16000});
      else throw Error('Unknown method');
      context.signal?.throwIfAborted();return value;
    },
    async health(){return {ok:!closed,id:'contextstudio',version:'0.1.0',apiVersion};},
    async close(){closed=true;}
  };
}
