import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

// Mahsulot surati oq fonda — telefonning o'zida (Android, ML Kit). Native modul
// bo'lmasa (iOS/eski build) — null: ilova asl suratni ishlatadi.

type Result = { uri: string; width: number; height: number; coverage: number } | null;
type Native = { whiteBackground(uri: string, maxSide: number): Promise<Result> };

const native = Platform.OS === 'android' ? requireOptionalNativeModule<Native>('ClaryBg') : null;

export const bgRemovalAvailable = !!native;

export type WhiteBgError = 'downloading' | 'unavailable' | 'failed';

/**
 * Predmetni fondan ajratib, oq kvadrat kadrga markazlab joylaydi.
 * Natija null — ajratish ishonchsiz (asl surat qoladi). Xato kodi: 'downloading' —
 * model Google Play'dan yuklanmoqda, 'unavailable' — Play xizmatlari yo'q.
 */
export async function whiteBackground(
  uri: string,
  maxSide = 1280,
): Promise<{ result: Result; error: WhiteBgError | null }> {
  if (!native) return { result: null, error: 'unavailable' };
  try {
    return { result: await native.whiteBackground(uri, maxSide), error: null };
  } catch (e) {
    const code = (e as { code?: string }).code ?? '';
    return {
      result: null,
      error:
        code === 'E_MODEL_DOWNLOADING'
          ? 'downloading'
          : code === 'E_GMS'
            ? 'unavailable'
            : 'failed',
    };
  }
}
