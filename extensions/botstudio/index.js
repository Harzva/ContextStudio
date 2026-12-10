// Source candidate only. The current generic plugin runner does not inject a live scope authority.
// Fail closed instead of opening the user's default Studio database or accepting scope in model arguments.
export function createPlugin({apiVersion='1.0.0',contextProvider}={}){
 if(!/^1\.\d+\.\d+(?:[-+].+)?$/.test(apiVersion))throw Error('Unsupported host API');
 let closed=false;
 return {
  async invoke(method,input={},context={}){
   if(closed)throw Error('Plugin closed');
   if(!contextProvider||typeof contextProvider.invoke!=='function')throw Error('ContextStudio needs a trusted, workspace-scoped host provider');
   if(!['report','search','pack','graph','read'].includes(method))throw Error('Unknown method');
   const args={...input,includeText:false};
   return contextProvider.invoke(method,args,context);
  },
  async health(){return {ok:!closed&&!!contextProvider,id:'contextstudio',version:'0.2.0',apiVersion,reason:contextProvider?null:'host-scope-binding-required'};},
  async close(){closed=true;}
 };
}
