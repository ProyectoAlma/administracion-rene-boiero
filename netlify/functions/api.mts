import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Config, Context } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import { getDatabase } from "@netlify/database";
import { getUser, verifyRequestOrigin } from "@netlify/identity";

const COLS = ["contactos", "turnos", "eventos", "inscripciones", "movimientos", "equipo", "pagos", "seguimientos", "ajustes", "diario", "fijos", "anual"]; // "documentos" se escribe sólo por /api/archivo
// Sólo la administración escribe estas colecciones.
const SOLO_ADMIN = ["equipo", "pagos", "ajustes", "fijos", "anual"];
// Y sólo ella lee estas, porque tienen lo que cobra cada persona.
const LEE_ADMIN = ["pagos", "fijos", "anual", "documentos"];
// Lo que el resto del equipo ve de cada compañero. Lo demás (sueldo, DNI, notas) no sale del servidor.
const EQUIPO_PUBLICO = ["nombre", "rol", "unidad", "pais", "whatsapp", "email", "estado", "tareas", "horario"];

const json = (cuerpo: unknown, status = 200, extra: Record<string, string> = {}) =>
  Response.json(cuerpo, { status, headers: { "Cache-Control": "private, no-store", ...extra } });
const error = (status: number, texto: string) => json({ error: texto }, status);
const q = async (sql: string, p: unknown[] = []): Promise<any[]> => (await getDatabase().pool.query(sql, p)).rows;

async function quien(): Promise<{ email: string; rol: "admin" | "equipo" } | Response> {
  const u = await getUser();
  if (!u?.email) return error(401, "Iniciá sesión para seguir.");
  // Identity sólo emite sesión con el email confirmado. No activar "autoconfirm" en Netlify: el acceso se decide por email.
  const email = u.email.trim().toLowerCase();
  const fijos = (Netlify.env.get("ADMIN_EMAILS") || "").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean);
  if (fijos.includes(email)) return { email, rol: "admin" };
  const [a] = await q("SELECT rol FROM accesos WHERE email = $1", [email]);
  if (a) return { email, rol: a.rol };
  // La primera vez queda un pedido para que la administración lo autorice.
  const [nueva] = await q("INSERT INTO solicitudes (email) VALUES ($1) ON CONFLICT (email) DO NOTHING RETURNING email", [email]);
  // PREAUTORIZADOS vale una sola vez por email: si después se quita el acceso, no vuelve solo.
  const previos = (Netlify.env.get("PREAUTORIZADOS") || "").toLowerCase().split(",").map((x) => x.trim());
  if (nueva && previos.includes(email)) {
    await q("INSERT INTO accesos (email, rol, autor) VALUES ($1, 'equipo', 'preautorizado') ON CONFLICT (email) DO NOTHING", [email]);
    await q("UPDATE solicitudes SET estado = 'autorizado' WHERE email = $1", [email]);
    return { email, rol: "equipo" };
  }
  const [s] = await q("SELECT estado FROM solicitudes WHERE email = $1", [email]);
  return error(403, s?.estado === "pide"
    ? `Tu email ${email} ya está confirmado y el pedido de acceso le llegó a la administración. Cuando te autoricen, tocá "Probar de nuevo".`
    : `El email ${email} no tiene acceso. Pedíselo a la administración.`);
}

async function leerCuerpo(req: Request): Promise<any> {
  const t = await req.text();
  if (t.length > 64_000) throw error(413, "El registro es demasiado largo.");
  let b: any;
  try { b = JSON.parse(t); } catch { throw error(400, "Los datos no llegaron bien."); }
  if (!b || typeof b !== "object" || Array.isArray(b)) throw error(400, "Los datos no llegaron bien.");
  return b;
}

