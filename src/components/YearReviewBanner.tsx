import { PartyPopper, ArrowRight } from 'lucide-react';
import type { Me } from '../lib/apiClient.ts';

/** Banner en el dashboard (no solo en el menú lateral) invitando a cada líder/RH a ver su propio Resumen del año. */
export default function YearReviewBanner({ me, onOpen }: { me: Me; onOpen: () => void }) {
  if (!me.yearReview || !(me.yearReview.canSeeLeader || me.yearReview.canSeeRh)) return null;
  const firstName = me.name.split(' ')[0];

  return (
    <button
      onClick={onOpen}
      className="w-full flex items-center justify-between gap-3 rounded-xl border border-toroto-primary/30 bg-gradient-to-r from-toroto-primary/10 to-transparent p-4 text-left hover:from-toroto-primary/15 transition-colors"
    >
      <span className="flex items-center gap-3">
        <PartyPopper size={20} className="text-toroto-primary shrink-0" />
        <span>
          <span className="block font-display font-semibold text-sm text-[#0b1c30]">
            Ya puedes ver tu Resumen del año 2026, {firstName}
          </span>
          {me.yearReview.preview && <span className="block text-xs text-slate-500">Vista previa · aún no es pública</span>}
        </span>
      </span>
      <ArrowRight size={16} className="text-toroto-primary shrink-0" />
    </button>
  );
}
