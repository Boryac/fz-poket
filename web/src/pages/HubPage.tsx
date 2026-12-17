// /play/hub 的灯箱舞台与覆盖层由 App 根部的 HubStageHost 渲染（首次进入才加载、之后常驻保活）。
// 路由组件只作占位，保证路由表、FULLSCREEN_PREFIXES 与深层链接不变。
export default function HubPage() {
  return null;
}
