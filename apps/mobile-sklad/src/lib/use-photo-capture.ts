import * as ImageManipulator from 'expo-image-manipulator';
import { router } from 'expo-router';
import { useState } from 'react';

import { whiteBackground } from '../../modules/clary-bg';
import { useToast } from '../ui/toast';
import {
  awaitCameraShots,
  deleteFiles,
  pickFromGallery,
  preparePhoto,
  type Prepared,
  type Shot,
} from './photos';

/** Fon ajratish uchun kirish o'lchami (tez va xotira kam; natija ham shu). */
const SEGMENT_SIDE = 1280;

/**
 * Mahsulot surati: predmet ajratilib OQ FONGA qo'yiladi va markazlanadi
 * (uyda, stol ustida olingan bo'lsa ham katalogdagidek). Ajratib bo'lmasa —
 * asl surat (sababi xabar qilinadi).
 */
async function toWhiteBackground(
  shot: Shot,
): Promise<{ shot: Shot; note: string | null; temp: string | null }> {
  // EXIF burilishini "pishirib" va kichraytirib olamiz (BitmapFactory EXIF'ni bilmaydi).
  const w = shot.width ?? 0;
  const h = shot.height ?? 0;
  const resize =
    Math.max(w, h) > SEGMENT_SIDE || !w || !h
      ? [{ resize: w >= h ? { width: SEGMENT_SIDE } : { height: SEGMENT_SIDE } }]
      : [];
  const norm = await ImageManipulator.manipulateAsync(shot.uri, resize, {
    compress: 0.95,
    format: ImageManipulator.SaveFormat.JPEG,
  });
  const { result, error } = await whiteBackground(norm.uri, SEGMENT_SIDE);
  if (result) {
    await deleteFiles(norm.uri);
    return {
      shot: { uri: result.uri, width: result.width, height: result.height },
      note: null,
      temp: result.uri,
    };
  }
  const note =
    error === 'downloading'
      ? 'Oq fon moduli yuklanmoqda (Google Play) — bir daqiqadan keyin qayta urinib ko‘ring'
      : error === 'unavailable'
        ? null
        : 'Tovar fondan ajratilmadi — asl surat saqlandi (tovarni yaqinroq, tekis joyda oling)';
  return { shot: { uri: norm.uri, width: norm.width, height: norm.height }, note, temp: norm.uri };
}

/**
 * Kamera/galereyadan surat olish → (mahsulot bo'lsa oq fon) → kichraytirish
 * (telefonda) → tayyor fayllar. Natija odatda yuborish navbatiga qo'yiladi.
 */
export function usePhotoCapture() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const process = async (shots: Shot[], whiteBg: boolean): Promise<Prepared[]> => {
    if (!shots.length) return [];
    setBusy(true);
    try {
      const out: Prepared[] = [];
      let note: string | null = null;
      for (const s of shots) {
        if (whiteBg) {
          const r = await toWhiteBackground(s);
          note = note ?? r.note;
          out.push(await preparePhoto(r.shot));
          if (r.temp) await deleteFiles(r.temp);
        } else {
          out.push(await preparePhoto(s));
        }
      }
      if (note) toast.show(note, 'warning');
      return out;
    } finally {
      setBusy(false);
    }
  };

  return {
    busy,
    /** opts.whiteBg — mahsulot surati: fon oq, tovar markazda. */
    fromCamera: async (max: number, title: string, opts: { whiteBg?: boolean } = {}) => {
      const wait = awaitCameraShots(
        max,
        title,
        opts.whiteBg ? 'Tovarni kadr markaziga qo‘ying — fon avtomatik oq bo‘ladi' : undefined,
      );
      router.push('/camera');
      return process(await wait, !!opts.whiteBg);
    },
    fromGallery: async (max: number, opts: { whiteBg?: boolean } = {}) =>
      process(await pickFromGallery(max), !!opts.whiteBg),
  };
}
