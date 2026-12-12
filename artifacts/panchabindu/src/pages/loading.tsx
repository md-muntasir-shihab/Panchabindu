import { useLocaleStore } from '@/store/use-locale-store';

export default function LoadingPage() {
  const locale = useLocaleStore(s => s.locale);
  return (
    <main aria-busy="true" className="min-h-screen flex items-center justify-center bg-bg px-6 text-ink">
      <div className="flex items-center justify-center" role="status" aria-label={locale === 'bn' ? 'লোড হচ্ছে' : 'Loading'}>
        <div className="panchabindu-loader" aria-hidden="true"><span /><span /><span /><span /><span /></div>
      </div>
    </main>
  );
}
