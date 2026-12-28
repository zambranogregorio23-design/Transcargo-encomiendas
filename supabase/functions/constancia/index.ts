// Constancia de entrega para el cliente, sin cuenta. No exige sesión: la propia función valida la cédula, RUC o
// teléfono de quien envía o recibe, limita los intentos y entrega enlaces de fotos que vencen en 10 minutos.
import { createClient } from "npm:@supabase/supabase-js@2";
const cab = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Content-Type": "application/json", "Cache-Control": "no-store" };
const r = (x: unknown) => new Response(JSON.stringify(x), { headers: cab });
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cab });
  const { codigo, dato } = await req.json().catch(() => ({}));
  if (typeof codigo !== "string" || typeof dato !== "string" || codigo.length > 60 || dato.length > 30) return r({ error: "Escribe tu cédula, RUC o teléfono" });
  const srv = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data, error } = await srv.rpc("constancia_entrega", { p_codigo: codigo, p_dato: dato });
  if (error || !data) return r({ error: "No se pudo consultar. Intenta de nuevo." });
  if (data.error) return r({ error: data.error });
  const fotos = data.fotos ?? [];
  const { data: urls } = await srv.storage.from("entregas").createSignedUrls(fotos.map((f: { ruta: string }) => f.ruta), 600);
  return r({ recibio: data.recibio, relacion: data.relacion, en: data.en, fotos: fotos.map((f: { tipo: string }, i: number) => ({ tipo: f.tipo, url: urls?.[i]?.signedUrl })) });
});
