// Depósito en memoria, sólo para la prueba local.
const m=(globalThis.__blobs??=new Map());export const getStore=()=>({set:async(k,v)=>void m.set(k,v),get:async k=>m.get(k)??null,delete:async k=>void m.delete(k)})
