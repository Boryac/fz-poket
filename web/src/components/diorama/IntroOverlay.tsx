import { unlockAudio } from '@/lib/dioramaAudio';
import { useDioramaStore } from '@/stores/useDioramaStore';

export function IntroOverlay() {
  const mode = useDioramaStore((s) => s.mode);
  const introPlaying = useDioramaStore((s) => s.introPlaying);
  const requestIntroSequence = useDioramaStore((s) => s.requestIntroSequence);
  const skipIntroToHub = useDioramaStore((s) => s.skipIntroToHub);

  if (mode !== 'intro' || introPlaying) {
    return null;
  }

  const handleEnter = () => {
    unlockAudio();
    requestIntroSequence();
  };

  return (
    <div
      className="fixed inset-0 z-10 flex flex-col items-center justify-center pointer-events-auto select-none"
      style={{
        background: 'rgba(10, 12, 16, 0.34)',
      }}
    >
      <button
        type="button"
        onClick={skipIntroToHub}
        className="absolute top-6 right-6 px-3.5 py-1.5 text-xs tracking-widest border transition-colors cursor-pointer"
        style={{
          color: 'rgba(232, 226, 213, 0.78)',
          borderColor: 'rgba(201, 162, 39, 0.32)',
          backgroundColor: 'rgba(14, 16, 20, 0.55)',
          fontFamily: 'var(--font)',
        }}
      >
        跳过序章直达大厅
      </button>

      <div className="flex flex-col items-center text-center px-6">
        <p
          className="text-xs tracking-[0.38em] uppercase mb-4"
          style={{
            color: 'rgba(201, 162, 39, 0.85)',
            fontFamily: 'var(--font)',
          }}
        >
          三山一水 · 闽都箱庭
        </p>

        <h1
          className="text-3xl sm:text-4xl font-normal tracking-[0.18em] mb-8"
          style={{
            color: '#F3EFE6',
            fontFamily: 'var(--font-display)',
          }}
        >
          榕城有福卷 · FZ Poket
        </h1>

        <button
          type="button"
          onClick={handleEnter}
          className="px-8 py-3 text-sm tracking-[0.28em] border transition-all cursor-pointer hover:bg-[#C9A227]/15"
          style={{
            color: '#F3EFE6',
            borderColor: '#C9A227',
            backgroundColor: 'rgba(16, 18, 22, 0.72)',
            fontFamily: 'var(--font)',
          }}
        >
          启卷入画
        </button>
      </div>
    </div>
  );
}
