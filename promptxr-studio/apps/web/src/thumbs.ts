import { useEffect, useState } from 'react';
import type { Asset, Experience } from '@promptxr/schema';
import { renderAsset, renderThumbnail } from '@promptxr/scene';
import { put } from './api.ts';
import { loader } from './loader.ts';

const pictures = new Map<string, Promise<string>>();
function usePicture(key: string | null, make: () => Promise<string>): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!key) return;
    let live = true;
    let p = pictures.get(key);
    if (!p) { p = make(); p.catch(() => pictures.delete(key)); pictures.set(key, p); }
    p.then((u) => { if (live) setUrl(u); }, () => {});
    return () => { live = false; };
  }, [key]);
  return url;
}
export const useAssetPicture = (a: Asset): string | null => usePicture(a.kind === 'audio' ? null : a.uri, async () => (a.kind === 'image' ? loader.url(a) : URL.createObjectURL(await renderAsset(a, loader))));
export const useScenePicture = (key: string, doc: Experience | null): string | null => usePicture(doc ? key : null, async () => URL.createObjectURL(await renderThumbnail(doc!, loader)));
export const storeThumbnail = async (id: string, doc: Experience): Promise<void> => { await put(`/projects/${id}/thumbnail`, await renderThumbnail(doc, loader)); };
