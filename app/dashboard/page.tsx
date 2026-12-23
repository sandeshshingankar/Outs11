import { Suspense } from 'react';
import { DashboardView } from '@/components/DashboardView';

export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#FFF9EE] flex items-center justify-center p-6">
          <div className="rounded-2xl bg-white border-2 border-[#191522] shadow-[4px_4px_0_#191522] px-6 py-4 text-sm font-bold text-[#191522]">
            Loading OUTS11...
          </div>
        </div>
      }
    >
      <DashboardView />
    </Suspense>
  );
}
