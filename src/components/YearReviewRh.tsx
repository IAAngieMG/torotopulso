import { useEffect, useState } from 'react';
import { Grape, Trophy, AlertTriangle, Sparkles, Users2 } from 'lucide-react';
import { fetchRhYearReview, type RhYearReview } from '../lib/apiClient.ts';
import { YearlyLineChart } from './PulseWidgets.tsx';
import { StoryDeck, Slide, Replay, ProgressRing, useCountUp, GrapesWishes, type StorySlideRender } from './YearReviewStory.tsx';

export default function YearReviewRh() {
  const [data, setData] = useState<RhYearReview | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    fetchRhYearReview()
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
    <Slide gradient="bg-gradient-to-br from-purple-600 via-fuchsia-700 to-[#2e1065] text-white">
      <Replay active={isActive} className="flex flex-col items-center gap-3">
        <Grape size={40} className="animate-pop-in" />
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-white/70 animate-fade-up" style={{ animationDelay: '80ms' }}>
          {data.year} · Resumen del año
        </p>
        <h2 className="font-display text-3xl font-bold animate-fade-up" style={{ animationDelay: '160ms' }}>
          Toda la tropa, vista desde RH
        </h2>
        {data.preview && (
          <span className="mt-2 text-[10px] font-semibold uppercase tracking-wide bg-white/15 border border-white/30 rounded-full px-3 py-1 animate-fade-up" style={{ animationDelay: '260ms' }}>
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
            respuestas en toda Toroto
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
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-white/70 animate-fade-up">Ánimo general</p>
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
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-white/70 animate-fade-up">Participación general</p>
            <div className="relative flex items-center justify-center animate-pop-in" style={{ animationDelay: '80ms' }}>
              <ProgressRing pct={stats.participationPct ?? 0} active={isActive} color="#fff" />
              <span className="absolute font-display text-3xl font-bold">{Math.round(n)}%</span>
            </div>
            <p className="text-sm text-white/85 animate-fade-up" style={{ animationDelay: '200ms' }}>
              promedio mensual de toda la tropa
            </p>
          </Replay>
        </Slide>
      );
    });
  }

  slides.push(({ isActive }) => (
    <Slide gradient="bg-gradient-to-br from-emerald-600 via-teal-700 to-[#022c22] text-white" align="start">
      <Replay active={isActive} className="flex flex-col items-center gap-3 w-full">
        <Trophy size={28} className="animate-pop-in text-yellow-300" />
        <p className="font-display text-xl font-bold animate-fade-up" style={{ animationDelay: '80ms' }}>
          Equipos que van bien
        </p>
        <p className="text-4xl font-display font-bold animate-fade-up" style={{ animationDelay: '140ms' }}>
          {data.teamsGood.length}
        </p>
        <div className="w-full flex flex-col gap-2 max-h-[40vh] overflow-y-auto pr-1">
          {data.teamsGood.map((t, i) => (
            <div key={t.team} className="w-full flex items-center justify-between gap-2 rounded-xl bg-white/90 p-3 animate-fade-up" style={{ animationDelay: `${200 + i * 80}ms` }}>
              <div className="min-w-0 text-left">
                <p className="text-sm font-medium text-[#0b1c30] truncate">{t.team}</p>
                <p className="text-[11px] text-slate-400 truncate">{t.leader}</p>
              </div>
              <p className="text-sm font-display font-semibold text-emerald-600 shrink-0">{t.avgScore?.toFixed(1) ?? '—'}</p>
            </div>
          ))}
          {data.teamsGood.length === 0 && <p className="text-xs text-white/70">Sin equipos en esta categoría todavía.</p>}
        </div>
      </Replay>
    </Slide>
  ));

  slides.push(({ isActive }) => (
    <Slide gradient="bg-gradient-to-br from-amber-500 via-orange-600 to-[#431407] text-white" align="start">
      <Replay active={isActive} className="flex flex-col items-center gap-3 w-full">
        <AlertTriangle size={28} className="animate-pop-in" />
        <p className="font-display text-xl font-bold animate-fade-up" style={{ animationDelay: '80ms' }}>
          Equipos con oportunidad
        </p>
        <p className="text-4xl font-display font-bold animate-fade-up" style={{ animationDelay: '140ms' }}>
          {data.teamsNeedReview.length}
        </p>
        <div className="w-full flex flex-col gap-2 max-h-[40vh] overflow-y-auto pr-1">
          {data.teamsNeedReview.map((t, i) => (
            <div key={t.team} className="w-full flex items-center justify-between gap-2 rounded-xl bg-white/90 p-3 animate-fade-up" style={{ animationDelay: `${200 + i * 80}ms` }}>
              <div className="min-w-0 text-left">
                <p className="text-sm font-medium text-[#0b1c30] truncate">{t.team}</p>
                <p className="text-[11px] text-slate-400 truncate">{t.leader}</p>
              </div>
              <p className="text-sm font-display font-semibold text-amber-600 shrink-0">{t.avgScore?.toFixed(1) ?? '—'}</p>
            </div>
          ))}
          {data.teamsNeedReview.length === 0 && <p className="text-xs text-white/85">Ningún equipo necesita revisión — gran año 🎉</p>}
        </div>
      </Replay>
    </Slide>
  ));

  slides.push(({ isActive }) => (
    <Slide gradient="bg-gradient-to-br from-[#1e293b] via-[#0f172a] to-[#020617] text-white">
      <Replay active={isActive} className="flex flex-col items-center gap-3 w-full">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-white/70 animate-fade-up">Mes a mes</p>
        <div className="w-full bg-white rounded-2xl p-3 animate-fade-up" style={{ animationDelay: '120ms' }}>
          <YearlyLineChart points={stats.monthly} title="La tropa, mes a mes" />
        </div>
      </Replay>
    </Slide>
  ));

  if (data.leaderOpportunities.length > 0) {
    slides.push(({ isActive }) => (
      <Slide gradient="bg-gradient-to-br from-[#7c3aed] via-[#6d28d9] to-[#312e81] text-white" align="start">
        <Replay active={isActive} className="flex flex-col items-center gap-3 w-full">
          <Users2 size={28} className="animate-pop-in" />
          <p className="font-display text-xl font-bold animate-fade-up" style={{ animationDelay: '80ms' }}>
            Oportunidades de los líderes
          </p>
          <div className="w-full flex flex-col gap-2 max-h-[46vh] overflow-y-auto pr-1">
            {data.leaderOpportunities.map((l, i) => (
              <div key={l.leaderEmail} className="w-full text-left rounded-xl bg-white/90 p-3 animate-fade-up" style={{ animationDelay: `${140 + i * 90}ms` }}>
                <p className="text-sm font-semibold text-[#0b1c30]">{l.leader}</p>
                <p className="text-[11px] text-slate-400">{l.team}</p>
                <p className="text-xs text-slate-600 mt-1">{l.note}</p>
              </div>
            ))}
          </div>
        </Replay>
      </Slide>
    ));
  }

  slides.push(({ isActive }) => (
    <Slide gradient="bg-gradient-to-br from-[#581c87] via-[#86198f] to-[#500724] text-white">
      <Replay active={isActive} className="flex flex-col items-center gap-2 w-full">
        <p className="font-display text-xl font-bold animate-fade-up">🍇 Las 12 uvas de Pulso Toroto</p>
        <p className="text-xs text-white/75 animate-fade-up" style={{ animationDelay: '80ms' }}>
          Un deseo por cada mes del {data.year + 1}, basado en lo que vimos este año. Tócalas.
        </p>
        <div className="animate-fade-up w-full" style={{ animationDelay: '160ms' }}>
          <GrapesWishes wishes={data.wishes} active={isActive} />
        </div>
      </Replay>
    </Slide>
  ));

  slides.push(() => (
    <Slide gradient="bg-gradient-to-br from-purple-700 via-fuchsia-700 to-[#2e1065] text-white">
      <div className="flex flex-col items-center gap-3">
        <Grape size={36} />
        <p className="font-display text-2xl font-bold">¡Gracias por un gran {data.year}!</p>
        <p className="text-sm text-white/80">Toda la tropa, lista para el próximo año.</p>
      </div>
    </Slide>
  ));

  return <StoryDeck slides={slides} />;
}
