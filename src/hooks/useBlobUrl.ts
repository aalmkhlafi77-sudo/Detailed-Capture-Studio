import { useEffect, useState } from 'react';
import { getBlob } from '../storage/opfs';

export function useBlobUrl(key?: string): string | null {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    let objUrl: string | null = null;
    if (!key) {
      setUrl(null);
      return;
    }
    getBlob(key)
      .then((blob) => {
        if (!active || !blob) return;
        objUrl = URL.createObjectURL(blob);
        setUrl(objUrl);
      })
      .catch(() => {
        if (active) setUrl(null);
      });

    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [key]);

  return url;
}
