export const getUser=async()=>{const m=globalThis.__cookie?.match(/prueba=([^;]+)/);return m?{email:decodeURIComponent(m[1])}:null}
export const verifyRequestOrigin=r=>{if(r.headers.get('origin')!==new URL(r.url).origin)throw new Error('origen')}
