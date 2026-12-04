// 菜总出门既可单独挂在根路径，也可由主程序反代到 /caizong/。
// 所有 API 都相对当前文档基址解析，避免写死 /api 后落到主程序。
export function apiUrl(path: string): string {
  const base = new URL('api/', document.baseURI);
  const relative = path.replace(/^\/api\//, '');
  return new URL(relative, base).toString();
}