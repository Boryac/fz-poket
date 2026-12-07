export interface AvatarDef {
  id: string;
  name: string;
  src: string;
}

/** 主程序可选头像：只来自菜总的伙伴，不支持自行上传。 */
export const AVATARS: AvatarDef[] = [
  { id: 'bee', name: '小蜜蜂', src: '/assets/avatars/bee.webp' },
  { id: 'bird', name: '小黄鸡', src: '/assets/avatars/bird.webp' },
  { id: 'butterfly', name: '小蝴蝶', src: '/assets/avatars/butterfly.webp' },
  { id: 'crab', name: '小螃蟹', src: '/assets/avatars/crab.webp' },
  { id: 'frog', name: '青蛙', src: '/assets/avatars/frog.webp' },
  { id: 'mouse', name: '小老鼠', src: '/assets/avatars/mouse.webp' },
  { id: 'snail', name: '小蜗牛', src: '/assets/avatars/snail.webp' },
  { id: 'turtle', name: '小乌龟', src: '/assets/avatars/turtle.webp' },
];

export const AVATAR_MAP = new Map(AVATARS.map((item) => [item.id, item]));

export function avatarSrc(id: string | undefined): string | undefined {
  return id ? AVATAR_MAP.get(id)?.src : undefined;
}
