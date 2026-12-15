# 图片上传链路

网页端（日记、聊天、合集封面）上传图片有两条路径，小程序只有第二条。

## 1. 浏览器直传 OSS（默认）

1. `POST /api/images/upload-policy?ext=.webp` 取得 PostObject 签名策略（5 分钟有效，同时计一次 `IMAGE_UPLOAD` 配额）。
2. 浏览器 `fetch(policy.host, { method: 'POST', body: formData })` 直传 OSS，文件不经服务器。
3. 成功后返回 `policy.url`（`images/temp/...`），日记发布时由后端 `promoteImage` 转正到 `images/`。

## 2. 服务器中转（兜底）

直传在超时（30s）、网络错误、CORS 拒绝或非 2xx 时自动退回 `POST /api/images/upload`，
由后端带签名上传 OSS。小程序一直使用这条路径。

**代价**：兜底会再计一次 `IMAGE_UPLOAD` 配额（策略阶段已计过一次）。因此直传本身可用时不应频繁触发。

## OSS 桶必须配置 CORS

浏览器直传要求桶上存在匹配站点来源的 CORS 规则，否则 `fetch` 抛 `TypeError: Failed to fetch`，
且预检请求会返回 403。当前线上（2026-12-15）已验证过的来源：

- 来源：`https://app.moodcopilot.top`（网页）、`https://moodcopilot.top`、`https://www.moodcopilot.top`（小程序 API / 备案壳）、`https://moodcopilot.dpdns.org`（旧域名）、`http://localhost:5173`（本地联调）
- 允许 Methods：`POST`、`GET`、`HEAD`
- 允许 Headers：`*`
- 暴露 Headers：`ETag`、`x-oss-request-id`
- 缓存时间：600 秒

新增对外域名时必须同步这条规则，否则该域名下的图片上传会在浏览器侧直接失败。

排查命令（预期返回 `200` 且带 `Access-Control-Allow-Origin`）：

```bash
curl -i -X OPTIONS \
  -H "Origin: https://moodcopilot.top" \
  -H "Access-Control-Request-Method: POST" \
  https://moodcopilot.oss-cn-guangzhou.aliyuncs.com/
```

## 图片可读性

日记与聊天图片以 OSS 原地址直接渲染，并追加 `x-oss-process` 缩略参数，因此对象必须可匿名读；
后端只有在给视觉模型取图时才用 `getAccessibleUrl` 生成预签名 URL。