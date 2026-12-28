// Cámara: detector nativo si existe (Android) y ZXing como respaldo (iPhone y otros). También lee una foto del código.
import { cargar } from './ui.js';
const FORMATOS = ['code_128', 'qr_code'];
async function decodificador() {
  if ('BarcodeDetector' in window && (await BarcodeDetector.getSupportedFormats()).includes('code_128')) {
    const d = new BarcodeDetector({ formats: FORMATOS }); return async c => (await d.detect(c))[0]?.rawValue;
  }
  await cargar('zxing'); const Z = window.ZXing, h = new Map([[Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.CODE_128, Z.BarcodeFormat.QR_CODE]], [Z.DecodeHintType.TRY_HARDER, true]]);
  const r = new Z.MultiFormatReader(); r.setHints(h);
  return async c => { try { return r.decode(new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(c)))).getText(); } catch { return null; } };
}
export async function leerFoto(archivo) {
  const leer = await decodificador(), im = await createImageBitmap(archivo);
  for (const max of [1600, 1000, 2400]) {
    const k = Math.min(1, max / Math.max(im.width, im.height)), c = document.createElement('canvas'); c.width = im.width * k; c.height = im.height * k;
    c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); const v = await leer(c); if (v) return v;
  }
  // hoja completa: se busca por franjas, porque el texto alrededor confunde al lector
  const k = Math.min(1, 1600 / im.width), w = Math.round(im.width * k), alto = Math.round(w * .3), H = im.height * k;
  for (let y = 0; y < H; y += alto / 2) { const c = document.createElement('canvas'); c.width = w; c.height = alto; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, alto); x.drawImage(im, 0, -y, w, H); const v = await leer(c); if (v) return v; }
  throw new Error('No se encontró un código en la foto. Acércate más y evita reflejos.');
}
/** Devuelve función para detener. Cada código se avisa una vez cada 3 s. */
export async function abrirCamara(video, alLeer) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Cámara no disponible aquí. Usa la foto o escribe el código.');
  let flujo;
  try { flujo = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } }); }
  catch (e) { throw new Error(e.name === 'NotFoundError' ? 'No se encontró una cámara' : 'La cámara no está permitida aquí. Usa la foto o escribe el código.'); }
  let vivo = true, ultimo = '', en = 0; video.srcObject = flujo; video.playsInline = true;
  const parar = () => { vivo = false; flujo.getTracks().forEach(t => t.stop()); video.srcObject = null; };
  try { await video.play(); const leer = await decodificador(), c = document.createElement('canvas');
    (async () => { while (vivo) {
      if (!video.isConnected) return parar();
      if (video.videoWidth) { c.width = video.videoWidth; c.height = video.videoHeight; c.getContext('2d', { willReadFrequently: true }).drawImage(video, 0, 0);
        const v = await leer(c).catch(() => null); if (v && vivo && (v !== ultimo || Date.now() - en > 3000)) { ultimo = v; en = Date.now(); navigator.vibrate?.(60); alLeer(v); } }
      await new Promise(r => setTimeout(r, 140)); } })();
  } catch (e) { parar(); throw e; }
  return parar;
}
