# 部署手册（FZ Poket! · Linux VPS）

福州文旅收集小游戏：Go 边缘 + Rust 引擎 + React SPA；菜总出门是 edge 内的附属模块，共用主程序账号与 SQLite。Docker Compose 一键起（engine + edge + caddy）。

**HTTPS 是硬要求**：真实定位（Geolocation）与相机（getUserMedia）只在 secure context（HTTPS 或 localhost）可用。HTTP 直连仅适合页面浏览，无法完成到点打卡。

## 0. 局域网预览（无 Docker，当前阶段）

```bash
npm ci
npm run lan -- --build     # 构建 web/engine/edge/caizong 并启动
```

- 服务监听 `0.0.0.0:8080`，启动日志会打印 `http://<电脑局域网 IP>:8080`；手机与电脑连同一 Wi-Fi 即可访问。
- 菜总出门由 edge 同源托管：主程序「养成」进入 `/caizong/`，只认已登录的主程序账号；没有独立服务、独立端口或独立注册。
- 手机真机测试真实定位请使用 HTTPS：`npm run lan:https -- --build`，默认监听 `https://<电脑局域网 IP>:8443`，自签名证书首次访问需在手机浏览器接受警告。
- 数据持久化在 `data/fz.db`，日志在 `.lan-logs/`；`Ctrl+C` 同时停止引擎与边缘服务。
- 局域网 HTTP 不是 secure context：真实定位/相机不可用；localhost 或 `lan:https` 可用。
- Windows 首次运行如无网络访问，需在防火墙放行 `fzd.exe` 或 TCP 8080/8443（本机环境当前防火墙已关闭，无需处理）。

## 1. 前置条件

| 项 | 要求 | 说明 |
| --- | --- | --- |
| 域名 | 1 个（如 `fz.example.com`） | DNS A 记录指向 VPS 公网 IP；TTL 调小便于迁移 |
| Docker | ≥ 24 | `docker --version` |
| Docker Compose | v2（`docker compose`，无独立二进制） | `docker compose version` |
| 端口 | 80、443 开放 | Caddy 反代 edge；其他服务（SSH 等）避开 |
| 内存 | ≥ 2 GB | Rust 引擎 release 构建峰值约 1.5 GB |
| 系统 | Linux x86_64 | 发行版任意；时区建议 `Asia/Shanghai` |

无域名场景：只能 HTTP 直连（`:80`），真实定位/相机不可用，页面可浏览但无法完成到点打卡，见第 7 节。

## 2. 首次部署（有域名）

```bash
# 1) clone
git clone <repo-url> fzpoket && cd fzpoket

# 2) 配置
cp deploy/.env.example .env
#    生产：FZ_SITE=你的域名（Caddy 自动 HTTPS）；ACME_EMAIL 可选
#    HTTP 预览保持 FZ_SITE=:80（仅页面浏览，定位不可用）
#    VITE_TILE_URL 默认 /tiles（edge 同源代理）；FZ_TILE_UPSTREAM 可换服务端瓦片上游

# 3) 构建并启动（三个服务：engine、edge、caddy；菜总前端已打进 edge 镜像）
docker compose up -d --build

# 4) 健康检查（edge 健康端点为 /healthz，compose 内网用 http://localhost:8080/healthz）
curl -fsS http://localhost:8080/healthz          # 期望 {"status":"ok"}
curl -fsS http://localhost:8080/readyz           # DB + Rust 引擎均就绪时 200
curl -fsS http://localhost:8090/healthz          # engine 自检（容器内同名端点）
curl -fsS http://localhost:8080/api/v1/growth/config # 养成模块：available=true
docker compose logs -f edge                      # 看到 listening addr=0.0.0.0:8080 即 OK

# 5) 手机验证（HTTPS 就绪后）
#    手机浏览器打开 https://<域名>/play/map → 应直接进入地图页
#    点任意点位 → 停留环 → 扫描入口；浏览器地址栏须显示锁形图标
#    若弹出定位/相机权限请求并能授权，即 secure context 生效
```

Caddy 首次启动自动向 Let's Encrypt 签发证书：`.env` 中 `FZ_SITE=你的域名` 即可，无需改 Caddyfile。签发失败（端口被占/DNS 未生效）时看 `docker compose logs caddy`。

## 3. 日常运维

```bash
docker compose ps                     # 三服务均应为 running / healthy
docker compose logs -f edge           # 边缘层日志（会话、打卡、开包、静态）
docker compose logs -f engine         # 引擎日志（定种/围栏/经济）
docker compose down                   # 停止（fz-data 卷保留）
docker compose up -d                  # 重启（代码未变，不重建）
docker compose up -d --build          # 代码变更后重建
```

更新 SPA/edge/engine 任意一层：`git pull` → `docker compose up -d --build`（Dockerfile 多阶段构建会重编对应层）。

## 4. 配置热更（shared/odds.json）——无真正热更

`shared/odds.json` 是概率与数值的唯一配置源；`edge/internal/api/content/odds.json` 是 `go:embed` 实际打包副本，`web/public/odds.json` 供前端兜底与字体子集提取，三份必须一致。引擎权重硬编码于 `engine/crates/fz-core/src/lib.rs` 的 `weights()`。因此**不存在运行时热更**：一切变更（文案与数值同）均需 `docker compose up -d --build` 重新构建镜像才生效。口径与 docs/operations.md 第 2/3 节一致：

