// Ingreso con usuario y conexión con /api. Expone lo que app.html espera en window.claude.use().
import { login, logout, signup, getUser, handleAuthCallback, acceptInvite, updateUser, requestPasswordRecovery, refreshSession } from '@netlify/identity'

const $ = (i) => document.getElementById(i)
const cache = {}, oyentes = {}, avisos = []
let marca = '', yo = null, entrar
const adentro = new Promise((r) => (entrar = r))

// La sesión vence cada hora y la cookie puede faltar al volver. getUser() borraría la sesión en ese caso,
// así que primero se repone la cookie con lo guardado en este navegador y se renueva si hace falta.
let renovando = null
const renovar = () => (renovando ??= (async () => {
  let repuesta = false
  try {
    const t = JSON.parse(localStorage.getItem('gotrue.user'))?.token
    if (t?.access_token && !/(?:^|; )nf_jwt=/.test(document.cookie)) {
      document.cookie = `nf_jwt=${encodeURIComponent(t.access_token)}; path=/; secure; samesite=lax`
      if (t.refresh_token) document.cookie = `nf_refresh=${encodeURIComponent(t.refresh_token)}; path=/; secure; samesite=lax`
      repuesta = true
    }
    return !!(await refreshSession()) || repuesta
  } catch { return false }
})().finally(() => (renovando = null)))

async function api(ruta, op = {}, otra = true) {
  let r
  try {
    r = await fetch('/api/' + ruta, { ...op, headers: { ...(op.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...op.headers }, credentials: 'same-origin', cache: 'no-store' })
  } catch { throw { code: 'unavailable', texto: 'No hay conexión. Lo que escribiste sigue acá: probá de nuevo.' } }
  const b = await r.json().catch(() => ({}))
  if (r.ok) return b
  if (r.status === 401 && yo && otra && (await renovar())) return api(ruta, op, false)
  if (r.status === 401 && yo) pantalla('entrar', 'Tu sesión venció. Entrá de nuevo para seguir donde estabas.')
  if (r.status === 413 && !b.error) b.error = 'El archivo es demasiado pesado.'
  throw { code: { 401: 'sesion', 403: 'permiso', 409: 'conflicto' }[r.status] || 'unavailable', status: r.status, texto: b.error }
}
const emitir = (c) => (oyentes[c] || []).forEach((f) => f({ docs: Object.entries(cache[c] || {}).map(([id, x]) => ({ id, exists: true, data: () => ({ ...x.d, _r: x.r }) })), metadata: { fromCache: false } }))
let cargando = null
const cargar = () => (cargando ??= (async () => {
  const b = await api('datos', { headers: { 'X-Marca': marca } })
  if (b.igual) return
  marca = b.marca
  for (const c in cache) delete cache[c]
  for (const f of b.filas) (cache[f.c] ??= {})[f.id] = { d: f.datos, r: f.rev }
  Object.keys(oyentes).forEach(emitir)
})().finally(() => (cargando = null)))
let escribiendo = 0
const sincronizar = async () => {
  if (!yo || document.hidden || escribiendo || $('acceso').open) return
  try { await cargar(); avisos.forEach((f) => f(true)) } catch (e) { if (e.code !== 'sesion') avisos.forEach((f) => f(false, e)) }
}
const escribir = async (f) => { escribiendo++; try { if (cargando) await cargando.catch(() => {}); return await f() } finally { escribiendo-- } }

const db = {
  collection: (c) => ({ onSnapshot(f) { (oyentes[c] ??= []).push(f); emitir(c); return () => {} } }),
  doc(p) {
    const [c, id] = p.split('/')
    return {
      set: (v) => escribir(async () => {
        const { _r, ...d } = v
        const b = await api(`datos/${c}/${encodeURIComponent(id)}`, { method: 'PUT', body: JSON.stringify({ datos: d, rev: _r ?? cache[c]?.[id]?.r ?? null }) })
        ;(cache[c] ??= {})[id] = { d, r: b.rev }; marca = ''; emitir(c)
      }),
      delete: () => escribir(async () => {
        await api(`datos/${c}/${encodeURIComponent(id)}`, { method: 'DELETE' })
        delete cache[c]?.[id]; marca = ''; emitir(c)
      }),
    }
  },
}
const cosas = {
  db: async () => { await adentro; await cargar(); setInterval(sincronizar, 60000); addEventListener('focus', sincronizar); document.addEventListener('visibilitychange', sincronizar); return db },
  downloads: async () => ({ async save({ filename, data }) { const a = document.createElement('a'), u = URL.createObjectURL(new Blob([data], { type: 'text/csv;charset=utf-8' })); a.href = u; a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(u), 5000) } }),
  user: async () => ({ can: async () => true }),
  cuenta: async () => {
    await adentro
    const refrescar = async () => { marca = ''; if (cargando) await cargando.catch(() => {}); marca = ''; await cargar() }
    return { ...yo, comprobante: (c, id) => api(`comprobante/${c}/${encodeURIComponent(id)}`, { method: 'POST', body: '{}' }), subir: async (f) => { await api('archivo', { method: 'POST', body: f }); await refrescar() }, borrarArchivo: async (id) => { await api('archivo/' + id, { method: 'DELETE' }); await refrescar() }, aviso: (f) => avisos.push(f), cambiarClave: (f) => { avisoClave = f; pantalla('cambiar') }, salir: async () => { yo = null; await logout().catch(() => {}); location.replace('/') }, accesos: () => api('accesos'), darAcceso: (email, rol) => api('accesos', { method: 'PUT', body: JSON.stringify({ email, rol }) }), enlace: (m) => api('enlace', { method: m }), quitarAcceso: (email) => api('accesos', { method: 'DELETE', body: JSON.stringify({ email }) }) }
  },
}
window.claude = { use: async (n) => (cosas[n] ? cosas[n]() : null) }

