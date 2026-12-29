// Reemplazo de @netlify/identity sólo para la prueba local: la sesión es una cookie con el email.
const g=()=>document.cookie.match(/(?:^|; )prueba=([^;]+)/)?.[1];const s=e=>{document.cookie='prueba='+encodeURIComponent(e)+'; path=/'};
export const login=async(e,p)=>{if(p!=='clave-de-prueba')throw{status:400,message:'invalid_grant'};s(e);return{email:e}}
export const logout=async()=>{document.cookie='prueba=; max-age=0; path=/'}
export const signup=async e=>({email:e});export const getUser=async()=>g()?{email:decodeURIComponent(g())}:null
export const handleAuthCallback=async()=>null;export const acceptInvite=async()=>{};export const updateUser=async()=>{};export const requestPasswordRecovery=async()=>{};export const refreshSession=async()=>null
