import { Suspense } from 'react';
import { DashboardView } from '@/components/DashboardView';

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-light-surface flex items-center justify-center p-6">
          <div className="rounded-3xl bg-light-surface-container border border-light-outline px-6 py-4 text-sm font-bold text-light-on-surface">
            Loading OUTS11 Student Marketplace...
          </div>
        </div>
      }
    >
      <DashboardView />
    </Suspense>
  );
}
