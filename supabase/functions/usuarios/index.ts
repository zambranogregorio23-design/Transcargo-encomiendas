// Crea usuarios del personal (con cédula o correo) y de clientes a crédito, y cambia su acceso o contraseña. Solo un administrador activo puede llamarla.
import { createClient } from "npm:@supabase/supabase-js@2";
const cab = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Content-Type": "application/json" };
const INTERNO = "@transcargo-encomiendas.netlify.app"; // correo interno de quien entra con cédula: no recibe mensajes
const aCorreo = (x: unknown) => { const u = String(x ?? "").trim(), doc = u.replace(/[^0-9A-Za-z]/g, "").toLowerCase(); return u.includes("@") ? (u.toLowerCase().endsWith(INTERNO) ? "" : u) : doc.length >= 5 ? doc + INTERNO : ""; };
const r = (error: string | null, mas = {}, status = 200) => new Response(JSON.stringify({ error, ...mas }), { status, headers: cab });
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cab });
  const url = Deno.env.get("SUPABASE_URL")!, op = { auth: { persistSession: false } };
  const yo = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { ...op, global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: rol } = await yo.rpc("mi_rol");
  if (rol !== "admin") return r("Solo el administrador crea usuarios");
  const { accion, id, nombre, correo: usuario, clave, rol: nuevo, oficina_id, cliente_id } = await req.json().catch(() => ({}));
  const srv = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, op);
  if (accion === "clave" || accion === "acceso") {
    if (accion === "clave" && (clave ?? "").length < 8) return r("La contraseña debe tener al menos 8 caracteres");
    // solo personal o clientes de esta empresa; la cuenta del proveedor del sistema solo la cambia él mismo
    const [p, c, v] = await Promise.all(["perfiles:id", "accesos_cliente:user_id", "proveedores:user_id"].map((x) => { const [t, k] = x.split(":"); return srv.from(t).select(k).eq(k, id).maybeSingle(); }));
    if (p.error || c.error || v.error) return r("No se pudo comprobar el usuario");
    const { data: quien } = await yo.auth.getUser((req.headers.get("Authorization") ?? "").replace(/^Bearer /i, ""));
    if ((v.data && quien.user?.id !== id) || (!p.data && !c.data)) return r("No puedes cambiar el acceso de ese usuario");
    if (accion === "acceso") {
      const nuevoCorreo = aCorreo(usuario);
      if (!/^\S+@\S+\.\S+$/.test(nuevoCorreo)) return r("Escribe una cédula o un correo válido");
      const { error } = await srv.auth.admin.updateUserById(id, { email: nuevoCorreo, email_confirm: true });
      return r(error ? (/already|registered|exists/i.test(error.message) ? "Esa cédula o correo ya tiene usuario" : "No se pudo cambiar: " + error.message) : null);
    }
    const { error } = await srv.auth.admin.updateUserById(id, { password: clave });
    return r(error ? "No se pudo cambiar la contraseña: " + error.message : null);
  }
  const correo = aCorreo(usuario);
  if (!nombre || !/^\S+@\S+\.\S+$/.test(correo) || (clave ?? "").length < 8) return r("Completa nombre, cédula o correo, y una contraseña de al menos 8 caracteres");
  if (nuevo === "cliente" ? !oficina_id || !cliente_id : !["admin", "oficina", "bodega", "courier"].includes(nuevo) || (nuevo === "oficina" && !oficina_id)) return r("Elige el rol y la oficina");
  const { data, error } = await srv.auth.admin.createUser({ email: correo, password: clave, email_confirm: true });
  if (error) return r(/already/i.test(error.message) ? "Esa cédula o correo ya tiene usuario" : "No se pudo crear el usuario: " + error.message);
  // el usuario de un cliente nunca recibe perfil de personal
  const p = nuevo === "cliente" ? await srv.from("accesos_cliente").insert({ user_id: data.user.id, cliente_id, oficina_id, nombre }) : await srv.from("perfiles").insert({ id: data.user.id, nombre, rol: nuevo, oficina_id: nuevo === "oficina" ? oficina_id : null });
  if (p.error) { await srv.auth.admin.deleteUser(data.user.id); return r("No se pudo asignar el rol: " + p.error.message); }
  return r(null, { id: data.user.id });
});
