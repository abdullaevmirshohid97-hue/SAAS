import { router } from 'expo-router';
import { useState } from 'react';

import {
  awaitCameraShots,
  pickFromGallery,
  preparePhoto,
  type Prepared,
  type Shot,
} from './photos';

/**
 * Kamera/galereyadan surat olish → kichraytirish (telefonda) → tayyor fayllar.
 * Natija chaqiruvchiga: odatda yuborish navbatiga qo'yiladi (oflayn ham ishlaydi).
 */
export function usePhotoCapture() {
  const [busy, setBusy] = useState(false);

  const process = async (shots: Shot[]): Promise<Prepared[]> => {
    if (!shots.length) return [];
    setBusy(true);
    try {
      const out: Prepared[] = [];
      for (const s of shots) out.push(await preparePhoto(s));
      return out;
    } finally {
      setBusy(false);
    }
  };

  return {
    busy,
    fromCamera: async (max: number, title: string) => {
      const wait = awaitCameraShots(max, title);
      router.push('/camera');
      return process(await wait);
    },
    fromGallery: async (max: number) => process(await pickFromGallery(max)),
  };
}
