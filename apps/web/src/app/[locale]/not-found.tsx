import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';

export default function NotFound() {
  const t = useTranslations('common');
  return (
    <div className="shell narrow auth-page">
      <div className="card form-card">
        <h1 className="page-title">404</h1>
        <Link href="/" className="btn btn-secondary">
          {t('backHome')}
        </Link>
      </div>
    </div>
  );
}
