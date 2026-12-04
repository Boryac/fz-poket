import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { POI_MAP } from '@/data/pois';

type StreamState = 'idle' | 'streaming' | 'error';

export default function ScanPage() {
  const { poiId } = useParams();
  const poi = poiId ? POI_MAP[poiId] : undefined;
  const navigate = useNavigate();
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [state, setState] = useState<StreamState>('idle');
  const [error, setError] = useState<string | null>(null);

  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
      setState('streaming');
    } catch {
      setState('error');
      setError('摄像头无法访问，请检查权限后重试。');
    }
  };

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setState('idle');
  };

  useEffect(() => {
    void startCamera();
    return stopCamera;
  }, []);

  if (!poi) {
    return (
      <div className="flex h-full items-center justify-center text-sm" style={{ color: 'var(--ink-500)' }}>
        点位不存在
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col bg-[var(--ink-900)]">
      <header className="flex items-center gap-3 border-b border-white/10 px-5 py-4">
        <Link to={`/play/poi/${poi.id}`} className="rounded-full border border-white/20 px-2 py-1 text-[13px] text-white">←</Link>
        <div>
          <div className="text-[11px] font-medium tracking-[2px] text-white/60">{poi.name} · 实景留影</div>
          <h1 className="text-[17px] font-black text-white">拍下此刻</h1>
        </div>
      </header>

      <main className="relative flex-1 overflow-hidden">
        {state === 'streaming' && (
          <video ref={videoRef} className="absolute inset-0 h-full w-full object-cover" autoPlay muted playsInline />
        )}

        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="relative h-48 w-36">
            <div className="absolute inset-0 rounded-[var(--radius-16)] border-2 border-dashed border-white/70" />
            <div className="absolute inset-x-0 top-1/2 h-px bg-white/40" />
            <div className="absolute left-1/2 top-0 bottom-0 w-px bg-white/40" />
            <div className="absolute inset-0 flex items-center justify-center text-[11px] font-semibold text-white">
              {poi.name}
            </div>
          </div>
        </div>

        {(state === 'idle' || state === 'error') && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-8 text-center">
            <div className="text-[13px] font-bold text-white">摄像头未开启</div>
            {error && <div className="text-[11px] text-white/60">{error}</div>}
            <button
              onClick={() => void startCamera()}
              className="rounded-full bg-white px-6 py-2 text-[13px] font-bold text-[var(--ink-900)]"
            >
              重新开启
            </button>
          </div>
        )}
      </main>

      <footer className="border-t border-white/10 px-5 py-4">
        <button
          disabled={state !== 'streaming'}
          onClick={() => {
            stopCamera();
            navigate('/play/map');
          }}
          className="w-full rounded-full py-3 text-[15px] font-bold text-[var(--ink-900)] disabled:opacity-40"
          style={{ background: 'var(--gold)' }}
        >
          完成留影，返回地图
        </button>
      </footer>
    </div>
  );
}
