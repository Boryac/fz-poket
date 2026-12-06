// 卡包封面：srcSet 同时给 360w 小图与 720w 原图，浏览器按 sizes 和像素密度选。
// 列表、页签这类几十像素的展示位因此只下小图（16–50KB），不再下整张包面。
import type { ImgHTMLAttributes } from 'react';
import type { PackDef } from '@/types';

type Props = Omit<ImgHTMLAttributes<HTMLImageElement>, 'src' | 'srcSet'> & {
  def: PackDef;
  sizes: string;
};

export function PackArt({ def, sizes, ...img }: Props) {
  const thumb = def.artUrl.replace(/\.webp$/, '-thumb.webp');
  return <img src={def.artUrl} srcSet={`${thumb} 360w, ${def.artUrl} 720w`} sizes={sizes} {...img} />;
}