- **文案类**（`packs.*.name` 等）：改 `shared/odds.json` + 重建即可，但仍需 bump `configVersion`。
- **数值红线**（`weights` 概率、`economy` 尘/兑换、`limits` 围栏/停留/次数）：一 PR 五改——`shared/odds.json`、`engine/crates/fz-core/src/lib.rs` 的 `weights()`、`edge/internal/api/content/odds.json`、`web/public/odds.json`、`docs/prd-deviation.md` 数值红线，CI 契约测试（`node --test tests/unit-contract/`）全绿后合并重建生效；回滚见第 5 节。
- 无自动同步脚本，三份 odds 副本属人工同步；`tests/unit-contract/odds-consistency.test.ts` 会校验 `shared/odds.json`、`edge/internal/api/content/odds.json`、`web/public/odds.json` 三份一致，改源后未同步会红。

## 5. 回滚

```bash
# 停服务（数据卷 fz-data 保留，不丢档）
docker compose down

# 旧镜像重新拉起（镜像未删时）
docker compose up -d                  # compose 记录的是上次 up 的镜像 tag

# 若已覆盖：用 git 回到旧提交再构建
git checkout <旧commit> && docker compose up -d --build
```

回滚前确认 `docker images fzpoket-*` 中旧镜像仍在；`docker compose down` **不删卷**，`docker compose down -v` 才会删（慎用，会清空玩家库）。

## 6. 换服务器迁移

数据全在命名卷 `fz-data`（SQLite `fz.db`，WAL 模式）。迁移步骤：

```bash
# 旧机：停写后打包（保证一致性，docker compose stop edge engine 后再打）
docker run --rm -v fz-data:/data alpine tar czf - -C /data fz.db > fz.db.tar.gz

# 新机：还原到同名卷（compose 里 volumes 段必须一致）
docker volume create fz-data
docker run --rm -v fz-data:/data alpine tar xzf - -C /data < fz.db.tar.gz
docker compose up -d                  # 启动后 curl 健康检查 + 手机验证
```

注意：SQLite 文件直接拷（不停服）可能拿到 WAL 未 checkpoint 的中间态，务必先 `docker compose stop`。

## 7. 无域名场景（HTTP 直连）

`deploy/Caddyfile` 默认启用 `:80` 块（域名块保持注释）。适用：内网预览、页面验收。**限制**：

- 真实定位/相机不可用（浏览器 secure context 限制），无法完成到点打卡
- 无 HTTPS，无 HSTS
- 公网暴露无鉴权，匿名会话任何人可创建

```bash
docker compose up -d --build
# 手机/电脑访问 http://<VPS-IP>/play/map（可浏览，定位不可用）
```

## 8. 故障排查

| 现象 | 原因 | 处置 |
| --- | --- | --- |
| 瓦片加载慢/空白 | 浏览器或服务器无法直连 OSM | 默认浏览器走 edge 的 `/tiles` 同源代理；若服务器侧也不可达，改 `.env` 的 `FZ_TILE_UPSTREAM` 为可达的 OSM 兼容镜像并重启 edge（无需改 CSP） |
| 定位不可用 | HTTP 非 secure context | 启用 HTTPS（域名块）；或仅 localhost 调试。浏览器 console 会报 `Only secure origins` |
| 相机不可用 | 同上 | 同上 |
| `engine` 健康检查失败 | engine 容器未就绪/崩溃 | `docker compose logs engine`；常见：内存不足 OOM、端口冲突 |
| edge 健康检查失败 | edge 未起或 engine 未就绪 | `docker compose logs edge`；engine 3s 超时会打日志；确认 `ENGINE_URL=http://engine:8090` |
| 证书签发失败 | 80/443 被占、DNS 未生效 | `docker compose logs caddy`；`ss -ltnp \| grep -E ':80\|:443'`；等 DNS 生效 |
| 页面 502 | caddy→edge 链路断 | `docker compose ps` 看 caddy/edge 是否 running；`docker compose restart edge` |
| 手机打不开 | 防火墙未放行 80/443 | `ufw allow 80,443/tcp`；云厂商安全组同样放行 |

## 9. 验收

```bash
ls deploy/ docs/ DEPLOY.md                # 文件存在
docker compose config -q                  # compose 语法校验（Docker 未装则跳过）
curl -fsS http://localhost:8080/healthz    # {"status":"ok"}
```

## 10. 已知限制（部署相关）

- 账号：邮箱/用户名 + 密码（Argon2id）+ 匿名会话；无邮件验证/找回密码，提供恢复码与登录后改密。迁移只迁 `fz.db`。
- 引擎监听地址由 `FZ_ENGINE_ADDR` 控制（容器内 `0.0.0.0:8090`）；edge 通过 `FZ_ENGINE=http://engine:8090` 访问。
- 前端字体/品牌图已随 `web/public` 打进镜像，无需额外卷。
- 概率/数值变更不热更（见第 4 节），版本化是唯一合规路径。
