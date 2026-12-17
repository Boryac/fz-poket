// 启动门禁相关的 E2E 夹具：隐私同意与账号准备。
// 同意标记与 web/src/game/privacy.ts 的版本保持一致；版本升级时这里也要改。
export const PRIVACY_VERSION = '2026-12-07';

/** 在页面上任何脚本之前写入隐私同意，跳过首启门禁（用于非门禁用例的脚本）。 */
export async function acceptPrivacy(context, version = PRIVACY_VERSION) {
  await context.addInitScript((value) => {
    try {
      window.localStorage.setItem(
        "fz-privacy-consent",
        JSON.stringify({ version: value, acceptedAt: new Date().toISOString() }),
      );
    } catch {
      /* ignore */
    }
  }, version);
}

/** 通过同源 request 注册一个新账号（bootstrap → register，带 CSRF）。 */
export async function registerTestAccount(request, base, { username, password } = {}) {
  const name = username ?? `ui${Date.now().toString().slice(-8)}`;
  const pass = password ?? `pz${Math.random().toString(36).slice(2, 10)}`;
  const bootRes = await request.get(`${base}/api/v1/bootstrap`);
  if (!bootRes.ok()) throw new Error(`bootstrap failed: ${bootRes.status()}`);
  const boot = await bootRes.json();
  const res = await request.post(`${base}/api/v1/auth/register`, {
    headers: { 'x-csrf-token': boot.csrfToken },
    data: { username: name, password: pass },
  });
  if (!res.ok()) throw new Error(`register failed: ${res.status()} ${await res.text()}`);
  return { username: name, password: pass };
}

/** 标记剧情跳过（全解锁、进入完全自由），供只测玩法、不测门禁的脚本使用。 */
export async function skipStoryViaApi(request, base) {
  const boot = await (await request.get(`${base}/api/v1/bootstrap`)).json();
  const res = await request.post(`${base}/api/v1/story/skip`, {
    headers: { 'x-csrf-token': boot.csrfToken },
  });
  if (!res.ok()) throw new Error(`story skip failed: ${res.status()}`);
  return res.json();
}