const TIPOS_DOC = ["DNI o pasaporte", "Currículum", "Constancia de CUIT o CUIL", "Obra social", "Contrato", "Título o certificado", "Otro"];
const MAX_ARCHIVO = 4_000_000;
// El tipo sale del contenido, no de lo que declara el navegador: así nadie sube una página con código.
function tipoReal(b: Uint8Array): { mime: string; ext: string } | null {
  const es = (...x: number[]) => x.every((v, i) => b[i] === v);
  if (es(0x25, 0x50, 0x44, 0x46)) return { mime: "application/pdf", ext: "pdf" };
  if (es(0xff, 0xd8, 0xff)) return { mime: "image/jpeg", ext: "jpg" };
  if (es(0x89, 0x50, 0x4e, 0x47)) return { mime: "image/png", ext: "png" };
  if (es(0x52, 0x49, 0x46, 0x46) && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return { mime: "image/webp", ext: "webp" };
  if (es(0x50, 0x4b, 0x03, 0x04) && new TextDecoder("latin1").decode(b).includes("word/document.xml")) return { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ext: "docx" };
  return null;
}
// Las versiones de prueba usan otro depósito, para no tocar los documentos verdaderos.
const deposito = (ctx?: Context) => getStore({ name: ctx?.deploy?.context === "production" ? "legajos" : "legajos-prueba", consistency: "strong" });

async function archivo(req: Request, id: string | undefined, email: string, ctx?: Context): Promise<Response> {
  if (req.method === "POST" && !id) {
    if (Number(req.headers.get("content-length") || 0) > MAX_ARCHIVO + 50_000) return error(413, "El archivo pesa más de 4 MB.");
    let f: FormData;
    try { f = await req.formData(); } catch { return error(400, "El archivo no llegó bien. Probá de nuevo."); }
    const a = f.get("archivo"), texto = (k: string, n: number) => String(f.get(k) || "").trim().slice(0, n);
    if (!(a instanceof File) || !a.size) return error(400, "Elegí un archivo.");
    if (a.size > MAX_ARCHIVO) return error(413, "El archivo pesa más de 4 MB.");
    const persona = texto("persona", 64), tipo = texto("tipo", 60), vence = texto("vence", 10);
    if (!TIPOS_DOC.includes(tipo)) return error(400, "Elegí qué documento es.");
    if (vence && !/^\d{4}-\d\d-\d\d$/.test(vence)) return error(400, "La fecha de vencimiento no es válida.");
    if (!(await q("SELECT 1 FROM registros WHERE coleccion = 'equipo' AND id = $1", [persona])).length) return error(400, "Esa persona ya no está en el equipo.");
    const datos = await a.arrayBuffer(), t = tipoReal(new Uint8Array(datos));
    if (!t) return error(415, "Se aceptan PDF, Word (.docx) y fotos JPG, PNG o WebP.");
    const nuevo = randomUUID();
    const base = a.name.replace(/\.[^.]*$/, "").replace(/[^\p{L}\p{N} ._-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 80) || "documento";
    await deposito(ctx).set(nuevo, datos);
    const fila = { persona, tipo, nombre: `${base}.${t.ext}`, mime: t.mime, bytes: a.size, vence, notas: texto("notas", 300), subido: new Date().toISOString() };
    try {
      await q("INSERT INTO registros (coleccion, id, datos, autor) VALUES ('documentos', $1, $2, $3)", [nuevo, JSON.stringify(fila), email]);
    } catch (e) { await deposito(ctx).delete(nuevo); throw e; }
    return json({ id: nuevo }, 201);
  }
  if (!id || !/^[0-9a-f-]{36}$/.test(id)) return error(400, "Documento no válido.");
  const [d] = await q("SELECT datos FROM registros WHERE coleccion = 'documentos' AND id = $1", [id]);
  if (!d) return error(404, "Ese documento ya no está.");
  if (req.method === "DELETE") {
    await deposito(ctx).delete(id);
    await q("DELETE FROM registros WHERE coleccion = 'documentos' AND id = $1", [id]);
    return json({ ok: true });
  }
  if (req.method !== "GET") return error(405, "No permitido.");
  const cuerpo = await deposito(ctx).get(id, { type: "arrayBuffer" });
  if (!cuerpo) return error(404, "No se encontró el archivo.");
  const ver = !d.datos.mime.includes("word") && !new URL(req.url).searchParams.has("bajar");
  return new Response(cuerpo, { headers: { "Content-Type": d.datos.mime, "Content-Disposition": `${ver ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(d.datos.nombre)}`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "X-Robots-Tag": "noindex", "Referrer-Policy": "no-referrer" } });
}

const sha = (t: string) => createHash("sha256").update(t).digest("hex");
const COLUMNAS = ["Fecha", "Efectivo", "Transferencia", "Gastos generales", "Pagos del mes", "René", "Fundación", "Velas", "Ingresos", "Egresos", "Resultado", "Saldo banco", "Saldo efectivo", "Saldo Mercado Pago", "Notas"];

// La planilla de Google lee esto con IMPORTDATA. Sólo entrega los totales por día, nunca sueldos ni contactos.
async function planilla(req: Request): Promise<Response> {
  const clave = new URL(req.url).searchParams.get("clave") || "";
  const [ok] = clave.length === 43 ? await q("SELECT 1 FROM enlaces WHERE nombre = 'planilla' AND hash = $1", [sha(clave)]) : [];
  if (req.method !== "GET" || !ok) return error(403, "Enlace no válido.");
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
  const celda = (v: unknown) => {
    if (typeof v === "number") return String(v);
    let t = String(v ?? "").replace(/[\r\n]+/g, " ");
    if (/^[=+@\t-]/.test(t)) t = "'" + t;
    return /[",]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const filas = await q("SELECT id, datos FROM registros WHERE coleccion = 'diario' ORDER BY id");
  const cuerpo = filas.map(({ id, datos: d }) => {
    const entra = n(d.efectivo) + n(d.transferencia);
    const sale = n(d.gastos) + n(d.pagosMes) + n(d.rene) + n(d.fundacion) + n(d.velas);
    return [id, d.efectivo, d.transferencia, d.gastos, d.pagosMes, d.rene, d.fundacion, d.velas, entra, sale, entra - sale, d.banco, d.caja, d.mp, d.notas].map(celda).join(",");
  });
  return new Response([COLUMNAS.join(","), ...cuerpo].join("\n"), { headers: { "Content-Type": "text/csv; charset=utf-8", "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" } });
}

async function atender(req: Request, ctx?: Context): Promise<Response> {
  if (new URL(req.url).pathname === "/api/planilla.csv") return planilla(req);
  if (req.method !== "GET") {
    try { verifyRequestOrigin(req); } catch { return error(403, "Pedido rechazado."); }
  }
  const yo = await quien();
  if (yo instanceof Response) return yo;
  const admin = yo.rol === "admin";
  const [, , ruta, col, id, sobra] = new URL(req.url).pathname.split("/").map(decodeURIComponent);

  if (ruta === "yo" && req.method === "GET") return json(yo);

  if (ruta === "accesos") {
    if (!admin) return error(403, "Sólo la administración maneja los accesos.");
    if (req.method === "GET") return json([
      ...await q("SELECT s.email, 'pide' AS rol FROM solicitudes s WHERE s.estado = 'pide' AND NOT EXISTS (SELECT 1 FROM accesos a WHERE a.email = s.email) ORDER BY s.creado LIMIT 50"),
      ...await q("SELECT email, rol FROM accesos ORDER BY email"),
    ]);
    const b = await leerCuerpo(req);
    const email = String(b.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return error(400, "Ese email no es válido.");
    if (req.method === "DELETE") {
      await q("DELETE FROM accesos WHERE email = $1", [email]);
      await q("INSERT INTO solicitudes (email, estado) VALUES ($1, 'quitado') ON CONFLICT (email) DO UPDATE SET estado = 'quitado'", [email]);
      return json({ ok: true }); }
    if (req.method !== "PUT" || !["admin", "equipo"].includes(b.rol)) return error(400, "Elegí un tipo de acceso.");
    await q("INSERT INTO accesos (email, rol, autor) VALUES ($1, $2, $3) ON CONFLICT (email) DO UPDATE SET rol = $2, autor = $3", [email, b.rol, yo.email]);
    await q("UPDATE solicitudes SET estado = 'autorizado' WHERE email = $1", [email]);
    return json({ ok: true });
  }

  if (ruta === "enlace") {
    if (!admin) return error(403, "Sólo la administración maneja el enlace.");
    if (req.method === "GET") return json({ hay: (await q("SELECT 1 FROM enlaces WHERE nombre = 'planilla'")).length > 0 });
    if (req.method === "DELETE") { await q("DELETE FROM enlaces WHERE nombre = 'planilla'"); return json({ hay: false }); }
    if (req.method !== "PUT") return error(405, "No permitido.");
    const clave = randomBytes(32).toString("base64url");
    await q("INSERT INTO enlaces (nombre, hash, autor) VALUES ('planilla', $1, $2) ON CONFLICT (nombre) DO UPDATE SET hash = $1, autor = $2, creado = now()", [sha(clave), yo.email]);
    return json({ hay: true, clave });
  }

  if (ruta === "comprobante") {
    if (req.method !== "POST" || !/^[\w-]{1,64}$/.test(id || "") || sobra !== undefined) return error(400, "Comprobante no válido.");
    if (col !== "movimientos" && !(col === "pagos" && admin)) return error(403, "No tenés acceso a este comprobante.");
    const [x] = await q("SELECT datos FROM registros WHERE coleccion = $1 AND id = $2", [col, id]);
    if (!x) return error(404, "Ese movimiento ya no está.");
    if (col === "pagos" && x.datos.estado !== "Pagado") return error(400, "El pago todavía figura como pendiente.");
    // Los nombres salen del servidor. Un comprobante emitido no cambia: si se corrige el movimiento, sale otro con número nuevo.
    const [c, i] = col === "pagos" ? ["equipo", x.datos.persona] : ["contactos", x.datos.contacto];
    const [t] = i ? await q("SELECT datos FROM registros WHERE coleccion = $1 AND id = $2", [c, i]) : [];
    const nombre = t ? `${t.datos.nombre || ""} ${t.datos.apellido || ""}`.trim() : x.datos.tercero || "";
    const { tipo, fecha, concepto, monto, moneda, medio, unidad, periodo } = x.datos;
    const foto = JSON.stringify({ clase: col === "pagos" ? "equipo" : tipo === "Gasto" ? "gasto" : "ingreso", nombre, fecha, concepto, monto, moneda, medio, unidad, periodo });
    const [ya] = await q("SELECT nro, datos, emitido, datos = $3::jsonb AS igual FROM comprobantes WHERE coleccion = $1 AND registro = $2 ORDER BY nro DESC LIMIT 1", [col, id, foto]);
    if (ya?.igual) return json({ nro: ya.nro, emitido: ya.emitido, datos: ya.datos });
    const [n] = await q("INSERT INTO comprobantes (coleccion, registro, datos, autor) VALUES ($1, $2, $3, $4) RETURNING nro, emitido, datos", [col, id, foto, yo.email]);
    return json({ ...n, reemplaza: ya?.nro });
  }

  if (ruta === "archivo") {
    if (!admin) return error(403, "Los documentos sólo los ve la administración.");
    return archivo(req, col, yo.email, ctx);
  }

  if (ruta !== "datos") return error(404, "No existe.");

  if (req.method === "GET" && !col) {
    const [m] = await q("SELECT count(*) AS n, coalesce(sum(rev), 0) AS r, coalesce(extract(epoch FROM max(actualizado)), 0) AS t FROM registros");
    const marca = `"${yo.rol}-${m.n}-${m.r}-${m.t}"`;
    if (req.headers.get("x-marca") === marca) return json({ marca, igual: true });
    const filas = await q("SELECT coleccion AS c, id, rev, datos FROM registros" + (admin ? "" : " WHERE coleccion <> ALL($1)"), admin ? [] : [LEE_ADMIN]);
    if (!admin) for (const f of filas) if (f.c === "equipo") f.datos = Object.fromEntries(EQUIPO_PUBLICO.filter((k) => k in f.datos).map((k) => [k, f.datos[k]]));
    return json({ marca, filas });
  }

  if (!COLS.includes(col) || !/^[\w-]{1,64}$/.test(id || "") || sobra !== undefined) return error(400, "Registro no válido.");
  if (!admin && SOLO_ADMIN.includes(col)) return error(403, "Esto sólo lo puede cambiar la administración.");

  if (req.method === "DELETE") {
    await q("DELETE FROM registros WHERE coleccion = $1 AND id = $2", [col, id]);
    return json({ ok: true });
  }
  if (req.method !== "PUT") return error(405, "No permitido.");

  const { datos, rev } = await leerCuerpo(req);
  if (!datos || typeof datos !== "object" || Array.isArray(datos)) return error(400, "Los datos no llegaron bien.");
  if (col === "diario" && (!/^\d{4}-\d\d-\d\d$/.test(id) || datos.fecha !== id)) return error(400, "La fecha del día no es válida.");
  const d = JSON.stringify(datos);
  const [r] = Number.isInteger(rev)
    ? await q("UPDATE registros SET datos = $3, rev = rev + 1, autor = $4, actualizado = now() WHERE coleccion = $1 AND id = $2 AND rev = $5 RETURNING rev", [col, id, d, yo.email, rev])
    : await q("INSERT INTO registros (coleccion, id, datos, autor) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING RETURNING rev", [col, id, d, yo.email]);
  if (r) return json({ rev: r.rev });
  // Un reintento de algo que ya se había guardado no es un conflicto.
  const [ya] = await q("SELECT rev FROM registros WHERE coleccion = $1 AND id = $2 AND datos = $3::jsonb", [col, id, d]);
  return ya ? json({ rev: ya.rev }) : error(409, "Otra persona cambió este registro mientras lo editabas. Cerralo y volvé a abrirlo para ver la última versión.");
}

export default async (req: Request, ctx: Context) => {
  try {
    return await atender(req, ctx);
  } catch (e) {
    if (e instanceof Response) return e;
    console.error("api", (e as Error)?.message);
    return error(503, "El servidor no respondió. Probá de nuevo.");
  }
};

export const config: Config = { path: "/api/*" };
