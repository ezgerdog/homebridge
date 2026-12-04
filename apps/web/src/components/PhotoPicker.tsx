'use client';

import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { useRouter } from '@/i18n/navigation';

const MAX_BYTES = 6 * 1024 * 1024;
const ACCEPT = 'image/jpeg,image/png,image/webp';

/**
 * Downscales large camera photos in the browser before upload (phones produce 5–10 MB files).
 * The API re-encodes again, so this is only about speed, not security.
 */
async function shrink(file: File): Promise<Blob> {
  if (file.size < 1_500_000) return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.88));
    return blob ?? file;
  } catch {
    return file;
  }
}

export function PhotoPicker({
  initialUrl,
  name,
  onChange,
}: {
  initialUrl: string | null;
  name: string;
  onChange?: (url: string | null) => void;
}) {
  const t = useTranslations('photo');
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState(initialUrl);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string }>();

  const update = (next: string | null) => {
    setUrl(next);
    onChange?.(next);
    router.refresh(); // the header avatar reads the photo too
  };

  async function upload(file: File) {
    setMessage(undefined);
    if (!ACCEPT.split(',').includes(file.type)) {
      setMessage({ kind: 'error', text: t('unsupported') });
      return;
    }
    setBusy(true);
    const body = await shrink(file);
    if (body.size > MAX_BYTES) {
      setBusy(false);
      setMessage({ kind: 'error', text: t('tooLarge') });
      return;
    }
    const res = await fetch('/api/v1/profiles/me/photo', {
      method: 'PUT',
      headers: { 'Content-Type': body.type || file.type },
      body,
      credentials: 'same-origin',
    }).catch(() => undefined);
    setBusy(false);
    if (!res?.ok) {
      const code = res
        ? ((await res.json().catch(() => ({}))) as { code?: string }).code
        : undefined;
      setMessage({
        kind: 'error',
        text:
          code === 'PAYLOAD_TOO_LARGE'
            ? t('tooLarge')
            : code === 'UNSUPPORTED_IMAGE'
              ? t('unsupported')
              : t('failed'),
      });
      return;
    }
    update(`/api/v1/profiles/me/photo?v=${Date.now().toString(36)}`);
    setMessage({ kind: 'ok', text: t('saved') });
  }

  async function remove() {
    setBusy(true);
    const res = await fetch('/api/v1/profiles/me/photo', {
      method: 'DELETE',
      credentials: 'same-origin',
    }).catch(() => undefined);
    setBusy(false);
    if (res?.ok) {
      update(null);
      setMessage({ kind: 'ok', text: t('removed') });
    } else setMessage({ kind: 'error', text: t('failed') });
  }

  return (
    <div
      className="photo-picker"
      role="group"
      aria-labelledby="photo-label"
      aria-describedby="photo-hint"
    >
      <div className="photo-preview">
        {url ? (
          <img src={url} alt={t('alt')} width={96} height={96} />
        ) : (
          <span aria-hidden="true">{name.trim().charAt(0).toLocaleUpperCase() || '?'}</span>
        )}
      </div>
      <div className="photo-body">
        <p className="photo-label" id="photo-label">
          {t('label')}
        </p>
        <p className="hint" id="photo-hint">
          {t('hint')}
        </p>
        <div className="row-wrap">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={busy}
            onClick={() => input.current?.click()}
          >
            {busy ? t('uploading') : url ? t('change') : t('upload')}
          </button>
          {url && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={busy}
              onClick={() => void remove()}
            >
              {t('remove')}
            </button>
          )}
        </div>
        <input
          ref={input}
          type="file"
          accept={ACCEPT}
          className="visually-hidden"
          tabIndex={-1}
          aria-hidden="true"
          data-testid="photo-input"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void upload(file);
          }}
        />
        <p
          className={message?.kind === 'error' ? 'error' : 'photo-status'}
          role="status"
          aria-live="polite"
        >
          {message?.text}
        </p>
      </div>
    </div>
  );
}
