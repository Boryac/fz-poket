import { isMealId } from '../game/data';
import { CloverIcon, MapIcon, SealIcon, TeacupIcon, UmbrellaIcon } from './Icons';
import type { PackItem } from '../game/types';

export function packIcon(id: PackItem, size = 18) {
  if (isMealId(id) || id === 'food') {
    return (
      <svg
        aria-hidden
        width={size}
        height={size}
        viewBox="0 0 48 48"
        style={{ fill: 'none' }}
        stroke="#71462d"
        strokeLinejoin="round"
        strokeWidth="1.8"
      >
        {id === 'food' ? (
          <>
            <path fill="#d39456" d="M6 17Q23 9 42 17L40 36Q22 43 8 36Z" />
            <path fill="#f0c47b" d="M6 15Q24 6 42 15V22Q23 30 6 22Z" />
            <path d="M21 12V39H26V12Z" fill="#ab493d" />
            <path d="M23 14Q11 13 14 7T23 14Q35 1 35 8T23 14" fill="#c96045" />
          </>
        ) : id === 'fotiaoqiang' ? (
          <>
            <path d="M12 15Q1 19 13 40Q23 44 35 40Q47 19 36 15" fill="#a85b3e" />
            <path d="M8 15L14 9Q23 4 34 9L40 15Q22 23 8 15Z" fill="#e8bf83" />
            <path d="M22 6V4H27V6M11 23Q23 27 37 23" strokeWidth="3" />
            <path d="M24 21L32 29L24 37L16 29Z" fill="#f5cb61" />
          </>
        ) : (
          <>
            <path d="M5 18Q9 43 24 41Q39 42 43 18Z" fill="#ebf3db" />
            <ellipse cx="24" cy="18" rx="19" ry="8" fill={id === 'nanguatang' ? '#f3ab3c' : '#fff1c2'} />
            {id === 'luobofan' ? (
              <path fill="#e58546" d="M12 16L17 10L22 15L17 20ZM25 18L30 13L34 17L29 22Z" />
            ) : id === 'guobianhu' ? (
              <path stroke="#52804d" strokeWidth="4" d="M12 19L19 16M23 13L26 17M29 20L35 17" />
            ) : (
              <path stroke="#ffdf75" strokeWidth="4" d="M12 19Q24 10 33 19" />
            )}
            <path stroke="#628993" d="M11 30Q22 37 37 30" />
          </>
        )}
      </svg>
    );
  }
  if (id === 'clover') return <CloverIcon size={size} />;
  if (id === 'tea') return <TeacupIcon size={size} />;
  if (id === 'seal') return <SealIcon size={size} />;

  return id === 'umbrella' ? <UmbrellaIcon size={size} /> : <MapIcon size={size} />;
}
