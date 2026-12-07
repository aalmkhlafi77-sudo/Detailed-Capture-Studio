import { useEffect, useState } from 'react';
import { getBlob } from '../storage/opfs';

/**
 * Loads an Object URL for a stored OPFS/IndexedDB blob key.
 * - Immediately clears any prior URL when the key changes or becomes empty so
 *   stale thumbnails/images from another project or frame never linger.
 * - Resets URL to null if the blob is missing or loading fails.
 * - Revokes every created Object URL safely on key change or unmount.
 */
export function useBlobUrl(key?: string): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let objUrl: string | null = null;
    setUrl(null);

    if (!key) {
      return;
    }

    getBlob(key)
      .then((blob) => {
        if (!active) return;
        if (!blob) {
          setUrl(null);
          return;
        }
        objUrl = URL.createObjectURL(blob);
        setUrl(objUrl);
      })
      .catch(() => {
        if (active) setUrl(null);
      });

    return () => {
      active = false;
      if (objUrl) {
        URL.revokeObjectURL(objUrl);
        objUrl = null;
      }
    };
  }, [key]);

  return url;
}
