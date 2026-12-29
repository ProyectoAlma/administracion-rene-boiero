import { createHash, randomBytes } from "node:crypto";
import type { Config } from "@netlify/functions";
import { getDatabase } from "@netlify/database";
import { getUser, verifyRequestOrigin } from "@netlify/identity";

const COLS = ["contactos", "turnos", "eventos", "inscripciones", "movimientos", "equipo", "pagos", "seguimientos", "ajustes", "diario", "fijos", "anual"];
// Sólo la administración escribe estas colecciones.
const SOLO_ADMIN = ["equipo", "pagos", "ajustes", "fijos", "anual"];
// Y sólo ella lee estas, porque tienen lo que cobra cada persona.
const LEE_ADMIN = ["pagos", "fijos", "anual"];
// Lo que el resto del equipo ve de cada compañero. Lo demás (sueldo, notas) no sale del servidor.
const EQUIPO_PUBLICO = ["nombre", "rol", "unidad", "pais", "whatsapp", "email", "estado"];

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
  return a ? { email, rol: a.rol } : error(403, `El email ${email} todavía no tiene acceso. Pedíselo a la administración.`);
}

async function leerCuerpo(req: Request): Promise<any> {
  const t = await req.text();
  if (t.length > 64_000) throw error(413, "El registro es demasiado largo.");
  let b: any;
  try { b = JSON.parse(t); } catch { throw error(400, "Los datos no llegaron bien."); }
  if (!b || typeof b !== "object" || Array.isArray(b)) throw error(400, "Los datos no llegaron bien.");
  return b;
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

async function atender(req: Request): Promise<Response> {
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
    if (req.method === "GET") return json(await q("SELECT email, rol FROM accesos ORDER BY email"));
    const b = await leerCuerpo(req);
    const email = String(b.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return error(400, "Ese email no es válido.");
    if (req.method === "DELETE") { await q("DELETE FROM accesos WHERE email = $1", [email]); return json({ ok: true }); }
    if (req.method !== "PUT" || !["admin", "equipo"].includes(b.rol)) return error(400, "Elegí un tipo de acceso.");
    await q("INSERT INTO accesos (email, rol, autor) VALUES ($1, $2, $3) ON CONFLICT (email) DO UPDATE SET rol = $2, autor = $3", [email, b.rol, yo.email]);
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

export default async (req: Request) => {
  try {
    return await atender(req);
  } catch (e) {
    if (e instanceof Response) return e;
    console.error("api", (e as Error)?.message);
    return error(503, "El servidor no respondió. Probá de nuevo.");
  }
};

export const config: Config = { path: "/api/*" };
