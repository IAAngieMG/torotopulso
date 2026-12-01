import { useEffect, useState } from 'react';
import { PartyPopper, Sparkles, Trophy, Star, ChevronRight, Users2 } from 'lucide-react';
import { fetchLeaderYearReview, type LeaderYearReview } from '../lib/apiClient.ts';
import { YearlyLineChart } from './PulseWidgets.tsx';
import { StoryDeck, Slide, Replay, ProgressRing, useCountUp, GrapesWishes, type StorySlideRender } from './YearReviewStory.tsx';

export default function YearReviewLeader({ onOpenPerson }: { onOpenPerson: (email: string) => void }) {
  const [data, setData] = useState<LeaderYearReview | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    fetchLeaderYearReview()
      .then(d => !cancelled && setData(d))
      .catch(e => !cancelled && setError(e.message));
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (!data) return <p className="text-sm text-slate-500">Cargando…</p>;

  const { stats } = data;
  const slides: StorySlideRender[] = [];

  slides.push(({ isActive }) => (
    <Slide gradient="bg-gradient-to-br from-toroto-primary via-[#1d4ed8] to-[#0b1c30] text-white">
      <Replay active={isActive} className="flex flex-col items-center gap-3">
        <PartyPopper size={40} className="animate-pop-in" />
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-white/70 animate-fade-up" style={{ animationDelay: '80ms' }}>
          {data.year} · Resumen del año
        </p>
        <h2 className="font-display text-3xl font-bold animate-fade-up" style={{ animationDelay: '160ms' }}>
          Tu año en Pulso, {data.name.split(' ')[0]}
        </h2>
        <p className="text-sm text-white/80 animate-fade-up" style={{ animationDelay: '260ms' }}>
          {data.teams.length} equipo{data.teams.length === 1 ? '' : 's'} a tu cargo
        </p>
        {data.preview && (
          <span className="mt-2 text-[10px] font-semibold uppercase tracking-wide bg-white/15 border border-white/30 rounded-full px-3 py-1 animate-fade-up" style={{ animationDelay: '340ms' }}>
            Vista previa · aún no es pública
          </span>
        )}
      </Replay>
    </Slide>
  ));

  slides.push(({ isActive }) => {
    const n = useCountUp(stats.totalResponses, isActive, 1300);
    return (
      <Slide gradient="bg-gradient-to-br from-[#0891b2] via-[#0d9488] to-[#064e3b] text-white">
        <Replay active={isActive} className="flex flex-col items-center gap-2">
          <Sparkles size={32} className="animate-pop-in" />
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-white/70 animate-fade-up">Este año</p>
          <p className="font-display text-6xl font-bold tabular-nums animate-fade-up" style={{ animationDelay: '100ms' }}>
            {Math.round(n)}
          </p>
          <p className="text-sm text-white/85 animate-fade-up" style={{ animationDelay: '200ms' }}>
            respuestas de tu equipo en Pulso
          </p>
        </Replay>
      </Slide>
    );
  });

  if (stats.avgScore !== null) {
    slides.push(({ isActive }) => {
      const n = useCountUp(stats.avgScore ?? 0, isActive, 1200);
      return (
        <Slide gradient="bg-gradient-to-br from-[#d97706] via-[#ea580c] to-[#9a3412] text-white">
          <Replay active={isActive} className="flex flex-col items-center gap-3">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-white/70 animate-fade-up">Ánimo promedio</p>
            <div className="relative flex items-center justify-center animate-pop-in" style={{ animationDelay: '80ms' }}>
              <ProgressRing pct={((stats.avgScore ?? 0) / 5) * 100} active={isActive} color="#fff" />
              <span className="absolute font-display text-3xl font-bold">{n.toFixed(1)}</span>
            </div>
            <p className="text-sm text-white/85 animate-fade-up" style={{ animationDelay: '200ms' }}>
              sobre 5, en todo el año
            </p>
          </Replay>
        </Slide>
      );
    });
  }

  if (stats.participationPct !== null) {
    slides.push(({ isActive }) => {
      const n = useCountUp(stats.participationPct ?? 0, isActive, 1200);
      return (
        <Slide gradient="bg-gradient-to-br from-[#0ea5e9] via-[#2563eb] to-[#1e1b4b] text-white">
          <Replay active={isActive} className="flex flex-col items-center gap-3">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-white/70 animate-fade-up">Participación anual</p>
            <div className="relative flex items-center justify-center animate-pop-in" style={{ animationDelay: '80ms' }}>
              <ProgressRing pct={stats.participationPct ?? 0} active={isActive} color="#fff" />
              <span className="absolute font-display text-3xl font-bold">{Math.round(n)}%</span>
            </div>
            <p className="text-sm text-white/85 animate-fade-up" style={{ animationDelay: '200ms' }}>
              promedio mensual de tu equipo
            </p>
          </Replay>
        </Slide>
      );
    });
  }

  if (stats.bestMonth) {
    slides.push(({ isActive }) => (
      <Slide gradient="bg-gradient-to-br from-[#c026d3] via-[#db2777] to-[#831843] text-white">
        <Replay active={isActive} className="flex flex-col items-center gap-2">
          <Trophy size={36} className="animate-pop-in text-yellow-300" />
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-white/70 animate-fade-up">Tu mejor mes</p>
          <p className="font-display text-5xl font-bold animate-fade-up" style={{ animationDelay: '120ms' }}>
            {stats.bestMonth}
          </p>
          {stats.bestMonthAvg !== null && (
            <p className="text-sm text-white/85 animate-fade-up" style={{ animationDelay: '220ms' }}>
              {stats.bestMonthAvg.toFixed(1)}/5 de promedio
            </p>
          )}
        </Replay>
      </Slide>
    ));
  }

  slides.push(({ isActive }) => (
    <Slide gradient="bg-gradient-to-br from-[#1e293b] via-[#0f172a] to-[#020617] text-white">
      <Replay active={isActive} className="flex flex-col items-center gap-3 w-full">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-white/70 animate-fade-up">Mes a mes</p>
        <div className="w-full bg-white rounded-2xl p-3 animate-fade-up" style={{ animationDelay: '120ms' }}>
          <YearlyLineChart points={stats.monthly} title="Tu año, mes a mes" />
        </div>
      </Replay>
    </Slide>
  ));

  if (data.teamOpportunities.length > 0) {
    slides.push(({ isActive }) => (
      <Slide gradient="bg-gradient-to-br from-[#7c3aed] via-[#6d28d9] to-[#312e81] text-white" align="start">
        <Replay active={isActive} className="flex flex-col items-center gap-3 w-full">
          <Users2 size={28} className="animate-pop-in" />
          <p className="font-display text-xl font-bold animate-fade-up" style={{ animationDelay: '80ms' }}>
            Tus equipos este año
          </p>
          <div className="w-full flex flex-col gap-2 max-h-[46vh] overflow-y-auto pr-1">
            {data.teamOpportunities.map((opp, i) => (
              <div
                key={opp.team}
                className="w-full text-left rounded-xl bg-white/90 p-3 animate-fade-up"
                style={{ animationDelay: `${140 + i * 90}ms` }}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-[#0b1c30]">{opp.team}</p>
                  <span
                    className={`text-[9px] font-semibold uppercase tracking-wide rounded-full px-2 py-0.5 shrink-0 ${
                      opp.status === 'good' ? 'text-emerald-700 bg-emerald-50' : 'text-amber-700 bg-amber-50'
                    }`}
                  >
                    {opp.status === 'good' ? 'Va bien' : 'Oportunidad'}
                  </span>
                </div>
                <p className="text-xs text-slate-500 mt-1">{opp.note}</p>
              </div>
            ))}
          </div>
        </Replay>
      </Slide>
    ));
  }

  if (data.personHighlights.length > 0 || data.personOpportunities.length > 0) {
    slides.push(({ isActive }) => (
      <Slide gradient="bg-gradient-to-br from-[#e11d48] via-[#be123c] to-[#4c0519] text-white" align="start">
        <Replay active={isActive} className="flex flex-col items-center gap-3 w-full">
          <Star size={28} className="animate-pop-in text-yellow-300" />
          <p className="font-display text-xl font-bold animate-fade-up" style={{ animationDelay: '80ms' }}>
            Tu gente
          </p>
          <div className="w-full flex flex-col gap-2 max-h-[46vh] overflow-y-auto pr-1">
            {data.personHighlights.map((p, i) => (
              <button
                key={p.email}
                onClick={() => onOpenPerson(p.email)}
                className="w-full flex items-center gap-2 text-left rounded-xl bg-white/90 p-3 animate-fade-up"
                style={{ animationDelay: `${140 + i * 90}ms` }}
              >
                <Star size={14} className="text-emerald-500 shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-[#0b1c30]">{p.fullName}</p>
                  <p className="text-[11px] text-emerald-700">Sin red flags en todo el año 🎉</p>
                </div>
                <ChevronRight size={14} className="text-slate-400 shrink-0" />
              </button>
            ))}
            {data.personOpportunities.map((p, i) => (
              <button
                key={p.email}
                onClick={() => onOpenPerson(p.email)}
                className="w-full flex items-center gap-2 text-left rounded-xl bg-white/90 p-3 animate-fade-up"
                style={{ animationDelay: `${140 + (data.personHighlights.length + i) * 90}ms` }}
              >
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium text-[#0b1c30]">{p.fullName}</p>
                  <p className="text-[11px] text-slate-500">{p.note}</p>
                </div>
                <ChevronRight size={14} className="text-slate-400 shrink-0" />
              </button>
            ))}
          </div>
        </Replay>
      </Slide>
    ));
  }

  slides.push(({ isActive }) => (
    <Slide gradient="bg-gradient-to-br from-[#581c87] via-[#86198f] to-[#500724] text-white">
      <Replay active={isActive} className="flex flex-col items-center gap-2 w-full">
        <p className="font-display text-xl font-bold animate-fade-up">🍇 Las 12 uvas de tu equipo</p>
        <p className="text-xs text-white/75 animate-fade-up" style={{ animationDelay: '80ms' }}>
          Toca cada uva y pide tu deseo para ese mes del {data.year + 1}.
        </p>
        <div className="animate-fade-up w-full" style={{ animationDelay: '160ms' }}>
          <GrapesWishes wishes={data.wishes} active={isActive} />
        </div>
      </Replay>
    </Slide>
  ));

  slides.push(() => (
    <Slide gradient="bg-gradient-to-br from-toroto-primary-dark via-toroto-primary to-[#0b1c30] text-white">
      <div className="flex flex-col items-center gap-3">
        <PartyPopper size={36} />
        <p className="font-display text-2xl font-bold">¡Gracias por un gran {data.year}!</p>
        <p className="text-sm text-white/80">Nos vemos el próximo año, con todo listo para seguir creciendo.</p>
      </div>
    </Slide>
  ));

  return <StoryDeck slides={slides} />;
}
