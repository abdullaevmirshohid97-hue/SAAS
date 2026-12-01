import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

// =============================================================================
// Surat tayyorlash (telefonda): asosiy ≤1600 px JPEG 80%, kichik ≤400 px.
// Natija documentDirectory/outbox/ ga ko'chiriladi — OS kesh papkasini tozalasa
// ham yuborilmagan surat yo'qolmaydi (oflayn navbat).
// =============================================================================

export const OUTBOX_DIR = `${FileSystem.documentDirectory}outbox/`;

export type Shot = { uri: string; width?: number; height?: number };
export type Prepared = { main: string; thumb: string; width: number; height: number };

const MAIN = 1600;
const THUMB = 400;

export async function preparePhoto(shot: Shot): Promise<Prepared> {
  let { width = 0, height = 0 } = shot;
  let src = shot.uri;
  if (!width || !height) {
    const probe = await ImageManipulator.manipulateAsync(src, [], { compress: 1 });
    width = probe.width;
    height = probe.height;
    src = probe.uri;
  }
  const longest = Math.max(width, height);
  const main = await ImageManipulator.manipulateAsync(
    src,
    longest > MAIN ? [{ resize: width >= height ? { width: MAIN } : { height: MAIN } }] : [],
    { compress: 0.8, format: ImageManipulator.SaveFormat.JPEG },
  );
  const thumb = await ImageManipulator.manipulateAsync(
    main.uri,
    [{ resize: main.width >= main.height ? { width: THUMB } : { height: THUMB } }],
    { compress: 0.72, format: ImageManipulator.SaveFormat.JPEG },
  );
  await FileSystem.makeDirectoryAsync(OUTBOX_DIR, { intermediates: true }).catch(() => undefined);
  const id = Crypto.randomUUID();
  const out = { main: `${OUTBOX_DIR}${id}.jpg`, thumb: `${OUTBOX_DIR}${id}_t.jpg` };
  await FileSystem.moveAsync({ from: main.uri, to: out.main });
  await FileSystem.moveAsync({ from: thumb.uri, to: out.thumb });
  return { ...out, width: main.width, height: main.height };
}

export async function pickFromGallery(max = 6): Promise<Shot[]> {
  const r = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ImagePicker.MediaTypeOptions.Images,
    allowsMultipleSelection: max > 1,
    selectionLimit: max,
    quality: 1,
    exif: false,
  });
  if (r.canceled) return [];
  return r.assets.map((a) => ({ uri: a.uri, width: a.width, height: a.height }));
}

export async function readBase64(uri: string): Promise<string> {
  return FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
}

export async function deleteFiles(...uris: Array<string | undefined | null>) {
  for (const u of uris)
    if (u) await FileSystem.deleteAsync(u, { idempotent: true }).catch(() => undefined);
}

// --- Kamera ekrani bilan aloqa (router orqali natija qaytarish) ----------------------
type Waiter = { resolve: (shots: Shot[]) => void; max: number; title: string; hint?: string };
let waiter: Waiter | null = null;

/** Kamera ekranini ochishdan OLDIN chaqiriladi; ekran yopilganda natija keladi. */
export function awaitCameraShots(max: number, title: string, hint?: string): Promise<Shot[]> {
  waiter?.resolve([]);
  return new Promise((resolve) => {
    waiter = { resolve, max, title, hint };
  });
}

export function cameraRequest(): { max: number; title: string; hint?: string } {
  return { max: waiter?.max ?? 6, title: waiter?.title ?? 'Surat', hint: waiter?.hint };
}

export function finishCamera(shots: Shot[]) {
  const w = waiter;
  waiter = null;
  w?.resolve(shots);
}
