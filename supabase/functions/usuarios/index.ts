// Crea usuarios del personal y de clientes a crédito. Solo un administrador activo puede llamarla.
import { createClient } from "npm:@supabase/supabase-js@2";
const cab = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Content-Type": "application/json" };
const r = (error: string | null, status = 200) => new Response(JSON.stringify({ error }), { status, headers: cab });
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cab });
  const url = Deno.env.get("SUPABASE_URL")!, op = { auth: { persistSession: false } };
  const yo = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { ...op, global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } } });
  const { data: rol } = await yo.rpc("mi_rol");
  if (rol !== "admin") return r("Solo el administrador crea usuarios");
  const { nombre, correo, clave, rol: nuevo, oficina_id, cliente_id } = await req.json().catch(() => ({}));
  if (!nombre || !/^\S+@\S+\.\S+$/.test(correo ?? "") || (clave ?? "").length < 8) return r("Completa nombre, correo y una contraseña de al menos 8 caracteres");
  if (nuevo === "cliente" ? !oficina_id || !cliente_id : !["admin", "oficina", "bodega", "courier"].includes(nuevo) || (nuevo === "oficina" && !oficina_id)) return r("Elige el rol y la oficina");
  const srv = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, op);
  const { data, error } = await srv.auth.admin.createUser({ email: correo, password: clave, email_confirm: true });
  if (error) return r(/already/i.test(error.message) ? "Ese correo ya tiene usuario" : "No se pudo crear el usuario: " + error.message);
  // el usuario de un cliente nunca recibe perfil de personal
  const p = nuevo === "cliente" ? await srv.from("accesos_cliente").insert({ user_id: data.user.id, cliente_id, oficina_id, nombre }) : await srv.from("perfiles").insert({ id: data.user.id, nombre, rol: nuevo, oficina_id: nuevo === "oficina" ? oficina_id : null });
  if (p.error) { await srv.auth.admin.deleteUser(data.user.id); return r("No se pudo asignar el rol: " + p.error.message); }
  return r(null);
});
