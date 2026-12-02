import {resolve as baseResolve,load} from './admin-events-loader.mjs';
export {load};
export async function resolve(specifier,context,nextResolve){
 if(specifier==='@/lib/admin-auth')return {url:'data:text/javascript,'+encodeURIComponent('export async function requireAdminMutation(request){return request?.headers?.get("x-v4-test-deny")==="true"?{response:new Response(null,{status:401})}:{user:{email:"v4-ci@example.test"}};} export async function getAdminApiUser(){return {email:"v4-ci@example.test"};} export function unauthorizedAdminResponse(){return new Response(null,{status:401});}'),shortCircuit:true};
 if((specifier==='@/lib/notion-profile-v4-runtime'||specifier==='./notion-profile-v4-runtime'))return {url:'data:text/javascript,'+encodeURIComponent('export function runtime(){return globalThis.__V4_TEST_RUNTIME__;}'),shortCircuit:true};
 return baseResolve(specifier,context,nextResolve);
}