/* ---------- pantalla de ingreso ---------- */
const P = {
  entrar: ['Entrar', 'Entrar', ['email', 'clave'], [['crear', 'Es mi primera vez'], ['olvido', 'Olvidé mi contraseña']]],
  crear: ['Crear mi acceso', 'Crear acceso', ['email', 'nueva'], [['entrar', 'Ya tengo acceso']], 'Te llega un correo para confirmarlo y después la administración te autoriza.'],
  olvido: ['Recuperar la contraseña', 'Mandarme el correo', ['email'], [['entrar', 'Volver']]],
  clave: ['Elegí tu contraseña', 'Guardar y entrar', ['nueva'], []],
  cambiar: ['Cambiar mi contraseña', 'Guardar', ['nueva'], [['cerrar', 'Cancelar']]],
  sin: ['Sin acceso', 'Probar de nuevo', [], [['salir', 'Entrar con otro email']]],
}
let avisoClave = null, modo = 'entrar', invitacion = null
function pantalla(m, texto = '') {
  modo = m
  const [t, boton, campos, enlaces, ayuda] = P[m], mail = $('a-email')?.value || ''
  $('acceso-c').innerHTML = `<h1>${t}</h1>${ayuda ? `<p class="mut">${ayuda}</p>` : ''}
${campos.includes('email') ? '<label>Email<input id="a-email" type="email" autocomplete="username" required></label>' : ''}
${campos.includes('clave') ? '<label>Contraseña<input id="a-clave" type="password" autocomplete="current-password" required></label>' : ''}
${campos.includes('nueva') ? '<label>Contraseña nueva, de 10 caracteres o más<input id="a-clave" type="password" autocomplete="new-password" minlength="10" required></label>' : ''}
${campos.includes('clave') || campos.includes('nueva') ? '<label class="ver"><input id="a-ver" type="checkbox"> Mostrar contraseña</label>' : ''}
<p id="a-msg" role="status"></p><button class="pri" id="a-ok">${boton}</button><div class="row">${enlaces.map(([k, x]) => `<button type="button" class="lk" data-m="${k}">${x}</button>`).join('')}</div>`
  if ($('a-email')) $('a-email').value = mail
  $('a-msg').textContent = texto
  if (!$('acceso').open) $('acceso').showModal()
}
const claro = (e) => {
  const t = String(e?.texto || e?.message || ''), s = e?.status
  if (e?.texto) return e.texto
  if (s === 429 || /rate limit/i.test(t)) return 'Ya se mandó un correo hace poco. Revisá tu bandeja y el spam, y esperá 15 minutos antes de pedir otro.'
  if (/not confirmed/i.test(t)) return 'Falta confirmar tu email. Abrí el enlace del correo que te llegó (viene en inglés, mirá también en spam). Si no lo encontrás, tocá "Olvidé mi contraseña".'
  if (/already|registered/i.test(t)) return 'Ese email ya tiene un acceso creado. Entrá o recuperá la contraseña.'
  if (modo === 'entrar' && /no user found|password invalid|invalid_grant|invalid email or password/i.test(t)) return 'El email o la contraseña no coinciden. Tocá "Mostrar contraseña" para revisarla, o "Olvidé mi contraseña" para elegir otra.'
  if (modo === 'cambiar') return s === 401 ? 'Tu sesión venció. Salí, volvé a entrar y probá de nuevo.' : 'No se pudo cambiar. Usá una distinta a la actual y probá de nuevo.'
  if (modo === 'entrar') return `No se pudo iniciar la sesión${s ? ` (código ${s})` : ''}. Probá de nuevo en un momento.`
  if (modo === 'crear') {
    if (/password/i.test(t)) return 'Esa contraseña no se aceptó. Probá con otra más larga, con letras y números.'
    if (/email|address/i.test(t)) return 'Revisá el email: parece que tiene un error.'
    return `No se pudo crear el acceso${s ? ` (código ${s})` : ''}. Probá de nuevo en un momento.`
  }
  if (/invalid|expired|not found/i.test(t) || s === 400 || s === 401) return 'El enlace venció o ya se usó. Pedí uno nuevo.'
  if (s === 404) return 'El ingreso con usuario todavía no está activado en Netlify.'
  return 'No se pudo completar. Probá de nuevo en un momento.'
}
async function ingresar() {
  const antes = yo?.email, r = await api('yo')
  if (antes && antes !== r.email) return location.reload()
  yo = r; $('acceso').close(); entrar(); if (antes) sincronizar()
}
$('acceso').addEventListener('cancel', (e) => { if (modo !== 'cambiar') e.preventDefault() })
$('acceso').addEventListener('click', async (e) => {
  const m = e.target.closest('[data-m]')?.dataset.m
  if (m === 'cerrar') return $('acceso').close()
  if (m === 'salir') { await logout().catch(() => {}); pantalla('entrar') } else if (m) pantalla(m)
})
$('acceso-c').addEventListener('change', (e) => { if (e.target.id === 'a-ver') $('a-clave').type = e.target.checked ? 'text' : 'password' })
$('acceso-c').addEventListener('submit', async (e) => {
  e.preventDefault()
  const mail = $('a-email')?.value.trim().toLowerCase(), clave = $('a-clave')?.value, b = $('a-ok')
  b.disabled = true; $('a-msg').textContent = ''
  try {
    if (modo === 'olvido') { await requestPasswordRecovery(mail); return pantalla('entrar', 'Si ese email tiene acceso, te llega un correo para elegir otra contraseña.') }
    if (modo === 'crear') { const u = await signup(mail, clave); if (!u.confirmedAt) return pantalla('entrar', `Falta un paso: te mandamos un correo a ${mail}. Abrí el enlace que trae para confirmar tu email y después entrá acá. Llega en inglés; si no lo ves, mirá en spam.`) }
    if (modo === 'entrar') await login(mail, clave)
    if (modo === 'cambiar') { await renovar(); await updateUser({ password: clave }); $('acceso').close(); return avisoClave?.() }
    if (modo === 'clave') { if (invitacion) { await acceptInvite(invitacion, clave); invitacion = null } else await updateUser({ password: clave }) }
    await ingresar()
  } catch (x) {
    if (x?.code === 'permiso') pantalla('sin', x.texto)
    else { $('a-msg').textContent = claro(x); b.disabled = false }
  }
})
;(async () => {
  try {
    const r = await handleAuthCallback()
    if (r?.type === 'invite') { invitacion = r.token; return pantalla('clave') }
    if (r?.type === 'recovery') return pantalla('clave')
  } catch { return pantalla('entrar', 'Ese enlace venció o ya se usó. Si ya confirmaste tu email, entrá con tu contraseña. Si no, tocá "Olvidé mi contraseña".') }
  await renovar()
  if (!(await getUser())) return pantalla('entrar')
  try { await ingresar() } catch (x) { x?.code === 'permiso' ? pantalla('sin', x.texto) : pantalla('entrar', x?.code === 'sesion' ? '' : claro(x)) }
})()
