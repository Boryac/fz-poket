/** 幂等请求号：优先 crypto.randomUUID；非安全上下文（http 内网 IP）用 getRandomValues 兜底。
 *  最终兜底只用时间戳+随机数——请求号仅用于服务端账本去重，不承载安全语义。 */
export function newRequestId(): string {
  const c = typeof crypto !== 'undefined' ? crypto : undefined;
  if (c && typeof c.randomUUID === 'function') {
    return c.randomUUID();
  }
  if (c && typeof c.getRandomValues === 'function') {
    const buf = new Uint8Array(16);
    c.getRandomValues(buf);
    buf[6] = (buf[6] & 0x0f) | 0x40; // version 4
    buf[8] = (buf[8] & 0x3f) | 0x80; // variant 10xx
    const hex = Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return `r-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e12).toString(36)}`;
}