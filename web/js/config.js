// Marca y conexión. La clave es la pública: los permisos los aplica la base de datos.
export const CONFIG = {
  marca: 'Transcargo S.A.',
  giro: 'Compañía de Transporte Pesado',
  lema: 'Servicio de encomiendas a nivel nacional',
  frase: 'Estamos donde usted nos necesita',
  whatsapp: [['096 8640 810', '593968640810'], ['099 7136 237', '593997136237']],
  ACTUALIZAR: 'https://transcargo-encomiendas.netlify.app/app/',   // de aquí descarga el APK las versiones nuevas
  SUPABASE_URL: 'https://enfrsxdweoikatgrvdlc.supabase.co',   // vacío = modo demostración
  SUPABASE_KEY: 'sb_publishable_scYkWC7KWSX7iW2vaCMGSw_tGFpEAO7',
};
export const DEMO = !CONFIG.SUPABASE_URL;
